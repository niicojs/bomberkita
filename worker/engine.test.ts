import { describe, expect, it } from 'vite-plus/test';
import {
  BASE_BOMBS,
  BASE_RANGE,
  BOMB_FUSE_MS,
  DIR_DOWN,
  DIR_LEFT,
  DIR_RIGHT,
  DIR_UP,
  EXPLOSION_MS,
  GRID_H,
  GRID_W,
  MAX_BOMBS,
  MAX_RANGE,
  MAX_SPEED_LEVEL,
  MAP_THEMES,
  MOVE_MS_BY_SPEED,
  type Dir,
  type MapTheme,
  type PlayerView,
} from '../shared/protocol.ts';
import { isHardWall, isProtectedCell, tileIndex } from '../shared/map.ts';
import { GameEngine, emptyBlocks } from './engine.ts';

const T0 = 1_000_000;

/** Construit une grille personnalisée avec les blocs destructibles demandés. */
function mapWith(...blocks: Array<[number, number]>): string {
  const cells = emptyBlocks().split('');
  for (const [x, y] of blocks) cells[tileIndex(x, y)] = '1';
  return cells.join('');
}

/** Générateur aléatoire scripté : renvoie les valeurs fournies puis 0.99. */
function scriptedRng(...values: number[]): () => number {
  let index = 0;
  return () => values[index++] ?? 0.99;
}

function playerView(engine: GameEngine, id: string): PlayerView {
  const player = engine.toView().players.find((candidate) => candidate.id === id);
  if (!player) throw new Error(`Joueur ${id} introuvable`);
  return player;
}

function createEngine(overrides: Partial<ConstructorParameters<typeof GameEngine>[0]> = {}) {
  return new GameEngine({
    playerIds: ['a', 'b'],
    now: T0,
    countdownMs: 0,
    customBlocks: emptyBlocks(),
    rng: () => 0.99,
    ...overrides,
  });
}

describe('Génération de la carte', () => {
  it('respecte les murs, les piliers et les zones de départ', () => {
    const engine = new GameEngine({ playerIds: ['a', 'b', 'c', 'd'], now: T0, seed: 1234 });
    const view = engine.toView();
    expect(view.blocks).toHaveLength(GRID_W * GRID_H);

    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W; x++) {
        const block = view.blocks[tileIndex(x, y)];
        if (isHardWall(x, y) || isProtectedCell(x, y)) {
          expect(block, `case (${x},${y})`).toBe('0');
        }
      }
    }

    const spawns = view.players.map((player) => `${player.toX},${player.toY}`);
    expect(new Set(spawns).size).toBe(4);
    for (const spawn of spawns) {
      const [x, y] = spawn.split(',').map(Number) as [number, number];
      expect(view.blocks[tileIndex(x, y)]).toBe('0');
    }

    let blockCount = 0;
    for (const value of view.blocks) {
      if (value === '1') blockCount += 1;
    }
    expect(blockCount).toBeGreaterThan(50);
    expect(blockCount).toBeLessThan(95);
  });

  it('est déterministe pour une même graine', () => {
    const first = new GameEngine({ playerIds: ['a', 'b'], now: T0, seed: 77 }).toView();
    const second = new GameEngine({ playerIds: ['a', 'b'], now: T0, seed: 77 }).toView();
    const other = new GameEngine({ playerIds: ['a', 'b'], now: T0, seed: 78 }).toView();
    expect(first).toEqual(second);
    expect(first.theme).toBe(second.theme);
    expect(`${first.theme}:${first.blocks}`).not.toBe(`${other.theme}:${other.blocks}`);
  });

  it('tire aléatoirement l’un des trois styles de carte', () => {
    const themes = new Set<MapTheme>();
    for (let seed = 1; seed <= 60; seed++) {
      const view = new GameEngine({ playerIds: ['a', 'b'], now: T0, seed }).toView();
      expect(MAP_THEMES).toContain(view.theme);
      themes.add(view.theme);
    }
    expect(themes).toEqual(new Set(MAP_THEMES));
  });

  it('respecte les règles de génération pour chaque style', () => {
    for (const theme of MAP_THEMES) {
      for (const seed of [1, 77, 1234, 9999]) {
        const view = new GameEngine({
          playerIds: ['a', 'b', 'c', 'd'],
          now: T0,
          seed,
          theme,
        }).toView();
        expect(view.theme).toBe(theme);
        expect(view.blocks).toHaveLength(GRID_W * GRID_H);
        let blockCount = 0;
        for (let y = 0; y < GRID_H; y++) {
          for (let x = 0; x < GRID_W; x++) {
            const block = view.blocks[tileIndex(x, y)];
            if (isHardWall(x, y) || isProtectedCell(x, y)) {
              expect(block, `${theme} (${x},${y})`).toBe('0');
            } else if (block === '1') {
              blockCount += 1;
            }
          }
        }
        expect(blockCount, `${theme} graine ${seed}`).toBeGreaterThan(45);
        expect(blockCount, `${theme} graine ${seed}`).toBeLessThan(95);
      }
    }
  });

  it('peut imposer un style précis et le conserve dans la vue', () => {
    const engine = new GameEngine({
      playerIds: ['a', 'b'],
      now: T0,
      seed: 5,
      theme: 'minecraft',
    });
    expect(engine.theme).toBe('minecraft');
    expect(engine.toView().theme).toBe('minecraft');
  });

  it('donne des dispositions différentes selon le style', () => {
    const layouts = MAP_THEMES.map(
      (theme) =>
        new GameEngine({ playerIds: ['a', 'b'], now: T0, seed: 1234, theme }).toView().blocks,
    );
    expect(new Set(layouts).size).toBe(MAP_THEMES.length);
  });
});

describe('Compte à rebours', () => {
  it('bloque déplacements et bombes avant le GO, puis les libère', () => {
    const engine = new GameEngine({
      playerIds: ['a', 'b'],
      now: T0,
      countdownMs: 1000,
      customBlocks: emptyBlocks(),
    });

    engine.setInput('a', DIR_RIGHT);
    engine.requestBomb('a', T0 + 500);

    expect(engine.tick(T0 + 500)).toEqual([]);
    expect(engine.bombs).toHaveLength(0);
    expect(playerView(engine, 'a')).toMatchObject({ fromX: 1, toX: 1 });

    const events = engine.tick(T0 + 1000);
    expect(events).toEqual([]);
    expect(playerView(engine, 'a')).toMatchObject({ fromX: 1, toX: 2, moveEnd: T0 + 1000 + 125 });

    engine.requestBomb('a', T0 + 1000);
    expect(engine.tick(T0 + 1000)).toEqual([{ k: 'bomb', pid: 'a' }]);
    expect(engine.bombs[0]).toMatchObject({ x: 1, y: 1, ownerId: 'a' });
  });
});

describe('Déplacements', () => {
  it('avance de case en case et s’arrête quand l’entrée est relâchée', () => {
    const engine = createEngine();
    engine.setInput('a', DIR_RIGHT);

    engine.tick(T0);
    expect(playerView(engine, 'a')).toMatchObject({
      fromX: 1,
      fromY: 1,
      toX: 2,
      toY: 1,
      dir: DIR_RIGHT,
      moveStart: T0,
      moveEnd: T0 + MOVE_MS_BY_SPEED[0],
    });

    // Rien ne change tant que la case suivante n'est pas atteinte.
    engine.tick(T0 + 60);
    expect(playerView(engine, 'a').toX).toBe(2);

    // Arrivée : le joueur continue automatiquement vers la case suivante.
    engine.tick(T0 + MOVE_MS_BY_SPEED[0]);
    expect(playerView(engine, 'a')).toMatchObject({
      fromX: 2,
      toX: 3,
      moveStart: T0 + MOVE_MS_BY_SPEED[0],
      moveEnd: T0 + 2 * MOVE_MS_BY_SPEED[0],
    });

    // On relâche pendant le trajet : il termine sa case puis s'arrête.
    engine.setInput('a', -1);
    engine.tick(T0 + 2 * MOVE_MS_BY_SPEED[0]);
    expect(playerView(engine, 'a')).toMatchObject({
      fromX: 3,
      fromY: 1,
      toX: 3,
      toY: 1,
      moveStart: T0 + 2 * MOVE_MS_BY_SPEED[0],
      moveEnd: T0 + 2 * MOVE_MS_BY_SPEED[0],
    });

    engine.tick(T0 + 5000);
    expect(playerView(engine, 'a')).toMatchObject({ fromX: 3, toX: 3, toY: 1 });
  });

  it('ne traverse ni les murs, ni les piliers, ni les blocs', () => {
    const engine = createEngine({ customBlocks: mapWith([3, 1]) });
    engine.setInput('a', DIR_UP);
    engine.tick(T0);
    expect(playerView(engine, 'a')).toMatchObject({ fromX: 1, toX: 1, dir: DIR_UP });

    engine.setInput('a', DIR_RIGHT);
    engine.tick(T0 + 10); // 1 -> 2
    engine.tick(T0 + 10 + 125); // arrive en (2,1), le bloc en (3,1) bloque
    expect(playerView(engine, 'a')).toMatchObject({
      fromX: 2,
      toX: 2,
      toY: 1,
      dir: DIR_RIGHT,
      moveStart: T0 + 135,
      moveEnd: T0 + 135,
    });

    // Le pilier (2,2) est un mur indestructible.
    engine.setInput('a', DIR_DOWN);
    engine.tick(T0 + 200);
    expect(playerView(engine, 'a')).toMatchObject({ fromX: 2, toX: 2, toY: 1, dir: DIR_DOWN });
  });

  it('fait demi-tour au milieu d’une case', () => {
    const engine = createEngine();
    engine.setInput('a', DIR_RIGHT);
    engine.tick(T0); // 1 -> 2, fin à T0 + 125

    engine.setInput('a', DIR_LEFT);
    engine.tick(T0 + 50); // 40 % du trajet effectué
    expect(playerView(engine, 'a')).toMatchObject({
      fromX: 2,
      toX: 1,
      dir: DIR_LEFT,
      moveStart: T0 + 50 - 75,
      moveEnd: T0 + 50 + 50,
    });

    engine.tick(T0 + 100);
    expect(playerView(engine, 'a')).toMatchObject({ fromX: 1, toX: 1, fromY: 1, toY: 1 });
  });

  it('applique la durée de déplacement liée au niveau de vitesse', () => {
    const engine = createEngine();
    const player = engine.players[0]!;
    player.speed = MAX_SPEED_LEVEL;
    engine.setInput('a', DIR_RIGHT);
    engine.tick(T0);
    expect(playerView(engine, 'a').moveEnd - playerView(engine, 'a').moveStart).toBe(
      MOVE_MS_BY_SPEED[MAX_SPEED_LEVEL],
    );
  });
});

describe('Bombes', () => {
  it('explose après 2,5 s, blesse son poseur et désigne le dernier survivant', () => {
    const engine = createEngine();
    engine.requestBomb('a', T0);
    expect(engine.tick(T0)).toEqual([{ k: 'bomb', pid: 'a' }]);

    const bomb = engine.toView().bombs[0]!;
    expect(bomb).toMatchObject({
      x: 1,
      y: 1,
      ownerId: 'a',
      placedAt: T0,
      explodeAt: T0 + BOMB_FUSE_MS,
      range: BASE_RANGE,
    });

    expect(engine.tick(T0 + BOMB_FUSE_MS - 1)).toEqual([]);
    expect(engine.toView().bombs).toHaveLength(1);

    const events = engine.tick(T0 + BOMB_FUSE_MS);
    expect(events.map((event) => event.k)).toEqual(['boom', 'death', 'results']);
    expect(engine.finished).toBe(true);
    expect(engine.winnerId).toBe('b');
    expect(engine.reason).toBe('last-standing');
    expect(engine.toView().bombs).toHaveLength(0);

    const explosion = engine.toView().explosions[0]!;
    expect(explosion.startedAt).toBe(T0 + BOMB_FUSE_MS);
    expect(explosion.expiresAt).toBe(T0 + BOMB_FUSE_MS + EXPLOSION_MS);
    const kinds = new Map(explosion.cells.map((cell) => [`${cell.x},${cell.y}`, cell.kind]));
    expect(kinds.get('1,1')).toBe('center');
    expect(kinds.get('2,1')).toBe('h');
    expect(kinds.get('3,1')).toBe('end-right');
    expect(kinds.get('1,2')).toBe('v');
    expect(kinds.get('1,3')).toBe('end-down');
    expect(kinds.has('0,1')).toBe(false);
    expect(kinds.has('2,2')).toBe(false); // pilier
  });

  it('respecte la limite de bombes simultanées du joueur', () => {
    const engine = createEngine();
    engine.requestBomb('a', T0);
    engine.tick(T0);
    engine.setInput('a', DIR_RIGHT);
    engine.tick(T0 + 10); // part vers (2,1)
    engine.tick(T0 + 135); // arrivé en (2,1), repart vers (3,1)
    engine.setInput('a', -1);
    engine.tick(T0 + 260); // arrêté en (3,1)

    engine.requestBomb('a', T0 + 300);
    expect(engine.tick(T0 + 300)).toEqual([]);
    expect(engine.bombs).toHaveLength(1);

    // Avec deux bombes autorisées, la pose suivante fonctionne.
    engine.players[0]!.bombs = 2;
    engine.requestBomb('a', T0 + 310);
    expect(engine.tick(T0 + 310)).toEqual([{ k: 'bomb', pid: 'a' }]);
    expect(engine.bombs).toHaveLength(2);
    expect(engine.bombs[1]).toMatchObject({ x: 3, y: 1 });
  });

  it('choisit la case la plus proche quand on pose en plein déplacement', () => {
    // Partie 1 : moins de 50 % du trajet -> la bombe reste sur la case de départ.
    const first = createEngine();
    first.setInput('a', DIR_RIGHT);
    first.tick(T0); // 1 -> 2
    first.requestBomb('a', T0 + 40);
    first.tick(T0 + 40);
    expect(first.bombs[0]).toMatchObject({ x: 1, y: 1 });

    // Partie 2 : plus de 50 % du trajet -> la bombe est posée sur la case d'arrivée.
    const second = createEngine();
    second.setInput('a', DIR_RIGHT);
    second.tick(T0); // 1 -> 2
    second.requestBomb('a', T0 + 80);
    second.tick(T0 + 80);
    expect(second.bombs[0]).toMatchObject({ x: 2, y: 1 });
  });

  it('laisse le poseur sortir de sa bombe mais lui interdit d’y re-rentrer', () => {
    const engine = createEngine();
    engine.setInput('a', DIR_RIGHT);
    engine.tick(T0);
    engine.tick(T0 + 125); // arrivé en (2,1), repart vers (3,1)
    engine.requestBomb('a', T0 + 130);
    engine.tick(T0 + 130); // pose sur (2,1) pendant qu'il s'en éloigne
    expect(engine.bombs[0]).toMatchObject({ x: 2, y: 1 });

    engine.setInput('a', -1);
    engine.tick(T0 + 250); // arrêté en (3,1)
    expect(playerView(engine, 'a')).toMatchObject({ fromX: 3, toX: 3 });

    engine.setInput('a', DIR_LEFT);
    engine.tick(T0 + 300);
    expect(playerView(engine, 'a')).toMatchObject({ fromX: 3, toX: 3, toY: 1, dir: DIR_LEFT });
  });

  it('déclenche les bombes en chaîne au même instant', () => {
    const engine = createEngine();
    engine.players[0]!.bombs = 3;
    engine.setInput('a', DIR_RIGHT);

    engine.tick(T0); // 1 -> 2
    engine.tick(T0 + 125); // arrivé en 2, repart vers 3
    engine.requestBomb('a', T0 + 130);
    engine.tick(T0 + 130); // bombe en (2,1)

    engine.tick(T0 + 250); // arrivé en 3, repart vers 4
    engine.requestBomb('a', T0 + 255);
    engine.tick(T0 + 255); // bombe en (3,1)

    engine.tick(T0 + 375); // arrivé en 4, repart vers 5
    engine.requestBomb('a', T0 + 380);
    engine.tick(T0 + 380); // bombe en (4,1)

    engine.tick(T0 + 500);
    engine.tick(T0 + 625);
    engine.setInput('a', -1);
    engine.tick(T0 + 750); // arrivé en 7 et arrêté
    expect(playerView(engine, 'a')).toMatchObject({ fromX: 7, toX: 7, fromY: 1, toY: 1 });
    expect(engine.bombs.map((bomb) => bomb.x)).toEqual([2, 3, 4]);

    const explodeAt = T0 + 130 + BOMB_FUSE_MS;
    const events = engine.tick(explodeAt);
    expect(events.filter((event) => event.k === 'boom')).toHaveLength(3);
    expect(engine.bombs).toHaveLength(0);
    expect(engine.explosions).toHaveLength(3);
    for (const explosion of engine.explosions) {
      expect(explosion.startedAt).toBe(explodeAt);
    }
    expect(playerView(engine, 'a').alive).toBe(true);
    expect(engine.finished).toBe(false);
    expect(engine.toView().explosions.flatMap((explosion) => explosion.cells)).toEqual(
      expect.arrayContaining([{ x: 6, y: 1, kind: 'end-right' }]),
    );
  });

  it('déclare un match nul si tout le monde est touché en même temps', () => {
    const engine = createEngine();
    const second = engine.players[1]!;
    second.fromX = 3;
    second.toX = 3;
    second.fromY = 1;
    second.toY = 1;
    second.dir = DIR_LEFT;

    engine.requestBomb('a', T0);
    engine.tick(T0);
    const events = engine.tick(T0 + BOMB_FUSE_MS);

    expect(engine.finished).toBe(true);
    expect(engine.winnerId).toBeNull();
    expect(engine.reason).toBe('draw');
    expect(events.filter((event) => event.k === 'death')).toHaveLength(2);
    expect(events.at(-1)).toEqual({ k: 'results', winnerId: null, reason: 'draw' });
    expect(engine.toView().players.every((player) => !player.alive)).toBe(true);
  });

  it('tue un joueur qui entre dans une explosion encore active', () => {
    const engine = createEngine({ playerIds: ['a', 'b', 'c'] });
    engine.requestBomb('a', T0);
    engine.tick(T0);

    // A explose et meurt ; B et C sont encore en vie.
    const events = engine.tick(T0 + BOMB_FUSE_MS);
    expect(events.map((event) => event.k)).toEqual(['boom', 'death']);
    expect(engine.finished).toBe(false);

    // B se trouve en (4,1) et commence à marcher vers (3,1), encore en feu.
    const b = engine.players[1]!;
    b.fromX = 4;
    b.toX = 4;
    b.fromY = 1;
    b.toY = 1;
    b.moveStart = T0 + BOMB_FUSE_MS;
    b.moveEnd = T0 + BOMB_FUSE_MS;
    engine.setInput('b', DIR_LEFT);

    const later = engine.tick(T0 + BOMB_FUSE_MS + 10);
    expect(later.map((event) => event.k)).toEqual(['death', 'results']);
    expect(engine.winnerId).toBe('c');
    expect(playerView(engine, 'b').alive).toBe(false);
  });
});

describe('Blocs et bonus', () => {
  it('détruit un bloc, libère un bonus et l’applique au ramassage', () => {
    const engine = createEngine({
      customBlocks: mapWith([3, 1]),
      rng: scriptedRng(0.1, 0.5), // bonus garanti, type "range"
    });
    engine.setInput('a', DIR_RIGHT);
    engine.tick(T0); // 1 -> 2
    engine.setInput('a', -1);
    engine.tick(T0 + 125); // arrivé en (2,1), s'arrête

    engine.requestBomb('a', T0 + 130);
    engine.tick(T0 + 130); // bombe en (2,1)

    // Fuit vers (1,2), hors de portée de la bombe.
    engine.setInput('a', DIR_LEFT);
    engine.tick(T0 + 200);
    expect(playerView(engine, 'a')).toMatchObject({ fromX: 2, toX: 1 });
    engine.setInput('a', DIR_DOWN);
    engine.tick(T0 + 325); // arrivé en (1,1), part vers (1,2)
    engine.setInput('a', -1);
    engine.tick(T0 + 450); // arrivé en (1,2)
    expect(playerView(engine, 'a')).toMatchObject({ fromX: 1, fromY: 2, toX: 1, toY: 2 });

    const explodeAt = T0 + 130 + BOMB_FUSE_MS;
    const events = engine.tick(explodeAt);
    expect(events.map((event) => event.k)).toEqual(['boom']);
    expect(engine.toView().blocks[tileIndex(3, 1)]).toBe('0');
    expect(engine.toView().powerups).toHaveLength(1);
    expect(engine.toView().powerups[0]).toMatchObject({ x: 3, y: 1, kind: 'range' });
    expect(playerView(engine, 'a')).toMatchObject({ alive: true, blocksDestroyed: 1 });

    // Retourne chercher le bonus en passant par (1,1) puis (2,1).
    engine.setInput('a', DIR_UP);
    engine.tick(explodeAt + 600); // (1,2) -> (1,1)
    engine.setInput('a', DIR_RIGHT);
    engine.tick(explodeAt + 725); // arrivé en (1,1), part vers (2,1)
    engine.tick(explodeAt + 850); // arrivé en (2,1) ; toujours vers (3,1)
    engine.setInput('a', -1);
    const collectEvents = engine.tick(explodeAt + 975); // arrivé en (3,1) : ramasse

    expect(collectEvents).toEqual([{ k: 'powerup', pid: 'a', kind: 'range' }]);
    expect(engine.toView().powerups).toHaveLength(0);
    expect(playerView(engine, 'a')).toMatchObject({
      fromX: 3,
      toX: 3,
      toY: 1,
      range: BASE_RANGE + 1,
    });
  });

  it('ne libère aucun bonus quand le tirage échoue', () => {
    const engine = createEngine({
      customBlocks: mapWith([3, 1]),
      rng: scriptedRng(0.9),
    });
    engine.setInput('a', DIR_RIGHT);
    engine.tick(T0); // 1 -> 2
    engine.setInput('a', -1);
    engine.tick(T0 + 125); // arrivé en (2,1)
    engine.requestBomb('a', T0 + 130);
    engine.tick(T0 + 130); // bombe en (2,1)

    engine.setInput('a', DIR_LEFT);
    engine.tick(T0 + 200); // 2,1 -> 1,1
    engine.setInput('a', DIR_DOWN);
    engine.tick(T0 + 325); // 1,1 -> 1,2
    engine.setInput('a', -1);
    engine.tick(T0 + 450); // à l'abri en (1,2)

    const explodeAt = T0 + 130 + BOMB_FUSE_MS;
    const events = engine.tick(explodeAt);
    expect(events.map((event) => event.k)).toEqual(['boom']);
    expect(engine.toView().blocks[tileIndex(3, 1)]).toBe('0');
    expect(engine.toView().powerups).toHaveLength(0);
  });

  it('gère les trois types de bonus et plafonne les statistiques', () => {
    const cases: Array<{
      kind: 'bomb' | 'range' | 'speed';
      expected: Pick<PlayerView, 'bombs' | 'range' | 'speed'>;
    }> = [
      {
        kind: 'bomb',
        expected: { bombs: BASE_BOMBS + 1, range: BASE_RANGE, speed: 0 },
      },
      {
        kind: 'range',
        expected: { bombs: BASE_BOMBS, range: BASE_RANGE + 1, speed: 0 },
      },
      {
        kind: 'speed',
        expected: { bombs: BASE_BOMBS, range: BASE_RANGE, speed: 1 },
      },
    ];

    for (const testCase of cases) {
      const engine = createEngine({ customBlocks: emptyBlocks() });
      // La case (1,2) est libre et adjacente au départ : on y pose un bonus.
      engine.powerups.push({ id: 999, x: 1, y: 2, kind: testCase.kind });

      engine.setInput('a', DIR_DOWN);
      expect(engine.tick(T0)).toEqual([]); // 1,1 -> 1,2
      engine.setInput('a', -1);
      const collected = engine.tick(T0 + 125);
      expect(collected).toEqual([{ k: 'powerup', pid: 'a', kind: testCase.kind }]);
      expect(playerView(engine, 'a')).toMatchObject(testCase.expected);

      // Les statistiques sont plafonnées : on remonte puis on repasse sur un bonus.
      const player = engine.players[0]!;
      player.bombs = MAX_BOMBS;
      player.range = MAX_RANGE;
      player.speed = MAX_SPEED_LEVEL;

      engine.setInput('a', DIR_UP);
      engine.tick(T0 + 200); // 1,2 -> 1,1
      engine.setInput('a', -1);
      engine.tick(T0 + 325); // arrivé en (1,1)
      engine.powerups.push({ id: 1000, x: 1, y: 2, kind: 'bomb' });

      engine.setInput('a', DIR_DOWN);
      engine.tick(T0 + 350); // 1,1 -> 1,2
      engine.setInput('a', -1);
      const cappedEvents = engine.tick(T0 + 475);
      expect(cappedEvents).toEqual([{ k: 'powerup', pid: 'a', kind: 'bomb' }]);
      expect(engine.toView().powerups).toHaveLength(0);
      expect(playerView(engine, 'a')).toMatchObject({
        bombs: MAX_BOMBS,
        range: MAX_RANGE,
        speed: MAX_SPEED_LEVEL,
      });
    }
  });
});

describe('Bonus des joueurs éliminés', () => {
  it('éparpille les bonus amassés sur des cases libres quand un joueur est tué', () => {
    const engine = createEngine({ playerIds: ['a', 'b', 'c'], rng: () => 0.99 });
    const a = engine.players[0]!;
    a.bombs = BASE_BOMBS + 2;
    a.range = BASE_RANGE + 1;
    a.speed = 2;

    engine.requestBomb('a', T0);
    engine.tick(T0);
    const events = engine.tick(T0 + BOMB_FUSE_MS);
    expect(events.map((event) => event.k)).toEqual(['boom', 'death']);
    expect(engine.finished).toBe(false);

    const view = engine.toView();
    const dead = view.players.find((player) => player.id === 'a')!;
    expect(dead.alive).toBe(false);
    expect(dead).toMatchObject({ bombs: BASE_BOMBS, range: BASE_RANGE, speed: 0 });

    expect(view.powerups).toHaveLength(5);
    expect(view.powerups.filter((powerup) => powerup.kind === 'bomb')).toHaveLength(2);
    expect(view.powerups.filter((powerup) => powerup.kind === 'range')).toHaveLength(1);
    expect(view.powerups.filter((powerup) => powerup.kind === 'speed')).toHaveLength(2);

    const flameCells = new Set(
      view.explosions.flatMap((explosion) => explosion.cells.map((cell) => `${cell.x},${cell.y}`)),
    );
    const occupied = new Set(
      view.players
        .filter((player) => player.alive)
        .flatMap((player) => [`${player.fromX},${player.fromY}`, `${player.toX},${player.toY}`]),
    );
    const seen = new Set<string>();
    for (const powerup of view.powerups) {
      const key = `${powerup.x},${powerup.y}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      expect(isHardWall(powerup.x, powerup.y)).toBe(false);
      expect(view.blocks[tileIndex(powerup.x, powerup.y)]).toBe('0');
      expect(flameCells.has(key)).toBe(false);
      expect(occupied.has(key)).toBe(false);
    }
  });

  it('laisse un autre joueur ramasser un bonus tombé d’un joueur tué', () => {
    const engine = createEngine({ playerIds: ['a', 'b', 'c'], rng: () => 0.99 });
    const a = engine.players[0]!;
    a.range = BASE_RANGE + 1;

    engine.requestBomb('a', T0);
    engine.tick(T0);
    engine.tick(T0 + BOMB_FUSE_MS);

    const dropped = engine.toView().powerups[0]!;
    // La bombe avait une portée de 3 : (4,1) est encore en feu, le bonus tombe en (5,1).
    expect(dropped).toMatchObject({ x: 5, y: 1, kind: 'range' });

    // Les flammes sont éteintes : B se place juste à gauche du bonus et avance dessus.
    const later = T0 + BOMB_FUSE_MS + EXPLOSION_MS + 10;
    const b = engine.players[1]!;
    b.fromX = 4;
    b.toX = 4;
    b.fromY = 1;
    b.toY = 1;
    b.moveStart = later;
    b.moveEnd = later;

    engine.setInput('b', DIR_RIGHT);
    engine.tick(later);
    engine.setInput('b', -1);
    const collected = engine.tick(later + MOVE_MS_BY_SPEED[0]);
    expect(collected).toEqual([{ k: 'powerup', pid: 'b', kind: 'range' }]);
    expect(engine.toView().powerups).toHaveLength(0);
    expect(playerView(engine, 'b')).toMatchObject({ range: BASE_RANGE + 1 });
    expect(engine.finished).toBe(false);
  });

  it('libère aussi les bonus d’un joueur éliminé sans écraser ceux déjà au sol', () => {
    const engine = createEngine({ playerIds: ['a', 'b', 'c'], rng: () => 0.99 });
    engine.powerups.push({ id: 500, x: 4, y: 1, kind: 'range' });
    const a = engine.players[0]!;
    a.bombs = BASE_BOMBS + 1;
    a.range = MAX_RANGE;

    const events = engine.eliminate('a', T0 + 10);
    expect(events).toEqual([{ k: 'death', pid: 'a' }]);

    const view = engine.toView();
    // 1 bonus + 4 portée libérés, en plus du bonus déjà présent.
    expect(view.powerups).toHaveLength(6);
    expect(view.powerups.find((powerup) => powerup.id === 500)).toMatchObject({
      x: 4,
      y: 1,
      kind: 'range',
    });
    expect(view.powerups.filter((powerup) => powerup.kind === 'bomb')).toHaveLength(1);
    expect(view.powerups.filter((powerup) => powerup.kind === 'range')).toHaveLength(5);
    expect(new Set(view.powerups.map((powerup) => `${powerup.x},${powerup.y}`)).size).toBe(6);
    expect(view.players.find((player) => player.id === 'a')).toMatchObject({
      alive: false,
      bombs: BASE_BOMBS,
      range: BASE_RANGE,
      speed: 0,
    });
  });

  it('ne fait rien tomber quand le joueur éliminé n’avait aucun bonus', () => {
    const engine = createEngine({ playerIds: ['a', 'b', 'c'] });
    engine.eliminate('a', T0 + 10);
    expect(engine.toView().powerups).toHaveLength(0);
    expect(engine.players[0]).toMatchObject({ bombs: BASE_BOMBS, range: BASE_RANGE, speed: 0 });
  });
});

describe('Abandons et éliminations', () => {
  it('élimine un joueur parti et laisse les autres continuer', () => {
    const engine = createEngine({ playerIds: ['a', 'b', 'c'] });
    const events = engine.eliminate('b', T0 + 50);
    expect(events).toEqual([{ k: 'death', pid: 'b' }]);
    expect(engine.finished).toBe(false);
    expect(playerView(engine, 'b').alive).toBe(false);

    const finalEvents = engine.eliminate('c', T0 + 100);
    expect(finalEvents.map((event) => event.k)).toEqual(['death', 'results']);
    expect(engine.finished).toBe(true);
    expect(engine.winnerId).toBe('a');
  });

  it('termine la manche si un joueur est éliminé pendant le compte à rebours', () => {
    const engine = new GameEngine({
      playerIds: ['a', 'b'],
      now: T0,
      countdownMs: 2000,
      customBlocks: emptyBlocks(),
    });
    const events = engine.eliminate('a', T0 + 100);
    expect(engine.finished).toBe(true);
    expect(engine.winnerId).toBe('b');
    expect(events.map((event) => event.k)).toEqual(['death', 'results']);
    expect(engine.tick(T0 + 5000)).toEqual([]);
  });

  it('ignore les éliminations après la fin de la manche', () => {
    const engine = createEngine();
    engine.eliminate('a', T0 + 10);
    expect(engine.finished).toBe(true);
    expect(engine.eliminate('b', T0 + 20)).toEqual([]);
    expect(engine.winnerId).toBe('b');
  });
});

describe('Horloge et événements', () => {
  it('nettoie les explosions expirées sans affecter les vivants', () => {
    const engine = createEngine({ playerIds: ['a', 'b', 'c'] });
    engine.eliminate('a', T0 + 10); // b et c restent

    engine.requestBomb('b', T0 + 20);
    engine.tick(T0 + 20); // bombe en (13,11)
    expect(engine.bombs[0]).toMatchObject({ x: 13, y: 11 });

    // B s'éloigne de trois cases vers la gauche pour sortir de la portée (2).
    engine.setInput('b', DIR_LEFT);
    engine.tick(T0 + 55); // 13,11 -> 12,11
    engine.tick(T0 + 180); // 12,11 -> 11,11
    engine.tick(T0 + 305); // 11,11 -> 10,11
    engine.setInput('b', -1);
    engine.tick(T0 + 430); // arrivé en (10,11), arrêté
    expect(playerView(engine, 'b')).toMatchObject({ fromX: 10, toX: 10, fromY: 11, toY: 11 });

    const explodeAt = T0 + 20 + BOMB_FUSE_MS;
    engine.tick(explodeAt);
    expect(engine.explosions.length).toBeGreaterThan(0);
    expect(playerView(engine, 'b').alive).toBe(true);
    expect(engine.finished).toBe(false);

    engine.tick(explodeAt + EXPLOSION_MS);
    expect(engine.explosions).toHaveLength(0);
    expect(engine.finished).toBe(false);
  });

  it('ne produit des événements qu’une seule fois', () => {
    const engine = createEngine();
    engine.requestBomb('a', T0);
    expect(engine.tick(T0)).toEqual([{ k: 'bomb', pid: 'a' }]);
    expect(engine.tick(T0 + 33)).toEqual([]);
    expect(engine.tick(T0 + 66)).toEqual([]);
  });

  it('refuse les entrées invalides et les configurations impossibles', () => {
    expect(() => new GameEngine({ playerIds: [], now: T0 })).toThrow();
    expect(() => new GameEngine({ playerIds: ['a', 'a'], now: T0 })).toThrow();
    expect(() => new GameEngine({ playerIds: ['a'], now: T0, customBlocks: '0' })).toThrow();

    const engine = createEngine();
    engine.setInput('inconnu', 2 as Dir);
    engine.requestBomb('inconnu', T0);
    engine.tick(T0);
    expect(engine.toView().players.every((player) => player.alive)).toBe(true);
  });
});
