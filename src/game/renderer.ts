import { tileIndex, isHardWall } from '../../shared/map.ts';
import {
  CANVAS_H,
  CANVAS_W,
  EMOTE_SHOW_MS,
  GRID_H,
  GRID_W,
  TILE,
  playerColor,
  type EmoteId,
  type GameEvent,
  type GameView,
  type MemberView,
  type PlayerView,
  type RoomView,
} from '../../shared/protocol.ts';
import { art } from './art.ts';
import { EXPLOSION_COLORS, THEME_TILES } from './tiles.ts';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  gravity: number;
}

const MAX_PARTICLES = 160;
const EMBER_COLORS = [
  EXPLOSION_COLORS.inner,
  EXPLOSION_COLORS.mid,
  EXPLOSION_COLORS.core,
  EXPLOSION_COLORS.outer,
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Rendu canvas de l'arène. Le renderer ne modifie jamais l'état de jeu :
 * il lit les instantanés serveur et extrapole les déplacements avec l'horloge synchronisée.
 */
export class GameRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly now: () => number;

  private room: RoomView | null = null;
  private readonly selfId: string;

  private raf = 0;
  private running = false;
  private lastFrameAt = 0;
  private particles: Particle[] = [];
  private readonly particleBuckets = new Map<string, Particle[]>();

  private shakeUntil = 0;
  private shakeStrength = 0;

  // Décor statique (sol + murs + blocs) mis en cache hors écran.
  private readonly bgCanvas: HTMLCanvasElement;
  private readonly bgCtx: CanvasRenderingContext2D | null;
  private bgKey: string | null = null;

  // Caches recalculés à la réception d'un état (et non à chaque frame).
  private readonly memberById = new Map<string, MemberView>();
  private orderedPlayers: PlayerView[] = [];
  private readonly positions = new Map<string, { cx: number; spriteY: number; topY: number }>();

  // Suivi des différences entre instantanés pour les effets visuels.
  private prevStartedAt = 0;
  private prevBlocks = '';
  private prevAlive = new Map<string, boolean>();
  private prevExplosionIds = new Set<number>();
  private prevPowerupIds = new Set<number>();

  constructor(canvas: HTMLCanvasElement, selfId: string, now: () => number) {
    this.selfId = selfId;
    this.now = now;
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D indisponible');
    ctx.imageSmoothingEnabled = false;
    this.ctx = ctx;

    this.bgCanvas = document.createElement('canvas');
    this.bgCanvas.width = CANVAS_W;
    this.bgCanvas.height = CANVAS_H;
    this.bgCtx = this.bgCanvas.getContext('2d');
    if (this.bgCtx) this.bgCtx.imageSmoothingEnabled = false;

    art.warmGameplay();
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrameAt = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Réinitialise le suivi (à la première réception ou après une reconnexion). */
  reset(room: RoomView): void {
    this.prevStartedAt = 0;
    this.prevBlocks = '';
    this.prevAlive.clear();
    this.prevExplosionIds.clear();
    this.prevPowerupIds.clear();
    this.particles = [];
    this.shakeUntil = 0;
    this.applyState(room, [], true);
  }

  applyState(room: RoomView, events: readonly GameEvent[], initial = false): void {
    const now = this.now();
    const game = room.game;
    this.room = room;
    this.refreshDrawCache(room);

    if (!game) {
      this.prevStartedAt = 0;
      this.prevBlocks = '';
      this.prevAlive.clear();
      this.prevExplosionIds.clear();
      this.prevPowerupIds.clear();
      return;
    }

    // Nouvelle manche : on recale le suivi sans déclencher d'effets.
    if (game.startedAt !== this.prevStartedAt) {
      this.prevStartedAt = game.startedAt;
      this.prevBlocks = game.blocks;
      this.prevAlive = new Map(game.players.map((player) => [player.id, player.alive]));
      this.prevExplosionIds = new Set(game.explosions.map((explosion) => explosion.id));
      this.prevPowerupIds = new Set(game.powerups.map((powerup) => powerup.id));
      if (!initial) {
        this.particles = [];
        this.shakeUntil = 0;
      }
      return;
    }

    // Blocs détruits.
    if (this.prevBlocks.length === game.blocks.length) {
      for (let i = 0; i < game.blocks.length; i++) {
        if (this.prevBlocks[i] === '1' && game.blocks[i] === '0') {
          const x = i % GRID_W;
          const y = Math.floor(i / GRID_W);
          this.spawnBlockDebris(x, y, 4, game.theme);
        }
      }
    }
    this.prevBlocks = game.blocks;

    // Nouvelles explosions : secousse + braises.
    const currentExplosionIds = new Set<number>();
    for (const explosion of game.explosions) {
      currentExplosionIds.add(explosion.id);
      if (!initial && !this.prevExplosionIds.has(explosion.id)) {
        this.shakeUntil = now + 170;
        this.shakeStrength = Math.min(2.2, this.shakeStrength + 1.1);
        for (const cell of explosion.cells) {
          this.spawnEmbers(cell.x, cell.y, cell.kind === 'center' ? 3 : 1);
        }
      }
    }
    this.prevExplosionIds = currentExplosionIds;
    if (now > this.shakeUntil) this.shakeStrength = 0;

    // Nouveaux bonus révélés.
    const currentPowerupIds = new Set<number>();
    for (const powerup of game.powerups) {
      currentPowerupIds.add(powerup.id);
      if (!initial && !this.prevPowerupIds.has(powerup.id)) {
        this.spawnSparkles(powerup.x * TILE + 8, powerup.y * TILE + 8, 5, [
          '#fffbe6',
          '#ffe066',
          '#ffb15c',
        ]);
      }
    }
    this.prevPowerupIds = currentPowerupIds;

    // Morts de joueurs.
    const nextAlive = new Map<string, boolean>();
    for (const player of game.players) {
      nextAlive.set(player.id, player.alive);
      const wasAlive = this.prevAlive.get(player.id);
      if (!initial && wasAlive && !player.alive) {
        const cx = player.toX * TILE + 8;
        const cy = player.toY * TILE + 8;
        this.spawnSparkles(cx, cy, 8, ['#fff2d0', '#ff7d9f', '#ffd23f', '#f4e1b6'], 42);
      }
    }
    this.prevAlive = nextAlive;

    // Bonus ramassé : petites étincelles autour du joueur.
    for (const event of events) {
      if (event.k !== 'powerup') continue;
      const player = game.players.find((candidate) => candidate.id === event.pid);
      if (!player) continue;
      const colors =
        event.kind === 'bomb'
          ? ['#e3d4ff', '#a879ff', '#fff7e6']
          : event.kind === 'range'
            ? ['#ffe4bf', '#ffb15c', '#fff7e6']
            : ['#d2fff7', '#5be0d0', '#fff7e6'];
      this.spawnSparkles(player.toX * TILE + 8, player.toY * TILE + 4, 7, colors, 36);
    }

    this.particles.splice(0, Math.max(0, this.particles.length - MAX_PARTICLES));
  }

  /** Met à jour les index utilisés à chaque frame (membres, ordre de tri). */
  private refreshDrawCache(room: RoomView): void {
    this.memberById.clear();
    for (const member of room.members) {
      this.memberById.set(member.id, member);
      // Prépare les sprites du Kita (4 directions × 4 frames) hors des frames de jeu.
      art.getKita(member.color, 0, 0);
    }

    this.orderedPlayers = [];
    const game = room.game;
    if (!game) return;
    for (const player of game.players) {
      if (player.alive && this.memberById.has(player.id)) this.orderedPlayers.push(player);
    }
    this.orderedPlayers.sort((a, b) => Number(a.id === this.selfId) - Number(b.id === this.selfId));
  }

  /* ------------------------------------------------------------------ */
  /*                              Particules                            */
  /* ------------------------------------------------------------------ */

  private addParticle(particle: Particle): void {
    if (this.particles.length >= MAX_PARTICLES) return;
    this.particles.push(particle);
  }

  private spawnBlockDebris(tx: number, ty: number, count: number, theme: GameView['theme']): void {
    const palette = THEME_TILES[theme].debris;
    const cx = tx * TILE + 8;
    const cy = ty * TILE + 8;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 18 + Math.random() * 34;
      this.addParticle({
        x: cx + (Math.random() - 0.5) * 8,
        y: cy + (Math.random() - 0.5) * 8,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 22,
        life: 0.35 + Math.random() * 0.3,
        maxLife: 0.65,
        color: palette[Math.floor(Math.random() * palette.length)] ?? '#e97b54',
        size: Math.random() < 0.35 ? 2 : 1,
        gravity: 110,
      });
    }
  }

  private spawnEmbers(tx: number, ty: number, count: number): void {
    const cx = tx * TILE + 8;
    const cy = ty * TILE + 8;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 12 + Math.random() * 28;
      this.addParticle({
        x: cx + (Math.random() - 0.5) * 8,
        y: cy + (Math.random() - 0.5) * 8,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 16,
        life: 0.25 + Math.random() * 0.3,
        maxLife: 0.55,
        color: EMBER_COLORS[Math.floor(Math.random() * EMBER_COLORS.length)] ?? '#ffe066',
        size: 1,
        gravity: 40,
      });
    }
  }

  private spawnSparkles(
    cx: number,
    cy: number,
    count: number,
    colors: readonly string[],
    speedScale = 30,
  ): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = speedScale * (0.4 + Math.random() * 0.8);
      this.addParticle({
        x: cx + (Math.random() - 0.5) * 6,
        y: cy + (Math.random() - 0.5) * 6,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 18,
        life: 0.35 + Math.random() * 0.35,
        maxLife: 0.7,
        color: colors[Math.floor(Math.random() * colors.length)] ?? '#fffbe6',
        size: Math.random() < 0.3 ? 2 : 1,
        gravity: 55,
      });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.gravity * dt;
      p.vx *= 1 - dt * 1.4;
    }
  }

  /* ------------------------------------------------------------------ */
  /*                                Boucle                              */
  /* ------------------------------------------------------------------ */

  private readonly frame = (): void => {
    if (!this.running) return;
    const localNow = performance.now();
    const dt = Math.min(0.05, Math.max(0, (localNow - this.lastFrameAt) / 1000));
    this.lastFrameAt = localNow;
    this.updateParticles(dt);
    this.draw(this.now());
    this.raf = requestAnimationFrame(this.frame);
  };

  /* ------------------------------------------------------------------ */
  /*                                Dessin                              */
  /* ------------------------------------------------------------------ */

  private draw(now: number): void {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;

    const room = this.room;
    const game = room?.game;

    // Fond (visible pendant les secousses).
    ctx.fillStyle = THEME_TILES[game?.theme ?? 'station'].background;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    if (!room || !game) {
      this.ensureBackground(null);
      ctx.drawImage(this.bgCanvas, 0, 0);
      return;
    }
    this.ensureBackground(game);

    let offsetX = 0;
    let offsetY = 0;
    if (now < this.shakeUntil && this.shakeStrength > 0) {
      const strength = Math.max(1, Math.round(this.shakeStrength));
      offsetX = Math.round((Math.random() * 2 - 1) * strength);
      offsetY = Math.round((Math.random() * 2 - 1) * strength);
    }

    ctx.save();
    ctx.translate(offsetX, offsetY);

    // Sol, murs et blocs : un seul drawImage depuis le cache hors écran.
    ctx.drawImage(this.bgCanvas, 0, 0);

    // Bonus.
    for (const powerup of game.powerups) {
      const cx = powerup.x * TILE + 8;
      const cy = powerup.y * TILE + 8;
      const pulse = 0.5 + 0.5 * Math.sin(now / 240 + powerup.id * 1.3);
      ctx.globalAlpha = 0.26 + pulse * 0.2;
      ctx.drawImage(art.powerupGlow, cx - 12, cy - 12);
      ctx.globalAlpha = 1;

      const bob = Math.sin(now / 290 + powerup.id * 1.9) > 0.25 ? -1 : 0;
      ctx.drawImage(art.getBadge(powerup.kind), powerup.x * TILE + 1, powerup.y * TILE + 1 + bob);
      if (Math.floor(now / 130 + powerup.id) % 5 === 0) {
        ctx.fillStyle = '#fffbe6';
        ctx.fillRect(powerup.x * TILE + 1, powerup.y * TILE + 1 + bob, 1, 1);
      }
    }

    // Joueurs.
    const positions = this.positions;
    positions.clear();

    for (const player of this.orderedPlayers) {
      const member = this.memberById.get(player.id);
      if (!member) continue;
      const pos = this.interpolatePlayer(player, now);
      const moving = now < player.moveEnd && player.moveEnd > player.moveStart;
      const frame = moving ? Math.floor(now / 95 + player.fromX * 2 + player.toY * 3) % 4 : 0;

      const left = Math.round(pos.fx * TILE);
      const top = Math.round(pos.fy * TILE);
      const cx = left + 8;
      const bottom = top + 16;
      const spriteX = left - 4;
      const spriteY = top - 4;
      const color = playerColor(member.color);

      // Ombre portée.
      ctx.fillStyle = 'rgba(7, 5, 18, 0.36)';
      ctx.fillRect(cx - 5, bottom + 1, 10, 2);
      ctx.fillRect(cx - 3, bottom, 6, 3);

      ctx.drawImage(art.getKita(member.color, player.dir, frame), spriteX, spriteY);
      positions.set(player.id, { cx, spriteY, topY: top });

      // Marqueur du joueur local.
      if (player.id === this.selfId) {
        const bob = Math.sin(now / 240) > 0 ? 0 : 1;
        this.drawSelfMarker(cx, spriteY - 6 + bob, color.hex);
      }
    }

    // Positions des joueurs éliminés (pour leurs bulles d'émote).
    for (const player of game.players) {
      if (positions.has(player.id) || !this.memberById.has(player.id)) continue;
      const left = player.toX * TILE;
      const top = player.toY * TILE;
      positions.set(player.id, { cx: left + 8, spriteY: top - 4, topY: top });
    }

    // Bombes (dessinées après les Kitas pour rester visibles sous leurs pieds).
    for (const bomb of game.bombs) {
      const remaining = bomb.explodeAt - now;
      const urgent = remaining < 900;
      const blink = urgent && Math.floor(now / 85) % 2 === 0;
      const jitter = urgent ? Math.floor(now / 70) % 2 : 0;
      ctx.drawImage(blink ? art.bombBlink : art.bomb, bomb.x * TILE, bomb.y * TILE - 1 + jitter);
    }

    // Explosions : sprites pré-rendus, un drawImage par case et un seul alpha par explosion.
    for (const explosion of game.explosions) {
      if (now < explosion.startedAt || now >= explosion.expiresAt) continue;
      const age = now - explosion.startedAt;
      const progress = age / (explosion.expiresAt - explosion.startedAt);
      const frame: 0 | 1 = age > 150 ? 1 : 0;
      const fade = progress > 0.7 ? Math.max(0.15, 1 - (progress - 0.7) / 0.3) : 1;
      ctx.globalAlpha = fade;
      for (const cell of explosion.cells) {
        ctx.drawImage(art.getExplosion(cell.kind, frame), cell.x * TILE, cell.y * TILE);
      }
    }
    ctx.globalAlpha = 1;

    // Particules : regroupées par couleur pour limiter les changements d'état du canvas.
    for (const bucket of this.particleBuckets.values()) bucket.length = 0;
    for (const particle of this.particles) {
      let bucket = this.particleBuckets.get(particle.color);
      if (!bucket) {
        bucket = [];
        this.particleBuckets.set(particle.color, bucket);
      }
      bucket.push(particle);
    }
    for (const [color, bucket] of this.particleBuckets) {
      if (bucket.length === 0) continue;
      ctx.fillStyle = color;
      for (const p of bucket) {
        const fadeTime = Math.min(0.25, p.maxLife);
        ctx.globalAlpha = Math.min(1, Math.max(0, p.life / fadeTime));
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
    }
    ctx.globalAlpha = 1;

    // Bulles d'émote.
    for (const member of room.members) {
      if (!member.emote || member.emoteAt <= 0) continue;
      const age = now - member.emoteAt;
      if (age < 0 || age >= EMOTE_SHOW_MS) continue;
      const position = positions.get(member.id);
      if (!position) continue;
      this.drawEmoteBubble(member.emote, position.cx, position.spriteY, age);
    }

    ctx.restore();
  }

  /** Reconstruit le cache du décor uniquement quand la grille de blocs change. */
  private ensureBackground(game: GameView | null): void {
    const key = game ? `${game.theme}:${game.blocks}` : '\0';
    if (this.bgKey === key) return;
    this.bgKey = key;
    const bg = this.bgCtx;
    if (!bg) return;
    const tiles = art.getTheme(game?.theme ?? 'station');
    bg.setTransform(1, 0, 0, 1, 0, 0);
    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W; x++) {
        const px = x * TILE;
        const py = y * TILE;
        if (isHardWall(x, y)) {
          bg.drawImage(tiles.wall, px, py);
          continue;
        }
        bg.drawImage((x + y) % 2 === 0 ? tiles.floorA : tiles.floorB, px, py);
        if (game && game.blocks[tileIndex(x, y)] === '1') bg.drawImage(tiles.block, px, py);
      }
    }
  }

  private interpolatePlayer(player: PlayerView, now: number): { fx: number; fy: number } {
    if (player.fromX === player.toX && player.fromY === player.toY) {
      return { fx: player.toX, fy: player.toY };
    }
    const duration = Math.max(1, player.moveEnd - player.moveStart);
    const t = clamp((now - player.moveStart) / duration, 0, 1);
    return {
      fx: player.fromX + (player.toX - player.fromX) * t,
      fy: player.fromY + (player.toY - player.fromY) * t,
    };
  }

  private drawSelfMarker(cx: number, yBase: number, color: string): void {
    const ctx = this.ctx;
    const y = Math.max(0, yBase);
    ctx.fillStyle = '#1c1333';
    ctx.fillRect(cx - 3, y, 7, 3);
    ctx.fillRect(cx - 2, y + 3, 5, 1);
    ctx.fillRect(cx - 1, y + 4, 3, 1);
    ctx.fillRect(cx, y + 5, 1, 1);
    ctx.fillStyle = color;
    ctx.fillRect(cx - 2, y + 1, 5, 1);
    ctx.fillRect(cx - 1, y + 2, 3, 2);
    ctx.fillRect(cx, y + 4, 1, 1);
    ctx.fillStyle = '#fff7e6';
    ctx.fillRect(cx - 1, y + 1, 1, 1);
  }

  private drawEmoteBubble(emote: EmoteId, cx: number, spriteY: number, age: number): void {
    const ctx = this.ctx;
    const progress = age / EMOTE_SHOW_MS;
    const floatY = Math.round(progress * 5);
    const pop = age < 110 ? -2 : 0;
    const bx = Math.round(cx - 10);
    const by = clamp(Math.round(spriteY - 26 - floatY + pop), 1, CANVAS_H - 20);
    const artEntry = art.getEmote(emote);

    ctx.globalAlpha = progress > 0.82 ? Math.max(0.25, (1 - progress) / 0.18) : 1;

    // Ombre.
    ctx.fillStyle = 'rgba(7, 5, 18, 0.35)';
    ctx.fillRect(bx + 3, by + 3, 16, 14);
    ctx.fillRect(bx + 2, by + 2, 18, 16);

    // Bulle crème à coins pixels.
    ctx.fillStyle = '#1c1333';
    ctx.fillRect(bx + 2, by, 16, 16);
    ctx.fillRect(bx + 1, by + 1, 18, 14);
    ctx.fillRect(bx, by + 2, 20, 12);
    ctx.fillRect(bx + 8, by + 16, 4, 1);
    ctx.fillRect(bx + 9, by + 17, 2, 1);
    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(bx + 2, by + 1, 16, 14);
    ctx.fillRect(bx + 1, by + 2, 18, 12);
    ctx.fillRect(bx + 8, by + 15, 4, 1);
    ctx.fillRect(bx + 9, by + 16, 2, 1);
    ctx.fillStyle = '#ffe2a8';
    ctx.fillRect(bx + 2, by + 13, 16, 1);

    const icon = artEntry.canvas;
    const ix = bx + Math.round((20 - icon.width) / 2);
    const iy = by + 1 + Math.round((14 - icon.height) / 2);
    ctx.drawImage(icon, ix, iy);
    ctx.globalAlpha = 1;
  }
}
