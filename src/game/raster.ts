import type { PixelGrid } from './pixel.ts';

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
