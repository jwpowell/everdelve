// Drives the real page (Everdelve.html in headless Chrome, real key events) through the whole shell
// and checks what it finds. Exits non-zero on any failed check or any error in the page.
//   node run.mjs tools/uicheck.ts [w] [h]
import type { Page } from 'puppeteer-core';
import { launch, openGame, sleep } from './shot';
import { resolve } from 'node:path';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { parseSeed, poolEq, STARTER_POOL, FULL_POOL } from '../src/core/pool';

const w = +(process.argv[2] ?? 1280), h = +(process.argv[3] ?? 720);
let failed = 0, passed = 0;
function check(ok: unknown, what: string, detail = '', always = false): void {
  if (ok) { passed++; console.log('  ok    ' + what + (always && detail ? '   ' + detail : '')); }
  else { failed++; console.log('  FAIL  ' + what + (detail ? '   ' + detail : '')); }
}
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

interface State { screen: string; seed: string | null; room: number; x: number; y: number; hp: number; frame: number; over: number; weapon: number; mods: number[]; abil: number; cores: number; marks: number; unlocked: number; }
let page: Page;
const ev = <T>(js: string) => page.evaluate(js) as Promise<T>;
const state = () => ev<State>('window.everdelve.debug.state()');
const screen = async () => (await state()).screen;
/** A real key press, then time for the game to take it. */
async function key(code: string, hold = 30): Promise<void> { await page.keyboard.down(code as never); await sleep(hold); await page.keyboard.up(code as never); await sleep(70); }
/** Wait until the top screen is the named one. */
async function until(name: string, ms = 4000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await screen() === name) return true; await sleep(40); }
  return false;
}
/** Walk the menu on the top screen to a row by its label using the arrow keys, then press Enter. */
async function choose(label: string, press = true): Promise<boolean> {
  const lab = `(i => typeof i.label === 'function' ? i.label() : i.label)`;
  for (let n = 0; n < 40; n++) {
    const cur = await ev<string>(`(() => { const m = window.everdelve.top().menu; return ${lab}(m.items[m.sel]); })()`);
    if (cur === label) { if (press) await key('Enter'); return true; }
    await key('ArrowDown');
  }
  return false;
}
/** A press of a button on the stand-in gamepad. */
async function pad(b: number, hold = 50): Promise<void> { await ev(`window.__pad.buttons[${b}].pressed = true`); await sleep(hold); await ev(`window.__pad.buttons[${b}].pressed = false`); await sleep(70); }
async function choosePad(label: string): Promise<boolean> {
  for (let n = 0; n < 40; n++) {
    const cur = await ev<string>(`(() => { const m = window.everdelve.top().menu, i = m.items[m.sel]; return typeof i.label === 'function' ? i.label() : i.label; })()`);
    if (cur === label) { await pad(0); return true; }
    await pad(13);
  }
  return false;
}
const stored = <T>(k: string) => ev<T | null>(`JSON.parse(localStorage.getItem('everdelve.v1.${k}') || 'null')`);
/** Everything about a world that a seed is supposed to decide, as one string. */
const FINGERPRINT = `(() => { const w = window.everdelve.run.world; return JSON.stringify([w.seed, w.abilities, w.startRoom, w.finalRoom, w.startWeapon, w.bosses.map(b => [b.name, b.title]),
  w.rooms.map(r => [r.id, r.cx, r.cy, r.cw, r.ch, r.biome, r.role, r.feature, r.boss, r.doors.map(d => [d.side, d.pos, d.to, d.kind]), r.pickups.map(p => [p.kind, p.id, p.x, p.y]), r.gate ? [r.gate.id, r.gate.spec.fam, r.gate.req] : 0]),
  w.route.map(s => [s.kind, s.room, s.ability, s.gate])]); })()`;

const { browser, profile } = await launch(w, h, { profile: `uicheck-${process.pid}` });
const errors: string[] = [];
try {
  page = await openGame(browser, w, h, '', errors);
  // keep a note of what the game asks of the sound engine, and let the real engine still do it
  await ev(`(() => { const a = window.everdelve.audio, log = a.log = [];
    for (const [name, note] of [['unlock', () => 'unlock'], ['setVolumes', (m, s, mu) => 'vol ' + m + ' ' + s + ' ' + mu], ['setScene', s => 'scene ' + s.mode + ' ' + s.biome], ['ui', k => 'ui ' + k], ['suspend', () => 'suspend'], ['resume', () => 'resume']]) {
      const real = a[name].bind(a); a[name] = (...x) => { log.push(note(...x)); real(...x); };
    } })()`);

  console.log('title');
  check(await screen() === 'title', 'the game opens on the title screen');
  check(await ev<boolean>(`window.everdelve.top().menu.items.every(i => i.label !== 'Continue')`), 'no "Continue" without a saved run');

  console.log('new run');
  // the same "random" world every time this check runs, so a failure can be looked at again
  await ev(`(() => { window.__rnd = [Math.random, Date.now]; Math.random = () => 0.4242; Date.now = () => 1750000000000; })()`);
  await choose('New run');
  check(await until('play'), 'New run starts a run');
  await ev(`(() => { [Math.random, Date.now] = window.__rnd; })()`);
  const s0 = await state();
  const seed = s0.seed ?? '';
  check(poolEq(parseSeed(seed).pool, STARTER_POOL) && !poolEq(STARTER_POOL, FULL_POOL), 'a new run\'s seed carries the player\'s pool (the starting pool)', seed);
  check(await ev<boolean>(`window.everdelve.audio.log.includes('unlock')`), 'sound is unlocked by the first key press');
  check(await ev<boolean>(`window.everdelve.audio.log.some(l => l.startsWith('scene play'))`), 'the sound scene follows the game into play');
  const fp0 = await ev<string>(FINGERPRINT);
  check((await stored<{ seed: string }>('save'))?.seed === seed, 'a run is saved as soon as it starts');

  console.log('playing');
  await page.keyboard.down('ArrowRight'); await sleep(700); await page.keyboard.up('ArrowRight');
  await key('Space', 120); await sleep(400);
  const s1 = await state();
  check(s1.frame > s0.frame + 40, 'the simulation runs', `${s0.frame} -> ${s1.frame}`);
  check(Math.abs(s1.x - s0.x) > 8, 'holding right moves the player', `x ${s0.x} -> ${s1.x}`);
  const hud = await ev<{ avg: number; max: number; n: number }>('window.everdelve.debug.uiCost()');
  check(hud.n > 20 && hud.avg < 4, 'the HUD is drawn every frame and is cheap', `issuing the drawing: avg ${hud.avg.toFixed(3)} ms, worst ${hud.max.toFixed(3)} ms over ${hud.n} frames`, true);

  console.log('sound port');
  await ev(`(() => {
    const g = window.everdelve; window.__silent = g.audio;
    const c = window.__snd = { unlock: 0, vol: null, scenes: [], events: 0, ticks: 0, ui: [], f0: g.run.frame, r0: g.frames, pos: null };
    g.setAudio({ unlock() { c.unlock++; }, setVolumes(a, b, m) { c.vol = [a, b, m]; }, setScene(s) { c.scenes.push(s); }, events(e, x, y) { c.events++; c.pos = [x, y]; }, ui(k) { c.ui.push(k); }, tick() { c.ticks++; }, suspend() {}, resume() {} });
  })()`);
  await sleep(600);
  const snd = await ev<{ unlock: number; vol: number[]; scene: { mode: string; biome: string; fight: number; lowHealth: boolean; seed: number }; events: number; sim: number; ticks: number; frames: number; pos: number[]; px: number; set: number[] }>(`(() => {
    const g = window.everdelve, c = window.__snd, s = g.settings;
    return { unlock: c.unlock, vol: c.vol, scene: c.scenes[0], events: c.events, sim: g.run.frame - c.f0, ticks: c.ticks, frames: g.frames - c.r0, pos: c.pos, px: g.run.player.x, set: [s.master, s.sfx, s.music] };
  })()`);
  check(snd.unlock === 1 && eq(snd.vol, snd.set), 'an engine plugged in late is unlocked and given the volumes at once', JSON.stringify([snd.unlock, snd.vol]));
  check(snd.scene?.mode === 'play' && typeof snd.scene.biome === 'string' && snd.scene.fight === 0 && snd.scene.lowHealth === false && snd.scene.seed > 0, 'and the scene as it stands', JSON.stringify(snd.scene));
  check(snd.sim > 20 && Math.abs(snd.events - snd.sim) <= 1 && Math.abs(snd.pos[0] - snd.px) < 8, 'it hears the events of every simulated frame, with where the player is', `${snd.events} calls in ${snd.sim} frames`);
  check(Math.abs(snd.ticks - snd.frames) <= 1, 'and gets one tick per drawn frame', `${snd.ticks} ticks in ${snd.frames} frames`);
  await ev(`window.everdelve.debug.setHp(2)`); await sleep(120);
  check(await ev<boolean>(`window.__snd.scenes.at(-1).lowHealth === true`), 'low health changes the scene');
  await ev(`(() => { const g = window.everdelve; g.debug.setHp(6); g.setAudio(window.__silent); })()`);

  console.log('pause');
  await key('Escape');
  check(await until('pause'), 'Esc pauses');
  const p1 = await state(); await sleep(300); const p2 = await state();
  check(p1.frame === p2.frame, 'nothing moves while paused');
  check(await ev<boolean>(`window.everdelve.audio.log.some(l => l.startsWith('scene pause'))`), 'the sound scene knows the game is paused');

  console.log('settings');
  await choose('Settings');
  check(await until('settings'), 'Settings opens from pause');
  const vol0 = await ev<number>('window.everdelve.settings.master');
  await key('ArrowLeft');
  const vol1 = await ev<number>('window.everdelve.settings.master');
  check(Math.abs(vol0 - vol1 - 0.1) < 1e-6, 'left turns the volume down', `${vol0} -> ${vol1}`);
  check(Math.abs(((await stored<{ master: number }>('settings'))?.master ?? -1) - vol1) < 1e-6, 'the setting is kept');
  check(await ev<boolean>(`window.everdelve.audio.log.some(l => l.startsWith('vol ${vol1} '))`), 'the sound engine is told the new volume');

  console.log('rebinding');
  await choose('Keyboard');
  check(await until('bindKeys'), 'the keyboard bindings open');
  for (let i = 0; i < 4; i++) await key('ArrowDown'); // Move left -> Jump
  await key('Enter'); await key('KeyH');
  const keys1 = await ev<Record<string, string[]>>('window.everdelve.input.keys');
  check(keys1.jump[0] === 'KeyH', 'Jump is rebound to H', JSON.stringify(keys1.jump));
  check(eq((await stored<{ keys: Record<string, string[]> }>('settings'))?.keys.jump, keys1.jump), 'the binding is kept');
  // a key already in use: the two actions swap
  await key('ArrowDown'); await key('Enter'); await key('KeyH'); // Fire <- H
  const keys2 = await ev<Record<string, string[]>>('window.everdelve.input.keys');
  check(keys2.fire[0] === 'KeyH' && keys2.jump[0] === 'KeyX', 'binding a key that is in use swaps the two', `fire ${keys2.fire} jump ${keys2.jump}`);
  await key('ArrowUp'); await key('Enter'); await key('KeyH'); // and back: Jump <- H, Fire <- X
  const keys3 = await ev<Record<string, string[]>>('window.everdelve.input.keys');
  check(keys3.jump[0] === 'KeyH' && keys3.fire[0] === 'KeyX', 'and swaps back', `fire ${keys3.fire} jump ${keys3.jump}`);
  await key('Enter'); await key('Escape'); // start to rebind, then call it off
  check(eq(await ev('window.everdelve.input.keys'), keys3) && await screen() === 'bindKeys', 'Esc calls a rebind off and changes nothing');
  await key('Escape'); check(await until('settings'), 'Esc goes back to settings');
  await key('Escape'); check(await until('pause'), 'and back to pause');
  await key('Escape'); check(await until('play'), 'and back to the game');
  await sleep(500); // settle on the ground
  const j0 = await state();
  await page.keyboard.down('KeyH'); await sleep(130); const j1 = await state(); await page.keyboard.up('KeyH');
  check(j1.y < j0.y - 2, 'H now jumps', `y ${j0.y.toFixed(1)} -> ${j1.y.toFixed(1)}`);
  await sleep(700);
  const j2 = await state();
  await page.keyboard.down('Space'); await sleep(130); const j3 = await state(); await page.keyboard.up('Space');
  check(Math.abs(j3.y - j2.y) < 0.01, 'and Space no longer does', `y ${j2.y.toFixed(1)} -> ${j3.y.toFixed(1)}`);
  await sleep(300);

  console.log('note');
  await ev(`(() => { const g = window.everdelve; g.debug.grant(2); g.debug.loadout(3, [1, 6]); g.debug.setHp(4); g.debug.cores(1); })()`);
  await key('KeyN');
  check(await until('note'), 'N opens the note box and pauses');
  check(await ev<boolean>(`document.getElementById('note').style.display === 'block' && document.activeElement === document.getElementById('noteText')`), 'the note box has the keyboard');
  const n0 = await state();
  await page.keyboard.type('gap here is unreadable, m n g x', { delay: 8 });
  await sleep(100);
  check((await state()).frame === n0.frame && await screen() === 'note', 'typing a note (with game keys in it) moves nothing');
  await page.keyboard.press('Enter'); await sleep(150);
  check(await until('play'), 'Enter keeps the note and returns to the game');
  const notes = await stored<Record<string, unknown>[]>('notes') ?? [];
  const note = notes[notes.length - 1] ?? {};
  const want = await ev<Record<string, unknown>>(`(() => { const g = window.everdelve, r = g.run.room; return { seed: g.run.world.seed, room: r.id, role: r.role, weapon: g.run.weapon, mods: g.run.mods, hp: g.run.player.hp }; })()`);
  check(notes.length === 1 && note.text === 'gap here is unreadable, m n g x', 'the note is kept, word for word', JSON.stringify(note.text));
  check(note.seed === seed && note.room === want.room && note.role === want.role, 'with the seed and the room', JSON.stringify([note.seed, note.room, note.role]));
  check(typeof note.biome === 'string' && typeof note.x === 'number' && typeof note.y === 'number' && typeof note.time === 'string' && note.frame === n0.frame, 'with the biome, the place and the time', JSON.stringify([note.biome, note.x, note.y, note.time, note.frame]));
  check(note.hp === 4 && Array.isArray(note.abilities) && (note.abilities as unknown[]).length === 2 && note.weapon === 'Clod' && eq(note.mods, ['Awl', 'Anvil']), 'with health, abilities, weapon and modifiers', JSON.stringify([note.hp, note.abilities, note.weapon, note.mods]));
  await key('KeyN'); await until('note'); await page.keyboard.type('thrown away'); await page.keyboard.press('Escape'); await sleep(150);
  check(((await stored<unknown[]>('notes')) ?? []).length === 1 && await screen() === 'play', 'Esc throws a note away');

  console.log('exporting notes');
  // downloads go to a folder of our own, never the user's
  const dl = resolve('.cache', `downloads-${process.pid}`);
  mkdirSync(dl, { recursive: true });
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
  await key('Escape'); await until('pause');
  check(await choose('Playtest notes') && await until('notes'), 'the notes open from the pause menu');
  await choose('Save as a text file'); await sleep(300);
  await choose('Save as JSON'); await sleep(300);
  await choose('Copy them all'); await sleep(100);
  const files = readdirSync(dl).filter(f => !f.endsWith('.crdownload')).sort();
  const txt = files.find(f => f.endsWith('.txt')), jsn = files.find(f => f.endsWith('.json'));
  const txtBody = txt ? readFileSync(resolve(dl, txt), 'utf8') : '', jsnBody = jsn ? readFileSync(resolve(dl, jsn), 'utf8') : '[]';
  check(txt && txtBody.includes('seed ' + seed) && txtBody.includes('gap here is unreadable, m n g x') && txtBody.includes('weapon Clod + Awl, Anvil'), 'the text file holds the note with its seed and loadout', files.join(', '));
  let parsed: Record<string, unknown>[] = [];
  try { parsed = JSON.parse(jsnBody); } catch { /* reported below */ }
  check(jsn && parsed.length === 1 && parsed[0].seed === seed && parsed[0].text === 'gap here is unreadable, m n g x', 'the JSON file holds the same', files.join(', '));
  rmSync(dl, { recursive: true, force: true });
  await key('Escape'); check(await until('pause'), 'Esc returns from the notes to the pause menu');
  await key('Escape'); await until('play');

  console.log('map and route');
  await key('KeyM'); check(await until('map'), 'M opens the map');
  const mapCost = await ev<{ world: number; all: number; ui: number }>('window.everdelve.debug.bench(90)');
  await key('KeyM'); check(await until('play'), 'M closes it');
  await page.keyboard.down('KeyM'); await sleep(500);
  const peek = await screen();
  await page.keyboard.up('KeyM'); await sleep(120);
  check(peek === 'map' && await screen() === 'play', 'holding M shows the map only while it is held');
  await key('KeyG'); check(await until('route'), 'G opens the route and progression overlay');
  const routeCost = await ev<{ world: number; all: number; ui: number }>('window.everdelve.debug.bench(90)');
  await key('KeyG'); check(await until('play'), 'G closes it');
  const hudCost = await ev<{ world: number; all: number; ui: number }>('window.everdelve.debug.bench(90)');
  check(hudCost.ui < 4 && mapCost.ui < 6 && routeCost.ui < 6, 'HUD, map and route overlay are cheap to draw',
    `per frame, forced to pixels: HUD ${hudCost.ui.toFixed(2)} ms, map ${mapCost.ui.toFixed(2)} ms, route ${routeCost.ui.toFixed(2)} ms (world alone ${hudCost.world.toFixed(2)} ms) at ${w}x${h}`, true);

  console.log('autosave');
  // walk out through a real door and see that the save follows
  const door = await ev<{ room: number; x: number; y: number; dir: string; to: number } | null>(`(() => {
    const g = window.everdelve, w = g.run.world;
    for (const id of [w.startRoom, ...w.route.flatMap(s => s.path)]) {
      const r = w.rooms[id], d = r.doors.find(d => (d.side === 0 || d.side === 1) && d.kind === 0);
      if (d) return { room: id, x: d.side === 1 ? r.w * 16 - 40 : 40, y: d.pos * 16 - 14, dir: d.side === 1 ? 'ArrowRight' : 'ArrowLeft', to: d.to };
    }
    return null;
  })()`);
  if (!door) check(false, 'a side door to walk through was found');
  else {
    await ev(`window.everdelve.debug.tp(${door.room}, ${door.x}, ${door.y})`);
    await sleep(250);
    await page.keyboard.down(door.dir as never);
    let moved = false;
    for (let i = 0; i < 60 && !moved; i++) { await sleep(50); moved = (await state()).room !== door.room; }
    await page.keyboard.up(door.dir as never);
    await sleep(60);
    const now = await state();
    check(moved && now.room === door.to, 'walking through a door changes room', `room ${door.room} -> ${now.room}, wanted ${door.to}`);
    const sv = await stored<{ roomId: number; frame: number; visited: number[] }>('save');
    check(sv?.roomId === now.room && sv.visited[now.room] === 1 && now.frame - sv.frame < 30, 'and the run is saved on the way in', JSON.stringify([sv?.roomId, sv?.frame, now.frame]));
  }
  await ev(`window.dispatchEvent(new Event('pagehide'))`);
  const sv1 = await stored<{ frame: number }>('save'), fr1 = (await state()).frame;
  check(sv1 !== null && fr1 - sv1.frame < 12, 'closing the page saves the run as it is', `${sv1?.frame} vs ${fr1}`);
  await sleep(200);
  await ev(`(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); })()`);
  await sleep(100);
  const sv2 = await stored<{ frame: number }>('save'), hid = await state();
  check(hid.screen === 'pause' && sv2?.frame === hid.frame, 'switching away pauses and saves', `${hid.screen} ${sv2?.frame} vs ${hid.frame}`);
  check(await ev<boolean>(`window.everdelve.audio.log.includes('suspend')`), 'and the sound is told to stop');
  await ev(`(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); })()`);
  check(await ev<boolean>(`window.everdelve.audio.log.includes('resume')`) && await screen() === 'pause', 'coming back wakes the sound and leaves the game paused');
  await key('Escape'); await until('play');

  console.log('save and quit, continue');
  // somewhere other than the start, carrying things, hurt
  await ev(`(() => { const g = window.everdelve, w = g.run.world; const path = w.route[1].path; g.debug.tp(path[Math.min(2, path.length - 1)]); })()`);
  await sleep(500);
  await key('Escape'); await until('pause');
  const before = await state();
  const saveKeys = `(() => { const r = window.everdelve.run; return JSON.stringify([r.roomId, r.player.x, r.player.y, r.player.vx, r.player.vy, r.player.hp, r.player.maxHp, r.player.abil, r.player.s0, r.player.s1, r.player.s2, r.frame, r.weapon, r.mods, r.cores, [...r.visited], [...r.gateSeen], [...r.gatePassed], [...r.taken], r.stats]); })()`;
  const deep0 = await ev<string>(saveKeys);
  await choose('Save and quit');
  check(await until('title'), 'Save and quit returns to the title');
  check(await ev<boolean>(`window.everdelve.run === null`), 'the run is put away');
  await page.reload(); await sleep(500);
  check(await screen() === 'title', 'the page opens on the title again after a reload');
  check(await ev<boolean>(`(i => (typeof i.label === 'function' ? i.label() : i.label) === 'Continue')(window.everdelve.top().menu.items[0])`), '"Continue" is offered');
  check(eq(await ev('window.everdelve.input.keys.jump'), keys3.jump), 'the rebound key survives a reload');
  await choose('Continue');
  check(await until('play'), 'Continue resumes the run');
  await key('Escape'); await until('pause');
  const after = await state();
  // a few frames may pass between Continue and the pause; position is compared at the frame of the save by rewinding nothing: load the save again in place
  const deep1 = await ev<string>(`(() => { const g = window.everdelve; g.continueRun(); return ${saveKeys}; })()`);
  check(deep1 === deep0, 'the restored run matches the saved one exactly (room, place, speed, health, abilities and their buttons, time, loadout, sigils, map, obstacles, pickups, tallies)', deep1 === deep0 ? '' : `\n     saved    ${deep0.slice(0, 200)}\n     restored ${deep1.slice(0, 200)}`);
  check(after.seed === before.seed && after.room === before.room && after.weapon === before.weapon && eq(after.mods, before.mods) && after.abil === before.abil && after.hp === before.hp && after.cores === before.cores, 'and is the same run on screen', JSON.stringify(after));

  console.log('seed entry');
  await ev(`window.everdelve.saveAndQuit()`); await until('title');
  await choose('Enter a seed');
  check(await until('seed'), 'the seed screen opens');
  await page.keyboard.type(seed.toLowerCase(), { delay: 10 }); await sleep(120);
  check(await ev<string>('window.everdelve.top().text') === seed, 'typing fills the field (in capitals), and game keys in it do nothing else', await ev<string>('window.everdelve.top().text'));
  await key('Enter');
  check(await until('confirm'), 'with a saved run in the way, it asks before replacing it');
  await key('Enter'); // "No, go back" is the default
  check(await screen() === 'seed' && (await stored<{ seed: string }>('save')) !== null, 'and "no" is the default answer');
  await key('Enter'); await until('confirm'); await choose('Start anew');
  check(await until('play'), 'Enter starts that world');
  check((await state()).seed === seed, 'with exactly the seed that was typed');
  check(await ev<string>(FINGERPRINT) === fp0, 'and it is the same world: rooms, doors, obstacles, pickups, wardens, route');
  await ev(`window.everdelve.toTitle()`); await until('title');
  await choose('Enter a seed'); await until('seed');
  await ev(`(() => { const d = new DataTransfer(); d.setData('text', '  ${seed}\\n'); window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })); })()`);
  await sleep(80);
  check(await ev<string>('window.everdelve.top().text') === seed, 'pasting a seed fills the field');
  await key('Escape'); check(await until('title'), 'Esc leaves the seed screen');

  console.log('gamepad');
  await ev(`(() => { window.__pad = { connected: true, id: 'stand-in', index: 0, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) }; window.__gp = navigator.getGamepads; navigator.getGamepads = () => [window.__pad]; })()`);
  await sleep(100);
  const sel0 = await ev<number>('window.everdelve.top().menu.sel');
  await pad(13);
  check(await ev<number>('window.everdelve.top().menu.sel') !== sel0, 'the d-pad moves through a menu');
  await pad(12);
  check(await ev<number>('window.everdelve.top().menu.sel') === sel0, 'and back');
  check(await choosePad('Continue') && await until('play'), 'A accepts (Continue)');
  check(await ev<string>(`window.everdelve.input.label('jump')`) === 'A', 'prompts now name gamepad buttons', await ev<string>(`window.everdelve.input.label('jump')`));
  await sleep(400);
  const g0 = await state();
  await ev(`window.__pad.axes[0] = 1`); await sleep(500); await ev(`window.__pad.axes[0] = 0`); await sleep(100);
  check((await state()).x > g0.x + 8, 'the left stick moves the player');
  await pad(9); check(await until('pause'), 'Start pauses');
  await pad(1); check(await until('play'), 'B resumes');
  await pad(9); await until('pause');
  check(await choosePad('Settings') && await until('settings'), 'settings open from the pad');
  check(await choosePad('Gamepad') && await until('bindPad'), 'the gamepad bindings open');
  for (let i = 0; i < 4; i++) await pad(13);
  await pad(0); await pad(3);
  const pad1 = await ev<Record<string, number[]>>('window.everdelve.input.pad');
  check(pad1.jump[0] === 3, 'Jump is rebound to Y by pressing it', JSON.stringify(pad1.jump));
  check(eq((await stored<{ pad: Record<string, number[]> }>('settings'))?.pad.jump, pad1.jump), 'the binding is kept');
  await pad(1); const b1 = await until('settings', 1500); await pad(1); const b2 = await until('pause', 1500); await pad(1);
  if (!b1 || !b2) console.log('        back to settings: ' + b1 + ', back to pause: ' + b2 + ', now on ' + await screen());
  check(await until('play'), 'B backs out of every screen');
  await sleep(500);
  const g1 = await state();
  await ev(`window.__pad.buttons[3].pressed = true`); await sleep(130); const g2 = await state(); await ev(`window.__pad.buttons[3].pressed = false`);
  check(g2.y < g1.y - 2, 'Y now jumps', `y ${g1.y.toFixed(1)} -> ${g2.y.toFixed(1)}`);
  await sleep(400);
  await ev(`(() => { const g = window.everdelve; g.input.resetPad(); g.applySettings(); navigator.getGamepads = window.__gp; g.toTitle(); })()`);
  await sleep(100);
  await key('ArrowDown'); await key('ArrowUp'); // the keyboard takes the prompts back
  check(await ev<string>(`window.everdelve.input.label('jump')`) === 'H', 'a key press brings keyboard prompts back');

  console.log('death');
  await ev(`window.everdelve.debug.start('${seed}')`); await until('play');
  await sleep(300);
  check((await stored<{ seed: string }>('save'))?.seed === seed, 'a run in progress has a save');
  const prof0 = await stored<{ deaths: number; runs: number }>('profile');
  await ev(`window.everdelve.debug.hurt(99)`);
  check((await state()).over === 1, 'the player dies');
  check(await until('summary', 5000), 'death leads to the summary');
  check(await stored('save') === null, 'death removes the save');
  const sum = await ev<{ kind: string; seed: string }>(`(() => { const s = window.everdelve.top(); return { kind: s.kind, seed: s.run.world.seed }; })()`);
  check(sum.kind === 'dead' && sum.seed === seed, 'the summary is of that run, and says it ended in death');
  const prof1 = await stored<{ deaths: number; runs: number }>('profile');
  check((prof1?.deaths ?? 0) === (prof0?.deaths ?? 0) + 1 && (prof1?.runs ?? 0) === (prof0?.runs ?? 0) + 1, 'the run is counted once', JSON.stringify(prof1));
  await choose('Title');
  check(await until('title'), 'the summary leads back to the title');
  check(await ev<boolean>(`window.everdelve.top().menu.items.every(i => (typeof i.label === 'function' ? i.label() : i.label) !== 'Continue')`), 'and there is nothing to continue');
  await page.reload(); await sleep(500);
  check(await ev<boolean>(`window.everdelve.top().menu.items.every(i => (typeof i.label === 'function' ? i.label() : i.label) !== 'Continue')`), 'even after a reload');

  console.log('unlocking');
  await ev(`(() => { const g = window.everdelve; g.debug.start('${seed}'); g.run.stats.bosses = 1; g.debug.hurt(99); })()`);
  await until('summary', 5000);
  const st = await state();
  check(st.marks === 1 && st.unlocked === 1, 'the first warden ever beaten adds one thing to the pool', JSON.stringify([st.marks, st.unlocked]));
  await choose('New run'); await until('play');
  const seed2 = (await state()).seed ?? '';
  check(!poolEq(parseSeed(seed2).pool, STARTER_POOL), 'and the next new world is drawn from the larger pool', seed2);
  check(seed2 !== seed, 'a new run is a new world');

  console.log('victory');
  await ev(`(() => { const g = window.everdelve; g.debug.start('${seed}'); g.debug.goto('won'); })()`);
  check(await until('summary') && await ev<string>('window.everdelve.top().kind') === 'won', 'a won run gets its summary');
  check(await stored('save') === null, 'and its save is removed');

  console.log('a save from another world');
  await ev(`(() => { const g = window.everdelve; g.debug.start('${seed}'); g.saveAndQuit(); const k = 'everdelve.v1.save', s = JSON.parse(localStorage.getItem(k)); s.extra = { world: 'not-this-one' }; localStorage.setItem(k, JSON.stringify(s)); })()`);
  await page.reload(); await sleep(500);
  await choose('Continue'); await sleep(200);
  check(await screen() === 'title' && await ev<boolean>(`window.everdelve.top().message.length > 0`), 'a save that does not fit the world is refused with a word of why, not loaded wrong');
  check(await stored('save') === null && await stored('save.unreadable') !== null, 'and is put aside, not destroyed');

  console.log('every screen draws');
  for (const name of ['title', 'seed', 'collection', 'settings', 'keys', 'pad', 'notes', 'pause', 'map', 'route', 'ability', 'dead']) {
    await ev(`(() => { const g = window.everdelve; if ('${name}' !== 'title') g.debug.goto('title'); if (['pause', 'map', 'route', 'ability', 'dead'].includes('${name}')) g.debug.start('${seed}'); g.debug.goto('${name}'); })()`);
    await sleep(120);
  }
  check(errors.length === 0, 'every screen opens and draws without an error');

  console.log('page errors');
  check(errors.length === 0, 'no errors in the page', errors.join(' | '));
} catch (e) {
  failed++;
  console.log('  FAIL  the check itself broke: ' + (e instanceof Error ? e.stack : String(e)));
} finally {
  await browser.close();
  rmSync(profile, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
if (errors.length) console.log('PAGE ERRORS:\n' + errors.join('\n'));
process.exit(failed || errors.length ? 1 : 0);
