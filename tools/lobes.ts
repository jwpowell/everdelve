// How the lobes teach: for every world, is each ability introduced safely, then tested, then combined with
// an earlier one, whatever order the player goes in? No physics (that is verify.ts): only the world's graph
// and its intended route, so thousands of seeds take a minute or two. Prints a rate for each property.
//   node run.mjs tools/lobes.ts N [prefix] [--starter]
//   node run.mjs tools/lobes.ts --seed=TEXT[,TEXT]     rooms, doors and route of each lobe
// "must" properties are guaranteed by the generator (exit 1 if one fails); the others are rates.
import { generateWorld } from '../src/gen/worldgen';
import { WorldDef, RoomDef } from '../src/gen/types';
import { ABILITIES, T } from '../src/core/consts';
import { seedFor, STARTER_POOL } from '../src/core/pool';
import { lobeHold, strands } from './lobegraph';
import { runPool, serve, isMainThread } from './pool';

interface LobeRes {
  introFirst: boolean; // the first obstacle for this ability on the intended route is its introduction
  onRoute: number; combosOnRoute: number; // tests (combined ones included) the intended route crosses after it
  built: number; // tests the lobe holds
  introHeld: boolean; // the rooms past the introduction cannot be entered without crossing it, in any order of play
  testsHeld: number; // tests that cannot be got round on the way to the lobe's boss or ambush, in any order of play
  hazard: string; // what can hurt in the introduction ('' = nothing)
  combined: string; // the combined test that cannot be got round: in the 'lobe', at its 'exit', or '' for none
  chained: boolean; // it is two obstacles in one box, not one too big for either ability
  teaser: number; teaserRoute: number; // obstacles for this ability beside / on the route before it is owned
}
interface Res { seed: string; attempt: number; lobes: LobeRes[]; cuts: Record<string, number>; maxBack: number; loops: boolean; stuck: string[]; retrod: number; /* rooms walked a second time on the legs to a shrine, a sigil or the last boss */ }

function measure(seed: string): Res {
  const w = generateWorld(seed);
  const order = new Map<number, number>();
  for (const s of w.route) for (const id of s.path) if (!order.has(id)) order.set(id, order.size);
  const before: Set<number>[] = []; // rooms on the route before ability k is owned
  { const seen = new Set<number>(); for (const s of w.route) { for (const id of s.path) seen.add(id); if (s.kind === 'ability') before.push(new Set(seen)); } }
  const lobes: LobeRes[] = [];
  let loops = true;
  for (let k = 1; k <= 5; k++) {
    const A = w.abilities[k - 1];
    const own = w.gates.filter(g => g.zone === k && g.req.includes(A));
    const met = own.filter(g => order.has(g.room)).sort((a, b) => order.get(a.room)! - order.get(b.room)!);
    const isTest = (p: string) => p === 'test' || p === 'combo';
    const after = met.slice(1).filter(g => isTest(g.purpose));
    const intro = own.find(g => g.purpose === 'intro')!;
    const E = w.rooms.find(r => r.role === 'entry' && r.zone === k)!;
    const home = E.doors.find(d => d.kind === 1);
    if (!home || !w.rooms[home.to].doors[home.toDoor].plateHere) loops = false;
    const hold = lobeHold(w, k);
    const haz: string[] = [];
    if (intro.stamp.t.includes(T.RIFT)) haz.push('rift');
    if (intro.stamp.t.includes(T.SPIKE)) haz.push('spikes');
    let teaser = 0, teaserRoute = 0;
    for (const g of w.gates) {
      if (g.req[0] !== A || g.purpose === 'intro') continue;
      const r = w.rooms[g.room];
      if (before[k - 1].has(r.id)) { teaserRoute++; teaser++; } else if (r.doors.some(d => d.area === 0 && before[k - 1].has(d.to))) teaser++;
    }
    lobes.push({
      introFirst: met.length > 0 && met[0].purpose === 'intro', onRoute: after.length, combosOnRoute: after.filter(g => g.purpose === 'combo').length,
      combined: hold.combined, chained: hold.combinedGates.length > 0 && hold.combinedGates.every(g => !!g.spec.then),
      built: hold.tests, introHeld: hold.introHeld, testsHeld: hold.testsHeld,
      hazard: haz.length ? `${intro.spec.fam}${intro.spec.variant ? '/' + intro.spec.variant : ''} (${haz.join('+')}) for ${ABILITIES[A].key}` : '', teaser, teaserRoute,
    });
  }
  let retrod = 0;
  { const seen = new Set<number>(); for (const s of w.route) { if (s.kind !== 'gate') retrod += s.path.slice(1).filter(id => seen.has(id)).length; for (const id of s.path) seen.add(id); } }
  // shortcuts by what they join: from the room that opens them to the room they open into
  const cuts: Record<string, number> = {};
  const place = (r: RoomDef) => (r.zone === 0 ? 'hub' : r.pre ? 'before' : 'after');
  for (const r of w.rooms) for (const d of r.doors) {
    if (d.kind !== 1 || !d.plateHere) continue;
    const o = w.rooms[d.to];
    if (o.role === 'entry' && o.zone === r.zone) continue; // the lobe's own loop
    const k = o.zone === 0 ? `lobe ${place(r)} -> hub` : `${r.zone === o.zone ? 'same lobe' : r.zone === o.zone + 1 ? 'next lobe' : 'later lobe'} ${place(r)} -> ${place(o)}`;
    cuts[k] = (cuts[k] ?? 0) + 1;
  }
  return { seed, attempt: w.attempt, lobes, cuts, maxBack: Math.max(...w.backtrack), loops, retrod, stuck: strands(w) };
}

function show(seed: string): void {
  const w = generateWorld(seed);
  const order = new Map<number, number>();
  for (const s of w.route) for (const id of s.path) if (!order.has(id)) order.set(id, order.size);
  const tag = (id: number) => { const r = w.rooms[id]; return `${id}(z${r.zone} ${r.role}${r.pre ? '*' : ''})`; };
  console.log(`== ${seed} ${w.style} ${w.abilities.map(a => ABILITIES[a].key).join(' > ')}   (* = before the lobe's ability)`);
  const m = measure(seed);
  for (let k = 1; k <= 5; k++) {
    const l = m.lobes[k - 1];
    console.log(` lobe ${k} ${ABILITIES[w.abilities[k - 1]].key}: ${l.onRoute} of ${l.built} tests on the route, ${l.testsHeld} that cannot be got round${k > 1 ? `; combined test: ${l.combined === 'exit' ? 'at the way out' : l.combined === 'lobe' ? 'in the lobe' : 'NONE'}` : ''}`);
    for (const r of w.rooms) if (r.zone === k) console.log(`   ${tag(r.id)} ${r.gate ? `${r.gate.purpose} ${r.gate.spec.fam}[${r.gate.req.map(a => ABILITIES[a].key).join('+')}]` : ''} -> ${r.doors.map(d => d.to + (d.area ? ' far' : '') + (d.kind === 1 ? (d.plateHere ? ' (opens)' : ' (shut)') : '')).join(', ')}; ${order.has(r.id) ? 'route #' + order.get(r.id) : 'not on the route'}`);
    for (const s of w.route) if (s.path.some(id => w.rooms[id].zone === k)) console.log(`   > ${s.label} ${s.secs} s: ${s.path.map(tag).join(' ')}`);
  }
}

async function main(): Promise<void> {
  const one = process.argv.find(a => a.startsWith('--seed='));
  if (one) { for (const s of one.slice(7).split(',')) show(s); return; }
  const N = +(process.argv[2] ?? 1000), prefix = process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : 'V';
  const starter = process.argv.includes('--starter');
  const t0 = Date.now();
  const res = await runPool<string, Res>(Array.from({ length: N }, (_, i) => (starter ? seedFor(prefix + i, STARTER_POOL) : prefix + i)), { mb: 400 });
  const pct = (n: number, of: number) => `${((100 * n) / of).toFixed(2)}% (${n}/${of})`;
  const count = (f: (l: LobeRes, k: number) => boolean, from = 1) => { let n = 0, of = 0; for (const r of res) r.lobes.forEach((l, i) => { if (i + 1 >= from) { of++; if (f(l, i + 1)) n++; } }); return [n, of] as const; };
  console.log(`${N} worlds in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${(res.reduce((s, r) => s + r.attempt, 0) / N).toFixed(2)} discarded attempts each`);
  let bad = 0;
  const must = (what: string, f: (l: LobeRes, k: number) => boolean, from = 1) => {
    const [n, of] = count(f, from);
    const ex = res.filter(r => r.lobes.some((l, i) => i + 1 >= from && !f(l, i + 1))).slice(0, 5).map(r => r.seed);
    if (n < of) bad++;
    console.log(`  must  ${what}: ${pct(n, of)}${ex.length ? '   not in ' + ex.join(' ') : ''}`);
  };
  const rate = (what: string, f: (l: LobeRes, k: number) => boolean, from = 1) => console.log(`  rate  ${what}: ${pct(...count(f, from))}; by lobe ${[1, 2, 3, 4, 5].filter(k => k >= from).map(k => `${((100 * res.filter(r => f(r.lobes[k - 1], k)).length) / N).toFixed(1)}%`).join(' ')}`);
  console.log(' introduce');
  must('the first obstacle for the ability on the route is its introduction', l => l.introFirst);
  must('nothing past the introduction can be entered without crossing it, in any order', l => l.introHeld);
  must('nothing in the introduction can hurt', l => !l.hazard);
  console.log(' test');
  must('the route crosses a test after the introduction', l => l.onRoute > 0);
  must('the lobe\'s sigil cannot be reached without crossing a test, in any order', l => l.testsHeld > 0);
  must('... and every test of the lobe is of that kind', l => l.testsHeld === l.built);
  console.log(' combine (lobe 1 has nothing earlier to combine with)');
  must('a combined test in the lobe or at its way out that cannot be got round, in any order', l => l.combined !== '', 2);
  rate('... of which inside the lobe', l => l.combined === 'lobe', 2);
  rate('... of which at the way out', l => l.combined === 'exit', 2);
  rate('... two obstacles in one box (the others: one obstacle too big for either ability alone)', l => l.chained, 2);
  console.log(' teaser: an obstacle for the ability before it is owned');
  rate('on the route or one door from it', l => l.teaser > 0);
  rate('in a room of the route itself', l => l.teaserRoute > 0);
  console.log(' loop');
  const loops = res.filter(r => r.loops).length; if (loops < N) bad++;
  console.log(`  must  every lobe closes on its entry through a shutter that opens from inside: ${pct(loops, N)}`);
  const over = res.filter(r => r.maxBack > 60).length; if (over) bad++;
  console.log(`  must  walk from the end of a lobe to the next threshold at most 60 s: ${pct(N - over, N)}, longest ${Math.max(...res.map(r => r.maxBack))} s`);
  const fresh = res.filter(r => r.retrod === 0).length; if (fresh < N) bad++;
  console.log(`  must  every other leg of the route goes through new rooms only: ${pct(fresh, N)}${fresh < N ? '   not in ' + res.filter(r => r.retrod).slice(0, 5).map(r => r.seed).join(' ') : ''}`);
  const free = res.filter(r => !r.stuck.length); if (free.length < N) bad++;
  console.log(` never stuck\n  must  the start can be reached from everywhere with no ability, and everything from the start in order: ${pct(free.length, N)}${free.length < N ? '   not in ' + res.filter(r => r.stuck.length).slice(0, 5).map(r => r.seed + ' (' + r.stuck[0] + ')').join(' ') : ''}`);
  const cuts = new Map<string, number>();
  for (const r of res) for (const [k, n] of Object.entries(r.cuts)) cuts.set(k, (cuts.get(k) ?? 0) + n);
  const total = [...cuts.values()].reduce((a, b) => a + b, 0);
  console.log(` shortcuts: ${(total / N).toFixed(2)} a world; ${pct(res.filter(r => Object.keys(r.cuts).length > 0).length, N)} of worlds have one`);
  for (const [k, n] of [...cuts].sort((a, b) => b[1] - a[1])) console.log(`    ${(n / N).toFixed(2)}  ${k}`);
  const haz = new Map<string, number>();
  for (const r of res) for (const l of r.lobes) if (l.hazard) haz.set(l.hazard, (haz.get(l.hazard) ?? 0) + 1);
  if (haz.size) console.log(' introductions that can hurt: ' + [...haz].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', '));
  process.exit(bad ? 1 : 0);
}
if (isMainThread) void main(); else serve(measure);
