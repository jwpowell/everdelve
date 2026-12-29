// Screenshots of every screen and of the HUD and map in several states, for looking at.
//   node run.mjs tools/uishots.ts [w] [h] [only]
// Writes out/ui-<name>.png.
import { mkdirSync } from 'node:fs';
import { withPage, sleep } from './shot';

const w = +(process.argv[2] ?? 1280), h = +(process.argv[3] ?? 720), only = process.argv[4] ?? '';
mkdirSync('out', { recursive: true });
const SEED = 'A1';
// each entry: name, script run in the page (g = window.everdelve), settle time in ms
const shots: [string, string, number?][] = [
  ['title', `g.debug.goto('title')`],
  ['seed', `g.debug.goto('title'); g.debug.goto('seed'); g.top().add('HOLLOW-9XTRN5QA')`],
  ['collection', `g.debug.goto('title'); g.profile.unlocked = 5; g.profile.marks = 12; g.debug.goto('collection')`],
  ['settings', `g.debug.goto('title'); g.debug.goto('settings')`],
  ['keys', `g.debug.goto('title'); g.debug.goto('keys')`],
  ['pad', `g.debug.goto('title'); g.debug.goto('pad')`],
  ['hud-start', `g.debug.start('${SEED}')`, 700],
  ['hud-mid', `g.debug.start('${SEED}'); g.debug.grant(3); g.debug.loadout(1, [0, 9, 4]); g.debug.cores(2); g.debug.setHp(5, 8); g.settings.clock = true; g.applySettings(); g.hud.say('A shortcut opens', '#86e39a')`, 5200],
  ['hud-low', `g.debug.start('${SEED}'); g.debug.grant(5); g.debug.loadout(6, [2, 13]); g.debug.cores(4); g.debug.setHp(1, 7)`, 5200],
  ['hud-prompt', `g.debug.start('${SEED}'); const r = g.run.room; const pk = r.pickups.find(p => p.kind === 'weapon'); g.run.player.x = pk.x; g.run.player.y = pk.y - 2; g.debug.loadout(g.run.weapon, [0, 1, 3])`, 5200],
  ['hud-boss', `g.debug.start('${SEED}'); g.debug.grant(2); const rm = g.run.world.rooms.find(r => r.boss >= 0); g.debug.tp(rm.id); g.run.player.x = rm.spot.x - 120; for (let i = 0; i < 170; i++) g.tick(0)`, 300],
  ['ability', `g.debug.start('${SEED}'); g.debug.goto('ability'); for (let i = 0; i < 60; i++) g.step()`],
  ['pause', `g.debug.start('${SEED}'); g.debug.grant(4); g.debug.loadout(3, [10, 5, 8]); g.debug.goto('pause')`],
  ['map-early', `g.debug.start('${SEED}'); g.debug.reveal(9); g.debug.goto('map')`],
  ['map-mid', `g.debug.start('${SEED}'); g.debug.reveal(34); g.debug.grant(2); for (const gt of g.run.world.gates.slice(0, 5)) g.run.gatePassed[gt.id] = 1; g.debug.goto('map')`],
  ['map-full', `g.debug.start('${SEED}'); g.debug.reveal(); g.debug.grant(3); g.debug.goto('map'); g.top().update({ ok: true })`],
  // a way out that asks for two abilities, met with only the earlier one in hand: its two marks, one green, one red
  ['map-two', `g.debug.start('${SEED}'); const w = g.run.world, gt = w.gates.find(q => q.purpose === 'threshold' && q.req.length > 1); g.debug.grant(w.abilities.indexOf(gt.req[0])); for (const r of w.rooms) if (r.zone < gt.zone || r.id === gt.room) { g.run.visited[r.id] = 1; if (r.gate) { g.run.gateSeen[r.gate.id] = 1; if (r.id !== gt.room && r.role !== 'cache') g.run.gatePassed[r.gate.id] = 1; } } g.debug.tp(w.rooms[gt.room].doors.find(d => d.area === 0).to); g.debug.goto('map'); const m = g.top(), rm = w.rooms[gt.room]; m.zoom = 2; m.cx = rm.cx + rm.cw / 2; m.cy = rm.cy + rm.ch / 2`],
  ['route', `g.debug.start('${SEED}'); g.debug.reveal(20); g.debug.grant(1); g.debug.goto('route')`],
  ['notes', `g.debug.start('${SEED}'); g.openNote(); g.closeNote(true, 'The pit in this room reads as passable before I have Drift. I jumped in twice.'); g.openNote(); g.closeNote(true, 'Warden felt too easy with Fanfare and Splinter.'); g.debug.goto('notes')`],
  ['confirm', `g.debug.start('${SEED}'); g.debug.goto('pause'); g.top().menu.select(8); g.top().menu.update({ ok: true })`],
  ['dead', `g.debug.start('${SEED}'); g.debug.grant(2); g.run.stats.kills = 17; g.run.stats.bosses = 1; g.run.frame = 60 * 60 * 14 + 1234; g.debug.reveal(22); g.debug.goto('dead')`],
  ['won', `g.debug.start('${SEED}'); g.debug.grant(5); g.debug.loadout(4, [0, 9, 11]); g.debug.cores(5); g.run.stats.kills = 61; g.run.stats.bosses = 3; g.run.stats.hurt = 9; g.run.frame = 60 * 60 * 52 + 777; g.debug.reveal(); g.debug.goto('won')`],
];
await withPage(w, h, '-', async (page, errors) => {
  for (const [name, js, wait] of shots) {
    if (only && !name.startsWith(only)) continue;
    await page.evaluate(`(() => { localStorage.clear(); const g = window.everdelve; g.settings.clock = false; g.profile = { unlocked: 0, marks: 0, runs: 0, wins: 0, deaths: 0, abandoned: 0, bosses: 0, kills: 0, rooms: 0, bestWin: 0 }; ${js}; })()`);
    await sleep(wait ?? 250);
    await page.screenshot({ path: `out/ui-${name}.png` });
    console.log(`out/ui-${name}.png`);
  }
  if (errors.length) process.exitCode = 1;
});
