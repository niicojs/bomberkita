import {
  MAP_THEMES,
  type Dir,
  type EmoteId,
  type ExplosionCellKind,
  type MapTheme,
  type PowerupType,
} from '../../shared/protocol.ts';
import { getEmoteArt, buildBadgeArt, type EmoteArt } from './icons.ts';
import { buildKitaFrame, KITA_FRAMES, kitaPalette } from './kita.ts';
import { gridToCanvas } from './raster.ts';
import {
  BOMB,
  BOMB_BLINK_PALETTE,
  BOMB_PALETTE,
  EXPLOSION_KINDS,
  EXPLOSION_PALETTE,
  THEME_TILES,
  buildExplosionGrid,
} from './tiles.ts';

export interface ThemeCanvases {
  floorA: HTMLCanvasElement;
  floorB: HTMLCanvasElement;
  wall: HTMLCanvasElement;
  block: HTMLCanvasElement;
}

/** Atlas paresseux : toutes les images pixel art sont générées une fois dans le navigateur. */
class ArtAtlas {
  private readonly _themes = new Map<MapTheme, ThemeCanvases>();
  private _bomb: HTMLCanvasElement | null = null;
  private _bombBlink: HTMLCanvasElement | null = null;
  private _powerupGlow: HTMLCanvasElement | null = null;
  private readonly _badges = new Map<PowerupType, HTMLCanvasElement>();
  private readonly _emotes = new Map<EmoteId, { art: EmoteArt; canvas: HTMLCanvasElement }>();
  private readonly _kitas = new Map<number, HTMLCanvasElement[][]>();
  private readonly _explosions = new Map<string, HTMLCanvasElement>();

  /** Tuiles du thème (sol, mur, bloc destructible), converties une seule fois. */
  getTheme(theme: MapTheme): ThemeCanvases {
    let canvases = this._themes.get(theme);
    if (!canvases) {
      const tiles = THEME_TILES[theme];
      canvases = {
        floorA: gridToCanvas(tiles.floorA, tiles.floorPalette),
        floorB: gridToCanvas(tiles.floorB, tiles.floorPalette),
        wall: gridToCanvas(tiles.wall, tiles.wallPalette),
        block: gridToCanvas(tiles.block, tiles.blockPalette),
      };
      this._themes.set(theme, canvases);
    }
    return canvases;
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
    for (const theme of MAP_THEMES) {
      const tiles = this.getTheme(theme);
      for (const canvas of [tiles.floorA, tiles.floorB, tiles.wall, tiles.block]) {
        canvas.getContext('2d');
      }
    }
    for (const canvas of [this.bomb, this.bombBlink]) canvas.getContext('2d');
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
