import type { Dir, EmoteId, PowerupType } from '../../shared/protocol.ts';
import { art } from '../game/art.ts';

/** Crée un canvas contenant un sprite de Kita (à mettre à l'échelle via CSS). */
export function createKitaCanvas(
  colorIndex: number,
  options: { dir?: Dir; frame?: number; className?: string } = {},
): HTMLCanvasElement {
  const { dir = 2, frame = 0, className = 'kita-canvas' } = options;
  const source = art.getKita(colorIndex, dir, frame);
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  canvas.className = className;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, 0, 0);
  }
  return canvas;
}

/** Redessine un canvas existant avec le Kita d'une couleur donnée. */
export function paintKitaCanvas(
  canvas: HTMLCanvasElement,
  colorIndex: number,
  dir: Dir = 2,
  frame = 0,
): void {
  const source = art.getKita(colorIndex, dir, frame);
  if (canvas.width !== source.width) canvas.width = source.width;
  if (canvas.height !== source.height) canvas.height = source.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0);
}

export function createBadgeCanvas(
  kind: PowerupType,
  className = 'badge-canvas',
): HTMLCanvasElement {
  const source = art.getBadge(kind);
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  canvas.className = className;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, 0, 0);
  }
  return canvas;
}

export function createBombCanvas(className = 'bomb-canvas'): HTMLCanvasElement {
  const source = art.bomb;
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  canvas.className = className;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, 0, 0);
  }
  return canvas;
}

export function createEmoteCanvas(id: EmoteId, className = 'emote-canvas'): HTMLCanvasElement {
  const source = art.getEmote(id).canvas;
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  canvas.className = className;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, 0, 0);
  }
  return canvas;
}
