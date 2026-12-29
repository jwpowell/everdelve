// The interface's drawing surface: a logical screen measured in "UI pixels", each a whole number of
// device pixels, laid over the game's viewport. Its size varies a little with the window (never less
// than 420 x 236), so everything is placed from the edges and the centre, never at fixed coordinates.
import { textCanvas, textWidth, FONT_H } from './font';
import { iconCanvas } from './icons';

export const COL = {
  ink: '#06070c',
  panel: 'rgba(8,10,18,0.90)',
  panelSoft: 'rgba(8,10,18,0.66)',
  row: 'rgba(120,140,220,0.13)',
  line: '#343c5a',
  lineHi: '#7482b8',
  text: '#ece9df',
  dim: '#9499b0',
  faint: '#5c6179',
  accent: '#ffcf5a',
  good: '#86e39a',
  bad: '#ff6b5e',
  health: '#ff8a7a',
  ability: '#62e6ff',
  weapon: '#ffb45e',
  mod: '#cfa6ff',
  part: '#ff93b4',
  sigil: '#ffe27a',
};
/** one tint per biome, for the map and banners (keys from gen/biomes.ts) */
export const BIOME_TINT: Record<string, string> = { moss: '#6fbf73', sky: '#9fd0ff', umbra: '#9a7bd6', gale: '#7fe0d2', sunken: '#4f8fe0', forge: '#f0884a' };

export interface TextOpts { align?: 0 | 1 | 2; scale?: number; outline?: boolean | string; alpha?: number; }
export interface View { ctx: CanvasRenderingContext2D; ox: number; oy: number; vw: number; vh: number; }

export class UI {
  g!: CanvasRenderingContext2D;
  k = 2; // device pixels per UI pixel
  W = 480; H = 270; // logical size
  dx = 0; dy = 0; // device position of the logical origin
  t = 0; // animation clock, in 60 Hz steps
  glyphs = 0; // drawImage calls this frame (for the cost readout)

  /** Start drawing over the viewport. */
  begin(v: View): void {
    const g = this.g = v.ctx;
    this.k = Math.max(1, Math.floor(Math.min(v.vw / 420, v.vh / 236)));
    this.W = Math.floor(v.vw / this.k); this.H = Math.floor(v.vh / this.k);
    this.dx = v.ox + ((v.vw - this.W * this.k) >> 1); this.dy = v.oy + ((v.vh - this.H * this.k) >> 1);
    g.save();
    g.setTransform(this.k, 0, 0, this.k, this.dx, this.dy);
    g.beginPath(); g.rect(0, 0, this.W, this.H); g.clip();
    g.imageSmoothingEnabled = false;
    g.globalAlpha = 1;
    this.glyphs = 0;
  }
  end(): void { this.g.restore(); }

  rect(x: number, y: number, w: number, h: number, color: string, alpha = 1): void {
    const g = this.g;
    if (alpha !== 1) g.globalAlpha = alpha;
    g.fillStyle = color; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    if (alpha !== 1) g.globalAlpha = 1;
  }
  /** 1-pixel outline */
  frame(x: number, y: number, w: number, h: number, color: string, alpha = 1): void {
    this.rect(x, y, w, 1, color, alpha); this.rect(x, y + h - 1, w, 1, color, alpha);
    this.rect(x, y + 1, 1, h - 2, color, alpha); this.rect(x + w - 1, y + 1, 1, h - 2, color, alpha);
  }
  /** A dark plate with a thin border and clipped corners. */
  panel(x: number, y: number, w: number, h: number, border: string = COL.line, fill: string = COL.panel): void {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    this.rect(x + 1, y, w - 2, h, fill); this.rect(x, y + 1, 1, h - 2, fill); this.rect(x + w - 1, y + 1, 1, h - 2, fill);
    this.rect(x + 2, y, w - 4, 1, border); this.rect(x + 2, y + h - 1, w - 4, 1, border);
    this.rect(x, y + 2, 1, h - 4, border); this.rect(x + w - 1, y + 2, 1, h - 4, border);
    this.rect(x + 1, y + 1, 1, 1, border); this.rect(x + w - 2, y + 1, 1, 1, border);
    this.rect(x + 1, y + h - 2, 1, 1, border); this.rect(x + w - 2, y + h - 2, 1, 1, border);
  }
  /** Darken everything drawn so far. */
  shade(alpha: number, color: string = COL.ink): void { this.rect(0, 0, this.W, this.H, color, alpha); }

  /** Draw a string with its top-left (or top-centre / top-right) at x,y. Returns its width in UI pixels. */
  text(s: string, x: number, y: number, color: string = COL.text, o: TextOpts = {}): number {
    if (!s) return 0;
    const sc = o.scale ?? 1, w = textWidth(s) * sc;
    const outline = o.outline === true ? COL.ink : o.outline || null;
    const c = textCanvas(s, color, outline);
    const pad = outline ? sc : 0;
    let px = Math.round(x) - pad;
    if (o.align === 1) px -= Math.round(w / 2); else if (o.align === 2) px -= w;
    const g = this.g;
    if (o.alpha !== undefined && o.alpha !== 1) g.globalAlpha = Math.max(0, o.alpha);
    g.drawImage(c, px, Math.round(y) - pad, c.width * sc, c.height * sc);
    if (o.alpha !== undefined && o.alpha !== 1) g.globalAlpha = 1;
    this.glyphs++;
    return w;
  }
  icon(rows: string[], x: number, y: number, color: string, scale = 1, alpha = 1, dim?: string): void {
    const c = iconCanvas(rows, color, dim), g = this.g;
    if (alpha !== 1) g.globalAlpha = Math.max(0, alpha);
    g.drawImage(c, Math.round(x), Math.round(y), c.width * scale, c.height * scale);
    if (alpha !== 1) g.globalAlpha = 1;
    this.glyphs++;
  }
  bar(x: number, y: number, w: number, h: number, frac: number, color: string, back = '#1a1e30'): void {
    this.rect(x, y, w, h, back);
    const f = Math.max(0, Math.min(1, frac));
    if (f > 0) this.rect(x, y, Math.max(1, Math.round(w * f)), h, color);
  }
  /** A key or button cap with its label. Returns the width used. */
  keycap(label: string, x: number, y: number, hot = false, alpha = 1): number {
    const w = textWidth(label) + 6;
    const g = this.g;
    if (alpha !== 1) g.globalAlpha = alpha;
    this.rect(x + 1, y, w - 2, 11, hot ? COL.accent : '#c9cde0'); this.rect(x, y + 1, w, 9, hot ? COL.accent : '#c9cde0');
    this.rect(x + 1, y + 9, w - 2, 1, hot ? '#b98f2c' : '#8a8fa8');
    if (alpha !== 1) g.globalAlpha = 1;
    this.text(label, x + 3, y + 1, COL.ink, { alpha });
    return w;
  }
  keycapWidth(label: string): number { return textWidth(label) + 6; }
}
export { textWidth, FONT_H };
