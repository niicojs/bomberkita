import type { ExplosionCellKind, MapTheme } from '../../shared/protocol.ts';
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
/*                          Thème Minecraft                                   */
/* -------------------------------------------------------------------------- */

const MC_FLOOR_PALETTE: Readonly<Record<string, string>> = {
  a: '#4c943a', // herbe A
  A: '#55a141', // herbe B
  l: '#7cc45b', // brins clairs
  s: '#3b7f31', // brins sombres
  d: '#2c6428', // touffe profonde
  f: '#ffe066', // fleur jaune
  w: '#fff7e0', // pétale clair
  p: '#ff8fa3', // fleur rose
};

function buildMinecraftFloor(variant: 0 | 1): PixelGrid {
  const g = new PixelGrid(16, 16);
  g.fillRect(0, 0, 16, 16, variant === 0 ? 'a' : 'A');

  // Texture d'herbe : petits brins épars, sans bordure marquée.
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const hash = (x * 7 + y * 13 + variant * 5) % 17;
      if (hash === 0) g.set(x, y, 'l');
      else if (hash === 5) g.set(x, y, 's');
      else if (hash === 11) g.set(x, y, 'd');
    }
  }

  if (variant === 0) {
    // Brins d'herbe plus marqués.
    g.fillRect(3, 5, 1, 2, 'l');
    g.set(4, 4, 'l');
    g.set(5, 6, 's');
    g.set(11, 10, 'l');
    g.set(12, 9, 'l');
    g.set(12, 11, 's');
  } else {
    // Petite fleur blanche/jaune et touffe.
    g.set(10, 4, 'w');
    g.set(11, 4, 'f');
    g.set(11, 5, 'f');
    g.set(10, 5, 'l');
    g.fillRect(4, 11, 2, 1, 's');
    g.set(5, 10, 'l');
    g.set(6, 11, 'l');
  }
  return g;
}

const MC_FLOOR_A = buildMinecraftFloor(0);
const MC_FLOOR_B = buildMinecraftFloor(1);

const MC_WALL_PALETTE: Readonly<Record<string, string>> = {
  o: '#1b1e23', // contour
  d: '#3d424a', // mortier sombre
  k: '#5a626c', // pierre ombre
  b: '#7a828c', // pierre
  l: '#9ba4ae', // pierre claire
  h: '#c3cbd4', // arête claire
  m: '#4f8a3c', // mousse
  M: '#35642c', // mousse sombre
};

function buildMinecraftWall(): PixelGrid {
  const g = new PixelGrid(16, 16);
  // Bloc de pierres taillées.
  g.fillRect(0, 0, 16, 16, 'o');
  g.fillRect(1, 1, 14, 14, 'b');
  g.fillRect(1, 1, 14, 1, 'h');
  g.fillRect(1, 1, 1, 14, 'l');
  g.fillRect(1, 14, 14, 1, 'd');
  g.fillRect(14, 1, 1, 14, 'd');
  g.fillRect(2, 2, 12, 1, 'l');
  g.fillRect(2, 2, 1, 12, 'l');

  // Joints horizontaux et verticaux décalés (appareil de briques).
  g.fillRect(1, 5, 14, 1, 'k');
  g.fillRect(1, 6, 14, 1, 'd');
  g.fillRect(1, 10, 14, 1, 'k');
  g.fillRect(1, 11, 14, 1, 'd');
  g.fillRect(4, 2, 1, 3, 'd');
  g.fillRect(4, 3, 1, 2, 'k');
  g.fillRect(11, 2, 1, 3, 'd');
  g.fillRect(11, 3, 1, 2, 'k');
  g.fillRect(8, 7, 1, 3, 'd');
  g.fillRect(8, 8, 1, 2, 'k');
  g.fillRect(3, 12, 1, 2, 'd');
  g.fillRect(12, 12, 1, 2, 'd');

  // Éclats de pierre.
  g.set(2, 3, 'h');
  g.set(7, 3, 'l');
  g.set(13, 8, 'l');
  g.set(5, 13, 'l');
  g.set(10, 13, 'k');

  // Mousse accrochée aux coins.
  g.set(1, 13, 'm');
  g.set(2, 14, 'M');
  g.set(1, 12, 'M');
  g.set(13, 2, 'm');
  g.set(12, 1, 'M');
  g.set(2, 7, 'm');
  g.set(13, 12, 'm');
  g.set(12, 13, 'M');
  return g;
}

const MC_WALL = buildMinecraftWall();

const MC_BLOCK_PALETTE: Readonly<Record<string, string>> = {
  o: '#2b1a10', // contour
  D: '#452a17', // terre profonde
  d: '#5f3c21', // terre sombre
  b: '#7d522e', // terre
  l: '#9b6a3c', // terre claire
  h: '#bd8650', // reflet terre
  m: '#2c5c26', // herbe sombre
  g: '#3f7d32', // herbe
  G: '#59a343', // herbe claire
  L: '#7cc95c', // reflet herbe
  r: '#8d949c', // caillou
  R: '#c3cbd4', // reflet caillou
};

function buildMinecraftBlock(): PixelGrid {
  const g = new PixelGrid(16, 16);
  g.fillRect(0, 0, 16, 16, 'o');
  g.fillRect(1, 1, 14, 14, 'b');
  g.fillRect(1, 1, 14, 1, 'l');
  g.fillRect(1, 1, 1, 14, 'l');
  g.fillRect(1, 14, 14, 1, 'D');
  g.fillRect(14, 1, 1, 14, 'D');

  // Couche d'herbe sur le dessus, bord irrégulier.
  g.fillRect(1, 1, 14, 3, 'g');
  g.fillRect(1, 1, 14, 1, 'G');
  g.set(2, 1, 'L');
  g.set(3, 1, 'L');
  g.set(10, 1, 'L');
  for (let x = 1; x <= 14; x++) {
    const dip = (x * 5) % 7;
    if (dip === 0) g.set(x, 4, 'g');
    else if (dip < 3) g.set(x, 4, 'm');
  }
  g.set(5, 3, 'L');
  g.set(12, 3, 'L');
  g.set(7, 2, 'G');

  // Mouchetures de terre.
  g.set(3, 7, 'l');
  g.set(4, 8, 'd');
  g.set(6, 6, 'h');
  g.set(9, 8, 'l');
  g.set(12, 6, 'd');
  g.set(2, 11, 'd');
  g.set(6, 10, 'l');
  g.set(7, 12, 'd');
  g.set(10, 11, 'h');
  g.set(13, 12, 'd');
  g.set(5, 13, 'h');
  g.set(11, 13, 'l');
  g.set(4, 12, 'D');

  // Petit caillou.
  g.fillRect(8, 10, 2, 1, 'r');
  g.set(8, 10, 'R');
  g.set(9, 11, 'D');
  return g;
}

const MC_BLOCK = buildMinecraftBlock();

/* -------------------------------------------------------------------------- */
/*                            Thème Jungle                                    */
/* -------------------------------------------------------------------------- */

const JUNGLE_FLOOR_PALETTE: Readonly<Record<string, string>> = {
  o: '#0e2118', // joint sombre
  a: '#1c3b2b', // mousse A
  A: '#214632', // mousse B
  l: '#2f5d3e', // biseau clair
  s: '#142b20', // biseau ombre
  d: '#173325', // motif sombre
  v: '#3c7a44', // brin de fougère
  V: '#5aa352', // pointe de fougère
  b: '#5a3d24', // brindille
  f: '#ff7b93', // fleur rose
  F: '#ffd166', // fleur jaune
  w: '#e8f0c8', // pétale clair
};

function buildJungleFloor(variant: 0 | 1): PixelGrid {
  const g = new PixelGrid(16, 16);
  g.fillRect(0, 0, 16, 16, 'o');
  g.fillRect(1, 1, 14, 14, variant === 0 ? 'a' : 'A');
  g.fillRect(1, 1, 14, 1, 'l');
  g.fillRect(1, 1, 1, 14, 'l');
  g.fillRect(1, 14, 14, 1, 's');
  g.fillRect(14, 1, 1, 14, 's');

  if (variant === 0) {
    // Mousse et petite fougère.
    g.set(4, 4, 'v');
    g.set(5, 5, 'V');
    g.set(4, 6, 'v');
    g.set(10, 10, 'v');
    g.set(11, 9, 'V');
    g.set(6, 11, 'd');
    g.set(7, 11, 'd');
    g.set(11, 4, 'd');
    g.set(3, 10, 'l');
  } else {
    // Fleur rose et brindille.
    g.set(10, 4, 'f');
    g.set(11, 3, 'w');
    g.set(10, 5, 'v');
    g.set(9, 5, 'v');
    g.set(5, 11, 'b');
    g.set(6, 10, 'b');
    g.set(7, 10, 'v');
    g.set(4, 4, 'F');
    g.set(12, 11, 'f');
    g.set(3, 8, 'd');
  }
  return g;
}

const JUNGLE_FLOOR_A = buildJungleFloor(0);
const JUNGLE_FLOOR_B = buildJungleFloor(1);

const JUNGLE_WALL_PALETTE: Readonly<Record<string, string>> = {
  o: '#19110a', // contour
  k: '#2b1b10', // écorce profonde
  d: '#3f2816', // écorce sombre
  b: '#5f3f23', // écorce
  l: '#80562f', // écorce claire
  h: '#a67140', // reflet écorce
  m: '#234f22', // feuillage sombre
  g: '#2f6b2a', // feuillage
  G: '#4f9a3c', // feuillage clair
  L: '#79c95a', // reflet feuille
  v: '#3d7a3a', // liane
};

function buildJungleWall(): PixelGrid {
  const g = new PixelGrid(16, 16);
  // Tronc d'arbre.
  g.fillRect(0, 0, 16, 16, 'o');
  g.fillRect(1, 1, 14, 14, 'b');
  g.fillRect(1, 1, 14, 1, 'l');
  g.fillRect(1, 1, 1, 14, 'l');
  g.fillRect(1, 14, 14, 1, 'd');
  g.fillRect(14, 1, 1, 14, 'd');

  // Veines d'écorce verticales.
  for (let y = 3; y <= 13; y++) {
    if (y % 3 === 0) {
      g.set(4, y, 'd');
      g.set(9, y, 'k');
      g.set(12, y, 'd');
    } else {
      g.set(3, y, 'l');
      g.set(7, y, 'd');
      g.set(11, y, 'l');
    }
  }
  g.set(5, 5, 'h');
  g.set(8, 8, 'h');
  g.set(10, 11, 'h');
  g.set(6, 12, 'k');

  // Canopée de feuilles sur le haut du tronc.
  g.fillRect(1, 1, 14, 2, 'g');
  g.fillRect(1, 1, 14, 1, 'G');
  g.set(2, 1, 'L');
  g.set(6, 1, 'L');
  g.set(7, 1, 'L');
  g.set(12, 1, 'L');
  g.set(3, 2, 'm');
  g.set(4, 2, 'G');
  g.set(8, 2, 'm');
  g.set(9, 2, 'G');
  g.set(13, 2, 'm');
  g.set(5, 3, 'v');
  g.set(10, 3, 'v');
  g.set(13, 4, 'v');
  g.set(2, 5, 'v');
  g.set(13, 7, 'v');
  g.set(2, 9, 'v');

  // Mousse sur l'écorce.
  g.set(1, 12, 'm');
  g.set(2, 13, 'm');
  g.set(13, 11, 'm');
  g.set(12, 13, 'm');
  g.set(4, 11, 'm');
  return g;
}

const JUNGLE_WALL = buildJungleWall();

const JUNGLE_BLOCK_PALETTE: Readonly<Record<string, string>> = {
  o: '#0c2213', // contour
  m: '#163a1e', // feuillage profond
  d: '#1f5427', // feuillage sombre
  b: '#2c7532', // feuillage
  l: '#429241', // feuillage clair
  h: '#63b34c', // reflet feuille
  H: '#8fd768', // pointe claire
  f: '#ff6b86', // fleur rose
  F: '#ffd166', // cœur jaune
  w: '#fff4d6', // pétale clair
};

function buildJungleBlock(): PixelGrid {
  const g = new PixelGrid(16, 16);
  // Buisson touffu aux coins arrondis (les coins laissent voir le sol).
  g.fillRect(2, 0, 12, 16, 'o');
  g.fillRect(0, 2, 16, 12, 'o');
  g.fillRect(1, 1, 14, 14, 'o');
  g.fillRect(2, 1, 12, 14, 'm');
  g.fillRect(1, 2, 14, 12, 'm');

  // Amas de feuillage.
  g.fillEllipse(5, 5, 3.4, 3.2, 'd');
  g.fillEllipse(10.5, 5.5, 3.6, 3.4, 'd');
  g.fillEllipse(8, 10, 4.2, 3.8, 'd');
  g.fillEllipse(5, 10.5, 2.8, 2.6, 'd');
  g.fillEllipse(11.5, 10.5, 2.6, 2.4, 'd');
  g.fillEllipse(5, 4.5, 2.8, 2.4, 'b');
  g.fillEllipse(10.5, 5, 3, 2.6, 'b');
  g.fillEllipse(8, 9.5, 3.6, 3.2, 'b');
  g.fillEllipse(5.5, 10.5, 2, 1.8, 'b');
  g.fillEllipse(11, 10.5, 2, 1.6, 'b');

  // Reflets et creux de feuilles.
  g.fillEllipse(4.5, 4, 1.4, 1.2, 'l');
  g.fillEllipse(10, 4.5, 1.6, 1.2, 'l');
  g.fillEllipse(7.5, 8.5, 1.8, 1.4, 'l');
  g.set(4, 3, 'H');
  g.set(5, 3, 'H');
  g.set(10, 4, 'H');
  g.set(11, 4, 'H');
  g.set(8, 8, 'H');
  g.set(7, 9, 'h');
  g.set(9, 10, 'h');
  g.set(3, 6, 'm');
  g.set(12, 8, 'm');
  g.set(6, 12, 'm');
  g.set(11, 12, 'm');
  g.set(8, 13, 'm');
  g.set(2, 7, 'l');
  g.set(13, 6, 'l');
  g.set(13, 11, 'l');
  g.set(3, 12, 'l');

  // Deux fleurs tropicales.
  g.set(11, 8, 'f');
  g.set(12, 8, 'f');
  g.set(11, 9, 'w');
  g.set(12, 9, 'f');
  g.set(5, 7, 'F');
  g.set(6, 7, 'F');
  g.set(5, 8, 'f');
  return g;
}

const JUNGLE_BLOCK = buildJungleBlock();

/* -------------------------------------------------------------------------- */
/*                        Jeux de tuiles par thème                            */
/* -------------------------------------------------------------------------- */

export interface ThemeTiles {
  floorA: PixelGrid;
  floorB: PixelGrid;
  wall: PixelGrid;
  block: PixelGrid;
  floorPalette: Readonly<Record<string, string>>;
  wallPalette: Readonly<Record<string, string>>;
  blockPalette: Readonly<Record<string, string>>;
  /** Couleurs des particules quand un bloc est détruit. */
  debris: readonly string[];
  /** Fond visible derrière l'arène pendant les secousses. */
  background: string;
}

export const THEME_TILES: Readonly<Record<MapTheme, ThemeTiles>> = {
  station: {
    floorA: FLOOR_A,
    floorB: FLOOR_B,
    wall: WALL,
    block: BLOCK,
    floorPalette: FLOOR_PALETTE,
    wallPalette: WALL_PALETTE,
    blockPalette: BLOCK_PALETTE,
    debris: [
      BLOCK_PALETTE.l!,
      BLOCK_PALETTE.b!,
      BLOCK_PALETTE.h!,
      BLOCK_PALETTE.d!,
      BLOCK_PALETTE.D!,
    ],
    background: '#0e0a1e',
  },
  minecraft: {
    floorA: MC_FLOOR_A,
    floorB: MC_FLOOR_B,
    wall: MC_WALL,
    block: MC_BLOCK,
    floorPalette: MC_FLOOR_PALETTE,
    wallPalette: MC_WALL_PALETTE,
    blockPalette: MC_BLOCK_PALETTE,
    debris: [
      MC_BLOCK_PALETTE.h!,
      MC_BLOCK_PALETTE.l!,
      MC_BLOCK_PALETTE.b!,
      MC_BLOCK_PALETTE.G!,
      MC_BLOCK_PALETTE.d!,
    ],
    background: '#1c2a1b',
  },
  jungle: {
    floorA: JUNGLE_FLOOR_A,
    floorB: JUNGLE_FLOOR_B,
    wall: JUNGLE_WALL,
    block: JUNGLE_BLOCK,
    floorPalette: JUNGLE_FLOOR_PALETTE,
    wallPalette: JUNGLE_WALL_PALETTE,
    blockPalette: JUNGLE_BLOCK_PALETTE,
    debris: [
      JUNGLE_BLOCK_PALETTE.h!,
      JUNGLE_BLOCK_PALETTE.l!,
      JUNGLE_BLOCK_PALETTE.b!,
      JUNGLE_BLOCK_PALETTE.f!,
      JUNGLE_BLOCK_PALETTE.d!,
    ],
    background: '#0c1c14',
  },
};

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
