// World layout: draws the run's abilities and biomes, then lays rooms out on the cell grid.
// Structure: a hub, five ability lobes (each a loop that closes back on its entrance through a
// one-way shutter), a final gauntlet, and gated side caches.
import { RNG } from '../core/rng';
import { ABILITIES, N_AB, CELL_W, CELL_H, T } from '../core/consts';
import { FAMILIES, GATE_OPTIONS, GateSpec, buildStamp } from './gates';
import { pickGate, WIND } from './calib';
import { SIDE, OPP } from './types';
import { BIOMES } from './biomes';

export class GenFail extends Error {}

export interface PGate { spec: GateSpec; req: number[]; held: number; cls: string; purpose: string; dirX: number; my: number; }
export interface PDoor { side: number; cell: number; to: number; toDoor: number; kind: number; plateHere: boolean; pos: number; end: number; area: number; sid: number; }
export interface PRoom {
  id: number; cx: number; cy: number; cw: number; ch: number;
  zone: number; role: string; biome: number; cls: string; wind: number;
  gate: PGate | null; ability: number; feature: string; doors: PDoor[];
  held: number; order: number; boss: boolean; pre: boolean; // pre = reached before this zone's ability
}
export interface Plan {
  rooms: PRoom[]; abilities: number[]; biomes: number[]; zoneBiome: number[];
  style: string; nShutters: number; startRoom: number; finalRoom: number;
}

/** The next lobe hangs off a room no farther than this from the end of the last one (room widths, see Layout.walkBack). */
const FAR = 22;

interface Cell { x: number; y: number; }
interface PlanG { spec: GateSpec; cw: number; ch: number; gcls: string; }

// Lobe footprints: width, height (cells) and base weight. A lobe is the ring of rooms round its footprint.
const FOOTPRINTS: [number, number, number][] = [
  [3, 3, 4], [4, 3, 6], [3, 4, 4], [4, 4, 4], [5, 3, 6], [3, 5, 3], [4, 2, 3], [5, 2, 4], [6, 2, 3], [6, 3, 4], [5, 4, 3], [2, 4, 1], [2, 5, 1], [7, 3, 2], [7, 2, 2],
  // towers, strands and great blocks
  [2, 6, 1], [2, 7, 0.6], [3, 6, 1], [3, 7, 0.6], [8, 2, 1], [9, 2, 0.6], [8, 3, 1], [5, 5, 1], [6, 4, 1], [4, 5, 1.5],
];

/**
 * A world's build: drawn once per world, it leans every choice of shape the same way, so that two worlds
 * differ in outline and grain and not only in detail.
 *   shape   what its lobes look like: tall towers, long strands, tight knots, great rings, or a mix
 *   spread  where lobes hang from what came before: any side, downward (a delve), upward (a climb),
 *           sideways (a sprawl), or all to one side (a march east or west)
 *   halls   how often a plain stretch of a lobe is one big room (long, or two cells tall) instead of small ones
 *   links   how many shortcuts (shutters that open from the later side) tie neighbouring rooms together
 */
export const SHAPES = ['mixed', 'tall', 'wide', 'knot', 'grand'] as const;
export const SPREADS = ['any', 'delve', 'climb', 'sprawl', 'east', 'west'] as const;
function footWeight(shape: string, W: number, H: number, base: number): number {
  if (shape === 'tall') return H >= W + 2 ? base * 8 : H > W ? base * 4 : H === W ? base * 0.4 : base * 0.05;
  if (shape === 'wide') return W >= H + 4 ? base * 6 : W >= H + 2 ? base * 3 : base * 0.05;
  if (shape === 'knot') return W * H <= 12 && Math.abs(W - H) <= 1 ? base * 4 : W * H <= 12 ? base : base * 0.03;
  if (shape === 'grand') return W + H >= 10 ? base * 10 : W + H === 9 ? base * 4 : base * 0.1;
  return base;
}
function sidePool(spread: string): number[] {
  const { L, R, U, D } = SIDE;
  if (spread === 'delve') return [D, D, D, D, L, R];
  if (spread === 'climb') return [U, U, U, U, L, R];
  if (spread === 'sprawl') return [L, R, L, R, L, R, L, R, U, D];
  if (spread === 'east') return [R, R, R, R, R, R, U, D];
  if (spread === 'west') return [L, L, L, L, L, L, U, D];
  return [L, R, L, R, U, D];
}

export function drawAbilities(rng: RNG, mask = (1 << N_AB) - 1): number[] {
  for (;;) {
    const all = rng.shuffle([...Array(N_AB).keys()].filter(a => mask & (1 << a)));
    const pick = all.slice(0, 5);
    const walls = pick.filter(a => ABILITIES[a].family === 'wall').length;
    const act = pick.filter(a => ABILITIES[a].active).length;
    if (walls <= 1 && act <= 3 && act >= 1) return pick;
  }
}

export function drawBiomes(rng: RNG): { biomes: number[]; zoneBiome: number[] } {
  const n = rng.chance(0.5) ? 3 : 4;
  const biomes = rng.shuffle([0, 1, 2, 3, 4, 5]).slice(0, n);
  // zones: 0 hub, 1..5 lobes, 6 final. Biomes change at random cut points, in order.
  const cuts = rng.shuffle([2, 3, 4, 5]).slice(0, n - 1).sort((a, b) => a - b);
  const zoneBiome: number[] = [];
  let bi = 0;
  for (let z = 0; z <= 6; z++) { if (bi < cuts.length && z >= cuts[bi]) bi++; zoneBiome.push(biomes[bi]); }
  return { biomes, zoneBiome };
}

function ringCells(fx: number, fy: number, W: number, H: number): Cell[] {
  const r: Cell[] = [];
  for (let x = 0; x < W; x++) r.push({ x: fx + x, y: fy });
  for (let y = 1; y < H; y++) r.push({ x: fx + W - 1, y: fy + y });
  for (let x = W - 2; x >= 0; x--) r.push({ x: fx + x, y: fy + H - 1 });
  for (let y = H - 2; y >= 1; y--) r.push({ x: fx, y: fy + y });
  return r;
}

export class Layout {
  rooms: PRoom[] = [];
  occ = new Map<number, number>();
  nShut = 0; order = 0;
  mode: string; hubStyle = '';
  usedFam = new Map<number, string[]>();
  pre: PRoom[][] = [[], [], [], [], [], [], []]; // rooms of each zone reached before its ability
  entries: PRoom[] = [];
  bossZones: Set<number>;
  finalRoom = -1;
  back: number[] = []; // by room: the walk to it from the end of the lobe before (see walkBack)
  combined: boolean[] = []; // by lobe: its ring holds a combined test
  shape: string; spread: string; halls: number; links: number;

  constructor(public rng: RNG, public ab: number[], public zoneBiome: number[]) {
    this.mode = rng.wpick(['hub', 'chain', 'mixed'], [3, 3, 4]);
    this.shape = rng.wpick([...SHAPES], [3, 2, 2, 2, 2]);
    this.spread = rng.wpick([...SPREADS], [4, 2, 1.5, 2, 1, 1]);
    this.halls = rng.pick([0.1, 0.3, 0.6]);
    this.links = rng.pick([1, 3, 5, 8]);
    const bz = rng.shuffle([2, 3, 4, 5]).slice(0, 2);
    bz.push(rng.chance(0.5) ? 1 : rng.pick([2, 3, 4, 5].filter(z => !bz.includes(z))));
    this.bossZones = new Set(bz);
  }

  whys = new Map<string, number>();
  why(m: string): void { this.whys.set(m, (this.whys.get(m) ?? 0) + 1); }
  key(x: number, y: number): number { return (x + 512) * 1024 + (y + 512); }
  isFree(cx: number, cy: number, cw: number, ch: number): boolean {
    for (let y = cy; y < cy + ch; y++) for (let x = cx; x < cx + cw; x++) if (this.occ.has(this.key(x, y))) return false;
    return true;
  }
  heldAt(zone: number, post: boolean): number {
    let m = 0;
    const n = Math.min(5, post ? zone : zone - 1);
    for (let i = 0; i < n; i++) m |= 1 << this.ab[i];
    return m;
  }
  add(cx: number, cy: number, cw: number, ch: number, zone: number, role: string, held: number): PRoom {
    if (!this.isFree(cx, cy, cw, ch)) throw new GenFail('occupied');
    const biome = this.zoneBiome[zone];
    const cls = BIOMES[biome].cls;
    const wind = cls === 'W' ? (this.rng.chance(0.5) ? WIND : -WIND) : 0;
    const r: PRoom = { id: this.rooms.length, cx, cy, cw, ch, zone, role, biome, cls, wind, gate: null, ability: -1, feature: '', doors: [], held, order: this.order++, boss: false, pre: false };
    this.rooms.push(r);
    for (let y = cy; y < cy + ch; y++) for (let x = cx; x < cx + cw; x++) this.occ.set(this.key(x, y), r.id);
    return r;
  }
  snapshot() { return { n: this.rooms.length, dl: this.rooms.map(r => r.doors.length), nShut: this.nShut, order: this.order, used: new Map([...this.usedFam].map(([k, v]) => [k, v.slice()] as [number, string[]])), pre: this.pre.map(a => a.slice()), entries: this.entries.slice() }; }
  restore(s: ReturnType<Layout['snapshot']>): void {
    for (let i = s.n; i < this.rooms.length; i++) { const r = this.rooms[i]; for (let y = r.cy; y < r.cy + r.ch; y++) for (let x = r.cx; x < r.cx + r.cw; x++) this.occ.delete(this.key(x, y)); }
    this.rooms.length = s.n;
    for (let i = 0; i < s.n; i++) this.rooms[i].doors.length = s.dl[i];
    this.nShut = s.nShut; this.order = s.order; this.usedFam = s.used; this.pre = s.pre; this.entries = s.entries;
  }

  /** End zone (0 left / 1 right) a vertical door must use on a gate room. */
  endFor(r: PRoom, entry: boolean): number {
    if (!r.gate) return -1;
    const nearEnd = r.gate.dirX > 0 ? 0 : 1;
    return entry ? nearEnd : 1 - nearEnd;
  }

  link(a: PRoom, b: PRoom, kind = 0, plateInA = true, endA = -1, endB = -1): void {
    let side = -1;
    let cells: [number, number][] = [];
    const rows = () => { for (let y = Math.max(a.cy, b.cy); y < Math.min(a.cy + a.ch, b.cy + b.ch); y++) cells.push([y - a.cy, y - b.cy]); };
    const cols = () => { for (let x = Math.max(a.cx, b.cx); x < Math.min(a.cx + a.cw, b.cx + b.cw); x++) cells.push([x - a.cx, x - b.cx]); };
    if (a.cx + a.cw === b.cx) { side = SIDE.R; rows(); }
    else if (b.cx + b.cw === a.cx) { side = SIDE.L; rows(); }
    else if (a.cy + a.ch === b.cy) { side = SIDE.D; cols(); }
    else if (b.cy + b.ch === a.cy) { side = SIDE.U; cols(); }
    if (side >= 2) {
      if (a.gate && endA < 0) throw new GenFail('gate room needs an end zone');
      if (b.gate && endB < 0) throw new GenFail('gate room needs an end zone');
      if (endA >= 0) cells = cells.filter(c => c[0] === (endA === 0 ? 0 : a.cw - 1));
      if (endB >= 0) cells = cells.filter(c => c[1] === (endB === 0 ? 0 : b.cw - 1));
    }
    if (side < 0 || !cells.length) throw new GenFail('link: not adjacent');
    const c = this.rng.pick(cells);
    const sid = kind === 1 ? this.nShut++ : -1;
    a.doors.push({ side, cell: c[0], to: b.id, toDoor: b.doors.length, kind, plateHere: plateInA, pos: -1, end: side >= 2 ? endA : -1, area: 0, sid });
    b.doors.push({ side: OPP[side], cell: c[1], to: a.id, toDoor: a.doors.length - 1, kind, plateHere: !plateInA, pos: -1, end: side >= 2 ? endB : -1, area: 0, sid });
  }

  planGate(req: number[], held: number, purpose: string, maxW: number, maxH: number, room: { cls: string; wind: number }, dirX: number): PlanG | null {
    const primary = req[0];
    const gcls = room.cls === 'W' ? (room.wind * dirX > 0 ? 'WT' : 'WH') : room.cls;
    const cands: (PlanG & { wgt: number; key: string })[] = [];
    for (const o of GATE_OPTIONS[primary]) {
      const f = FAMILIES[o.fam];
      if (req.length > 1 && !(o.mode === 'rel' && req.every(r => f.rel.includes(r)))) continue;
      const spec = pickGate(o, gcls, held, req, this.rng, 99, true, purpose === 'intro');
      if (!spec) continue;
      if (purpose === 'intro' && (f.key === 'PIT' || f.key === 'LOWPIT') && spec.variant === '') spec.variant = 'mist';
      const st = buildStamp(spec);
      // an ability is introduced on something that cannot hurt: every ability has such an obstacle, and if none
      // fits here the shrine goes further round the ring
      if (purpose === 'intro' && (st.t.includes(T.RIFT) || st.t.includes(T.SPIKE))) continue;
      const cw = Math.ceil((st.w + 14) / CELL_W), ch = Math.ceil((st.h + 2) / CELL_H);
      if (cw > maxW || ch > maxH) continue;
      const key = o.fam + '/' + o.variant;
      let wgt = (this.usedFam.get(primary) ?? []).includes(key) ? 1 : 5;
      if (purpose === 'intro' && spec.variant === 'mist') wgt *= 0.05; // (a mist pit is harmless, but it does send you back: a ledge or a wall first, if there is one)
      cands.push({ spec, cw, ch, gcls, wgt, key });
    }
    if (req.length === 2) {
      // chained: one obstacle for each ability, back to back with no room to rest between
      const single = (ab: number): GateSpec[] => {
        const out: GateSpec[] = [];
        for (const o of GATE_OPTIONS[ab]) { const sp = pickGate(o, gcls, held, [ab], this.rng, 99, true); if (sp) out.push({ ...sp, ab }); }
        return out;
      };
      const as = single(req[0]), bs = single(req[1]);
      for (let tries = 0; tries < 6 && as.length && bs.length; tries++) {
        const a = this.rng.pick(as), b = this.rng.pick(bs);
        // (a lobe's way out shows its own ability's obstacle first: that is the one it has been teasing)
        const spec: GateSpec = purpose === 'threshold' || this.rng.chance(0.5) ? { ...a, then: b } : { ...b, then: a };
        const st = buildStamp(spec);
        const cw = Math.ceil((st.w + 14) / CELL_W), ch = Math.ceil((st.h + 2) / CELL_H);
        if (cw > maxW || ch > maxH) continue;
        cands.push({ spec, cw, ch, gcls, wgt: cands.length ? 1 : 3, key: 'chain/' + a.fam + '+' + b.fam });
      }
    }
    if (!cands.length) return null;
    const c = this.rng.wpick(cands, cands.map(x => x.wgt));
    const u = this.usedFam.get(primary) ?? [];
    u.push(c.key); this.usedFam.set(primary, u);
    return c;
  }

  /**
   * The obstacle at the way out of lobe k (into the next lobe, or the final zone). It asks for the lobe's
   * ability; if the lobe itself holds no combined test, for an earlier ability as well, so that lobes 2 to 5 all
   * end in one. Nothing leads round it: the next lobe is entered here first or not at all.
   * Null if none fits; the caller lays the next zone out some other way.
   */
  planExit(k: number, held: number, maxW: number, maxH: number, room: { cls: string; wind: number }, dirX: number): { g: PlanG; req: number[] } | null {
    const A = this.ab[k - 1];
    const reqs = k >= 2 && !this.combined[k] ? this.rng.shuffle(this.ab.slice(0, k - 1)).map(j => [A, j]) : [[A]];
    for (const req of reqs) { const g = this.planGate(req, held, 'threshold', maxW, maxH, room, dirX); if (g) return { g, req }; }
    return null;
  }

  mkGate(g: PlanG, req: number[], held: number, purpose: string, dirX: number): PGate {
    return { spec: g.spec, req, held, cls: g.gcls, purpose, dirX, my: -1 };
  }

  neighborCells(r: PRoom, side: number): Cell[] {
    const out: Cell[] = [];
    if (side === SIDE.L) for (let y = r.cy; y < r.cy + r.ch; y++) out.push({ x: r.cx - 1, y });
    else if (side === SIDE.R) for (let y = r.cy; y < r.cy + r.ch; y++) out.push({ x: r.cx + r.cw, y });
    else if (side === SIDE.U) for (let x = r.cx; x < r.cx + r.cw; x++) out.push({ x, y: r.cy - 1 });
    else for (let x = r.cx; x < r.cx + r.cw; x++) out.push({ x, y: r.cy + r.ch });
    return out.filter(c => !this.occ.has(this.key(c.x, c.y)));
  }

  // ---------------- hub ----------------
  buildHub(): void {
    const rng = this.rng;
    const style = rng.pick(['row', 'column', 'ell', 'tee', 'plus', 'stair', 'trunk', 'avenue', 'court']);
    this.hubStyle = style;
    const start = this.add(0, 0, rng.int(1, 2), 1, 0, 'start', 0);
    start.feature = 'start';
    const grow = (from: PRoom, side: number, cw: number, ch: number): PRoom | null => {
      const ns = this.neighborCells(from, side);
      if (!ns.length) return null;
      const n = rng.pick(ns);
      let cx = n.x, cy = n.y;
      if (side === SIDE.L) cx = n.x - cw + 1;
      if (side === SIDE.U) cy = n.y - ch + 1;
      if (side <= 1) cy -= rng.int(0, ch - 1); else cx -= rng.int(0, cw - 1);
      if (!this.isFree(cx, cy, cw, ch)) return null;
      const r = this.add(cx, cy, cw, ch, 0, 'hub', 0);
      this.link(from, r);
      return r;
    };
    const w = () => rng.int(1, 2);
    if (style === 'row') { const a = grow(start, SIDE.R, w(), 1); const b = grow(start, SIDE.L, w(), 1); if (a && rng.chance(0.5)) grow(a, SIDE.R, 1, 1); if (b && rng.chance(0.3)) grow(b, SIDE.L, 1, 1); }
    else if (style === 'column') { const a = grow(start, SIDE.D, 1, w()); const b = a && grow(a, SIDE.D, w(), 1); if (b && rng.chance(0.6)) grow(b, SIDE.D, 1, w()); }
    else if (style === 'ell') { const a = grow(start, rng.chance(0.5) ? SIDE.R : SIDE.L, 2, 1); const b = a && grow(a, SIDE.D, 1, 2); if (b && rng.chance(0.5)) grow(b, rng.chance(0.5) ? SIDE.R : SIDE.L, w(), 1); }
    else if (style === 'tee') { grow(start, SIDE.L, w(), 1); grow(start, SIDE.R, w(), 1); const d = grow(start, SIDE.D, 1, w()); if (d && rng.chance(0.4)) grow(d, SIDE.D, 1, 1); }
    else if (style === 'plus') { grow(start, SIDE.L, 1, 1); grow(start, SIDE.R, 1, 1); grow(start, SIDE.U, 1, 1); grow(start, SIDE.D, 1, 1); }
    else if (style === 'trunk') { let r: PRoom | null = start; const n = rng.int(3, 4); for (let i = 0; i < n && r; i++) r = grow(r, SIDE.D, 1, rng.int(1, 2)); } // a shaft of rooms straight down
    else if (style === 'avenue') { const a = grow(start, SIDE.R, rng.int(2, 3), 1); const b = grow(start, SIDE.L, rng.int(2, 3), 1); if (a) grow(a, SIDE.R, 1, 1); if (b && rng.chance(0.5)) grow(b, SIDE.L, 1, 1); } // long halls either side
    else if (style === 'court') { const c = grow(start, SIDE.D, 2, 2); if (c) { grow(c, SIDE.L, 1, 1); grow(c, SIDE.R, 1, 1); if (rng.chance(0.5)) grow(c, SIDE.D, 1, 1); } } // one great room under the start
    else { let r: PRoom | null = start; const hs = rng.chance(0.5) ? SIDE.R : SIDE.L; for (let i = 0; i < 3 && r; i++) r = grow(r, i % 2 === 0 ? hs : SIDE.D, 1, 1); }
    for (const r of this.rooms) { r.pre = true; this.pre[0].push(r); }
  }

  parentsFor(k: number, tries: number): PRoom[] {
    const hub = this.pre[0];
    const prev = k >= 2 ? this.pre[k - 1] : [];
    if (k === 1) return hub;
    // crowded map: anywhere the player can be before owning the previous ability
    if (tries > 250) return this.rooms.filter(r => !r.boss && r.role !== 'shrine' && r.role !== 'cache' && r.role !== 'threshold' && (r.zone <= k - 2 || (r.zone === k - 1 && r.pre)));
    if (this.mode === 'hub') return this.rng.chance(0.85) ? hub : prev;
    if (this.mode === 'chain') return this.rng.chance(0.85) ? prev : hub;
    return this.rng.chance(0.5) ? hub : prev;
  }

  /**
   * How long is the walk back to each room from where lobe k's loop closes? In room widths (a storey counts 0.8, an
   * obstacle half a room more), by the doors there are so far: every loop is closed and open by then, and nothing
   * stands in the way that is not already passed. One is about 2.7 s, close enough (r = 0.96) to place the next
   * lobe within the 60 s walk that `checkAndRoute` measures exactly; without this most discarded worlds failed there.
   */
  walkBack(k: number): number[] {
    const cost = (r: PRoom) => r.cw + r.ch * 0.8 + (r.gate ? 0.5 : 0);
    const dist: number[] = this.rooms.map(() => Infinity), done: boolean[] = [];
    if (!this.entries[k]) return dist.fill(0);
    dist[this.entries[k].id] = cost(this.entries[k]);
    for (;;) {
      let u = -1;
      for (let i = 0; i < dist.length; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0) return dist;
      done[u] = true;
      for (const d of this.rooms[u].doors) dist[d.to] = Math.min(dist[d.to], dist[u] + cost(this.rooms[d.to]));
    }
  }

  // ---------------- ability lobes ----------------
  buildLobe(k: number): void {
    this.whys.clear();
    this.back = this.walkBack(k - 1);
    for (let tries = 0; tries < 500; tries++) {
      const snap = this.snapshot();
      try { if (this.tryLobe(k, tries)) return; this.why('space'); } catch (e) { if (!(e instanceof GenFail)) throw e; this.why(e.message); }
      this.restore(snap);
    }
    throw new GenFail('no room for lobe ' + k + ' [' + [...this.whys].sort((a, b) => b[1] - a[1]).slice(0, 3).map(w => w[0] + ' x' + w[1]).join(', ') + '] ' + ABILITIES[this.ab[k - 1]].key + (k >= 2 ? ' after ' + ABILITIES[this.ab[k - 2]].key : ''));
  }

  private tryLobe(k: number, tries: number): boolean {
    const rng = this.rng;
    const A = this.ab[k - 1];
    const heldPre = this.heldAt(k, false), heldPost = this.heldAt(k, true);
    const P = rng.pick(this.parentsFor(k, tries));
    if (this.back[P.id] > FAR) return false;
    // (a crowded map stops being choosy about where the next lobe hangs and what shape it has)
    const s = rng.pick(sidePool(tries > 160 ? 'any' : this.spread));
    if (s >= 2 && P.gate) return false;
    const ns = this.neighborCells(P, s);
    if (!ns.length) return false;
    const n = rng.pick(ns);
    let eDir = s === SIDE.R ? 1 : s === SIDE.L ? -1 : rng.chance(0.5) ? 1 : -1;
    let T: PRoom | null = null;
    let ex: number, ey: number;
    const zenv = { cls: BIOMES[this.zoneBiome[k]].cls, wind: 0 };
    if (k >= 2) {
      const twind = zenv.cls === 'W' ? (rng.chance(0.5) ? WIND : -WIND) : 0;
      const exit = this.planExit(k - 1, heldPre, 2, 2, { cls: zenv.cls, wind: twind }, eDir);
      if (!exit) throw new GenFail('threshold gate');
      const g = exit.g;
      const tw = g.cw, th = g.ch;
      let tx: number, ty: number;
      if (s === SIDE.R) { tx = n.x; ty = n.y - rng.int(0, th - 1); }
      else if (s === SIDE.L) { tx = n.x - tw + 1; ty = n.y - rng.int(0, th - 1); }
      else { tx = eDir > 0 ? n.x : n.x - tw + 1; ty = s === SIDE.D ? n.y : n.y - th + 1; }
      if (!this.isFree(tx, ty, tw, th)) return false;
      T = this.add(tx, ty, tw, th, k, 'threshold', heldPre);
      T.wind = twind;
      T.gate = this.mkGate(g, exit.req, heldPre, 'threshold', eDir);
      this.link(P, T, 0, true, -1, this.endFor(T, true));
      ex = eDir > 0 ? tx + tw : tx - 1; ey = ty + rng.int(0, th - 1);
    } else { ex = n.x; ey = n.y; }
    const shape = tries > 220 ? 'mixed' : this.shape;
    const [W, H] = rng.wpick(FOOTPRINTS, FOOTPRINTS.map(f => footWeight(shape, f[0], f[1], f[2])));
    const fx = eDir > 0 ? ex : ex - W + 1;
    let top: boolean;
    if (!T && s === SIDE.D) top = true; else if (!T && s === SIDE.U) top = false; else top = rng.chance(0.5);
    const fy = top ? ey : ey - H + 1;
    if (!this.isFree(fx, fy, W, H)) return false;
    const ring = ringCells(fx, fy, W, H);
    const n0 = ring.findIndex(c => c.x === ex && c.y === ey);
    if (n0 < 0) return false;
    const N = ring.length;
    // prefer travelling so that the last side (boss, then the shutter home) is horizontal
    const nxt = ring[(n0 + 1) % N];
    let dir = nxt.y !== ey ? 1 : -1;
    if (rng.chance(0.25)) dir = -dir;
    const isCorner = (c: Cell) => (c.x === fx || c.x === fx + W - 1) && (c.y === fy || c.y === fy + H - 1);
    const sides: Cell[][] = [[], [], [], []];
    const corners: Cell[] = [];
    let si = 0;
    for (let j = 1; j < N; j++) {
      const c = ring[(((n0 + dir * j) % N) + N) % N];
      if (isCorner(c)) { corners.push(c); si++; } else sides[si].push(c);
    }
    if (corners.length !== 3) return false;

    const E = this.add(ex, ey, 1, 1, k, 'entry', heldPre);
    E.pre = true;
    if (T) this.link(T, E); else this.link(P, E);
    const zoneRooms: PRoom[] = T ? [T, E] : [E];
    if (T) T.pre = true;
    let prev = E, prevCell: Cell = { x: ex, y: ey };
    let shrine = false, tests = 0;
    const wantTests = rng.int(2, 3);
    const hasBoss = this.bossZones.has(k);
    const bossCells = sides[3].length === 0 ? 0 : (sides[3].length >= 3 && sides[3][0].y === sides[3][1].y ? 2 : 1);
    const chain = (r: PRoom) => { this.link(prev, r, 0, true, this.endFor(prev, false), this.endFor(r, true)); prev = r; zoneRooms.push(r); };
    // `grow`: extra rows for a room on a horizontal run (negative = upward)
    const runRoom = (cells: Cell[], role: string, held: number, horiz: boolean, grow = 0): PRoom => {
      const x0 = Math.min(...cells.map(c => c.x)), y0 = Math.min(...cells.map(c => c.y));
      return this.add(x0, grow < 0 ? y0 + grow : y0, horiz ? cells.length : 1, horiz ? 1 + Math.abs(grow) : cells.length, k, role, held);
    };
    for (let sIdx = 0; sIdx < 4; sIdx++) {
      const cells = sides[sIdx];
      const reserve = sIdx === 3 ? bossCells : 0;
      let i = 0;
      while (i < cells.length - reserve) {
        const rem = cells.length - reserve - i;
        const horiz = cells[i].y === prevCell.y && (cells.length < 2 || cells[0].y === cells[1].y) ? true : cells.length >= 2 ? cells[0].y === cells[1].y : cells[i].y === prevCell.y;
        const step = horiz ? Math.sign(cells[i].x - prevCell.x) || 1 : 0;
        // which end we enter a vertical room from must match where the previous room let us out
        let dirX = horiz ? step : rng.chance(0.5) ? 1 : -1;
        if (!horiz && prev.gate && prev.cw === 1) dirX = this.endFor(prev, false) === 0 ? 1 : -1;
        const maxW = horiz ? rem : 1, maxH = horiz ? 2 : rem;
        const wind = zenv.cls === 'W' ? (rng.chance(0.5) ? WIND : -WIND) : 0;
        const renv = { cls: zenv.cls, wind };
        let room: PRoom | null = null;
        let used = 0;
        const place = (g: PlanG, role: string, req: number[], held: number, purpose: string): boolean => {
          let n = horiz ? g.cw : g.ch;
          // vertical rooms may be taller than the module needs
          if (!horiz && n < rem && rng.chance(0.4)) n++;
          let grow = 0;
          if (horiz && g.ch === 2) {
            // a tall obstacle on a horizontal run: grow into the loop's interior, else outward
            const y = cells[i].y, x0 = Math.min(cells[i].x, cells[i + n - 1].x);
            const inward = y === fy ? 1 : -1;
            if (this.isFree(x0, y + inward, n, 1)) grow = inward;
            else if (this.isFree(x0, y - inward, n, 1)) grow = -inward;
            else return false;
          }
          used = n;
          room = runRoom(cells.slice(i, i + used), role, held, horiz, grow);
          room.wind = wind;
          room.gate = this.mkGate(g, req, held, purpose, dirX);
          return true;
        };
        if (sIdx >= 1 && !shrine) {
          const g = this.planGate([A], heldPost, 'intro', maxW, maxH, renv, dirX);
          if (g && place(g, 'shrine', [A], heldPost, 'intro')) {
            room!.ability = A; room!.feature = 'shrine'; room!.held = heldPre;
            shrine = true;
          } else if (sIdx === 3) throw new GenFail('shrine does not fit');
        } else if (shrine && tests < wantTests) {
          let g: PlanG | null = null, req = [A], purpose = 'test';
          if (k >= 2 && tests >= 1 && rng.chance(0.8)) {
            const j = this.ab[rng.int(0, k - 2)];
            g = this.planGate([A, j], heldPost, 'combo', maxW, maxH, renv, dirX);
            if (g) { req = [A, j]; purpose = 'combo'; }
          }
          if (!g) g = this.planGate([A], heldPost, 'test', maxW, maxH, renv, dirX);
          if (g && place(g, 'test', req, heldPost, purpose)) tests++;
        } else if (!shrine && k >= 2 && sIdx === 0 && rng.chance(0.55)) {
          const j = this.ab[rng.int(0, k - 2)];
          const g = this.planGate([j], heldPre, 'review', maxW, maxH, renv, dirX);
          if (g) place(g, 'approach', [j], heldPre, 'review');

        }
        if (!room) {
          // a plain stretch: small rooms, or one hall (up to three cells long; on a level run sometimes two tall, into the ring)
          const hall = rng.chance(this.halls);
          used = Math.min(rem, hall ? rng.int(2, 3) : rng.chance(0.3) ? 2 : 1);
          let grow = 0;
          if (horiz && hall && rng.chance(0.6)) {
            const y = cells[i].y, x0 = Math.min(cells[i].x, cells[i + used - 1].x);
            const inward = y === fy ? 1 : -1;
            if (H >= 3 && this.isFree(x0, y + inward, used, 1)) grow = inward;
          }
          room = runRoom(cells.slice(i, i + used), shrine ? 'path' : 'approach', shrine ? heldPost : heldPre, horiz, grow);
          (room as PRoom).wind = wind;
        }
        const rr = room as PRoom;
        if (!shrine) rr.pre = true;
        chain(rr);
        prevCell = cells[i + used - 1];
        i += used;
      }
      if (sIdx === 3 && reserve > 0) {
        const bc = cells.slice(cells.length - reserve);
        const b = runRoom(bc, hasBoss ? 'boss' : 'arena', heldPost, true);
        b.feature = hasBoss ? 'boss' : 'arena'; b.boss = hasBoss;
        chain(b); prevCell = bc[bc.length - 1];
      }
      if (sIdx < 3) {
        const c = corners[sIdx];
        const last = sIdx === 2 && bossCells === 0;
        const b = this.add(c.x, c.y, 1, 1, k, last ? (hasBoss ? 'boss' : 'arena') : 'bend', shrine ? heldPost : heldPre);
        if (last) { b.feature = hasBoss ? 'boss' : 'arena'; b.boss = hasBoss; }
        if (!shrine) b.pre = true;
        chain(b); prevCell = c;
      }
    }
    if (!shrine || tests < 1) throw new GenFail('lobe has no shrine/tests');
    // the loop closes on the entrance through a shutter that opens from the inside
    this.link(prev, E, 1, true, this.endFor(prev, false), -1);
    this.pre[k] = zoneRooms.filter(r => r.pre && r.role !== 'threshold');
    this.entries[k] = E;
    this.combined[k] = zoneRooms.some(r => r.gate?.purpose === 'combo');
    return true;
  }

  // ---------------- final gauntlet ----------------
  buildFinal(): void {
    this.back = this.walkBack(5);
    for (let tries = 0; tries < 500; tries++) {
      const snap = this.snapshot();
      try { if (this.tryFinal(tries)) return; } catch (e) { if (!(e instanceof GenFail)) throw e; }
      this.restore(snap);
    }
    throw new GenFail('no room for the final zone');
  }

  private tryFinal(tries: number): boolean {
    const rng = this.rng;
    const all = this.heldAt(6, false);
    const cand = tries > 250 ? this.rooms.filter(r => !r.boss && r.role !== 'shrine' && r.role !== 'cache' && r.role !== 'threshold')
      : rng.chance(this.mode === 'hub' ? 0.5 : 0.8) ? this.pre[5] : this.pre[0];
    const P = rng.pick(cand);
    if (this.back[P.id] > FAR) return false;
    const s = rng.pick([SIDE.L, SIDE.R]);
    const ns = this.neighborCells(P, s);
    if (!ns.length) return false;
    const n = rng.pick(ns);
    const dirX = s === SIDE.R ? 1 : -1;
    const zb = BIOMES[this.zoneBiome[6]];
    const mkEnv = () => ({ cls: zb.cls, wind: zb.cls === 'W' ? (rng.chance(0.5) ? WIND : -WIND) : 0 });
    let prev = P;
    let x = n.x; const y = n.y;
    // order: the last ability guards the door, then the others in random order
    const seq = [this.ab[4], ...rng.shuffle(this.ab.slice(0, 4)).slice(0, 3)];
    for (let i = 0; i < seq.length; i++) {
      const env = mkEnv();
      const exit = i === 0 ? this.planExit(5, all, 3, 2, env, dirX) : null;
      const g = i === 0 ? exit?.g : this.planGate([seq[i]], all, 'final', 3, 2, env, dirX);
      if (!g) throw new GenFail('final gate');
      const cx = dirX > 0 ? x : x - g.cw + 1;
      const cy = y - (g.ch > 1 ? rng.int(0, g.ch - 1) : 0);
      if (!this.isFree(cx, cy, g.cw, g.ch)) return false;
      const r = this.add(cx, cy, g.cw, g.ch, 6, i === 0 ? 'threshold' : 'gauntlet', all);
      r.wind = env.wind;
      r.gate = this.mkGate(g, exit ? exit.req : [seq[i]], all, i === 0 ? 'threshold' : 'final', dirX);
      this.link(prev, r);
      prev = r; x = dirX > 0 ? cx + g.cw : cx - 1;
    }
    const cx = dirX > 0 ? x : x - 1;
    if (!this.isFree(cx, y - 1, 2, 2)) return false;
    const boss = this.add(cx, y - 1, 2, 2, 6, 'final', all);
    boss.feature = 'final'; boss.boss = true;
    this.link(prev, boss);
    this.finalRoom = boss.id;
    return true;
  }

  // ---------------- side caches ----------------
  buildCaches(): void {
    const rng = this.rng;
    for (let j = 1; j <= 5; j++) {
      const count = 1 + (rng.chance(0.7) ? 1 : 0);
      for (let c = 0; c < count; c++) {
        const early = c === 0;
        for (let tries = 0; tries < 80; tries++) {
          const pool = this.rooms.filter(r => !r.boss && r.role !== 'shrine' && r.role !== 'cache' && r.role !== 'final' && r.zone !== 6 && r.doors.length < 4
            && (early ? (r.zone < j || (r.zone === j && r.pre)) : r.zone > j || (r.zone === j && !r.pre)));
          if (!pool.length) break;
          const P = rng.pick(pool);
          // where it hangs: beside its room, above or below it, or at the end of a short spur
          // (the early cache is there to be seen before its ability is owned: it stays one door from the way through)
          const how = rng.wpick(['side', 'vertical', 'spur'], [5, P.gate ? 0 : 2.5, early ? 0 : 3.5]);
          const s = how === 'vertical' ? (rng.chance(0.5) ? SIDE.U : SIDE.D) : rng.chance(0.5) ? SIDE.L : SIDE.R;
          const ns = this.neighborCells(P, s);
          if (!ns.length) continue;
          let n = rng.pick(ns);
          const dirX = s === SIDE.R ? 1 : s === SIDE.L ? -1 : rng.chance(0.5) ? 1 : -1;
          const held = this.heldAt(j, true) | P.held;
          const wind = P.cls === 'W' ? (rng.chance(0.5) ? WIND : -WIND) : 0;
          const snap = this.snapshot();
          try {
            let from = P;
            if (how === 'spur') {
              const sp = this.add(n.x, n.y, 1, 1, P.zone, 'spur', P.held);
              sp.pre = false;
              this.link(P, sp);
              from = sp; n = { x: n.x + dirX, y: n.y };
              if (this.occ.has(this.key(n.x, n.y))) throw new GenFail('cache space');
            }
            const g = this.planGate([this.ab[j - 1]], held, 'cache', 2, 2, { cls: P.cls, wind }, dirX);
            if (!g) throw new GenFail('cache gate');
            const cx = dirX > 0 ? n.x : n.x - g.cw + 1;
            const cy = how === 'vertical' ? (s === SIDE.D ? n.y : n.y - g.ch + 1) : n.y - (g.ch > 1 ? rng.int(0, g.ch - 1) : 0);
            if (!this.isFree(cx, cy, g.cw, g.ch)) throw new GenFail('cache space');
            const r = this.add(cx, cy, g.cw, g.ch, P.zone, 'cache', held);
            r.wind = wind; r.feature = 'cache';
            r.gate = this.mkGate(g, [this.ab[j - 1]], held, 'cache', dirX);
            if (how === 'vertical') this.link(from, r, 0, true, -1, this.endFor(r, true)); else this.link(from, r);
            break;
          } catch (e) { if (!(e instanceof GenFail)) throw e; this.restore(snap); }
        }
      }
    }
  }

  // ---------------- shortcuts ----------------
  /**
   * Shutters between plain rooms that happen to be neighbours on the map but far apart on the way through
   * it. Each opens from the room reached later (later rooms need every ability the earlier ones do, so a
   * shutter opened from there can lead nowhere new): closed, it is a wall; once opened it is a way back,
   * and a loop for later journeys.
   *
   * A lobe's rooms past its ability can be opened into only from the same lobe. The next lobe needs no more
   * than the ability, not the lobe's tests: a player who takes it and turns back can be in the next lobe with
   * every test still ahead, and a shutter from there into the far half of the ring would let him round them all
   * to the boss. With this rule the introduction and the tests are the only way in, whatever order he goes in
   * (`checkLessons` in worldgen.ts makes sure).
   */
  buildShortcuts(): void {
    const rng = this.rng;
    if (!this.links) return;
    // (a spur is made late but hangs off an early room: its place in the order says nothing, so it gets no shortcut)
    const plain = (r: PRoom) => !r.gate && !r.boss && !r.feature && r.role !== 'entry' && r.role !== 'cache' && r.role !== 'spur' && r.role !== 'threshold' && r.zone !== 6 && r.doors.length <= 3;
    const cands: [PRoom, PRoom, number][] = [];
    for (const a of this.rooms) {
      if (!plain(a)) continue;
      for (const side of [SIDE.R, SIDE.D]) {
        const seen = new Set<number>();
        for (const c of this.neighborCellsAll(a, side)) {
          const id = this.occ.get(this.key(c.x, c.y));
          if (id === undefined || seen.has(id)) continue;
          seen.add(id);
          const b = this.rooms[id];
          if (!plain(b) || a.doors.some(d => d.to === b.id)) continue;
          const [first, second] = a.order < b.order ? [a, b] : [b, a];
          if (!first.pre && first.zone !== second.zone) continue; // (would open past another lobe's tests)
          // worth a door only if the way round is long: count rooms apart in the order they are reached
          const apart = Math.abs(a.order - b.order);
          if (apart < 4) continue;
          cands.push([a, b, Math.min(apart, 30) + (a.zone !== b.zone ? 12 : 0)]);
        }
      }
    }
    let made = 0;
    while (made < this.links && cands.length) {
      const i = rng.wpick(cands.map((_, k) => k), cands.map(c => c[2]));
      const [a, b] = cands.splice(i, 1)[0];
      if (a.doors.length > 3 || b.doors.length > 3) continue;
      const later = a.order > b.order ? a : b, earlier = later === a ? b : a;
      this.link(later, earlier, 1, true);
      made++;
    }
  }
  neighborCellsAll(r: PRoom, side: number): Cell[] {
    const out: Cell[] = [];
    if (side === SIDE.R) for (let y = r.cy; y < r.cy + r.ch; y++) out.push({ x: r.cx + r.cw, y });
    else for (let x = r.cx; x < r.cx + r.cw; x++) out.push({ x, y: r.cy + r.ch });
    return out;
  }

  // ---------------- door positions ----------------
  assignDoors(): void {
    const rng = this.rng;
    const rowPick = () => rng.pick([15, 15, 15, 15, 14, 13, 12, 11, 10, 9, 8]);
    const setLR = (r: PRoom, d: PDoor, local: number) => {
      const o = this.rooms[d.to], od = o.doors[d.toDoor];
      d.pos = d.cell * CELL_H + local; od.pos = od.cell * CELL_H + local;
    };
    // Fight rooms and the start choose their door heights first (floor level), so their floors come out flat from
    // wall to wall; the rooms beside them fit their own insides to those doors.
    const isFlat = (r: PRoom) => r.boss || r.feature === 'arena' || r.feature === 'start';
    for (const r of [...this.rooms.filter(isFlat), ...this.rooms.filter(r => !isFlat(r))]) {
      // vertical doors first: columns
      for (const d of r.doors) {
        if (d.pos >= 0 || d.side < 2) continue;
        const o = this.rooms[d.to], od = o.doors[d.toDoor];
        let c: number;
        const want = (e: number) => (e === 0 ? 2 : CELL_W - 6);
        if (d.end >= 0) { c = want(d.end); if (od.end >= 0 && want(od.end) !== c) throw new GenFail('door ends disagree'); }
        else if (od.end >= 0) c = want(od.end);
        else c = rng.int(8, CELL_W - 12); // clear of the towers that serve side doors
        d.pos = d.cell * CELL_W + c; od.pos = od.cell * CELL_W + c;
      }
      const flat = r.boss || r.feature === 'arena' || r.feature === 'start';
      if (r.gate) {
        const st = buildStamp(r.gate.spec);
        const h = r.ch * CELL_H;
        const nearEnd = r.gate.dirX > 0 ? 0 : 1;
        const endOf = (d: PDoor) => (d.side === SIDE.L ? 0 : d.side === SIDE.R ? 1 : d.end);
        for (const d of r.doors) d.area = endOf(d) === nearEnd ? 0 : 1;
        // align the module with a door that is already fixed, else sit it low
        let my = -1;
        for (const d of r.doors) if (d.side < 2 && d.pos >= 0) { my = d.pos - (d.area === 0 ? st.nearY : st.farY); break; }
        const lo = 1, hi = h - 1 - st.h;
        if (hi < lo) throw new GenFail('module too tall for its room');
        if (my < 0) my = rng.chance(0.7) ? hi - rng.int(0, Math.min(2, hi - lo)) : rng.int(lo, hi);
        my = Math.max(lo, Math.min(hi, my));
        r.gate.my = my;
        for (const d of r.doors) {
          if (d.pos >= 0 || d.side >= 2) continue;
          const want = my + (d.area === 0 ? st.nearY : st.farY) - d.cell * CELL_H;
          setLR(r, d, want >= 5 && want <= 16 ? want : rowPick());
        }
      } else {
        for (const d of r.doors) if (d.pos < 0 && d.side < 2) setLR(r, d, flat ? 15 : rowPick());
      }
    }
  }
}

export function planWorld(rng: RNG, abMask = (1 << N_AB) - 1): Plan {
  const abilities = drawAbilities(rng.fork('abilities'), abMask);
  const { biomes, zoneBiome } = drawBiomes(rng.fork('biomes'));
  const L = new Layout(rng.fork('layout'), abilities, zoneBiome);
  L.buildHub();
  for (let k = 1; k <= 5; k++) L.buildLobe(k);
  L.buildFinal();
  L.buildCaches();
  L.buildShortcuts();
  L.assignDoors();
  return { rooms: L.rooms, abilities, biomes, zoneBiome, style: [L.hubStyle, L.mode, L.shape, L.spread].join('/'), nShutters: L.nShut, startRoom: 0, finalRoom: L.finalRoom };
}
