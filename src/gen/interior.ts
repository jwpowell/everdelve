// Room interiors. Terrain is a ground heightfield with pinned heights at doors, plus
// zig-zag ledge towers for anything off the ground. Every room is validated with the
// calibrated base-move atlas: all doors on the same side of its obstacle must reach
// each other with no abilities, in both directions. If not, the room is rebuilt.
import { RNG } from '../core/rng';
import { T, CELL_W, CELL_H } from '../core/consts';
import { Grid, buildStamp, mirrorStamp, Stamp } from './gates';
import { Nav } from './nav';
import { GenFail, PRoom, PDoor } from './layout';
import { SIDE } from './types';
import { addFeatures } from './features';

export interface Built {
  t: Uint8Array;
  doorCells: number[];
  stamp: Stamp | null; ox: number; oy: number;
  nearCell: number; farCell: number;
  ground: Int16Array; // floor row per column (for decoration and spawns); -1 inside the module slice
  ceil: Int16Array;
  bands: [number, number][]; // column ranges used by ledge towers
  times: number[][]; // frames between door cells (Infinity if not connected)
  nav: Nav; dists: Float32Array[]; // base-move travel time from each door
  fromNear: Float32Array | null; fromFar: Float32Array | null; // ... and from each mouth of the obstacle
}

interface Level { row: number; side: number; /* 0 left half, 1 right half, 2 full */ solid: boolean; c0: number; c1: number; }
interface Pin { a: number; b: number; row: number; }

export interface Style { ceiling: string; rough: number; platforms: number; pits: number; sunk: number; /* rows kept under free ground (room to dig basins) */ }

function maxDelta(gap: number): number { return 2 * Math.floor(gap / 3); }

function heightfield(rng: RNG, x0: number, x1: number, pins: Pin[], gmin: number, gmax: number, rough: number, gfree = gmax): Int16Array | null {
  const G = new Int16Array(x1 + 1).fill(-1);
  pins = pins.slice().sort((p, q) => p.a - q.a);
  for (let i = 0; i + 1 < pins.length; i++) if (Math.abs(pins[i].row - pins[i + 1].row) > maxDelta(pins[i + 1].a - pins[i].b - 1)) return null;
  let x = x0;
  let cur = pins.length && pins[0].a <= x0 ? pins[0].row : -1;
  if (cur < 0) {
    // free start: stay within reach of the first pin
    if (pins.length) { const d = maxDelta(pins[0].a - x0); cur = Math.max(gmin, Math.min(gmax, pins[0].row + rng.int(-Math.min(d, 4), Math.min(d, 3)))); }
    else cur = rng.int(Math.max(gmin, gmax - 6), gmax);
  }
  while (x <= x1) {
    const pin = pins.find(p => p.a <= x && p.b >= x);
    if (pin) { for (let c = pin.a; c <= pin.b && c <= x1; c++) G[c] = pin.row; cur = pin.row; x = pin.b + 1; continue; }
    const next = pins.find(p => p.a > x);
    let len = rng.int(3, 7);
    const end = next ? next.a - 1 : x1;
    if (x + len - 1 > end || end - (x + len - 1) < 3) len = end - x + 1;
    // step from the previous plateau, staying within reach of the next pin
    let step = 0;
    if (x > x0) {
      const r = rng.f();
      step = r < rough * 0.5 ? rng.pick([-2, -1, 1, 2]) : r < rough ? rng.pick([-1, 1]) : 0;
    }
    let v = cur + step;
    if (next) {
      const d = maxDelta(next.a - (x + len));
      v = Math.max(next.row - d, Math.min(next.row + d, v));
      if (Math.abs(v - cur) > 2) v = cur + Math.sign(v - cur) * 2;
    }
    v = Math.max(gmin, Math.min(gmax, v));
    // free ground keeps off the room's bottom row where it can (that row is the shell: nothing can be dug or set into it)
    if (v > gfree && Math.abs(gfree - cur) <= 2 && (!next || Math.abs(gfree - next.row) <= maxDelta(next.a - (x + len)))) v = gfree;
    if (Math.abs(v - cur) > 2 && x > x0) return null;
    for (let c = x; c < x + len; c++) G[c] = v;
    cur = v; x += len;
  }
  return G;
}

/** Ledge rows from `bottom` (full, solid) up through the required levels. Returns null if the spacing cannot work. */
function planTower(rng: RNG, bottom: number, levels: Level[]): Level[] | null {
  const req: Level[] = [];
  for (const l of levels.slice().sort((a, b) => b.row - a.row)) { // bottom first
    const last = req[req.length - 1];
    // two ledges at the same height become one full-width platform
    if (last && last.row === l.row) req[req.length - 1] = { row: l.row, side: 2, solid: false, c0: Math.min(last.c0, l.c0), c1: Math.max(last.c1, l.c1) };
    else req.push(l);
  }
  const out: Level[] = [];
  const rec = (row: number, side: number, ri: number, depth: number): boolean => {
    if (ri >= req.length) return true;
    if (depth > 40) return false;
    const target = req[ri];
    const d = row - target.row;
    if (d <= 0) return false;
    const steps = rng.chance(0.5) ? [2, 3] : [3, 2];
    // land on the target: a full one-way ledge is entered from straight below, a half ledge from
    // the other half (a solid one may be a single step up)
    for (const s of target.side !== 2 ? [1, 2, 3] : steps) {
      if (d !== s) continue;
      if (target.side === 2 ? !target.solid : (side === 2 || side !== target.side)) {
        out.push(target);
        if (rec(target.row, target.side, ri + 1, depth + 1)) return true;
        out.pop();
      }
    }
    // intermediate ledge
    for (const s of steps) {
      if (d - s < 2) continue;
      const sidesTry = side === 2 ? (rng.chance(0.5) ? [0, 1] : [1, 0]) : [1 - side, 2];
      for (const ns of sidesTry) {
        out.push({ row: row - s, side: ns, solid: false, c0: 0, c1: 0 });
        if (rec(row - s, ns, ri, depth + 1)) return true;
        out.pop();
      }
    }
    return false;
  };
  return rec(bottom, 2, 0, 0) ? out : null;
}

function carveTower(g: Grid, b0: number, b1: number, bottom: number, plan: Level[]): void {
  const top = plan.length ? Math.min(...plan.map(l => l.row)) : bottom;
  g.rect(b0, Math.max(1, top - 4), b1, bottom - 1, T.EMPTY);
  const mid = b0 + Math.floor((b1 - b0 + 1) / 2);
  for (const l of plan) {
    if (l.c1 >= l.c0 && (l.c0 !== 0 || l.c1 !== 0)) { g.rect(l.c0, l.row, l.c1, l.row, l.solid ? T.SOLID : T.ONEWAY); continue; }
    if (l.side === 0) g.rect(b0, l.row, mid - 1, l.row, T.ONEWAY);
    else if (l.side === 1) g.rect(mid, l.row, b1, l.row, T.ONEWAY);
    else g.rect(b0, l.row, b1, l.row, T.ONEWAY);
  }
}

interface PortSpec { door: PDoor | null; kind: number; /* SIDE, or 4 = module portal on the left edge, 5 = on the right edge */ row: number; col: number; }

function buildPart(g: Grid, rng: RNG, x0: number, x1: number, ports: PortSpec[], style: Style, ground: Int16Array, ceil: Int16Array, bands: [number, number][], simple: boolean): void {
  const h = g.h, width = x1 - x0 + 1;
  if (width < 6) throw new GenFail('part too narrow');
  const leftP = ports.filter(p => p.kind === SIDE.L || p.kind === 4), rightP = ports.filter(p => p.kind === SIDE.R || p.kind === 5);
  const ups = ports.filter(p => p.kind === SIDE.U), downs = ports.filter(p => p.kind === SIDE.D);
  const narrow = width <= 12;
  const pins: Pin[] = [];
  let pinL = leftP.length ? Math.max(...leftP.map(p => p.row)) : -1;
  let pinR = rightP.length ? Math.max(...rightP.map(p => p.row)) : -1;
  for (const d of downs) pins.push({ a: Math.max(x0, d.col - 1), b: Math.min(x1, d.col + 4), row: h - 1 });
  if (narrow) {
    // one tower fills the part: flat ground at the lowest port
    const low = downs.length ? h - 1 : Math.max(pinL, pinR, -1);
    const base = low >= 0 ? low : h - 2;
    pins.length = 0; pins.push({ a: x0, b: x1, row: base });
    if (pinL !== base) pinL = -1;
    if (pinR !== base) pinR = -1;
  } else {
    const feasible = (a: Pin, list: Pin[]) => list.every(q => Math.abs(q.row - a.row) <= maxDelta(Math.max(0, Math.max(q.a - a.b, a.a - q.b) - 1)));
    const pl: Pin | null = pinL >= 0 ? { a: x0, b: x0 + 2, row: pinL } : null;
    const pr: Pin | null = pinR >= 0 ? { a: x1 - 2, b: x1, row: pinR } : null;
    // the lower door gets the ground first; one that cannot be walked to from there gets a tower
    const steep = (a: Pin) => pins.some(q => Math.abs(q.row - a.row) > maxDelta(Math.max(0, Math.max(q.a - a.b, a.a - q.b) - 4)));
    const tryPin = (pn: Pin | null) => { if (pn && feasible(pn, pins) && !steep(pn)) { pins.push(pn); return true; } return false; };
    if (pinL >= pinR) { if (!tryPin(pl)) pinL = -1; if (!tryPin(pr)) pinR = -1; }
    else { if (!tryPin(pr)) pinR = -1; if (!tryPin(pl)) pinL = -1; }
  }
  const gmax = h - 2;
  let G: Int16Array | null = null;
  const pinsC = pins.map(p => ({ ...p, row: Math.min(p.row, h - 1) }));
  for (let tries = 0; tries < 6 && !G; tries++) G = heightfield(rng, x0, x1, pinsC, 6, Math.max(gmax, ...pinsC.map(p => p.row)), simple ? 0 : style.rough, h - 2 - style.sunk);
  if (!G) throw new GenFail('heightfield');

  // tower bands
  interface Band { b0: number; b1: number; levels: Level[]; }
  const bandList: Band[] = [];
  const bandFor = (b0: number, b1: number): Band => {
    b0 = Math.max(x0, b0); b1 = Math.min(x1, b1);
    if (b1 - b0 < 5) { if (b0 === x0) b1 = Math.min(x1, b0 + 5); else b0 = Math.max(x0, b1 - 5); }
    for (const b of bandList) if (!(b1 < b.b0 || b0 > b.b1)) { if (b.b0 !== b0 || b.b1 !== b1) throw new GenFail(`towers overlap: ${b.b0}-${b.b1} and ${b0}-${b1} in ${x0}-${x1}`); return b; }
    const nb = { b0, b1, levels: [] }; bandList.push(nb); return nb;
  };
  const edgeBand = (left: boolean) => (narrow ? bandFor(x0, x1) : left ? bandFor(x0, x0 + 5) : bandFor(x1 - 5, x1));
  // (a door ledge that overhangs a floor hatch is a one-way platform, so the hatch stays usable)
  // Tower ledges are all one-way platforms: solid ones can wall the shaft off when two doors sit close together.
  const overHatch = (_c0: number, _c1: number) => true;
  for (const p of leftP) if (p.row !== pinL) { const b = edgeBand(true); const mid = b.b0 + Math.floor((b.b1 - b.b0 + 1) / 2); b.levels.push({ row: p.row, side: 0, solid: !overHatch(b.b0, mid - 1), c0: b.b0, c1: mid - 1 }); }
  for (const p of rightP) if (p.row !== pinR) { const b = edgeBand(false); const mid = b.b0 + Math.floor((b.b1 - b.b0 + 1) / 2); b.levels.push({ row: p.row, side: 1, solid: !overHatch(mid, b.b1), c0: mid, c1: b.b1 }); }
  for (const p of ups) { const b = narrow ? bandFor(x0, x1) : bandFor(p.col - 1, p.col + 4); b.levels.push({ row: 1, side: 2, solid: false, c0: p.col, c1: p.col + 3 }); }
  // flatten the ground under each band
  for (const b of bandList) { let m = 0; for (let x = b.b0; x <= b.b1; x++) m = Math.max(m, G[x]); for (let x = b.b0; x <= b.b1; x++) G[x] = m; }

  // ceiling
  const C = new Int16Array(x1 + 1).fill(1);
  if (style.ceiling === 'hall' || simple) {
    let c = rng.int(1, 3);
    for (let x = x0; x <= x1; x++) { if (rng.chance(0.25)) c = Math.max(1, Math.min(4, c + rng.int(-1, 1))); C[x] = Math.max(1, Math.min(c, G[x] - 7)); }
  } else {
    let clr = rng.int(5, 8);
    for (let x = x0; x <= x1; x++) {
      if (rng.chance(0.3)) clr = Math.max(5, Math.min(style.ceiling === 'low' ? 7 : 10, clr + rng.int(-1, 1)));
      C[x] = Math.max(1, G[x] - clr);
    }
    // keep head room across steps: ceiling may not drop below the higher neighbour's needs
    for (let pass = 0; pass < 2; pass++) for (let x = x0; x <= x1; x++) {
      const gm = Math.min(G[Math.max(x0, x - 2)], G[Math.max(x0, x - 1)], G[x], G[Math.min(x1, x + 1)], G[Math.min(x1, x + 2)]);
      C[x] = Math.max(1, Math.min(C[x], gm - 5));
    }
  }
  for (let x = x0; x <= x1; x++) { g.rect(x, C[x], x, G[x] - 1, T.EMPTY); ground[x] = G[x]; ceil[x] = C[x]; }
  // door mouths: three rows of clearance over each threshold
  for (const p of leftP) { g.rect(x0, p.row - 3, x0 + 2, p.row - 1, T.EMPTY); if (p.row === pinL) g.rect(x0, p.row, x0 + 2, p.row, T.SOLID); }
  for (const p of rightP) { g.rect(x1 - 2, p.row - 3, x1, p.row - 1, T.EMPTY); if (p.row === pinR) g.rect(x1 - 2, p.row, x1, p.row, T.SOLID); }

  // towers
  for (const b of bandList) {
    const plan = planTower(rng, G[b.b0], b.levels);
    if (!plan) throw new GenFail('tower spacing: bottom ' + G[b.b0] + ' levels ' + b.levels.map(l => l.row + '/' + l.side + (l.solid ? 's' : '')).join(' '));
    carveTower(g, b.b0, b.b1, G[b.b0], plan);
    for (let x = b.b0; x <= b.b1; x++) ceil[x] = Math.min(ceil[x], Math.max(1, Math.min(...plan.map(l => l.row)) - 4));
    bands.push([b.b0, b.b1]);
  }
}

function decorate(g: Grid, rng: RNG, x0: number, x1: number, ground: Int16Array, ceil: Int16Array, bands: [number, number][], style: Style, keep: (x: number) => boolean): void {
  const inBand = (x: number) => bands.some(b => x >= b[0] - 1 && x <= b[1] + 1);
  // spike pits in long flats
  let x = x0 + 4;
  while (x < x1 - 6) {
    let run = 0;
    while (x + run <= x1 - 4 && ground[x + run] === ground[x] && !inBand(x + run) && keep(x + run)) run++;
    if (run >= 8 && rng.chance(style.pits)) {
      const pw = rng.int(2, 3), px = x + rng.int(3, run - pw - 3), gy = ground[x];
      if (gy + 1 < g.h - 1) {
        g.rect(px, gy, px + pw - 1, gy, T.EMPTY);
        g.rect(px, gy + 1, px + pw - 1, gy + 1, T.SPIKE);
        if (gy + 2 < g.h) g.rect(px, gy + 2, px + pw - 1, Math.min(g.h - 1, gy + 2), T.SOLID);
      }
    }
    x += Math.max(run, 1);
  }
  // floating platforms where the ceiling is high
  x = x0 + 3;
  while (x < x1 - 5) {
    const gy = ground[x], cy = ceil[x];
    if (gy - cy >= 9 && !inBand(x) && rng.chance(style.platforms)) {
      const len = rng.int(3, 5);
      let ok = true;
      for (let k = -1; k <= len; k++) if (x + k > x1 - 2 || inBand(x + k) || !keep(x + k) || Math.abs(ground[x + k] - gy) > 1 || ceil[x + k] > gy - 8) ok = false;
      if (ok) {
        const py = gy - rng.int(3, 4);
        g.rect(x, py, x + len - 1, py, rng.chance(0.6) ? T.ONEWAY : T.SOLID);
        x += len + rng.int(2, 5);
        continue;
      }
    }
    x += rng.int(1, 3);
  }
}

export function styleFor(biome: number, role: string, rng: RNG): Style {
  const base: Style[] = [
    { ceiling: 'mixed', rough: 0.75, platforms: 0.25, pits: 0.3, sunk: 0 }, // moss
    { ceiling: 'hall', rough: 0.6, platforms: 0.5, pits: 0.25, sunk: 0 }, // sky
    { ceiling: 'low', rough: 0.7, platforms: 0.1, pits: 0.35, sunk: 0 }, // umbra
    { ceiling: 'hall', rough: 0.45, platforms: 0.3, pits: 0.45, sunk: 0 }, // gale
    { ceiling: 'mixed', rough: 0.55, platforms: 0.2, pits: 0.15, sunk: 2 }, // sunken
    { ceiling: 'mixed', rough: 0.35, platforms: 0.3, pits: 0.3, sunk: 0 }, // forge
  ];
  const s = { ...base[biome] };
  if (s.ceiling === 'mixed') s.ceiling = rng.chance(0.5) ? 'hall' : 'tunnel';
  if (role === 'boss' || role === 'arena' || role === 'final') { s.ceiling = 'hall'; s.rough = 0; s.platforms = 0; s.pits = 0; s.sunk = 0; }
  if (role === 'start' || role === 'shrine' || role === 'cache') { s.rough *= 0.4; s.pits = 0; }
  return s;
}

const APPROACH = 3; // columns outside each obstacle mouth kept free of footholds

export function buildRoom(r: PRoom, rng0: RNG): Built {
  const w = r.cw * CELL_W, h = r.ch * CELL_H;
  let lastErr = '';
  debugLast.t = null; debugLast.why = ''; debugLast.cells = [];
  for (let attempt = 0; attempt < 10; attempt++) {
    const rng = rng0.fork(attempt);
    const simple = attempt >= 6;
    try {
      const g = new Grid(w, h, T.SOLID);
      const ground = new Int16Array(w).fill(-1), ceil = new Int16Array(w).fill(1);
      const bands: [number, number][] = [];
      let stamp: Stamp | null = null, ox = 0, oy = 0;
      const style = styleFor(r.biome, r.role, rng);
      let nearCell = -1, farCell = -1;
      const portOf = (d: PDoor): PortSpec => ({ door: d, kind: d.side, row: d.side < 2 ? d.pos : d.side === SIDE.U ? 1 : h - 1, col: d.side >= 2 ? d.pos : d.side === SIDE.L ? 0 : w - 1 });
      if (r.gate) {
        stamp = buildStamp(r.gate.spec);
        if (r.gate.dirX < 0) stamp = mirrorStamp(stamp);
        const lo = 7, hi = w - 7 - stamp.w;
        if (hi < lo) throw new GenFail('module too wide');
        ox = lo + Math.floor((hi - lo) * (0.3 + 0.4 * rng.f()));
        oy = r.gate.my;
        for (let y = 0; y < stamp.h; y++) for (let x = 0; x < stamp.w; x++) g.set(ox + x, oy + y, stamp.t[y * stamp.w + x]);
        const leftRow = oy + (r.gate.dirX > 0 ? stamp.nearY : stamp.farY), rightRow = oy + (r.gate.dirX > 0 ? stamp.farY : stamp.nearY);
        const lp: PortSpec[] = [{ door: null, kind: 5, row: leftRow, col: ox - 1 }], rp: PortSpec[] = [{ door: null, kind: 4, row: rightRow, col: ox + stamp.w }];
        for (const d of r.doors) {
          const p = portOf(d);
          const leftSide = d.side === SIDE.L || (d.side >= 2 && d.pos + 3 < ox);
          const rightSide = d.side === SIDE.R || (d.side >= 2 && d.pos >= ox + stamp.w);
          if (!leftSide && !rightSide) throw new GenFail('door over the module');
          (leftSide ? lp : rp).push(p);
          const nearLeft = r.gate.dirX > 0;
          if ((leftSide === nearLeft ? 0 : 1) !== d.area) throw new GenFail('door on the wrong side of the gate');
        }
        buildPart(g, rng.fork('L'), 1, ox - 1, lp, style, ground, ceil, bands, simple);
        buildPart(g, rng.fork('R'), ox + stamp.w, w - 2, rp, style, ground, ceil, bands, simple);
        const nx = r.gate.dirX > 0 ? ox : ox + stamp.w - 1, fx = r.gate.dirX > 0 ? ox + stamp.w - 1 : ox;
        nearCell = (oy + stamp.nearY - 1) * w + nx; farCell = (oy + stamp.farY - 1) * w + fx;
        // Clean approach: nothing to stand on just outside a mouth above its floor. An obstacle is measured from a
        // standing start in its entrance; a ledge beside the mouth would let a player come in higher than that.
        for (const [mx0, row] of [[ox - APPROACH, leftRow], [ox + stamp.w, rightRow]] as const)
          for (let x = mx0; x < mx0 + APPROACH; x++) for (let y = row - 2; y < row; y++) if (x > 0 && x < w - 1 && g.get(x, y) !== T.EMPTY) g.set(x, y, T.EMPTY);
      } else {
        buildPart(g, rng.fork('P'), 1, w - 2, r.doors.map(portOf), style, ground, ceil, bands, simple);
      }
      // openings through the room shell
      const doorCells: number[] = [];
      for (const d of r.doors) {
        if (d.side === SIDE.L) { g.rect(0, d.pos - 3, 0, d.pos - 1, T.EMPTY); doorCells.push((d.pos - 1) * w); }
        else if (d.side === SIDE.R) { g.rect(w - 1, d.pos - 3, w - 1, d.pos - 1, T.EMPTY); doorCells.push((d.pos - 1) * w + w - 1); }
        else if (d.side === SIDE.U) { g.rect(d.pos, 0, d.pos + 3, 0, T.EMPTY); doorCells.push(d.pos + 1); }
        else { g.rect(d.pos, h - 1, d.pos + 3, h - 1, T.ONEWAY); doorCells.push((h - 2) * w + d.pos + (g.get(d.pos + 1, h - 2) === T.EMPTY ? 1 : 2)); }
      }
      // decoration that must not break the guarantees: validated below
      const feature = r.feature;
      const keepClear = (x: number) => {
        if (stamp && x >= ox - 4 && x <= ox + stamp.w + 3) return false;
        if (feature && Math.abs(x - (stamp ? (r.gate!.dirX > 0 ? Math.floor(ox / 2) : Math.floor((ox + stamp.w + w) / 2)) : w >> 1)) < 6) return false;
        return true;
      };
      const snapshot = g.t.slice();
      if (!simple) {
        if (stamp) { decorate(g, rng.fork('dl'), 1, ox - 1, ground, ceil, bands, style, keepClear); decorate(g, rng.fork('dr'), ox + stamp.w, w - 2, ground, ceil, bands, style, keepClear); }
        else decorate(g, rng.fork('d'), 1, w - 2, ground, ceil, bands, style, keepClear);
      }
      const joints: number[] = [];
      if (stamp) for (let i = 0; i < stamp.joints.length; i += 2) joints.push((oy + stamp.joints[i + 1]) * w + ox + stamp.joints[i]);
      let v = validate(g, r, doorCells, nearCell, farCell, joints);
      if (!v && !simple) { g.t.set(snapshot); v = validate(g, r, doorCells, nearCell, farCell, joints); }
      if (!v) throw new GenFail(debugLast.why.replace(/\d+/g, 'N'));
      // the biome's own feature goes in last; if it breaks a guarantee the room keeps its plain form
      if (feature !== 'boss' && feature !== 'arena' && feature !== 'final') {
        const snap = g.t.slice(), ground0 = ground.slice();
        const doorL = r.doors.some(d => d.side === SIDE.L), doorR = r.doors.some(d => d.side === SIDE.R);
        const keepF = (x: number) => {
          if (x < (doorL ? 5 : 2) || x > w - (doorR ? 6 : 3) || !keepClear(x)) return false;
          if (stamp && x >= ox - 9 && x <= ox + stamp.w + 8) return false;
          for (const d of r.doors) if (d.side >= 2 && x >= d.pos - 2 && x <= d.pos + 5) return false;
          return true;
        };
        const frng = rng.fork('feat');
        let nf = 0;
        if (stamp) nf = addFeatures(r.biome, { g, rng: frng.fork('l'), x0: 1, x1: ox - 1, ground, ceil, bands, keep: keepF }) + addFeatures(r.biome, { g, rng: frng.fork('r'), x0: ox + stamp.w, x1: w - 2, ground, ceil, bands, keep: keepF });
        else nf = addFeatures(r.biome, { g, rng: frng, x0: 1, x1: w - 2, ground, ceil, bands, keep: keepF });
        if (nf > 0) {
          const v2 = validate(g, r, doorCells, nearCell, farCell, joints);
          if (v2) v = v2; else { g.t.set(snap); ground.set(ground0); v = validate(g, r, doorCells, nearCell, farCell, joints)!; featFail.n++; const k = r.biome + ' ' + debugLast.why.replace(/\d+/g, 'N'); featFail.why[k] = (featFail.why[k] ?? 0) + 1; if (featFail.keep && featFail.shots.length < 40) featFail.shots.push({ biome: r.biome, why: debugLast.why, w, t: debugLast.t!.slice(), cells: debugLast.cells.slice() }); }
          featFail.tried++;
        }
      }
      return { t: g.t, doorCells, stamp, ox, oy, nearCell, farCell, ground, ceil, bands, times: v.times, nav: v.nav, dists: v.dists, fromNear: v.fromNear, fromFar: v.fromFar };
    } catch (e) {
      if (!(e instanceof GenFail)) throw e;
      lastErr = e.message;
    }
  }
  throw new GenFail(`room ${r.id} (${r.role} ${r.cw}x${r.ch}): ${lastErr}`);
}

/** Fill empty pockets nothing could ever get into (keeps the trap check honest and the rooms tidy). */
function sealPockets(g: Grid, doorCells: number[]): void {
  const { w, h, t } = g;
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (const c of doorCells) { seen[c] = 1; stack.push(c); }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w, y = (i - x) / w;
    for (let k = 0; k < 4; k++) {
      const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (seen[j]) continue;
      const v = t[j];
      if (v === T.SOLID || v === T.SLICK) continue; // everything else can be passed by something
      seen[j] = 1; stack.push(j);
    }
  }
  for (let i = 0; i < w * h; i++) if (!seen[i] && t[i] !== T.SOLID && t[i] !== T.SLICK) t[i] = T.SOLID;
}

interface Valid { times: number[][]; nav: Nav; dists: Float32Array[]; fromNear: Float32Array | null; fromFar: Float32Array | null; }
/** how often a room's biome feature had to be taken out again, and why (for the shake-out tools) */
export const featFail: { tried: number; n: number; why: Record<string, number>; keep: boolean; shots: { biome: number; why: string; w: number; t: Uint8Array; cells: number[] }[] } = { tried: 0, n: 0, why: {}, keep: false, shots: [] };
/** last failed validation, for the shake-out tool */
export const debugLast: { t: Uint8Array | null; w: number; why: string; cells: number[] } = { t: null, w: 0, why: '', cells: [] };
function fail(g: Grid, why: string, cells: number[]): null { debugLast.t = g.t.slice(); debugLast.w = g.w; debugLast.why = why; debugLast.cells = cells; return null; }

/**
 * All doors on the same side of the obstacle (plus that side's gate mouth) must reach each other
 * with base moves, and no standable cell anywhere in the room may be a trap: from every one of
 * them some door must be reachable with no abilities.
 */
function validate(g: Grid, r: PRoom, doorCells: number[], nearCell: number, farCell: number, joints: number[]): Valid | null {
  sealPockets(g, doorCells);
  const nav = new Nav(g, r.cls, r.wind);
  const n = r.doors.length;
  const times: number[][] = [];
  const dists: Float32Array[] = doorCells.map(c => nav.reach([c]));
  for (let i = 0; i < n; i++) {
    times.push([]);
    for (let j = 0; j < n; j++) {
      const t = dists[i][doorCells[j]];
      times[i].push(t);
      if (r.doors[i].area === r.doors[j].area && !(t < Infinity)) return fail(g, `door ${i} cannot reach door ${j}`, [doorCells[i], doorCells[j]]);
    }
  }
  let fromNear: Float32Array | null = null, fromFar: Float32Array | null = null;
  if (r.gate) {
    const dn = nav.reach([nearCell]), df = nav.reach([farCell]);
    fromNear = dn; fromFar = df;
    for (let i = 0; i < n; i++) {
      const c = r.doors[i].area === 0 ? nearCell : farCell;
      const back = r.doors[i].area === 0 ? dn : df;
      if (!(dists[i][c] < Infinity) || !(back[doorCells[i]] < Infinity)) return fail(g, `door ${i} and its gate mouth are not connected`, [doorCells[i], c]);
    }
  }
  // (the far side of an obstacle is always free to leave: hatch or drop, proven by the gate audit)
  const out = nav.reachTo(r.gate ? [...doorCells, nearCell, farCell, ...joints] : doorCells);
  for (let i = 0; i < out.length; i++) if (nav.stand[i] && !(out[i] < Infinity)) return fail(g, 'trap', [i]);
  // water: held in by walls and a floor, and with a bank to climb out at that leads to a door
  for (const pool of nav.pools) if (!pool.ok || !pool.banks.some(b => out[b] < Infinity)) return fail(g, 'pool with no way out', [pool.cells[0]]);
  return { times, nav, dists, fromNear, fromFar };
}
