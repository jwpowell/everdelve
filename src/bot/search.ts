// Search over real player physics. Used three ways:
//  - exhaustive flood: prove an obstacle cannot be passed with a given ability set
//  - guided search: find the inputs that do pass it (bot navigation)
//  - calibration: measure reach envelopes when the game is built
import { T, SOLID_T, AB, IN } from '../core/consts';
import { Env, Player, clonePlayer, stepPlayer, slotBit, tileAt, COIL_T, TETHER_R, HW, HH } from '../sim/player';

export interface Rect { x0: number; y0: number; x1: number; y1: number; }
export interface SearchOpts {
  goal: Rect; // success when the player's box overlaps this (pixels)
  needGround?: boolean;
  bounds?: Rect; // states outside are discarded
  maxStates?: number;
  guided?: boolean; // best-first toward the goal instead of exhaustive breadth-first
  weight?: number;
  wantPath?: boolean;
  avoid?: (p: Player) => boolean; // extra pruning (e.g. timed hazards)
  upright?: boolean; // only count arrival with gravity the right way up (doors are built for that)
  flyOk?: boolean; // a gravity-flipped player counts as arrived even in mid-air (it can leave an obstacle without landing)
}
export interface SearchResult {
  ok: boolean; states: number; capped: boolean;
  path?: number[]; // one input word per frame
  frames?: number;
}

const M = (id: number) => 1 << id;

class PairSet {
  cap = 1 << 16; n = 0;
  a = new Int32Array(this.cap); b = new Int32Array(this.cap); used = new Uint8Array(this.cap);
  add(a: number, b: number): boolean {
    if (this.n * 10 > this.cap * 6) this.grow();
    const mask = this.cap - 1;
    let i = (Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b)) & mask;
    while (this.used[i]) {
      if (this.a[i] === a && this.b[i] === b) return false;
      i = (i + 1) & mask;
    }
    this.used[i] = 1; this.a[i] = a; this.b[i] = b; this.n++;
    return true;
  }
  grow(): void {
    const oa = this.a, ob = this.b, ou = this.used, oc = this.cap;
    this.cap *= 2; this.a = new Int32Array(this.cap); this.b = new Int32Array(this.cap); this.used = new Uint8Array(this.cap); this.n = 0;
    for (let i = 0; i < oc; i++) if (ou[i]) this.add(oa[i], ob[i]);
  }
}

function keyA(p: Player): number {
  const xq = (Math.floor(p.x / 4) + 8) & 2047;
  const yq = (Math.floor(p.y / 4) + 8) & 1023;
  let vx = Math.round((p.vx * 60) / 45) + 8; if (vx < 0) vx = 0; else if (vx > 15) vx = 15;
  let vy = Math.round((p.vy * 60) / 60) + 10; if (vy < 0) vy = 0; else if (vy > 31) vy = 31;
  return xq | (yq << 11) | (vx << 21) | (vy << 25);
}
function keyB(p: Player): number {
  return (p.ground) | (p.airj << 1) | (p.dashOk << 2) | (p.blinkOk << 3) | (p.surgeOk << 4) | (p.varj << 5) | (p.glideArm << 6)
    | (p.crouch << 7) | ((p.grav < 0 ? 1 : 0) << 8) | (p.ram << 9) | (p.burrow << 10) | ((p.wall + 1) << 11) | ((p.lastKick + 1) << 13)
    | (p.cling << 15) | (p.slam << 16) | (((p.prev & IN.JUMP) ? 1 : 0) << 18) | ((p.dashCd > 0 ? 1 : 0) << 19) | ((p.blinkCd > 0 ? 1 : 0) << 20)
    | ((p.surgeCd > 0 ? 1 : 0) << 21) | ((p.coil >= COIL_T ? 1 : 0) << 22) | ((p.coy > 0 && !p.ground ? 1 : 0) << 23) | ((p.drop > 0 ? 1 : 0) << 24)
    | (p.gs << 25) | ((p.flipCd > 0 ? 1 : 0) << 26) | ((p.gCd > 0 ? 1 : 0) << 27) | ((p.slideT > 0 ? 1 : 0) << 28) | ((p.water ? 1 : 0) << 29);
}

const ACTS = new Int32Array(64);
const DIRS = [0, IN.L, IN.R];
const DIR8 = [IN.L, IN.R, IN.U, IN.U | IN.L, IN.U | IN.R, IN.D, IN.D | IN.L, IN.D | IN.R];

function nearSoil(p: Player, env: Env): boolean {
  const tx = Math.floor(p.x / 16), ty = Math.floor(p.y / 16);
  for (let dy = -2; dy <= 2; dy++) for (let dx = -1; dx <= 1; dx++) if (tileAt(env, tx + dx, ty + dy) === T.SOIL) return true;
  return false;
}
function nearAnchor(p: Player, env: Env): boolean {
  const a = env.anchors;
  for (let i = 0; i < a.length; i += 2) {
    const dx = a[i] - p.x, dy = a[i + 1] - p.y;
    if (dx * dx + dy * dy <= TETHER_R * TETHER_R) return true;
  }
  return false;
}

function genActions(p: Player, env: Env): number {
  let n = 0;
  const ab = p.abil;
  if (p.burrow) {
    const bit = slotBit(p, AB.BURROW);
    ACTS[n++] = 0;
    for (const d of DIR8) ACTS[n++] = d;
    void bit;
    return n;
  }
  if (p.gs) {
    const bit = slotBit(p, AB.TETHER);
    ACTS[n++] = bit; ACTS[n++] = 0; ACTS[n++] = IN.JUMP | IN.L; ACTS[n++] = IN.JUMP | IN.R; ACTS[n++] = IN.L; ACTS[n++] = IN.R;
    return n;
  }
  const feet = p.grav > 0 ? IN.D : IN.U, head = p.grav > 0 ? IN.U : IN.D;
  for (const d of DIRS) { ACTS[n++] = d; ACTS[n++] = d | IN.JUMP; }
  if (p.ground) {
    if (ab & M(AB.SLIDE)) { ACTS[n++] = feet; ACTS[n++] = feet | IN.L; ACTS[n++] = feet | IN.R; }
    else if (ab & M(AB.COIL)) ACTS[n++] = feet;
    ACTS[n++] = feet | IN.JUMP; // coil leap or drop through a platform
    if (ab & M(AB.COIL)) { ACTS[n++] = feet | IN.JUMP | IN.L; ACTS[n++] = feet | IN.JUMP | IN.R; }
  } else {
    if ((ab & M(AB.PLUNGE)) && p.slam === 0) ACTS[n++] = feet | IN.JUMP;
    if ((ab & M(AB.CLAWS)) && (p.wall !== 0 || p.cling)) {
      const wd = p.wall > 0 ? IN.R : IN.L;
      ACTS[n++] = head | wd; ACTS[n++] = feet | wd; ACTS[n++] = wd;
    }
  }
  if ((ab & M(AB.DASH)) && p.dashCd === 0 && (p.ground || p.dashOk)) {
    const bit = slotBit(p, AB.DASH);
    ACTS[n++] = bit | IN.L; ACTS[n++] = bit | IN.R;
  }
  if ((ab & M(AB.BLINK)) && p.blinkCd === 0 && (p.ground || p.blinkOk)) {
    const bit = slotBit(p, AB.BLINK);
    for (const d of DIR8) ACTS[n++] = bit | d;
  }
  if ((ab & M(AB.SURGE)) && p.surgeCd === 0 && p.surgeOk && !p.crouch) {
    const bit = slotBit(p, AB.SURGE);
    ACTS[n++] = bit; ACTS[n++] = bit | IN.L; ACTS[n++] = bit | IN.R;
  }
  if ((ab & M(AB.RAM)) && (p.ground || p.ram) && !p.crouch) {
    const bit = slotBit(p, AB.RAM);
    ACTS[n++] = bit | IN.L; ACTS[n++] = bit | IN.R; ACTS[n++] = bit | IN.L | IN.JUMP; ACTS[n++] = bit | IN.R | IN.JUMP;
  }
  if ((ab & M(AB.TETHER)) && p.gCd === 0 && nearAnchor(p, env)) {
    const bit = slotBit(p, AB.TETHER);
    ACTS[n++] = bit; ACTS[n++] = bit | IN.U; ACTS[n++] = bit | IN.U | IN.L; ACTS[n++] = bit | IN.U | IN.R; ACTS[n++] = bit | IN.L; ACTS[n++] = bit | IN.R;
    ACTS[n++] = bit | IN.D | IN.L; ACTS[n++] = bit | IN.D | IN.R;
  }
  if ((ab & M(AB.INVERT)) && p.ground && p.flipCd === 0 && !p.crouch) ACTS[n++] = slotBit(p, AB.INVERT);
  if ((ab & M(AB.BURROW)) && !p.crouch && nearSoil(p, env)) {
    const bit = slotBit(p, AB.BURROW);
    for (const d of DIR8) ACTS[n++] = bit | d;
  }
  return n;
}

/** Tiles-to-goal distance field, used to steer the guided search and to prune sealed-off states. */
export function distField(env: Env, goal: Rect, abil: number): Int32Array {
  const { w, h } = env;
  const d = new Int32Array(w * h).fill(-1);
  const q: number[] = [];
  const pass = (t: number) => !SOLID_T[t] || (t === T.SOIL && (abil & M(AB.BURROW)) !== 0) || (t === T.CRACKED && (abil & M(AB.RAM)) !== 0)
    || (t === T.BRITTLE && (abil & M(AB.PLUNGE)) !== 0) || (t === T.GRATE && (abil & M(AB.BLINK)) !== 0);
  // (a goal beyond the room's edge, such as "through this door", counts from the edge tiles)
  const cl = (v: number, hi: number) => (v < 0 ? 0 : v > hi ? hi : v);
  const gx0 = cl(Math.floor(goal.x0 / 16), w - 1), gx1 = cl(Math.floor((goal.x1 - 0.01) / 16), w - 1);
  const gy0 = cl(Math.floor(goal.y0 / 16), h - 1), gy1 = cl(Math.floor((goal.y1 - 0.01) / 16), h - 1);
  for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) { const i = y * w + x; if (pass(env.t[i])) { d[i] = 0; q.push(i); } }
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi], x = i % w, y = (i - x) / w, nd = d[i] + 1;
    if (x > 0 && d[i - 1] < 0 && pass(env.t[i - 1])) { d[i - 1] = nd; q.push(i - 1); }
    if (x < w - 1 && d[i + 1] < 0 && pass(env.t[i + 1])) { d[i + 1] = nd; q.push(i + 1); }
    if (y > 0 && d[i - w] < 0 && pass(env.t[i - w])) { d[i - w] = nd; q.push(i - w); }
    if (y < h - 1 && d[i + w] < 0 && pass(env.t[i + w])) { d[i + w] = nd; q.push(i + w); }
  }
  return d;
}

function inRect(p: Player, r: Rect): boolean {
  const hh = p.crouch ? 5 : HH;
  return p.x + HW > r.x0 && p.x - HW < r.x1 && p.y + hh > r.y0 && p.y - hh < r.y1;
}

function busy(q: Player, inp: number): boolean {
  if (q.dashT > 0 || q.kickLock > 0 || q.slam !== 0 || q.stun > 0 || q.recover > 0 || q.bT > 0) return true;
  if (q.coil > 0 && q.coil < COIL_T) return true; // finish winding up
  if (q.ground && q.vx === 0 && (inp & 0xff) === 0 && (q.dashCd | q.blinkCd | q.surgeCd | q.flipCd | q.gCd) > 0) return true; // wait out cooldowns
  return false;
}

export function search(env: Env, starts: Player[], o: SearchOpts): SearchResult {
  const maxStates = o.maxStates ?? 1500000;
  const goal = o.goal;
  const bounds = o.bounds ?? { x0: -12, y0: -12, x1: env.w * 16 + 12, y1: env.h * 16 + 12 };
  const guided = !!o.guided;
  const weight = o.weight ?? 2;
  const wantPath = !!o.wantPath;
  const visited = new PairSet();
  const df = guided ? distField(env, goal, starts[0].abil) : null;

  // node store. A player record is some 75 numbers, far too big to keep one per node when a search
  // runs to millions of nodes, so a node waiting on the frontier holds none: when its turn comes its
  // state is replayed from its parent's (same inputs, same frames, so the very same state). Records
  // are kept only for nodes that still have children waiting, and dropped when the last one is taken.
  let cap = 4096, n = 0;
  let par = new Int32Array(cap), act = new Int32Array(cap), frm = new Int16Array(cap), gc = new Int32Array(cap), kids = new Uint8Array(cap);
  const pl = new Map<number, Player>();
  // frontier: FIFO queue or binary heap on f
  let qh = 0; // (breadth-first takes nodes in the order they were made, so the queue is just a cursor)
  let heapN = 0; let heapI = new Int32Array(1024), heapF = new Float64Array(1024);
  const hpush = (i: number, f: number) => {
    if (heapN >= heapI.length) { const ni = new Int32Array(heapN * 2); ni.set(heapI); heapI = ni; const nf = new Float64Array(heapN * 2); nf.set(heapF); heapF = nf; }
    let k = heapN++;
    while (k > 0) { const pk = (k - 1) >> 1; if (heapF[pk] <= f) break; heapI[k] = heapI[pk]; heapF[k] = heapF[pk]; k = pk; }
    heapI[k] = i; heapF[k] = f;
  };
  const hpop = (): number => {
    const top = heapI[0]; heapN--;
    if (heapN > 0) {
      const li = heapI[heapN], lf = heapF[heapN]; let k = 0;
      for (;;) {
        let c = k * 2 + 1; if (c >= heapN) break;
        if (c + 1 < heapN && heapF[c + 1] < heapF[c]) c++;
        if (heapF[c] >= lf) break;
        heapI[k] = heapI[c]; heapF[k] = heapF[c]; k = c;
      }
      heapI[k] = li; heapF[k] = lf;
    }
    return top;
  };
  const hval = (p: Player): number => {
    if (!df) return 0;
    let tx = Math.floor(p.x / 16), ty = Math.floor(p.y / 16);
    if (tx < 0) tx = 0; else if (tx >= env.w) tx = env.w - 1;
    if (ty < 0) ty = 0; else if (ty >= env.h) ty = env.h - 1;
    const d = df[ty * env.w + tx];
    return d < 0 ? 1e9 : d * 7.2;
  };
  const addNode = (parent: number, a: number, f: number, g: number): number => {
    if (n >= cap) {
      cap *= 2;
      const np = new Int32Array(cap); np.set(par); par = np; const na = new Int32Array(cap); na.set(act); act = na;
      const nf = new Int16Array(cap); nf.set(frm); frm = nf; const ng = new Int32Array(cap); ng.set(gc); gc = ng;
      const nk = new Uint8Array(cap); nk.set(kids); kids = nk;
    }
    par[n] = parent; act[n] = a; frm[n] = f; gc[n] = g;
    return n++;
  };
  const finish = (last: number): SearchResult => {
    const res: SearchResult = { ok: true, states: n, capped: false, frames: gc[last] };
    if (wantPath) {
      const segs: number[] = [];
      for (let i = last; par[i] >= 0; i = par[i]) segs.push(i);
      const path: number[] = [];
      for (let k = segs.length - 1; k >= 0; k--) { const i = segs[k]; for (let f = 0; f < frm[i]; f++) path.push(act[i]); }
      res.path = path;
    }
    return res;
  };

  for (const s of starts) {
    if (inRect(s, goal) && (!o.needGround || s.ground) && (!o.upright || s.grav > 0)) { const i = addNode(-1, 0, 0, 0); return finish(i); }
    visited.add(keyA(s), keyB(s));
    const i = addNode(-1, 0, 0, 0);
    pl.set(i, clonePlayer(s));
    if (guided) hpush(i, hval(s) * weight);
  }

  while (guided ? heapN > 0 : qh < n) {
    const i = guided ? hpop() : qh++;
    let p: Player;
    const pi = par[i];
    if (pi < 0) { p = pl.get(i)!; pl.delete(i); }
    else {
      p = clonePlayer(pl.get(pi)!);
      const a = act[i];
      for (let f = frm[i]; f > 0; f--) stepPlayer(p, a, env, null);
      if (--kids[pi] === 0) pl.delete(pi);
    }
    let born = 0;
    const na = genActions(p, env);
    const acts = ACTS.slice(0, na);
    const ka0 = keyA(p), kb0 = keyB(p);
    for (let ai = 0; ai < na; ai++) {
      const inp = acts[ai];
      const q = clonePlayer(p);
      const K = q.ground ? 2 : 3;
      let frames = 0, dead = false, reached = false;
      for (;;) {
        stepPlayer(q, inp, env, null); frames++;
        if (q.hazard) { dead = true; break; }
        if (inRect(q, goal) && (!o.needGround || q.ground || (o.flyOk && q.grav < 0)) && (!o.upright || q.grav > 0)) { reached = true; break; }
        if (frames >= K && !busy(q, inp)) {
          // slow motion (crawling, climbing, drifting): keep going until the state bin actually changes
          if (frames >= 24 || (q.vx === 0 && q.vy === 0) || keyA(q) !== ka0 || keyB(q) !== kb0) break;
        }
        if (frames >= 100) break;
      }
      if (dead) continue;
      const g = gc[i] + frames;
      if (reached) { const j = addNode(i, inp, frames, g); return finish(j); } // (the goal may lie beyond the bounds: a door)
      if (q.x < bounds.x0 || q.x > bounds.x1 || q.y < bounds.y0 || q.y > bounds.y1) continue;
      if (o.avoid && o.avoid(q)) continue;
      if (!visited.add(keyA(q), keyB(q))) continue;
      let h = 0;
      if (guided) { h = hval(q); if (h >= 1e9) continue; }
      const j = addNode(i, inp, frames, g);
      born++;
      if (guided) hpush(j, g + h * weight);
      if (n >= maxStates) return { ok: false, states: n, capped: true };
    }
    if (born) { kids[i] = born; pl.set(i, p); }
  }
  return { ok: false, states: n, capped: false };
}

/** Replay an input path on a copy of the player; returns the final state. Used to confirm a plan really works. */
export function replay(env: Env, start: Player, path: number[]): Player {
  const p = clonePlayer(start);
  for (const inp of path) stepPlayer(p, inp, env, null);
  return p;
}
