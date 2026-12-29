// Biome features in room interiors: the physical rule of a biome, built into its floors.
//   Mossgrave        springcaps (T.BOUNCE): set in the floor, at the bottom of shallow pits, and under
//                    ledges only a bounce can reach
//   Sunken Archive   water (T.WATER): every hollow of the floor is flooded, and basins are dug into long flats
//   Cinder Foundry   belts (T.BELT_L / T.BELT_R): stretches of moving floor
// (Umbral Deep's darkness is in lights.ts; Gale Reach's wind and Skyvault's gravity are physics classes.)
//
// What keeps the world's guarantees whole:
//  - nothing is placed near an obstacle (9 columns either side of its stamp: the stamp, its entrances, the
//    clean approach and the whole box the block proof floods), near a door, or on a room's feature spot;
//  - the room validator treats every feature conservatively: a springcap is not footing, a belt is footing
//    to walk on but never to jump from or land on, water is crossed only bank to bank (see Nav). Whatever
//    route the validator finds therefore never needs a bounce, a belt ride or a swim it has not modelled;
//  - features are added last and the room is validated again; if they break anything, they are taken out.
import { RNG } from '../core/rng';
import { T } from '../core/consts';
import { Grid } from './gates';

export interface FeatCtx {
  g: Grid; rng: RNG;
  x0: number; x1: number; // the part of the room to work in (columns)
  ground: Int16Array; ceil: Int16Array; bands: [number, number][];
  keep: (x: number) => boolean; // columns a feature may touch
}

export const FEATURE_TILES: number[] = [T.BOUNCE, T.WATER, T.BELT_L, T.BELT_R];

interface Run { a: number; b: number; gy: number; }

function inBand(c: FeatCtx, x: number): boolean { return c.bands.some(b => x >= b[0] - 1 && x <= b[1] + 1); }

/** plain floor: solid underfoot, two empty tiles above, not part of a tower */
function plain(c: FeatCtx, x: number): boolean {
  const { g } = c;
  if (x < c.x0 || x > c.x1) return false;
  const gy = c.ground[x];
  if (gy < 5 || gy > g.h - 1 || inBand(c, x)) return false;
  return g.get(x, gy) === T.SOLID && g.get(x, gy - 1) === T.EMPTY && g.get(x, gy - 2) === T.EMPTY;
}
function usable(c: FeatCtx, x: number): boolean { return plain(c, x) && c.keep(x); }

/** maximal runs of usable columns at one height */
function runs(c: FeatCtx): Run[] {
  const out: Run[] = [];
  let x = c.x0;
  while (x <= c.x1) {
    if (!usable(c, x)) { x++; continue; }
    let b = x;
    while (b + 1 <= c.x1 && usable(c, b + 1) && c.ground[b + 1] === c.ground[x]) b++;
    out.push({ a: x, b, gy: c.ground[x] });
    x = b + 1;
  }
  return out;
}

// ---- Cinder Foundry ----
function belts(c: FeatCtx): number {
  const { g, rng } = c;
  let n = 0;
  for (const r of runs(c)) {
    // plain floor stays at each end of the stretch: somewhere to jump from and land on
    const margin = r.b - r.a + 1 >= 8 ? 2 : 1;
    let a = r.a + margin;
    const end = r.b - margin;
    while (end - a + 1 >= 3 && rng.chance(n ? 0.7 : 0.95)) {
      const len = rng.int(3, Math.min(10, end - a + 1));
      const at = a + rng.int(0, Math.min(3, end - a + 1 - len));
      const tile = rng.chance(0.5) ? T.BELT_L : T.BELT_R;
      for (let x = at; x < at + len; x++) g.set(x, r.gy, tile);
      n += len;
      a = at + len + rng.int(2, 4);
    }
  }
  return n;
}

// ---- Mossgrave ----
function springcaps(c: FeatCtx): number {
  const { g, rng } = c;
  let n = 0;
  // spike pits become spring pits: fall in and be thrown back out
  for (let x = c.x0; x <= c.x1; x++) {
    const gy = c.ground[x];
    if (gy < 5 || gy + 1 > g.h - 2 || g.get(x, gy + 1) !== T.SPIKE || g.get(x, gy) !== T.EMPTY) continue;
    let b = x;
    while (b + 1 <= c.x1 && c.ground[b + 1] === gy && g.get(b + 1, gy + 1) === T.SPIKE && g.get(b + 1, gy) === T.EMPTY) b++;
    let ok = rng.chance(0.65);
    for (let k = x; k <= b; k++) if (!c.keep(k)) ok = false;
    if (ok) { for (let k = x; k <= b; k++) g.set(k, gy + 1, T.BOUNCE); n += b - x + 1; }
    x = b;
  }
  // caps set one tile down into the floor (a hollow to step into or hop over); where the ceiling is high, a
  // ledge only a bounce reaches (a jump clears 3 tiles; a bounce with Jump held, 5 from the cap: 4 above the floor)
  for (const r of runs(c)) {
    const len = r.b - r.a + 1;
    if (len < 3 || r.gy + 1 > g.h - 1 || !rng.chance(n ? 0.65 : 0.95)) continue;
    const cap = r.a + rng.int(1, len - 2);
    if (g.get(cap, r.gy + 1) !== T.SOLID || g.get(cap - 1, r.gy + 1) !== T.SOLID || g.get(cap + 1, r.gy + 1) !== T.SOLID) continue;
    g.set(cap, r.gy, T.EMPTY); g.set(cap, r.gy + 1, T.BOUNCE); n++;
    const dir = rng.chance(0.5) ? 1 : -1;
    for (const d of [dir, -dir]) {
      const l0 = d > 0 ? cap + 2 : cap - 4, l1 = l0 + 2, row = r.gy - 4;
      let ok = row >= 4;
      for (let x = l0 - 1; x <= l1 + 1 && ok; x++) {
        if (x < c.x0 || x > c.x1 || !c.keep(x) || inBand(c, x) || c.ground[x] < r.gy - 1 || c.ceil[x] > row - 3) { ok = false; break; }
        for (let y = row - 3; y <= r.gy - 1; y++) if (g.get(x, y) !== T.EMPTY) ok = false; // nothing else hangs here
      }
      for (let y = row - 3; y <= r.gy - 1 && ok; y++) if (g.get(cap, y) !== T.EMPTY || g.get(cap + d, y) !== T.EMPTY) ok = false;
      if (!ok) continue;
      for (let x = l0; x <= l1; x++) g.set(x, row, T.ONEWAY);
      break;
    }
  }
  return n;
}

// ---- Sunken Archive ----
function water(c: FeatCtx): number {
  const { g, rng } = c;
  let n = 0;
  // 0. flooded stretches: a length of floor, steps and all, cut down below the level of its lower bank and filled
  {
    let u0 = c.x0;
    while (u0 <= c.x1) {
      if (!usable(c, u0)) { u0++; continue; }
      let u1 = u0;
      while (u1 + 1 <= c.x1 && usable(c, u1 + 1) && Math.abs(c.ground[u1 + 1] - c.ground[u1]) <= 2) u1++;
      const span = u1 - u0 + 1;
      if (span >= 7 && rng.chance(0.85)) {
        for (let tries = 0; tries < 8; tries++) {
          const len = rng.int(5, Math.min(18, span - 2));
          const a = u0 + 1 + rng.int(0, span - 2 - len), b = a + len - 1;
          const ga = c.ground[a - 1], gb = c.ground[b + 1];
          if (Math.abs(ga - gb) > 1) continue; // both banks within a tile of the surface
          const lv = Math.max(ga, gb);
          if (lv + 1 > g.h - 1) continue;
          const deep = Math.min(g.h - 1, lv + rng.int(1, 2)), d0 = a + rng.int(1, 2), d1 = b - rng.int(1, 2);
          const floor = (x: number) => Math.max(c.ground[x], x >= d0 && x <= d1 ? deep : lv + 1);
          let ok = true;
          for (let x = a; x <= b && ok; x++) {
            if (c.ground[x] - lv > 4) ok = false;
            for (let y = lv - 2; y < Math.min(lv, c.ground[x]) && ok; y++) if (y < c.ground[x] && g.get(x, y) !== T.EMPTY) ok = false; // air over the surface
            for (let y = Math.max(lv, c.ground[x] + 1); y <= floor(x) && ok; y++) if (g.get(x, y) !== T.SOLID) ok = false; // solid to cut into
            for (let y = lv; y < c.ground[x] && ok; y++) if (g.get(x, y) !== T.EMPTY) ok = false; // nothing in the water
          }
          for (let y = lv; y <= deep && ok; y++) if ((y >= ga && g.get(a - 1, y) !== T.SOLID) || (y >= gb && g.get(b + 1, y) !== T.SOLID)) ok = false;
          if (!ok) continue;
          for (let x = a; x <= b; x++) {
            const f = floor(x);
            for (let y = Math.min(c.ground[x], lv - 2); y < f; y++) { if (y < lv) { if (y >= c.ground[x]) g.set(x, y, T.EMPTY); } else { g.set(x, y, T.WATER); n++; } }
            c.ground[x] = f;
          }
          break;
        }
      }
      u0 = u1 + 1;
    }
  }
  // 1. every hollow of the floor fills like rain would fill it: to the brim of its lower bank (4 tiles deep at most)
  {
    const L = c.x0, R = c.x1;
    // the highest ground to the left and to the right of each column (rows: smaller is higher); the lower of the two holds the water
    const lvl = new Int16Array(R + 2).fill(32000);
    const lm = new Int16Array(R + 2);
    let m = -1;
    for (let x = L; x <= R; x++) { lm[x] = m; const gy = c.ground[x]; if (gy >= 0) m = m < 0 ? gy : Math.min(m, gy); }
    m = -1;
    for (let x = R; x >= L; x--) { if (lm[x] >= 0 && m >= 0) lvl[x] = Math.max(lm[x], m); const gy = c.ground[x]; if (gy >= 0) m = m < 0 ? gy : Math.min(m, gy); }
    let x = L;
    while (x <= R) {
      if (!(c.ground[x] > lvl[x])) { x++; continue; }
      let b = x, low = c.ground[x];
      while (b + 1 <= R && c.ground[b + 1] > lvl[b + 1] && lvl[b + 1] === lvl[x]) { b++; low = Math.max(low, c.ground[b]); }
      const lv = Math.max(lvl[x], low - 4);
      // the pools of this hollow at that level
      for (let a = x; a <= b; a++) {
        if (!(c.ground[a] > lv)) continue;
        let e = a;
        while (e + 1 <= b && c.ground[e + 1] > lv) e++;
        let ok = plain(c, a - 1) && plain(c, e + 1) && c.ground[a - 1] <= lv && c.ground[e + 1] <= lv && e - a + 1 <= 26;
        for (let k = a; k <= e && ok; k++) {
          if (!usable(c, k)) ok = false;
          for (let y = lv - 2; y < c.ground[k] && ok; y++) if (g.get(k, y) !== T.EMPTY) ok = false; // nothing in the water, air over it
        }
        if (ok) for (let k = a; k <= e; k++) for (let y = lv; y < c.ground[k]; y++) { g.set(k, y, T.WATER); n++; }
        a = e;
      }
      x = b + 1;
    }
  }
  // 2. basins dug into long flats: a stepped bottom, the surface level with the floor or one tile below it
  for (const r of runs(c)) {
    const len = r.b - r.a + 1;
    if (len < 4 || !rng.chance(n ? 0.6 : 0.95)) continue;
    const margin = len >= 8 ? 2 : 1; // plain floor left at each end: the banks
    const plen = rng.int(Math.min(3, len - 2 * margin), Math.min(14, len - 2 * margin));
    const pa = r.a + margin + rng.int(0, len - 2 * margin - plen), pb = pa + plen - 1;
    const room = g.h - 2 - r.gy; // rows that can be dug and still leave a floor
    if (room < 1) continue;
    const edge = Math.min(room, rng.int(1, 2)), mid = Math.min(room, edge + rng.int(0, 2));
    const lip = edge >= 2 && rng.chance(0.3) ? 1 : 0; // surface one tile below the bank
    const depth = (x: number) => (plen >= 5 && x >= pa + 2 && x <= pb - 2 ? mid : edge);
    let ok = true;
    for (let x = pa - 1; x <= pb + 1 && ok; x++) for (let y = r.gy + 1; y <= r.gy + mid; y++) if (g.get(x, y) !== T.SOLID) ok = false;
    if (g.get(pa - 1, r.gy) !== T.SOLID || g.get(pb + 1, r.gy) !== T.SOLID) ok = false;
    if (!ok) continue;
    for (let x = pa; x <= pb; x++) {
      const d = depth(x);
      for (let y = r.gy; y < r.gy + d; y++) { g.set(x, y, y - r.gy < lip ? T.EMPTY : T.WATER); n++; }
      c.ground[x] = r.gy + d;
    }
  }
  return n;
}

/** Add the biome's feature to one part of a room. Returns how many tiles it placed. */
export function addFeatures(biome: number, c: FeatCtx): number {
  if (c.x1 - c.x0 < 8) return 0;
  if (biome === 0) return springcaps(c);
  if (biome === 4) return water(c);
  if (biome === 5) return belts(c);
  return 0;
}
