import type { Dir, EmoteId, ExplosionCellKind, PowerupType } from '../../shared/protocol.ts';
import { getEmoteArt, buildBadgeArt, type EmoteArt } from './icons.ts';
import { buildKitaFrame, KITA_FRAMES, kitaPalette } from './kita.ts';
import { gridToCanvas } from './raster.ts';
import {
  BLOCK,
  BLOCK_PALETTE,
  BOMB,
  BOMB_BLINK_PALETTE,
  BOMB_PALETTE,
  EXPLOSION_KINDS,
  EXPLOSION_PALETTE,
  FLOOR_A,
  FLOOR_B,
  FLOOR_PALETTE,
  WALL,
  WALL_PALETTE,
  buildExplosionGrid,
} from './tiles.ts';

/** Atlas paresseux : toutes les images pixel art sont générées une fois dans le navigateur. */
class ArtAtlas {
  private _floorA: HTMLCanvasElement | null = null;
  private _floorB: HTMLCanvasElement | null = null;
  private _wall: HTMLCanvasElement | null = null;
  private _block: HTMLCanvasElement | null = null;
  private _bomb: HTMLCanvasElement | null = null;
  private _bombBlink: HTMLCanvasElement | null = null;
  private _powerupGlow: HTMLCanvasElement | null = null;
  private readonly _badges = new Map<PowerupType, HTMLCanvasElement>();
  private readonly _emotes = new Map<EmoteId, { art: EmoteArt; canvas: HTMLCanvasElement }>();
  private readonly _kitas = new Map<number, HTMLCanvasElement[][]>();
  private readonly _explosions = new Map<string, HTMLCanvasElement>();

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

  /** Halo radial pré-rendu (l'alpha est appliqué via globalAlpha au dessin). */
  get powerupGlow(): HTMLCanvasElement {
    if (!this._powerupGlow) {
      const canvas = document.createElement('canvas');
      canvas.width = 24;
      canvas.height = 24;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const glow = ctx.createRadialGradient(12, 12, 1, 12, 12, 12);
        glow.addColorStop(0, 'rgba(255, 236, 160, 1)');
        glow.addColorStop(1, 'rgba(255, 236, 160, 0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, 24, 24);
      }
      this._powerupGlow = canvas;
    }
    return this._powerupGlow;
  }

  /** Sprite de flamme pré-rendu (7 motifs × 2 frames) : 1 drawImage par case. */
  getExplosion(kind: ExplosionCellKind, frame: 0 | 1): HTMLCanvasElement {
    const key = `${kind}:${frame}`;
    let canvas = this._explosions.get(key);
    if (!canvas) {
      canvas = gridToCanvas(buildExplosionGrid(kind, frame), EXPLOSION_PALETTE);
      this._explosions.set(key, canvas);
    }
    return canvas;
  }

  /** Pré-génère les petits sprites de jeu pour éviter un à-coup au premier rendu. */
  warmGameplay(): void {
    const tiles = [this.floorA, this.floorB, this.wall, this.block, this.bomb, this.bombBlink];
    for (const canvas of tiles) canvas.getContext('2d');
    this.powerupGlow.getContext('2d');
    for (const kind of EXPLOSION_KINDS) {
      this.getExplosion(kind, 0);
      this.getExplosion(kind, 1);
    }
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
