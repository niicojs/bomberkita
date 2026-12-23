/** Petite grille de pixels (chaque case contient une clé de palette ou '.'). */
export class PixelGrid {
  readonly width: number;
  readonly height: number;
  readonly data: string[];

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = Array.from({ length: width * height }, () => '.');
  }

  /** Construit une grille à partir de lignes de caractères (même largeur idéalement). */
  static fromRows(rows: readonly string[]): PixelGrid {
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const grid = new PixelGrid(width, rows.length);
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) grid.set(x, y, row.charAt(x));
    });
    return grid;
  }

  set(x: number, y: number, color: string): void {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return;
    this.data[py * this.width + px] = color;
  }

  get(x: number, y: number): string {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return '.';
    return this.data[y * this.width + x] ?? '.';
  }

  fillRect(x: number, y: number, w: number, h: number, color: string): void {
    for (let yy = Math.round(y); yy < Math.round(y + h); yy++) {
      for (let xx = Math.round(x); xx < Math.round(x + w); xx++) {
        this.set(xx, yy, color);
      }
    }
  }

  /** Ellipse pleine, centrée sur (cx, cy) en coordonnées « pixels ». */
  fillEllipse(cx: number, cy: number, rx: number, ry: number, color: string): void {
    if (rx <= 0 || ry <= 0) return;
    const x0 = Math.floor(cx - rx);
    const x1 = Math.ceil(cx + rx);
    const y0 = Math.floor(cy - ry);
    const y1 = Math.ceil(cy + ry);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, color);
      }
    }
  }

  /** Pour chaque pixel, remplace une couleur par une autre. */
  recolor(from: string, to: string): void {
    for (let i = 0; i < this.data.length; i++) {
      if (this.data[i] === from) this.data[i] = to;
    }
  }

  mirrored(): PixelGrid {
    const out = new PixelGrid(this.width, this.height);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        out.set(this.width - 1 - x, y, this.get(x, y));
      }
    }
    return out;
  }
}

/** Palette de base d'un Kita (les clés a/A/d sont remplacées par la couleur du joueur). */
export const KITA_BASE_PALETTE: Readonly<Record<string, string>> = {
  o: '#2a1738', // contour prune très foncé
  c: '#f4e1b6', // crème
  l: '#fff2d0', // crème clair
  s: '#d2b47e', // crème ombre
  h: '#d89632', // ocre
  t: '#f9c95b', // ocre clair
  H: '#a56620', // ocre ombre
  k: '#ff7d9f', // rose (oreilles, joues)
  p: '#f4a9bb', // rose clair (groin)
  q: '#ffd3dc', // rose très clair (reflet)
  P: '#d67b95', // rose ombre
  n: '#7e3b57', // narine
  e: '#3a1f21', // œil
  w: '#fff8ea', // reflet de l'œil
  a: '#ff5d8f',
  A: '#b5215a',
  d: '#ffb3cd',
};
