// A vertical list of choices: the one widget every screen is built from.
import { UI, COL } from './ui';
import { textWidth, fitText } from './font';
import type { Nav } from '../game/input';

export interface Item {
  label: string | (() => string);
  /** shown at the right edge */
  value?: () => string;
  /** 0..1: draws a slider instead of a value */
  level?: () => number;
  act?: () => void;
  /** left / right on this row */
  adjust?: (dir: number) => void;
  /** one line explaining the row, shown under the list */
  hint?: string | (() => string);
  disabled?: () => boolean;
  /** a heading: not selectable */
  header?: boolean;
  color?: string;
}

export const ROW_H = 12;
const str = (s: string | (() => string) | undefined): string => (typeof s === 'function' ? s() : s ?? '');

export class Menu {
  sel = 0; scroll = 0;
  /** sounds for moving and choosing, set by the owner */
  onSound: (kind: 'move' | 'select' | 'error') => void = () => {};
  constructor(public items: Item[]) { this.sel = this.next(-1, 1); }

  private selectable(i: number): boolean { const it = this.items[i]; return !!it && !it.header; }
  private next(from: number, dir: number): number {
    const n = this.items.length;
    for (let k = 1; k <= n; k++) { const i = (from + dir * k + n * 2) % n; if (this.selectable(i)) return i; }
    return Math.max(0, from);
  }
  current(): Item | undefined { return this.items[this.sel]; }
  select(i: number): void { if (this.selectable(i)) this.sel = i; }

  update(nav: Nav): void {
    if (!this.selectable(this.sel)) this.sel = this.next(this.sel, 1);
    if (nav.up) { this.sel = this.next(this.sel, -1); this.onSound('move'); }
    if (nav.down) { this.sel = this.next(this.sel, 1); this.onSound('move'); }
    const it = this.items[this.sel];
    if (!it) return;
    const off = it.disabled?.() ?? false;
    if ((nav.left || nav.right) && it.adjust) { if (off) this.onSound('error'); else { it.adjust(nav.right ? 1 : -1); this.onSound('move'); } }
    if (nav.ok) {
      if (off) this.onSound('error');
      else if (it.act) { this.onSound('select'); it.act(); }
      else if (it.adjust) { it.adjust(1); this.onSound('move'); }
    }
  }

  /** Height the list needs for `rows` visible rows. */
  static height(rows: number): number { return rows * ROW_H; }

  /** Draw the list in a column. Returns the y just below it. */
  draw(ui: UI, x: number, y: number, w: number, maxRows = 99): number {
    const n = this.items.length, rows = Math.min(n, maxRows);
    if (this.sel < this.scroll) this.scroll = this.sel;
    if (this.sel >= this.scroll + rows) this.scroll = this.sel - rows + 1;
    // keep a heading in view above the first selectable row
    if (this.scroll > 0 && this.items[this.scroll - 1]?.header && this.sel - this.scroll < rows - 1) this.scroll--;
    this.scroll = Math.max(0, Math.min(this.scroll, n - rows));
    for (let r = 0; r < rows; r++) {
      const i = this.scroll + r, it = this.items[i], ry = y + r * ROW_H;
      if (!it) continue;
      if (it.header) {
        ui.text(str(it.label).toUpperCase(), x + 2, ry + 3, COL.faint);
        ui.rect(x + 6 + textWidth(str(it.label).toUpperCase()), ry + 6, Math.max(0, w - 10 - textWidth(str(it.label).toUpperCase())), 1, COL.line);
        continue;
      }
      const on = i === this.sel, off = it.disabled?.() ?? false;
      if (on) { ui.rect(x, ry, w, ROW_H - 1, COL.row); ui.rect(x, ry, 2, ROW_H - 1, COL.accent); }
      const col = off ? COL.faint : on ? COL.accent : it.color ?? COL.text;
      const val = it.value ? it.value() : '';
      const valW = it.level ? 58 : val ? textWidth(val) + 6 : 0;
      ui.text(fitText(str(it.label), w - 14 - valW), x + 8, ry + 1, col);
      if (it.level) {
        const lv = Math.max(0, Math.min(1, it.level()));
        for (let s = 0; s < 10; s++) ui.rect(x + w - 58 + s * 5, ry + 3, 4, 5, s < Math.round(lv * 10) ? (on ? COL.accent : COL.text) : '#262b40');
      } else if (val) ui.text(val, x + w - 5, ry + 1, off ? COL.faint : on ? COL.text : COL.dim, { align: 2 });
    }
    // scroll marks
    if (this.scroll > 0) ui.text('\u2191', x + w - 6, y - 9, COL.dim);
    if (this.scroll + rows < n) ui.text('\u2193', x + w - 6, y + rows * ROW_H, COL.dim);
    return y + rows * ROW_H;
  }
  hint(): string { const it = this.items[this.sel]; return it ? str(it.hint) : ''; }
}
