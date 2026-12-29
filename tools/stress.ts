// Every weapon with every set of modifiers: does anything crash, win for free, become unwinnable, or slow down?
//   node run.mjs tools/stress.ts [--seeds=12] [--triples=2] [--quick]
// For each loadout the bot fights the arenas and bosses of one seed (rotating through the seeds), and the
// time taken is compared with the same fight fought with a plain Needle. A second pass holds the trigger
// down for thirty seconds against the last boss, in its room (the largest), to find the worst frame cost and
// the most shots alive at once: the player stays in the room and the boss is kept alive, in its last form.
import { generateWorld } from '../src/gen/worldgen';
import { newRun, setLoadout, stepRun } from '../src/sim/run';
import { arriveAt } from '../src/bot/arrive';
import { fightInput, newFightBot } from '../src/bot/fighter';
import { WEAPONS, MODS } from '../src/sim/arms';
import { IN } from '../src/core/consts';
import { runPool, serve, isMainThread } from './pool';
import { writeFileSync, mkdirSync } from 'node:fs';

interface Job { seed: string; weapon: number; mods: number[]; rooms: number; spam: boolean; }
interface Fight { room: number; kind: string; win: boolean; dead: boolean; frames: number; hurt: number; stepMs: number; worstMs: number; shots: number; }
interface Res { job: Job; fights: Fight[]; error: string; spamMs: number; spamWorst: number; spamShots: number; spamMean: number; /* shots alive on average */ }

function one(job: Job): Res {
  const res: Res = { job, fights: [], error: '', spamMs: 0, spamWorst: 0, spamShots: 0, spamMean: 0 };
  try {
    const w = generateWorld(job.seed);
    let rooms = w.rooms.filter(r => r.arena);
    if (job.rooms > 0 && rooms.length > job.rooms) { // the final boss, then others chosen by the loadout
      const fin = rooms.filter(r => r.feature === 'final'), rest = rooms.filter(r => r.feature !== 'final');
      const k = (job.weapon * 7 + job.mods.reduce((s, m) => s * 3 + m, 1)) % rest.length;
      rooms = [...fin, ...Array.from({ length: job.rooms - fin.length }, (_, i) => rest[(k + i) % rest.length])];
    }
    for (const r of rooms) {
      const run = newRun(w);
      setLoadout(run, job.weapon, job.mods);
      arriveAt(run, r.id);
      const bot = newFightBot();
      const limit = 60 * 240;
      let sum = 0, worst = 0, shots = 0;
      while (!run.over && run.fight.state !== 3 && run.frame < limit) {
        const inp = fightInput(run, bot);
        const t = performance.now(); stepRun(run, inp); const d = performance.now() - t;
        sum += d; if (d > worst) worst = d;
        const n = run.ps.length + run.es.length; if (n > shots) shots = n;
      }
      res.fights.push({ room: r.id, kind: r.feature, win: run.fight.state === 3 || run.over === 2 || run.winT > 0, dead: run.over === 1, frames: run.frame, hurt: run.stats.hurt, stepMs: sum / Math.max(1, run.frame), worstMs: worst, shots });
    }
    if (job.spam) { // trigger held for thirty seconds in the biggest room, turning and aiming about
      const fin = w.rooms.find(r => r.feature === 'final')!;
      const run = newRun(w);
      setLoadout(run, job.weapon, job.mods);
      arriveAt(run, fin.id);
      // The average comes from the clock around whole blocks of steps, so that reading the clock (about as long as an
      // idle step) is not part of it; only the worst single step is timed step by step, on a second pass.
      const drive = (each: (f: number, inp: number) => void) => {
        const W = fin.w * 16;
        let dir = IN.R as number;
        for (let f = 0; f < 1800; f++) {
          const p = run.player, boss = run.foes.find(q => q.boss >= 0);
          p.hp = p.maxHp; p.inv = 2;
          if (boss) boss.hp = Math.max(boss.hp, boss.maxHp * (boss.phase >= 2 ? 0.25 : 0));
          if (p.x < 90) dir = IN.R; else if (p.x > W - 90) dir = IN.L;
          const ph = Math.floor(f / 45) % 6;
          each(f, IN.FIRE | (ph === 0 ? dir : ph === 1 ? IN.U : ph === 2 ? dir : ph === 3 ? dir | IN.U : ph === 4 ? IN.D : dir | IN.U) | (f % 50 < 12 ? IN.JUMP : 0));
          if (run.over || run.roomId !== fin.id) throw new Error(`the trigger test ended early: over ${run.over}, room ${run.roomId}, frame ${f}`);
        }
      };
      let sum = 0, n = 0, shots = 0, t0 = performance.now();
      drive((f, inp) => {
        if (f % 60 === 0) t0 = performance.now();
        stepRun(run, inp);
        if (f % 60 === 59 && f > 120) { sum += performance.now() - t0; n += 60; }
        const c = run.ps.length + run.es.length; shots += c; if (c > res.spamShots) res.spamShots = c;
      });
      res.spamMean = shots / 1800;
      drive((f, inp) => { const t = performance.now(); stepRun(run, inp); const d = performance.now() - t; if (f > 60 && d > res.spamWorst) res.spamWorst = d; });
      res.spamMs = sum / Math.max(1, n);
    }
  } catch (e) { res.error = String((e as Error).stack ?? e); }
  return res;
}

function combos(n: number, k: number): number[][] {
  const out: number[][] = [];
  const rec = (start: number, cur: number[]) => { if (cur.length === k) { out.push(cur.slice()); return; } for (let i = start; i < n; i++) { cur.push(i); rec(i + 1, cur); cur.pop(); } };
  rec(0, []);
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const flags = new Map(args.filter(a => a.startsWith('--')).map(a => { const [k, v] = a.slice(2).split('='); return [k, v ?? '']; }));
  const nSeeds = +(flags.get('seeds') ?? 12), tripleRooms = +(flags.get('triples') ?? 2), quick = flags.has('quick');
  const seeds = Array.from({ length: nSeeds }, (_, i) => 'X' + i);
  const NW = WEAPONS.length, NM = MODS.length;
  const name = (j: Job) => `${WEAPONS[j.weapon].name}${j.mods.length ? ' + ' + j.mods.map(m => MODS[m].name).join(' + ') : ''}`;
  const t0 = Date.now();
  // 1. the yardstick: every fight of every seed with each weapon and no modifiers
  const base = await runPool<Job, Res>(seeds.flatMap(seed => Array.from({ length: NW }, (_, weapon) => ({ seed, weapon, mods: [], rooms: 0, spam: false }))));
  const needle = new Map<string, number>(); // seed:room -> frames with a plain Needle
  for (const r of base) if (r.job.weapon === 0) for (const f of r.fights) needle.set(r.job.seed + ':' + f.room, f.win ? f.frames : 60 * 240);
  // 2. every loadout
  const sets = [...combos(NM, 1), ...combos(NM, 2), ...(quick ? [] : combos(NM, 3))];
  const jobs: Job[] = [];
  let k = 0;
  for (let weapon = 0; weapon < NW; weapon++) for (const mods of sets) jobs.push({ seed: seeds[k++ % nSeeds], weapon, mods, rooms: mods.length === 3 ? tripleRooms : 0, spam: true });
  for (let weapon = 0; weapon < NW; weapon++) jobs.push({ seed: seeds[0], weapon, mods: [], rooms: 1, spam: true });
  let lastPrint = Date.now();
  const res = await runPool<Job, Res>(jobs, { onResult: (_i, _r, done) => { if (Date.now() - lastPrint > 60000) { lastPrint = Date.now(); console.log(`  ${done}/${jobs.length} loadouts, ${((Date.now() - t0) / 60000).toFixed(1)} min`); } }, onCrash: (job, why) => ({ job, fights: [], error: 'worker died: ' + why, spamMs: 0, spamWorst: 0, spamShots: 0, spamMean: 0 }) });
  const all = [...base, ...res];
  const fights = all.flatMap(r => r.fights.map(f => ({ ...f, job: r.job, ratio: f.win ? f.frames / (needle.get(r.job.seed + ':' + f.room) ?? f.frames) : NaN })));
  console.log(`${all.length} loadouts, ${fights.length} fights, ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  // ---- crashes ----
  const crashed = all.filter(r => r.error);
  console.log(`crashes: ${crashed.length}`);
  for (const r of crashed.slice(0, 10)) console.log(`  ${name(r.job)} on ${r.job.seed}: ${r.error.split('\n').slice(0, 3).join(' | ')}`);
  // ---- outcomes ----
  const won = fights.filter(f => f.win).length, dead = fights.filter(f => f.dead).length, timeout = fights.length - won - dead;
  console.log(`won ${won}/${fights.length} (${(100 * won / fights.length).toFixed(2)} %), bot died ${dead}, timed out ${timeout}`);
  const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const geo = (a: number[]) => (a.length ? Math.exp(avg(a.map(Math.log))) : NaN);
  const byLoad = new Map<string, typeof fights>();
  for (const f of fights) { const n = name(f.job); (byLoad.get(n) ?? byLoad.set(n, []).get(n)!).push(f); }
  const loads = [...byLoad].map(([n, fs]) => ({ n, fs, ratio: geo(fs.filter(f => f.win).map(f => f.ratio)), lost: fs.filter(f => !f.win).length, boss: avg(fs.filter(f => f.win && f.kind !== 'arena').map(f => f.frames / 60)), final: avg(fs.filter(f => f.win && f.kind === 'final').map(f => f.frames / 60)) }));
  console.log('\nper weapon, no modifiers (time against a plain Needle; under 1 = faster):');
  for (let w = 0; w < NW; w++) { const fs = fights.filter(f => f.job.weapon === w && f.job.mods.length === 0); console.log(`  ${WEAPONS[w].name.padEnd(8)} x${geo(fs.filter(f => f.win).map(f => f.ratio)).toFixed(2)}  lost ${fs.filter(f => !f.win).length}/${fs.length}  final boss ${avg(fs.filter(f => f.win && f.kind === 'final').map(f => f.frames / 60)).toFixed(0)} s  hurt ${avg(fs.map(f => f.hurt)).toFixed(1)}`); }
  console.log('\nper modifier (all loadouts that include it):');
  for (let m = 0; m < NM; m++) { const fs = fights.filter(f => f.job.mods.includes(m)); console.log(`  ${MODS[m].name.padEnd(10)} x${geo(fs.filter(f => f.win).map(f => f.ratio)).toFixed(2)}  lost ${fs.filter(f => !f.win).length}/${fs.length}  hurt ${avg(fs.map(f => f.hurt)).toFixed(1)}`); }
  const sorted = loads.filter(l => !isNaN(l.ratio)).sort((a, b) => a.ratio - b.ratio);
  console.log('\nfastest loadouts:');
  for (const l of sorted.slice(0, 15)) console.log(`  x${l.ratio.toFixed(2)}  ${l.n}  (final boss ${l.final ? l.final.toFixed(0) + ' s' : '-'}, n=${l.fs.length})`);
  console.log('slowest loadouts:');
  for (const l of sorted.slice(-15).reverse()) console.log(`  x${l.ratio.toFixed(2)}  ${l.n}  (final boss ${l.final ? l.final.toFixed(0) + ' s' : '-'}, lost ${l.lost}/${l.fs.length})`);
  const losers = loads.filter(l => l.lost > 0).sort((a, b) => b.lost / b.fs.length - a.lost / a.fs.length);
  console.log(`\nloadouts with any lost fight: ${losers.length}`);
  for (const l of losers.slice(0, 25)) console.log(`  ${l.lost}/${l.fs.length}  ${l.n}: ${l.fs.filter(f => !f.win).map(f => `${f.job.seed}:${f.room} ${f.kind} ${f.dead ? 'died' : 'timeout'}`).join(', ')}`);
  // quick kills: bosses that fall almost at once
  const finals = fights.filter(f => f.win && f.kind === 'final').sort((a, b) => a.frames - b.frames);
  const bosses = fights.filter(f => f.win && f.kind === 'boss').sort((a, b) => a.frames - b.frames);
  console.log(`\nfinal boss kill time: fastest ${finals.slice(0, 5).map(f => `${(f.frames / 60).toFixed(0)} s ${name(f.job)}`).join('; ')}`);
  console.log(`  median ${(finals[finals.length >> 1].frames / 60).toFixed(0)} s, under 15 s: ${finals.filter(f => f.frames < 900).length}/${finals.length}`);
  console.log(`lobe boss kill time: fastest ${bosses.slice(0, 5).map(f => `${(f.frames / 60).toFixed(0)} s ${name(f.job)}`).join('; ')}`);
  console.log(`  median ${(bosses[bosses.length >> 1].frames / 60).toFixed(0)} s, under 8 s: ${bosses.filter(f => f.frames < 480).length}/${bosses.length}`);
  // ---- slowdown ----
  const spam = res.filter(r => !r.error && r.spamMs > 0);
  const bySpam = spam.slice().sort((a, b) => b.spamMs - a.spamMs);
  console.log(`\ntrigger held for 30 s in the largest room: average sim step ${(1000 * avg(spam.map(r => r.spamMs))).toFixed(1)} us with ${avg(spam.map(r => r.spamMean)).toFixed(0)} shots alive, worst single step ${Math.max(...spam.map(r => r.spamWorst)).toFixed(2)} ms; a frame has 16.7 ms`);
  for (const r of bySpam.slice(0, 8)) console.log(`  ${(1000 * r.spamMs).toFixed(1)} us avg, ${r.spamWorst.toFixed(2)} ms worst, ${r.spamMean.toFixed(0)} shots alive (${r.spamShots} at most): ${name(r.job)}`);
  const byWorst = fights.slice().sort((a, b) => b.worstMs - a.worstMs);
  console.log(`in fights: average step ${(1000 * avg(fights.map(f => f.stepMs))).toFixed(1)} us; worst single steps:`);
  for (const f of byWorst.slice(0, 5)) console.log(`  ${f.worstMs.toFixed(2)} ms (avg ${(1000 * f.stepMs).toFixed(1)} us, ${f.shots} shots): ${name(f.job)} ${f.job.seed}:${f.room}`);
  const mostShots = spam.slice().sort((a, b) => b.spamShots - a.spamShots)[0];
  if (mostShots) console.log(`most shots alive: ${mostShots.spamShots} (${name(mostShots.job)})`);
  mkdirSync('out', { recursive: true });
  writeFileSync('out/stress.json', JSON.stringify({ loads: loads.map(l => ({ n: l.n, ratio: l.ratio, lost: l.lost, fights: l.fs.length, final: l.final })), spam: spam.map(r => ({ n: name(r.job), ms: r.spamMs, worst: r.spamWorst, shots: r.spamShots })) }));
}
if (isMainThread) main(); else serve(one);
