// The fighting half of the test bot. It plays through the same controls as a person:
// every few frames it tries a handful of short plans on a throwaway copy of the fight
// (run left, jump, dash through, glide, slam...) and commits to the one that comes out best.
import { Run, cloneRun, stepRun } from '../sim/run';
import { IN, AB, T, SOLID_T } from '../core/consts';
import { slotBit, HW, HH, tileAt, clonePlayer } from '../sim/player';
import { search } from './search';
import { Foe, HZ, refugeDist, wallHolds } from '../sim/combat';
import { SF } from '../sim/arms';
import { ARMOR, DEF, ATK, TRIG, MOVE } from '../sim/foes';

interface Policy {
  name: string;
  dir: number; // -1 0 1, held throughout (after `turn` frames it stops if turnOnly)
  stopAt: number; // frame at which the direction is released (999 = never)
  jumpAt: number; jumpHold: number; // first jump: frame pressed (-1 none), frames held
  jump2: number; hold2: number; // a second press (air jump, glide, wall kick)
  pre: number; preN: number; // input held for the first preN frames instead (coil wind-up, run-up)
  tap: number; tapAt: number; // a one-frame extra input (ability button with its direction)
  hold: number; // extra bits held throughout (ram, tether, climbing up)
  goX: number; // walk to this x during those first preN frames and wait there (-1: do not)
}
const P0: Policy = { name: '', dir: 0, stopAt: 999, jumpAt: -1, jumpHold: 0, jump2: -1, hold2: 0, pre: 0, preN: 0, tap: 0, tapAt: 0, hold: 0, goX: -1 };
const mk = (name: string, o: Partial<Policy>): Policy => ({ ...P0, ...o, name });
const dbit = (d: number) => (d < 0 ? IN.L : d > 0 ? IN.R : 0);

function target(run: Run, skip = -1): Foe | null {
  const p = run.player;
  let best: Foe | null = null, bd = 1e9;
  for (const f of run.foes) {
    if (f.hp <= 0 || f.sealed || f.id === skip) continue;
    const d = Math.abs(f.x - p.x) + Math.abs(f.y - p.y) * 1.5 - (f.boss >= 0 ? 400 : 0) - (f.awake ? 60 : 0);
    if (d < bd) { bd = d; best = f; }
  }
  return best;
}

function policyInput(run: Run, pol: Policy, k: number, tgt: Foe | null, fire: boolean): number {
  const p = run.player;
  let inp = 0, jumpEdge = false;
  const free = k >= pol.preN || pol.goX >= 0; // (hands free to turn and aim: not while winding something up)
  if (k < pol.preN) {
    inp = pol.pre;
    if (pol.goX >= 0 && Math.abs(pol.goX - p.x) > 3) { inp |= dbit(pol.goX - p.x); if (Math.abs(p.vx) < 0.3 && (k & 15) > 7) inp |= IN.JUMP; } // (a step in the way: hop up it)
  } else {
    const kk = k - pol.preN;
    if (kk < pol.stopAt) inp |= dbit(pol.dir);
    inp |= pol.hold;
    if (pol.jumpAt >= 0 && kk >= pol.jumpAt && kk < pol.jumpAt + pol.jumpHold) { inp |= IN.JUMP; jumpEdge = kk === pol.jumpAt; }
    if (pol.jump2 >= 0 && kk >= pol.jump2 && kk < pol.jump2 + pol.hold2) { inp |= IN.JUMP; jumpEdge = jumpEdge || kk === pol.jump2; }
    if (pol.tap && kk === pol.tapAt) inp |= pol.tap;
  }
  if (free) {
    // standing or drifting without a direction held: tap toward the target now and then so shots go its way
    if (tgt && !(inp & (IN.L | IN.R)) && (k < pol.preN || !pol.hold) && !p.cling && !p.burrow && (k & 7) === 0 && Math.sign(tgt.x - p.x) === -p.face && Math.abs(tgt.x - p.x) > 10) inp |= tgt.x < p.x ? IN.L : IN.R;
    // aim: of the directions this movement allows, take the one that points best at the target
    // (never toward the feet on a frame that presses JUMP: that would be a Plunge or a drop through a platform)
    if (tgt && fire && !(inp & (IN.U | IN.D))) {
      const dx = tgt.x - p.x, dy = tgt.y - p.y, d = Math.hypot(dx, dy) || 1;
      const held = inp & IN.L ? -1 : inp & IN.R ? 1 : 0, fx = held || p.face;
      let best = (fx * dx) / d, bit = 0;
      const down = p.grav > 0 ? 1 : -1; // the way the feet point: aimed at only from the air; the other way always
      const away = held ? (held * dx - down * dy) * 0.7071 / d : (-down * dy) / d;
      if (away > best + 0.05) { best = away; bit = down > 0 ? IN.U : IN.D; }
      if (!p.ground && !jumpEdge && !p.cling) { const dn = held ? (held * dx + down * dy) * 0.7071 / d : (down * dy) / d; if (dn > best + 0.05) { best = dn; bit = down > 0 ? IN.D : IN.U; } }
      inp |= bit;
    }
  }
  if (fire) inp |= IN.FIRE;
  return inp;
}

/** Where to stand to get off the floor with this ability: under a ring, on (or beside) a bed of soil, at either wall. Nearest first. */
function refuges(run: Run, ability: number): number[] {
  const p = run.player, env = run.env, xs: number[] = [];
  if (ability === AB.WALLKICK || ability === AB.CLAWS) { for (const sd of [-1, 1]) if (wallHolds(env, sd) || !wallHolds(env, -sd)) xs.push(sd < 0 ? 16 + HW + 1 : env.w * 16 - 16 - HW - 1); }
  else if (ability === AB.TETHER) for (let i = 0; i < env.anchors.length; i += 2) xs.push(env.anchors[i] - 12, env.anchors[i] + 12);
  else if (ability === AB.BURROW) {
    for (let x = 1; x < env.w - 1; x++) for (let y = 1; y < env.h; y++) if (env.t[y * env.w + x] === T.SOIL && !SOLID_T[env.t[(y - 1) * env.w + x]]) { xs.push(x * 16 + 8); break; }
  }
  return xs.sort((a, b) => Math.abs(a - p.x) - Math.abs(b - p.x)).slice(0, 2);
}

function candidates(run: Run, tgt: Foe | null, toLive = -1, key = -1): Policy[] {
  const p = run.player, ab = p.abil, env = run.env;
  const has = (a: number) => (ab & (1 << a)) !== 0;
  const feet = p.grav > 0 ? IN.D : IN.U; // (crouching, winding up and slamming go toward the feet, wherever those point)
  const out: Policy[] = [];
  const toward = tgt ? (Math.sign(tgt.x - p.x) || 1) : p.face;
  out.push(mk('stay', {}));
  out.push(mk('turn', { dir: toward, stopAt: 3 }));
  for (const d of [-1, 1]) {
    out.push(mk('walk', { dir: d }));
    out.push(mk('step', { dir: d, stopAt: 14 }));
    out.push(mk('jump', { dir: d, jumpAt: 0, jumpHold: 22 }));
    out.push(mk('hop', { dir: d, jumpAt: 0, jumpHold: 6 }));
    out.push(mk('latejump', { dir: d, jumpAt: 12, jumpHold: 22 }));
  }
  out.push(mk('jumpup', { jumpAt: 0, jumpHold: 22 }));
  if (p.ground && tileAt(env, Math.floor(p.x / 16), Math.floor((p.y + p.grav * (HH + 2)) / 16)) === T.ONEWAY) out.push(mk('drop', { tap: IN.D | IN.JUMP, tapAt: 0 }));
  out.push(mk('hopup', { jumpAt: 0, jumpHold: 7 }));
  if (has(AB.SKYHOP)) { for (const d of [-1, 0, 1]) out.push(mk('skyhop', { dir: d, jumpAt: 0, jumpHold: 20, jump2: 22, hold2: 20 })); if (!p.ground && p.airj) for (const d of [-1, 0, 1]) out.push(mk('airjump', { dir: d, jumpAt: 0, jumpHold: 20 })); }
  if (has(AB.DRIFT)) { for (const d of [-1, 0, 1]) out.push(mk('glide', { dir: d, jumpAt: 0, jumpHold: 18, jump2: 21, hold2: 200 })); if (!p.ground) for (const d of [-1, 0, 1]) out.push(mk('glideOn', { dir: d, jumpAt: 1, jumpHold: 200 })); }
  // a floor shock is coming: walk to what its ability needs, and use that when the moment comes
  if (toLive > 0) for (const x of refuges(run, key)) for (const lead of [8, 16, 26]) {
    const go = { goX: x, preN: Math.max(0, toLive - lead), jumpAt: 0 }, d = x < env.w * 8 ? -1 : 1;
    if (key === AB.BURROW) out.push(mk('goBurrow', { ...go, jumpAt: -1, tap: slotBit(p, AB.BURROW) | IN.D, tapAt: 0, hold: IN.D }));
    else if (key === AB.TETHER) out.push(mk('goTether', { ...go, hold: slotBit(p, AB.TETHER) | IN.U, jumpHold: 10 }));
    else if (key === AB.CLAWS) out.push(mk('goWall', { ...go, dir: d, jumpHold: 22, hold: IN.U }));
    else for (const late of [22, 30, 42]) out.push(mk('goKick', { ...go, dir: d, jumpHold: 20, jump2: late, hold2: 16 }));
  }
  // or leave the ground from here, late enough to still be up when it ends
  if (toLive > 0 && p.ground) {
    for (const lead of [8, 16, 26]) {
      const wait = Math.max(0, toLive - lead);
      if (has(AB.DRIFT)) for (const d of [-1, 0, 1]) out.push(mk('glideAt', { pre: 0, preN: wait, dir: d, jumpAt: 0, jumpHold: 18, jump2: 21, hold2: 200 }));
      if (has(AB.SKYHOP)) for (const d of [-1, 0, 1]) out.push(mk('skyhopAt', { pre: 0, preN: wait, dir: d, jumpAt: 0, jumpHold: 22, jump2: 26, hold2: 22 }));
      if (has(AB.INVERT) && p.flipCd === 0) out.push(mk('flipAt', { pre: 0, preN: wait, tap: slotBit(p, AB.INVERT), tapAt: 0 }));
      if (has(AB.WALLKICK)) for (const d of [-1, 1]) for (const late of [30, 42, 54]) out.push(mk('kickAt', { pre: 0, preN: wait, dir: d, jumpAt: 0, jumpHold: 22, jump2: late, hold2: 16 }));
      if (has(AB.CLAWS)) for (const d of [-1, 1]) out.push(mk('wallAt', { pre: 0, preN: wait, dir: d, jumpAt: 0, jumpHold: 22, hold: IN.U }));
      if (has(AB.TETHER) && env.anchors.length) out.push(mk('tetherAt', { pre: 0, preN: wait, hold: slotBit(p, AB.TETHER) | IN.U, jumpAt: 0, jumpHold: 10 }));
      if (has(AB.BURROW) && tileAt(env, Math.floor(p.x / 16), Math.floor((p.y + HH + 2) / 16)) === T.SOIL) out.push(mk('burrowAt', { pre: 0, preN: wait, tap: slotBit(p, AB.BURROW) | IN.D, tapAt: 0, hold: IN.D }));
      if (has(AB.BURROW)) for (const d of [-1, 1]) if (tileAt(env, Math.floor((p.x + d * 9) / 16), Math.floor(p.y / 16)) === T.SOIL) out.push(mk('burrowSideAt', { pre: 0, preN: wait, dir: d, stopAt: 4, tap: slotBit(p, AB.BURROW) | dbit(d), tapAt: 0 }));
    }
  }
  if (has(AB.DASH) && p.dashCd === 0) { const b = slotBit(p, AB.DASH); for (const d of [-1, 1]) { out.push(mk('dash', { dir: d, tap: b | dbit(d), tapAt: 0 })); out.push(mk('dashLate', { dir: d, tap: b | dbit(d), tapAt: 8 })); out.push(mk('jumpdash', { dir: d, jumpAt: 0, jumpHold: 22, tap: b | dbit(d), tapAt: 24 })); } }
  if (has(AB.BLINK) && p.blinkCd === 0) { const b = slotBit(p, AB.BLINK); for (const d of [-1, 1]) { out.push(mk('blink', { dir: d, tap: b | dbit(d), tapAt: 0 })); out.push(mk('blinkLate', { dir: d, tap: b | dbit(d), tapAt: 8 })); } out.push(mk('blinkUp', { tap: b | IN.U, tapAt: 0 })); }
  if (has(AB.SLIDE) && p.ground) for (const d of [-1, 1]) { out.push(mk('slide', { pre: dbit(d), preN: 4, hold: feet, dir: d })); out.push(mk('slideLate', { pre: dbit(d), preN: 14, hold: feet, dir: d })); }
  if (has(AB.SURGE) && p.surgeCd === 0) { const b = slotBit(p, AB.SURGE); for (const d of [-1, 0, 1]) out.push(mk('surge', { dir: d, jumpAt: 0, jumpHold: 16, tap: b, tapAt: 18 })); if (!p.ground && p.surgeOk) out.push(mk('surgeNow', { tap: b, tapAt: 0 })); }
  if (has(AB.COIL) && p.ground) for (const d of [-1, 0, 1]) out.push(mk('coil', { pre: feet, preN: 27, dir: d, jumpAt: 0, jumpHold: 24 }));
  if (has(AB.PLUNGE) && !p.ground && p.slam === 0) out.push(mk('plunge', { tap: feet | IN.JUMP, tapAt: 0 }));
  if (has(AB.PLUNGE) && tgt) { out.push(mk('jumpPlunge', { dir: toward, jumpAt: 0, jumpHold: 22, tap: feet | IN.JUMP, tapAt: 26 })); out.push(mk('jumpPlunge2', { dir: toward, jumpAt: 0, jumpHold: 22, tap: feet | IN.JUMP, tapAt: 34 })); }
  if (has(AB.INVERT) && p.ground && p.flipCd === 0) out.push(mk('flip', { tap: slotBit(p, AB.INVERT), tapAt: 0 }));
  if (has(AB.RAM) && p.ground) { const b = slotBit(p, AB.RAM); for (const d of [-1, 1]) out.push(mk('ram', { dir: d, hold: b })); }
  if (has(AB.CLAWS) || has(AB.WALLKICK)) {
    // get onto the nearest wall and stay there
    for (const d of [-1, 1]) { out.push(mk('wall', { dir: d, jumpAt: 0, jumpHold: 22, hold: has(AB.CLAWS) ? IN.U : 0 })); if (has(AB.WALLKICK)) out.push(mk('kick', { dir: d, jumpAt: 0, jumpHold: 22, jump2: 30, hold2: 16 })); }
    if (p.cling || p.wall) { out.push(mk('hang', { dir: p.wall || p.face, hold: has(AB.CLAWS) ? IN.U : 0 })); out.push(mk('hangStill', { dir: p.wall || p.face })); }
  }
  if (has(AB.TETHER) && env.anchors.length) { const b = slotBit(p, AB.TETHER); out.push(mk('tether', { hold: b | IN.U, jumpAt: 0, jumpHold: 10 })); for (const d of [-1, 1]) out.push(mk('tetherSide', { hold: b | IN.U, dir: d, jumpAt: 0, jumpHold: 10 })); if (p.gs) out.push(mk('hangOn', { hold: b })); }
  if (has(AB.BURROW)) { const b = slotBit(p, AB.BURROW); if (p.burrow) { out.push(mk('dig', { hold: 0 })); for (const d of [-1, 0, 1]) out.push(mk('surface', { pre: IN.U | dbit(d), preN: 12, dir: d })); for (const d of [-1, 1]) out.push(mk('digSide', { dir: d })); out.push(mk('digUp', { hold: IN.U })); } else if (p.ground && tileAt(env, Math.floor(p.x / 16), Math.floor((p.y + HH + 2) / 16)) === T.SOIL) out.push(mk('burrow', { tap: b | IN.D, tapAt: 0, hold: IN.D })); }
  return out;
}

/**
 * How far a shot gets (px). A returning disc slows on the way out and turns back at 42 % of its life; one that
 * falls (lobbed charges, anything with Plumb) counts only as far as it is still at the thrower's own height.
 */
function gunReach(gun: Run['gun']): number {
  if (gun.flags & SF.RETURN) return (gun.speed * (1 - Math.pow(0.975, Math.floor(gun.life * 0.42)))) / 0.025;
  if (gun.grav > 0 && !(gun.flags & SF.MELEE)) {
    const a = gun.flags & SF.LOB ? 0.6 : 0, g = gun.grav * (gun.flags & SF.BEAM ? 2.2 : 1), vx = Math.cos(a) * gun.speed;
    let x = 0, y = 0, vy = -Math.sin(a) * gun.speed;
    for (let t = 0; t < gun.life && y < 14; t++) { vy += g; y += vy; x += vx; }
    return x;
  }
  return gun.life * gun.speed;
}

export interface FightBot { pol: Policy; k: number; frames: number; decide: number; last: string; stall: number; dealt: number; path: number[] | null; pi: number; replan: number; skip: number; walkIn: boolean; dry: number; /* frames since a shot last landed */ }
export function newFightBot(): FightBot { return { pol: P0, k: 0, frames: 0, decide: 0, last: '', stall: 0, dealt: 0, path: null, pi: 0, replan: 0, skip: -1, walkIn: false, dry: 0 }; }

/** Score a look-ahead: staying unhurt matters most, then hurting them, then standing somewhere sensible. */
function score(run: Run, g: Run, hp0: number, dealt0: number, armor0: number, bold: number, dry: number): number {
  const p = g.player;
  // a hit costs more the fewer are left; the longer nothing has been achieved, the more a chance is worth taking
  const hurtCost = hp0 >= 4 ? 700 : hp0 >= 3 ? 1000 : 2200;
  let s = -hurtCost * (hp0 - p.hp) - (g.over === 1 ? 20000 : 0) + 14 * bold * (g.stats.dealt - dealt0);
  s += 450 * (g.stats.kills - run.stats.kills); // finishing something off always beats leaving it
  // a plan that lands a hit ends the stall: judge where it leaves us as calmly as the bot will once it has
  // (or, with two enemies far apart, it would rather not kill the near one than be a long way from the other)
  if (g.stats.dealt > dealt0 + 0.5) {
    bold = 1;
    // and the longer nothing has landed, the more landing something counts, up to nearly what being hit costs: standing
    // comfortably and firing at nothing must lose, sooner or later, to any unhurt plan that does land
    s += Math.min(600, Math.max(0, dry - 300) * 0.5);
  }
  if (g.roomId !== run.roomId) s -= 8000; // the fight is here
  if (g.fight.state === 1) s -= Math.abs(p.x - (g.fight.x0 + g.fight.x1) / 2) * 1.5 + Math.max(0, g.fight.floorY - 30 - p.y) * 1.5; // walk in (and down) and let the doors close
  // (the sooner the better: were it all the same when, a plan that starts with a pause would be put off again at every decision, for ever)
  else if (g.fight.state === 2 && run.fight.state === 1) return s + 500 + 3 * (g.fight.t + (g.fight.wave > 0 ? 40 : 0));
  const tgt = target(g);
  let armor = 0;
  for (const f of g.foes) if (f.boss >= 0 && f.armor) armor++;
  if (armor < armor0) s += 5000;
  else if (armor > armor0) s += 450; // it has armoured itself again: a phase is over, which is worth having to go and break that
  const s0 = s;
  if (tgt) {
    const dx = Math.abs(tgt.x - p.x), dy = tgt.y - p.y;
    const gun = g.gun;
    const reach = gunReach(gun);
    // stand where the weapon reaches (measured from the target's edge), no closer than needed
    const short = reach < 60;
    const far = tgt.hw + Math.max(24, Math.min(170, reach * 0.8)), nearD = tgt.hw + (short ? 12 : Math.min(far - tgt.hw - 10, 56));
    // (beyond the cap the pull is gentler but never flat: a target across a wide room must still draw us)
    if (dx > far) s -= (Math.min(260, (dx - far) * 0.7) + Math.max(0, dx - far - 371) * 0.25) * bold; else if (dx < nearD) s -= (nearD - dx) * 1.2;
    if (short) s -= Math.max(0, Math.abs(dy) - tgt.hh - 6) * 0.5;
    s -= Math.min(300, Math.max(0, Math.abs(dy) - 100) * 1.2); // do not drift off above or below the fight
    if (Math.abs(dy) < 56) s -= Math.max(0, Math.abs(dy) - tgt.hh - 2) * 1.6 * (bold - 1); // when nothing is landing, try getting level with it
    // a closed shell opens only to attack: go where it will
    if (tgt.boss < 0 && !tgt.open) {
      const tt = g.world.bestiary[tgt.type];
      if (tt.def === DEF.SHELL && !tgt.small) {
        const d = Math.hypot(tgt.x - p.x, dy);
        const need = tt.atk === ATK.DROP ? Math.max(0, dx - 20) + (dy * tgt.up < 10 ? 40 : 0) : tt.trig === TRIG.NEAR ? Math.max(0, d - 70) : Math.max(0, d - 180);
        s -= Math.min(400, need * 1.2) * Math.min(3, bold);
      }
    }
    // an armoured boss is not worth shooting: get into place to break it
    if (tgt.boss >= 0 && tgt.armor) {
      const bd = g.world.bosses[tgt.boss];
      if (bd.armor === ARMOR.CAP) s -= dx * 1.5 + Math.max(0, dy + 30) * 1.0;
      else s -= Math.abs(dx - 90) * 0.6;
    }
    const pad = short ? 11 : 22;
    for (const f of g.foes) if (f.hp > 0 && Math.abs(f.x - p.x) < f.hw + pad && Math.abs(f.y - p.y) < f.hh + pad + 4 && !(f.boss >= 0 && f.armor)) s -= 60;
    // where a kill leaves us is measured from the next enemy, and that walk is ahead of us whatever we do now: it may
    // tell two kills apart, but not make a kill look worse than leaving this one alive
    if (g.stats.kills > run.stats.kills) s = Math.max(s, s0 - 200);
  }
  if (p.burrow && !g.hz.some(h => h.k === HZ.FLOOR)) s -= 40; // down there nothing can be shot: come up when it is over
  for (const e of g.es) { const d = Math.abs(e.x - p.x) + Math.abs(e.y - p.y); if (d < 40) s -= (40 - d) * 2; }
  // a coming floor shock: be where the way out is
  for (const h of g.hz) {
    if (h.k === HZ.FLOOR) {
      const ab = p.abil, has = (a: number) => (ab & (1 << a)) !== 0;
      const airy = has(AB.DRIFT) || has(AB.SKYHOP) || has(AB.INVERT);
      if (!airy) s -= refugeDist(g, h.a) * 3; // (the way out this shock was made for is always there; another ability's may not be)
      if (h.t > h.warn - 30 && p.ground && p.grav > 0 && !p.burrow) s -= 300;
    } else if (h.k === HZ.WALL) {
      // do not get pinned between the wall and the edge it is heading for
      const ahead = (p.x - h.x) * Math.sign(h.vx);
      if (ahead > 0 && ahead < 70 && h.t > h.warn) s -= (70 - ahead) * 2;
    }
  }
  // keep off the arena's edges a little
  const edge = Math.min(p.x - g.fight.x0, g.fight.x1 - p.x);
  if (edge < 30 && g.fight.state === 2) s -= (30 - edge) * 1.5;
  void run;
  return s;
}

/** The bot's input for this frame of a fight. */
/** Nothing has landed for a long while: plan a walk (real physics) to somewhere a level shot will reach the target. */
function reposition(run: Run, bot: FightBot, tgt: Foe): void {
  const p = run.player, r = run.room;
  const reach = Math.min(120, Math.max(30, (run.gun.flags & SF.MELEE ? 26 : gunReach(run.gun) * 0.6)));
  const mv = run.world.bestiary[tgt.type].move, below = mv === MOVE.FLOAT || mv === MOVE.DART ? 70 : 4; // (something in the air is reached with a jump: stand under its height)
  const sides = p.x >= tgt.x ? [1, -1] : [-1, 1];
  for (const d of [reach, reach * 0.6]) for (const sd of sides) {
    const gx = tgt.x + sd * (tgt.hw + d);
    if (gx < 24 || gx > r.w * 16 - 24) continue;
    const plan = search(run.env, [clonePlayer(p)], { goal: { x0: gx - 12, x1: gx + 12, y0: tgt.y - 4, y1: tgt.y + below }, bounds: { x0: 8, y0: 8, x1: r.w * 16 - 8, y1: r.h * 16 - 8 }, needGround: true, upright: true, guided: true, weight: 2, wantPath: true, maxStates: 250000 });
    if (plan.ok && plan.path && plan.path.length > 0) { bot.path = plan.path; bot.pi = 0; return; }
  }
  bot.skip = tgt.id; // cannot get level with it: try another target for a while
}

/** Plan the walk from the doorway to the first footing inside, where the doors close behind the player (the rule in stepFight). */
function walkIn(run: Run, bot: FightBot): void {
  const r = run.room, W = r.w * 16, H = r.h * 16;
  const plan = search(run.env, [clonePlayer(run.player)], { goal: { x0: 50, x1: W - 50, y0: 40 + HH + 1, y1: H - 24 - HH }, bounds: { x0: 0, y0: 0, x1: W - 0.01, y1: H - 0.01 }, needGround: true, upright: true, guided: true, weight: 2, wantPath: true, maxStates: 200000 });
  if (plan.ok && plan.path && plan.path.length > 0) { bot.path = plan.path; bot.pi = 0; bot.walkIn = true; }
}

export function fightInput(run: Run, bot: FightBot, horizon = 60): number {
  let tgt = target(run);
  if (run.fight.state === 1) {
    if (!bot.path && run.frame >= bot.replan) { bot.replan = run.frame + 30; walkIn(run, bot); }
    if (bot.path && bot.pi < bot.path.length) { bot.frames++; bot.last = 'walk in'; return bot.path[bot.pi++]; }
    bot.path = null;
  } else if (bot.walkIn) { bot.path = null; bot.walkIn = false; bot.replan = 0; }
  if (run.stats.dealt > bot.dealt + 0.5 || !tgt) { bot.dealt = run.stats.dealt; bot.stall = 0; bot.dry = 0; bot.skip = -1; } else { bot.stall++; bot.dry++; }
  if (tgt && bot.skip === tgt.id) { const other = target(run, bot.skip); if (other) tgt = other; }
  // a planned walk in progress
  if (bot.path) {
    if (bot.pi < bot.path.length && tgt && run.player.hp > 0) { bot.frames++; bot.last = 'reposition'; return bot.path[bot.pi++]; }
    bot.path = null; bot.pol = P0; bot.k = 0; bot.decide = 0; bot.stall = 240;
  }
  if (tgt && tgt.boss < 0 && bot.stall >= 600 && run.frame >= bot.replan && run.player.ground && run.player.grav > 0) {
    bot.replan = run.frame + 300;
    reposition(run, bot, tgt);
    if (bot.path) { bot.frames++; return bot.path[bot.pi++]; }
  }
  const bold = Math.min(8, 1 + bot.stall / 200);
  // while a floor shock is pending, look far enough ahead to see it through
  let toLive = -1, key = -1;
  for (const h of run.hz) if (h.k === HZ.FLOOR) { toLive = Math.max(0, h.warn - h.t); key = h.a; horizon = Math.max(horizon, Math.min(180, h.warn + h.live - h.t + 6)); }
  if (bot.decide <= 0 || bot.k >= 200) {
    const cands = candidates(run, tgt, toLive, key);
    const hp0 = run.player.hp, dealt0 = run.stats.dealt;
    let armor0 = 0; for (const f of run.foes) if (f.boss >= 0 && f.armor) armor0++;
    let best = cands[0], bs = -1e18;
    for (const c of cands) {
      const g = cloneRun(run);
      for (let k = 0; k < horizon && !g.over; k++) stepRun(g, policyInput(g, c, k, target(g), true));
      let s = score(run, g, hp0, dealt0, armor0, bold, bot.dry);
      if (c.name === bot.pol.name && c.dir === bot.pol.dir && c.goX === bot.pol.goX) s += 6; // a little loyalty to the current plan
      if (s > bs) { bs = s; best = c; }
    }
    // carrying on with the current plan is also an option (it may be mid-manoeuvre)
    if (bot.pol !== P0 && bot.k > 0 && bot.k < 60 + bot.pol.preN) {
      const g = cloneRun(run);
      for (let k = 0; k < horizon && !g.over; k++) stepRun(g, policyInput(g, bot.pol, bot.k + k, target(g), true));
      const s = score(run, g, hp0, dealt0, armor0, bold, bot.dry) + 10;
      if (s >= bs) { bot.decide = 5; bot.frames++; return policyInput(run, bot.pol, bot.k++, tgt, true); }
    }
    bot.pol = best; bot.k = 0; bot.decide = 5; bot.last = best.name;
  }
  bot.decide--; bot.frames++;
  return policyInput(run, bot.pol, bot.k++, tgt, true);
}
