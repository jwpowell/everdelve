// Build-time calibration. Measures, with the real player physics:
//  1. reach envelopes: for every obstacle family, physics class and ability subset,
//     the largest obstacle size that can still be crossed;
//  2. the base-move atlas: which tile-to-tile moves a player with no abilities can make,
//     and which cells each move sweeps through;
//  3. an audit of the fixed/qualitative obstacles (passable with their ability, not without).
// Writes src/gen/calib.json. Re-run after any change to player physics or gate geometry.
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { T, AB, ABILITIES, N_AB } from '../src/core/consts';
import { FAMILIES, GATE_OPTIONS, buildStamp, GateSpec } from '../src/gen/gates';
import { crossGate, crossGateEx, CLASSES, playerWith, PhysClass, WIND, LOWG } from '../src/gen/gatecheck';
import { search } from '../src/bot/search';
import { Env, stepPlayer, clonePlayer, HW, HH } from '../src/sim/player';
import { runPool, serve, isMainThread } from './pool';

type Task =
  | { kind: 'env'; cls: string; fam: string; nf: boolean; mask: number }
  | { kind: 'tight'; cls: string; fam: string; mask: number; v: number }
  | { kind: 'atlas'; cls: string; dx: number; dy: number }
  | { kind: 'audit'; cls: string; name: string; spec: GateSpec; mask: number; dir: number; expect: boolean; edits?: boolean };

const popcount = (m: number) => { let c = 0; while (m) { c += m & 1; m >>>= 1; } return c; };
const activeCount = (m: number) => { let c = 0; for (let a = 0; a < N_AB; a++) if ((m >> a) & 1 && ABILITIES[a].active) c++; return c; };

function maxPass(cls: PhysClass, fam: string, nf: boolean, mask: number): { val: number; capped: boolean } {
  const f = FAMILIES[fam];
  let capped = false;
  const passes = (p: number) => {
    // the ceiling-hazard variant exists for players who own Invert: measure it with Invert in hand
    const r = crossGate({ fam, p, variant: '', nf, hatch: false }, cls, nf ? mask | (1 << AB.INVERT) : mask, 1, 2500000);
    if (r.capped) capped = true;
    return r.ok;
  };
  if (!passes(f.pmin)) return { val: f.pmin - 1, capped };
  let lo = f.pmin, step = 2, hi = -1;
  for (;;) {
    const q = Math.min(lo + step, f.pmax);
    if (q === lo) return { val: f.pmax, capped };
    if (passes(q)) { lo = q; step *= 2; } else { hi = q; break; }
  }
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (passes(mid)) lo = mid; else hi = mid; }
  return { val: lo, capped };
}

/**
 * Tighten one envelope from above. The envelope search is guided and merges states, so it can miss a
 * marginal crossing one or two sizes up; an obstacle sized just past a missed crossing would not really be
 * blocked. Here every size above the measured one is searched again in several different ways, and the
 * value rises while any of them gets across (two sizes are looked at each time: the misses are not monotone).
 */
function tighten(cls: PhysClass, fam: string, mask: number, v: number): { val: number; capped: boolean; ms: number } {
  const f = FAMILIES[fam];
  const t0 = Date.now();
  let capped = false;
  const horiz = fam === 'PIT' || fam === 'LOWPIT' || fam === 'SPIKERUN';
  const any = (p: number): boolean => {
    const spec: GateSpec = { fam, p, variant: '', nf: false, hatch: false };
    const tries: [number, { guided: boolean; weight?: number; startX?: number }][] = [
      [mask, { guided: false }], [mask, { guided: false, startX: 8 }], [mask, { guided: true, weight: 1.3 }], [mask, { guided: true, weight: 3 }],
    ];
    // (Slide adds nothing to a jump since its speed stays on the ground; holding it is one more ordering to try)
    if (horiz && !(mask & (1 << AB.SLIDE))) tries.push([mask | (1 << AB.SLIDE), { guided: false }]);
    for (const [m, o] of tries) {
      const r = crossGateEx(spec, cls, m, { ...o, maxStates: 12000000 });
      if (r.ok) return true;
      if (r.capped) { capped = true; return true; } // not searched to the end: cannot call it blocked
    }
    return false;
  };
  let cur = v;
  while (cur < f.pmax) {
    if (any(cur + 1)) { cur++; continue; }
    if (cur + 2 <= f.pmax && any(cur + 2)) { cur += 2; continue; }
    break;
  }
  return { val: cur, capped, ms: Date.now() - t0 };
}

// ---- atlas ----
const ADX = 9, AUP = 6, ADOWN = 12;
function atlasMove(cls: PhysClass, dx: number, dy: number): { masks: number[][]; frames: number } {
  const W = 2 * ADX + 9, H = AUP + ADOWN + 16;
  const sx = ADX + 4, sy = AUP + 8;
  const tx = sx + dx, ty = sy + dy;
  const out: number[][] = [];
  let best = 1e9;
  const seen = new Set<string>();
  for (const oneway of [false, true]) {
    if (oneway && dy >= 0) continue;
    if (!oneway && dx === 0) continue;
    for (const c of [0, 6, 5, 4, 3, 2]) {
      const t = new Uint8Array(W * H);
      for (let y = sy + 1; y < H; y++) t[y * W + sx] = T.SOLID;
      if (oneway) t[(ty + 1) * W + tx] = T.ONEWAY;
      else for (let y = ty + 1; y < H; y++) t[y * W + tx] = T.SOLID;
      if (c > 0) { const cy = Math.min(sy, ty) - c; for (let x = 0; x < W; x++) t[cy * W + x] = T.SOLID; }
      const env: Env = { w: W, h: H, t, grav: cls.grav, wind: cls.wind, anchors: [] };
      const p = playerWith(0, sx * 16 + 8, (sy + 1) * 16 - HH);
      for (let i = 0; i < 3; i++) stepPlayer(p, 0, env, null);
      const goal = { x0: tx * 16 + 7, x1: tx * 16 + 9, y0: ty * 16 + 2, y1: ty * 16 + 15 };
      const bounds = { x0: (Math.min(sx, tx) - 3) * 16, x1: (Math.max(sx, tx) + 4) * 16, y0: (Math.min(sy, ty) - 7) * 16, y1: (Math.max(sy, ty) + 3) * 16 };
      const r = search(env, [p], { goal, needGround: true, guided: true, weight: 1.5, bounds, wantPath: true, maxStates: 400000 });
      if (!r.ok || !r.path) continue;
      // replay, settle, and collect swept cells
      const q = clonePlayer(p);
      const cells = new Set<number>();
      // cells the feet came down into from above: a one-way platform there would catch the player.
      // Every other swept cell may hold a one-way platform without changing the trajectory.
      const hard = new Set<number>();
      const code = (x: number, y: number) => (x - sx + 32) | ((y - sy + 32) << 8);
      const add = () => {
        const hh = q.crouch ? 5 : HH;
        const x0 = Math.floor((q.x - HW) / 16), x1 = Math.floor((q.x + HW - 0.001) / 16);
        const y0 = Math.floor((q.y - hh) / 16), y1 = Math.floor((q.y + hh - 0.001) / 16);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells.add(code(x, y));
      };
      const step = (inp: number) => {
        const hh0 = q.crouch ? 5 : HH;
        const f0 = Math.floor((q.y + hh0 - 0.001) / 16), xa = q.x;
        stepPlayer(q, inp, env, null);
        const hh1 = q.crouch ? 5 : HH;
        const f1 = Math.floor((q.y + hh1 - 0.001) / 16);
        if (f1 > f0) {
          const x0 = Math.floor((Math.min(xa, q.x) - HW) / 16), x1 = Math.floor((Math.max(xa, q.x) + HW - 0.001) / 16);
          for (let y = f0 + 1; y <= f1; y++) for (let x = x0; x <= x1; x++) hard.add(code(x, y));
        }
        add();
      };
      add();
      for (const inp of r.path) step(inp);
      for (let i = 0; i < 10; i++) step(0);
      if (!q.ground || Math.floor(q.x / 16) !== tx || Math.abs(q.vx) > 0.01) continue;
      const arr = [...cells].map(c => (hard.has(c) ? c : c | 0x10000)).sort((a, b) => a - b);
      const k = arr.join(',');
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(arr);
      best = Math.min(best, r.path.length + 6);
    }
  }
  // drop masks that are supersets of another mask
  // (o makes m redundant if o sweeps a subset of m's cells and is no stricter about one-ways on them)
  const keep = out.filter((m, i) => !out.some((o, j) => j !== i && (o.length < m.length || (o.length === m.length && j < i)) && o.every(c => m.includes(c) || ((c & 0x10000) !== 0 && m.includes(c & 0xffff)))));
  return { masks: keep, frames: best };
}

function handle(task: Task): any {
  const cls = CLASSES[task.cls] ?? { key: 'W', grav: 1, wind: WIND };
  if (task.kind === 'env') {
    const t0 = Date.now();
    const r = maxPass(cls, task.fam, task.nf, task.mask);
    return { ...r, ms: Date.now() - t0 };
  }
  if (task.kind === 'tight') return tighten(cls, task.fam, task.mask, task.v);
  if (task.kind === 'atlas') return atlasMove(cls, task.dx, task.dy);
  if (task.kind === 'audit') {
    let st = buildStamp(task.spec);
    if (task.edits) { st = { ...st, t: st.t.slice() }; for (const h of st.hatches) for (let i = 0; i < h.edits.length; i += 3) st.t[h.edits[i + 1] * st.w + h.edits[i]] = h.edits[i + 2]; }
    const r = crossGate(task.spec, cls, task.mask, task.dir, 4000000, false, st);
    return { ok: r.ok === task.expect, got: r.ok, capped: r.capped, states: r.states };
  }
}

async function main() {
  const only = process.argv[2] ?? 'all';
  const outPath = 'src/gen/calib.json';
  const prev = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : { env: {}, atlas: {} };
  const famFilter = process.argv[3] ? process.argv[3].split(',') : null; // e.g. `env LOWPIT,PIT` re-measures only those families
  const result: any = { env: (only === 'all' || only === 'env') && !famFilter ? {} : prev.env, blk: prev.blk ?? {}, atlas: only === 'all' || only === 'atlas' ? {} : prev.atlas };
  const t0 = Date.now();

  if (only === 'all' || only === 'env') {
    const tasks: Task[] = [];
    for (const cls of Object.keys(CLASSES)) for (const f of Object.values(FAMILIES)) {
      if (f.fixed) continue;
      // filter entries: FAM (both tables) or FAM! (only the ceiling-hazard table)
      const both = !famFilter || famFilter.includes(f.key), onlyNf = !!famFilter && famFilter.includes(f.key + '!');
      if (!both && !onlyNf) continue;
      if (famFilter) { if (both) delete result.env[cls][f.key]; delete result.env[cls][f.key + '!']; }
      void onlyNf;
      for (const nf of both ? [false] : []) {
        const n = f.rel.length;
        for (let s = 0; s < 1 << n; s++) {
          let mask = 0;
          for (let i = 0; i < n; i++) if ((s >> i) & 1) mask |= 1 << f.rel[i];
          if (popcount(mask) > f.maxSub || activeCount(mask) > (nf ? 2 : 3)) continue; // (with Invert that makes three actives)
          tasks.push({ kind: 'env', cls, fam: f.key, nf, mask });
        }
      }
    }
    // biggest first so the pool balances
    tasks.sort((a: any, b: any) => popcount(b.mask) - popcount(a.mask));
    console.log(`envelopes: ${tasks.length} tasks`);
    let cappedN = 0, slow = 0;
    const res = await runPool<Task, { val: number; capped: boolean; ms: number }>(tasks, {
      onResult: (i, r, done) => { if (r.capped) cappedN++; if (r.ms > 20000) slow++; if (done % 200 === 0) console.log(`  ${done}/${tasks.length} (${((Date.now() - t0) / 1000).toFixed(0)}s)`); },
    });
    tasks.forEach((t: any, i) => {
      const k = t.fam + (t.nf ? '!' : '');
      ((result.env[t.cls] ??= {})[k] ??= {})[t.mask] = res[i].val;
    });
    console.log(`envelopes done in ${((Date.now() - t0) / 1000).toFixed(0)}s, capped=${cappedN}, slow=${slow}`);
  }

  if (only === 'all' || only === 'env' || only === 'tight') {
    // the blocking table: every envelope looked at again from above (see `tighten`)
    const t1 = Date.now();
    const tasks: Task[] = [];
    for (const cls of Object.keys(result.env)) for (const fam of Object.keys(result.env[cls])) {
      if (!FAMILIES[fam] || (famFilter && !famFilter.includes(fam))) continue; // (old tables for dropped variants may linger in the file)
      for (const k of Object.keys(result.env[cls][fam])) tasks.push({ kind: 'tight', cls, fam, mask: +k, v: result.env[cls][fam][k] });
    }
    tasks.sort((a: any, b: any) => popcount(b.mask) - popcount(a.mask));
    console.log(`tighten: ${tasks.length} envelopes`);
    let done2 = 0, cappedN = 0;
    const res = await runPool<Task, { val: number; capped: boolean; ms: number }>(tasks, { mb: 600, onResult: (_i, r) => { if (r.capped) cappedN++; if (++done2 % 100 === 0) console.log(`  ${done2}/${tasks.length} (${((Date.now() - t1) / 1000).toFixed(0)}s)`); } });
    const hist = new Map<number, number>();
    tasks.forEach((t: any, i) => {
      ((result.blk[t.cls] ??= {})[t.fam] ??= {})[t.mask] = res[i].val;
      const d = res[i].val - t.v; hist.set(d, (hist.get(d) ?? 0) + 1);
      if (d >= 2 || res[i].capped) console.log(`  [${t.cls}] ${t.fam} ${ABILITIES.filter(a => t.mask & (1 << a.id)).map(a => a.key).join('+') || 'none'}: ${t.v} -> ${res[i].val}${res[i].capped ? ' (a search ran out: taken as crossable)' : ''} ${(res[i].ms / 1000).toFixed(0)}s`);
    });
    console.log(`tighten done in ${((Date.now() - t1) / 1000).toFixed(0)}s; raised by: ${[...hist].sort((a, b) => a[0] - b[0]).map(([d, n]) => `+${d}: ${n}`).join(', ')}; ran out: ${cappedN}`);
  }

  if (only === 'all' || only === 'atlas') {
    const t1 = Date.now();
    const tasks: Task[] = [];
    for (const cls of ['N', 'L', 'W']) for (let dx = -ADX; dx <= ADX; dx++) for (let dy = -AUP; dy <= ADOWN; dy++) {
      if (dx === 0 && dy >= 0) continue;
      tasks.push({ kind: 'atlas', cls, dx, dy });
    }
    console.log(`atlas: ${tasks.length} tasks`);
    const res = await runPool<Task, { masks: number[][]; frames: number }>(tasks);
    tasks.forEach((t: any, i) => {
      if (res[i].masks.length === 0) return;
      (result.atlas[t.cls] ??= []).push({ dx: t.dx, dy: t.dy, f: res[i].frames, m: res[i].masks });
    });
    for (const c of Object.keys(result.atlas)) console.log(`  atlas ${c}: ${result.atlas[c].length} moves, ${result.atlas[c].reduce((s: number, m: any) => s + m.m.length, 0)} masks`);
    console.log(`atlas done in ${((Date.now() - t1) / 1000).toFixed(0)}s`);
  }
  result.wind = WIND; result.lowg = LOWG;
  writeFileSync(outPath, JSON.stringify(result));
  console.log(`wrote ${outPath} (${(JSON.stringify(result).length / 1024).toFixed(0)} KB)`);

  if (only === 'all' || only === 'audit') {
    const env = result.env;
    const tasks: Task[] = [];
    const all = (1 << N_AB) - 1;
    for (const cls of Object.keys(CLASSES)) {
      const base = (fam: string) => (env[cls][fam][0] as number);
      // every gate option: passable with its ability alone at representative sizes, impassable with every other non-relevant ability at once
      for (let a = 0; a < N_AB; a++) for (const o of GATE_OPTIONS[a]) {
        const f = FAMILIES[o.fam];
        const relMask = f.rel.reduce((m, i) => m | (1 << i), 0);
        const sizes = f.fixed ? [0] : o.mode === 'qual' ? [base(o.fam) + 2, base(o.fam) + 8, Math.min(f.pmax, base(o.fam) + 16)] : [];
        for (const p of sizes) {
          const spec: GateSpec = { fam: o.fam, p, variant: o.variant, nf: false, hatch: false };
          tasks.push({ kind: 'audit', cls, name: `${ABILITIES[a].name} passes ${o.fam}/${o.variant}(${p})`, spec, mask: 1 << a, dir: 1, expect: true });
          // everything that is neither this ability, nor size-relevant, nor a declared blocker
          let others = all & ~(1 << a) & ~relMask;
          for (const b of o.blockedBy) others &= ~(1 << b);
          if (f.nfVariant || o.fam === 'WALLTOP' || o.fam === 'SPIKERUN') others &= ~(1 << AB.INVERT); // Invert: own obstacles, or handled by the ceiling-hazard variant (measured separately)
          if (o.fam === 'SHAFT' || o.variant === 'rough') others &= ~((1 << AB.CLAWS) | (1 << AB.WALLKICK));
          tasks.push({ kind: 'audit', cls, name: `others blocked at ${o.fam}/${o.variant}(${p}) for ${ABILITIES[a].name}`, spec, mask: others, dir: 1, expect: false });
          if (f.twoWay && f.hatchable) {
            const hs = { ...spec, hatch: true };
            tasks.push({ kind: 'audit', cls, name: `hatch closed still blocks ${o.fam}/${o.variant}(${p})`, spec: hs, mask: others, dir: 1, expect: false });
            tasks.push({ kind: 'audit', cls, name: `hatch open frees ${o.fam}/${o.variant}(${p}) back`, spec: hs, mask: 0, dir: -1, expect: true, edits: true });
            tasks.push({ kind: 'audit', cls, name: `hatch open frees ${o.fam}/${o.variant}(${p}) fwd`, spec: hs, mask: 0, dir: 1, expect: true, edits: true });
          }
          if (!f.twoWay) tasks.push({ kind: 'audit', cls, name: `free return ${o.fam}/${o.variant}(${p})`, spec, mask: 0, dir: -1, expect: true });
        }
      }
      // grounding fields: owning Invert (with any two other actives and every passive) adds nothing
      for (const f of Object.values(FAMILIES)) {
        if (f.key === 'WALLTOP') continue; // Invert's own obstacle
        const relMask = f.rel.reduce((m, i) => m | (1 << i), 0);
        let solvers = 0;
        for (let a = 0; a < N_AB; a++) if (GATE_OPTIONS[a].some(o => o.fam === f.key && o.variant === '')) solvers |= 1 << a;
        const free = all & ~relMask & ~solvers & ~(1 << AB.INVERT);
        let passives = 0; const actives: number[] = [];
        for (let a = 0; a < N_AB; a++) if (free & (1 << a)) { if (ABILITIES[a].active) actives.push(a); else passives |= 1 << a; }
        const p = f.fixed ? 0 : base(f.key) + 2;
        const sets: number[] = [0];
        for (let i = 0; i < actives.length; i++) for (let j = i + 1; j < actives.length; j++) sets.push((1 << actives[i]) | (1 << actives[j]));
        if (actives.length === 1) sets.push(1 << actives[0]);
        for (const extra of sets) tasks.push({ kind: 'audit', cls, name: `Invert adds nothing at ${f.key}(${p}) under a grounding field [${extra}]`, spec: { fam: f.key, p, variant: '', nf: true, hatch: false }, mask: passives | (1 << AB.INVERT) | extra, dir: 1, expect: false });
      }
      // Slide is not size-relevant anywhere: with it, an ability set still cannot cross what is sized to keep that set out
      for (const fk of ['PIT', 'LOWPIT', 'SPIKERUN']) {
        const f = FAMILIES[fk];
        const sets: number[] = [0];
        for (const a of f.rel) sets.push(1 << a);
        for (const [a, b2] of [[AB.DRIFT, AB.SURGE], [AB.SKYHOP, AB.DRIFT], [AB.DRIFT, AB.DASH], [AB.RAM, AB.DRIFT]]) if (f.rel.includes(a) && f.rel.includes(b2)) sets.push((1 << a) | (1 << b2));
        for (const m of sets) {
          const top = Math.max(env[cls][fk][m] ?? NaN, result.blk?.[cls]?.[fk]?.[m] ?? -1);
          if (!(top === top) || top + 2 > f.pmax) continue;
          tasks.push({ kind: 'audit', cls, name: `Slide adds nothing to [${ABILITIES.filter(x => m & (1 << x.id)).map(x => x.key).join('+') || 'no abilities'}] at ${fk}(${top + 2})`, spec: { fam: fk, p: top + 2, variant: '', nf: false, hatch: false }, mask: m | (1 << AB.SLIDE), dir: 1, expect: false });
        }
      }
      // numeric families: non-relevant abilities add nothing
      for (const f of Object.values(FAMILIES)) {
        if (f.fixed) continue;
        const relMask = f.rel.reduce((m, i) => m | (1 << i), 0);
        let others = all & ~relMask;
        if (f.nfVariant) others &= ~(1 << AB.INVERT);
        if (f.key === 'SHAFT') others &= ~((1 << AB.CLAWS) | (1 << AB.WALLKICK));
        if (f.key === 'SPIKERUN') others &= ~((1 << AB.PLUNGE) | (1 << AB.INVERT));
        if (f.key === 'WALLTOP') others &= ~(1 << AB.INVERT);
        const p = base(f.key) + 2;
        tasks.push({ kind: 'audit', cls, name: `non-relevant abilities blocked at ${f.key}(${p})`, spec: { fam: f.key, p, variant: '', nf: false, hatch: false }, mask: others, dir: 1, expect: false });
        if (!f.twoWay) for (const q of [p, p + 6, f.pmax]) tasks.push({ kind: 'audit', cls, name: `free return ${f.key}(${q})`, spec: { fam: f.key, p: q, variant: '', nf: false, hatch: false }, mask: 0, dir: -1, expect: true });
        if (f.hatchable) {
          tasks.push({ kind: 'audit', cls, name: `hatch open frees ${f.key}(${p}) back`, spec: { fam: f.key, p, variant: '', nf: false, hatch: true }, mask: 0, dir: -1, expect: true, edits: true });
          tasks.push({ kind: 'audit', cls, name: `hatch open frees ${f.key}(${p + 10}) fwd`, spec: { fam: f.key, p: p + 10, variant: '', nf: false, hatch: true }, mask: 0, dir: 1, expect: true, edits: true });
        }
      }
    }
    console.log(`audit: ${tasks.length} checks`);
    const res = await runPool<Task, { ok: boolean; got: boolean; capped: boolean; states: number }>(tasks);
    let bad = 0;
    tasks.forEach((t: any, i) => { if (!res[i].ok || res[i].capped) { bad++; console.log(`  FAIL [${t.cls}] ${t.name}: got ${res[i].got ? 'pass' : 'block'}${res[i].capped ? ' (capped)' : ''} states=${res[i].states}`); } });
    console.log(`audit: ${tasks.length - bad}/${tasks.length} ok`);
  }
  console.log(`total ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}

if (isMainThread) main(); else serve(handle);
