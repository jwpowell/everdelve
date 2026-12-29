// Frame pacing of the real build in real play. The bot plays a seed in Node; the built page is fast-forwarded to
// three moments of that run (exploring, a warden fight, the last fight) and from each one the page's own loop takes
// over on real animation frames, fed the bot's inputs, for a stretch. Gaps between animation frames are recorded.
// The page must still agree with the bot afterwards (the real loop is as deterministic as the stepped one).
// With --audio a real key is pressed first, which starts the sound engine, so the stretches are
// measured with it playing (without, the page never unlocks it).
//   node run.mjs tools/pagefps.ts [SEED] [--gpu] [--audio] [--size=1920x1080] [--secs=20]
import { generateWorld } from '../src/gen/worldgen';
import { newRun } from '../src/sim/run';
import { autoplay } from '../src/bot/autoplay';
import { gameUrl, sleep } from './shot';
import puppeteer from 'puppeteer-core';
import { resolve } from 'node:path';
import { rmSync } from 'node:fs';

const args = process.argv.slice(2);
const flag = (k: string, d: string) => (args.find(a => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).slice(k.length + 3);
const seed = args.find(a => !a.startsWith('--')) ?? 'P3';
const [W, H] = flag('size', '1920x1080').split('x').map(Number);
const N = Math.round(+flag('secs', '20') * 60);
const gpu = args.includes('--gpu'), audio = args.includes('--audio');

const run = newRun(generateWorld(seed));
const rec: number[] = [], sigs: string[] = [];
let boss0 = -1, last0 = -1;
const sg = (g: typeof run) => `${g.frame}:${g.roomId}:${g.player.x.toFixed(2)},${g.player.y.toFixed(2)}:${g.player.hp}`;
const res = autoplay(run, undefined, { onFrame: (g, inp) => {
  rec.push(inp); sigs.push(sg(g));
  if (g.fight.state === 2 && g.room.boss >= 0) { if (boss0 < 0) boss0 = rec.length; if (g.roomId === g.world.finalRoom && last0 < 0) last0 = rec.length; }
} });
if (!res.ok) { console.log(`${seed}: the bot did not finish (${res.fail})`); process.exit(1); }
const windows: [string, number][] = [['exploring', 300], ['warden fight', boss0 + 60], ['last fight', last0 + 60]];

const profile = resolve('.cache', `chrome-fps-${process.pid}`);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, userDataDir: profile,
  args: ['--no-sandbox', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--allow-file-access-from-files', `--window-size=${W},${H}`, ...(gpu ? ['--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist'] : [])] });
let bad = 0;
try {
  const page = await browser.newPage();
  const errors: string[] = [];
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(gameUrl('-'));
  await sleep(500);
  if (audio) { await page.keyboard.press('KeyQ'); await sleep(500); } // (a key bound to nothing: the game's own unlock path)
  await page.evaluate(`(() => { localStorage.clear(); const g = window.everdelve; g.manual = true; g.debug.start(${JSON.stringify(seed)}); })()`);
  let pos = 0;
  console.log(`${seed} at ${W}x${H}, ${gpu ? 'GPU' : 'software'} raster, ${audio ? 'sound on' : 'no sound'}, ${N} frames per stretch`);
  for (const [name, at] of windows) {
    // (the fast-forward runs with the engine unplugged, so that minutes of events do not all land on it at once)
    if (audio) await page.evaluate(`(() => { const g = window.everdelve; window.__eng = g.audio; const no = () => {}; g.audio = { unlock: no, setVolumes: no, setScene: no, events: no, ui: no, tick: no, suspend: no, resume: no }; })()`);
    while (pos < at) {
      const chunk = rec.slice(pos, Math.min(at, pos + 4000));
      await page.evaluate(`(() => { const g = window.everdelve; for (const i of ${JSON.stringify(chunk)}) { g.tick(i); g.hud.step(); } })()`);
      pos += chunk.length;
    }
    if (audio) await page.evaluate(`(() => { const g = window.everdelve, a = window.__eng; g.setAudio(a); a.peakVoices = 0; window.__c0 = [performance.now(), a.ctx.currentTime]; })()`);
    const feed = rec.slice(pos, pos + N);
    // the page's own loop now: one recorded input per simulation step, however the loop paces them
    await page.evaluate(`(() => { const g = window.everdelve, feed = ${JSON.stringify(feed)}; let i = 0;
      const real = g.input.word; g.input.word = () => feed[i++] ?? 0;
      const gaps = []; let last = 0;
      window.__fps = new Promise(done => { const probe = t => { if (last) gaps.push(t - last); last = t;
        if (g.top()) g.pop(); // an ability card would hold the game: the bot does not read
        if (i >= feed.length) { g.manual = true; g.input.word = real; done({ gaps, quality: g.renderer.quality, w: g.renderer.ctx.canvas.width, h: g.renderer.ctx.canvas.height }); } else requestAnimationFrame(probe); };
        g.last = performance.now(); g.acc = 0; g.manual = false; requestAnimationFrame(probe); }); })()`);
    const out = await page.evaluate('window.__fps') as { gaps: number[]; quality: number; w: number; h: number };
    pos += feed.length;
    const got = await page.evaluate(`(() => { const r = window.everdelve.run; return r.frame + ':' + r.roomId + ':' + r.player.x.toFixed(2) + ',' + r.player.y.toFixed(2) + ':' + r.player.hp; })()`) as string;
    const g = out.gaps.slice(5).sort((a, b) => a - b), avg = g.reduce((a, b) => a + b, 0) / g.length;
    const late = g.filter(x => x > 21).length, same = got === sigs[pos - 1];
    if (!same) bad++;
    let sound = '';
    if (audio) {
      const a = await page.evaluate(`(() => { const s = window.everdelve.audio.status, c = window.everdelve.audio.ctx; return { ...s, wall: (performance.now() - window.__c0[0]) / 1000, audio: c.currentTime - window.__c0[1] }; })()`) as { context: string; peakVoices: number; wall: number; audio: number };
      if (a.context !== 'running' || !a.peakVoices) bad++;
      sound = `; sound ${a.context}, most voices ${a.peakVoices}, ${a.audio.toFixed(1)} s of audio in ${a.wall.toFixed(1)} s`;
    }
    console.log(`  ${name.padEnd(13)} gap avg ${avg.toFixed(2)} ms, median ${g[g.length >> 1].toFixed(2)}, P99 ${g[Math.floor(g.length * 0.99)].toFixed(1)}, worst ${g[g.length - 1].toFixed(1)}; late (>21 ms) ${late} of ${g.length}; canvas ${out.w}x${out.h} quality ${out.quality}; ${same ? 'page agrees with the bot' : 'PAGE DIVERGED ' + got + ' vs ' + sigs[pos - 1]}${sound}`);
  }
  if (errors.length) { bad++; console.log('page errors:', errors.slice(0, 3)); }
} finally { await browser.close(); rmSync(profile, { recursive: true, force: true }); }
process.exitCode = bad ? 1 : 0;
