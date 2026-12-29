// A run in progress: the world, where the player is, and everything that has changed.
// Deterministic and free of any browser API, so the game, the save system and the
// test bot all drive exactly the same code.
import { T, SOLID_T, ABILITIES, IN } from '../core/consts';
import { Env, Player, PEvent, newPlayer, stepPlayer, grantAbility, isSettled, HW, HH, CH } from './player';
import { WorldDef, RoomDef, GateInst, SIDE } from '../gen/types';
import { LOWG } from '../gen/calib';
import { Gun, buildGun, MAX_MODS } from './arms';
import { Foe, Shot, Haz, Drop, Fight, enterCombat, stepCombat } from './combat';

export interface GEvent { k: string; x: number; y: number; a?: number; b?: number; s?: string; }

export interface Run {
  world: WorldDef;
  frame: number; // frames played (the run clock)
  roomId: number; room: RoomDef; env: Env;
  player: Player;
  /** permanent tile changes per room: flat [index, tile, ...] */
  edits: Map<number, number[]>;
  hatches: Set<number>; // gate.id * 4 + hatch index
  shutters: Set<number>; // shutter ids
  taken: Set<number>; // pickup ids
  visited: Uint8Array; // per room: 0 unseen, 1 seen
  gateSeen: Uint8Array; gatePassed: Uint8Array;
  events: GEvent[]; // what happened this frame (sound, effects, UI)
  over: number; // 0 playing, 1 dead, 2 won
  roomFrames: number; // frames since entering the current room
  transition: { from: number; side: number } | null; // set on the frame a room change happens
  stats: { rooms: number; hurt: number; pickups: number; falls: number; dealt: number; kills: number; shots: number; bosses: number };
  // ---- fighting ----
  weapon: number; mods: number[]; gun: Gun;
  swapped: Map<number, number>; // pedestals whose contents were exchanged: pickup gid -> what lies there now
  foes: Foe[]; ps: Shot[]; es: Shot[]; hz: Haz[]; drops: Drop[];
  beams: number[][]; // beam polylines drawn this frame
  killed: Set<number>; // room * 64 + spawn index: enemies stay dead for the run
  cleared: Set<number>; // arena and boss rooms already won
  cores: number;
  fight: Fight;
  rs: number; foeId: number;
  burstN: number; burstT: number; burstAx: number; burstAy: number; echoQ: number[];
  winT: number; // counts down to the victory screen after the last boss falls
  prevInp: number;
  ghost: boolean; // a throwaway copy used by the bot to look ahead: must not touch shared tiles
  near: number; // pickup gid the player is standing at (for the "take" prompt), or -1
  causeOfDeath: string;
}

function buildEnv(run: Run, r: RoomDef): Env {
  const t = r.t.slice();
  for (const s of r.shutters) if (run.shutters.has(s.id)) t[s.y * r.w + s.x] = s.open;
  const e = run.edits.get(r.id);
  if (e) for (let i = 0; i < e.length; i += 2) t[e[i]] = e[i + 1];
  return { w: r.w, h: r.h, t, grav: r.cls === 'L' ? LOWG : 1, wind: r.wind, anchors: r.anchors, fields: r.fields };
}

function setTile(run: Run, idx: number, v: number): void {
  if (run.ghost) return;
  run.env.t[idx] = v;
  let e = run.edits.get(run.roomId);
  if (!e) { e = []; run.edits.set(run.roomId, e); }
  e.push(idx, v);
}

export function newRun(world: WorldDef): Run {
  const room = world.rooms[world.startRoom];
  const run: Run = {
    world, frame: 0, roomId: room.id, room, env: null as unknown as Env,
    player: newPlayer(world.startX, world.startY),
    edits: new Map(), hatches: new Set(), shutters: new Set(), taken: new Set(),
    visited: new Uint8Array(world.rooms.length), gateSeen: new Uint8Array(world.gates.length), gatePassed: new Uint8Array(world.gates.length),
    events: [], over: 0, roomFrames: 0, transition: null,
    stats: { rooms: 0, hurt: 0, pickups: 0, falls: 0, dealt: 0, kills: 0, shots: 0, bosses: 0 },
    weapon: world.startWeapon, mods: [], gun: buildGun(world.startWeapon, []), swapped: new Map(),
    foes: [], ps: [], es: [], hz: [], drops: [], beams: [], killed: new Set(), cleared: new Set(), cores: 0,
    fight: { state: 0, wave: 0, t: 0, floorY: 0, ceilY: 0, x0: 0, x1: 0, saved: [] },
    rs: world.seedN | 0, foeId: 1, burstN: 0, burstT: 0, burstAx: 1, burstAy: 0, echoQ: [], winT: 0, prevInp: 0, ghost: false, near: -1, causeOfDeath: '',
  };
  enterRoom(run, room.id);
  return run;
}

export function enterRoom(run: Run, id: number): void {
  const r = run.world.rooms[id];
  run.roomId = id; run.room = r;
  run.env = buildEnv(run, r);
  run.roomFrames = 0;
  if (!run.visited[id] && !run.ghost) { run.visited[id] = 1; run.stats.rooms++; }
  if (r.gate && !run.ghost) run.gateSeen[r.gate.id] = 1;
  enterCombat(run);
}

/** Close (or reopen) every doorway of the current room for an arena fight. Never saved: a fight restarts if you leave the game. */
export function lockTiles(run: Run, on: boolean): void {
  if (run.ghost) return;
  const r = run.room, t = run.env.t, ft = run.fight;
  if (on) {
    ft.saved.length = 0;
    const put = (x: number, y: number) => { const i = y * r.w + x; ft.saved.push(i, t[i]); t[i] = T.LOCK; };
    for (const d of r.doors) {
      if (d.side === SIDE.L) for (let y = d.pos - 3; y < d.pos; y++) put(0, y);
      else if (d.side === SIDE.R) for (let y = d.pos - 3; y < d.pos; y++) put(r.w - 1, y);
      else if (d.side === SIDE.U) for (let x = d.pos; x < d.pos + 4; x++) put(x, 0);
      else for (let x = d.pos; x < d.pos + 4; x++) put(x, r.h - 1);
    }
  } else {
    for (let i = 0; i < ft.saved.length; i += 2) t[ft.saved[i]] = ft.saved[i + 1];
    ft.saved.length = 0;
  }
}

export function setLoadout(run: Run, weapon: number, mods: number[]): void {
  run.weapon = weapon; run.mods = mods.slice(0, MAX_MODS); run.gun = buildGun(weapon, run.mods);
  run.burstN = 0; run.echoQ.length = 0;
}

/** A throwaway copy for looking ahead (shares the world and the room's tiles). */
export function cloneRun(run: Run): Run {
  return {
    ...run, player: { ...run.player }, events: [], ghost: true,
    foes: run.foes.map(f => ({ ...f, m: f.m.map(m => ({ ...m })) })), ps: run.ps.map(s => ({ ...s })), es: run.es.map(s => ({ ...s })), hz: run.hz.map(h => ({ ...h })),
    drops: run.drops.map(d => ({ ...d })), beams: [], fight: { ...run.fight, saved: [] }, echoQ: run.echoQ.slice(), stats: { ...run.stats },
    killed: run.killed, cleared: run.cleared, taken: run.taken, hatches: run.hatches, shutters: run.shutters, edits: run.edits, swapped: run.swapped,
  };
}

function overlapsTile(p: Player, tx: number, ty0: number, ty1: number): boolean {
  const hh = p.crouch ? CH : HH;
  return p.x + HW > tx * 16 && p.x - HW < tx * 16 + 16 && p.y + hh > ty0 * 16 && p.y - hh < ty1 * 16 + 16;
}

/** Open an obstacle's hatch for good. */
export function openHatch(run: Run, gateId: number, idx: number): void {
  const key = gateId * 4 + idx;
  if (run.hatches.has(key) || run.ghost) return;
  run.hatches.add(key);
  const g = run.world.gates[gateId];
  const r = run.world.rooms[g.room];
  const e = g.stamp.hatches[idx].edits;
  if (r.id === run.roomId) for (let i = 0; i < e.length; i += 3) setTile(run, (g.oy + e[i + 1]) * r.w + g.ox + e[i], e[i + 2]);
  else {
    let list = run.edits.get(r.id);
    if (!list) { list = []; run.edits.set(r.id, list); }
    for (let i = 0; i < e.length; i += 3) list.push((g.oy + e[i + 1]) * r.w + g.ox + e[i], e[i + 2]);
  }
}

/** Is this column past the whole obstacle? (Between the halves of a chained one there is a plate too: from there the second half is still to come.) */
function beyondAll(g: GateInst, x: number): boolean {
  const j = g.stamp.joints;
  for (let i = 0; i < j.length; i += 2) if (g.mirrored ? x >= g.ox + j[i] : x <= g.ox + j[i]) return false;
  return true;
}

export function openShutter(run: Run, sid: number): void {
  if (run.shutters.has(sid) || run.ghost) return;
  run.shutters.add(sid);
  for (const s of run.room.shutters) if (s.id === sid) run.env.t[s.y * run.room.w + s.x] = s.open;
}

function respawn(run: Run): void {
  const p = run.player;
  const keep = { abil: p.abil, s0: p.s0, s1: p.s1, s2: p.s2, hp: p.hp, maxHp: p.maxHp, safeX: p.safeX, safeY: p.safeY, safeG: p.safeG, fireCd: p.fireCd, heat: p.heat };
  const q = newPlayer(p.safeX, p.safeY);
  Object.assign(q, keep);
  for (let a = 0; a < ABILITIES.length; a++) if (q.abil & (1 << a) && a === 0) q.airj = 1;
  q.inv = 70; q.face = p.face;
  run.player = q;
}

/** Hurt the player (enemy hit or hazard). Returns true if the hit landed. */
export function hurtPlayer(run: Run, dmg: number, fromX: number, hazard: boolean): boolean {
  const p = run.player;
  if (run.over) return false;
  if (!hazard && (p.inv > 0 || p.dashIF > 0 || p.burrow)) return false;
  p.hp -= dmg; run.stats.hurt += dmg;
  run.events.push({ k: 'hurt', x: p.x, y: p.y, a: dmg });
  if (p.hp <= 0) { p.hp = 0; run.over = 1; run.causeOfDeath = hazard ? 'hazard' : 'enemy'; run.events.push({ k: 'death', x: p.x, y: p.y }); return true; }
  if (hazard) { run.stats.falls++; respawn(run); }
  else {
    p.inv = 60; p.hurtT = 14;
    p.vx = (p.x < fromX ? -1 : 1) * 2.2; p.vy = -2.6 * p.grav;
    p.dashT = 0; p.slam = 0; p.ram = 0; p.gs = 0; p.cling = 0; p.glide = 0; p.stun = 10;
  }
  return true;
}

const SAFE_FLOOR = new Uint8Array(24);
SAFE_FLOOR[T.SOLID] = 1; SAFE_FLOOR[T.SLICK] = 1;

function trackSafeGround(run: Run): void {
  const p = run.player, env = run.env;
  if (!isSettled(p) || p.grav < 0 || p.crouch) { p.safeT = 0; return; }
  if (++p.safeT < 6) return;
  // both feet on plain solid ground, nothing dangerous within a tile
  const ty = Math.floor((p.y + HH + 1) / 16), txa = Math.floor((p.x - HW) / 16), txb = Math.floor((p.x + HW - 0.01) / 16);
  if (ty >= env.h || txa < 1 || txb >= env.w - 1) return;
  if (!SAFE_FLOOR[env.t[ty * env.w + txa]] || !SAFE_FLOOR[env.t[ty * env.w + txb]]) return;
  for (let y = ty - 2; y <= ty; y++) for (let x = txa - 1; x <= txb + 1; x++) {
    if (y < 0) continue;
    const v = env.t[y * env.w + x];
    if (v === T.SPIKE || v === T.RIFT || v === T.MIST) return;
  }
  p.safeX = p.x; p.safeY = p.y; p.safeG = p.grav;
}

/** Leave through the side the player has crossed. Returns false if there is no door there (should not happen). */
function changeRoom(run: Run, side: number): boolean {
  const p = run.player, r = run.room;
  // global position decides the door
  const gx = r.cx * 512 + p.x, gy = r.cy * 288 + p.y;
  for (const d of r.doors) {
    if (d.side !== side) continue;
    if (side < 2) { const top = (d.pos - 3) * 16, bot = d.pos * 16; if (p.y < top - 8 || p.y > bot + 8) continue; }
    else { const l = d.pos * 16, rr = (d.pos + 4) * 16; if (p.x < l - 8 || p.x > rr + 8) continue; }
    if (d.kind === 1 && d.plateHere) openShutter(run, d.sid);
    const from = r.id;
    const to = run.world.rooms[d.to];
    enterRoom(run, to.id);
    p.x = gx - to.cx * 512; p.y = gy - to.cy * 288;
    // step clear of the seam so we do not bounce straight back
    if (side === SIDE.L) p.x = Math.min(p.x, to.w * 16 - 1); else if (side === SIDE.R) p.x = Math.max(p.x, 1);
    else if (side === SIDE.U) p.y = Math.min(p.y, to.h * 16 - 1); else p.y = Math.max(p.y, 1);
    p.safeX = p.x; p.safeY = p.y; p.safeT = 0;
    if (side < 2) {
      // remember the doorway as safe ground until something better comes along
      p.safeX = side === SIDE.L ? to.w * 16 - 24 : 24;
      p.safeY = to.doors[d.toDoor].pos * 16 - HH;
    }
    run.transition = { from, side };
    run.events.push({ k: 'room', x: p.x, y: p.y, a: to.id });
    return true;
  }
  return false;
}

const pev: PEvent[] = [];

/** Advance the run by one frame of input. */
export function stepRun(run: Run, inp: number): void {
  run.events.length = 0;
  run.transition = null;
  if (run.over) return;
  run.frame++; run.roomFrames++;
  const env = run.env, r = run.room;
  let p = run.player;
  pev.length = 0;
  stepPlayer(p, inp, env, pev);
  for (const e of pev) run.events.push(e);
  if (p.inv > 0) p.inv--;
  if (p.hurtT > 0) p.hurtT--;

  // breaking through brittle floors and cracked walls
  {
    const hh = p.crouch ? CH : HH;
    const x0 = Math.floor((p.x - HW) / 16), x1 = Math.floor((p.x + HW - 0.001) / 16), y0 = Math.floor((p.y - hh) / 16), y1 = Math.floor((p.y + hh - 0.001) / 16);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (tx < 0 || ty < 0 || tx >= env.w || ty >= env.h) continue;
      const v = env.t[ty * env.w + tx];
      if (v !== T.BRITTLE && v !== T.CRACKED) continue;
      if (run.ghost) continue; // a look-ahead copy may not edit the shared tiles (and this fill would never end if it cannot)
      // the whole slab goes
      const stack = [ty * env.w + tx];
      while (stack.length) {
        const i = stack.pop()!;
        if (env.t[i] !== v) continue;
        setTile(run, i, T.EMPTY);
        run.events.push({ k: 'break', x: (i % env.w) * 16 + 8, y: Math.floor(i / env.w) * 16 + 8, a: v });
        const ix = i % env.w;
        if (ix > 0) stack.push(i - 1); if (ix < env.w - 1) stack.push(i + 1);
        if (i >= env.w) stack.push(i - env.w); if (i + env.w < env.t.length) stack.push(i + env.w);
      }
    }
  }

  // hazards
  if (p.hazard) {
    if (p.hazard === 2) { run.stats.falls++; run.events.push({ k: 'mist', x: p.x, y: p.y }); respawn(run); run.player.inv = 30; }
    else hurtPlayer(run, 1, p.x, true);
    p = run.player;
    if (run.over) return;
  } else trackSafeGround(run);

  // pressure plates (a tall trigger, so they cannot be hopped over inside a passage)
  for (const pl of r.plates) {
    if (pl.kind === 0 ? run.hatches.has(pl.id * 4 + pl.idx) : run.shutters.has(pl.id)) continue;
    if (!overlapsTile(p, pl.x, pl.y - 2, pl.y)) continue;
    if (pl.kind === 0) { openHatch(run, pl.id, pl.idx); if (!run.ghost && beyondAll(r.gate!, pl.x)) run.gatePassed[pl.id] = 1; } else openShutter(run, pl.id);
    run.events.push({ k: 'plate', x: pl.x * 16 + 8, y: pl.y * 16 + 16, a: pl.kind });
  }
  // obstacles count as passed once we stand beyond them
  if (r.gate && !run.gatePassed[r.gate.id] && p.ground) {
    const g = r.gate, beyond = g.mirrored ? p.x < g.ox * 16 : p.x > (g.ox + g.stamp.w) * 16;
    if (beyond && !run.ghost) run.gatePassed[g.id] = 1;
  }

  // pickups: abilities, hearts and sigils are taken by touch; weapons and modifiers are a choice (press UP)
  run.near = -1;
  const upPressed = (inp & IN.U) !== 0 && (run.prevInp & IN.U) === 0;
  for (const pk of r.pickups) {
    if (run.taken.has(pk.gid) || run.ghost) continue;
    if (pk.after && !run.cleared.has(r.id)) continue;
    if (Math.abs(p.x - pk.x) > 12 || Math.abs(p.y - pk.y) > 18) continue;
    if (pk.kind === 'weapon' || pk.kind === 'mod') {
      run.near = pk.gid;
      if (!upPressed || !p.ground) continue;
      const here = run.swapped.get(pk.gid) ?? pk.id;
      if (pk.kind === 'weapon') {
        run.swapped.set(pk.gid, run.weapon);
        setLoadout(run, here, run.mods);
      } else if (run.mods.includes(here)) continue;
      else if (run.mods.length < MAX_MODS) { run.taken.add(pk.gid); setLoadout(run, run.weapon, [...run.mods, here]); }
      else { run.swapped.set(pk.gid, run.mods[0]); setLoadout(run, run.weapon, [...run.mods.slice(1), here]); }
      run.stats.pickups++;
      run.events.push({ k: 'pickup', x: pk.x, y: pk.y, a: here, s: pk.kind });
      continue;
    }
    run.taken.add(pk.gid); run.stats.pickups++;
    if (pk.kind === 'ability') {
      grantAbility(p, pk.id, ABILITIES[pk.id].active);
      p.hp = p.maxHp;
      run.events.push({ k: 'ability', x: pk.x, y: pk.y, a: pk.id });
    } else {
      if (pk.kind === 'maxhp') { p.maxHp++; p.hp = p.maxHp; }
      else if (pk.kind === 'core') { run.cores++; p.hp = p.maxHp; if (r.boss >= 0) run.stats.bosses++; }
      run.events.push({ k: 'pickup', x: pk.x, y: pk.y, a: pk.id, s: pk.kind });
    }
  }
  run.prevInp = inp;

  // fighting
  stepCombat(run, inp);
  p = run.player;
  if (run.over) return;
  if (run.winT > 0 && --run.winT === 0) { run.over = 2; run.events.push({ k: 'victory', x: p.x, y: p.y }); return; }

  // leaving the room
  const W = env.w * 16, H = env.h * 16;
  if (p.x < 0) { if (!changeRoom(run, SIDE.L)) p.x = 0; }
  else if (p.x >= W) { if (!changeRoom(run, SIDE.R)) p.x = W - 0.01; }
  else if (p.y < 0) { if (!changeRoom(run, SIDE.U)) { /* above an open ceiling door only */ } }
  else if (p.y >= H) { if (!changeRoom(run, SIDE.D)) p.y = H - 0.01; }
}

// ---- saving ----
export interface SaveData {
  v: number; seed: string; frame: number; roomId: number;
  player: Player; edits: [number, number[]][]; hatches: number[]; shutters: number[]; taken: number[];
  visited: number[]; gateSeen: number[]; gatePassed: number[]; stats: Run['stats'];
  weapon: number; mods: number[]; swapped: [number, number][]; killed: number[]; cleared: number[]; cores: number; rs: number;
  extra?: unknown;
}
export function saveRun(run: Run): SaveData {
  return {
    v: 1, seed: run.world.seed, frame: run.frame, roomId: run.roomId, player: { ...run.player },
    edits: [...run.edits].map(([k, v]) => [k, v.slice()]), hatches: [...run.hatches], shutters: [...run.shutters], taken: [...run.taken],
    visited: [...run.visited], gateSeen: [...run.gateSeen], gatePassed: [...run.gatePassed], stats: { ...run.stats },
    weapon: run.weapon, mods: run.mods.slice(), swapped: [...run.swapped], killed: [...run.killed], cleared: [...run.cleared], cores: run.cores, rs: run.rs,
  };
}
export function loadRun(world: WorldDef, s: SaveData): Run {
  const run = newRun(world);
  run.frame = s.frame; run.player = { ...newPlayer(0, 0), ...s.player };
  run.edits = new Map(s.edits.map(([k, v]) => [k, v.slice()])); run.hatches = new Set(s.hatches); run.shutters = new Set(s.shutters); run.taken = new Set(s.taken);
  run.visited = Uint8Array.from(s.visited); run.gateSeen = Uint8Array.from(s.gateSeen); run.gatePassed = Uint8Array.from(s.gatePassed);
  run.stats = { ...run.stats, ...s.stats };
  run.swapped = new Map(s.swapped); run.killed = new Set(s.killed); run.cleared = new Set(s.cleared); run.cores = s.cores; run.rs = s.rs;
  setLoadout(run, s.weapon, s.mods);
  enterRoom(run, s.roomId);
  return run;
}
void SOLID_T; void IN;
