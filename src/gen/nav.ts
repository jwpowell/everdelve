// Tile-level reachability for a player with no abilities, built on the calibrated
// base-move atlas. A move is allowed only if every cell its real trajectory sweeps is
// empty, so anything this says is reachable is reachable with the real physics.
import { T, SOLID_T } from '../core/consts';
import { atlas, AtlasMove } from './calib';

export interface TileMap { w: number; h: number; t: Uint8Array; }

/** open air for a player with no abilities (an updraft only lifts gliders) */
const air = (v: number) => v === T.EMPTY || v === T.UPDRAFT;

/** 0 = cannot stand, 1 = walk-only footing (conveyor), 2 = full footing */
function footing(t: number): number {
  if (t === T.ONEWAY) return 2;
  if (t === T.BELT_L || t === T.BELT_R) return 1;
  if (t === T.BOUNCE || t === T.LOCK) return 0;
  return SOLID_T[t] ? 2 : 0;
}

/**
 * A body of water. Water is not air: no jump is planned through it. It is crossed by wading or swimming,
 * which the real physics allows at any depth (tools/probe7.ts): in from any bank, out at a bank whose floor
 * is level with the surface or one tile above it. `ok` is false if the water is not held by walls and a floor.
 */
export interface Pool { cells: number[]; banks: number[]; rise: number[]; ok: boolean; }

export class Nav {
  w: number; h: number; t: Uint8Array;
  pools: Pool[] = [];
  private poolEdges = new Map<number, number[]>(); // bank cell -> [to, frames, ...]
  stand: Uint8Array; // footing class per cell (the cell the feet are in)
  moves: AtlasMove[];
  comfyOnly: boolean;
  windy: boolean;
  constructor(m: TileMap, cls: string, windSign: number, comfyOnly = true) {
    this.windy = cls === 'W';
    this.w = m.w; this.h = m.h; this.t = m.t;
    this.moves = atlas(cls, windSign);
    this.comfyOnly = comfyOnly;
    const { w, h, t } = m;
    this.stand = new Uint8Array(w * h);
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w; x++) {
      if (!air(t[y * w + x])) continue;
      if (y > 0 && !air(t[(y - 1) * w + x]) && t[(y - 1) * w + x] !== T.ONEWAY) continue; // (the head only pokes 4px into the cell above)
      this.stand[y * w + x] = footing(t[(y + 1) * w + x]);
    }
    this.findPools();
  }
  private findPools(): void {
    const { w, h, t, stand } = this;
    let seen: Uint8Array | null = null;
    for (let i0 = 0; i0 < w * h; i0++) {
      if (t[i0] !== T.WATER || (seen && seen[i0])) continue;
      seen ??= new Uint8Array(w * h);
      const pool: Pool = { cells: [], banks: [], rise: [], ok: true };
      const stack = [i0]; seen[i0] = 1;
      while (stack.length) {
        const i = stack.pop()!;
        pool.cells.push(i);
        const x = i % w, y = (i - x) / w;
        for (let k = 0; k < 4; k++) {
          const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) { pool.ok = false; continue; }
          const j = ny * w + nx, v = t[j];
          if (v === T.WATER) { if (!seen[j]) { seen[j] = 1; stack.push(j); } continue; }
          if (k === 3) { if (v !== T.EMPTY) pool.ok = false; continue; } // open air over the surface
          if (v !== T.SOLID) pool.ok = false; // walls and floor
        }
      }
      // banks beside the surface
      for (const i of pool.cells) {
        const x = i % w, ys = (i - x) / w;
        if (ys < 3 || t[i - w] !== T.EMPTY) continue;
        for (const dir of [-1, 1]) for (const rise of [0, 1]) {
          const xb = x + dir, yb = ys - 1 - rise;
          if (xb < 1 || xb >= w - 1 || yb < 2) continue;
          const b = yb * w + xb;
          if (stand[b] !== 2 || t[b - w] !== T.EMPTY || pool.banks.includes(b)) continue;
          let clear = true;
          for (let yy = ys - 2 - rise; yy < ys; yy++) if (t[yy * w + x] !== T.EMPTY) clear = false;
          if (clear) { pool.banks.push(b); pool.rise.push(rise); }
        }
      }
      if (pool.ok) for (let a = 0; a < pool.banks.length; a++) for (let b = 0; b < pool.banks.length; b++) {
        if (a === b) continue;
        const from = pool.banks[a], to = pool.banks[b];
        let e = this.poolEdges.get(from);
        if (!e) this.poolEdges.set(from, e = []);
        e.push(to, 34 + 9.5 * Math.abs((from % w) - (to % w)) + 14 * pool.rise[b]);
      }
      this.pools.push(pool);
    }
  }
  private maskFree(x: number, y: number, mv: AtlasMove, mask: Int8Array): boolean {
    const { w, h, t } = this;
    for (let i = 0; i < mask.length; i += 3) {
      const cx = x + mask[i]; let cy = y + mask[i + 1];
      if (cx < 0 || cx >= w || cy >= h) return false;
      if (cy < 0) cy = 0; // above the room: only open over a ceiling door
      const v = t[cy * w + cx];
      if (air(v)) continue;
      if (v === T.ONEWAY && (mask[i + 2] === 1 || (mask[i] === mv.dx && mask[i + 1] === mv.dy + 1))) continue; // passing up through a platform, or the one we land on
      return false;
    }
    return true;
  }
  // ---- explicit move graph (built once, used for forward and reverse queries) ----
  private gStart: Int32Array | null = null; private gTo: Int32Array = new Int32Array(0); private gF: Float32Array = new Float32Array(0);
  private rStart: Int32Array | null = null; private rTo: Int32Array = new Int32Array(0); private rF: Float32Array = new Float32Array(0);
  private build(): void {
    const { w, h, stand, moves } = this;
    const n = w * h;
    const start = new Int32Array(n + 1);
    const to: number[] = [], fr: number[] = [];
    for (let i = 0; i < n; i++) {
      start[i] = to.length;
      if (!stand[i]) continue;
      const x = i % w, y = (i - x) / w;
      const walkOnly = stand[i] === 1;
      for (const mv of moves) {
        if (this.comfyOnly && !mv.comfy) continue;
        const tx = x + mv.dx, ty = y + mv.dy;
        if (tx < 0 || tx >= w || ty < 0 || ty >= h) continue;
        const j = ty * w + tx;
        const st = stand[j];
        if (!st) continue;
        const walk = mv.dy === 0 && (mv.dx === 1 || mv.dx === -1);
        if ((walkOnly || st === 1) && !walk) continue;
        let ok = false;
        for (const mask of mv.masks) if (this.maskFree(x, y, mv, mask)) { ok = true; break; }
        // comfortable here too: the jump one tile longer would also clear what lies over the gap
        if (ok && this.comfyOnly && mv.slack) { ok = false; for (const mask of mv.slack) if (this.maskFree(x, y, mv, mask)) { ok = true; break; } }
        if (ok) { to.push(j); fr.push(mv.f); }
      }
      // wade or swim across a pool to another of its banks
      const pe = this.poolEdges.get(i);
      if (pe) for (let k = 0; k < pe.length; k += 2) { to.push(pe[k]); fr.push(pe[k + 1]); }
      // walk off a ledge and fall straight down, however far
      if (stand[i] === 2) for (const dir of [-1, 1]) {
        const tx = x + dir;
        if (tx < 1 || tx >= w - 1 || stand[y * w + tx]) continue;
        if (!air(this.t[y * w + tx]) || (y > 0 && !air(this.t[(y - 1) * w + tx]))) continue;
        const wide = this.windy ? 1 : 0;
        for (let yy = y + 1; yy < h; yy++) {
          let clear = true;
          for (let xx = tx - wide; xx <= tx + wide; xx++) if (xx !== x && (xx < 0 || xx >= w || !air(this.t[yy * w + xx]))) clear = false;
          if (!clear) break;
          const j = yy * w + tx;
          if (stand[j]) { if (stand[j] === 2 && yy - y > 12) { to.push(j); fr.push(14 + 3 * (yy - y)); } break; }
        }
      }
      // drop through a one-way platform (Down+Jump): straight down to the next footing
      if (stand[i] === 2 && y + 1 < h && this.t[(y + 1) * w + x] === T.ONEWAY) {
        const wide = this.windy ? 1 : 0; // in wind, keep the neighbouring columns clear too
        for (let yy = y + 2; yy < h; yy++) {
          let clear = true;
          for (let xx = x - wide; xx <= x + wide; xx++) if (xx < 0 || xx >= w || (!air(this.t[yy * w + xx]) && !(xx !== x && this.t[yy * w + xx] === T.ONEWAY))) clear = false;
          if (!clear) break;
          const j = yy * w + x;
          if (stand[j]) { if (yy - y >= 2 && stand[j] === 2) { to.push(j); fr.push(14 + 3 * (yy - y)); } break; }
        }
      }
    }
    start[n] = to.length;
    this.gStart = start; this.gTo = Int32Array.from(to); this.gF = Float32Array.from(fr);
  }
  private buildRev(): void {
    if (!this.gStart) this.build();
    const n = this.w * this.h, gs = this.gStart!, gt = this.gTo, gf = this.gF;
    const cnt = new Int32Array(n + 1);
    for (let e = 0; e < gt.length; e++) cnt[gt[e] + 1]++;
    for (let i = 0; i < n; i++) cnt[i + 1] += cnt[i];
    const pos = cnt.slice(0, n);
    const rt = new Int32Array(gt.length), rf = new Float32Array(gt.length);
    for (let i = 0; i < n; i++) for (let e = gs[i]; e < gs[i + 1]; e++) { const k = pos[gt[e]]++; rt[k] = i; rf[k] = gf[e]; }
    this.rStart = cnt; this.rTo = rt; this.rF = rf;
  }
  private dijkstra(starts: number[], st: Int32Array, to: Int32Array, fr: Float32Array): Float32Array {
    const dist = new Float32Array(this.w * this.h).fill(Infinity);
    const hi: number[] = [], hf: number[] = [];
    const push = (i: number, f: number) => {
      let k = hi.length; hi.push(i); hf.push(f);
      while (k > 0) { const p = (k - 1) >> 1; if (hf[p] <= f) break; hi[k] = hi[p]; hf[k] = hf[p]; k = p; }
      hi[k] = i; hf[k] = f;
    };
    const pop = (): number => {
      const top = hi[0]; const li = hi.pop()!, lf = hf.pop()!;
      const n = hi.length;
      if (n > 0) {
        let k = 0;
        for (;;) { let c = k * 2 + 1; if (c >= n) break; if (c + 1 < n && hf[c + 1] < hf[c]) c++; if (hf[c] >= lf) break; hi[k] = hi[c]; hf[k] = hf[c]; k = c; }
        hi[k] = li; hf[k] = lf;
      }
      return top;
    };
    for (const s of starts) if (this.stand[s]) { dist[s] = 0; push(s, 0); }
    while (hi.length) {
      const f0 = hf[0];
      const i = pop();
      if (f0 > dist[i]) continue;
      for (let e = st[i]; e < st[i + 1]; e++) {
        const j = to[e], nf = Math.fround(f0 + fr[e]); // (distances live in a Float32Array: keep the heap in step)
        if (nf < dist[j]) { dist[j] = nf; push(j, nf); }
      }
    }
    return dist;
  }
  /** Frames to reach every standable cell from the given start cells (Infinity if unreachable). */
  reach(starts: number[]): Float32Array {
    if (!this.gStart) this.build();
    return this.dijkstra(starts, this.gStart!, this.gTo, this.gF);
  }
  /** The cells of a quickest way from one standable cell to another, both included (null if there is none). */
  path(from: number, to: number): number[] | null {
    const d = this.reachTo([to]);
    if (!(d[from] < Infinity)) return null;
    const gs = this.gStart!, gt = this.gTo, gf = this.gF;
    const out = [from];
    let cur = from;
    for (let guard = 0; cur !== to && guard < 4000; guard++) {
      let best = -1, bd = Infinity;
      for (let e = gs[cur]; e < gs[cur + 1]; e++) { const v = gf[e] + d[gt[e]]; if (v < bd) { bd = v; best = gt[e]; } }
      if (best < 0) return null;
      cur = best; out.push(cur);
    }
    return cur === to ? out : null;
  }
  /** Frames from every standable cell to the nearest of the given cells (Infinity if it cannot get there). */
  reachTo(targets: number[]): Float32Array {
    if (!this.rStart) this.buildRev();
    return this.dijkstra(targets, this.rStart!, this.rTo, this.rF);
  }
}
