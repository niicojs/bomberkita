import {
  BASE_BOMBS,
  BASE_RANGE,
  BOMB_FUSE_MS,
  COUNTDOWN_MS,
  DIR_DX,
  DIR_DY,
  EXPLOSION_MS,
  GRID_H,
  GRID_W,
  MAX_BOMBS,
  MAX_PLAYERS,
  MAX_RANGE,
  MAP_THEMES,
  MAX_SPEED_LEVEL,
  MOVE_MS_BY_SPEED,
  POWERUP_CHANCE,
  POWERUP_TYPES,
  oppositeDir,
  type BombView,
  type Dir,
  type ExplosionCellKind,
  type ExplosionCellView,
  type ExplosionView,
  type GameEvent,
  type GameView,
  type InputDir,
  type MapTheme,
  type PlayerView,
  type PowerupType,
  type PowerupView,
  type RoundEndReason,
} from '../shared/protocol.ts';
import { isHardWall, isProtectedCell, spawnForSlot, tileIndex } from '../shared/map.ts';

export interface EnginePlayer extends PlayerView {
  /** Direction actuellement maintenue par le joueur (-1 = aucune). */
  inputDir: InputDir;
  /** Demande de pose de bombe en attente du prochain tick. */
  wantBomb: boolean;
}

export interface GameEngineOptions {
  playerIds: readonly string[];
  /** Horodatage serveur (ms) de création de la manche. */
  now: number;
  seed?: number;
  countdownMs?: number;
  /** Style de carte imposé (sinon tiré au sort parmi les trois styles). */
  theme?: MapTheme;
  /** Générateur aléatoire injectable (tests). */
  rng?: () => number;
  /** Grille personnalisée pour les tests : '1' = bloc destructible, '0' = sol. */
  customBlocks?: string | Uint8Array;
}

const END_KINDS: readonly ExplosionCellKind[] = ['end-up', 'end-right', 'end-down', 'end-left'];
const MID_KINDS: readonly ExplosionCellKind[] = ['v', 'h', 'v', 'h'];
const BLOCK_FILL_RATE = 0.7;
const MINECRAFT_FILL_RATE = 0.52;
const JUNGLE_FILL_RATE = 0.82;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSeed(): number {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return values[0] ?? 0x9e3779b9;
}

/** Tire un style de carte (déterministe si une graine est fournie, aléatoire sinon). */
function pickTheme(seed: number | undefined): MapTheme {
  const unit =
    seed !== undefined ? mulberry32((seed >>> 0) ^ 0x51ed270b)() : randomSeed() / 0x1_0000_0000;
  const index = Math.min(MAP_THEMES.length - 1, Math.floor(unit * MAP_THEMES.length));
  return MAP_THEMES[index]!;
}

/**
 * Simulation autoritaire d'une manche de Kita Boom.
 * Pure : aucun timer, aucun accès réseau. Le salon appelle `tick(now)` à intervalle régulier.
 */
export class GameEngine {
  readonly startedAt: number;
  readonly countdownEndsAt: number;
  readonly theme: MapTheme;
  readonly players: EnginePlayer[];
  readonly bombs: BombView[] = [];
  readonly powerups: PowerupView[] = [];
  readonly explosions: ExplosionView[] = [];

  finished = false;
  winnerId: string | null = null;
  endedAt = 0;
  reason: RoundEndReason | null = null;

  private readonly blocks: Uint8Array;
  private readonly rng: () => number;
  private readonly playerById = new Map<string, EnginePlayer>();
  private readonly pending: GameEvent[] = [];
  private nextId = 1;

  constructor(options: GameEngineOptions) {
    const { playerIds, now } = options;
    if (playerIds.length < 1 || playerIds.length > MAX_PLAYERS) {
      throw new Error(`Une manche nécessite entre 1 et ${MAX_PLAYERS} joueurs.`);
    }
    if (new Set(playerIds).size !== playerIds.length) {
      throw new Error('Identifiants de joueurs en double.');
    }

    this.startedAt = now;
    this.countdownEndsAt = now + (options.countdownMs ?? COUNTDOWN_MS);
    this.theme = options.theme ?? pickTheme(options.seed);
    this.rng =
      options.rng ?? mulberry32(options.seed !== undefined ? options.seed >>> 0 : randomSeed());
    this.blocks = new Uint8Array(GRID_W * GRID_H);

    if (options.customBlocks !== undefined) {
      if (options.customBlocks.length !== this.blocks.length) {
        throw new Error('Grille personnalisée invalide.');
      }
      const custom = options.customBlocks;
      for (let i = 0; i < this.blocks.length; i++) {
        const value = custom[i];
        const filled = typeof value === 'string' ? value === '1' : value === 1;
        this.blocks[i] = filled ? 1 : 0;
      }
    } else {
      this.generateBlocks();
    }

    this.players = playerIds.map((id, slot) => {
      const spawn = spawnForSlot(slot);
      const player: EnginePlayer = {
        id,
        fromX: spawn.x,
        fromY: spawn.y,
        toX: spawn.x,
        toY: spawn.y,
        moveStart: now,
        moveEnd: now,
        dir: spawn.y === 1 ? 2 : 0,
        alive: true,
        bombs: BASE_BOMBS,
        range: BASE_RANGE,
        speed: 0,
        blocksDestroyed: 0,
        inputDir: -1,
        wantBomb: false,
      };
      this.playerById.set(id, player);
      return player;
    });
  }

  /* ------------------------------------------------------------------ */
  /*                             API publique                            */
  /* ------------------------------------------------------------------ */

  /** Met à jour la direction maintenue par un joueur. */
  setInput(playerId: string, dir: InputDir): void {
    if (this.finished) return;
    const player = this.playerById.get(playerId);
    if (!player || !player.alive) return;
    player.inputDir = dir;
  }

  /** Demande la pose d'une bombe (effective au prochain tick). */
  requestBomb(playerId: string, now: number): void {
    if (this.finished || now < this.countdownEndsAt) return;
    const player = this.playerById.get(playerId);
    if (!player || !player.alive) return;
    player.wantBomb = true;
  }

  /** Élimine un joueur (déconnexion prolongée, abandon…). */
  eliminate(playerId: string, now: number): GameEvent[] {
    if (this.finished) return this.drainEvents();
    const player = this.playerById.get(playerId);
    if (!player || !player.alive) return this.drainEvents();

    this.killPlayer(player, now);
    this.checkRoundEnd(now);
    return this.drainEvents();
  }

  /**
   * Avance la simulation jusqu'à `now` et renvoie les événements produits
   * depuis l'appel précédent.
   */
  tick(now: number): GameEvent[] {
    if (this.finished) return this.drainEvents();

    this.removeExpiredExplosions(now);
    if (now < this.countdownEndsAt) return this.drainEvents();

    for (const player of this.players) {
      if (!player.alive) {
        player.wantBomb = false;
        continue;
      }
      if (player.wantBomb) {
        player.wantBomb = false;
        this.tryPlaceBomb(player, now);
      }
      this.updatePlayer(player, now);
    }

    this.detonateDueBombs(now);
    this.resolveFlames(now);
    this.checkRoundEnd(now);
    return this.drainEvents();
  }

  /** Vue sérialisable envoyée aux clients. */
  toView(): GameView {
    let blocks = '';
    for (let i = 0; i < this.blocks.length; i++) {
      blocks += this.blocks[i] === 1 ? '1' : '0';
    }
    return {
      startedAt: this.startedAt,
      countdownEndsAt: this.countdownEndsAt,
      theme: this.theme,
      blocks,
      players: this.players.map((player) => this.playerView(player)),
      bombs: this.bombs.map((bomb) => ({ ...bomb })),
      powerups: this.powerups.map((powerup) => ({ ...powerup })),
      explosions: this.explosions.map((explosion) => ({
        ...explosion,
        cells: explosion.cells.map((cell) => ({ ...cell })),
      })),
    };
  }

  /* ------------------------------------------------------------------ */
  /*                           Génération de carte                        */
  /* ------------------------------------------------------------------ */

  private generateBlocks(): void {
    if (this.theme === 'minecraft') {
      this.generateMinecraft();
      return;
    }
    if (this.theme === 'jungle') {
      this.generateJungle();
      return;
    }
    for (let y = 1; y < GRID_H - 1; y++) {
      for (let x = 1; x < GRID_W - 1; x++) {
        if (isHardWall(x, y) || isProtectedCell(x, y)) continue;
        if (this.rng() < BLOCK_FILL_RATE) this.blocks[tileIndex(x, y)] = 1;
      }
    }
  }

  /** Style Minecraft : blocs regroupés en amas (collines) plutôt qu'un semis uniforme. */
  private generateMinecraft(): void {
    for (let y = 1; y < GRID_H - 1; y++) {
      for (let x = 1; x < GRID_W - 1; x++) {
        if (isHardWall(x, y) || isProtectedCell(x, y)) continue;
        if (this.rng() < MINECRAFT_FILL_RATE) this.blocks[tileIndex(x, y)] = 1;
      }
    }
    // Deux passes de prolifération : une case vide entourée de deux blocs ou plus
    // se remplit avec une forte probabilité, ce qui forme des grappes organiques.
    for (let pass = 0; pass < 2; pass++) {
      const snapshot = this.blocks.slice();
      for (let y = 1; y < GRID_H - 1; y++) {
        for (let x = 1; x < GRID_W - 1; x++) {
          const index = tileIndex(x, y);
          if (snapshot[index] === 1) continue;
          if (isHardWall(x, y) || isProtectedCell(x, y)) continue;
          let neighbors = 0;
          if (snapshot[tileIndex(x - 1, y)] === 1) neighbors += 1;
          if (snapshot[tileIndex(x + 1, y)] === 1) neighbors += 1;
          if (snapshot[tileIndex(x, y - 1)] === 1) neighbors += 1;
          if (snapshot[tileIndex(x, y + 1)] === 1) neighbors += 1;
          if (neighbors >= 2 && this.rng() < 0.55) this.blocks[index] = 1;
        }
      }
    }
  }

  /** Style jungle : feuillage dense percé de petites clairières. */
  private generateJungle(): void {
    for (let y = 1; y < GRID_H - 1; y++) {
      for (let x = 1; x < GRID_W - 1; x++) {
        if (isHardWall(x, y) || isProtectedCell(x, y)) continue;
        if (this.rng() < JUNGLE_FILL_RATE) this.blocks[tileIndex(x, y)] = 1;
      }
    }
    const clearingCount = 2 + Math.floor(this.rng() * 2);
    for (let i = 0; i < clearingCount; i++) {
      const cx = 2 + Math.floor(this.rng() * (GRID_W - 4));
      const cy = 2 + Math.floor(this.rng() * (GRID_H - 4));
      const radius = this.rng() < 0.75 ? 1 : 2;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.abs(dx) + Math.abs(dy) > radius) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (x <= 0 || y <= 0 || x >= GRID_W - 1 || y >= GRID_H - 1) continue;
          if (isHardWall(x, y) || isProtectedCell(x, y)) continue;
          this.blocks[tileIndex(x, y)] = 0;
        }
      }
    }
  }

  private blockAt(x: number, y: number): boolean {
    return this.blocks[tileIndex(x, y)] === 1;
  }

  private bombAt(x: number, y: number): BombView | undefined {
    return this.bombs.find((bomb) => bomb.x === x && bomb.y === y);
  }

  /* ------------------------------------------------------------------ */
  /*                              Déplacements                           */
  /* ------------------------------------------------------------------ */

  private canOccupy(player: EnginePlayer, x: number, y: number): boolean {
    if (isHardWall(x, y) || this.blockAt(x, y)) return false;
    const bomb = this.bombAt(x, y);
    if (!bomb) return true;
    if (bomb.ownerId !== player.id) return false;
    // Le poseur peut rester sur sa bombe ou finir d'en sortir, mais pas y re-rentrer.
    return (player.fromX === x && player.fromY === y) || (player.toX === x && player.toY === y);
  }

  private updatePlayer(player: EnginePlayer, now: number): void {
    if (player.moveStart < player.moveEnd && player.moveEnd > now) {
      // En plein déplacement : un demi-tour est immédiat.
      if (player.inputDir !== -1 && player.inputDir === oppositeDir(player.dir)) {
        this.reversePlayer(player, now);
      }
      return;
    }

    // Arrivée sur la case cible (ou joueur déjà à l'arrêt).
    if (player.fromX !== player.toX || player.fromY !== player.toY) {
      player.fromX = player.toX;
      player.fromY = player.toY;
      player.moveStart = player.moveEnd;
      this.collectPowerup(player);
      if (!player.alive) return;
    }

    const dir = player.inputDir;
    if (dir === -1) return;

    const nx = player.toX + (DIR_DX[dir] ?? 0);
    const ny = player.toY + (DIR_DY[dir] ?? 0);
    player.dir = dir;
    if (!this.canOccupy(player, nx, ny)) return;

    const duration = MOVE_MS_BY_SPEED[player.speed] ?? MOVE_MS_BY_SPEED[0]!;
    player.fromX = player.toX;
    player.fromY = player.toY;
    player.toX = nx;
    player.toY = ny;
    player.moveStart = now;
    player.moveEnd = now + duration;
  }

  private reversePlayer(player: EnginePlayer, now: number): void {
    const inputDir = player.inputDir;
    if (inputDir === -1) return;

    const duration = player.moveEnd - player.moveStart;
    const progress = Math.min(1, Math.max(0, (now - player.moveStart) / duration));
    const previousFromX = player.fromX;
    const previousFromY = player.fromY;

    player.fromX = player.toX;
    player.fromY = player.toY;
    player.toX = previousFromX;
    player.toY = previousFromY;
    player.dir = inputDir;

    const remaining = progress * duration;
    player.moveStart = now - (duration - remaining);
    player.moveEnd = now + remaining;
  }

  /* ------------------------------------------------------------------ */
  /*                                 Bombes                              */
  /* ------------------------------------------------------------------ */

  private tryPlaceBomb(player: EnginePlayer, now: number): void {
    // Case "logique" du joueur : celle dont il est le plus proche.
    let cx = player.toX;
    let cy = player.toY;
    if (player.moveStart < player.moveEnd && player.moveEnd > now) {
      const progress = (now - player.moveStart) / (player.moveEnd - player.moveStart);
      if (progress < 0.5) {
        cx = player.fromX;
        cy = player.fromY;
      }
    }

    if (this.bombAt(cx, cy)) return;
    const activeBombs = this.bombs.reduce(
      (count, bomb) => count + (bomb.ownerId === player.id ? 1 : 0),
      0,
    );
    if (activeBombs >= player.bombs) return;

    this.bombs.push({
      id: this.nextId++,
      x: cx,
      y: cy,
      ownerId: player.id,
      placedAt: now,
      explodeAt: now + BOMB_FUSE_MS,
      range: player.range,
    });
    this.pending.push({ k: 'bomb', pid: player.id });
  }

  private removeExpiredExplosions(now: number): void {
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      if ((this.explosions[i]?.expiresAt ?? 0) <= now) this.explosions.splice(i, 1);
    }
  }

  private detonateDueBombs(now: number): void {
    for (;;) {
      let next: BombView | null = null;
      for (const bomb of this.bombs) {
        if (bomb.explodeAt > now) continue;
        if (
          next === null ||
          bomb.explodeAt < next.explodeAt ||
          (bomb.explodeAt === next.explodeAt && bomb.id < next.id)
        ) {
          next = bomb;
        }
      }
      if (!next) break;
      this.detonateBomb(next, now);
    }
  }

  private detonateBomb(bomb: BombView, now: number): void {
    const bombIndex = this.bombs.indexOf(bomb);
    if (bombIndex >= 0) this.bombs.splice(bombIndex, 1);

    const cells: ExplosionCellView[] = [{ x: bomb.x, y: bomb.y, kind: 'center' }];

    for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
      const endKind = END_KINDS[d]!;
      const midKind = MID_KINDS[d]!;
      for (let step = 1; step <= bomb.range; step++) {
        const nx = bomb.x + (DIR_DX[d] ?? 0) * step;
        const ny = bomb.y + (DIR_DY[d] ?? 0) * step;
        if (isHardWall(nx, ny)) break;

        let stopHere = step === bomb.range;
        const index = tileIndex(nx, ny);

        if (this.blocks[index] === 1) {
          this.blocks[index] = 0;
          const owner = this.playerById.get(bomb.ownerId);
          if (owner) owner.blocksDestroyed += 1;
          this.maybeSpawnPowerup(nx, ny);
          stopHere = true;
        } else {
          const chained = this.bombAt(nx, ny);
          if (chained) {
            // La bombe touchée explose immédiatement (réaction en chaîne).
            chained.explodeAt = Math.min(chained.explodeAt, now);
            stopHere = true;
          }
        }

        cells.push({ x: nx, y: ny, kind: stopHere ? endKind : midKind });
        if (stopHere) break;
      }
    }

    this.explosions.push({
      id: this.nextId++,
      ownerId: bomb.ownerId,
      startedAt: now,
      expiresAt: now + EXPLOSION_MS,
      cells,
    });
    this.pending.push({
      k: 'boom',
      pid: this.playerById.has(bomb.ownerId) ? bomb.ownerId : null,
    });
  }

  /* ------------------------------------------------------------------ */
  /*                               Bonus                                 */
  /* ------------------------------------------------------------------ */

  private maybeSpawnPowerup(x: number, y: number): void {
    if (this.rng() >= POWERUP_CHANCE) return;
    const roll = Math.min(0.999999, Math.max(0, this.rng()));
    const kind: PowerupType =
      POWERUP_TYPES[Math.floor(roll * POWERUP_TYPES.length)] ?? POWERUP_TYPES[0];
    this.powerups.push({ id: this.nextId++, x, y, kind });
  }

  private collectPowerup(player: EnginePlayer): void {
    const index = this.powerups.findIndex(
      (powerup) => powerup.x === player.toX && powerup.y === player.toY,
    );
    if (index < 0) return;
    const [powerup] = this.powerups.splice(index, 1);
    if (!powerup) return;

    switch (powerup.kind) {
      case 'bomb':
        player.bombs = Math.min(MAX_BOMBS, player.bombs + 1);
        break;
      case 'range':
        player.range = Math.min(MAX_RANGE, player.range + 1);
        break;
      case 'speed':
        player.speed = Math.min(MAX_SPEED_LEVEL, player.speed + 1);
        break;
    }
    this.pending.push({ k: 'powerup', pid: player.id, kind: powerup.kind });
  }

  /* ------------------------------------------------------------------ */
  /*                           Dégâts & fin de manche                     */
  /* ------------------------------------------------------------------ */

  private resolveFlames(now: number): void {
    const flames = new Set<number>();
    for (const explosion of this.explosions) {
      if (explosion.expiresAt <= now) continue;
      for (const cell of explosion.cells) flames.add(tileIndex(cell.x, cell.y));
    }
    if (flames.size === 0) return;

    for (const player of this.players) {
      if (!player.alive) continue;
      const onFlame =
        flames.has(tileIndex(player.fromX, player.fromY)) ||
        flames.has(tileIndex(player.toX, player.toY));
      if (!onFlame) continue;
      this.killPlayer(player, now);
    }
  }

  /**
   * Élimine un joueur et fait s'éparpiller ses bonus amassés sur des cases
   * libres de la carte, où les autres joueurs pourront les ramasser.
   */
  private killPlayer(player: EnginePlayer, now: number): void {
    player.alive = false;
    player.inputDir = -1;
    player.wantBomb = false;
    this.scatterBonuses(player, now);
    this.pending.push({ k: 'death', pid: player.id });
  }

  private scatterBonuses(player: EnginePlayer, now: number): void {
    const drops: PowerupType[] = [];
    for (let i = BASE_BOMBS; i < player.bombs; i++) drops.push('bomb');
    for (let i = BASE_RANGE; i < player.range; i++) drops.push('range');
    for (let i = 0; i < player.speed; i++) drops.push('speed');

    // Le joueur emporte ses bonus dans la tombe : ses statistiques redeviennent celles de base.
    player.bombs = BASE_BOMBS;
    player.range = BASE_RANGE;
    player.speed = 0;
    if (drops.length === 0) return;

    const forbidden = new Set<number>();
    for (const explosion of this.explosions) {
      if (explosion.expiresAt <= now) continue;
      for (const cell of explosion.cells) forbidden.add(tileIndex(cell.x, cell.y));
    }
    for (const bomb of this.bombs) forbidden.add(tileIndex(bomb.x, bomb.y));
    for (const powerup of this.powerups) forbidden.add(tileIndex(powerup.x, powerup.y));
    for (const other of this.players) {
      if (!other.alive) continue;
      forbidden.add(tileIndex(other.fromX, other.fromY));
      forbidden.add(tileIndex(other.toX, other.toY));
    }

    const freeCells: Array<{ x: number; y: number }> = [];
    for (let y = 1; y < GRID_H - 1; y++) {
      for (let x = 1; x < GRID_W - 1; x++) {
        if (isHardWall(x, y) || this.blockAt(x, y)) continue;
        if (forbidden.has(tileIndex(x, y))) continue;
        freeCells.push({ x, y });
      }
    }

    // Mélange de Fisher-Yates avec le générateur du moteur (déterministe en test).
    for (let i = freeCells.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      const tmp = freeCells[i]!;
      freeCells[i] = freeCells[j]!;
      freeCells[j] = tmp;
    }

    const count = Math.min(drops.length, freeCells.length);
    for (let i = 0; i < count; i++) {
      const cell = freeCells[i]!;
      this.powerups.push({ id: this.nextId++, x: cell.x, y: cell.y, kind: drops[i]! });
    }
  }

  private checkRoundEnd(now: number): void {
    if (this.finished) return;
    const alive = this.players.filter((player) => player.alive);
    if (alive.length > 1) return;
    this.finish(alive[0]?.id ?? null, alive.length === 1 ? 'last-standing' : 'draw', now);
  }

  private finish(winnerId: string | null, reason: RoundEndReason, now: number): void {
    this.finished = true;
    this.winnerId = winnerId;
    this.reason = reason;
    this.endedAt = now;
    for (const player of this.players) {
      player.inputDir = -1;
      player.wantBomb = false;
    }
    this.pending.push({ k: 'results', winnerId, reason });
  }

  /* ------------------------------------------------------------------ */
  /*                               Divers                                */
  /* ------------------------------------------------------------------ */

  private playerView(player: EnginePlayer): PlayerView {
    return {
      id: player.id,
      fromX: player.fromX,
      fromY: player.fromY,
      toX: player.toX,
      toY: player.toY,
      moveStart: player.moveStart,
      moveEnd: player.moveEnd,
      dir: player.dir,
      alive: player.alive,
      bombs: player.bombs,
      range: player.range,
      speed: player.speed,
      blocksDestroyed: player.blocksDestroyed,
    };
  }

  private drainEvents(): GameEvent[] {
    return this.pending.splice(0, this.pending.length);
  }
}

/** Petit utilitaire pour les tests : grille vide sans blocs destructibles. */
export function emptyBlocks(): string {
  return '0'.repeat(GRID_W * GRID_H);
}
