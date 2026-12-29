// Per-seed proof of the world guarantees, with the real player physics.
//   node run.mjs tools/verify.ts N [prefix] [--quick]
// For every seed: determinism; structure (order, free return, teasers, pacing); every room
// walked door to door with no abilities; every obstacle crossed with its abilities, proven
// impassable without each required one, and free to return through once its hatch is open.
import { generateWorld } from '../src/gen/worldgen';
import { WorldDef } from '../src/gen/types';
import { hashStr, mix } from '../src/core/rng';
import { ABILITIES } from '../src/core/consts';
import { roomEnv, hatchOpen, travel, blocked, mouthCells } from '../src/bot/roomcheck';
import { runPool, serve, isMainThread } from './pool';

interface Out { seed: string; ok: boolean; fails: string[]; ms: number; rooms: number; gates: number; searches: number; states: number; teasers: number[]; combos: number; tests: number; biomes: number; routeSecs: number; maxBack: number; style: string; }

function digest(w: WorldDef): number {
  let h = 17;
  for (const r of w.rooms) {
    h = mix(h, r.cx * 131 + r.cy); h = mix(h, r.cw * 7 + r.ch); h = mix(h, r.biome * 31 + r.zone);
    for (let i = 0; i < r.t.length; i++) h = (Math.imul(h, 31) + r.t[i]) | 0;
    for (const d of r.doors) h = mix(h, d.side * 1000003 + d.pos * 101 + d.to * 7 + d.kind);
    for (const p of r.pickups) h = mix(h, p.x * 4099 + p.y + p.id * 65537 + hashStr(p.kind));
    h = mix(h, Math.round(r.wind * 10));
  }
  for (const a of w.abilities) h = mix(h, a);
  return h >>> 0;
}

function check(seed: string, quick: boolean): Out {
  const t0 = Date.now();
  const fails: string[] = [];
  const w = generateWorld(seed);
  const w2 = generateWorld(seed);
  if (digest(w) !== digest(w2)) fails.push('not deterministic');
  let searches = 0, states = 0;
  const count = (r: { states: number }) => { searches++; states += r.states; };

  // ---- structure ----
  if (w.abilities.length !== 5 || new Set(w.abilities).size !== 5) fails.push('ability draw');
  if (w.abilities.filter(a => ABILITIES[a].active).length > 3) fails.push('more than three active abilities');
  if (w.abilities.filter(a => ABILITIES[a].family === 'wall').length > 1) fails.push('two wall abilities');
  const usedBiomes = new Set(w.rooms.map(r => r.biome));
  if (usedBiomes.size < 3 || usedBiomes.size > 4) fails.push('biome count ' + usedBiomes.size);
  // intro -> test -> combine, per lobe, in route order
  let combos = 0, tests = 0;
  const order = new Map<number, number>();
  let oi = 0;
  for (const s of w.route) for (const id of s.path) if (!order.has(id)) order.set(id, oi++);
  for (let k = 1; k <= 5; k++) {
    const A = w.abilities[k - 1];
    const gs = w.gates.filter(g => g.zone === k && g.req.includes(A) && order.has(g.room)).sort((a, b) => order.get(a.room)! - order.get(b.room)!);
    if (!gs.length || gs[0].purpose !== 'intro') fails.push(`lobe ${k}: first ${ABILITIES[A].key} obstacle is not the safe introduction`);
    const after = gs.slice(1).filter(g => g.purpose === 'test' || g.purpose === 'combo');
    if (!after.length) fails.push(`lobe ${k}: no test after the introduction`);
    tests += after.length; combos += after.filter(g => g.purpose === 'combo').length;
    const intro = gs[0];
    if (intro && (intro.spec.fam === 'PIT' || intro.spec.fam === 'LOWPIT') && intro.spec.variant === '') fails.push(`lobe ${k}: introduction can hurt`);
  }
  // teasers: obstacles for ability k whose near side sits beside the route before k is owned
  const teasers: number[] = [];
  {
    const before = new Map<number, Set<number>>(); // ability index -> rooms on the route before owning it
    let have = 0;
    const seen = new Set<number>();
    for (const s of w.route) { for (const id of s.path) seen.add(id); if (s.kind === 'ability') { before.set(have, new Set(seen)); have++; } }
    for (let k = 0; k < 5; k++) {
      const rs = before.get(k) ?? new Set<number>();
      let n = 0;
      for (const g of w.gates) {
        if (g.req[0] !== w.abilities[k] || g.purpose === 'intro') continue;
        const room = w.rooms[g.room];
        // the room itself is on the early route, or one door away from it through its near side
        if (rs.has(room.id) || room.doors.some(d => d.area === 0 && rs.has(d.to))) n++;
      }
      teasers.push(n);
    }
  }
  if (Math.max(...w.backtrack) > 60) fails.push('backtrack over 60 s');

  // ---- physics ----
  for (const r of w.rooms) {
    // (loop shutters are checked open: closed, their doorway is a wall by design)
    const tOpen = r.t.slice();
    for (const sh of r.shutters) tOpen[sh.y * r.w + sh.x] = sh.open;
    const env = roomEnv(r, tOpen);
    const n = r.doors.length;
    // door to door, no abilities, both directions
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (i === j || r.doors[i].area !== r.doors[j].area) continue;
      const res = travel(r, env, r.doorCells[i], r.doorCells[j], 0); count(res);
      if (!res.ok) fails.push(`room ${r.id} (${r.role}): door ${i} -> ${j} not walkable${res.capped ? ' (capped)' : ''}`);
    }
    const g = r.gate;
    if (!g) continue;
    const { near, far } = mouthCells(r, g);
    const nearDoor = r.doors.findIndex(d => d.area === 0), farDoor = r.doors.findIndex(d => d.area === 1);
    const from = nearDoor >= 0 ? r.doorCells[nearDoor] : near, to = farDoor >= 0 ? r.doorCells[farDoor] : far;
    // passable with what the player holds
    // (in legs: each ends standing still in a known cell, so they chain; one long search can lose the route to its own state merging)
    {
      const legs: [number, number, number][] = [[near, far, g.held]];
      if (nearDoor >= 0) legs.unshift([from, near, 0]);
      if (farDoor >= 0) legs.push([far, to, 0]);
      for (const [a, b, m] of legs) {
        const res = travel(r, env, a, b, m, 3000000); count(res);
        if (!res.ok) { fails.push(`room ${r.id}: ${g.spec.fam}(${g.spec.p})${g.spec.variant} ${m ? 'not passable with its abilities' : 'mouth and door not connected'} [${g.purpose}]${res.capped ? ' (capped)' : ''}`); break; }
      }
    }
    // the shrine obstacle must be passable with the new ability alone (plus nothing learned later)
    // impassable without each required ability
    if (!quick) for (const a of g.req) {
      const res = blocked(r, env, g, near, far, g.held & ~(1 << a)); count(res);
      if (res.ok) fails.push(`room ${r.id}: ${g.spec.fam}(${g.spec.p})${g.spec.variant} passable WITHOUT ${ABILITIES[a].key} [${g.purpose}] held=${g.held}`);
      else if (res.capped) fails.push(`room ${r.id}: ${g.spec.fam}(${g.spec.p}) block proof ran out of budget`);
    }
    // free to return once the hatch is open (or always, for drops)
    {
      const env2 = roomEnv(r, hatchOpen(r, g));
      const back: [number, number][] = [[far, near]];
      if (farDoor >= 0) back.unshift([to, far]);
      if (nearDoor >= 0) back.push([near, from]);
      for (const [a, b] of back) {
        const res = travel(r, env2, a, b, 0, 3000000); count(res);
        if (!res.ok) { fails.push(`room ${r.id}: ${g.spec.fam}(${g.spec.p})${g.spec.variant} cannot be returned through${res.capped ? ' (capped)' : ''}`); break; }
      }
      // each plate can be reached from the far side once the hatches beyond it are open
      for (let hi = g.stamp.hatches.length - 1; hi >= 0; hi--) {
        const t3 = r.t.slice();
        for (let hj = g.stamp.hatches.length - 1; hj > hi; hj--) { const e = g.stamp.hatches[hj].edits; for (let i = 0; i < e.length; i += 3) t3[(g.oy + e[i + 1]) * r.w + g.ox + e[i]] = e[i + 2]; }
        const hh = g.stamp.hatches[hi];
        const res2 = travel(r, roomEnv(r, t3), far, (g.oy + hh.y) * r.w + g.ox + hh.x, 0); count(res2);
        if (!res2.ok) fails.push(`room ${r.id}: hatch plate unreachable from the far side`);
      }
    }
  }
  return { seed, ok: fails.length === 0, fails, ms: Date.now() - t0, rooms: w.rooms.length, gates: w.gates.length, searches, states, teasers, combos, tests, biomes: usedBiomes.size, routeSecs: w.routeSecs, maxBack: Math.max(...w.backtrack), style: w.style };
}

async function main() {
  const N = +(process.argv[2] ?? 20);
  const prefix = process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : 'Q';
  const quick = process.argv.includes('--quick');
  const tasks = Array.from({ length: N }, (_, i) => ({ seed: prefix + i, quick }));
  const t0 = Date.now();
  let done = 0;
  const res = await runPool<{ seed: string; quick: boolean }, Out>(tasks, { onResult: () => { done++; if (done % 100 === 0) console.log(`  ${done}/${N} (${((Date.now() - t0) / 1000).toFixed(0)}s)`); } });
  const bad = res.filter(r => !r.ok);
  const kinds = new Map<string, { n: number; ex: string }>();
  for (const r of bad) for (const f of r.fails) {
    const k = f.replace(/room \d+/, 'room').replace(/\(\d+\)/, '(p)').replace(/door \d+ -> \d+/, 'door').replace(/held=\d+/, '').replace(/lobe \d/, 'lobe');
    const e = kinds.get(k) ?? { n: 0, ex: r.seed + ': ' + f }; e.n++; kinds.set(k, e);
  }
  const sum = (f: (o: Out) => number) => res.reduce((s, o) => s + f(o), 0);
  console.log(`${N} seeds in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${N - bad.length} pass, ${bad.length} fail`);
  console.log(`  per world: ${(sum(o => o.ms) / N / 1000).toFixed(1)} s, ${(sum(o => o.rooms) / N).toFixed(0)} rooms, ${(sum(o => o.gates) / N).toFixed(1)} obstacles, ${(sum(o => o.searches) / N).toFixed(0)} physics searches, ${(sum(o => o.states) / N / 1e6).toFixed(1)}M states`);
  console.log(`  tests per world ${(sum(o => o.tests) / N).toFixed(1)}, combined-ability tests ${(sum(o => o.combos) / N).toFixed(1)}, biomes ${(sum(o => o.biomes) / N).toFixed(2)}, route walk ${(sum(o => o.routeSecs) / N).toFixed(0)} s, worst backtrack ${Math.max(...res.map(o => o.maxBack))} s`);
  const tz = [0, 1, 2, 3, 4].map(k => res.filter(o => o.teasers[k] > 0).length);
  console.log(`  obstacle seen beside the route before its ability is owned: ${tz.map((n, k) => `#${k + 1} ${((100 * n) / N).toFixed(0)}%`).join('  ')}`);
  for (const [k, v] of [...kinds].sort((a, b) => b[1].n - a[1].n).slice(0, 25)) console.log(String(v.n).padStart(6), k, '   e.g.', v.ex);
}
if (isMainThread) main(); else serve((t: { seed: string; quick: boolean }) => check(t.seed, t.quick));
