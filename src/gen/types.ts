import type { GateSpec, Stamp } from './gates';
import type { FoeType, BossDef } from '../sim/foes';
import type { Pool } from '../core/pool';

export const SIDE = { L: 0, R: 1, U: 2, D: 3 } as const;
export const OPP = [1, 0, 3, 2];

export interface DoorDef {
  side: number; // SIDE
  pos: number; // L/R: floor row (the solid row under the 3-tall opening); U/D: leftmost column of the 4-wide opening
  to: number; // room id
  toDoor: number; // index into the other room's doors
  kind: number; // 0 open, 1 shutter (opened from the side that holds the plate), 2 one-way hatch
  plateHere: boolean; // shutter: is the opening plate on this side?
  area: number; // which area of this room the door belongs to (0 near/only, 1 far side of the gate)
  sid: number; // shutter id (for persistent open state), -1 if none
}

export interface GateInst {
  id: number;
  room: number;
  spec: GateSpec;
  req: number[]; // abilities needed to cross near -> far
  held: number; // ability mask the player legitimately holds on first arrival (includes req)
  cls: string; // physics class used to calibrate (N, L, WT, WH)
  ox: number; oy: number; // stamp origin in room tiles
  mirrored: boolean; // near side on the right
  stamp: Stamp;
  purpose: string; // threshold | intro | test | combo | review | cache | final
  zone: number;
}

export interface PickupDef {
  gid: number; // global id (save state)
  kind: string; // ability | weapon | mod | maxhp | heal | core
  id: number; // ability id / weapon or mod index
  x: number; y: number; // px in room
  after?: boolean; // appears once the room's fight is won
}

export interface SpawnDef { x: number; y: number; enemy: number; /* index into world.bestiary */ up: number; /* 1 floor, -1 ceiling */ wave: number; /* 0 always there; 1.. arrives in an arena fight */ }
export interface PropDef { kind: string; x: number; y: number; a: number; b: number; }
export interface LightDef { x: number; y: number; r: number; c: number; }

export interface RoomDef {
  id: number;
  cx: number; cy: number; cw: number; ch: number; // cells
  w: number; h: number; // tiles
  biome: number;
  cls: string; // N | L | W
  wind: number; // px/s, signed
  zone: number;
  role: string; // start hub bend approach shrine test boss arena reward threshold cache final gauntlet spur (a dead end that leads to a cache); shown as text only: nothing may depend on it outside gen
  t: Uint8Array;
  doors: DoorDef[];
  gate: GateInst | null;
  pickups: PickupDef[];
  spawns: SpawnDef[];
  anchors: number[];
  fields: number[]; // grounding fields, px rects x0,y0,x1,y1
  props: PropDef[];
  lights: LightDef[];
  boss: number; // index into world.bosses or -1
  arena: boolean; // lock doors until the wave / boss is cleared
  seedN: number;
  /** standing cells for each door (tile index), used by checks and the bot */
  doorCells: number[];
  /** hatch plates and shutters in this room: tile index -> id */
  plates: { x: number; y: number; id: number; kind: number; idx: number }[]; // kind 0 = obstacle hatch (id = gate id, idx = which hatch), 1 = door shutter (id = sid)
  shutters: { x: number; y: number; id: number; open: number }[]; // SHUT tiles belonging to door shutter `id`, and what they become
  /** base-move travel time in frames between door cells (Infinity across an obstacle) */
  times: number[][];
  /** travel time from each door to its side's obstacle mouth and back, frames (gate rooms) */
  toMouth: number[]; fromMouth: number[];
  feature: string; // '', start, shrine, cache, boss, arena, final
  spot: { x: number; y: number }; // feature position (px): pedestal, chest, start point, arena centre
  held: number; // abilities the player legitimately holds on first arrival
  pre: boolean; // reached before this zone's ability
  ground: Int16Array; ceil: Int16Array; // terrain profile for decoration and spawning
}

export interface RouteStep { kind: string; room: number; ability: number; gate: number; label: string; path: number[]; /* rooms walked to get here */ secs: number; }

export interface WorldDef {
  pool: Pool; // what this world was drawn from (spelled out in the seed)
  seed: string; seedN: number;
  abilities: number[]; // in the order they are found
  biomes: number[]; // biomes used this run
  rooms: RoomDef[];
  gates: GateInst[];
  startRoom: number; startX: number; startY: number;
  route: RouteStep[];
  zoneBiome: number[];
  nShutters: number; nPickups: number;
  finalRoom: number;
  style: string; // macro layout style, for reporting
  genMs: number; attempt: number;
  backtrack: number[]; // seconds of already-cleared rooms between each loop's end and the next threshold
  routeSecs: number; // walking time of the intended route with no abilities used for speed
  bestiary: FoeType[]; bosses: BossDef[];
  zoneFoes: number[][]; // bestiary ids living in each zone
  startWeapon: number;
  coresNeeded: number; // sigils that wake the last boss
}
