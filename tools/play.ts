// The bot plays whole runs, title to victory.
//   node run.mjs tools/play.ts N [prefix] [--trace=SEED]
import { generateWorld } from '../src/gen/worldgen';
import { newRun } from '../src/sim/run';
import { autoplay, PlayResult } from '../src/bot/autoplay';
import { runPool, serve, isMainThread } from './pool';

function one(seed: string): PlayResult & { seed: string; ms: number } {
  const t0 = Date.now();
  const run = newRun(generateWorld(seed));
  const r = autoplay(run);
  return { ...r, seed, ms: Date.now() - t0 };
}
async function main() {
  const args = process.argv.slice(2);
  const tr = args.find(a => a.startsWith('--trace='));
  if (tr) {
    const seed = tr.slice(8);
    const run = newRun(generateWorld(seed));
    let lastRoom = -1, lastMode = '', hp = run.player.hp;
    const rec: number[] = [];
    const mbs = () => `${(process.memoryUsage().heapUsed / 1048576).toFixed(0)}MB`;
    const r = autoplay(run, undefined, { onPlan: (g, what, ok, states, frames) => { if (states > 200000 || !ok || frames === 0) console.log(`  plan f${g.frame} room ${g.roomId} ${what} ok=${ok} states=${states} frames=${frames} heap=${mbs()} at ${g.player.x.toFixed(1)},${g.player.y.toFixed(1)}`); }, onFrame: (g, _inp, mode) => {
      rec.push(_inp);
      if (process.env.REC && g.frame === +process.env.REC) { const fs = (globalThis as any).process.getBuiltinModule('node:fs'); fs.writeFileSync(`out/${seed}.inputs.json`, JSON.stringify(rec)); }
      if (process.env.FROM && g.frame >= +process.env.FROM) console.log(`   f${g.frame} ${mode} inp=${_inp} p=${g.player.x.toFixed(1)},${g.player.y.toFixed(1)} hp=${g.player.hp} ps=${g.ps.length} es=${g.es.length} hz=${g.hz.length} foes=${g.foes.map(f => `${g.world.bestiary[f.type].name}@${f.x.toFixed(0)},${f.y.toFixed(0)}:${f.hp.toFixed(1)}`).join(' ')} heap=${mbs()}`);
      if (g.frame % 600 === 0) console.log(`  f${g.frame} heap=${mbs()} ps=${g.ps.length} es=${g.es.length} hz=${g.hz.length} drops=${g.drops.length} foes=${g.foes.length}`);
      if (g.roomId !== lastRoom || mode !== lastMode || g.player.hp !== hp) { console.log(`f${g.frame} room ${g.roomId} ${g.room.role} ${mode} hp ${g.player.hp}/${g.player.maxHp} at ${g.player.x.toFixed(0)},${g.player.y.toFixed(0)} foes ${g.foes.length} cores ${g.cores} mods ${g.mods.length}`); lastRoom = g.roomId; lastMode = mode; hp = g.player.hp; }
    } });
    console.log(JSON.stringify(r));
    return;
  }
  const pos = args.filter(a => !a.startsWith('--'));
  const N = +(pos[0] ?? 10), prefix = pos[1] ?? 'P';
  const t0 = Date.now();
  const res = await runPool<string, ReturnType<typeof one>>(Array.from({ length: N }, (_, i) => prefix + i), {
    mb: 600,
    onCrash: (seed, why) => ({ ok: false, fail: `the bot's worker died: ${why}`, frames: 0, hp: 0, maxHp: 0, hurt: 0, rooms: 0, kills: 0, fights: 0, fightFrames: 0, skirmishFrames: 0, plans: 0, states: 0, cores: 0, mods: 0, lowHp: 0, stalls: 0, seed, ms: 0 }),
  });
  const won = res.filter(r => r.ok);
  const avg = (f: (r: PlayResult) => number, a = res) => (a.length ? a.reduce((s, r) => s + f(r), 0) / a.length : 0);
  console.log(`${N} runs in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${won.length} won, ${N - won.length} did not`);
  console.log(`  winning runs: ${(avg(r => r.frames, won) / 3600).toFixed(1)} min of play (min ${(Math.min(...won.map(r => r.frames)) / 3600).toFixed(1)}, max ${(Math.max(...won.map(r => r.frames)) / 3600).toFixed(1)}), ${(avg(r => r.fightFrames, won) / 3600).toFixed(1)} min in arenas and bosses, ${(avg(r => r.skirmishFrames, won) / 3600).toFixed(1)} min skirmishing`);
  console.log(`  hurt ${avg(r => r.hurt, won).toFixed(1)} per run, lowest health ${avg(r => r.lowHp, won).toFixed(1)}, kills ${avg(r => r.kills, won).toFixed(0)}, rooms ${avg(r => r.rooms, won).toFixed(0)}, mods held ${avg(r => r.mods, won).toFixed(1)}, cpu ${(avg(r => (r as unknown as { ms: number }).ms) / 1000).toFixed(0)} s per run`);
  const kinds = new Map<string, { n: number; ex: string }>();
  for (const r of res) if (!r.ok) { const k = r.fail.replace(/room \d+/g, 'room').replace(/at -?\d+,-?\d+/, '').replace(/\d+\/\d+/, 'n/m'); const e = kinds.get(k) ?? { n: 0, ex: r.seed + ': ' + r.fail }; e.n++; kinds.set(k, e); }
  for (const [k, v] of [...kinds].sort((a, b) => b[1].n - a[1].n).slice(0, 25)) console.log(String(v.n).padStart(5), k, '  e.g.', v.ex);
}
if (isMainThread) main(); else serve(one);
