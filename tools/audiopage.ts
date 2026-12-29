// The sound engine inside the built page (Everdelve.html, headless Chrome, muted), under the browser's
// ordinary autoplay rule: no sound until a real key press, then the scene follows the game, voices
// stay under their ceiling, pausing ducks and muffles, switching away suspends, and nothing the engine
// does moves the simulation (the page is fed the bot's inputs and must agree with the bot).
//   node run.mjs tools/audiopage.ts [SEED]        (run `node build.mjs` first)
import { generateWorld } from '../src/gen/worldgen';
import { newRun } from '../src/sim/run';
import { autoplay } from '../src/bot/autoplay';
import { MAX_VOICES } from '../src/audio/audio';
import { gameUrl, sleep } from './shot';
import puppeteer, { type CDPSession, type Page } from 'puppeteer-core';
import { resolve } from 'node:path';
import { rmSync } from 'node:fs';

const seed = process.argv[2] ?? 'P3';
let failed = 0, passed = 0;
function check(ok: unknown, what: string, detail = ''): void {
  if (ok) { passed++; console.log('  ok    ' + what + (detail ? '   ' + detail : '')); }
  else { failed++; console.log('  FAIL  ' + what + (detail ? '   ' + detail : '')); }
}

// the bot's run, to feed the page: it goes exploring at first, and meets a warden later
const run = newRun(generateWorld(seed));
const rec: number[] = [], sigs: string[] = [];
let boss0 = -1;
const sg = (g: typeof run) => `${g.frame}:${g.roomId}:${g.player.x.toFixed(2)},${g.player.y.toFixed(2)}:${g.player.hp}`;
const res = autoplay(run, undefined, { onFrame: (g, inp) => { rec.push(inp); sigs.push(sg(g)); if (boss0 < 0 && g.fight.state === 2 && g.room.boss >= 0) boss0 = rec.length; } });
if (!res.ok) { console.log(`${seed}: the bot did not finish (${res.fail})`); process.exit(1); }

const profile = resolve('.cache', `chrome-audio-${process.pid}`);
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, userDataDir: profile,
  args: ['--no-sandbox', '--mute-audio', '--autoplay-policy=document-user-activation-required', '--hide-scrollbars', '--no-first-run', '--allow-file-access-from-files', '--window-size=1280,720'] });
const errors: string[] = [];

interface Status { context: string; scene: string | null; voices: number; peakVoices: number; musicGain: number; musicCutoff: number; }
interface Tab { page: Page; ev: <T>(js: string) => Promise<T>; status: () => Promise<Status>; made: () => Promise<string[]>; key: (code: string) => Promise<void>; }

/** A fresh visit. Everything is evaluated through CDP with no user gesture behind it: puppeteer's own evaluate() counts as one, and would unlock the sound by itself. */
async function open(): Promise<Tab> {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  // note every AudioContext the page ever makes, whoever makes it
  await page.evaluateOnNewDocument(`(() => { window.__ctx = []; const AC = window.AudioContext; window.AudioContext = class extends AC { constructor(o) { super(o); window.__ctx.push(this); } }; })()`);
  await page.goto(gameUrl('-'));
  await sleep(600);
  const cdp: CDPSession = await page.createCDPSession();
  const ev = async <T>(js: string) => {
    const r = await cdp.send('Runtime.evaluate', { expression: js, returnByValue: true, awaitPromise: true, userGesture: false });
    if (r.exceptionDetails) throw new Error('in the page: ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
    return r.result.value as T;
  };
  return {
    page, ev,
    status: () => ev<Status>('window.everdelve.audio.status'),
    made: () => ev<string[]>('window.__ctx.map(c => c.state)'),
    key: async code => { await page.keyboard.down(code as never); await sleep(40); await page.keyboard.up(code as never); await sleep(300); },
  };
}

/** Let the page's own loop play `n` recorded inputs from where it stands, watching the engine every animation frame. */
async function play(t: Tab, from: number, n: number) {
  await t.ev(`(() => { const g = window.everdelve, a = g.audio, feed = ${JSON.stringify(rec.slice(from, from + n))}; let i = 0;
    const meter = a.ctx.createAnalyser(); meter.fftSize = 2048; a.master.connect(meter); const buf = new Float32Array(meter.fftSize);
    const real = g.input.word; g.input.word = () => feed[i++] ?? 0;
    a.peakVoices = 0;
    const seen = { most: 0, frames: 0, sounding: 0, loudest: 0, scenes: [], t0: performance.now(), c0: a.ctx.currentTime };
    window.__play = new Promise(done => { const probe = () => {
      const s = a.status; seen.frames++; seen.most = Math.max(seen.most, s.voices); if (s.voices) seen.sounding++;
      if (seen.scenes.at(-1) !== s.scene) seen.scenes.push(s.scene);
      meter.getFloatTimeDomainData(buf); seen.loudest = Math.max(seen.loudest, Math.hypot(...buf) / Math.sqrt(buf.length));
      if (g.top()) g.pop(); // an ability card would hold the game: the bot does not read
      if (i >= feed.length) { g.manual = true; g.input.word = real; a.master.disconnect(meter); done({ ...seen, peak: a.peakVoices, context: a.status.context, wall: (performance.now() - seen.t0) / 1000, audio: a.ctx.currentTime - seen.c0 }); }
      else requestAnimationFrame(probe); };
      g.last = performance.now(); g.acc = 0; g.manual = false; requestAnimationFrame(probe); }); })()`);
  const out = await t.ev<{ most: number; peak: number; frames: number; sounding: number; loudest: number; scenes: string[]; context: string; wall: number; audio: number }>('window.__play');
  const got = await t.ev<string>(`(() => { const r = window.everdelve.run; return r.frame + ':' + r.roomId + ':' + r.player.x.toFixed(2) + ',' + r.player.y.toFixed(2) + ':' + r.player.hp; })()`);
  return { ...out, got, want: sigs[from + n - 1] };
}
function checkPlay(p: Awaited<ReturnType<typeof play>>, what: string): void {
  check(p.context === 'running' && p.audio > p.wall * 0.95, `${what}: the context keeps running`, `${p.audio.toFixed(2)} s of audio in ${p.wall.toFixed(2)} s`);
  check(p.most > 0 && p.peak > 0, `${what}: effects are sounding`, `voices live in ${p.sounding} of ${p.frames} frames`);
  check(p.most <= MAX_VOICES && p.peak <= MAX_VOICES, `${what}: never more than ${MAX_VOICES} voices`, `most seen at a frame ${p.most}, engine's own peak ${p.peak}`);
  check(p.loudest > 0.001, `${what}: sound comes out of the end of the chain`, `loudest 46 ms: ${(20 * Math.log10(p.loudest)).toFixed(1)} dBFS rms`);
  check(p.scenes.join() === 'play', `${what}: the scene stays 'play'`, p.scenes.join(' > '));
  check(p.got === p.want, `${what}: the page agrees with the bot (the sound does not touch the simulation)`, p.got === p.want ? '' : `${p.got} vs ${p.want}`);
}

try {
  console.log('before a key');
  const t = await open();
  check(!await t.ev<boolean>('navigator.userActivation.hasBeenActive'), 'the page has had no gesture yet (the test itself grants none)');
  const s0 = await t.status();
  check(s0.context === 'none' && (await t.made()).length === 0, 'no AudioContext exists before a key is pressed', JSON.stringify([s0.context, await t.made()]));
  check(s0.scene === 'title', 'the engine already knows the scene is the title', String(s0.scene));

  console.log('the first key');
  await t.key('ArrowDown');
  const s1 = await t.status();
  check(s1.context === 'running' && (await t.made()).join() === 'running', 'a real key press starts the one AudioContext', JSON.stringify([s1.context, await t.made()]));
  check(s1.scene === 'title', 'scene: title', String(s1.scene));

  console.log('a run');
  await t.ev(`(() => { const g = window.everdelve; g.manual = true; g.debug.start(${JSON.stringify(seed)}); })()`);
  check((await t.status()).scene === 'play', "scene: title > play");
  checkPlay(await play(t, 0, 600), 'exploring, 10 s');

  console.log('pause');
  await t.ev(`(() => { const g = window.everdelve; g.manual = false; })()`);
  await t.key('Escape'); await sleep(700);
  const p = await t.status();
  check(p.scene === 'pause', 'Esc: scene play > pause', String(p.scene));
  check(p.context === 'running' && Math.abs(p.musicGain - 0.5) < 0.05 && p.musicCutoff < 900, 'paused, the music is ducked and muffled', `gain ${p.musicGain.toFixed(2)}, low-pass ${p.musicCutoff.toFixed(0)} Hz`);
  await t.key('Escape'); await sleep(900);
  const q = await t.status();
  check(q.scene === 'play', 'Esc again: scene pause > play', String(q.scene));
  check(q.musicGain > 0.95 && q.musicCutoff > 15000, 'and the music comes back', `gain ${q.musicGain.toFixed(2)}, low-pass ${q.musicCutoff.toFixed(0)} Hz`);

  console.log('switching away');
  const hide = (h: boolean) => t.ev(`(() => { Object.defineProperty(document, 'hidden', { value: ${h}, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); })()`);
  await hide(true); await sleep(300);
  const h = await t.status();
  check(h.context === 'suspended' && h.scene === 'pause', 'hidden: the context is suspended and the game paused', `${h.context}, ${h.scene}`);
  await hide(false); await sleep(300);
  const b = await t.status();
  check(b.context === 'running' && b.scene === 'pause', 'back: the context runs again, still paused', `${b.context}, ${b.scene}`);
  await t.key('Escape');
  check((await t.status()).scene === 'play', 'and Esc returns to play');

  console.log("a warden's fight");
  await t.ev(`(() => { const g = window.everdelve; g.manual = true; g.debug.start(${JSON.stringify(seed)}); })()`);
  // fast-forward with the sound unplugged, so that minutes of events do not all land at once
  await t.ev(`(() => { const g = window.everdelve; window.__eng = g.audio; const no = () => {}; g.audio = { unlock: no, setVolumes: no, setScene: no, events: no, ui: no, tick: no, suspend: no, resume: no }; })()`);
  for (let pos = 0; pos < boss0; pos += 4000) await t.ev(`(() => { const g = window.everdelve; for (const i of ${JSON.stringify(rec.slice(pos, Math.min(boss0, pos + 4000)))}) { g.tick(i); g.hud.step(); } while (g.top()) g.pop(); })()`);
  await t.ev(`(() => { const g = window.everdelve; g.setAudio(window.__eng); })()`);
  checkPlay(await play(t, boss0, Math.min(600, rec.length - boss0)), 'fight, 10 s');
  await t.ev(`(() => { const g = window.everdelve; g.debug.hurt(99); g.last = performance.now(); g.acc = 0; g.manual = false; })()`); await sleep(300);
  check((await t.status()).scene === 'dead', 'dying: scene play > dead');
  await t.page.close();

  // some browsers only allow sound to start from inside the event itself, not from the game loop afterwards
  for (const [what, type, act] of [
    ['a key press', 'keydown', async (u: Tab) => { await u.key('ArrowDown'); }],
    ['a mouse click', 'mousedown', async (u: Tab) => { await u.page.mouse.click(640, 360); await sleep(300); }],
  ] as [string, string, (u: Tab) => Promise<void>][]) {
    console.log(`inside the event of ${what}`);
    const u = await open();
    // added after the game's own listeners, so it runs after them and before any later frame
    await u.ev(`window.addEventListener('${type}', () => { window.__during = window.__ctx.length; }, { once: true })`);
    await act(u);
    const during = await u.ev<number>('window.__during');
    check(during === 1, 'the AudioContext is made before the event is over', String(during));
    check((await u.status()).context === 'running', 'and it runs', (await u.status()).context);
    await u.page.close();
  }

  // a first press the browser does not count as a gesture must not leave the game silent for good
  for (const [what, first] of [
    ['Esc', async (u: Tab) => { await u.key('Escape'); }],
    ['a gamepad button', async (u: Tab) => {
      await u.ev(`(() => { window.__pad = { connected: true, index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; navigator.getGamepads = () => [window.__pad]; })()`);
      await sleep(100); await u.ev('window.__pad.buttons[13].pressed = true'); await sleep(80); await u.ev('window.__pad.buttons[13].pressed = false'); await sleep(200);
    }],
  ] as [string, (u: Tab) => Promise<void>][]) {
    console.log(`first press is ${what}`);
    const u = await open();
    await first(u);
    const before = (await u.status()).context;
    check(before !== 'running', 'the browser does not let that start the sound', before);
    await u.key('ArrowDown');
    const after = (await u.status()).context;
    check(after === 'running', 'and the next key press does', after);
    await u.page.close();
  }

  console.log('page errors');
  check(errors.length === 0, 'no page or console errors', errors.slice(0, 3).join(' | '));
} catch (e) {
  failed++;
  console.log('  FAIL  the check itself broke: ' + (e instanceof Error ? e.stack : String(e)));
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
