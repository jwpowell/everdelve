// Does world generation end, and how fast? Worlds for seeds of every shape a player can type or the
// game can make, each built in a worker that is terminated if it takes too long, so a seed that
// loops for ever is reported by name instead of hanging the check.
//   node run.mjs tools/gentime.ts [N]            about N seeds in all (default 20000)
//   node run.mjs tools/gentime.ts --seed=TEXT    just this seed string, under the same limit
// Fails (exit 1) if any world takes over 5 s or throws.
import { generateWorld } from '../src/gen/worldgen';
import { Pool, STARTER_POOL, FULL_POOL, UNLOCK_ORDER, N_WP, N_MD, parseSeed, seedFor, poolWith, poolValid, poolEq } from '../src/core/pool';
import { N_AB } from '../src/core/consts';
import { RNG, randomSeedString } from '../src/core/rng';
import { runPool, serve, isMainThread } from './pool';

const LIMIT = 5000; // ms a world may take
const GRACE = 1000; // on top of the limit before the worker is terminated: the first task of a worker also pays for starting it

interface Out { ms: number; attempts: number; error?: string; }

function build(seed: string): Out {
  const t0 = performance.now();
  try {
    const w = generateWorld(seed);
    return { ms: performance.now() - t0, attempts: w.attempt + 1 };
  } catch (e) {
    return { ms: performance.now() - t0, attempts: 0, error: 'threw: ' + String((e as Error)?.message ?? e) };
  }
}

/** Seed strings by family. The same every time it is run with the same N. */
function families(n: number): [string, string[]][] {
  const rng = new RNG(0x6e1d);
  const many = (count: number, f: (i: number) => string) => Array.from({ length: count }, (_, i) => f(i));
  const text = (chars: string[], len: number) => many(len, () => rng.pick(chars)).join('');
  const alnum = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'];
  const punct = [...' !"#$%&\'()*+,./:;<=>?@[\\]^_`{|}~-     '];
  const foreign = [...'éüßñøåçΔλΩжяШ中文地下かなカナ한글עבריתمرحبا🎲🔥😀İıſﬁ１２ＡＢ\u200b\u00a0\u0301'];

  const single = [...new Set([...many(95, i => String.fromCharCode(32 + i)), ...foreign])];
  const empty = ['', ' ', '   ', '-', '\t\n'];
  const big = Math.ceil(Math.max(0, n - single.length - empty.length) / 11);

  // limited unlock pools, written BODY-CODE as the game writes them
  const coded = (pool: Pool) => seedFor(randomSeedString(rng.u32()), pool);
  const unlocks: Pool[] = [];
  for (let i = 0, p = STARTER_POOL; i < UNLOCK_ORDER.length; i++) {
    p = poolWith(p, UNLOCK_ORDER[i].kind, UNLOCK_ORDER[i].id);
    if (poolValid(p) && !poolEq(p, FULL_POOL)) unlocks.push(p);
  }
  const random: Pool[] = [];
  while (random.length < 40) {
    const keep = 0.45 + 0.5 * rng.f(); // from barely enough to nearly everything
    const mask = (bits: number) => { let m = 0; for (let i = 0; i < bits; i++) if (rng.chance(keep)) m |= 1 << i; return m; };
    const p: Pool = { ab: mask(N_AB), wp: mask(N_WP), md: mask(N_MD), parts: mask(4) };
    if (poolValid(p) && !poolEq(p, FULL_POOL)) random.push(p);
  }

  return [
    ...['H', 'P', 'V', 'F'].map(k => [k + '0..', many(big, i => k + i)] as [string, string[]]),
    ['numbers', many(big, i => String(i))],
    ['single char', single],
    ['long (40+)', many(big, () => text(alnum, rng.int(40, 200)))],
    ['punctuation', many(big, () => text(punct, rng.int(1, 4)) + text(alnum, rng.int(1, 6)) + text(punct, rng.int(1, 4)) + text(alnum, rng.int(0, 6)))],
    ['non-ASCII', many(big, () => text(foreign, rng.int(1, 6)) + text(alnum, rng.int(0, 6)) + text(foreign, rng.int(0, 4)))],
    ['empty/blank', empty],
    ['starter pool', many(big, () => coded(STARTER_POOL))],
    ['unlock pools', many(big, i => coded(unlocks[i % unlocks.length]))],
    ['random pools', many(big, i => coded(random[i % random.length]))],
  ];
}

const quoted = (s: string) => /^[\x20-\x7e]*$/.test(s) ? `'${s.replace(/'/g, `'\\''`)}'` : `$'${[...s].map(c => '\\U' + c.codePointAt(0)!.toString(16).padStart(8, '0')).join('')}'`;

async function main(): Promise<void> {
  const one = process.argv.find(a => a.startsWith('--seed='));
  const arg = process.argv[2] ?? '20000';
  if (!one && !/^\d+$/.test(arg)) { console.error('usage: gentime.ts [N] | --seed=TEXT'); process.exit(2); }
  const fams: [string, string[]][] = one ? [['given', [one.slice(7)]]] : families(+arg);
  const tasks = fams.flatMap(([, seeds]) => seeds);
  console.log(`${tasks.length} seeds in ${fams.length} families, limit ${LIMIT} ms a world`);
  const t0 = Date.now();
  const out = await runPool<string, Out>(tasks, {
    timeoutMs: LIMIT + GRACE,
    onCrash: (seed, why) => { console.log(`  gave up on ${JSON.stringify(seed)}: ${why}`); return { ms: LIMIT + GRACE, attempts: 0, error: why }; },
    onResult: (_i, _r, done) => { if (done % 2000 === 0) console.log(`  ${done} done, ${((Date.now() - t0) / 1000).toFixed(0)} s`); },
  });

  const failures: { fam: string; seed: string; why: string }[] = [];
  console.log(`\n${'family'.padEnd(14)}${'seeds'.padStart(7)}${'worlds'.padStart(8)}${'mean ms'.padStart(9)}${'worst ms'.padStart(10)}${'tries'.padStart(7)}   worst seed (tries: most attempts any seed needed)`);
  let at = 0, worst = { ms: -1, seed: '' }, sum = 0;
  const all = new Set<string>();
  for (const [fam, seeds] of fams) {
    let total = 0, max = -1, maxSeed = '', tries = 0;
    const worlds = new Set<string>();
    for (const seed of seeds) {
      const r = out[at++];
      const id = parseSeed(seed).seed; // different strings can name the same world
      worlds.add(id); all.add(id);
      total += r.ms; tries = Math.max(tries, r.attempts);
      if (r.ms > max) { max = r.ms; maxSeed = seed; }
      if (r.error) failures.push({ fam, seed, why: r.error });
      else if (r.ms > LIMIT) failures.push({ fam, seed, why: `took ${r.ms.toFixed(0)} ms` });
    }
    sum += total;
    if (max > worst.ms) worst = { ms: max, seed: maxSeed };
    console.log(`${fam.padEnd(14)}${String(seeds.length).padStart(7)}${String(worlds.size).padStart(8)}${(total / seeds.length).toFixed(1).padStart(9)}${max.toFixed(0).padStart(10)}${String(tries).padStart(7)}   ${JSON.stringify(maxSeed)}`);
  }
  console.log(`\n${tasks.length} seeds (${all.size} different worlds), mean ${(sum / tasks.length).toFixed(1)} ms, worst ${worst.ms.toFixed(0)} ms for ${JSON.stringify(worst.seed)}; ${((Date.now() - t0) / 1000).toFixed(0)} s in all`);
  console.log(`${failures.length} failed`);
  for (const f of failures.slice(0, 40)) console.log(`  FAIL ${f.fam}: ${JSON.stringify(f.seed)} ${f.why}\n       node run.mjs tools/gentime.ts --seed=${quoted(f.seed)}`);
  process.exit(failures.length ? 1 : 0);
}

if (isMainThread) void main(); else serve(build);
