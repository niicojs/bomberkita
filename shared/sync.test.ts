import { describe, expect, it } from 'vite-plus/test';
import {
  GRID_H,
  GRID_W,
  type ExplosionCellKind,
  type PlayerView,
  type RoomView,
} from './protocol.ts';
import { applyRoomPatch, diffRoom } from './sync.ts';

function makePlayer(id: string, x: number, y: number): PlayerView {
  return {
    id,
    fromX: x,
    fromY: y,
    toX: x,
    toY: y,
    moveStart: 1000,
    moveEnd: 1000,
    dir: 2,
    alive: true,
    bombs: 1,
    range: 2,
    speed: 0,
    blocksDestroyed: 0,
  };
}

function makeRoom(): RoomView {
  const blocks = Array.from({ length: GRID_W * GRID_H }, () => '0');
  blocks[1 * GRID_W + 3] = '1';
  blocks[5 * GRID_W + 7] = '1';
  return {
    code: 'ABCD',
    phase: 'playing',
    hostId: 'a',
    maxPlayers: 4,
    members: [
      {
        id: 'a',
        name: 'Alice',
        color: 0,
        connected: true,
        joinedAt: 100,
        emote: null,
        emoteAt: 0,
      },
      {
        id: 'b',
        name: 'Bob',
        color: 1,
        connected: true,
        joinedAt: 200,
        emote: null,
        emoteAt: 0,
      },
    ],
    game: {
      startedAt: 1000,
      countdownEndsAt: 4400,
      theme: 'station',
      blocks: blocks.join(''),
      players: [makePlayer('a', 1, 1), makePlayer('b', 13, 11)],
      bombs: [],
      powerups: [],
      explosions: [],
    },
    result: null,
  };
}

function roundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('Synchronisation incrémentale', () => {
  it('ne produit aucun patch quand la vue est identique', () => {
    const room = makeRoom();
    expect(diffRoom(room, structuredClone(room))).toBeNull();
  });

  it('n’envoie qu’un joueur compact lors d’un déplacement', () => {
    const prev = makeRoom();
    const next = structuredClone(prev);
    const player = next.game!.players[0]!;
    player.fromX = 1;
    player.toX = 2;
    player.dir = 1;
    player.moveStart = 5000;
    player.moveEnd = 5125;

    const patch = diffRoom(prev, next);
    expect(patch).not.toBeNull();
    if (!patch) return;
    expect(patch.g).toBeUndefined();
    expect(patch.m).toBeUndefined();
    expect(patch.d?.p).toHaveLength(1);
    expect(patch.d?.p?.[0]?.[0]).toBe(0);
    expect(patch.d?.b).toBeUndefined();

    const wire = roundTrip(patch);
    const applied = applyRoomPatch(prev, wire);
    expect(applied).toEqual(next);
    // La vue d'origine n'est pas mutée (l'UI compare ancien / nouvel état).
    expect(prev.game!.players[0]!.toX).toBe(1);
  });

  it('patch reste beaucoup plus petit que la vue complète', () => {
    const prev = makeRoom();
    const next = structuredClone(prev);
    const player = next.game!.players[1]!;
    player.fromX = 13;
    player.toY = 10;
    player.dir = 0;
    player.moveStart = 6000;
    player.moveEnd = 6125;
    const patch = diffRoom(prev, next)!;
    expect(JSON.stringify(patch).length).toBeLessThan(JSON.stringify(next).length / 4);
  });

  it('synchronise blocs, bombes, bonus et explosions', () => {
    const prev = makeRoom();
    const next = structuredClone(prev);
    const game = next.game!;
    const blockIndex = 1 * GRID_W + 3;
    game.blocks = `${game.blocks.slice(0, blockIndex)}0${game.blocks.slice(blockIndex + 1)}`;
    game.bombs.push({
      id: 10,
      x: 1,
      y: 1,
      ownerId: 'a',
      placedAt: 2000,
      explodeAt: 4500,
      range: 2,
    });
    game.powerups.push({ id: 11, x: 3, y: 1, kind: 'range' });
    const kinds: ExplosionCellKind[] = [
      'center',
      'h',
      'v',
      'end-up',
      'end-right',
      'end-down',
      'end-left',
    ];
    game.explosions.push({
      id: 12,
      ownerId: 'a',
      startedAt: 4500,
      expiresAt: 5020,
      cells: kinds.map((kind, index) => ({ x: index, y: 2, kind })),
    });

    const patch = diffRoom(prev, next)!;
    expect(patch.d?.b).toEqual([blockIndex]);
    expect(patch.d?.bo).toHaveLength(1);
    expect(patch.d?.pu).toHaveLength(1);
    expect(patch.d?.exa).toHaveLength(1);
    expect(patch.d?.exa?.[0]?.[1]).toBe(0);

    const applied = applyRoomPatch(prev, roundTrip(patch));
    expect(applied).toEqual(next);
  });

  it('synchronise les suppressions (bombe, bonus, explosion)', () => {
    const prev = makeRoom();
    const game = prev.game!;
    game.bombs.push({
      id: 10,
      x: 1,
      y: 1,
      ownerId: 'a',
      placedAt: 2000,
      explodeAt: 4500,
      range: 2,
    });
    game.powerups.push({ id: 11, x: 3, y: 1, kind: 'speed' });
    game.explosions.push({
      id: 12,
      ownerId: null,
      startedAt: 4500,
      expiresAt: 5020,
      cells: [{ x: 1, y: 1, kind: 'center' }],
    });

    const next = structuredClone(prev);
    next.game!.bombs = [];
    next.game!.powerups = [];
    next.game!.explosions = [];

    const patch = diffRoom(prev, next)!;
    expect(patch.d?.bo).toEqual([]);
    expect(patch.d?.pu).toEqual([]);
    expect(patch.d?.exr).toEqual([12]);
    expect(patch.d?.exa).toBeUndefined();

    const applied = applyRoomPatch(prev, roundTrip(patch));
    expect(applied).toEqual(next);
  });

  it('envoie une manche complète au changement de manche puis un patch de nettoyage', () => {
    const prev = makeRoom();
    const next = structuredClone(prev);
    next.game!.startedAt = 9999;
    next.game!.countdownEndsAt = 13399;
    next.game!.players = [makePlayer('a', 1, 1), makePlayer('b', 13, 11)];
    next.game!.blocks = '0'.repeat(GRID_W * GRID_H);

    const roundPatch = diffRoom(prev, next)!;
    expect(roundPatch.g).toBeDefined();
    expect(applyRoomPatch(prev, roundTrip(roundPatch))).toEqual(next);

    const lobby = structuredClone(next);
    lobby.phase = 'lobby';
    lobby.game = null;
    lobby.result = null;
    const endPatch = diffRoom(next, lobby)!;
    expect(endPatch.ph).toBe('lobby');
    expect(endPatch.g).toBeNull();
    expect(applyRoomPatch(next, roundTrip(endPatch))).toEqual(lobby);
  });

  it('renvoie une manche complète quand le style de carte change', () => {
    const prev = makeRoom();
    const next = structuredClone(prev);
    next.game!.theme = 'jungle';
    next.game!.blocks = '0'.repeat(GRID_W * GRID_H);

    const patch = diffRoom(prev, next)!;
    expect(patch.g).toBeDefined();
    expect(patch.g?.th).toBe('jungle');
    expect(patch.d).toBeUndefined();

    const applied = applyRoomPatch(prev, roundTrip(patch));
    expect(applied.game?.theme).toBe('jungle');
    expect(applied).toEqual(next);
  });

  it('synchronise membres, hôte et résultat', () => {
    const prev = makeRoom();
    const next = structuredClone(prev);
    next.phase = 'results';
    next.hostId = 'b';
    next.members[0]!.connected = false;
    next.members[1]!.emote = 'gg';
    next.members[1]!.emoteAt = 8000;
    next.result = { winnerId: 'b', endedAt: 8000, reason: 'last-standing' };
    next.game!.players[0]!.alive = false;

    const patch = diffRoom(prev, next)!;
    expect(patch.ph).toBe('results');
    expect(patch.h).toBe('b');
    expect(patch.m).toHaveLength(2);
    expect(patch.r).toEqual(next.result);
    expect(patch.d?.p).toHaveLength(1);

    const applied = applyRoomPatch(prev, roundTrip(patch));
    expect(applied).toEqual(next);
  });
});
