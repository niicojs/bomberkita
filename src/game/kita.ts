import { PLAYER_COLORS, type Dir } from '../../shared/protocol.ts';
import { KITA_BASE_PALETTE, PixelGrid } from './pixel.ts';

export const KITA_W = 24;
export const KITA_H = 22;
export const KITA_FRAMES = 4;
/** Point d'ancrage (centre horizontal, bas des pieds) dans la grille 24×22. */
export const KITA_ANCHOR_X = 12;
export const KITA_ANCHOR_Y = 21;

export function kitaPalette(colorIndex: number): Record<string, string> {
  const color = PLAYER_COLORS[colorIndex] ?? PLAYER_COLORS[0]!;
  return { ...KITA_BASE_PALETTE, a: color.hex, A: color.dark, d: color.light };
}

interface Pose {
  /** Décalage vertical du corps (marche). */
  bob: number;
  /** Décalage des oreilles. */
  ear: number;
  /** Pied gauche / droit levés. */
  footL: number;
  footR: number;
  /** Pour la vue de profil : avancée des pieds. */
  stride: number;
}

const POSES: readonly Pose[] = [
  { bob: 0, ear: 0, footL: 0, footR: 0, stride: 0 },
  { bob: -1, ear: 0.35, footL: 1, footR: 0, stride: 1 },
  { bob: 0, ear: 0, footL: 0, footR: 0, stride: 0 },
  { bob: -1, ear: -0.35, footL: 0, footR: 1, stride: -1 },
];

function drawHorn(
  g: PixelGrid,
  cx: number,
  top: number,
  colors: readonly [string, string, string] = ['t', 'h', 'H'],
): void {
  // Capuchon arrondi + contour.
  g.fillRect(cx - 1, top, 3, 1, 'o');
  g.fillRect(cx - 2, top + 1, 5, 5, 'o');
  // Intérieur : reflet à gauche, ombre à droite.
  const [light, base, shadow] = colors;
  g.fillRect(cx - 1, top + 1, 1, 4, light);
  g.fillRect(cx, top + 1, 1, 4, base);
  g.fillRect(cx + 1, top + 1, 1, 4, shadow);
  g.set(cx - 1, top + 1, light);
  g.set(cx, top + 1, light);
}

function drawEar(g: PixelGrid, cx: number, cy: number, scale = 1): void {
  g.fillEllipse(cx, cy, 4.4 * scale, 5.2 * scale, 'o');
  g.fillEllipse(cx + 0.15, cy + 0.15, 3.7 * scale, 4.5 * scale, 'k');
  g.fillEllipse(cx + 0.45, cy + 0.3, 2.5 * scale, 3.3 * scale, 'q');
  // Petit reflet plus clair en haut de l'oreille.
  g.set(Math.floor(cx - 0.6), Math.floor(cy - 2.3 * scale), 'w');
}

function drawBody(g: PixelGrid, dy: number): void {
  const cy = 11.6 + dy;
  g.fillEllipse(12, cy, 8.3, 7.7, 'o');
  g.fillEllipse(12, cy, 7.3, 6.7, 'c');

  // Ombre portée en bas à droite, reflet en haut à gauche.
  for (let y = 4; y <= 19; y++) {
    for (let x = 4; x <= 19; x++) {
      if (g.get(x, y) !== 'c') continue;
      const px = x + 0.5 - 12;
      const py = y + 0.5 - cy;
      const diagonal = px + py;
      if (diagonal > 4.6) g.set(x, y, 's');
      else if (diagonal < -8.4) g.set(x, y, 'l');
    }
  }
}

function drawScarfBand(g: PixelGrid, dy: number, rowTop = 16): void {
  const cy = 11.6 + dy;
  for (let y = rowTop; y <= 19; y++) {
    for (let x = 4; x <= 19; x++) {
      const dx = (x + 0.5 - 12) / 7.3;
      const dyy = (y + 0.5 - cy) / 6.7;
      if (dx * dx + dyy * dyy > 1) continue;
      if (g.get(x, y) === 'o') continue;
      let color: string;
      if (y === rowTop) color = x < 9 ? 'd' : x > 15 ? 'A' : 'a';
      else if (y === rowTop + 1) color = x > 14 ? 'A' : x < 8 ? 'a' : 'a';
      else color = 'A';
      g.set(x, y, color);
    }
  }
}

function drawFeet(
  g: PixelGrid,
  left: { x: number; lift: number },
  right: { x: number; lift: number },
  y = 19,
): void {
  for (const foot of [left, right]) {
    const fy = y - foot.lift;
    g.fillRect(foot.x, fy, 5, 1, 'o');
    g.fillRect(foot.x, fy, 1, 3, 'o');
    g.fillRect(foot.x + 4, fy, 1, 3, 'o');
    g.fillRect(foot.x + 1, fy, 3, 2, 'A');
    g.set(foot.x + 1, fy, 'a');
    g.set(foot.x + 2, fy, 'a');
    g.fillRect(foot.x + 1, fy + 2, 3, 1, 'o');
  }
}

function drawKnot(g: PixelGrid, x: number, y: number): void {
  // Nœud du foulard.
  g.fillRect(x - 1, y - 1, 5, 5, 'o');
  g.fillRect(x, y, 3, 3, 'a');
  g.set(x, y, 'd');
  g.set(x + 1, y, 'd');
  g.set(x + 2, y + 1, 'A');
  g.set(x + 1, y + 2, 'A');
  g.fillRect(x, y + 2, 1, 1, 'A');
  // Pan tombant.
  const tx = x + 3;
  g.fillRect(tx, y + 1, 3, 3, 'o');
  g.fillRect(tx, y + 2, 2, 1, 'a');
  g.set(tx + 1, y + 3, 'A');
}

function drawFaceFront(g: PixelGrid, dy: number): void {
  const top = 9 + dy;

  // Taches de girafe sur le haut du crâne.
  g.fillEllipse(8.2, 6.4 + dy, 1.9, 1.3, 'h');
  g.set(8, 6 + dy, 't');
  g.set(7, 6 + dy, 't');
  g.fillEllipse(15.8, 6.4 + dy, 1.9, 1.3, 'h');
  g.set(15, 6 + dy, 't');
  g.set(16, 6 + dy, 't');
  g.fillEllipse(12, 5.5 + dy, 1.1, 0.8, 'h');
  g.set(11, 5 + dy, 't');

  // Yeux.
  for (const ex of [7, 15]) {
    g.fillRect(ex, top, 2, 3, 'e');
    g.set(ex, top, 'w');
    g.set(ex, top + 1, 'e');
    g.set(ex + 1, top + 2, 'e');
  }

  // Joues roses.
  g.fillRect(5, top + 4, 2, 1, 'k');
  g.fillRect(17, top + 4, 2, 1, 'k');
  g.set(5, top + 4, 'q');

  // Groin.
  const sy = 14.6 + dy;
  g.fillEllipse(12, sy + 0.35, 3.8, 2.5, 'P');
  g.fillEllipse(12, sy, 3.55, 2.25, 'p');
  g.fillRect(10, 13 + dy, 4, 1, 'q');
  g.fillRect(10, 14 + dy, 1, 2, 'n');
  g.fillRect(13, 14 + dy, 1, 2, 'n');
  g.set(12, 16 + dy, 'P');

  // Foulard.
  drawScarfBand(g, dy);
  drawKnot(g, 17, 16 + dy);
}

function drawFaceBack(g: PixelGrid, dy: number): void {
  // Taches sur le dos.
  g.fillEllipse(8.3, 7.2 + dy, 2.0, 1.6, 'h');
  g.set(8, 7 + dy, 't');
  g.set(7, 7 + dy, 't');
  g.fillEllipse(15.7, 7.2 + dy, 2.0, 1.6, 'h');
  g.set(15, 7 + dy, 't');
  g.set(16, 7 + dy, 't');
  g.fillEllipse(12, 10.2 + dy, 1.8, 1.4, 'h');
  g.set(11, 10 + dy, 't');
  g.fillEllipse(8.2, 12.2 + dy, 1.5, 1.3, 'h');
  g.fillEllipse(15.8, 12.2 + dy, 1.5, 1.3, 'h');

  // Petite queue en tire-bouchon (couleur du foulard).
  const tx = 10;
  const ty = 14 + dy;
  const curl = ['.aa.', 'a..a', 'a.a.', '.aa.'];
  curl.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      if (row.charAt(rx) === 'a') g.set(tx + rx, ty + ry, 'a');
    }
  });
  g.set(tx + 1, ty, 'd');
  g.set(tx + 3, ty + 1, 'A');
  g.set(tx + 1, ty + 3, 'A');

  drawScarfBand(g, dy);
  drawKnot(g, 16, 16 + dy);
}

function paintFront(frame: number): PixelGrid {
  const pose = POSES[frame % POSES.length]!;
  const g = new PixelGrid(KITA_W, KITA_H);
  const dy = pose.bob;
  drawHorn(g, 8, dy);
  drawHorn(g, 16, dy);
  drawEar(g, 4.6, 8.8 + dy + pose.ear);
  drawEar(g, 19.4, 8.8 + dy - pose.ear);
  drawBody(g, dy);
  drawFaceFront(g, dy);
  drawFeet(g, { x: 7, lift: pose.footL }, { x: 12, lift: pose.footR });
  return g;
}

function paintBack(frame: number): PixelGrid {
  const pose = POSES[frame % POSES.length]!;
  const g = new PixelGrid(KITA_W, KITA_H);
  const dy = pose.bob;
  drawHorn(g, 8, dy);
  drawHorn(g, 16, dy);
  drawEar(g, 4.6, 8.8 + dy + pose.ear);
  drawEar(g, 19.4, 8.8 + dy - pose.ear);
  drawBody(g, dy);
  drawFaceBack(g, dy);
  drawFeet(g, { x: 7, lift: pose.footR }, { x: 12, lift: pose.footL });
  return g;
}

function paintSide(frame: number): PixelGrid {
  // Vue de profil tournée vers la gauche ; la vue vers la droite est un miroir.
  const pose = POSES[frame % POSES.length]!;
  const g = new PixelGrid(KITA_W, KITA_H);
  const dy = pose.bob;

  // Queue tire-bouchon dans le dos.
  g.fillEllipse(20.5, 14.2 + dy, 2.0, 2.2, 'o');
  g.fillEllipse(20.4, 14.2 + dy, 1.4, 1.6, 'a');
  g.set(20, 13 + dy, 'd');
  g.set(21, 15 + dy, 'A');

  // Oreilles (arrière puis avant).
  drawEar(g, 15.4, 7.0 + dy - pose.ear, 0.92);
  drawEar(g, 9.0, 7.6 + dy + pose.ear, 1.0);

  // Cornes.
  drawHorn(g, 15, 1 + Math.max(0, dy + 1), ['h', 'h', 'H']);
  drawHorn(g, 8, dy);

  drawBody(g, dy);

  // Taches.
  g.fillEllipse(14.0, 6.6 + dy, 1.8, 1.3, 'h');
  g.set(14, 6 + dy, 't');
  g.set(13, 6 + dy, 't');
  g.fillEllipse(16.2, 10.6 + dy, 1.4, 1.7, 'h');
  g.set(16, 10 + dy, 't');

  // Œil.
  const top = 9 + dy;
  g.fillRect(7, top, 2, 3, 'e');
  g.set(7, top, 'w');
  g.set(7, top + 1, 'e');
  g.set(8, top + 2, 'e');

  // Joue rose.
  g.fillRect(9, top + 3, 2, 2, 'k');
  g.set(9, top + 3, 'q');

  // Groin qui dépasse.
  const sy = 14.6 + dy;
  g.fillEllipse(5.8, sy + 0.3, 4.0, 2.8, 'o');
  g.fillEllipse(5.6, sy, 3.4, 2.3, 'p');
  g.fillEllipse(5.8, sy + 0.35, 3.0, 1.8, 'P');
  g.fillEllipse(5.4, sy - 0.1, 2.8, 1.8, 'p');
  g.fillRect(3, 13 + dy, 2, 1, 'q');
  g.fillRect(3, 14 + dy, 1, 2, 'n');

  // Foulard + nœud dans le dos.
  drawScarfBand(g, dy);
  drawKnot(g, 16, 16 + dy);

  // Pattes.
  const stride = pose.stride;
  g.fillRect(12 + stride, 19, 5, 1, 'o');
  g.fillRect(12 + stride, 19, 1, 3, 'o');
  g.fillRect(16 + stride, 19, 1, 3, 'o');
  g.fillRect(13 + stride, 19, 3, 2, 'A');
  g.set(13 + stride, 19, 'a');
  g.set(14 + stride, 19, 'a');
  g.fillRect(13 + stride, 21, 3, 1, 'o');

  const fx = 6 - stride;
  const lift = pose.footL;
  const fy = 19 - lift;
  g.fillRect(fx, fy, 5, 1, 'o');
  g.fillRect(fx, fy, 1, 4, 'o');
  g.fillRect(fx + 4, fy, 1, 4, 'o');
  g.fillRect(fx + 1, fy, 3, 3, 'A');
  g.set(fx + 1, fy, 'a');
  g.set(fx + 2, fy, 'a');
  g.fillRect(fx + 1, fy + 3, 3, 1, 'o');

  return g;
}

/**
 * Construit la grille de pixels d'un Kita. `dir` suit le protocole (0 haut, 1 droite, 2 bas, 3 gauche).
 * Les couleurs de joueur (a/A/d) sont remplacées au moment du rendu via `kitaPalette`.
 */
export function buildKitaFrame(dir: Dir, frame: number): PixelGrid {
  if (dir === 0) return paintBack(frame);
  if (dir === 2) return paintFront(frame);
  if (dir === 3) return paintSide(frame);
  return paintSide(frame).mirrored();
}
