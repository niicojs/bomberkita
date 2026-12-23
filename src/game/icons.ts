import type { EmoteId, PowerupType } from '../../shared/protocol.ts';
import { PixelGrid } from './pixel.ts';

/* -------------------------------------------------------------------------- */
/*                              Petites icônes                                */
/* -------------------------------------------------------------------------- */

const ICON_PALETTE: Readonly<Record<string, string>> = {
  d: '#1c1333',
  w: '#fff7e6',
  y: '#ffe066',
  Y: '#fff3b0',
  r: '#ff6b4a',
  R: '#c9342b',
  g: '#3ddc97',
  b: '#4cc9f0',
  B: '#b3ebff',
  k: '#ff5d8f',
  K: '#ffb3cd',
  o: '#1c1333',
  s: '#b98a2e',
};

export const GLYPH_BOMB = PixelGrid.fromRows([
  '.....yy..',
  '....y....',
  '..dddd...',
  '.dwwddd..',
  'dwwddddd.',
  'dwdddddd.',
  'ddddddd..',
  '.ddddd...',
  '..ddd....',
]);

export const GLYPH_FLAME = PixelGrid.fromRows([
  '....y....',
  '...yy....',
  '...yry...',
  '..yyrry..',
  '.yyrrryy.',
  '.yrrwwry.',
  'yyrwwwwry',
  'yyrwwwwry',
  '..yyryy..',
]);

export const GLYPH_SPEED = PixelGrid.fromRows([
  '....ww...',
  '...ww....',
  '..ww.....',
  '.wwwwww..',
  '...www...',
  '..www....',
  '.www.....',
  '.ww......',
  '.w.......',
]);

const PLUS_5 = PixelGrid.fromRows(['..w..', '..w..', 'wwwww', '..w..', '..w..']);

const HEART = PixelGrid.fromRows([
  '..oo...oo..',
  '.okko.okko.',
  'okkkkokkkko',
  'okwkkkkkkko',
  'okkkkkkkkko',
  '.okkkkkkko.',
  '..okkkkko..',
  '...okkko...',
  '....oko....',
  '.....o.....',
]);

/* -------------------------------------------------------------------------- */
/*                               Badges bonus                                 */
/* -------------------------------------------------------------------------- */

const BADGE_STYLES: Record<
  PowerupType,
  { base: string; light: string; dark: string; hi: string; glyph: PixelGrid }
> = {
  bomb: {
    base: '#7c3aed',
    light: '#a879ff',
    dark: '#47209a',
    hi: '#e3d4ff',
    glyph: GLYPH_BOMB,
  },
  range: {
    base: '#f97316',
    light: '#ffb15c',
    dark: '#a8430d',
    hi: '#ffe4bf',
    glyph: GLYPH_FLAME,
  },
  speed: {
    base: '#0fa8a8',
    light: '#5be0d0',
    dark: '#076464',
    hi: '#d2fff7',
    glyph: GLYPH_SPEED,
  },
};

export const BADGE_SIZE = 14;

export interface BadgeArt {
  grid: PixelGrid;
  palette: Record<string, string>;
}

/** Construit le badge pixel art d'un bonus (14×14). */
export function buildBadgeArt(kind: PowerupType): BadgeArt {
  const style = BADGE_STYLES[kind];
  const palette: Record<string, string> = {
    ...ICON_PALETTE,
    b: style.base,
    l: style.light,
    k: style.dark,
    h: style.hi,
    o: '#1c1333',
    w: '#fff7e6',
  };
  const g = new PixelGrid(BADGE_SIZE, BADGE_SIZE);

  // Contour à coins arrondis.
  g.fillRect(2, 0, 10, 14, 'o');
  g.fillRect(0, 2, 14, 10, 'o');
  // Remplissage.
  g.fillRect(2, 1, 10, 12, 'b');
  g.fillRect(1, 2, 12, 10, 'b');
  // Reflet haut / gauche.
  g.fillRect(2, 1, 10, 1, 'l');
  g.fillRect(1, 2, 1, 10, 'l');
  g.fillRect(2, 2, 2, 1, 'h');
  g.set(2, 2, 'h');
  // Ombre bas / droite.
  g.fillRect(2, 12, 10, 1, 'k');
  g.fillRect(12, 2, 1, 10, 'k');

  // Icône centrée (9×9) légèrement décalée en haut à gauche.
  const glyph = style.glyph;
  for (let y = 0; y < glyph.height; y++) {
    for (let x = 0; x < glyph.width; x++) {
      const ch = glyph.get(x, y);
      if (ch === '.') continue;
      g.set(x + 2, y + 1, ch);
    }
  }

  // Petit « + » en bas à droite, détouré.
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 5; x++) {
      if (PLUS_5.get(x, y) !== '.') g.set(x + 10, y + 10, 'o');
    }
  }
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 5; x++) {
      if (PLUS_5.get(x, y) !== '.') g.set(x + 9, y + 9, 'w');
    }
  }
  return { grid: g, palette };
}

/* -------------------------------------------------------------------------- */
/*                                  Émotes                                    */
/* -------------------------------------------------------------------------- */

export interface EmoteArt {
  grid: PixelGrid;
  palette: Record<string, string>;
}

const FACE_PALETTE: Record<string, string> = {
  ...ICON_PALETTE,
  o: '#1c1333',
  d: '#1c1333',
  q: '#ffc2a8',
  Q: '#b82f2a',
};

function emoteFace(kind: 'laugh' | 'angry' | 'oops'): PixelGrid {
  const g = new PixelGrid(13, 13);
  const style =
    kind === 'laugh'
      ? { base: 'y', light: 'Y', cheek: 'r' }
      : kind === 'angry'
        ? { base: 'r', light: 'q', cheek: 'Q' }
        : { base: 'b', light: 'B', cheek: 'k' };

  g.fillEllipse(6.5, 6.5, 6.3, 6.3, 'o');
  g.fillEllipse(6.5, 6.5, 5.4, 5.4, style.base);

  // Reflet en haut à gauche.
  for (let y = 2; y <= 6; y++) {
    for (let x = 2; x <= 6; x++) {
      if (g.get(x, y) !== style.base) continue;
      if (x + y <= 7) g.set(x, y, style.light);
    }
  }

  if (kind === 'laugh') {
    // Yeux rieurs (arcs).
    for (const ex of [3, 8]) {
      g.set(ex, 6, 'd');
      g.set(ex + 1, 5, 'd');
      g.set(ex + 2, 6, 'd');
      g.set(ex + 1, 6, 'd');
    }
    // Grande bouche ouverte.
    g.fillEllipse(6.5, 8.8, 2.9, 2.2, 'd');
    g.fillEllipse(6.5, 9.6, 1.9, 1.1, 'r');
    g.fillRect(5, 7, 3, 1, 'w');
    // Joues.
    g.set(2, 8, 'r');
    g.set(10, 8, 'r');
  } else if (kind === 'angry') {
    // Sourcils fâchés.
    for (const [x, y] of [
      [2, 4],
      [3, 4],
      [4, 5],
      [5, 5],
      [7, 5],
      [8, 5],
      [9, 4],
      [10, 4],
    ] as const) {
      g.set(x, y, 'd');
    }
    // Yeux.
    g.fillRect(4, 6, 2, 2, 'd');
    g.fillRect(7, 6, 2, 2, 'd');
    g.set(4, 6, 'w');
    g.set(7, 6, 'w');
    // Front plissé.
    g.set(6, 4, 'Q');
    g.set(6, 5, 'Q');
    // Bouche fâchée.
    for (const [x, y] of [
      [4, 10],
      [5, 9],
      [6, 9],
      [7, 9],
      [8, 9],
      [9, 10],
    ] as const) {
      g.set(x, y, 'd');
    }
  } else {
    // Yeux écarquillés.
    g.fillEllipse(4.2, 5.8, 2.0, 2.2, 'w');
    g.fillEllipse(8.8, 5.8, 2.0, 2.2, 'w');
    g.fillRect(4, 6, 1, 2, 'd');
    g.fillRect(8, 6, 1, 2, 'd');
    g.set(4, 5, 'd');
    g.set(8, 5, 'd');
    // Petite bouche ronde.
    g.fillEllipse(6.5, 9.6, 1.2, 1.5, 'd');
    // Goutte de sueur.
    g.set(11, 2, 'w');
    g.set(11, 3, 'B');
    g.set(10, 4, 'B');
    // Joues.
    g.set(2, 9, 'K');
    g.set(10, 9, 'K');
  }
  return g;
}

const EMOTE_BUILDERS: Record<EmoteId, () => EmoteArt> = {
  gg: () => ({ grid: HEART, palette: { ...ICON_PALETTE } }),
  laugh: () => ({ grid: emoteFace('laugh'), palette: { ...FACE_PALETTE } }),
  angry: () => ({ grid: emoteFace('angry'), palette: { ...FACE_PALETTE } }),
  oops: () => ({ grid: emoteFace('oops'), palette: { ...FACE_PALETTE } }),
};

const emoteCache = new Map<EmoteId, EmoteArt>();

export function getEmoteArt(id: EmoteId): EmoteArt {
  let art = emoteCache.get(id);
  if (!art) {
    art = EMOTE_BUILDERS[id]();
    emoteCache.set(id, art);
  }
  return art;
}

export { ICON_PALETTE, PLUS_5 };
