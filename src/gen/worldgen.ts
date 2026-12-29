// World generation entry point: seed -> a complete, checked world.
// Deterministic: the same seed always yields the same world. Attempts that fail a
// guarantee are discarded and the next attempt (a fixed function of the seed) is tried.
import { lightRoom } from './lights';
import { parseSeed } from '../core/pool';
import { RNG, hashStr, mix, normalizeSeed } from '../core/rng';
import { populate } from './populate';
import { T, ABILITIES } from '../core/consts';
import { planWorld, GenFail, Plan, PRoom } from './layout';
import { buildRoom, Built } from './interior';
import { WorldDef, RoomDef, DoorDef, GateInst, RouteStep, SIDE } from './types';
import { RUN } from '../sim/player';

export { GenFail };
/** optional hook for tools: called with the reason each discarded attempt failed */
export let genLog: ((why: string) => void) | null = null;
export function setGenLog(f: ((why: string) => void) | null): void { genLog = f; }

const FRAMES_PER_TILE = 16 / RUN; // RUN is px per frame
const DOOR_FRAMES = 24;

function gateFrames(g: GateInst): number { return (g.stamp.w + g.stamp.h) * FRAMES_PER_TILE * 1.5; }

/** A calm spot of floor for a pedestal, chest or start point. */
function findSpot(r: PRoom, b: Built, w: number, h: number, area: number, from: Float32Array, lo: number, hi: number): { x: number; y: number } {
  const want = (lo + hi) >> 1;
  let best = -1, bestScore = 1e9;
  for (let x = Math.max(4, lo); x <= Math.min(w - 5, hi); x++) {
    const gy = b.ground[x];
    if (gy < 3) continue;
    const c = (gy - 1) * w + x;
    if (b.nav.stand[c] !== 2 || !(from[c] < Infinity)) continue;
    if (b.t[gy * w + x] !== T.SOLID) continue;
    let flat = 0;
    for (const dx of [-2, -1, 1, 2]) if (b.ground[x + dx] === gy && b.t[(gy - 1) * w + x + dx] === T.EMPTY) flat++;
    if (b.t[(gy - 2) * w + x] !== T.EMPTY || b.t[(gy - 3) * w + x] !== T.EMPTY) continue;
    const score = Math.abs(x - want) + (4 - flat) * 8;
    if (score < bestScore) { bestScore = score; best = x; }
  }
  if (best < 0) throw new GenFail(`no feature spot in room ${r.id} (${r.role}) cols ${lo}-${hi} of ${w} ${r.gate ? r.gate.spec.fam : ''} doors ${r.doors.map(d => 'LRUD'[d.side] + d.pos + 'a' + d.area).join(' ')}`);
  return { x: best * 16 + 8, y: b.ground[best] * 16 };
}

interface Edge { to: number; f: number; gate: number; fwd: boolean; shutter: number; plateSide: boolean; }

/** Door-level graph of the whole world: node = (room, door). */
class DoorGraph {
  base: number[] = []; n = 0;
  adj: Edge[][] = [];
  constructor(public rooms: RoomDef[]) {
    for (const r of rooms) { this.base.push(this.n); this.n += r.doors.length; }
    for (let i = 0; i < this.n; i++) this.adj.push([]);
    for (const r of rooms) {
      const b = this.base[r.id];
      for (let i = 0; i < r.doors.length; i++) {
        const d = r.doors[i];
        // through the door
        this.adj[b + i].push({ to: this.base[d.to] + d.toDoor, f: DOOR_FRAMES, gate: -1, fwd: false, shutter: d.kind === 1 ? d.sid : -1, plateSide: d.plateHere });
        for (let j = 0; j < r.doors.length; j++) {
          if (i === j) continue;
          const e = r.doors[j];
          if (d.area === e.area) this.adj[b + i].push({ to: b + j, f: r.times[i][j], gate: -1, fwd: false, shutter: -1, plateSide: false });
          else if (r.gate) this.adj[b + i].push({ to: b + j, f: r.toMouth[i] + gateFrames(r.gate) + r.fromMouth[j], gate: r.gate.id, fwd: d.area === 0, shutter: -1, plateSide: false });
        }
      }
    }
  }
  /** Shortest frames from a set of nodes. `canFwd(gate)`: may cross near->far; shutters in `open` pass both ways. */
  dijkstra(starts: number[], canFwd: (gate: number) => boolean, open: Set<number>, allowed?: (room: number) => boolean): { dist: Float64Array; prev: Int32Array } {
    const dist = new Float64Array(this.n).fill(Infinity), prev = new Int32Array(this.n).fill(-1);
    const done = new Uint8Array(this.n);
    for (const s of starts) dist[s] = 0;
    for (;;) {
      let u = -1, best = Infinity;
      for (let i = 0; i < this.n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      if (u < 0) break;
      done[u] = 1;
      for (const e of this.adj[u]) {
        if (e.gate >= 0 && e.fwd && !canFwd(e.gate)) continue;
        if (e.shutter >= 0 && !e.plateSide && !open.has(e.shutter)) continue;
        if (allowed && !allowed(this.roomOf(e.to))) continue;
        const nd = best + e.f;
        if (nd < dist[e.to]) { dist[e.to] = nd; prev[e.to] = u; }
      }
    }
    return { dist, prev };
  }
  roomOf(node: number): number { let lo = 0, hi = this.base.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.base[m] <= node) lo = m; else hi = m - 1; } return lo; }
}

function assemble(plan: Plan, rng: RNG): { rooms: RoomDef[]; gates: GateInst[]; nPickups: number } {
  const rooms: RoomDef[] = [];
  const gates: GateInst[] = [];
  let gid = 0;
  for (const r of plan.rooms) {
    const b = buildRoom(r, rng.fork('room' + r.id));
    const w = r.cw * 32, h = r.ch * 18;
    const t = b.t;
    const doors: DoorDef[] = r.doors.map(d => ({ side: d.side, pos: d.pos, to: d.to, toDoor: d.toDoor, kind: d.kind, plateHere: d.plateHere, area: d.area, sid: d.sid }));
    let gate: GateInst | null = null;
    const anchors: number[] = [];
    const fields: number[] = [];
    const plates: RoomDef['plates'] = [];
    const shutters: RoomDef['shutters'] = [];
    if (r.gate && b.stamp) {
      gate = { id: gates.length, room: r.id, spec: r.gate.spec, req: r.gate.req, held: r.gate.held, cls: r.gate.cls, ox: b.ox, oy: b.oy, mirrored: r.gate.dirX < 0, stamp: b.stamp, purpose: r.gate.purpose, zone: r.zone };
      gates.push(gate);
      for (let i = 0; i < b.stamp.anchors.length; i += 2) anchors.push(b.stamp.anchors[i] + b.ox * 16, b.stamp.anchors[i + 1] + b.oy * 16);
      for (let i = 0; i < b.stamp.fields.length; i += 4) fields.push((b.stamp.fields[i] + b.ox) * 16, (b.stamp.fields[i + 1] + b.oy) * 16, (b.stamp.fields[i + 2] + b.ox) * 16, (b.stamp.fields[i + 3] + b.oy) * 16);
      b.stamp.hatches.forEach((hh, idx) => plates.push({ x: b.ox + hh.x, y: b.oy + hh.y, id: gate!.id, kind: 0, idx }));
    }
    // loop-closing shutters: shut on the far side, a plate on the side they open from
    for (const d of r.doors) {
      if (d.kind !== 1) continue;
      if (d.plateHere) {
        if (d.side === SIDE.L) plates.push({ x: 2, y: d.pos - 1, id: d.sid, kind: 1, idx: 0 });
        else if (d.side === SIDE.R) plates.push({ x: w - 3, y: d.pos - 1, id: d.sid, kind: 1, idx: 0 });
        else if (d.side === SIDE.U) plates.push({ x: d.pos + 1, y: 0, id: d.sid, kind: 1, idx: 0 });
        else plates.push({ x: d.pos + 1, y: h - 2, id: d.sid, kind: 1, idx: 0 });
      } else {
        const put = (x: number, y: number, open: number) => { t[y * w + x] = T.SHUT; shutters.push({ x, y, id: d.sid, open }); };
        if (d.side === SIDE.L) for (let y = d.pos - 3; y < d.pos; y++) put(0, y, T.EMPTY);
        else if (d.side === SIDE.R) for (let y = d.pos - 3; y < d.pos; y++) put(w - 1, y, T.EMPTY);
        else if (d.side === SIDE.U) for (let x = d.pos; x < d.pos + 4; x++) put(x, 0, T.EMPTY);
        else for (let x = d.pos; x < d.pos + 4; x++) put(x, h - 1, T.ONEWAY);
      }
    }
    // feature spot
    let spot = { x: w * 8, y: h * 8 };
    const pickups: RoomDef['pickups'] = [];
    const nearLeft = !r.gate || r.gate.dirX > 0;
    const partRange = (area: number): [number, number] => {
      if (!b.stamp) return [1, w - 2];
      const left = (area === 0) === nearLeft;
      return left ? [1, b.ox - 3] : [b.ox + b.stamp.w + 2, w - 2];
    };
    const fromArea = (area: number): Float32Array => {
      const i = r.doors.findIndex(d => d.area === area);
      if (i >= 0) return b.dists[i];
      return (area === 0 ? b.fromNear : b.fromFar)!;
    };
    // inside the obstacle's own entrance / exit passage: always flat, always reachable
    const mouthSpot = (near: boolean) => {
      const st = b.stamp!;
      const atLeft = near === nearLeft;
      return { x: (b.ox + (atLeft ? 1 : st.w - 2)) * 16 + 8, y: (b.oy + (near ? st.nearY : st.farY)) * 16 };
    };
    if (r.feature === 'shrine') {
      // the pedestal stands at the mouth of the obstacle it teaches
      spot = mouthSpot(true);
      pickups.push({ gid: gid++, kind: 'ability', id: r.ability, x: spot.x, y: spot.y - 14 });
    } else if (r.feature === 'cache') {
      const [lo, hi] = partRange(1);
      try { spot = findSpot(r, b, w, h, 1, fromArea(1), lo, hi); } catch (e) { if (!(e instanceof GenFail)) throw e; spot = mouthSpot(false); }
      pickups.push({ gid: gid++, kind: 'cache', id: 0, x: spot.x, y: spot.y - 14 });
    } else if (r.feature === 'start') {
      spot = findSpot(r, b, w, h, 0, b.dists[0], 6, w - 7);
    } else if (r.feature) {
      // arenas: centre of the floor
      let gx = w >> 1; while (gx < w - 2 && b.ground[gx] < 0) gx++;
      spot = { x: gx * 16 + 8, y: b.ground[gx] * 16 };
    }
    const n = r.doors.length;
    const toMouth: number[] = [], fromMouth: number[] = [];
    for (let i = 0; i < n; i++) {
      if (!r.gate) { toMouth.push(0); fromMouth.push(0); continue; }
      const c = r.doors[i].area === 0 ? b.nearCell : b.farCell;
      toMouth.push(b.dists[i][c]);
      fromMouth.push((r.doors[i].area === 0 ? b.fromNear : b.fromFar)![b.doorCells[i]]);
    }
    rooms.push({
      id: r.id, cx: r.cx, cy: r.cy, cw: r.cw, ch: r.ch, w, h, biome: r.biome, cls: r.cls, wind: r.wind, zone: r.zone, role: r.role,
      t, doors, gate, pickups, spawns: [], anchors, fields, props: [], lights: [], boss: -1, arena: r.feature === 'boss' || r.feature === 'arena' || r.feature === 'final',
      seedN: rng.fork('roomseed' + r.id).u32(), doorCells: b.doorCells, plates, shutters, times: b.times, toMouth, fromMouth,
      feature: r.feature, spot, held: r.held, pre: r.pre, ground: b.ground, ceil: b.ceil,
    });
  }
  return { rooms, gates, nPickups: gid };
}

/**
 * Structural guarantees, checked on the finished world:
 *  - playing in order, every ability and the final room can be reached;
 *  - abilities cannot be reached out of order by movement alone;
 *  - from every door of every room the start can be reached with no abilities at all
 *    (so no drop, shutter or sequence break can strand the player);
 *  - after each loop closes, the next threshold is less than a minute away.
 * Returns the intended route.
 */
function checkAndRoute(plan: Plan, rooms: RoomDef[], gates: GateInst[]): { route: RouteStep[]; backtrack: number[]; routeSecs: number } {
  const G = new DoorGraph(rooms);
  const node = (room: number, door: number) => G.base[room] + door;
  const startNodes = rooms[plan.startRoom].doors.map((_, i) => node(plan.startRoom, i));

  // free return: reverse reachability with no abilities and no shutters opened
  {
    const none = G.dijkstra(startNodes, () => false, new Set());
    // every node must be able to reach the start: run the search on the reversed graph
    const radj: number[][] = Array.from({ length: G.n }, () => []);
    for (let u = 0; u < G.n; u++) for (const e of G.adj[u]) {
      if (e.gate >= 0 && e.fwd) continue;
      if (e.shutter >= 0 && !e.plateSide) continue;
      if (!(e.f < Infinity)) continue;
      radj[e.to].push(u);
    }
    const seen = new Uint8Array(G.n); const st = [...startNodes];
    for (const s of st) seen[s] = 1;
    while (st.length) { const u = st.pop()!; for (const v of radj[u]) if (!seen[v]) { seen[v] = 1; st.push(v); } }
    for (let i = 0; i < G.n; i++) if (!seen[i]) throw new GenFail('a room cannot return to the start: ' + G.roomOf(i));
    void none;
  }

  const shrineOf: number[] = [], entryOf: number[] = [], thresholdOf: number[] = [];
  for (const r of rooms) {
    if (r.feature === 'shrine') shrineOf[r.zone] = r.id;
    if (r.role === 'entry') entryOf[r.zone] = r.id;
    if (r.role === 'threshold') thresholdOf[r.zone] = r.id;
  }
  const route: RouteStep[] = [];
  const backtrack: number[] = [];
  let have = 0;
  const open = new Set<number>();
  const canFwd = (g: number) => gates[g].req.every(a => have & (1 << a));
  let at = startNodes;
  let total = 0;
  const pathTo = (target: number, kind: string, ability: number, gate: number, label: string): void => {
    const { dist, prev } = G.dijkstra(at, canFwd, open);
    let best = -1;
    for (let i = 0; i < rooms[target].doors.length; i++) { const n = node(target, i); if (best < 0 || dist[n] < dist[best]) best = n; }
    if (best < 0 || !(dist[best] < Infinity)) throw new GenFail(`route: cannot reach ${label}`);
    const path: number[] = [];
    for (let u = best; u >= 0; u = prev[u]) { const rm = G.roomOf(u); if (path[path.length - 1] !== rm) path.push(rm); }
    path.reverse();
    // walking the path opens the shutters we pass from their plate side
    for (let u = best; u >= 0 && prev[u] >= 0; u = prev[u]) for (const e of G.adj[prev[u]]) if (e.to === u && e.shutter >= 0 && e.plateSide) open.add(e.shutter);
    total += dist[best];
    route.push({ kind, room: target, ability, gate, label, path, secs: Math.round(dist[best] / 60) });
    at = rooms[target].doors.map((_, i) => node(target, i));
  };
  const gateLabel = (room: number) => rooms[room].gate!.req.map(a => ABILITIES[a].name).join(' and ') + ' gate';
  route.push({ kind: 'start', room: plan.startRoom, ability: -1, gate: -1, label: 'Start', path: [plan.startRoom], secs: 0 });
  for (let k = 1; k <= 5; k++) {
    const A = plan.abilities[k - 1];
    // the next ability must not be reachable yet by any later-zone route
    if (k >= 2) pathTo(thresholdOf[k], 'gate', plan.abilities[k - 2], rooms[thresholdOf[k]].gate!.id, gateLabel(thresholdOf[k]));
    {
      // out-of-order check: with what we hold, no later shrine is reachable
      const { dist } = G.dijkstra(at, canFwd, open);
      for (let z = k + 1; z <= 5; z++) for (let i = 0; i < rooms[shrineOf[z]].doors.length; i++) {
        const d = rooms[shrineOf[z]].doors[i];
        if (d.area === 0 && dist[node(shrineOf[z], i)] < Infinity) throw new GenFail('abilities reachable out of order');
      }
    }
    pathTo(shrineOf[k], 'ability', A, -1, ABILITIES[A].name);
    // the pedestal is on the near side: the door we arrive by must be too
    have |= 1 << A;
    // on round the loop: the room whose shutter opens back onto the entry
    const E = rooms[entryOf[k]];
    const sd = E.doors.find(d => d.kind === 1)!;
    const last = rooms[sd.to];
    if (last.arena) pathTo(last.id, last.feature === 'boss' ? 'boss' : 'arena', -1, -1, last.feature === 'boss' ? 'Warden' : 'Ambush');
    else pathTo(last.id, 'loop', -1, -1, 'Loop');
    // step through the shutter
    open.add(sd.sid);
    at = [node(E.id, E.doors.indexOf(sd))];
    // backtrack: from here to the next threshold through rooms already visited
    const nextT = k < 5 ? thresholdOf[k + 1] : thresholdOf[6];
    const parentDoor = rooms[nextT].doors.findIndex(d => d.area === 0);
    const { dist } = G.dijkstra(at, canFwd, open);
    const bt = dist[node(nextT, parentDoor)];
    if (!(bt < Infinity)) throw new GenFail('next threshold unreachable');
    backtrack.push(Math.round(bt / 60));
    if (bt > 60 * 60) throw new GenFail(`backtrack too long after loop ${k}: ${Math.round(bt / 60)} s (${plan.style})`);
  }
  pathTo(thresholdOf[6], 'gate', plan.abilities[4], rooms[thresholdOf[6]].gate!.id, gateLabel(thresholdOf[6]));
  pathTo(plan.finalRoom, 'final', -1, -1, 'The Heart');
  return { route, backtrack, routeSecs: Math.round(total / 60) };
}

/**
 * Each lobe teaches in order: introduction, then at least one test, then its sigil, and there is no way round,
 * whatever order the player goes in. Lobes 2 to 5 also combine: a test that needs the lobe's ability and an earlier
 * one stands before the sigil, or at the way out, before the next lobe's shrine (after lobe 5, before the last boss).
 * The layout builds it so (the ring has one way in past the shrine, `buildShortcuts` opens no other, and
 * `planExit` combines where the ring did not); this looks at the finished graph in case a later change to the
 * layout lets one in, and throws the world away if so.
 * (Every winning run needs all five sigils, so every winning run is taught all five abilities.)
 */
function checkLessons(plan: Plan, rooms: RoomDef[], gates: GateInst[]): void {
  const G = new DoorGraph(rooms);
  const start = rooms[plan.startRoom].doors.map((_, i) => G.base[plan.startRoom] + i);
  const shrines = rooms.filter(r => r.feature === 'shrine');
  /** Can some door of `target`, on side `area` of its obstacle, be reached in any order of play without crossing the obstacles in `shut`? */
  const around = (shut: Set<number>, target: RoomDef, area: number): boolean => {
    let have = 0;
    for (;;) {
      const { dist } = G.dijkstra(start, g => !shut.has(g) && gates[g].req.every(a => have & (1 << a)), new Set());
      const at = (r: RoomDef, side: number) => r.doors.some((d, i) => d.area === side && dist[G.base[r.id] + i] < Infinity);
      if (at(target, area)) return true;
      let got = have;
      for (const s of shrines) if (at(s, 0)) got |= 1 << s.pickups[0].id;
      if (got === have) return false;
      have = got;
    }
  };
  for (let k = 1; k <= 5; k++) {
    const intro = gates.find(g => g.zone === k && g.purpose === 'intro'), sigil = rooms.find(r => r.zone === k && r.arena);
    const tests = gates.filter(g => g.zone === k && (g.purpose === 'test' || g.purpose === 'combo'));
    if (!intro || !sigil || !tests.length) throw new GenFail(`lobe ${k} lacks a lesson`);
    if (around(new Set([intro.id]), rooms[intro.room], 1)) throw new GenFail(`lobe ${k}: a way round the introduction`);
    if (around(new Set(tests.map(g => g.id)), sigil, 0)) throw new GenFail(`lobe ${k}: a way round the tests`);
    if (k < 2) continue;
    const inside = tests.filter(g => g.purpose === 'combo'), exit = gates.filter(g => g.zone === k + 1 && g.purpose === 'threshold' && g.req.length > 1);
    const held = (gs: GateInst[], target: RoomDef) => gs.length > 0 && !around(new Set(gs.map(g => g.id)), target, 0);
    if (!held(inside, sigil) && !held(exit, k < 5 ? shrines.find(r => r.zone === k + 1)! : rooms[plan.finalRoom])) throw new GenFail(`lobe ${k}: no combined test`);
  }
}

export function generateWorld(seedInput: string): WorldDef {
  const { seed, pool } = parseSeed(seedInput);
  const seedN = hashStr(seed);
  const t0 = Date.now();
  let lastErr = '';
  for (let attempt = 0; attempt < 400; attempt++) {
    const rng = new RNG(mix(seedN, attempt));
    try {
      const plan = planWorld(rng.fork('plan'), pool.ab);
      const { rooms, gates, nPickups } = assemble(plan, rng.fork('rooms'));
      const { route, backtrack, routeSecs } = checkAndRoute(plan, rooms, gates);
      checkLessons(plan, rooms, gates);
      const start = rooms[plan.startRoom];
      const pop = populate(rooms, plan.abilities, plan.zoneBiome, plan.finalRoom, nPickups, rng.fork('populate'), pool);
      for (const r of rooms) lightRoom(r);
      return {
        seed, seedN, pool, abilities: plan.abilities, biomes: plan.biomes, rooms, gates,
        startRoom: plan.startRoom, startX: start.spot.x, startY: start.spot.y - 10,
        route, zoneBiome: plan.zoneBiome, nShutters: plan.nShutters, nPickups: pop.nPickups, finalRoom: plan.finalRoom,
        style: plan.style, genMs: Date.now() - t0, attempt, backtrack, routeSecs,
        bestiary: pop.bestiary, bosses: pop.bosses, zoneFoes: pop.zoneFoes, startWeapon: pop.startWeapon, coresNeeded: pop.coresNeeded,
      };
    } catch (e) {
      if (!(e instanceof GenFail)) throw e;
      lastErr = e.message;
      if (genLog) genLog(e.message);
    }
  }
  throw new Error(`world generation failed for seed ${seed}: ${lastErr}`);
}
