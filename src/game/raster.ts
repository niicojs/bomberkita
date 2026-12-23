import type { PixelGrid } from './pixel.ts';

type Rgb = readonly [number, number, number];

const HEX_PALETTES = new WeakMap<object, Map<string, Rgb>>();

function parseHexColor(color: string): Rgb | null {
  if (color.length !== 7 || color.charCodeAt(0) !== 35) return null;
  const value = Number.parseInt(color.slice(1), 16);
  if (Number.isNaN(value)) return null;
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function hexPalette(palette: Readonly<Record<string, string>>): Map<string, Rgb> {
  let cache = HEX_PALETTES.get(palette);
  if (!cache) {
    cache = new Map();
    for (const [key, color] of Object.entries(palette)) {
      const rgb = parseHexColor(color);
      if (rgb) cache.set(key, rgb);
    }
    HEX_PALETTES.set(palette, cache);
  }
  return cache;
}

/** Rend une grille de pixels dans un canvas hors écran (navigateur). */
export function gridToCanvas(
  grid: PixelGrid,
  palette: Readonly<Record<string, string>>,
  scale = 1,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = grid.width * scale;
  canvas.height = grid.height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = false;

  // Chemin rapide : écriture directe des pixels (un seul putImageData au lieu
  // d'un fillRect par pixel), beaucoup plus léger sur les petits appareils.
  if (scale === 1) {
    const cache = hexPalette(palette);
    const image = ctx.createImageData(grid.width, grid.height);
    const data = image.data;
    let fastPath = true;
    for (let y = 0; y < grid.height && fastPath; y++) {
      for (let x = 0; x < grid.width; x++) {
        const key = grid.get(x, y);
        if (key === '.') continue;
        const rgb = cache.get(key);
        if (!rgb) {
          fastPath = false;
          break;
        }
        const offset = (y * grid.width + x) * 4;
        data[offset] = rgb[0];
        data[offset + 1] = rgb[1];
        data[offset + 2] = rgb[2];
        data[offset + 3] = 255;
      }
    }
    if (fastPath) {
      ctx.putImageData(image, 0, 0);
      return canvas;
    }
  }

  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const key = grid.get(x, y);
      if (key === '.') continue;
      const color = palette[key];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  return canvas;
}

/** Dessine une grille de pixels directement dans un contexte 2D, à l'échelle demandée. */
export function drawGrid(
  ctx: CanvasRenderingContext2D,
  grid: PixelGrid,
  palette: Readonly<Record<string, string>>,
  x: number,
  y: number,
  scale = 1,
): void {
  for (let gy = 0; gy < grid.height; gy++) {
    for (let gx = 0; gx < grid.width; gx++) {
      const key = grid.get(gx, gy);
      if (key === '.') continue;
      const color = palette[key];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x + gx * scale, y + gy * scale, scale, scale);
    }
  }
}
