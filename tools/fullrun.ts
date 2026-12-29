// A whole run in the real build. The bot plays a seed to the end here in Node and its inputs are
// recorded; the built page (Everdelve.html in headless Chrome) is then fed the same inputs through its
// own step function, and must arrive at the same place: the final boss dead and the victory screen up.
// Screenshots are taken along the way (out/run-SEED-NN.png), fights included.
//   node run.mjs tools/fullrun.ts [SEED ...] [--shots=10] [--size=1280x720]
import { generateWorld } from '../src/gen/worldgen';
import { newRun } from '../src/sim/run';
import { autoplay } from '../src/bot/autoplay';
import { withPage, sleep } from './shot';
import { mkdirSync } from 'node:fs';

const args = process.argv.slice(2);
const flag = (k: string, d: string) => (args.find(a => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).slice(k.length + 3);
const seeds = args.filter(a => !a.startsWith('--'));
if (!seeds.length) seeds.push('EVERDELVE');
const nShots = +flag('shots', '10');
const [W, H] = flag('size', '1280x720').split('x').map(Number);
mkdirSync('out', { recursive: true });
let failed = 0;

for (const seed of seeds) {
  const run = newRun(generateWorld(seed));
  const rec: number[] = [];
  const fightFrames: number[] = [];
  const res = autoplay(run, undefined, { onFrame: (g, inp) => { rec.push(inp); if (g.fight.state === 2 && g.frame % 240 === 0) fightFrames.push(rec.length); } });
  const sig = [run.frame, Math.round(run.player.x), Math.round(run.player.y), run.player.hp, run.cores, run.over];
  console.log(`${seed}: bot ${res.ok ? 'won' : 'FAILED (' + res.fail + ')'} in ${(res.frames / 3600).toFixed(1)} min, ${rec.length} inputs, hurt ${res.hurt}`);
  if (!res.ok) { failed++; continue; }
  // where to take pictures: evenly through the run, preferring moments inside fights
  const marks = new Set<number>();
  for (let i = 1; i <= nShots; i++) {
    const at = Math.floor((rec.length * i) / (nShots + 1));
    const near = fightFrames.find(f => Math.abs(f - at) < rec.length / (nShots + 1) / 2);
    marks.add(near ?? at);
  }
  const ok = await withPage(W, H, '-', async (page, errors) => {
    await page.evaluate(`(() => { localStorage.clear(); const g = window.everdelve; g.manual = true; g.debug.start(${JSON.stringify(seed)}); })()`);
    let pos = 0, n = 0;
    const cuts = [...marks].sort((a, b) => a - b);
    cuts.push(rec.length);
    for (const cut of cuts) {
      while (pos < cut) {
        const chunk = rec.slice(pos, Math.min(cut, pos + 4000));
        await page.evaluate(`(() => { const g = window.everdelve; for (const i of ${JSON.stringify(chunk)}) { g.tick(i); g.hud.step(); } })()`);
        pos += chunk.length;
      }
      if (cut < rec.length) { await sleep(120); await page.screenshot({ path: `out/run-${seed}-${String(++n).padStart(2, '0')}.png` }); }
    }
    const got = await page.evaluate(`(() => { const g = window.everdelve, r = g.run; return [r.frame, Math.round(r.player.x), Math.round(r.player.y), r.player.hp, r.cores, r.over]; })()`) as number[];
    const same = JSON.stringify(got) === JSON.stringify(sig);
    // hand the page back to its own loop: the victory screen should follow by itself
    await page.evaluate(`(() => { const g = window.everdelve; g.manual = false; for (let i = 0; i < 200; i++) g.step(); })()`);
    await sleep(300);
    const top = await page.evaluate(`(() => { const t = window.everdelve.top(); return t ? t.constructor.name + ':' + (t.won ?? t.kind ?? t.result ?? '') : 'none'; })()`) as string;
    await page.screenshot({ path: `out/run-${seed}-end.png` });
    console.log(`${seed}: page ${same ? 'matches the bot frame for frame' : 'DIVERGED: page ' + JSON.stringify(got) + ' bot ' + JSON.stringify(sig)}; over=${got[5]}; screen after: ${top}; ${n} screenshots; page errors: ${errors.length}`);
    return same && got[5] === 2 && errors.length === 0;
  });
  if (!ok) failed++;
}
console.log(failed ? `${failed} of ${seeds.length} FAILED` : `all ${seeds.length} runs finished in the real build`);
process.exitCode = failed ? 1 : 0;
