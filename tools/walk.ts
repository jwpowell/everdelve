// The bot walks the whole intended route of each seed with real inputs (no combat).
//   node run.mjs tools/walk.ts N [prefix]
import { generateWorld } from '../src/gen/worldgen';
import { newRun } from '../src/sim/run';
import { walkRoute, WalkResult } from '../src/bot/walker';
import { runPool, serve, isMainThread } from './pool';

function one(seed: string): WalkResult & { seed: string; ms: number; style: string } {
  const t0 = Date.now();
  const w = generateWorld(seed);
  const run = newRun(w);
  const r = walkRoute(run);
  return { ...r, seed, ms: Date.now() - t0, style: w.style };
}
async function main() {
  const N = +(process.argv[2] ?? 20), prefix = process.argv[3] ?? 'W';
  const t0 = Date.now();
  const res = await runPool<string, ReturnType<typeof one>>(Array.from({ length: N }, (_, i) => prefix + i));
  const bad = res.filter(r => !r.ok);
  const avg = (f: (r: WalkResult) => number) => res.reduce((s, r) => s + f(r), 0) / N;
  console.log(`${N} seeds in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${N - bad.length} walked start to finish, ${bad.length} failed`);
  console.log(`  avg ${(avg(r => r.frames) / 3600).toFixed(1)} min of play, ${avg(r => r.plans).toFixed(0)} plans, ${(avg(r => r.states) / 1e6).toFixed(2)}M states, ${avg(r => r.replans).toFixed(1)} replans`);
  const kinds = new Map<string, { n: number; ex: string }>();
  for (const r of bad) { const k = r.fail.replace(/room \d+/g, 'room').replace(/\(\d+\)/g, '(p)').replace(/from -?\d+,-?\d+/, ''); const e = kinds.get(k) ?? { n: 0, ex: r.seed + ': ' + r.fail }; e.n++; kinds.set(k, e); }
  for (const [k, v] of [...kinds].sort((a, b) => b[1].n - a[1].n).slice(0, 20)) console.log(String(v.n).padStart(5), k, '  e.g.', v.ex);
}
if (isMainThread) main(); else serve(one);
