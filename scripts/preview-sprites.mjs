/**
 * Planche de prévisualisation des sprites Kita (PNG).
 *   node scripts/preview-sprites.mjs [fichier-sortie.png]
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildKitaFrame, kitaPalette, KITA_W, KITA_H } from '../src/game/kita.ts';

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

const zoomMode = process.argv.includes('--zoom');
const outfile = process.argv[2] ?? 'sprites-preview.png';
const scale = zoomMode ? 16 : 8;
const cols = 12;
const rows = zoomMode ? 2 : 5;
const W = cols * KITA_W * scale;
const H = rows * KITA_H * scale;
const rgba = Buffer.alloc(W * H * 4);
// Fond damier sombre.
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const checker = ((x >> 4) + (y >> 4)) % 2 === 0;
    const [r, g, b] = checker ? hexToRgb('#2a2340') : hexToRgb('#31294c');
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = 255;
  }
}

function blit(grid, palette, ox, oy) {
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

if (zoomMode) {
  const shots = [
    [2, 0],
    [2, 1],
    [2, 2],
    [2, 3],
    [0, 0],
    [3, 0],
    [3, 1],
    [3, 2],
    [3, 3],
    [1, 0],
    [1, 1],
    [1, 0],
  ];
  shots.forEach(([dir, frame], index) => {
    const grid = buildKitaFrame(dir, frame);
    blit(grid, kitaPalette(0), index * KITA_W * scale, 0);
  });
  for (let color = 0; color < 6; color++) {
    blit(buildKitaFrame(2, 0), kitaPalette(color), color * KITA_W * scale, KITA_H * scale);
  }
} else {
  // Ligne 0 : face, 4 frames ; ligne 1 : dos, 4 frames ; ligne 2 : gauche, 4 frames.
  // Ligne 3 : droite ; ligne 4 : les 6 couleurs (face, frame 0).
  const views = [2, 0, 3, 1];
  for (let row = 0; row < 4; row++) {
    for (let frame = 0; frame < 4; frame++) {
      const grid = buildKitaFrame(views[row], frame);
      blit(grid, kitaPalette(0), frame * KITA_W * scale, row * KITA_H * scale);
    }
  }
  for (let color = 0; color < 6; color++) {
    const grid = buildKitaFrame(2, 0);
    blit(grid, kitaPalette(color), color * KITA_W * scale, 4 * KITA_H * scale);
  }
}

mkdirSync(dirname(outfile), { recursive: true });
writeFileSync(outfile, encodePng(W, H, rgba));
console.log(`Planche écrite : ${outfile} (${W}×${H})`);
