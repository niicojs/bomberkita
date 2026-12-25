/**
 * Aperçu d'une scène d'arène (PNG) : sols, murs, blocs, bonus, bombe et Kitas.
 *   node scripts/preview-scene.mjs [fichier-sortie.png]
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { isHardWall, SPAWN_POINTS, tileIndex } from '../shared/map.ts';
import { GRID_H, GRID_W, MAP_THEMES } from '../shared/protocol.ts';
import {
  buildKitaFrame,
  KITA_ANCHOR_X,
  KITA_ANCHOR_Y,
  KITA_H,
  KITA_W,
  kitaPalette,
} from '../src/game/kita.ts';
import { BOMB, BOMB_PALETTE, THEME_TILES } from '../src/game/tiles.ts';
import { BADGE_SIZE, buildBadgeArt } from '../src/game/icons.ts';

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc ^= buffer[i];
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
function hexToRgb(hex) {
  const value = parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

const outfile = process.argv[2] ?? '.preview/scene.png';
const themeName =
  process.argv[3] && MAP_THEMES.includes(process.argv[3]) ? process.argv[3] : 'station';
const tiles = THEME_TILES[themeName];
const scale = 5;
const W = GRID_W * 16 * scale;
const H = GRID_H * 16 * scale;
const rgba = Buffer.alloc(W * H * 4);
const [bgR, bgG, bgB] = hexToRgb(tiles.background);
for (let i = 0; i < W * H; i++) {
  rgba[i * 4] = bgR;
  rgba[i * 4 + 1] = bgG;
  rgba[i * 4 + 2] = bgB;
  rgba[i * 4 + 3] = 255;
}

function blitGrid(grid, palette, ox, oy) {
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const key = grid.get(x, y);
      if (key === '.') continue;
      const color = palette[key];
      if (!color) continue;
      const [r, g, b] = hexToRgb(color);
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const px = ox + x * scale + sx;
          const py = oy + y * scale + sy;
          if (px < 0 || py < 0 || px >= W || py >= H) continue;
          const i = (py * W + px) * 4;
          rgba[i] = r;
          rgba[i + 1] = g;
          rgba[i + 2] = b;
          rgba[i + 3] = 255;
        }
      }
    }
  }
}

// Petit générateur pseudo-aléatoire pour la démo.
let seed = 20261223;
function rnd() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 0x100000000;
}
const spawnSet = new Set(SPAWN_POINTS.map((s) => tileIndex(s.x, s.y)));

function drawTile(grid, palette, tx, ty) {
  blitGrid(grid, palette, tx * 16 * scale, ty * 16 * scale);
}

for (let ty = 0; ty < GRID_H; ty++) {
  for (let tx = 0; tx < GRID_W; tx++) {
    if (isHardWall(tx, ty)) {
      drawTile(tiles.wall, tiles.wallPalette, tx, ty);
      continue;
    }
    drawTile((tx + ty) % 2 === 0 ? tiles.floorA : tiles.floorB, tiles.floorPalette, tx, ty);
    if (spawnSet.has(tileIndex(tx, ty))) continue;
    // Couloirs de départ dégagés.
    const nearSpawn = SPAWN_POINTS.some((s) => Math.abs(s.x - tx) + Math.abs(s.y - ty) <= 1);
    if (!nearSpawn && rnd() < 0.68) {
      drawTile(tiles.block, tiles.blockPalette, tx, ty);
    }
  }
}

// Bonus.
const powerups = [
  { kind: 'bomb', x: 7, y: 1 },
  { kind: 'range', x: 9, y: 1 },
  { kind: 'speed', x: 9, y: 3 },
  { kind: 'bomb', x: 5, y: 5 },
];
for (const p of powerups) {
  // Halo.
  for (let sy = 0; sy < 16 * scale; sy++) {
    for (let sx = 0; sx < 16 * scale; sx++) {
      const px = p.x * 16 * scale + sx;
      const py = p.y * 16 * scale + sy;
      const cx = px - (p.x * 16 + 8) * scale;
      const cy = py - (p.y * 16 + 8) * scale;
      if (cx * cx + cy * cy < (7 * scale) ** 2) {
        const i = (py * W + px) * 4;
        rgba[i] = Math.min(255, rgba[i] + 40);
        rgba[i + 1] = Math.min(255, rgba[i + 1] + 26);
        rgba[i + 2] = Math.min(255, rgba[i + 2] + 70);
      }
    }
  }
  const art = buildBadgeArt(p.kind);
  blitGrid(art.grid, art.palette, (p.x * 16 + 1) * scale, (p.y * 16 + 1) * scale);
}

// Bombes.
for (const b of [
  { x: 7, y: 3 },
  { x: 3, y: 5 },
]) {
  blitGrid(BOMB, BOMB_PALETTE, b.x * 16 * scale, b.y * 16 * scale);
}

// Kitas.
const kites = [
  { color: 0, dir: 2, x: 1, y: 1 },
  { color: 1, dir: 3, x: 13, y: 1 },
  { color: 3, dir: 0, x: 11, y: 1 },
  { color: 4, dir: 2, x: 13, y: 11 },
  { color: 5, dir: 1, x: 1, y: 11 },
];
for (const k of kites) {
  const grid = buildKitaFrame(k.dir, 0);
  const ox = (k.x * 16 + 8 - KITA_ANCHOR_X) * scale;
  const oy = (k.y * 16 + 16 + 1 - KITA_ANCHOR_Y) * scale;
  blitGrid(grid, kitaPalette(k.color), ox, oy);
}

mkdirSync(dirname(outfile), { recursive: true });
writeFileSync(outfile, encodePng(W, H, rgba));
console.log(
  `Scène écrite : ${outfile} (${W}×${H}) — thème ${themeName}, Kita ${KITA_W}×${KITA_H}, badge ${BADGE_SIZE}`,
);
