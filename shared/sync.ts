import type {
  BombView,
  BombWire,
  ExplosionCellKind,
  ExplosionView,
  ExplosionWire,
  FullGameWire,
  FullPlayerWire,
  GameDeltaWire,
  GameView,
  MemberView,
  PlayerView,
  PlayerWire,
  PowerupView,
  PowerupWire,
  ResultView,
  RoomPatch,
  RoomView,
} from './protocol.ts';

/* -------------------------------------------------------------------------- */
/*                         Encodage compact des entités                        */
/* -------------------------------------------------------------------------- */

const EXPLOSION_KIND_TO_CODE: Readonly<Record<ExplosionCellKind, number>> = {
  center: 0,
  h: 1,
  v: 2,
  'end-up': 3,
  'end-right': 4,
  'end-down': 5,
  'end-left': 6,
};

const EXPLOSION_CODE_TO_KIND: readonly ExplosionCellKind[] = [
  'center',
  'h',
  'v',
  'end-up',
  'end-right',
  'end-down',
  'end-left',
];

function toPlayerWire(player: PlayerView): PlayerWire {
  return [
    player.fromX,
    player.fromY,
    player.toX,
    player.toY,
    player.moveStart,
    player.moveEnd,
    player.dir,
    player.alive ? 1 : 0,
    player.bombs,
    player.range,
    player.speed,
    player.blocksDestroyed,
  ];
}

function fromPlayerWire(id: string, wire: PlayerWire): PlayerView {
  return {
    id,
    fromX: wire[0],
    fromY: wire[1],
    toX: wire[2],
    toY: wire[3],
    moveStart: wire[4],
    moveEnd: wire[5],
    dir: wire[6],
    alive: wire[7] === 1,
    bombs: wire[8],
    range: wire[9],
    speed: wire[10],
    blocksDestroyed: wire[11],
  };
}

function samePlayer(a: PlayerView, b: PlayerView): boolean {
  return (
    a.fromX === b.fromX &&
    a.fromY === b.fromY &&
    a.toX === b.toX &&
    a.toY === b.toY &&
    a.moveStart === b.moveStart &&
    a.moveEnd === b.moveEnd &&
    a.dir === b.dir &&
    a.alive === b.alive &&
    a.bombs === b.bombs &&
    a.range === b.range &&
    a.speed === b.speed &&
    a.blocksDestroyed === b.blocksDestroyed
  );
}

function toBombWire(bomb: BombView, ownerIndex: number): BombWire {
  return [bomb.id, bomb.x, bomb.y, ownerIndex, bomb.placedAt, bomb.explodeAt, bomb.range];
}

function fromBombWire(wire: BombWire, players: readonly PlayerView[]): BombView {
  return {
    id: wire[0],
    x: wire[1],
    y: wire[2],
    ownerId: (wire[3] >= 0 ? players[wire[3]]?.id : '') ?? '',
    placedAt: wire[4],
    explodeAt: wire[5],
    range: wire[6],
  };
}

function sameBombWire(a: BombWire, b: BombWire): boolean {
  for (let i = 0; i < 7; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function toPowerupWire(powerup: PowerupView): PowerupWire {
  return [powerup.id, powerup.x, powerup.y, powerup.kind];
}

function fromPowerupWire(wire: PowerupWire): PowerupView {
  return { id: wire[0], x: wire[1], y: wire[2], kind: wire[3] };
}

function toExplosionWire(explosion: ExplosionView, players: readonly PlayerView[]): ExplosionWire {
  const owner = explosion.ownerId
    ? players.findIndex((player) => player.id === explosion.ownerId)
    : -1;
  return [
    explosion.id,
    owner,
    explosion.startedAt,
    explosion.expiresAt,
    explosion.cells.map((cell) => [cell.x, cell.y, EXPLOSION_KIND_TO_CODE[cell.kind]]),
  ];
}

function fromExplosionWire(wire: ExplosionWire, players: readonly PlayerView[]): ExplosionView {
  const owner = wire[1];
  return {
    id: wire[0],
    ownerId: owner >= 0 ? (players[owner]?.id ?? null) : null,
    startedAt: wire[2],
    expiresAt: wire[3],
    cells: wire[4].map((cell) => ({
      x: cell[0],
      y: cell[1],
      kind: EXPLOSION_CODE_TO_KIND[cell[2]] ?? 'center',
    })),
  };
}

function toFullGame(game: GameView): FullGameWire {
  const ownerIndex = new Map(game.players.map((player, index) => [player.id, index]));
  return {
    s: game.startedAt,
    c: game.countdownEndsAt,
    th: game.theme,
    b: game.blocks,
    p: game.players.map((player): FullPlayerWire => {
      const wire = toPlayerWire(player);
      return [player.id, ...wire];
    }),
    bo: game.bombs.map((bomb) => toBombWire(bomb, ownerIndex.get(bomb.ownerId) ?? -1)),
    pu: game.powerups.map(toPowerupWire),
    ex: game.explosions.map((explosion) => toExplosionWire(explosion, game.players)),
  };
}

function fromFullGame(wire: FullGameWire): GameView {
  const players: PlayerView[] = wire.p.map((entry) => {
    const [id, ...values] = entry;
    return fromPlayerWire(id, values);
  });
  return {
    startedAt: wire.s,
    countdownEndsAt: wire.c,
    theme: wire.th,
    blocks: wire.b,
    players,
    bombs: wire.bo.map((bomb) => fromBombWire(bomb, players)),
    powerups: wire.pu.map(fromPowerupWire),
    explosions: wire.ex.map((explosion) => fromExplosionWire(explosion, players)),
  };
}

/* -------------------------------------------------------------------------- */
/*                         Comparaison des vues serveur                       */
/* -------------------------------------------------------------------------- */

function sameMembers(a: readonly MemberView[], b: readonly MemberView[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i]!;
    const right = b[i]!;
    if (
      left.id !== right.id ||
      left.name !== right.name ||
      left.color !== right.color ||
      left.connected !== right.connected ||
      left.joinedAt !== right.joinedAt ||
      left.emote !== right.emote ||
      left.emoteAt !== right.emoteAt
    ) {
      return false;
    }
  }
  return true;
}

function sameResult(a: ResultView | null, b: ResultView | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.winnerId === b.winnerId && a.endedAt === b.endedAt && a.reason === b.reason;
}

function samePowerups(a: readonly PowerupView[], b: readonly PowerupView[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const left = a[i]!;
    const right = b[i]!;
    if (
      left.id !== right.id ||
      left.x !== right.x ||
      left.y !== right.y ||
      left.kind !== right.kind
    ) {
      return false;
    }
  }
  return true;
}

function diffBombs(
  prev: readonly BombView[],
  next: readonly BombView[],
  players: readonly PlayerView[],
): BombWire[] | null {
  const ownerIndex = new Map(players.map((player, index) => [player.id, index]));
  const prevWires = prev.map((bomb) => toBombWire(bomb, ownerIndex.get(bomb.ownerId) ?? -1));
  const nextWires = next.map((bomb) => toBombWire(bomb, ownerIndex.get(bomb.ownerId) ?? -1));
  if (prevWires.length === nextWires.length) {
    let identical = true;
    for (let i = 0; i < prevWires.length; i++) {
      if (!sameBombWire(prevWires[i]!, nextWires[i]!)) {
        identical = false;
        break;
      }
    }
    if (identical) return null;
  }
  return nextWires;
}

function diffGame(prev: GameView, next: GameView): GameDeltaWire | null {
  const delta: GameDeltaWire = {};
  let changed = false;

  if (prev.blocks !== next.blocks) {
    const indices: number[] = [];
    const length = Math.min(prev.blocks.length, next.blocks.length);
    for (let i = 0; i < length; i++) {
      if (prev.blocks[i] !== next.blocks[i]) indices.push(i);
    }
    if (indices.length > 0) {
      delta.b = indices;
      changed = true;
    }
  }

  let changedPlayers: Array<[number, PlayerWire]> | null = null;
  for (let i = 0; i < next.players.length; i++) {
    const previous = prev.players[i];
    const current = next.players[i]!;
    if (previous && samePlayer(previous, current)) continue;
    (changedPlayers ??= []).push([i, toPlayerWire(current)]);
  }
  if (changedPlayers) {
    delta.p = changedPlayers;
    changed = true;
  }

  const bombs = diffBombs(prev.bombs, next.bombs, next.players);
  if (bombs) {
    delta.bo = bombs;
    changed = true;
  }

  if (!samePowerups(prev.powerups, next.powerups)) {
    delta.pu = next.powerups.map(toPowerupWire);
    changed = true;
  }

  const prevExplosionIds = new Set(prev.explosions.map((explosion) => explosion.id));
  const nextExplosionIds = new Set(next.explosions.map((explosion) => explosion.id));
  const removed: number[] = [];
  for (const explosion of prev.explosions) {
    if (!nextExplosionIds.has(explosion.id)) removed.push(explosion.id);
  }
  const added: ExplosionWire[] = [];
  for (const explosion of next.explosions) {
    if (!prevExplosionIds.has(explosion.id)) {
      added.push(toExplosionWire(explosion, next.players));
    }
  }
  if (removed.length > 0) {
    delta.exr = removed;
    changed = true;
  }
  if (added.length > 0) {
    delta.exa = added;
    changed = true;
  }

  return changed ? delta : null;
}

/**
 * Calcule le patch minimal entre deux vues d'un même salon.
 * Renvoie null si rien n'a changé (aucun octet à envoyer).
 */
export function diffRoom(prev: RoomView, next: RoomView): RoomPatch | null {
  const patch: RoomPatch = {};
  let changed = false;

  if (prev.phase !== next.phase) {
    patch.ph = next.phase;
    changed = true;
  }
  if (prev.hostId !== next.hostId) {
    patch.h = next.hostId;
    changed = true;
  }
  if (!sameMembers(prev.members, next.members)) {
    patch.m = next.members;
    changed = true;
  }
  if (!sameResult(prev.result, next.result)) {
    patch.r = next.result;
    changed = true;
  }

  const prevGame = prev.game;
  const nextGame = next.game;
  if (!prevGame && !nextGame) {
    // Rien à faire.
  } else if (!prevGame || !nextGame) {
    patch.g = nextGame ? toFullGame(nextGame) : null;
    changed = true;
  } else if (
    prevGame.startedAt !== nextGame.startedAt ||
    prevGame.theme !== nextGame.theme ||
    prevGame.blocks.length !== nextGame.blocks.length
  ) {
    patch.g = toFullGame(nextGame);
    changed = true;
  } else {
    const delta = diffGame(prevGame, nextGame);
    if (delta) {
      patch.d = delta;
      changed = true;
    }
  }

  return changed ? patch : null;
}

/* -------------------------------------------------------------------------- */
/*                            Application côté client                        */
/* -------------------------------------------------------------------------- */

function applyGameDelta(prev: GameView, delta: GameDeltaWire): GameView {
  const players = prev.players.slice();
  if (delta.p) {
    for (const [index, wire] of delta.p) {
      const current = players[index];
      if (current) players[index] = fromPlayerWire(current.id, wire);
    }
  }

  let blocks = prev.blocks;
  if (delta.b) {
    for (const index of delta.b) {
      if (blocks.charCodeAt(index) === 49) {
        blocks = `${blocks.slice(0, index)}0${blocks.slice(index + 1)}`;
      }
    }
  }

  const bombs =
    delta.bo !== undefined ? delta.bo.map((bomb) => fromBombWire(bomb, players)) : prev.bombs;
  const powerups = delta.pu !== undefined ? delta.pu.map(fromPowerupWire) : prev.powerups;
  let explosions = prev.explosions;
  if (delta.exa !== undefined || delta.exr !== undefined) {
    if (delta.exr !== undefined && delta.exr.length > 0) {
      const removed = new Set(delta.exr);
      explosions = explosions.filter((explosion) => !removed.has(explosion.id));
    } else {
      explosions = explosions.slice();
    }
    if (delta.exa !== undefined) {
      explosions = explosions.concat(
        delta.exa.map((explosion) => fromExplosionWire(explosion, players)),
      );
    }
  }

  return {
    ...prev,
    blocks,
    players,
    bombs,
    powerups,
    explosions,
  };
}

/**
 * Applique un patch à une vue de salon sans muter l'ancienne (les composants
 * UI peuvent ainsi comparer l'état précédent et le nouvel état).
 */
export function applyRoomPatch(room: RoomView, patch: RoomPatch): RoomView {
  const next: RoomView = { ...room };
  if (patch.ph !== undefined) next.phase = patch.ph;
  if (patch.h !== undefined) next.hostId = patch.h;
  if (patch.m !== undefined) next.members = patch.m;
  if (patch.r !== undefined) next.result = patch.r;
  if (patch.g !== undefined) {
    next.game = patch.g ? fromFullGame(patch.g) : null;
  } else if (patch.d && room.game) {
    next.game = applyGameDelta(room.game, patch.d);
  }
  return next;
}
