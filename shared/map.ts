import { GRID_H, GRID_W, MAX_PLAYERS } from './protocol.ts';

/** Coordonnées (x, y) d'une case de l'arène. */
export interface Cell {
  x: number;
  y: number;
}

export function inBounds(x: number, y: number): boolean {
  return x >= 0 && x < GRID_W && y >= 0 && y < GRID_H;
}

export function tileIndex(x: number, y: number): number {
  return y * GRID_W + x;
}

export function sameCell(ax: number, ay: number, bx: number, by: number): boolean {
  return ax === bx && ay === by;
}

/** Murs indestructibles : bordure de l'arène + piliers aux coordonnées paires. */
export function isHardWall(x: number, y: number): boolean {
  if (x === 0 || y === 0 || x === GRID_W - 1 || y === GRID_H - 1) return true;
  return x % 2 === 0 && y % 2 === 0;
}

/**
 * Ordre des coins attribués aux joueurs (0 à 3) :
 * haut-gauche, bas-droite, haut-droite, bas-gauche.
 */
export const SPAWN_POINTS: readonly Cell[] = [
  { x: 1, y: 1 },
  { x: GRID_W - 2, y: GRID_H - 2 },
  { x: GRID_W - 2, y: 1 },
  { x: 1, y: GRID_H - 2 },
];

const PROTECTED_CELLS: ReadonlySet<number> = (() => {
  const cells = new Set<number>();
  for (const spawn of SPAWN_POINTS) {
    cells.add(tileIndex(spawn.x, spawn.y));
    // Deux cases de couloir vers l'intérieur, pour permettre de démarrer.
    const towardX = spawn.x === 1 ? 1 : -1;
    const towardY = spawn.y === 1 ? 1 : -1;
    cells.add(tileIndex(spawn.x + towardX, spawn.y));
    cells.add(tileIndex(spawn.x, spawn.y + towardY));
  }
  return cells;
})();

/** Les abords immédiats des coins de départ ne reçoivent jamais de bloc. */
export function isProtectedCell(x: number, y: number): boolean {
  return PROTECTED_CELLS.has(tileIndex(x, y));
}

export function spawnForSlot(slot: number): Cell {
  return SPAWN_POINTS[slot % MAX_PLAYERS]!;
}
