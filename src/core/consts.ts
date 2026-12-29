export const TILE = 16;
export const CELL_W = 32; // tiles per map cell
export const CELL_H = 18;
export const VIEW_W = CELL_W * TILE; // 512
export const VIEW_H = CELL_H * TILE; // 288
export const FPS = 60;

// Tile types
export const T = {
  EMPTY: 0,
  SOLID: 1,
  SLICK: 2, // solid, cannot be gripped (no wall kick / claws)
  ONEWAY: 3, // platform, solid from above only
  SPIKE: 4, // hazard
  BRITTLE: 5, // breaks under a Plunge
  CRACKED: 6, // breaks under a Ram
  SOIL: 7, // solid unless burrowing
  GRATE: 8, // solid to bodies, open to sight and shots
  BOUNCE: 9, // springy cap
  BELT_L: 10, // conveyor
  BELT_R: 11,
  SHUT: 12, // closed shutter (shortcut hatch)
  WATER: 13, // empty, buoyant
  UPDRAFT: 14, // empty, lifts gliders
  LOCK: 15, // arena lock (closed during fights)
  MIST: 16, // harmless hazard: carries you back to safe ground without hurting (ability shrines)
  RIFT: 17, // pit-bottom hazard: hurts like spikes but cannot be bounced on
} as const;

export const NT = 24;
/** solid to a standing body in the ordinary state */
export const SOLID_T = new Uint8Array(NT);
/** blocks sight / hooks / blink rays */
export const OPAQUE_T = new Uint8Array(NT);
/** blocks ordinary shots */
export const SHOTBLOCK_T = new Uint8Array(NT);
for (const t of [T.SOLID, T.SLICK, T.BRITTLE, T.CRACKED, T.SOIL, T.GRATE, T.BOUNCE, T.BELT_L, T.BELT_R, T.SHUT, T.LOCK]) SOLID_T[t] = 1;
for (const t of [T.SOLID, T.SLICK, T.BRITTLE, T.CRACKED, T.SOIL, T.BOUNCE, T.BELT_L, T.BELT_R, T.SHUT, T.LOCK]) { OPAQUE_T[t] = 1; SHOTBLOCK_T[t] = 1; }

// Abilities
export const AB = {
  SKYHOP: 0, // double jump
  DRIFT: 1, // glide
  PLUNGE: 2, // slam
  SLIDE: 3,
  COIL: 4, // charged leap
  WALLKICK: 5,
  CLAWS: 6, // wall climb
  DASH: 7,
  BLINK: 8,
  RAM: 9,
  SURGE: 10, // upward burst
  TETHER: 11, // grapple
  INVERT: 12, // gravity flip
  BURROW: 13,
} as const;
export const N_AB = 14;
export type AbilityId = number;

export interface AbilityInfo {
  id: number; key: string; name: string; verb: string; desc: string; how: string;
  active: boolean; family: 'free' | 'wall' | 'active';
}
export const ABILITIES: AbilityInfo[] = [
  { id: 0, key: 'skyhop', name: 'Skyhop', verb: 'jump again in mid-air', desc: 'A second jump, anywhere in the air.', how: 'Press JUMP again while airborne.', active: false, family: 'free' },
  { id: 1, key: 'drift', name: 'Drift', verb: 'glide', desc: 'Spread and fall slowly. Rising air carries you up.', how: 'Press and hold JUMP while falling.', active: false, family: 'free' },
  { id: 2, key: 'plunge', name: 'Plunge', verb: 'slam downward', desc: 'Dive straight down. Shatters brittle floors, rebounds off spikes and enemies.', how: 'Hold DOWN and press JUMP in mid-air.', active: false, family: 'free' },
  { id: 3, key: 'slide', name: 'Slide', verb: 'slide low', desc: 'Drop low and slide. Fits through gaps one tile high.', how: 'Press DOWN while running. Hold DOWN to stay low.', active: false, family: 'free' },
  { id: 4, key: 'coil', name: 'Coil', verb: 'charge a great leap', desc: 'Crouch to wind up, then launch more than twice as high.', how: 'Stand still, hold DOWN until you flash, then JUMP.', active: false, family: 'free' },
  { id: 5, key: 'wallkick', name: 'Wallkick', verb: 'kick off walls', desc: 'Slide down rough walls and kick from one to another.', how: 'Press JUMP while touching a wall. Alternate walls to climb.', active: false, family: 'wall' },
  { id: 6, key: 'claws', name: 'Claws', verb: 'climb walls', desc: 'Grip any rough wall and climb it.', how: 'Push into a wall to grip. UP/DOWN to climb, JUMP to leap off.', active: false, family: 'wall' },
  { id: 7, key: 'dash', name: 'Dash', verb: 'dash', desc: 'A flat burst of speed, on the ground or in the air. Nothing can touch you at the start.', how: 'Press the ability button.', active: true, family: 'active' },
  { id: 8, key: 'blink', name: 'Blink', verb: 'blink', desc: 'Vanish and reappear a short way off, in any direction you can see. Gratings do not stop you.', how: 'Hold a direction and press the ability button.', active: true, family: 'active' },
  { id: 9, key: 'ram', name: 'Ram', verb: 'ram', desc: 'Build into a charge that smashes cracked walls and bowls enemies over. Jump to carry the speed.', how: 'Hold the ability button on the ground.', active: true, family: 'active' },
  { id: 10, key: 'surge', name: 'Surge', verb: 'rocket upward', desc: 'Blast straight up, once per jump. Hits whatever is above you.', how: 'Press the ability button.', active: true, family: 'active' },
  { id: 11, key: 'tether', name: 'Tether', verb: 'grapple', desc: 'Hook a ring and reel yourself in. Let go early to fling.', how: 'Aim with a direction and hold the ability button near a ring.', active: true, family: 'active' },
  { id: 12, key: 'invert', name: 'Invert', verb: 'flip gravity', desc: 'Turn your own gravity over and walk the ceiling.', how: 'Press the ability button while standing.', active: true, family: 'active' },
  { id: 13, key: 'burrow', name: 'Burrow', verb: 'burrow', desc: 'Dive into loose soil and swim through it.', how: 'Push toward soil and press the ability button. Steer with directions.', active: true, family: 'active' },
];

// Input bits
export const IN = { L: 1, R: 2, U: 4, D: 8, JUMP: 16, A1: 32, A2: 64, A3: 128, FIRE: 256 } as const;
