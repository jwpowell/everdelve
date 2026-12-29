// A whole run in the real build. The bot plays a seed to the end here in Node and its inputs are
// recorded; the built page (Everdelve.html in headless Chrome) is then fed the same inputs through its
// own step function, and must arrive at the same place: the final boss dead and the victory screen up.
// The whole simulation state is compared after every single step, to the last bit (tools/statehash.ts), so a page that
// strays and happens to end in the same place does not pass; the first frame that differs is named, with its values.
// The inputs are also replayed here in Node first: if that differs, it was the bot's look-ahead that touched the run.
// Before any of it, the source is searched for Math functions whose last digit is the engine's own choice (src/core/trig.ts).
// Screenshots are taken along the way (out/run-SEED-NN.png), fights included.
//   node run.mjs tools/fullrun.ts [SEED ...] [--shots=10] [--size=1280x720]
import { generateWorld } from '../src/gen/worldgen';
import { newRun, stepRun } from '../src/sim/run';
import { autoplay } from '../src/bot/autoplay';
import { withPage, sleep } from './shot';
import { makeStateHash, listDiff } from './statehash';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';

const args = process.argv.slice(2);
const flag = (k: string, d: string) => (args.find(a => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).slice(k.length + 3);
const seeds = args.filter(a => !a.startsWith('--'));
if (!seeds.length) seeds.push('EVERDELVE');
const nShots = +flag('shots', '10');
const [W, H] = flag('size', '1280x720').split('x').map(Number);
mkdirSync('out', { recursive: true });
let failed = 0;
for (const dir of ['src/core', 'src/sim', 'src/gen']) for (const file of readdirSync(dir)) if (file.endsWith('.ts')) readFileSync(`${dir}/${file}`, 'utf8').split('\n').forEach((line, i) => {
  const m = /\bMath\.(a?(sin|cos|tan)h?|atan2|hypot|pow|exp|expm1|log|log2|log10|log1p|cbrt|random)\b/.exec(line.replace(/\/\/.*/, ''));
  if (m) { failed++; console.log(`${dir}/${file}:${i + 1}: ${m[0]} differs between engines (or runs): use src/core/trig.ts`); }
});
const S = makeStateHash();
const listed = (d: string[]) => `${d.length} values differ:\n` + d.slice(0, 12).map(x => '    ' + x).join('\n');

for (const seed of seeds) {
  const world = generateWorld(seed), worldHash = S.world(world);
  const run = newRun(world), first = S.run(run);
  const rec: number[] = [], hashes: number[] = [];
  const fightFrames: number[] = [];
  const res = autoplay(run, undefined, { onFrame: (g, inp) => { rec.push(inp); hashes.push(S.run(g)); if (g.fight.state === 2 && g.frame % 240 === 0) fightFrames.push(rec.length); } });
  const sig = [run.frame, Math.round(run.player.x), Math.round(run.player.y), run.player.hp, run.cores, run.over];
  console.log(`${seed}: bot ${res.ok ? 'won' : 'FAILED (' + res.fail + ')'} in ${(res.frames / 3600).toFixed(1)} min, ${rec.length} inputs, hurt ${res.hurt}`);
  if (!res.ok) { failed++; continue; }
  /** The same inputs from the start, with nothing else going on. */
  const replay = (n: number) => { const r = newRun(generateWorld(seed)); for (let i = 0; i < n; i++) stepRun(r, rec[i]); return r; };
  {
    const r = newRun(generateWorld(seed));
    const at = rec.findIndex((inp, i) => { stepRun(r, inp); return S.run(r) !== hashes[i]; });
    if (at >= 0 || S.world(world) !== worldHash) { console.log(`${seed}: the bot's own run is not what its inputs give: ${at < 0 ? 'the world was changed' : 'first at input ' + (at + 1)}`); failed++; continue; }
  }
  // where to take pictures: evenly through the run, preferring moments inside fights
  const marks = new Set<number>();
  for (let i = 1; i <= nShots; i++) {
    const at = Math.floor((rec.length * i) / (nShots + 1));
    const near = fightFrames.find(f => Math.abs(f - at) < rec.length / (nShots + 1) / 2);
    marks.add(near ?? at);
  }
  const ok = await withPage(W, H, '-', async (page, errors) => {
    await page.evaluate(`(() => { localStorage.clear(); const g = window.everdelve; g.manual = true; g.debug.start(${JSON.stringify(seed)}); })()`);
    // (compared after each step and everything the page does with it, and again before the next: drawing happens in between)
    await page.evaluate(`window.__state = (${makeStateHash.toString()})(); window.__feed = (inputs, want, before) => {
      const g = window.everdelve, S = window.__state;
      if (S.run(g.run) !== before) return { at: -1, list: S.list(g.run) };
      for (let i = 0; i < inputs.length; i++) { g.tick(inputs[i]); g.hud.step(); if (S.run(g.run) !== want[i]) return { at: i, list: S.list(g.run) }; }
      return null;
    };`);
    const sameWorld = await page.evaluate('window.__state.world(window.everdelve.run.world)') === worldHash;
    if (!sameWorld) console.log(`${seed}: page DIVERGED: it makes a different world from this seed; page | Node, ${listed(listDiff(await page.evaluate('window.__state.listWorld(window.everdelve.run.world)') as Record<string, string>, S.listWorld(world)))}`);
    let pos = 0, n = 0;
    const cuts = [...marks].sort((a, b) => a - b);
    cuts.push(rec.length);
    for (const cut of cuts) {
      while (pos < cut) {
        const chunk = rec.slice(pos, Math.min(cut, pos + 4000));
        const bad = await page.evaluate(`window.__feed(${JSON.stringify(chunk)}, ${JSON.stringify(hashes.slice(pos, pos + chunk.length))}, ${pos ? hashes[pos - 1] : first})`) as { at: number; list: Record<string, string> } | null;
        if (bad) {
          const at = pos + bad.at + 1, r = replay(at);
          console.log(`${seed}: page DIVERGED ${bad.at < 0 ? `between steps, after frame ${at} (drawing, or the page's own loop)` : `at frame ${at}`} of ${rec.length}, room ${r.roomId} (${r.room.role}), input ${rec[at - 1]}; page | Node, ${listed(listDiff(bad.list, S.list(r)))}`);
          return false;
        }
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
    console.log(`${seed}: page ${same ? 'matches the bot in every value of every frame' : 'DIVERGED: page ' + JSON.stringify(got) + ' bot ' + JSON.stringify(sig)}; over=${got[5]}; screen after: ${top}; ${n} screenshots; page errors: ${errors.length}`);
    return same && sameWorld && got[5] === 2 && errors.length === 0;
  });
  if (!ok) failed++;
}
console.log(failed ? `${failed} FAILED (${seeds.length} seeds)` : `all ${seeds.length} runs finished in the real build`);
process.exitCode = failed ? 1 : 0;
