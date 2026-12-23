import type { ExplosionCellKind } from '../../shared/protocol.ts';
import { PixelGrid } from './pixel.ts';

export const TILE_SIZE = 16;

/* -------------------------------------------------------------------------- */
/*                                  Sol                                       */
/* -------------------------------------------------------------------------- */

export const FLOOR_PALETTE: Readonly<Record<string, string>> = {
  o: '#130e27', // joint sombre
  a: '#272045', // dalle A
  A: '#2c244d', // dalle B (plus claire)
  l: '#3c3269', // biseau clair
  s: '#1a1434', // biseau ombre
  r: '#6f5fb0', // rivet
  R: '#c0963a', // rivet laiton
  d: '#1e1838', // motif sombre
  m: '#2f8a83', // éclat menthe
};

function buildFloor(variant: 0 | 1): PixelGrid {
  const g = new PixelGrid(16, 16);
  g.fillRect(0, 0, 16, 16, 'o');
  g.fillRect(1, 1, 14, 14, variant === 0 ? 'a' : 'A');
  // Biseaux.
  g.fillRect(1, 1, 14, 1, 'l');
  g.fillRect(1, 1, 1, 14, 'l');
  g.fillRect(1, 14, 14, 1, 's');
  g.fillRect(14, 1, 1, 14, 's');

  if (variant === 0) {
    // Petite mosaïque centrale discrète.
    g.fillRect(7, 7, 2, 2, 'd');
    g.set(7, 7, 'l');
    g.set(10, 4, 'r');
    g.set(5, 11, 'r');
  } else {
    // Quatre rivets + carreau central.
    g.set(3, 3, 'r');
    g.set(12, 3, 'r');
    g.set(3, 12, 'r');
    g.set(12, 12, 'r');
    g.fillRect(7, 7, 2, 2, 'l');
    g.set(7, 7, 'm');
    g.set(8, 8, 'l');
    g.set(12, 3, 'R');
  }
  return g;
}

export const FLOOR_A = buildFloor(0);
export const FLOOR_B = buildFloor(1);

/* -------------------------------------------------------------------------- */
/*                             Murs indestructibles                           */
/* -------------------------------------------------------------------------- */

export const WALL_PALETTE: Readonly<Record<string, string>> = {
  o: '#070a16',
  d: '#10233c',
  b: '#1d4068',
  l: '#2f68a0',
  h: '#62aee2',
  y: '#ffd23f',
  Y: '#fff0a0',
  u: '#b47d1c',
  r: '#bcd7f2',
  k: '#0c1a2d',
};

function buildWall(): PixelGrid {
  const g = new PixelGrid(16, 16);
  // Coffre en acier bleu.
  g.fillRect(0, 0, 16, 16, 'o');
  g.fillRect(1, 1, 14, 14, 'b');
  // Biseaux.
  g.fillRect(1, 1, 14, 1, 'h');
  g.fillRect(1, 2, 14, 1, 'l');
  g.fillRect(1, 1, 1, 14, 'l');
  g.fillRect(2, 1, 1, 14, 'l');
  g.fillRect(1, 13, 14, 2, 'd');
  g.fillRect(13, 1, 2, 14, 'd');
  // Panneau central.
  g.fillRect(3, 3, 10, 10, 'k');
  g.fillRect(4, 4, 8, 8, 'b');
  g.fillRect(4, 4, 8, 1, 'l');
  g.fillRect(4, 4, 1, 8, 'l');
  g.fillRect(4, 11, 8, 1, 'd');
  g.fillRect(11, 4, 1, 8, 'd');
  // Diamant de danger jaune.
  for (let y = 4; y <= 11; y++) {
    for (let x = 4; x <= 11; x++) {
      const dist = Math.abs(x - 7.5) + Math.abs(y - 7.5);
      if (dist > 4.2) continue;
      let color = 'y';
      if (x + y <= 12) color = 'Y';
      else if (x + y >= 17) color = 'u';
      g.set(x, y, color);
    }
  }
  // Éclair / boulon central.
  g.set(7, 7, 'k');
  g.set(8, 7, 'k');
  g.set(8, 8, 'k');
  g.set(9, 8, 'k');
  // Rivets aux coins.
  g.set(2, 2, 'r');
  g.set(13, 2, 'r');
  g.set(2, 13, 'r');
  g.set(13, 13, 'r');
  return g;
}

export const WALL = buildWall();

/* -------------------------------------------------------------------------- */
/*                            Blocs destructibles                             */
/* -------------------------------------------------------------------------- */

export const BLOCK_PALETTE: Readonly<Record<string, string>> = {
  o: '#2a0e22',
  b: '#b6473f',
  l: '#e97b54',
  h: '#ffb680',
  d: '#7c2a39',
  D: '#5a1d30',
  m: '#48152a',
  L: '#f69a6e',
};

function buildBlock(): PixelGrid {
  const g = new PixelGrid(16, 16);
  g.fillRect(0, 0, 16, 16, 'o');
  g.fillRect(1, 1, 14, 14, 'b');
  // Biseaux clairs.
  g.fillRect(1, 1, 14, 2, 'l');
  g.fillRect(1, 1, 2, 14, 'l');
  g.fillRect(2, 2, 3, 2, 'h');
  g.set(2, 2, 'h');
  g.set(1, 1, 'h');
  // Biseaux sombres.
  g.fillRect(1, 12, 14, 3, 'd');
  g.fillRect(12, 1, 3, 14, 'd');
  g.fillRect(13, 13, 2, 2, 'D');

  // Joints de briques.
  for (let x = 2; x <= 13; x++) {
    g.set(x, 6, 'm');
    g.set(x, 11, 'm');
  }
  for (let y = 3; y <= 5; y++) g.set(7, y, 'm');
  for (let y = 7; y <= 10; y++) {
    g.set(4, y, 'm');
    g.set(11, y, 'm');
  }
  for (let y = 12; y <= 13; y++) g.set(8, y, 'm');
  // Petits reflets sur les briques.
  g.set(3, 5, 'h');
  g.set(6, 5, 'L');
  g.set(9, 10, 'L');
  g.set(13, 10, 'D');
  return g;
}

export const BLOCK = buildBlock();

/* -------------------------------------------------------------------------- */
/*                                  Bombe                                     */
/* -------------------------------------------------------------------------- */

export const BOMB_PALETTE: Readonly<Record<string, string>> = {
  o: '#0a0716',
  b: '#1f1a35',
  H: '#3a3262',
  h: '#776bc6',
  w: '#f4efff',
  m: '#8f97b8',
  M: '#4c5375',
  f: '#d89632',
  F: '#ffe066',
  s: '#fffbe6',
  S: '#07050f',
};

export const BOMB_BLINK_PALETTE: Readonly<Record<string, string>> = {
  ...BOMB_PALETTE,
  b: '#5b1d3e',
  H: '#922f54',
  h: '#ff9370',
  w: '#fff1d6',
  o: '#170618',
};

function buildBomb(): PixelGrid {
  const g = new PixelGrid(16, 16);
  // Ombre au sol.
  g.fillEllipse(8, 14.2, 5.0, 1.4, 'S');
  // Sphère.
  g.fillEllipse(8, 9.0, 5.8, 5.6, 'o');
  g.fillEllipse(8, 9.0, 4.9, 4.7, 'b');
  g.fillEllipse(6.2, 7.1, 2.0, 1.6, 'H');
  g.fillRect(5, 6, 2, 2, 'h');
  g.set(5, 6, 'w');
  g.set(7, 11, 'H');
  g.set(8, 12, 'H');
  // Embout métallique.
  g.fillRect(7, 2, 4, 3, 'o');
  g.fillRect(8, 2, 2, 2, 'm');
  g.set(8, 2, 'M');
  g.set(9, 3, 'M');
  // Mèche.
  g.set(11, 2, 'f');
  g.set(12, 1, 'f');
  g.set(13, 0, 'F');
  g.set(14, 0, 's');
  g.set(13, 1, 'F');
  g.set(12, 0, 'f');
  return g;
}

export const BOMB = buildBomb();

/* -------------------------------------------------------------------------- */
/*                                Explosions                                  */
/* -------------------------------------------------------------------------- */

export const EXPLOSION_COLORS = {
  outer: '#ff4b3e',
  mid: '#ff9f1c',
  inner: '#ffe066',
  core: '#fffbe6',
  ember: '#c92d3a',
  smoke: '#6b4a86',
} as const;

/** Palette de grille des flammes (convertie ensuite en canvas par l'atlas). */
export const EXPLOSION_PALETTE: Readonly<Record<string, string>> = {
  o: EXPLOSION_COLORS.outer,
  m: EXPLOSION_COLORS.mid,
  i: EXPLOSION_COLORS.inner,
  c: EXPLOSION_COLORS.core,
};

/**
 * Motif de flamme par type de case (coordonnées locales 0..15).
 * Renvoie une grille mise en cache : le renderer dessine un sprite pré-rendu.
 */
export function buildExplosionGrid(kind: ExplosionCellKind, frame: 0 | 1): PixelGrid {
  const g = new PixelGrid(16, 16);
  const r = (x: number, y: number, w: number, h: number, color: string) => {
    g.fillRect(x, y, w, h, color);
  };
  const jitter = frame === 0 ? 0 : 1;
  const horizontal = kind === 'h' || kind === 'end-left' || kind === 'end-right';
  const vertical = kind === 'v' || kind === 'end-up' || kind === 'end-down';

  if (kind === 'center') {
    // Boule de feu centrale.
    r(2, 2, 12, 12, 'o');
    r(1, 4, 14, 8, 'o');
    r(4, 1, 8, 14, 'o');
    r(3, 3, 10, 10, 'm');
    r(2, 5, 12, 6, 'm');
    r(5, 2, 6, 12, 'm');
    r(5, 4, 6, 8, 'i');
    r(4, 6, 8, 4, 'i');
    r(6, 6, 4 + jitter, 4, 'c');
  } else {
    // Bras de flamme : cœur clair + bords ondulés.
    if (horizontal) {
      r(0, 4, 16, 8, 'm');
      r(0, 3, 16, 2, 'o');
      r(0, 11, 16, 2, 'o');
      r(0, 6, 16, 4, 'i');
      if (frame === 1) {
        r(3, 2, 3, 1, 'o');
        r(9, 13, 3, 1, 'o');
      } else {
        r(6, 2, 3, 1, 'o');
        r(2, 13, 3, 1, 'o');
      }
      if (kind === 'end-left') {
        // Pointe à gauche.
        r(0, 5, 4, 6, 'o');
        r(1, 6, 4, 4, 'i');
        r(0, 7, 2, 2, 'm');
      } else if (kind === 'end-right') {
        r(12, 5, 4, 6, 'o');
        r(11, 6, 4, 4, 'i');
        r(14, 7, 2, 2, 'm');
      }
    } else if (vertical) {
      r(4, 0, 8, 16, 'm');
      r(3, 0, 2, 16, 'o');
      r(11, 0, 2, 16, 'o');
      r(6, 0, 4, 16, 'i');
      if (frame === 1) {
        r(2, 3, 1, 3, 'o');
        r(13, 9, 1, 3, 'o');
      } else {
        r(2, 6, 1, 3, 'o');
        r(13, 2, 1, 3, 'o');
      }
      if (kind === 'end-up') {
        r(5, 0, 6, 4, 'o');
        r(6, 1, 4, 4, 'i');
        r(7, 0, 2, 2, 'm');
      } else if (kind === 'end-down') {
        r(5, 12, 6, 4, 'o');
        r(6, 11, 4, 4, 'i');
        r(7, 14, 2, 2, 'm');
      }
    }
    // Cœur blanc.
    if (horizontal) {
      r(2, 7, 12, 2, 'c');
    } else {
      r(7, 2, 2, 12, 'c');
    }
  }
  return g;
}

export const EXPLOSION_KINDS: readonly ExplosionCellKind[] = [
  'center',
  'h',
  'v',
  'end-up',
  'end-right',
  'end-down',
  'end-left',
];

/** Ancienne API de dessin direct (conservée pour les aperçus / usages ponctuels). */
export function drawExplosionCell(
  ctx: CanvasRenderingContext2D,
  kind: ExplosionCellKind,
  px: number,
  py: number,
  frame: 0 | 1,
  fade: number,
): void {
  const grid = buildExplosionGrid(kind, frame);
  const prevAlpha = ctx.globalAlpha;
  ctx.globalAlpha = prevAlpha * fade;
  let lastKey = '';
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const key = grid.get(x, y);
      if (key === '.') continue;
      if (key !== lastKey) {
        lastKey = key;
        ctx.fillStyle = EXPLOSION_PALETTE[key] ?? EXPLOSION_COLORS.inner;
      }
      ctx.fillRect(px + x, py + y, 1, 1);
    }
  }
  ctx.globalAlpha = 1;
}
