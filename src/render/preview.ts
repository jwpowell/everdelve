// A page for looking at the renderer without the game shell: any room of any seed, with the bot playing
// for a while first so that fights are caught in progress; or sheets of a world's enemies and bosses.
//   #seed=F0&room=24&frames=300&bot=1     #seed=F0&sheet=foes     #seed=F0&sheet=bosses
import { generateWorld } from '../gen/worldgen';
import { newRun, stepRun, Run } from '../sim/run';
import { arriveAt } from '../bot/arrive';
import { fightInput, newFightBot } from '../bot/fighter';
import { spawnFoe } from '../sim/combat';
import { Renderer } from './renderer';
import { SKINS, C, rgba } from './palette';
import { drawFoe, drawBoss, drawPlayer, drawPickup, newScarf, stepScarf } from './actors';
import { roomDepth, drawChunk, drawAnims } from './tiles';
import { Player, newPlayer } from '../sim/player';
import { T } from '../core/consts';
import { BIOMES } from '../gen/biomes';
import { CHASSIS_NAME, ARMOR } from '../sim/foes';
import { ABILITIES } from '../core/consts';

const q = new Map(location.hash.slice(1).split('&').filter(s => s).map(s => { const [k, v] = s.split('='); return [k, decodeURIComponent(v ?? '')] as [string, string]; }));
const canvas = document.getElementById('c') as HTMLCanvasElement;
const seed = q.get('seed') ?? 'EVERDELVE';
const world = generateWorld(seed);
const out: Record<string, unknown> = { seed, abilities: world.abilities.map(a => ABILITIES[a].key), biomes: world.biomes.map(b => BIOMES[b].key) };

function sheet(kind: string): void {
  const dpr = 1; canvas.width = canvas.clientWidth * dpr; canvas.height = canvas.clientHeight * dpr;
  const g = canvas.getContext('2d')!;
  const S = +(q.get('scale') ?? 3);
  g.fillStyle = '#0c0c12'; g.fillRect(0, 0, canvas.width, canvas.height);
  const run = newRun(world);
  run.foes.length = 0;
  g.font = '12px monospace'; g.textAlign = 'center';
  if (kind === 'foes') {
    const types = world.bestiary.filter(t => t.boss < 0);
    const cols = 5, cw = canvas.width / cols, chh = 150;
    types.forEach((ft, i) => {
      const cx = (i % cols + 0.5) * cw, cy = Math.floor(i / cols) * chh + 70;
      const skin = SKINS[ft.biome];
      g.fillStyle = skin.sky1; g.fillRect(cx - cw / 2 + 4, cy - 62, cw - 8, chh - 8);
      g.fillStyle = skin.rock; g.fillRect(cx - cw / 2 + 4, cy + 34, cw - 8, 46); g.fillStyle = skin.rim; g.fillRect(cx - cw / 2 + 4, cy + 34, cw - 8, 4);
      // three states side by side: asleep, awake, winding up
      for (let k = 0; k < 3; k++) {
        const f = spawnFoe(run, ft.id, 0, 0, ft.move === 5 ? -1 : 1, -1);
        f.awake = k > 0 ? 1 : 0; f.face = 1;
        if (k === 2 && f.m[0]) { f.m[0].st = 1; f.m[0].t = 26; f.m[0].ax = 0.8; f.m[0].ay = 0.6; f.open = 1; }
        g.save(); g.translate(cx + (k - 1) * cw * 0.3, cy + 34 - (f.up > 0 ? f.hh * S : 80 - f.hh * S) - (ft.move === 3 || ft.move === 4 ? 30 : 0)); g.scale(S, S);
        drawFoe(g, f, ft, skin, 60, 40, 30 + i * 7);
        g.restore();
      }
      g.fillStyle = '#e8e8f0'; g.fillText(`${ft.name}  (zone ${ft.tier}, ${BIOMES[ft.biome].key})`, cx, cy + 72);
    });
  } else {
    const cols = 2, cw = canvas.width / cols, chh = canvas.height / 2;
    world.bosses.forEach((bd, i) => {
      const cx = (i % cols + 0.5) * cw, cy = Math.floor(i / cols) * chh + chh * 0.5;
      const skin = SKINS[bd.biome];
      g.fillStyle = skin.sky1; g.fillRect(cx - cw / 2 + 4, cy - chh / 2 + 4, cw - 8, chh - 8);
      for (let ph = 0; ph < bd.phases.length; ph++) {
        const f = spawnFoe(run, bd.foe, 0, 0, 1, -1);
        f.awake = 1; f.sealed = 0; f.phase = ph; run.fight.ceilY = -70;
        const pd = bd.phases[ph];
        f.m.forEach((m, k) => { m.on = (pd.on >> k) & 1; m.show = m.on; m.ox = pd.pos[k * 2]; m.oy = pd.pos[k * 2 + 1]; });
        if (ph > 0) f.armor = 0;
        if (ph === bd.phases.length - 1 && f.m.some(m => m.on)) { const m = f.m.find(mm => mm.on)!; m.st = 1; m.t = 30; m.ax = 0.7; m.ay = 0.7; }
        g.save(); g.translate(cx + (ph - (bd.phases.length - 1) / 2) * (cw / bd.phases.length) * 0.9, cy); g.scale(S * 0.8, S * 0.8);
        drawBoss(g, f, bd, skin, run, 40 + ph * 9);
        g.restore();
      }
      g.fillStyle = '#e8e8f0'; g.fillText(`${bd.name} ${bd.title}: ${CHASSIS_NAME[bd.chassis]}, zone ${bd.zone}, ${ABILITIES[bd.ability].key}${bd.armor === ARMOR.CAP ? ', brittle cap' : bd.armor === ARMOR.FLANK ? ', cracked flanks' : ''} — phases left to right`, cx, cy + chh / 2 - 16);
    });
  }
  void rgba;
}

function tilesSheet(): void {
  canvas.width = canvas.clientWidth; canvas.height = canvas.clientHeight;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height);
  const W = 26, H = 9, ts = Math.floor(canvas.width / 2 / W), s = ts / 16;
  const t = new Uint8Array(W * H);
  const set = (x: number, y: number, v: number) => { t[y * W + x] = v; };
  for (let x = 0; x < W; x++) { set(x, 0, T.SOLID); set(x, 7, T.SOLID); set(x, 8, T.SOLID); }
  for (let y = 0; y < H; y++) set(0, y, T.SOLID);
  set(1, 4, T.ONEWAY); set(2, 4, T.ONEWAY); set(3, 4, T.ONEWAY);
  set(4, 6, T.SPIKE); set(5, 6, T.SPIKE); set(4, 1, T.SPIKE);
  set(6, 7, T.BRITTLE); set(7, 7, T.BRITTLE); set(6, 8, T.EMPTY); set(7, 8, T.EMPTY);
  for (const y of [4, 5, 6]) { set(9, y, T.CRACKED); set(11, y, T.SOIL); set(13, y, T.GRATE); set(21, y, T.SHUT); set(23, y, T.LOCK); set(25, y, T.SLICK); }
  for (const y of [1, 2, 3]) for (const x of [9, 11, 13, 21, 23, 25]) set(x, y, T.SOLID);
  set(14, 6, T.BOUNCE); set(15, 6, T.BOUNCE);
  set(16, 7, T.BELT_L); set(17, 7, T.BELT_L); set(18, 7, T.BELT_R); set(19, 7, T.BELT_R);
  set(2, 7, T.WATER); set(3, 7, T.WATER); set(2, 6, T.WATER); set(3, 6, T.WATER); set(1, 6, T.WATER); set(1, 7, T.SOLID);
  set(10, 7, T.RIFT); set(12, 7, T.MIST); set(24, 6, T.UPDRAFT); set(24, 5, T.UPDRAFT); set(24, 4, T.UPDRAFT); set(24, 3, T.UPDRAFT);
  const depth = roomDepth(t, W, H);
  SKINS.forEach((skin, i) => {
    const ox = (i % 2) * (canvas.width / 2), oy = Math.floor(i / 2) * (H * ts + 6);
    g.save(); g.translate(ox, oy); g.beginPath(); g.rect(0, 0, W * ts, H * ts); g.clip();
    const gr = g.createLinearGradient(0, 0, 0, H * ts); gr.addColorStop(0, skin.sky0); gr.addColorStop(1, skin.sky1); g.fillStyle = gr; g.fillRect(0, 0, W * ts, H * ts);
    const anims = drawChunk(g, t, W, H, depth, 0, 0, skin, ts, 7, i === 3 ? 55 : 0);
    g.scale(s, s);
    drawAnims(g, anims, 40, 0);
    for (const a of anims) if (a.v === T.WATER) { g.fillStyle = rgba(C.water, 0.3); g.fillRect(a.x * 16, a.y * 16, a.n * 16, 16); }
    g.restore();
  });
  out.note = 'oneway, spikes, brittle, cracked, soil, grate, springcap, belts L/R, shutter, lock, updraft, slick; water left; rift under 10, mist under 12';
}

function playerSheet(): void {
  canvas.width = canvas.clientWidth; canvas.height = canvas.clientHeight;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#1a1c2c'; g.fillRect(0, 0, canvas.width, canvas.height);
  const S = 5;
  const poses: [string, (p: Player) => void][] = [
    ['stand', () => {}], ['run', p => { p.vx = 2.2; }], ['rise', p => { p.ground = 0; p.vy = -4; }], ['fall', p => { p.ground = 0; p.vy = 4; }],
    ['crouch', p => { p.crouch = 1; }], ['slide', p => { p.crouch = 1; p.slideT = 10; p.vx = 4; }], ['dash', p => { p.dashT = 5; p.ground = 0; p.vx = 6; }], ['drift', p => { p.glide = 1; p.ground = 0; p.vy = 1; }],
    ['plunge', p => { p.slam = 1; p.ground = 0; p.vy = 7; }], ['ram', p => { p.ram = 1; p.vx = 4.4; }], ['cling', p => { p.cling = 1; p.ground = 0; p.wall = 1; }], ['coil ready', p => { p.coil = 30; p.crouch = 1; }],
    ['inverted', p => { p.grav = -1; }], ['burrow', p => { p.burrow = 1; }], ['tether', p => { p.gs = 2; p.gx = p.x + 30; p.gy = p.y - 34; p.ground = 0; }], ['hurt', p => { p.inv = 20; }],
  ];
  g.font = '13px monospace'; g.textAlign = 'center';
  poses.forEach(([name, f], i) => {
    const cx = (i % 8 + 0.5) * (canvas.width / 8), cy = Math.floor(i / 8) * 300 + 170;
    const p = newPlayer(0, 0); p.ground = 1; f(p);
    const sc = newScarf(); stepScarf(sc, p, true); for (let k = 0; k < 20; k++) stepScarf(sc, p, false);
    g.save(); g.translate(cx, cy); g.scale(S, S);
    g.fillStyle = '#3a3f5c'; g.fillRect(-14, p.grav > 0 ? 10 : -12, 28, 2);
    drawPlayer(g, p, 0, 0, sc, 7, false);
    g.restore();
    g.fillStyle = '#e8e8f0'; g.fillText(name, cx, cy + 110);
  });
}

function pickupSheet(): void {
  canvas.width = canvas.clientWidth; canvas.height = canvas.clientHeight;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#14161f'; g.fillRect(0, 0, canvas.width, canvas.height);
  const S = 5; g.font = '13px monospace'; g.textAlign = 'center';
  const items: [string, string, number][] = [['ability', 'ability', 0], ['sigil', 'core', 0], ['max health', 'maxhp', 0], ['heal', 'heal', 0], ['modifier', 'mod', 0], ...Array.from({ length: 8 }, (_, k) => ['weapon ' + k, 'weapon', k] as [string, string, number])];
  items.forEach(([name, kind, id], i) => {
    const cx = (i % 7 + 0.5) * (canvas.width / 7), cy = Math.floor(i / 7) * 330 + 220;
    g.save(); g.translate(cx, cy); g.scale(S, S); drawPickup(g, kind, id, 0, 0, 12, false); g.restore();
    g.fillStyle = '#e8e8f0'; g.fillText(name, cx, cy + 80);
  });
}

/** The room asked for: by id, or by role or biome ("boss", "arena", "shrine", "final", "biome:umbra"). */
function wanted(): number {
  const want = q.get('room');
  let id = want !== undefined ? +want : world.startRoom;
  if (want && isNaN(+want)) {
    const [k, v] = want.split(':');
    const hit = k === 'biome' ? world.rooms.find(r => BIOMES[r.biome].key === v && r.role !== 'hub' && (!q.get('role') || r.role === q.get('role'))) : world.rooms.filter(r => r.role === k || r.feature === k)[+(v ?? 0)];
    id = hit ? hit.id : world.startRoom;
  }
  return id;
}

function room(): void {
  const run: Run = newRun(world);
  const renderer = new Renderer(canvas);
  renderer.setRun(run); renderer.resize();
  const id = wanted();
  if (id !== world.startRoom) arriveAt(run, id);
  if (q.get('x')) { run.player.x = +q.get('x')! * 16 + 8; run.player.y = +q.get('y')! * 16 - 10; } // stand on the floor tile x,y
  if (q.get('all')) for (const a of world.abilities) run.player.abil |= 1 << a;
  renderer.setRun(run);
  const bot = newFightBot();
  const frames = +(q.get('frames') ?? 0), useBot = q.get('bot') !== '0';
  const walk = +(q.get('walk') ?? 0);
  for (let i = 0; i < frames && !run.over && run.roomId === id; i++) {
    const inp = useBot ? fightInput(run, bot) : walk;
    renderer.beforeStep(); stepRun(run, inp); renderer.afterStep();
  }
  if (q.get('hp')) run.player.hp = +q.get('hp')!;
  renderer.draw(1);
  const r = run.room;
  Object.assign(out, { room: r.id, role: r.role, feature: r.feature, biome: BIOMES[r.biome].key, cls: r.cls, wind: r.wind, size: [r.w, r.h], gate: r.gate ? r.gate.spec.fam : '', foes: run.foes.map(f => world.bestiary[f.type].name), frame: run.frame, hp: run.player.hp, over: run.over, pos: [Math.round(run.player.x), Math.round(run.player.y)], fight: run.fight.state });
  // frame cost: draw the same frame many times
  const t0 = performance.now(); const N = 120; for (let i = 0; i < N; i++) renderer.draw(1); out.drawMs = +((performance.now() - t0) / N).toFixed(2);
  renderer.draw(1);
}

/** Real frames: step and draw on requestAnimationFrame and time the gaps between frames. */
function fps(n: number): Promise<void> {
  const run: Run = newRun(world);
  const renderer = new Renderer(canvas);
  renderer.skip = +(q.get('skip') ?? 0);
  if (q.get('quality')) { renderer.quality = +q.get('quality')!; renderer.autoQuality = false; }
  if (q.get('auto') === '0') renderer.autoQuality = false;
  if (q.get('max')) { const [mw, mh] = q.get('max')!.split('x').map(Number); renderer.maxW = mw; renderer.maxH = mh; }
  const rooms = q.get('room') ? [world.rooms[wanted()]] : world.rooms.filter(r => r.arena); // one room, or every fight in turn
  let ri = 0;
  arriveAt(run, rooms[0].id); renderer.setRun(run); renderer.resize();
  let bot = newFightBot();
  const gaps: number[] = [], work: number[] = [];
  let last = 0, i = 0;
  const gl = document.createElement('canvas').getContext('webgl');
  const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
  out.gpu = gl && ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'none';
  out.canvas = [canvas.width, canvas.height];
  return new Promise(res => {
    const tick = (t: number) => {
      if (last) gaps.push(t - last);
      last = t;
      const t0 = performance.now();
      // the bot is far dearer than a player's keypresses, so it only decides every few frames here
      const inp = i % 3 === 0 ? (tickInp = fightInput(run, bot)) : tickInp;
      renderer.beforeStep(); stepRun(run, inp); renderer.afterStep();
      if (run.over || run.fight.state === 3 || i % 600 === 599) { ri = (ri + 1) % rooms.length; const fresh = newRun(world); Object.assign(run, fresh); arriveAt(run, rooms[ri].id); renderer.setRun(run); bot = newFightBot(); }
      const t1 = performance.now();
      renderer.draw(1);
      // reading a pixel back forces the frame to be finished now, so its cost is counted
      if (q.get('sync')) renderer.ctx.getImageData(10, 10, 1, 1);
      work.push(performance.now() - t1); void t0;
      if (++i < n) requestAnimationFrame(tick); else {
        gaps.sort((a, b) => a - b); work.sort((a, b) => a - b);
        const avg = (a: number[]) => a.reduce((s2, x) => s2 + x, 0) / a.length;
        out.frames = n; out.gapAvg = +avg(gaps).toFixed(2); out.gapP99 = +gaps[Math.floor(gaps.length * 0.99)].toFixed(2); out.gapMax = +gaps[gaps.length - 1].toFixed(2);
        out.quality = renderer.quality; out.canvasEnd = [canvas.width, canvas.height];
        out.over20 = gaps.filter(x => x > 20).length; out.drawAvg = +avg(work).toFixed(2); out.drawP99 = +work[Math.floor(work.length * 0.99)].toFixed(2); out.drawMax = +work[work.length - 1].toFixed(2);
        res();
      }
    };
    requestAnimationFrame(tick);
  });
}
let tickInp = 0;

const done = () => { (window as unknown as { __out: unknown }).__out = out; (window as unknown as { __ready: boolean }).__ready = true; };
if (q.get('fps')) fps(+q.get('fps')!).catch(e => { out.error = String(e.stack ?? e); }).then(done);
else {
try { const sh = q.get('sheet'); if (sh === 'tiles') tilesSheet(); else if (sh === 'player') playerSheet(); else if (sh === 'pickups') pickupSheet(); else if (sh) sheet(sh); else room(); } catch (e) { out.error = String((e as Error).stack ?? e); }
done();
}
