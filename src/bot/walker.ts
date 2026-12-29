// The movement half of the test bot: follows the intended route through a real run,
// planning each stretch with the physics search and then pressing the same buttons a
// player would. Combat is layered on top of this elsewhere.
import { Run, stepRun } from '../sim/run';
import { clonePlayer, stepPlayer, isSettled, Player, HW, HH } from '../sim/player';
import { search, Rect } from './search';
import { RoomDef, DoorDef, SIDE, WorldDef } from '../gen/types';

export function exitGoal(r: RoomDef, d: DoorDef): { goal: Rect; bounds: Rect } {
  const W = r.w * 16, H = r.h * 16;
  // stay inside the room: crossing any other edge would be a different door
  const bounds: Rect = { x0: 0, y0: 0, x1: W - 0.01, y1: H - 0.01 };
  let goal: Rect;
  if (d.side === SIDE.L) goal = { x0: -40, x1: -HW - 0.5, y0: (d.pos - 3) * 16, y1: d.pos * 16 };
  else if (d.side === SIDE.R) goal = { x0: W + HW + 0.5, x1: W + 40, y0: (d.pos - 3) * 16, y1: d.pos * 16 };
  else if (d.side === SIDE.U) { goal = { x0: d.pos * 16 + 2, x1: (d.pos + 4) * 16 - 2, y0: -90, y1: -HH - 20 }; bounds.y0 = -70; } // rising well clear of the hatch above
  else goal = { x0: d.pos * 16, x1: (d.pos + 4) * 16, y0: H + HH + 0.5, y1: H + 40 };
  return { goal, bounds };
}

/** Flatten the world's intended route into the list of rooms to walk, with the things to do on the way. */
export function routeRooms(w: WorldDef): { rooms: number[]; grab: Map<number, number> } {
  const rooms: number[] = [];
  const grab = new Map<number, number>(); // index into rooms -> pickup gid to collect there
  for (const s of w.route) {
    for (const id of s.path) if (rooms[rooms.length - 1] !== id) rooms.push(id);
    if (s.kind === 'ability') grab.set(rooms.length - 1, w.rooms[s.room].pickups[0].gid);
  }
  return { rooms, grab };
}

const DBG = (): ((s: string) => void) | undefined => (globalThis as { WALKDBG?: (s: string) => void }).WALKDBG;

export interface WalkResult { ok: boolean; frames: number; fail: string; plans: number; states: number; replans: number; roomsWalked: number; }

export interface WalkHooks { onFrame?: (run: Run, inp: number) => void; }

/** Run inputs until done; returns false if the world diverged from the plan (then we replan). */
function execute(run: Run, path: number[], hooks?: WalkHooks): boolean {
  const ghost = clonePlayer(run.player);
  const room = run.roomId;
  for (const inp of path) {
    stepRun(run, inp);
    if (hooks?.onFrame) hooks.onFrame(run, inp);
    if (run.over) return false;
    if (run.roomId !== room) return true; // through the door: plan the next room from where we really are
    stepPlayer(ghost, inp, run.env, null);
    if (Math.abs(ghost.x - run.player.x) > 0.01 || Math.abs(ghost.y - run.player.y) > 0.01) return false;
  }
  return true;
}

export function walkRoute(run: Run, maxFrames = 60 * 60 * 30, hooks?: WalkHooks): WalkResult {
  const w = run.world;
  const { rooms, grab } = routeRooms(w);
  const res: WalkResult = { ok: false, frames: 0, fail: '', plans: 0, states: 0, replans: 0, roomsWalked: 0 };
  let i = 0, stuck = 0;
  const idle = (n: number) => { for (let k = 0; k < n && !run.over; k++) { stepRun(run, 0); if (hooks?.onFrame) hooks.onFrame(run, 0); } };
  while (run.frame < maxFrames) {
    if (run.over) { res.fail = 'died'; break; }
    // where are we on the route?
    if (run.roomId !== rooms[i]) {
      // (the route can pass through the same room several times: prefer the step ahead, then the one behind)
      if (rooms[i + 1] === run.roomId) i++;
      else if (i > 0 && rooms[i - 1] === run.roomId) i--;
      else {
        const fwd = rooms.indexOf(run.roomId, i), back = rooms.lastIndexOf(run.roomId, i);
        if (back >= 0) i = back; else if (fwd >= 0) i = fwd; else { res.fail = `lost in room ${run.roomId}`; break; }
      }
    }
    const r = run.room;
    let goal: Rect, bounds: Rect | undefined, needGround = false;
    const want = grab.get(i);
    let what: string;
    if (want !== undefined && !run.taken.has(want)) {
      const pk = r.pickups.find(p => p.gid === want)!;
      goal = { x0: pk.x - 6, x1: pk.x + 6, y0: pk.y - 8, y1: pk.y + 14 };
      what = 'pickup';
    } else if (i === rooms.length - 1) { res.ok = true; break; }
    else {
      const d = r.doors.find(dd => dd.to === rooms[i + 1]);
      if (!d) { res.fail = `no door from room ${r.id} to ${rooms[i + 1]}`; break; }
      ({ goal, bounds } = exitGoal(r, d));
      what = 'door';
    }
    const plan = search(run.env, [clonePlayer(run.player)], { goal, bounds: bounds ?? { x0: 0, y0: 0, x1: r.w * 16 - 0.01, y1: r.h * 16 - 0.01 }, needGround, upright: true, guided: true, weight: 2, wantPath: true, maxStates: 2500000 });
    res.plans++; res.states += plan.states;
    if (DBG()) DBG()!(`room ${r.id} ${what} from ${run.player.x.toFixed(1)},${run.player.y.toFixed(1)} g=${run.player.ground} grav=${run.player.grav} vy=${run.player.vy.toFixed(2)} slam=${run.player.slam} -> ok=${plan.ok} states=${plan.states} len=${plan.path?.length}`);
    if (!plan.ok || !plan.path) {
      if (!isSettled(run.player) && stuck < 6) { stuck++; idle(20); continue; }
      res.fail = `no way to the ${what} in room ${r.id} (${r.role}${r.gate ? ' ' + r.gate.spec.fam + '(' + r.gate.spec.p + ')' + r.gate.spec.variant + (r.gate.spec.then ? '+' + r.gate.spec.then.fam : '') : ''}) from ${Math.round(run.player.x)},${Math.round(run.player.y)}${plan.capped ? ' (capped)' : ''}`;
      break;
    }
    stuck = 0;
    const before = run.roomId;
    const clean = execute(run, plan.path, hooks);
    if (!clean) res.replans++;
    if (DBG()) DBG()!(`   executed clean=${clean} now room ${run.roomId} at ${run.player.x.toFixed(1)},${run.player.y.toFixed(1)}`);
    if (run.roomId !== before) res.roomsWalked++;
    else if (what === 'door' && clean) {
      // the plan ended at the threshold: let momentum carry us through, then look again
      idle(4);
    }
  }
  if (!res.ok && !res.fail) res.fail = 'ran out of time';
  res.frames = run.frame;
  return res;
}
void HH; void ({} as Player);
