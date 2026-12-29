// Obstacle modules ("gates"). Each is a sealed box of tiles with a low vestibule on
// each side, so what happens outside the box cannot change whether it can be passed.
// Canonical orientation: near side on the left, far side on the right.
import { T, AB } from '../core/consts';
import type { Rect } from '../bot/search';

export class Grid {
  w: number; h: number; t: Uint8Array;
  constructor(w: number, h: number, fill: number = T.SOLID) { this.w = w; this.h = h; this.t = new Uint8Array(w * h).fill(fill); }
  get(x: number, y: number): number { return x < 0 || y < 0 || x >= this.w || y >= this.h ? T.SOLID : this.t[y * this.w + x]; }
  set(x: number, y: number, v: number): void { if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.t[y * this.w + x] = v; }
  /** inclusive rectangle */
  rect(x0: number, y0: number, x1: number, y1: number, v: number): void {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(x, y, v);
  }
  /** replace only tiles equal to `from` */
  swap(x0: number, y0: number, x1: number, y1: number, from: number, to: number): void {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (this.get(x, y) === from) this.set(x, y, to);
  }
}

export interface Stamp {
  w: number; h: number; t: Uint8Array;
  nearY: number; farY: number; // floor rows at the left (near) and right (far) edges
  anchors: number[]; // px, relative to stamp
  hatches: Hatch[]; // far-side pressure plates that open the obstacle for good
  focus: { x: number; y: number }; // obstacle centre (tile), for the map marker
  fields: number[]; // grounding fields, tile rects x0,y0,x1,y1 (exclusive end): Invert does nothing inside
  joints: number[]; // chained obstacles: standable cells (x,y pairs) on the seams between them
}
/** plate position (the tile above the floor) and the tile edits it applies: x,y,tile triples */
export interface Hatch { x: number; y: number; edits: number[]; }

/** `then`: a second obstacle straight after the first, sharing its exit passage (combined tests). */
export interface GateSpec { fam: string; p: number; variant: string; nf: boolean; hatch: boolean; then?: GateSpec; ab?: number; /* chained: the ability this half is for */ }

/** What an obstacle asks for, one entry per ability in the order they are met: the kind of obstacle and the ability it is for. */
export function gateParts(g: { spec: GateSpec; req: number[] }): { fam: string; ability: number }[] {
  const { spec, req } = g;
  if (!spec.then) return req.map(ability => ({ fam: spec.fam, ability })); // (one obstacle too big for either ability alone)
  return [spec, spec.then].map((s, i) => ({ fam: s.fam, ability: s.ab ?? req[i] }));
}

export interface Family {
  key: string;
  rel: number[]; // abilities whose reach is measured against the size parameter
  pmin: number; pmax: number;
  fixed: boolean; // no size parameter
  twoWay: boolean; // blocks in both directions (so may need a hatch); false = free to return
  nfVariant: boolean; // has a ceiling-spike variant for runs that own Invert
  hatchable: boolean;
  maxSub: number; // largest subset of `rel` that is calibrated; bigger combinations simply don't use this family
}

const VERT = [AB.SKYHOP, AB.COIL, AB.SURGE, AB.BLINK];
const HORZ = [AB.SKYHOP, AB.DRIFT, AB.DASH, AB.BLINK, AB.RAM, AB.SURGE, AB.COIL];

export const FAMILIES: Record<string, Family> = {
  LEDGE: { key: 'LEDGE', rel: VERT, pmin: 3, pmax: 22, fixed: false, twoWay: false, nfVariant: true, hatchable: false, maxSub: 5 },
  SHAFT: { key: 'SHAFT', rel: VERT, pmin: 3, pmax: 22, fixed: false, twoWay: false, nfVariant: true, hatchable: false, maxSub: 5 },
  WALLTOP: { key: 'WALLTOP', rel: VERT, pmin: 3, pmax: 22, fixed: false, twoWay: true, nfVariant: true, hatchable: true, maxSub: 5 },
  PIT: { key: 'PIT', rel: HORZ, pmin: 4, pmax: 34, fixed: false, twoWay: true, nfVariant: true, hatchable: true, maxSub: 3 },
  LOWPIT: { key: 'LOWPIT', rel: [AB.SKYHOP, AB.DRIFT, AB.DASH, AB.BLINK, AB.RAM, AB.SURGE], pmin: 2, pmax: 34, fixed: false, twoWay: true, nfVariant: true, hatchable: true, maxSub: 5 },
  SPIKERUN: { key: 'SPIKERUN', rel: [AB.SKYHOP, AB.DRIFT, AB.DASH, AB.BLINK, AB.RAM, AB.COIL, AB.SURGE], pmin: 3, pmax: 34, fixed: false, twoWay: true, nfVariant: true, hatchable: true, maxSub: 3 },
  TUNNEL: { key: 'TUNNEL', rel: [], pmin: 0, pmax: 0, fixed: true, twoWay: true, nfVariant: true, hatchable: true, maxSub: 5 },
  CRACKED: { key: 'CRACKED', rel: [], pmin: 0, pmax: 0, fixed: true, twoWay: true, nfVariant: true, hatchable: true, maxSub: 5 },
  GRATE: { key: 'GRATE', rel: [], pmin: 0, pmax: 0, fixed: true, twoWay: true, nfVariant: true, hatchable: true, maxSub: 5 },
  SOILWALL: { key: 'SOILWALL', rel: [], pmin: 0, pmax: 0, fixed: true, twoWay: true, nfVariant: true, hatchable: true, maxSub: 5 },
  BRITTLE: { key: 'BRITTLE', rel: [], pmin: 0, pmax: 0, fixed: true, twoWay: true, nfVariant: true, hatchable: true, maxSub: 5 },
};

/** How each ability can be gated: family, variant (special feature), and whether the ability passes any size ('qual') or is measured ('rel'). */
export interface GateOption { fam: string; variant: string; mode: 'rel' | 'qual'; blockedBy: number[]; }
export const GATE_OPTIONS: Record<number, GateOption[]> = {
  [AB.SKYHOP]: [{ fam: 'LEDGE', variant: '', mode: 'rel', blockedBy: [] }, { fam: 'PIT', variant: '', mode: 'rel', blockedBy: [] }, { fam: 'LOWPIT', variant: '', mode: 'rel', blockedBy: [] }],
  [AB.DRIFT]: [{ fam: 'PIT', variant: '', mode: 'rel', blockedBy: [] }, { fam: 'LEDGE', variant: 'updraft', mode: 'qual', blockedBy: [] }],
  [AB.PLUNGE]: [{ fam: 'BRITTLE', variant: '', mode: 'qual', blockedBy: [] }, { fam: 'SPIKERUN', variant: '', mode: 'qual', blockedBy: [] }],
  [AB.SLIDE]: [{ fam: 'TUNNEL', variant: '', mode: 'qual', blockedBy: [] }],
  [AB.COIL]: [{ fam: 'LEDGE', variant: '', mode: 'rel', blockedBy: [] }],
  [AB.WALLKICK]: [{ fam: 'SHAFT', variant: '', mode: 'qual', blockedBy: [] }],
  [AB.CLAWS]: [{ fam: 'LEDGE', variant: 'rough', mode: 'qual', blockedBy: [] }, { fam: 'SHAFT', variant: '', mode: 'qual', blockedBy: [] }],
  [AB.DASH]: [{ fam: 'LOWPIT', variant: '', mode: 'rel', blockedBy: [] }, { fam: 'PIT', variant: '', mode: 'rel', blockedBy: [] }],
  [AB.BLINK]: [{ fam: 'GRATE', variant: '', mode: 'qual', blockedBy: [] }, { fam: 'LEDGE', variant: '', mode: 'rel', blockedBy: [] }, { fam: 'LOWPIT', variant: '', mode: 'rel', blockedBy: [] }],
  [AB.RAM]: [{ fam: 'CRACKED', variant: '', mode: 'qual', blockedBy: [] }, { fam: 'PIT', variant: '', mode: 'rel', blockedBy: [] }],
  [AB.SURGE]: [{ fam: 'LEDGE', variant: '', mode: 'rel', blockedBy: [] }],
  [AB.TETHER]: [{ fam: 'PIT', variant: 'rings', mode: 'qual', blockedBy: [] }, { fam: 'LEDGE', variant: 'rings', mode: 'qual', blockedBy: [] }],
  [AB.INVERT]: [{ fam: 'WALLTOP', variant: '', mode: 'qual', blockedBy: [] }, { fam: 'SPIKERUN', variant: '', mode: 'qual', blockedBy: [AB.PLUNGE] }],
  [AB.BURROW]: [{ fam: 'SOILWALL', variant: '', mode: 'qual', blockedBy: [] }, { fam: 'LEDGE', variant: 'soil', mode: 'qual', blockedBy: [] }],
};

export const VEST = 4; // vestibule length (tiles); vestibules are 3 tiles high

export function buildStamp(s: GateSpec): Stamp {
  const a = buildSingle(s);
  if (!s.then) return a;
  const b = buildStamp(s.then);
  // join end to end, lining up a's exit floor with b's entrance floor
  const ya = Math.max(0, b.nearY - a.farY), yb = Math.max(0, a.farY - b.nearY);
  const g = new Grid(a.w + b.w, Math.max(ya + a.h, yb + b.h));
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) g.set(x, ya + y, a.t[y * a.w + x]);
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) g.set(a.w + x, yb + y, b.t[y * b.w + x]);
  const anchors: number[] = [];
  for (let i = 0; i < a.anchors.length; i += 2) anchors.push(a.anchors[i], a.anchors[i + 1] + ya * 16);
  for (let i = 0; i < b.anchors.length; i += 2) anchors.push(b.anchors[i] + a.w * 16, b.anchors[i + 1] + yb * 16);
  const shift = (h: Hatch, dx: number, dy: number): Hatch => ({ x: h.x + dx, y: h.y + dy, edits: h.edits.map((v, i) => (i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v)) });
  return {
    w: g.w, h: g.h, t: g.t, nearY: ya + a.nearY, farY: yb + b.farY, anchors,
    hatches: [...a.hatches.map(h => shift(h, 0, ya)), ...b.hatches.map(h => shift(h, a.w, yb))],
    focus: { x: a.focus.x, y: a.focus.y + ya },
    fields: [...a.fields.map((v, i) => (i % 2 ? v + ya : v)), ...b.fields.map((v, i) => (i % 2 ? v + yb : v + a.w))],
    joints: [...a.joints.map((v, i) => (i % 2 ? v + ya : v)), a.w - 1, ya + a.farY - 1, a.w, ya + a.farY - 1, ...b.joints.map((v, i) => (i % 2 ? v + yb : v + a.w))],
  };
}

function buildSingle(s: GateSpec): Stamp {
  const p = s.p;
  let g: Grid;
  let nearY = 0, farY = 0;
  const anchors: number[] = [];
  let plate: { x: number; y: number } | null = null;
  const edits: number[] = [];
  let focus = { x: 0, y: 0 };
  const vest = (grid: Grid, fn: number, ff: number) => {
    grid.rect(0, fn - 3, VEST - 1, fn - 1, T.EMPTY);
    grid.rect(grid.w - VEST, ff - 3, grid.w - 1, ff - 1, T.EMPTY);
  };
  // (`nf` once put hazards on the ceiling; it now lays a grounding field over the whole obstacle instead)
  const ceilRow = (_grid: Grid, _x0: number, _x1: number, _row: number) => {};

  switch (s.fam) {
    case 'LEDGE': {
      const a = 5, b = 3, ff = 7, fn = ff + p, W = VEST + a + b + VEST, H = fn + 2;
      g = new Grid(W, H);
      vest(g, fn, ff);
      g.rect(VEST, 2, VEST + a - 1, fn - 1, T.EMPTY); // low well
      g.rect(VEST + a, 2, VEST + a + b - 1, ff - 1, T.EMPTY); // upper landing
      g.rect(VEST - 1, 2, VEST - 1, fn - 4, T.SLICK); // left wall of the well
      const fx = VEST + a; // ledge face column
      g.rect(fx, ff, fx, fn - 1, s.variant === 'rough' ? T.SOLID : T.SLICK);
      g.rect(W - VEST, 2, W - VEST, ff - 4, T.SLICK);
      ceilRow(g, VEST, VEST + a + b - 1, 1);
      if (s.variant === 'updraft') g.rect(VEST + 1, 3, VEST + a - 2, fn - 1, T.UPDRAFT);
      if (s.variant === 'rings') {
        const ax = (VEST + 2) * 16 + 8;
        for (let r = fn - 5; r > ff - 1; r -= 5) anchors.push(ax, r * 16 + 8);
        anchors.push((fx + 1) * 16, (ff - 3) * 16 + 8);
      }
      if (s.variant === 'soil') g.rect(fx, ff, fx + 1, fn - 1, T.SOIL);
      nearY = fn; farY = ff; focus = { x: fx, y: ff + (p >> 1) };
      break;
    }
    case 'SHAFT': {
      const ff = 7, fn = ff + p, W = 14, H = fn + 2;
      g = new Grid(W, H);
      vest(g, fn, ff);
      g.rect(4, 2, 6, fn - 1, T.EMPTY); // shaft, 3 wide, rough walls
      g.rect(7, 2, 9, ff - 1, T.EMPTY); // landing at the top
      g.rect(W - VEST, 2, W - VEST, ff - 4, T.SLICK);
      ceilRow(g, 4, 9, 1);
      nearY = fn; farY = ff; focus = { x: 5, y: ff + (p >> 1) };
      break;
    }
    case 'WALLTOP': {
      const a = 5, fn = p + 5, W = VEST + a + 2 + a + VEST, H = fn + 2;
      g = new Grid(W, H);
      vest(g, fn, fn);
      g.rect(VEST, 2, W - VEST - 1, fn - 1, T.EMPTY);
      const wx = VEST + a;
      g.rect(wx, 5, wx + 1, fn - 1, T.SLICK);
      g.rect(VEST - 1, 2, VEST - 1, fn - 4, T.SLICK);
      g.rect(W - VEST, 2, W - VEST, fn - 4, T.SLICK);
      if (s.hatch) {
        g.rect(wx, fn - 3, wx + 1, fn - 1, T.SHUT);
        for (let y = fn - 3; y <= fn - 1; y++) for (let x = wx; x <= wx + 1; x++) edits.push(x, y, T.EMPTY);
        plate = { x: wx + 4, y: fn - 1 };
      }
      nearY = fn; farY = fn; focus = { x: wx, y: 5 + (p >> 1) };
      break;
    }
    case 'PIT': {
      const a = 4, fn = 10, W = VEST + a + p + a + VEST, H = fn + 5;
      g = new Grid(W, H);
      vest(g, fn, fn);
      g.rect(VEST, 2, W - VEST - 1, fn - 1, T.EMPTY);
      const x0 = VEST + a, x1 = x0 + p - 1;
      g.rect(x0, fn, x1, fn + 3, T.EMPTY);
      g.rect(x0, fn + 3, x1, fn + 3, T.RIFT);
      g.rect(x0 - 1, fn, x0 - 1, fn + 3, T.SLICK);
      g.rect(x1 + 1, fn, x1 + 1, fn + 3, T.SLICK);
      g.rect(VEST - 1, 2, VEST - 1, fn - 4, T.SLICK);
      g.rect(W - VEST, 2, W - VEST, fn - 4, T.SLICK);
      ceilRow(g, VEST, W - VEST - 1, 1);
      if (s.variant === 'rings') {
        let ax = x0 + 2;
        for (; ax <= x1 - 1; ax += 5) anchors.push(ax * 16 + 8, (fn - 6) * 16 + 8);
        if (ax - 5 < x1 - 3) anchors.push((x1 - 1) * 16 + 8, (fn - 6) * 16 + 8);
      }
      if (s.hatch) {
        for (let x = x0; x <= x1; x++) edits.push(x, fn, T.ONEWAY);
        plate = { x: x1 + 3, y: fn - 1 };
      }
      nearY = fn; farY = fn; focus = { x: x0 + (p >> 1), y: fn };
      break;
    }
    case 'LOWPIT': {
      const a = 4, fn = 5, W = VEST + a + p + a + VEST, H = fn + 5;
      g = new Grid(W, H);
      g.rect(0, fn - 3, W - 1, fn - 1, T.EMPTY);
      const x0 = VEST + a, x1 = x0 + p - 1;
      g.rect(x0, fn, x1, fn + 3, T.EMPTY);
      g.rect(x0, fn + 3, x1, fn + 3, T.RIFT);
      g.rect(x0 - 1, fn, x0 - 1, fn + 3, T.SLICK);
      g.rect(x1 + 1, fn, x1 + 1, fn + 3, T.SLICK);
      ceilRow(g, x0 - 1, x1 + 1, 1);
      if (s.hatch) {
        for (let x = x0; x <= x1; x++) edits.push(x, fn, T.ONEWAY);
        plate = { x: x1 + 3, y: fn - 1 };
      }
      nearY = fn; farY = fn; focus = { x: x0 + (p >> 1), y: fn };
      break;
    }
    case 'SPIKERUN': {
      const a = 4, fn = 6, W = VEST + a + p + a + VEST, H = fn + 2;
      g = new Grid(W, H);
      vest(g, fn, fn);
      g.rect(VEST, 2, W - VEST - 1, fn - 1, T.EMPTY);
      const x0 = VEST + a, x1 = x0 + p - 1;
      g.rect(x0, fn, x1, fn, T.SPIKE);
      if (s.hatch) {
        for (let x = x0; x <= x1; x++) edits.push(x, fn, T.SOLID);
        plate = { x: x1 + 3, y: fn - 1 };
      }
      nearY = fn; farY = fn; focus = { x: x0 + (p >> 1), y: fn };
      break;
    }
    case 'TUNNEL': {
      const fn = 4, L = 5, W = VEST + L + VEST, H = fn + 2;
      g = new Grid(W, H);
      vest(g, fn, fn);
      g.rect(VEST, fn - 1, VEST + L - 1, fn - 1, T.EMPTY);
      if (s.hatch) {
        g.rect(VEST, fn - 3, VEST + L - 1, fn - 2, T.SHUT);
        for (let y = fn - 3; y <= fn - 2; y++) for (let x = VEST; x < VEST + L; x++) edits.push(x, y, T.EMPTY);
        plate = { x: VEST + L + 1, y: fn - 1 };
      }
      nearY = fn; farY = fn; focus = { x: VEST + 2, y: fn - 1 };
      break;
    }
    case 'CRACKED': {
      const fn = 4, a = 5, W = VEST + a + 2 + a + VEST, H = fn + 2;
      g = new Grid(W, H);
      g.rect(0, fn - 3, W - 1, fn - 1, T.EMPTY);
      const wx = VEST + a;
      g.rect(wx, fn - 3, wx + 1, fn - 1, T.CRACKED);
      if (s.hatch) {
        for (let y = fn - 3; y <= fn - 1; y++) for (let x = wx; x <= wx + 1; x++) edits.push(x, y, T.EMPTY);
        plate = { x: wx + 4, y: fn - 1 };
      }
      nearY = fn; farY = fn; focus = { x: wx, y: fn - 2 };
      break;
    }
    case 'GRATE': {
      const fn = 4, a = 2, W = VEST + a + 2 + a + VEST, H = fn + 2;
      g = new Grid(W, H);
      g.rect(0, fn - 3, W - 1, fn - 1, T.EMPTY);
      const wx = VEST + a;
      g.rect(wx, fn - 3, wx + 1, fn - 1, T.GRATE);
      if (s.hatch) {
        for (let y = fn - 3; y <= fn - 1; y++) for (let x = wx; x <= wx + 1; x++) edits.push(x, y, T.EMPTY);
        plate = { x: wx + 3, y: fn - 1 };
      }
      nearY = fn; farY = fn; focus = { x: wx, y: fn - 2 };
      break;
    }
    case 'SOILWALL': {
      const fn = 4, a = 1, L = 4, W = VEST + a + L + a + VEST, H = fn + 2;
      g = new Grid(W, H);
      g.rect(0, fn - 3, W - 1, fn - 1, T.EMPTY);
      const wx = VEST + a;
      g.rect(wx, fn - 3, wx + L - 1, fn - 1, T.SOIL);
      if (s.hatch) {
        for (let y = fn - 3; y <= fn - 1; y++) for (let x = wx; x < wx + L; x++) edits.push(x, y, T.EMPTY);
        plate = { x: wx + L + 1, y: fn - 1 };
      }
      nearY = fn; farY = fn; focus = { x: wx + 1, y: fn - 2 };
      break;
    }
    case 'BRITTLE': {
      const fn = 4, ff = 12, W = 14, H = ff + 2;
      g = new Grid(W, H);
      g.rect(0, fn - 3, 9, fn - 1, T.EMPTY); // upper gallery
      g.rect(6, fn, 8, fn + 1, T.BRITTLE); // slab, two thick
      g.rect(4, fn + 2, 9, ff - 1, T.EMPTY); // lower chamber
      g.rect(W - VEST, ff - 3, W - 1, ff - 1, T.EMPTY);
      if (s.hatch) {
        for (let x = 6; x <= 8; x++) { edits.push(x, fn, T.ONEWAY); edits.push(x, fn + 1, T.EMPTY); edits.push(x, fn + 2, T.ONEWAY); }
        edits.push(4, fn + 5, T.ONEWAY); edits.push(5, fn + 5, T.ONEWAY);
        plate = { x: W - VEST + 1, y: ff - 1 };
      }
      nearY = fn; farY = ff; focus = { x: 7, y: fn };
      break;
    }
    default:
      throw new Error('unknown gate family ' + s.fam);
  }
  if (s.variant === 'mist') for (let y = 1; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.get(x, y) === T.RIFT && g.get(x, y - 1) === T.EMPTY) g.set(x, y, T.MIST);
  return { w: g.w, h: g.h, t: g.t, nearY, farY, anchors, hatches: plate ? [{ x: plate.x, y: plate.y, edits }] : [], focus, fields: s.nf ? [0, 0, g.w, g.h] : [], joints: [] };
}

/** Mirror a stamp left-right (near side becomes the right edge). */
export function mirrorStamp(s: Stamp): Stamp {
  const t = new Uint8Array(s.w * s.h);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    let v = s.t[y * s.w + (s.w - 1 - x)];
    if (v === T.BELT_L) v = T.BELT_R; else if (v === T.BELT_R) v = T.BELT_L;
    t[y * s.w + x] = v;
  }
  const anchors: number[] = [];
  for (let i = 0; i < s.anchors.length; i += 2) anchors.push(s.w * 16 - s.anchors[i], s.anchors[i + 1]);
  return {
    w: s.w, h: s.h, t, nearY: s.nearY, farY: s.farY, anchors,
    hatches: s.hatches.map(h => ({ x: s.w - 1 - h.x, y: h.y, edits: h.edits.map((v, i) => (i % 3 === 0 ? s.w - 1 - v : v)) })),
    focus: { x: s.w - 1 - s.focus.x, y: s.focus.y },
    fields: s.fields.map((v, i) => (i % 4 === 0 ? s.w - s.fields[i + 2] : i % 4 === 2 ? s.w - s.fields[i - 2] : v)),
    joints: s.joints.map((v, i) => (i % 2 === 0 ? s.w - 1 - v : v)),
  };
}

/** Start position (px) and goal rectangle for crossing a canonical (unmirrored) stamp. */
export function stampEnds(s: Stamp): { nearX: number; nearYpx: number; farX: number; farYpx: number; nearRect: Rect; farRect: Rect } {
  return {
    nearX: 24, nearYpx: s.nearY * 16 - 10, farX: s.w * 16 - 24, farYpx: s.farY * 16 - 10,
    nearRect: { x0: 0, y0: (s.nearY - 3) * 16, x1: 40, y1: s.nearY * 16 },
    farRect: { x0: s.w * 16 - 40, y0: (s.farY - 3) * 16, x1: s.w * 16, y1: s.farY * 16 },
  };
}

export function stampSize(s: GateSpec): { w: number; h: number } {
  const st = buildStamp(s);
  return { w: st.w, h: st.h };
}
