import type { Dir, EmoteId, PowerupType } from '../../shared/protocol.ts';
import { getEmoteArt, buildBadgeArt, type EmoteArt } from './icons.ts';
import { buildKitaFrame, KITA_FRAMES, kitaPalette } from './kita.ts';
import { gridToCanvas } from './raster.ts';
import {
  BLOCK,
  BLOCK_PALETTE,
  BOMB,
  BOMB_BLINK_PALETTE,
  BOMB_PALETTE,
  FLOOR_A,
  FLOOR_B,
  FLOOR_PALETTE,
  WALL,
  WALL_PALETTE,
} from './tiles.ts';

/** Atlas paresseux : toutes les images pixel art sont générées une fois dans le navigateur. */
class ArtAtlas {
  private _floorA: HTMLCanvasElement | null = null;
  private _floorB: HTMLCanvasElement | null = null;
  private _wall: HTMLCanvasElement | null = null;
  private _block: HTMLCanvasElement | null = null;
  private _bomb: HTMLCanvasElement | null = null;
  private _bombBlink: HTMLCanvasElement | null = null;
  private readonly _badges = new Map<PowerupType, HTMLCanvasElement>();
  private readonly _emotes = new Map<EmoteId, { art: EmoteArt; canvas: HTMLCanvasElement }>();
  private readonly _kitas = new Map<number, HTMLCanvasElement[][]>();

  get floorA(): HTMLCanvasElement {
    return (this._floorA ??= gridToCanvas(FLOOR_A, FLOOR_PALETTE));
  }

  get floorB(): HTMLCanvasElement {
    return (this._floorB ??= gridToCanvas(FLOOR_B, FLOOR_PALETTE));
  }

  get wall(): HTMLCanvasElement {
    return (this._wall ??= gridToCanvas(WALL, WALL_PALETTE));
  }

  get block(): HTMLCanvasElement {
    return (this._block ??= gridToCanvas(BLOCK, BLOCK_PALETTE));
  }

  get bomb(): HTMLCanvasElement {
    return (this._bomb ??= gridToCanvas(BOMB, BOMB_PALETTE));
  }

  get bombBlink(): HTMLCanvasElement {
    return (this._bombBlink ??= gridToCanvas(BOMB, BOMB_BLINK_PALETTE));
  }

  getBadge(kind: PowerupType): HTMLCanvasElement {
    let canvas = this._badges.get(kind);
    if (!canvas) {
      const badge = buildBadgeArt(kind);
      canvas = gridToCanvas(badge.grid, badge.palette);
      this._badges.set(kind, canvas);
    }
    return canvas;
  }

  getEmote(id: EmoteId): { art: EmoteArt; canvas: HTMLCanvasElement } {
    let entry = this._emotes.get(id);
    if (!entry) {
      const art = getEmoteArt(id);
      entry = { art, canvas: gridToCanvas(art.grid, art.palette) };
      this._emotes.set(id, entry);
    }
    return entry;
  }

  getKita(colorIndex: number, dir: Dir, frame: number): HTMLCanvasElement {
    let frames = this._kitas.get(colorIndex);
    if (!frames) {
      frames = Array.from({ length: 4 }, () =>
        Array.from({ length: KITA_FRAMES }, () => document.createElement('canvas')),
      );
      const palette = kitaPalette(colorIndex);
      for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
        for (let f = 0; f < KITA_FRAMES; f++) {
          frames[d]![f] = gridToCanvas(buildKitaFrame(d, f), palette);
        }
      }
      this._kitas.set(colorIndex, frames);
    }
    return frames[dir]![((frame % KITA_FRAMES) + KITA_FRAMES) % KITA_FRAMES]!;
  }
}

export const art = new ArtAtlas();
