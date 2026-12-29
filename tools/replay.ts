// Replay a recorded input list (out/SEED.inputs.json) and then keep stepping with given inputs, logging loudly.
//   node run.mjs tools/replay.ts SEED [extraInput] [extraFrames]
import fs from 'node:fs';
import { generateWorld } from '../src/gen/worldgen';
import { newRun, stepRun, cloneRun } from '../src/sim/run';
const seed = process.argv[2];
const inputs: number[] = JSON.parse(fs.readFileSync(`out/${seed}.inputs.json`, 'utf8'));
const run = newRun(generateWorld(seed));
for (const i of inputs) stepRun(run, i);
const p = run.player;
console.log(`replayed ${inputs.length} frames: f${run.frame} room ${run.roomId} p=${p.x.toFixed(1)},${p.y.toFixed(1)} v=${p.vx.toFixed(2)},${p.vy.toFixed(2)} hp=${p.hp} abil=${p.abil.toString(2)} ram=${p.ram} weapon=${run.weapon} mods=${run.mods}`);
console.log(`ps=${run.ps.length} es=${run.es.length} hz=${run.hz.length} drops=${run.drops.length} foes=${run.foes.length} echoQ=${run.echoQ.length} burstN=${run.burstN}`);
console.log('es', JSON.stringify(run.es));
const extra = +(process.argv[3] ?? inputs[inputs.length - 1]), nx = +(process.argv[4] ?? 30);
(globalThis as any).STEPDBG = 1;
for (let k = 0; k < nx; k++) {
  console.log(`step ${k} inp=${extra}`);
  const g = cloneRun(run);
  console.log('  cloned');
  stepRun(g, extra);
  console.log('  clone stepped');
  stepRun(run, extra);
  console.log(`  ok f${run.frame} p=${p.x.toFixed(1)},${p.y.toFixed(1)} ps=${run.ps.length} es=${run.es.length} hz=${run.hz.length}`);
}
{
  const { fightInput, newFightBot } = await import('../src/bot/fighter');
  const run2 = newRun(generateWorld(seed));
  for (const i of inputs) stepRun(run2, i);
  console.log('calling fightInput(44)');
  (globalThis as any).FIGHTDBG = 1;
  const inp = fightInput(run2, newFightBot(), 44);
  console.log('fightInput ->', inp);
}
