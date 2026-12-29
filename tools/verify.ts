// Per-seed proof of the world guarantees, with the real player physics.
//   node run.mjs tools/verify.ts N [prefix] [--quick] [--combined]
// For every seed: determinism; structure (order, free return, teasers, pacing); every room
// walked door to door with no abilities; every obstacle crossed with its abilities, proven
// impassable without each required one, free to return through once its hatch is open, and free to
// back out of from anywhere a player can get to inside it without all it needs.
// --quick leaves out the proofs that an obstacle blocks (and the ways out they lead to). --combined does the
// physics of the obstacles that need two abilities and no other room.
import { generateWorld } from '../src/gen/worldgen';
import { WorldDef, RoomDef, GateInst } from '../src/gen/types';
import { Env, Player, clonePlayer } from '../src/sim/player';
import { search } from '../src/bot/search';
import { fightRoom } from './fightroom';
import { hashStr, mix } from '../src/core/rng';
import { ABILITIES, T } from '../src/core/consts';
import { BIOMES, PLAYER_GLOW } from '../src/gen/biomes';
import { FEATURE_TILES } from '../src/gen/features';
import { WAY_GAP } from '../src/gen/lights';
import { Nav } from '../src/gen/nav';
import { MOVE } from '../src/sim/foes';
import { roomEnv, hatchOpen, travelAny, blocked, mouthCells, cellRect, standIn } from '../src/bot/roomcheck';
import { lobeHold, strands } from './lobegraph';
import { runPool, serve, isMainThread } from './pool';
import { seedFor, STARTER_POOL } from '../src/core/pool';

interface Out { seed: string; ok: boolean; fails: string[]; ms: number; rooms: number; gates: number; searches: number; retried: number; states: number; teasers: number[]; combos: number; exits: number; wayOut: number; tests: number; biomes: number; routeSecs: number; maxBack: number; style: string; feat: number[]; /* per biome: plain rooms, of which showing the feature, obstacle rooms, of which showing it */ lights: number; }

function digest(w: WorldDef): number {
  let h = 17;
  for (const r of w.rooms) {
    h = mix(h, r.cx * 131 + r.cy); h = mix(h, r.cw * 7 + r.ch); h = mix(h, r.biome * 31 + r.zone);
    for (let i = 0; i < r.t.length; i++) h = (Math.imul(h, 31) + r.t[i]) | 0;
    for (const d of r.doors) h = mix(h, d.side * 1000003 + d.pos * 101 + d.to * 7 + d.kind);
    for (const p of r.pickups) h = mix(h, p.x * 4099 + p.y + p.id * 65537 + hashStr(p.kind));
    h = mix(h, Math.round(r.wind * 10));
  }
  for (const a of w.abilities) h = mix(h, a);
  return h >>> 0;
}

const insideStamp = (r: RoomDef, g: GateInst, x: number, y: number) => x >= g.ox && x < g.ox + g.stamp.w && y >= g.oy && y < g.oy + g.stamp.h;

/**
 * Can this player, who is somewhere inside an obstacle, get back to its near mouth with what he holds: straight, or by
 * way of a plate he can reach that opens the part of the obstacle behind him?
 */
function backOut(r: RoomDef, g: GateInst, env: Env, p: Player, near: number, count: (s: { states: number }) => void): boolean {
  const go = (e: Env, from: Player, to: number) => {
    for (const weight of [2, 3, 1.3, 0]) { const res = search(e, [clonePlayer(from)], { goal: cellRect(r, to), needGround: true, guided: weight > 0, weight, maxStates: weight ? 1500000 : 12000000 }); count(res); if (res.ok) return true; }
    return false;
  };
  if (go(env, p, near)) return true;
  for (const h of g.stamp.hatches) {
    const plate = (g.oy + h.y) * r.w + g.ox + h.x;
    if (!go(env, p, plate)) continue;
    const t = env.t.slice();
    for (let i = 0; i < h.edits.length; i += 3) t[(g.oy + h.edits[i + 1]) * r.w + g.ox + h.edits[i]] = h.edits[i + 2];
    const opened = { ...env, t };
    if (go(opened, standIn(r, opened, plate, p.abil), near)) return true;
  }
  return false;
}

/** `only`: the physics of the obstacles that need two abilities and nothing else (for sweeping many seeds). */
function check(seed: string, quick: boolean, only = false): Out {
  const t0 = Date.now();
  const fails: string[] = [];
  const w = generateWorld(seed);
  const w2 = generateWorld(seed);
  if (digest(w) !== digest(w2)) fails.push('not deterministic');
  let wayOut = 0;
  let searches = 0, states = 0, retried = 0; // retried: trips the ordinary guided search missed and another ordering found
  const count = (r: { states: number; tries?: number; ok?: boolean }) => { searches++; states += r.states; if (r.ok && (r.tries ?? 1) > 1) retried++; };

  // ---- structure ----
  if (w.abilities.length !== 5 || new Set(w.abilities).size !== 5) fails.push('ability draw');
  if (w.abilities.filter(a => ABILITIES[a].active).length > 3) fails.push('more than three active abilities');
  if (w.abilities.filter(a => ABILITIES[a].family === 'wall').length > 1) fails.push('two wall abilities');
  const usedBiomes = new Set(w.rooms.map(r => r.biome));
  if (usedBiomes.size < 3 || usedBiomes.size > 4) fails.push('biome count ' + usedBiomes.size);
  // intro -> test -> combine, per lobe, in route order
  let combos = 0, tests = 0;
  const order = new Map<number, number>();
  let oi = 0;
  for (const s of w.route) for (const id of s.path) if (!order.has(id)) order.set(id, oi++);
  for (let k = 1; k <= 5; k++) {
    const A = w.abilities[k - 1];
    const gs = w.gates.filter(g => g.zone === k && g.req.includes(A) && order.has(g.room)).sort((a, b) => order.get(a.room)! - order.get(b.room)!);
    if (!gs.length || gs[0].purpose !== 'intro') fails.push(`lobe ${k}: first ${ABILITIES[A].key} obstacle is not the safe introduction`);
    const after = gs.slice(1).filter(g => g.purpose === 'test' || g.purpose === 'combo');
    if (!after.length) fails.push(`lobe ${k}: no test after the introduction`);
    tests += after.length; combos += after.filter(g => g.purpose === 'combo').length;
    const intro = gs[0];
    if (intro && (intro.stamp.t.includes(T.RIFT) || intro.stamp.t.includes(T.SPIKE))) fails.push(`lobe ${k}: introduction can hurt`);
    // and not only on the intended route: in no order of play is there a way round the introduction or a test
    const hold = lobeHold(w, k);
    if (!hold.introHeld) fails.push(`lobe ${k}: a way round the introduction`);
    if (!hold.tests || hold.testsHeld < hold.tests) fails.push(`lobe ${k}: a way round a test`);
    if (k >= 2 && !hold.combined) fails.push(`lobe ${k}: no combined test that cannot be got round`);
  }
  for (const s of strands(w)) fails.push(s);
  // teasers: obstacles for ability k whose near side sits beside the route before k is owned
  const teasers: number[] = [];
  {
    const before = new Map<number, Set<number>>(); // ability index -> rooms on the route before owning it
    let have = 0;
    const seen = new Set<number>();
    for (const s of w.route) { for (const id of s.path) seen.add(id); if (s.kind === 'ability') { before.set(have, new Set(seen)); have++; } }
    for (let k = 0; k < 5; k++) {
      const rs = before.get(k) ?? new Set<number>();
      let n = 0;
      for (const g of w.gates) {
        if (g.req[0] !== w.abilities[k] || g.purpose === 'intro') continue;
        const room = w.rooms[g.room];
        // the room itself is on the early route, or one door away from it through its near side
        if (rs.has(room.id) || room.doors.some(d => d.area === 0 && rs.has(d.to))) n++;
      }
      teasers.push(n);
    }
  }
  if (Math.max(...w.backtrack) > 60) fails.push('backtrack over 60 s');

  // ---- biome features and lights ----
  const feat = new Array(BIOMES.length * 4).fill(0);
  let lights = 0;
  const FEAT_OF: number[][] = [[T.BOUNCE], [], [], [], [T.WATER], [T.BELT_L, T.BELT_R]];
  for (const r of w.rooms) {
    const g = r.gate;
    const tOpen = r.t.slice();
    for (const sh of r.shutters) tOpen[sh.y * r.w + sh.x] = sh.open;
    const env = roomEnv(r, tOpen);
    const hasTiles = r.t.some(v => FEATURE_TILES.includes(v));
    const shows = r.biome === 1 ? r.cls === 'L' && env.grav < 1 : r.biome === 2 ? r.lights.length > 0 : r.biome === 3 ? r.cls === 'W' && r.wind !== 0 : r.t.some(v => FEAT_OF[r.biome].includes(v));
    feat[r.biome * 4 + (g ? 2 : 0)]++; if (shows) feat[r.biome * 4 + (g ? 3 : 1)]++;
    lights += r.lights.length;
    if ((BIOMES[r.biome].cls === 'L') !== (r.cls === 'L') || (BIOMES[r.biome].cls === 'W') !== (r.cls === 'W' && r.wind !== 0)) fails.push(`room ${r.id}: physics class does not match its biome`);
    const inStamp = (x: number, y: number) => !!g && x >= g.ox && x < g.ox + g.stamp.w && y >= g.oy && y < g.oy + g.stamp.h;
    // -- where features may be
    if (hasTiles) {
      if (r.arena) fails.push(`room ${r.id}: biome feature in a fight room`);
      for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
        const v = r.t[y * r.w + x];
        if (!FEATURE_TILES.includes(v)) continue;
        if (!FEAT_OF[r.biome].includes(v)) { fails.push(`room ${r.id}: another biome's feature tile`); y = r.h; break; }
        if (g && x >= g.ox - 9 && x <= g.ox + g.stamp.w + 8) { fails.push(`room ${r.id}: feature tile within 9 columns of the obstacle`); y = r.h; break; }
        if (v === T.WATER && (x === 0 || y === 0 || x === r.w - 1 || y === r.h - 1)) { fails.push(`room ${r.id}: water in the room's shell`); y = r.h; break; }
      }
      // -- no softlock: from inside every pool, on every springcap and on every belt, a door can be reached with no abilities
      const nav = new Nav({ w: r.w, h: r.h, t: tOpen }, r.cls, r.wind);
      for (const pool of nav.pools) if (!pool.ok) fails.push(`room ${r.id}: water not held in by walls and a floor`);
      const starts: [number, string][] = [];
      for (const pool of nav.pools) starts.push([pool.cells.reduce((a, b) => (b > a ? b : a)), 'pool']); // (its lowest row)
      for (let y = 1; y < r.h; y++) for (let x = 1; x < r.w - 1; x++) {
        const v = r.t[y * r.w + x];
        if (v !== T.BOUNCE && v !== T.BELT_L && v !== T.BELT_R) continue;
        let b = x;
        while (b + 1 < r.w - 1 && r.t[y * r.w + b + 1] === v) b++;
        if (r.t[(y - 1) * r.w + ((x + b) >> 1)] === T.EMPTY) starts.push([(y - 1) * r.w + ((x + b) >> 1), v === T.BOUNCE ? 'springcap' : 'belt']);
        x = b;
      }
      for (const [cell, what] of starts) {
        const cx = cell % r.w;
        const area = g ? ((cx < g.ox) === !g.mirrored ? 0 : 1) : 0;
        const goals = r.doors.map((d, i) => (d.area === area ? r.doorCells[i] : -1)).filter(c => c >= 0);
        if (!goals.length && g) goals.push(area === 0 ? mouthCells(r, g).near : mouthCells(r, g).far);
        let out = false;
        for (const to of goals) { const res = travelAny(r, env, cell, to, 0, 1500000); count(res); if (res.ok) { out = true; break; } }
        if (!out) fails.push(`room ${r.id}: no way out of a ${what} without abilities`);
      }
    }
    // -- enemies stand clear of the features
    for (const sp of r.spawns) {
      const tx = Math.floor(sp.x / 16), ty = Math.floor(sp.y / 16);
      if (r.t[ty * r.w + tx] === T.WATER) fails.push(`room ${r.id}: enemy placed in water`);
      const mv = w.bestiary[sp.enemy].move;
      if (sp.up === 1 && mv !== MOVE.FLOAT && mv !== MOVE.DART) {
        let y = ty; while (y < r.h - 1 && r.t[y * r.w + tx] === T.EMPTY) y++;
        const under = r.t[y * r.w + tx];
        if (y - ty <= 2 && (under === T.BELT_L || under === T.BELT_R || under === T.BOUNCE || under === T.WATER)) fails.push(`room ${r.id}: ground enemy placed on a ${under === T.BOUNCE ? 'springcap' : under === T.WATER ? 'pool' : 'belt'}`);
      }
    }
    // -- lights: doors, mouths, pickups, plates, the feature spot
    const litAt = (x: number, y: number, slack = 0) => r.lights.some(l => Math.hypot(l.x - x, l.y - y) <= l.r + slack);
    const cellXY = (c: number): [number, number] => { const cx = c % r.w; return [cx * 16 + 8, ((c - cx) / r.w) * 16 + 8]; };
    const need: [number, number, string][] = [];
    r.doorCells.forEach((c, i) => need.push([...cellXY(c), `door ${i}`]));
    if (g) { const m = mouthCells(r, g); need.push([...cellXY(m.near), 'near mouth'], [...cellXY(m.far), 'far mouth']); }
    for (const pk of r.pickups) need.push([pk.x, pk.y, 'pickup']);
    for (const pl of r.plates) need.push([pl.x * 16 + 8, pl.y * 16 + 8, 'plate']);
    if (r.feature) need.push([r.spot.x, r.spot.y - 8, 'feature spot']);
    for (const [x, y, what] of need) if (!litAt(x, y)) fails.push(`room ${r.id}: no light at its ${what.replace(/ \d+$/, '')}`);
    if (r.lights.length > 60) fails.push(`room ${r.id}: ${r.lights.length} lights`);
    if (BIOMES[r.biome].dark) {
      // every spike outside the obstacle is lit; the ways between doors and to the obstacle are never darker than the player's glow can bridge
      for (let y = 1; y < r.h - 1; y++) for (let x = 1; x < r.w - 1; x++) if (r.t[y * r.w + x] === T.SPIKE && !inStamp(x, y) && !litAt(x * 16 + 8, y * 16 + 8, 8)) { fails.push(`room ${r.id}: unlit spikes in the dark`); y = r.h; break; }
      const nav = new Nav({ w: r.w, h: r.h, t: tOpen }, r.cls, r.wind);
      const way = (from: number, to: number) => {
        const p = nav.path(from, to);
        if (!p) return;
        for (let i = 0; i + 1 < p.length; i++) {
          const [x0, y0] = cellXY(p[i]), [x1, y1] = cellXY(p[i + 1]);
          const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 16));
          for (let k = 0; k <= n; k++) if (!litAt(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, WAY_GAP)) { fails.push(`room ${r.id}: a dark stretch on the way between doors`); return; }
        }
      };
      const n = r.doors.length;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) if (i !== j && r.doors[i].area === r.doors[j].area) way(r.doorCells[i], r.doorCells[j]);
        if (g) { const m = mouthCells(r, g); if (r.doors[i].area === 0) way(r.doorCells[i], m.near); else way(m.far, r.doorCells[i]); }
      }
      // through the obstacle itself: lamps no farther apart than a screen's worth of dark
      if (g) { const m = mouthCells(r, g); const [ax, ay] = cellXY(m.near), [bx, by] = cellXY(m.far); const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 16); for (let k = 0; k <= n; k++) if (!litAt(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n, PLAYER_GLOW)) { fails.push(`room ${r.id}: obstacle not lit through`); break; } }
    }
  }

  // ---- fight rooms: something to fight, and a way out of what the boss does ----
  for (const r of w.rooms) if (r.arena) for (const f of fightRoom(w, r)) fails.push(`room ${r.id}: ${f}`);

  // ---- physics ----
  for (const r of w.rooms) {
    if (only && !(r.gate && r.gate.req.length > 1)) continue;
    // (loop shutters are checked open: closed, their doorway is a wall by design)
    const tOpen = r.t.slice();
    for (const sh of r.shutters) tOpen[sh.y * r.w + sh.x] = sh.open;
    const env = roomEnv(r, tOpen);
    const n = r.doors.length;
    // door to door, no abilities, both directions
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (i === j || r.doors[i].area !== r.doors[j].area) continue;
      const res = travelAny(r, env, r.doorCells[i], r.doorCells[j], 0, 1500000); count(res);
      if (!res.ok) fails.push(`room ${r.id} (${r.role}): door ${i} -> ${j} not walkable${res.capped ? ' (capped)' : ''}`);
    }
    const g = r.gate;
    if (!g) continue;
    const { near, far } = mouthCells(r, g);
    const nearDoor = r.doors.findIndex(d => d.area === 0), farDoor = r.doors.findIndex(d => d.area === 1);
    const from = nearDoor >= 0 ? r.doorCells[nearDoor] : near, to = farDoor >= 0 ? r.doorCells[farDoor] : far;
    // passable with what the player holds
    // (in legs: each ends standing still in a known cell, so they chain; one long search can lose the route to its own state merging)
    {
      const legs: [number, number, number][] = [[near, far, g.held]];
      if (nearDoor >= 0) legs.unshift([from, near, 0]);
      if (farDoor >= 0) legs.push([far, to, 0]);
      for (const [a, b, m] of legs) {
        const res = travelAny(r, env, a, b, m, 3000000); count(res);
        if (!res.ok) { fails.push(`room ${r.id}: ${g.spec.fam}(${g.spec.p})${g.spec.variant} ${m ? 'not passable with its abilities' : 'mouth and door not connected'} [${g.purpose}]${res.capped ? ' (capped)' : ''}`); break; }
      }
    }
    // the shrine obstacle must be passable with the new ability alone (plus nothing learned later)
    // impassable without each required ability
    // Whoever lacks one of them may still get part of the way in. The flood that proves he gets no farther also shows every
    // cell he can come to stand in; from each (as he stands there, with what he holds) he must be able to get back out.
    const stood = new Map<number, Player>();
    const stand = (p: Player) => {
      if (!p.ground || p.grav < 0 || p.burrow) return;
      const x = Math.floor(p.x / 16), y = Math.floor(p.y / 16), c = y * r.w + x;
      if (insideStamp(r, g, x, y) && !stood.has(c)) stood.set(c, clonePlayer(p));
    };
    const allOut = (who: string) => {
      wayOut += stood.size;
      for (const p of stood.values()) if (!backOut(r, g, env, p, near, count)) { fails.push(`room ${r.id}: ${g.spec.fam}(${g.spec.p})${g.spec.variant}${g.spec.then ? '+' + g.spec.then.fam : ''} no way back out of it ${who} [${g.purpose}] at ${Math.round(p.x)},${Math.round(p.y)}`); break; }
      stood.clear();
    };
    if (!quick) for (const a of g.req) {
      const res = blocked(r, env, g, near, far, g.held & ~(1 << a), undefined, false, stand); count(res);
      if (res.ok) fails.push(`room ${r.id}: ${g.spec.fam}(${g.spec.p})${g.spec.variant} passable WITHOUT ${ABILITIES[a].key} [${g.purpose}] held=${g.held}`);
      else if (res.capped) fails.push(`room ${r.id}: ${g.spec.fam}(${g.spec.p}) block proof ran out of budget`);
      allOut(`without ${ABILITIES[a].key}`);
      // the same for someone who has come out of order and holds nothing but the other one
      if (g.req.length > 1) {
        const lone = g.req.reduce((m, q) => (q === a ? m : m | (1 << q)), 0);
        const res1 = blocked(r, env, g, near, far, lone, undefined, false, stand); count(res1);
        if (res1.ok || res1.capped) fails.push(`room ${r.id}: ${g.spec.fam}(${g.spec.p})${g.spec.variant} ${res1.ok ? 'passable with' : 'block proof ran out of budget for'} one of its two abilities alone`);
        allOut(`with only the other of its two abilities (no ${ABILITIES[a].key})`);
      }
    }
    // the seam of a chained obstacle, where he comes to rest between its halves: back out with no ability at all
    for (let i = 0; i < g.stamp.joints.length; i += 2) { const c = (g.oy + g.stamp.joints[i + 1]) * r.w + g.ox + g.stamp.joints[i]; stood.set(c, standIn(r, env, c, 0)); }
    allOut('from its seam with no ability');
    // free to return once the hatch is open (or always, for drops)
    {
      const env2 = roomEnv(r, hatchOpen(r, g));
      const back: [number, number][] = [[far, near]];
      if (farDoor >= 0) back.unshift([to, far]);
      if (nearDoor >= 0) back.push([near, from]);
      for (const [a, b] of back) {
        const res = travelAny(r, env2, a, b, 0, 3000000); count(res);
        if (!res.ok) { fails.push(`room ${r.id}: ${g.spec.fam}(${g.spec.p})${g.spec.variant} cannot be returned through${res.capped ? ' (capped)' : ''}`); break; }
      }
      // each plate can be reached from the far side once the hatches beyond it are open
      for (let hi = g.stamp.hatches.length - 1; hi >= 0; hi--) {
        const t3 = r.t.slice();
        for (let hj = g.stamp.hatches.length - 1; hj > hi; hj--) { const e = g.stamp.hatches[hj].edits; for (let i = 0; i < e.length; i += 3) t3[(g.oy + e[i + 1]) * r.w + g.ox + e[i]] = e[i + 2]; }
        const hh = g.stamp.hatches[hi];
        const res2 = travelAny(r, roomEnv(r, t3), far, (g.oy + hh.y) * r.w + g.ox + hh.x, 0, 1500000); count(res2);
        if (!res2.ok) fails.push(`room ${r.id}: hatch plate unreachable from the far side`);
      }
    }
  }
  return { seed, ok: fails.length === 0, fails, ms: Date.now() - t0, rooms: w.rooms.length, gates: w.gates.length, searches, retried, states, teasers, combos, exits: w.gates.filter(g => g.purpose === 'threshold' && g.req.length > 1).length, wayOut, tests, biomes: usedBiomes.size, routeSecs: w.routeSecs, maxBack: Math.max(...w.backtrack), style: w.style, feat, lights };
}

async function main() {
  const N = +(process.argv[2] ?? 20);
  const prefix = process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : 'Q';
  const quick = process.argv.includes('--quick');
  const one = process.argv.find(a => a.startsWith('--seed='));
  const only = process.argv.includes('--combined');
  const starter = process.argv.includes('--starter'); // seeds drawn from the starter pool
  if (one) {
    // one seed (or several, comma separated), in this thread, with every failure printed
    for (const sd of one.slice(7).split(',')) { const o = check(sd, quick, only); console.log(`${sd}: ${o.ok ? 'ok' : 'FAIL'} (${(o.ms / 1000).toFixed(1)} s, ${o.searches} searches, ${o.retried} retried, ${(o.states / 1e6).toFixed(1)}M states)`); for (const f of o.fails) console.log('   ' + f); }
    return;
  }
  const tasks = Array.from({ length: N }, (_, i) => ({ seed: starter ? seedFor(prefix + i, STARTER_POOL) : prefix + i, quick, only }));
  const t0 = Date.now();
  let done = 0;
  const res = await runPool<{ seed: string; quick: boolean; only: boolean }, Out>(tasks, { onResult: () => { done++; if (done % 100 === 0) console.log(`  ${done}/${N} (${((Date.now() - t0) / 1000).toFixed(0)}s)`); } });
  const bad = res.filter(r => !r.ok);
  const kinds = new Map<string, { n: number; ex: string }>();
  for (const r of bad) for (const f of r.fails) {
    const k = f.replace(/room \d+/, 'room').replace(/: \d+ lights/, ': N lights').replace(/\(\d+\)/, '(p)').replace(/door \d+ -> \d+/, 'door').replace(/held=\d+/, '').replace(/ at -?\d+,-?\d+$/, '').replace(/lobe \d/, 'lobe');
    const e = kinds.get(k) ?? { n: 0, ex: r.seed + ': ' + f }; e.n++; kinds.set(k, e);
  }
  const sum = (f: (o: Out) => number) => res.reduce((s, o) => s + f(o), 0);
  console.log(`${N} seeds in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${N - bad.length} pass, ${bad.length} fail`);
  console.log(`  per world: ${(sum(o => o.ms) / N / 1000).toFixed(1)} s, ${(sum(o => o.rooms) / N).toFixed(0)} rooms, ${(sum(o => o.gates) / N).toFixed(1)} obstacles, ${(sum(o => o.searches) / N).toFixed(0)} physics searches (${(sum(o => o.retried) / N).toFixed(2)} found only by a second ordering), ${(sum(o => o.states) / N / 1e6).toFixed(1)}M states`);
  console.log(`  tests per world ${(sum(o => o.tests) / N).toFixed(1)}, combined-ability tests ${(sum(o => o.combos) / N).toFixed(1)} in lobes and ${(sum(o => o.exits) / N).toFixed(1)} at their ways out, places inside obstacles backed out of ${(sum(o => o.wayOut) / N).toFixed(0)}, biomes ${(sum(o => o.biomes) / N).toFixed(2)}, route walk ${(sum(o => o.routeSecs) / N).toFixed(0)} s, worst backtrack ${Math.max(...res.map(o => o.maxBack))} s`);
  const fs = (i: number) => sum(o => o.feat[i]);
  console.log(`  biome rule shown (rooms without an obstacle / with one): ${BIOMES.map((b, i) => `${b.key} ${fs(i * 4) ? Math.round((100 * fs(i * 4 + 1)) / fs(i * 4)) : 0}% / ${fs(i * 4 + 2) ? Math.round((100 * fs(i * 4 + 3)) / fs(i * 4 + 2)) : 0}%`).join(', ')}; lights per room ${(sum(o => o.lights) / sum(o => o.rooms)).toFixed(1)}`);
  const tz = [0, 1, 2, 3, 4].map(k => res.filter(o => o.teasers[k] > 0).length);
  console.log(`  obstacle seen beside the route before its ability is owned: ${tz.map((n, k) => `#${k + 1} ${((100 * n) / N).toFixed(0)}%`).join('  ')}`);
  for (const [k, v] of [...kinds].sort((a, b) => b[1].n - a[1].n).slice(0, 25)) console.log(String(v.n).padStart(6), k, '   e.g.', v.ex);
}
if (isMainThread) main(); else serve((t: { seed: string; quick: boolean; only: boolean }) => check(t.seed, t.quick, t.only));
