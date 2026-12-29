// Is every floor shock fair? For each boss whose attack makes the whole floor live, in its own room: the shock is started with
// the player standing on each stretch of floor in turn, holding what a player would hold there, and the bot must get
// through it unhurt on the warning the game gives. The boss itself sits this out, so a hit here is the shock's alone.
// The bot reacts at once and never fumbles; a person does not. --slack=20 takes 20 frames off every warning (here only, not in the
// game), and the shock must still be dodged: what is left over is a person's time to see it and to be a little late.
//   node run.mjs tools/shock.ts [N] [prefix] [--step=6] [--slack=0] [--trace=SEED:ROOM:COLUMN]
import { generateWorld } from '../src/gen/worldgen';
import { newRun, stepRun, lockTiles } from '../src/sim/run';
import { arriveAt } from '../src/bot/arrive';
import { fightInput, newFightBot } from '../src/bot/fighter';
import { startSweep, refugeDist, HZ } from '../src/sim/combat';
import { SWEEP } from '../src/sim/foes';
import { ABILITIES, SOLID_T, T } from '../src/core/consts';
import { HH } from '../src/sim/player';
import { runPool, serve, isMainThread } from './pool';

interface Case { seed: string; room: number; kind: string; key: string; col: number; warn: number; far: number; hit: boolean; }
interface Job { seed: string; step: number; room: number; col: number; slack: number; }
function one(job: Job): Case[] {
  const w = generateWorld(job.seed), out: Case[] = [];
  for (const r of w.rooms) {
    if (r.boss < 0 || (job.room >= 0 && r.id !== job.room)) continue;
    for (const sd of w.bosses[r.boss].sweeps) {
      if (sd.kind !== SWEEP.FLOOR) continue;
      for (let x = job.col >= 0 ? job.col : 3; x < r.w - 3; x += job.col >= 0 ? 999 : job.step) {
        const run = newRun(w);
        arriveAt(run, r.id);
        run.cores = 0;
        const boss = run.foes[0]; boss.sealed = 1; // it waits, and cannot be touched
        // the floor of this column: the lowest footing with room to stand
        let y = r.h - 1; while (y > 3 && !(SOLID_T[r.t[y * r.w + x]] === 1 && !SOLID_T[r.t[(y - 1) * r.w + x]] && !SOLID_T[r.t[(y - 2) * r.w + x]])) y--;
        if (y <= 3 || (r.t[y * r.w + x] === T.ONEWAY)) continue;
        const p = run.player; p.x = x * 16 + 8; p.y = y * 16 - HH; p.ground = 1; p.coy = 7;
        run.fight.state = 2; run.fight.t = 0; lockTiles(run, true);
        startSweep(run, boss, sd, 1);
        const h = run.hz.find(q => q.k === HZ.FLOOR)!, warn = h.warn, far = refugeDist(run, sd.ability), left = Math.max(1, warn - job.slack);
        h.warn = left;
        const bot = newFightBot();
        for (let f = 0; f < left + sd.dur + 4 && run.stats.hurt === 0; f++) {
          stepRun(run, fightInput(run, bot));
          if (job.col >= 0) console.log(`f${f} ${f < left ? 'warn' : 'LIVE'} pol=${bot.last} p=${run.player.x.toFixed(1)},${run.player.y.toFixed(1)} ground=${run.player.ground} burrow=${run.player.burrow}${run.events.some(e => e.k === 'hurt') ? ' HURT' : ''}`);
        }
        out.push({ seed: job.seed, room: r.id, kind: r.feature, key: ABILITIES[sd.ability].key, col: x, warn, far, hit: run.stats.hurt > 0 });
      }
    }
  }
  return out;
}
async function main() {
  const args = process.argv.slice(2), pos = args.filter(a => !a.startsWith('--')), flag = (k: string) => args.find(a => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const tr = flag('trace')?.split(':'), slack = +(flag('slack') ?? 0);
  if (tr) { console.log(JSON.stringify(one({ seed: tr[0], step: 1, room: +tr[1], col: +(tr[2] ?? 3), slack }))); return; }
  const N = +(pos[0] ?? 50), prefix = pos[1] ?? 'F', step = +(flag('step') ?? 6);
  const res = (await runPool<Job, Case[]>(Array.from({ length: N }, (_, i) => ({ seed: prefix + i, step, room: -1, col: -1, slack })))).flat();
  const by = new Map<string, Case[]>();
  for (const c of res) { const k = `${c.kind} ${c.key}`; (by.get(k) ?? by.set(k, []).get(k)!).push(c); }
  console.log(`${res.length} floor shocks over ${N} seeds${slack ? `, every warning cut by ${slack} frames` : ''}`);
  for (const [k, cs] of [...by].sort()) { const bad = cs.filter(c => c.hit); console.log(`  ${k.padEnd(16)} rooms ${String(new Set(cs.map(c => c.seed + c.room)).size).padStart(3)}  shocks ${String(cs.length).padStart(4)}  hit ${String(bad.length).padStart(3)}  warning ${Math.min(...cs.map(c => c.warn))}-${Math.max(...cs.map(c => c.warn))} (mean ${(cs.reduce((a, c) => a + c.warn, 0) / cs.length).toFixed(0)}) frames, farthest refuge ${Math.max(...cs.map(c => c.far)).toFixed(0)} px  ${bad.slice(0, 8).map(c => `${c.seed}:${c.room}:${c.col}`).join(' ')}`); }
  process.exitCode = res.some(c => c.hit) ? 1 : 0;
}
if (isMainThread) main(); else serve(one);
