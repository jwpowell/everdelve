// Enemies and bosses are assembled from parts. Each part means one thing and looks the same
// wherever it appears, so a new enemy can be read at a glance:
//   body     what it is made of (size, toughness)
//   mover    how it gets around (legs crawl, a spring hops, a float bag hovers, fins dart)
//   attack   what it does to you (one barrel aims, three barrels fan, a tube lobs, a lens beams, vents burst)
//   trigger  what sets it off (an eye watches, a dial ticks, whiskers feel, a scar retaliates)
//   defence  what stops you (a plate in front, a shell that opens to attack, a twin inside, a ward bubble)
import { RNG } from '../core/rng';
import { AB } from '../core/consts';
import { sin, cos } from '../core/trig';

export const BODY = { ORB: 0, BLOCK: 1, WEDGE: 2, SLAB: 3, SPIRE: 4 } as const;
export const MOVE = { ANCHOR: 0, CRAWL: 1, HOP: 2, FLOAT: 3, DART: 4, CEIL: 5 } as const;
export const ATK = { NONE: 0, CANNON: 1, FAN: 2, MORTAR: 3, BEAM: 4, RING: 5, LUNGE: 6, DROP: 7 } as const;
export const TRIG = { SIGHT: 0, TIMER: 1, NEAR: 2, HURT: 3 } as const;
export const DEF = { NONE: 0, PLATE: 1, SHELL: 2, SPLIT: 3, WARD: 4 } as const;

export const MOVE_NAME = ['Post', 'Creeper', 'Springer', 'Drifter', 'Darter', 'Hanger'];
export const ATK_NAME = ['', 'Gunner', 'Fanner', 'Lobber', 'Lancer', 'Burster', 'Charger', 'Bomber'];
export const DEF_NAME = ['', 'Plated', 'Shelled', 'Twinned', 'Warded'];
export const TRIG_NAME = ['watches', 'keeps time', 'feels you close', 'hits back'];
export const BODY_NAME = ['orb', 'block', 'wedge', 'slab', 'spire'];

export interface FoeType {
  id: number; name: string; biome: number; tier: number;
  body: number; move: number; atk: number; trig: number; def: number;
  hw: number; hh: number; hp: number; speed: number; seed: number;
  boss: number; // index into world.bosses, or -1
}

const BODY_HW = [7, 8, 8, 11, 6], BODY_HH = [7, 8, 7, 6, 11], BODY_HP = [5, 8, 6, 9, 7];

const ATK_FOR: number[][] = [
  /* anchor */ [ATK.CANNON, ATK.FAN, ATK.MORTAR, ATK.BEAM, ATK.RING],
  /* crawl  */ [ATK.NONE, ATK.CANNON, ATK.FAN, ATK.MORTAR, ATK.RING, ATK.LUNGE],
  /* hop    */ [ATK.NONE, ATK.RING, ATK.CANNON, ATK.MORTAR],
  /* float  */ [ATK.CANNON, ATK.FAN, ATK.RING, ATK.DROP, ATK.BEAM],
  /* dart   */ [ATK.NONE, ATK.DROP, ATK.RING],
  /* ceil   */ [ATK.NONE, ATK.CANNON, ATK.FAN, ATK.DROP, ATK.RING],
];
// what each biome favours: [mover weights], [attack weights]
const BIOME_MOVE: number[][] = [
  [1, 4, 4, 1, 1, 1], // moss: crawlers and springers
  [1, 1, 1, 4, 4, 1], // sky: drifters and darters
  [3, 1, 1, 2, 1, 4], // umbra: posts and hangers
  [1, 2, 1, 3, 4, 1], // gale: darters
  [2, 2, 1, 4, 1, 2], // sunken: drifters
  [4, 3, 2, 1, 1, 2], // forge: posts and creepers
];
const BIOME_ATK: number[][] = [
  [3, 3, 1, 2, 1, 1, 4, 1],
  [2, 2, 4, 1, 1, 2, 1, 4],
  [2, 2, 1, 1, 4, 3, 1, 2],
  [3, 2, 3, 1, 1, 2, 2, 3],
  [2, 1, 1, 4, 2, 4, 1, 2],
  [1, 3, 3, 4, 3, 1, 2, 1],
];

export function foeName(f: { move: number; atk: number; def: number }): string {
  return [DEF_NAME[f.def], MOVE_NAME[f.move], ATK_NAME[f.atk]].filter(s => s).join(' ');
}

function wpick(rng: RNG, w: number[]): number {
  let s = 0; for (const v of w) s += v;
  let r = rng.f() * s;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; }
  return w.length - 1;
}

export function makeFoe(rng: RNG, id: number, biome: number, tier: number, avoid: Set<number>, plain: boolean, parts = 15): FoeType {
  let move = 0, atk = 0;
  for (let tries = 0; tries < 40; tries++) {
    move = wpick(rng, BIOME_MOVE[biome]);
    const opts = ATK_FOR[move];
    atk = opts[wpick(rng, opts.map(a => BIOME_ATK[biome][a]))];
    if (plain && (atk === ATK.BEAM || atk === ATK.RING || atk === ATK.FAN)) continue;
    if ((move === MOVE.CEIL && !(parts & 1)) || (atk === ATK.BEAM && !(parts & 2))) continue; // parts not in this world's pool
    if (!avoid.has(move * 16 + atk)) break;
  }
  if ((move === MOVE.CEIL && !(parts & 1)) || (atk === ATK.BEAM && !(parts & 2))) { move = MOVE.CRAWL; atk = ATK.CANNON; }
  avoid.add(move * 16 + atk);
  let trig: number = TRIG.SIGHT;
  if (atk !== ATK.NONE) {
    const w = [5, 2, atk === ATK.MORTAR || atk === ATK.BEAM ? 0 : 2, 1.5];
    if (atk === ATK.DROP) { w[1] = 0; w[3] = 0; w[2] = 0; }
    if (atk === ATK.LUNGE) { w[1] = 0; }
    trig = wpick(rng, w);
  }
  let def: number = DEF.NONE;
  if (!plain && tier >= 1 && rng.chance(0.3 + 0.07 * tier)) {
    const w = [0, 3, atk !== ATK.NONE && atk !== ATK.LUNGE ? 3 : 0, 2, 2];
    if (move === MOVE.DART) w[1] = 0;
    if (!(parts & 4)) w[DEF.WARD] = 0;
    if (!(parts & 8)) w[DEF.SPLIT] = 0;
    def = w.some(x => x > 0) ? wpick(rng, w) : DEF.NONE;
  }
  if (def === DEF.SHELL && (trig === TRIG.HURT || trig === TRIG.NEAR)) trig = TRIG.SIGHT; // a shell only opens to attack, so it must attack unprovoked and from a distance
  const body = move === MOVE.ANCHOR ? rng.pick([BODY.BLOCK, BODY.SPIRE, BODY.SLAB]) : move === MOVE.FLOAT ? rng.pick([BODY.ORB, BODY.SLAB, BODY.BLOCK]) : move === MOVE.DART ? rng.pick([BODY.WEDGE, BODY.ORB])
    : move === MOVE.HOP ? rng.pick([BODY.ORB, BODY.BLOCK, BODY.SPIRE]) : rng.pick([BODY.BLOCK, BODY.WEDGE, BODY.SLAB, BODY.ORB]);
  const big = !plain && rng.chance(0.25) ? 1.3 : 1;
  const hp = Math.round(BODY_HP[body] * (1 + 0.32 * tier) * big * (atk === ATK.NONE ? 0.8 : 1));
  const f: FoeType = {
    id, name: '', biome, tier, body, move, atk, trig, def,
    hw: Math.round(BODY_HW[body] * big), hh: Math.round(BODY_HH[body] * big), hp,
    speed: (move === MOVE.CRAWL || move === MOVE.CEIL ? 0.55 + rng.f() * 0.4 : 1) * (1 + 0.04 * tier), seed: rng.u32(), boss: -1,
  };
  f.name = foeName(f);
  return f;
}

// ---- bosses ----
export const CHASSIS = { HOVER: 0, TREAD: 1, STOMP: 2, RAIL: 3 } as const;
export const CHASSIS_NAME = ['Hovering', 'Treaded', 'Stomping', 'Hanging'];
export const SWEEP = { OVER: 0, THROUGH: 1, UNDER: 2, ABOVE: 3, FLOOR: 4 } as const;
export const ARMOR = { NONE: 0, CAP: 1, FLANK: 2 } as const;

export interface MountDef { kind: number; }
export interface PhaseDef {
  on: number; // bitmask: mounts that work in this phase
  pos: number[]; // ox,oy for every mount (they slide to these when the phase begins)
  shed: number; // bitmask: mounts that break off on entering this phase
  grow: number; // bitmask: mounts that unfold on entering this phase
  speed: number; gap: number; // movement speed scale, frames between attacks
  hpFrac: number; // phase ends when health falls to this fraction
}
export interface SweepDef { kind: number; ability: number; h: number; dur: number; warn: number; }
export interface BossDef {
  id: number; name: string; title: string; zone: number; biome: number; ability: number;
  chassis: number; hw: number; hh: number; hp: number;
  mounts: MountDef[]; phases: PhaseDef[]; sweeps: SweepDef[];
  armor: number; // a covering only one ability breaks (Plunge: cap, Ram: flank plates)
  seed: number; final: boolean; foe: number; // its FoeType id
}

const NAME_A = ['Vor', 'Kel', 'Ash', 'Mur', 'Thal', 'Orr', 'Ix', 'Brae', 'Sen', 'Dru', 'Quil', 'Hast', 'Nym', 'Ere', 'Tov', 'Gal', 'Ul', 'Pry', 'Zan', 'Wex'];
const NAME_B = ['mund', 'rax', 'oth', 'iel', 'gar', 'vane', 'dris', 'kor', 'ume', 'ald', 'essa', 'ock', 'ith', 'orn', 'aze', 'ul'];
const TITLE_N = ['Warden', 'Keeper', 'Sentinel', 'Bulwark', 'Engine', 'Arbiter', 'Custodian', 'Watch'];

/** Which boss attack answers to each ability. */
export function sweepFor(ability: number, lowGrav: boolean): SweepDef | null {
  const over: SweepDef = { kind: SWEEP.OVER, ability, h: lowGrav ? 98 : 72, dur: 0, warn: 80 };
  // long enough that a plain jump (39 frames, 51 in low gravity) cannot wait it out, short enough to leave a comfortable window with the ability
  const floor = (warn: number): SweepDef => ({ kind: SWEEP.FLOOR, ability, h: 0, dur: lowGrav ? 66 : 46, warn });
  switch (ability) {
    case AB.SKYHOP: case AB.COIL: case AB.SURGE: return over;
    case AB.DASH: case AB.BLINK: return { kind: SWEEP.THROUGH, ability, h: 0, dur: 0, warn: 80 };
    case AB.SLIDE: return { kind: SWEEP.UNDER, ability, h: 15, dur: 0, warn: 80 };
    case AB.INVERT: return { kind: SWEEP.ABOVE, ability, h: 34, dur: 0, warn: 110 };
    case AB.DRIFT: return floor(90);
    case AB.WALLKICK: case AB.CLAWS: return floor(170);
    case AB.TETHER: case AB.BURROW: return floor(120);
    default: return null; // Plunge and Ram break armour instead
  }
}

const HEAVY = [ATK.CANNON, ATK.FAN, ATK.MORTAR, ATK.BEAM, ATK.RING];

export function makeBoss(rng: RNG, id: number, zone: number, biome: number, ability: number, lowGrav: boolean, final: boolean, finalAbilities: number[]): BossDef {
  const armor = final ? ARMOR.NONE : ability === AB.PLUNGE ? ARMOR.CAP : ability === AB.RAM ? ARMOR.FLANK : ARMOR.NONE;
  let chassis: number = armor ? CHASSIS.TREAD : rng.pick([CHASSIS.HOVER, CHASSIS.HOVER, CHASSIS.TREAD, CHASSIS.STOMP, CHASSIS.RAIL]);
  if (final) chassis = CHASSIS.HOVER;
  const sweeps: SweepDef[] = [];
  if (final) { for (const a of finalAbilities) { const s = sweepFor(a, lowGrav); if (s && !sweeps.some(q => q.kind === s.kind)) sweeps.push(s); } if (sweeps.length > 3) sweeps.length = 3; }
  else { const s = sweepFor(ability, lowGrav); if (s) sweeps.push(s); }
  // a floor-wide shock and a ground boss do not mix (nowhere to be); ceiling gaps need a clear ceiling
  if (sweeps.some(s => s.kind === SWEEP.ABOVE) && chassis === CHASSIS.RAIL) chassis = CHASSIS.HOVER;
  if (!final && sweeps.some(s => s.kind === SWEEP.FLOOR) && (chassis === CHASSIS.TREAD || chassis === CHASSIS.STOMP)) chassis = rng.pick([CHASSIS.HOVER, CHASSIS.RAIL]);
  const ground = chassis === CHASSIS.TREAD || chassis === CHASSIS.STOMP;
  const hw = final ? 30 : ground ? 24 : 22, hh = final ? 24 : ground ? 15 : 18;
  // mounts: two to start, then the fight changes shape
  const nPhase = final ? 3 : 2;
  const pool = rng.shuffle(HEAVY.slice());
  if (chassis === CHASSIS.TREAD || chassis === CHASSIS.STOMP) { const i = pool.indexOf(ATK.BEAM); if (i >= 0 && i < 2) pool.push(pool.splice(i, 1)[0]); }
  const mounts: MountDef[] = [];
  const nMount = final ? 5 : 4;
  for (let i = 0; i < nMount; i++) mounts.push({ kind: pool[i % pool.length] });
  const slot = (i: number, n: number, arrangement: number): [number, number] => {
    // arrangements: 0 flanks, 1 top row, 2 underside, 3 ring
    const s = n <= 1 ? 0 : (i / (n - 1)) * 2 - 1;
    if (ground) return arrangement === 0 ? [s * (hw + 5), -hh * 0.2] : [s * hw * 0.7, -hh - 6];
    if (chassis === CHASSIS.RAIL) return arrangement === 0 ? [s * (hw + 5), hh * 0.3] : [s * hw * 0.8, hh + 6];
    if (arrangement === 0) return [s * (hw + 6), 0];
    if (arrangement === 1) return [s * hw * 0.8, -hh - 6];
    if (arrangement === 2) return [s * hw * 0.8, hh + 6];
    const a = (i / n) * Math.PI * 2 + 0.6; return [cos(a) * (hw + 8), sin(a) * (hh + 8)];
  };
  const style = rng.int(0, 2); // 0 shed and replace, 1 unfold more, 2 rearrange
  const phases: PhaseDef[] = [];
  let on = 0b0011, arrangement = rng.int(0, ground || chassis === CHASSIS.RAIL ? 1 : 2);
  for (let ph = 0; ph < nPhase; ph++) {
    let shed = 0, grow = 0;
    if (ph > 0) {
      const next = ph === 1 ? (style === 0 ? 0b1100 : style === 1 ? 0b0111 : 0b1011) : (1 << nMount) - 1 & ~0b0001;
      shed = on & ~next; grow = next & ~on; on = next;
      arrangement = ground || chassis === CHASSIS.RAIL ? 1 - arrangement : (arrangement + 1 + rng.int(0, 1)) % 4;
    }
    const pos: number[] = [];
    let k = 0, cnt = 0;
    for (let i = 0; i < nMount; i++) if (on & (1 << i)) cnt++;
    for (let i = 0; i < nMount; i++) { if (on & (1 << i)) { const [x, y] = slot(k++, cnt, arrangement); pos.push(Math.round(x), Math.round(y)); } else pos.push(0, 0); }
    phases.push({ on, pos, shed, grow, speed: 1 + 0.3 * ph, gap: Math.max(26, 64 - 16 * ph - zone * 3), hpFrac: 1 - (ph + 1) / nPhase });
  }
  const hp = final ? 520 : Math.round(130 + 40 * zone);
  const name = rng.pick(NAME_A) + rng.pick(NAME_B);
  return {
    id, name, title: `${final ? 'the Last ' : 'the ' + CHASSIS_NAME[chassis] + ' '}${rng.pick(TITLE_N)}`, zone, biome, ability, chassis, hw, hh, hp,
    mounts, phases, sweeps, armor, seed: rng.u32(), final, foe: -1,
  };
}
