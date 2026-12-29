// The whole test bot: walks the intended route with real inputs, fights what gets in the way,
// wins the arenas and bosses, collects what they leave, and finishes the run.
import { Run, stepRun, cloneRun } from '../sim/run';
import { clonePlayer, stepPlayer, isSettled } from '../sim/player';
import { IN } from '../core/consts';
import { search, Rect } from './search';
import { exitGoal, routeRooms } from './walker';
import { mouthCells, cellRect } from './roomcheck';
import { fightInput, newFightBot, FightBot } from './fighter';
import { los } from '../sim/combat';
import { MAX_MODS } from '../sim/arms';
import { PickupDef } from '../gen/types';

export interface PlayResult {
  ok: boolean; fail: string; frames: number; hp: number; maxHp: number; hurt: number; rooms: number; kills: number;
  fights: number; fightFrames: number; skirmishFrames: number; plans: number; states: number; cores: number; mods: number; lowHp: number; stalls: number;
}
export interface PlayHooks { onFrame?: (run: Run, inp: number, mode: string) => void; onPlan?: (run: Run, what: string, ok: boolean, states: number, frames: number) => void; }

function threat(run: Run): boolean {
  const p = run.player;
  for (const f of run.foes) {
    if (f.hp <= 0 || !f.awake || f.sealed) continue;
    if (Math.abs(f.x - p.x) < 130 && Math.abs(f.y - p.y) < 90 && los(run.env, f.x, f.y, p.x, p.y)) return true;
  }
  for (const s of run.es) if (Math.abs(s.x - p.x) < 60 && Math.abs(s.y - p.y) < 60) return true;
  return false;
}

export function autoplay(run: Run, maxFrames = 60 * 60 * 50, hooks?: PlayHooks): PlayResult {
  const w = run.world;
  const { rooms } = routeRooms(w);
  const res: PlayResult = { ok: false, fail: '', frames: 0, hp: 0, maxHp: 0, hurt: 0, rooms: 0, kills: 0, fights: 0, fightFrames: 0, skirmishFrames: 0, plans: 0, states: 0, cores: 0, mods: 0, lowHp: 99, stalls: 0 };
  const budget = new Map<number, number>(); // frames left for skirmishing in each ordinary room
  const skip = new Set<number>(); // pickups we could not reach
  let i = 0, stuck = 0;
  let bot: FightBot = newFightBot();
  const step = (inp: number, mode: string) => { stepRun(run, inp); if (run.player.hp < res.lowHp) res.lowHp = run.player.hp; if (hooks?.onFrame) hooks.onFrame(run, inp, mode); };
  const here = () => `room ${run.roomId} (${run.room.role}${run.room.gate ? ' ' + run.room.gate.spec.fam : ''}) at ${Math.round(run.player.x)},${Math.round(run.player.y)}`;

  const wanted = (pk: PickupDef): boolean => {
    if (run.taken.has(pk.gid) || skip.has(pk.gid)) return false;
    if (pk.after && !run.cleared.has(run.roomId)) return false;
    if (pk.kind === 'weapon') return false;
    if (pk.kind === 'mod') { const m = run.swapped.get(pk.gid) ?? pk.id; return run.mods.length < MAX_MODS && !run.mods.includes(m); }
    return true;
  };

  let lastFrame = -1, idle = 0, lastPick: PickupDef | null = null;
  while (run.frame < maxFrames) {
    if (run.over) break;
    // every pass must move the game on: one that does not is a plan that goes nowhere, so drop its target or wait a moment
    if (run.frame === lastFrame) {
      if (++idle >= 2) { if (lastPick) skip.add(lastPick.gid); else for (let k = 0; k < 10 && !run.over; k++) step(0, 'wait'); idle = 0; }
      if (idle === 0 && ++res.stalls > 400) { res.fail = `going nowhere in ${here()}`; break; }
    } else idle = 0;
    lastFrame = run.frame; lastPick = null;
    if (run.roomId !== rooms[i]) {
      if (rooms[i + 1] === run.roomId) i++;
      else if (i > 0 && rooms[i - 1] === run.roomId) i--;
      else {
        const fwd = rooms.indexOf(run.roomId, i), back = rooms.lastIndexOf(run.roomId, i);
        if (back >= 0) i = back; else if (fwd >= 0) i = fwd; else { res.fail = `lost in ${here()}`; break; }
      }
    }
    const r = run.room;
    // ---- arena or boss ----
    if (run.fight.state === 1 || run.fight.state === 2 || run.winT > 0) {
      const boss = run.foes.find(f => f.boss >= 0);
      if (boss && boss.sealed) { res.fail = `the last boss is sealed: ${run.cores}/${w.coresNeeded} sigils`; break; }
      res.fights++;
      bot = newFightBot();
      const f0 = run.frame, room = run.roomId;
      while (!run.over && run.roomId === room && (run.fight.state === 1 || run.fight.state === 2 || run.winT > 0) && run.frame < f0 + 60 * 300) step(run.winT > 0 ? 0 : fightInput(run, bot), 'fight');
      res.fightFrames += run.frame - f0;
      if (run.frame >= f0 + 60 * 300) { res.fail = `fight not finished in ${here()}`; break; }
      continue;
    }
    // ---- skirmish with whatever is close ----
    const left = budget.get(r.id) ?? 1500;
    if (left > 0 && threat(run)) {
      const f0 = run.frame, room = run.roomId;
      let calm = 0;
      while (!run.over && run.roomId === room && run.frame < f0 + Math.min(left, 420) && calm < 20) { step(fightInput(run, bot, 44), 'skirmish'); calm = threat(run) ? 0 : calm + 1; }
      budget.set(r.id, left - (run.frame - f0));
      res.skirmishFrames += run.frame - f0;
      continue;
    }
    // ---- where next: something to pick up here, or the next door ----
    let goal: Rect, bounds: Rect | undefined, what: string, pick: PickupDef | null = null;
    const pk = r.pickups.find(wanted);
    // (the goal box is the touch rule seen from the player's own box: centre within 12 across and 18 down of the pickup)
    if (pk) { pick = pk; lastPick = pk; goal = { x0: pk.x - 5, x1: pk.x + 5, y0: pk.y - 8, y1: pk.y + 7 }; what = 'pickup'; }
    else if (i === rooms.length - 1) { res.fail = `at the end of the route with nothing to do in ${here()}`; break; }
    else {
      const d = r.doors.find(dd => dd.to === rooms[i + 1]);
      if (!d) { res.fail = `no door from room ${r.id} to ${rooms[i + 1]}`; break; }
      ({ goal, bounds } = exitGoal(r, d)); what = 'door';
    }
    let needStand = pick !== null && (pick.kind === 'mod' || pick.kind === 'weapon');
    // Going back through an obstacle that was crossed without touching its plate (Blink and Drift can carry you over it): from
    // this side it is still shut, and the plate that opens it is close by. Step on that first, the last one there is before the others.
    if (r.gate) {
      const g = r.gate, mid = (g.ox + g.stamp.w / 2) * 16, near = (x: number) => (x < mid) !== g.mirrored;
      if (!near(run.player.x) && near((goal.x0 + goal.x1) / 2)) for (let h = g.stamp.hatches.length - 1; h >= 0; h--) {
        if (run.hatches.has(g.id * 4 + h)) continue;
        goal = cellRect(r, (g.oy + g.stamp.hatches[h].y) * r.w + g.ox + g.stamp.hatches[h].x); bounds = undefined;
        what = 'plate'; pick = null; needStand = true;
        break;
      }
    }
    const box = bounds ?? { x0: 0, y0: 0, x1: r.w * 16 - 0.01, y1: r.h * 16 - 0.01 };
    let plan = search(run.env, [clonePlayer(run.player)], { goal, bounds: box, needGround: needStand, upright: true, guided: true, weight: 2, wantPath: true, maxStates: 2500000 });
    res.plans++; res.states += plan.states;
    // Too much to see in one go, with an obstacle still to cross: walk to its near mouth, then through it, then think about the rest.
    if (!plan.ok && plan.capped && r.gate && isSettled(run.player)) {
      const m = mouthCells(r, r.gate), side = (x: number) => (x < (r.gate!.ox + r.gate!.stamp.w / 2) * 16) !== r.gate!.mirrored; // true = the near side
      const near = cellRect(r, m.near), here = side(run.player.x);
      if (here && !side((goal.x0 + goal.x1) / 2)) for (const leg of [cellRect(r, m.far), near]) {
        if (leg === near && Math.abs(run.player.x - (near.x0 + near.x1) / 2) < 12 && Math.abs(run.player.y - (near.y0 + near.y1) / 2) < 20) break; // (there already)
        const part = search(run.env, [clonePlayer(run.player)], { goal: leg, bounds: box, needGround: true, upright: true, guided: true, weight: 2, wantPath: true, maxStates: 2500000 });
        res.plans++; res.states += part.states;
        if (part.ok && part.path && part.path.length) { plan = part; what = leg === near ? 'obstacle' : 'far side'; pick = null; break; }
      }
    }
    if (hooks?.onPlan) hooks.onPlan(run, what, plan.ok, plan.states, plan.path ? plan.path.length : -1);
    if (!plan.ok || !plan.path) {
      // a plan made in mid-air (just through a door, say) proves nothing: come to rest and think again
      const room = run.roomId;
      if (!isSettled(run.player) && stuck < 8) { stuck++; for (let k = 0; k < 20 && !run.over && run.roomId === room; k++) step(threat(run) ? fightInput(run, bot, 30) : 0, 'wait'); continue; }
      if (pick && pick.kind !== 'ability') { skip.add(pick.gid); stuck = 0; continue; } // loot is optional
      if (stuck < 8) { stuck++; for (let k = 0; k < 20 && !run.over && run.roomId === room; k++) step(threat(run) ? fightInput(run, bot, 30) : 0, 'wait'); continue; }
      res.fail = `no way to the ${what} from ${here()}${plan.capped ? ' (search ran out)' : ''}`;
      break;
    }
    stuck = 0;
    // ---- walk the plan, watching for trouble ----
    const ghost = clonePlayer(run.player);
    const room = run.roomId;
    const path = plan.path;
    let broke = false;
    for (let k = 0; k < path.length; k++) {
      // look a little way ahead: if following the plan gets us hurt, deal with that first
      if ((k & 7) === 0 && (run.foes.length || run.es.length || run.hz.length) && (budget.get(room) ?? 1500) > 0) {
        const g = cloneRun(run);
        const hp = g.player.hp;
        for (let q = 0; q < 26 && k + q < path.length && !g.over && g.roomId === room; q++) stepRun(g, path[k + q]);
        if (g.player.hp < hp || g.over === 1) {
          const f0 = run.frame;
          for (let q = 0; q < 45 && !run.over && run.roomId === room; q++) step(fightInput(run, bot, 44), 'evade');
          budget.set(room, (budget.get(room) ?? 1500) - (run.frame - f0));
          res.skirmishFrames += run.frame - f0;
          broke = true; break;
        }
      }
      step(path[k], 'walk');
      if (run.over || run.roomId !== room) { broke = true; break; }
      stepPlayer(ghost, path[k], run.env, null);
      if (Math.abs(ghost.x - run.player.x) > 0.01 || Math.abs(ghost.y - run.player.y) > 0.01) { broke = true; break; }
    }
    if (run.over) break;
    if (!broke && pick && needStand) {
      // stand still on the pedestal and take it
      for (let k = 0; k < 30 && run.near !== pick.gid; k++) step(0, 'settle');
      if (run.near === pick.gid) { step(IN.U, 'take'); step(0, 'take'); if (run.mods.length) res.mods = run.mods.length; }
      if (!run.taken.has(pick.gid) && !run.swapped.has(pick.gid)) skip.add(pick.gid);
    } else if (!broke && pick) {
      // touching is enough, but the game needs a frame to notice (a reward appears the frame after the fight ends)
      for (let k = 0; k < 6 && !run.taken.has(pick.gid) && !run.over && run.roomId === room; k++) step(0, 'take');
    } else if (!broke && what === 'door') { for (let k = 0; k < 4 && run.roomId === room && !run.over; k++) step(0, 'walk'); }
  }
  res.ok = run.over === 2;
  if (!res.ok && !res.fail) res.fail = run.over === 1 ? `died in ${here()} (${run.causeOfDeath})` : 'ran out of time';
  res.frames = run.frame; res.hp = run.player.hp; res.maxHp = run.player.maxHp; res.hurt = run.stats.hurt; res.rooms = run.stats.rooms; res.kills = run.stats.kills; res.cores = run.cores;
  return res;
}
