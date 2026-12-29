// Fill a finished world with things to fight and things to find: the run's bestiary and bosses,
// where enemies stand, what the caches hold, and what each arena needs for its boss.
import { RNG } from '../core/rng';
import { T, SOLID_T, AB } from '../core/consts';
import { RoomDef, SpawnDef, SIDE } from './types';
import { BIOMES } from './biomes';
import { FoeType, BossDef, makeFoe, makeBoss, MOVE, ATK, SWEEP } from '../sim/foes';
import { WEAPONS, MODS } from '../sim/arms';
import { Pool, FULL_POOL } from '../core/pool';

export interface Populated { bestiary: FoeType[]; bosses: BossDef[]; zoneFoes: number[][]; startWeapon: number; coresNeeded: number; nPickups: number; }

const NO_FOES = new Set(['start', 'shrine']);

function free(r: RoomDef, x: number, y: number, hw: number, hh: number): boolean {
  const x0 = Math.floor((x - hw) / 16), x1 = Math.floor((x + hw - 0.01) / 16), y0 = Math.floor((y - hh) / 16), y1 = Math.floor((y + hh - 0.01) / 16);
  if (x0 < 1 || y0 < 1 || x1 >= r.w - 1 || y1 >= r.h - 1) return false;
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (r.t[ty * r.w + tx] !== T.EMPTY) return false;
  return true;
}

/**
 * Columns where an enemy may stand: clear of doors, of the obstacle and of the room's feature. A fight room's
 * enemies come once its doors are locked and its prize appears when they are gone, so there only the side doors
 * are kept clear (that is where the player walks in): with the middle and the hatches left out too, a one-screen
 * room can have no column left at all, and its fight would be over before it began.
 */
function columns(r: RoomDef, fight = false, doorway = 9): number[] {
  const ok: number[] = [];
  for (let x = 3; x < r.w - 3; x++) {
    const gy = r.ground[x];
    if (!(gy > 3) || gy >= r.h) continue;
    if (r.t[gy * r.w + x] !== T.SOLID || r.t[(gy - 1) * r.w + x] !== T.EMPTY || r.t[(gy - 2) * r.w + x] !== T.EMPTY) continue;
    if (r.t[gy * r.w + x - 1] !== T.SOLID || r.t[gy * r.w + x + 1] !== T.SOLID) continue; // not on a lip
    let bad = false;
    for (const d of r.doors) {
      if (d.side === SIDE.L && x < doorway && Math.abs(gy - d.pos) < 6) bad = true;
      if (d.side === SIDE.R && x > r.w - 1 - doorway && Math.abs(gy - d.pos) < 6) bad = true;
      if (!fight && d.side >= 2 && x > d.pos - 4 && x < d.pos + 8) bad = true;
    }
    if (r.gate && x > r.gate.ox - 7 && x < r.gate.ox + r.gate.stamp.w + 6) bad = true;
    if (!fight && r.feature && Math.abs(x * 16 + 8 - r.spot.x) < 88) bad = true;
    for (const pl of r.plates) if (Math.abs(pl.x - x) < 4) bad = true;
    if (!bad) ok.push(x);
  }
  return ok;
}

/**
 * Can a player stand level with something on the floor of this column, at a distance? It needs a flat run of
 * floor at its own height, at least 4 tiles long on one side (6 with its own tile and the other side), with
 * 3 tiles of headroom all along. Without it a ground enemy sits on a little step and can only be hit at a slant.
 */
function levelGround(r: RoomDef, x: number): boolean {
  const gy = r.ground[x];
  const flat = (c: number) => c >= 1 && c < r.w - 1 && r.ground[c] === gy && r.t[gy * r.w + c] === T.SOLID
    && r.t[(gy - 1) * r.w + c] === T.EMPTY && r.t[(gy - 2) * r.w + c] === T.EMPTY && r.t[(gy - 3) * r.w + c] === T.EMPTY;
  if (gy < 4 || !flat(x)) return false;
  let left = 0, right = 0;
  while (flat(x - left - 1)) left++;
  while (flat(x + right + 1)) right++;
  return Math.max(left, right) >= 4 && left + right + 1 >= 6;
}

function place(r: RoomDef, ft: FoeType, x: number, rng: RNG, floorOnly = false, sideFloor = false): SpawnDef | null {
  const gy = r.ground[x];
  const px = x * 16 + 8;
  // how much headroom is there?
  let cy = gy - 1;
  while (cy > 0 && r.t[cy * r.w + x] === T.EMPTY) cy--;
  const room = gy - 1 - cy; // empty tiles above the floor
  const ceilSolid = SOLID_T[r.t[cy * r.w + x]] === 1 && r.t[cy * r.w + x] === T.SOLID;
  // (arena fights must be winnable with any weapon, so nothing there sits out of reach on the ceiling,
  //  and whatever stands on the ground stands on the arena's main floor, the level of its centre, not up on a step at its edge;
  //  where that floor is little more than the pit round a hatch, the level ground beside it will do)
  const onMain = !floorOnly || sideFloor || gy === Math.floor(r.spot.y / 16);
  switch (floorOnly && (ft.move === MOVE.CEIL || ft.move === MOVE.ANCHOR) ? MOVE.CRAWL : ft.move) {
    case MOVE.CEIL: {
      if (!ceilSolid || room < 4 || room > 12) return null;
      const y = (cy + 1) * 16 + ft.hh;
      return free(r, px, y, ft.hw, ft.hh) ? { x: px, y, enemy: ft.id, up: -1, wave: 0 } : null;
    }
    case MOVE.ANCHOR: {
      if (ceilSolid && room >= 5 && room <= 10 && rng.chance(0.4)) { const y = (cy + 1) * 16 + ft.hh; if (free(r, px, y, ft.hw, ft.hh)) return { x: px, y, enemy: ft.id, up: -1, wave: 0 }; }
      const y = gy * 16 - ft.hh;
      return onMain && levelGround(r, x) && free(r, px, y, ft.hw, ft.hh) ? { x: px, y, enemy: ft.id, up: 1, wave: 0 } : null;
    }
    case MOVE.FLOAT: case MOVE.DART: {
      if (room < 5) return null;
      const lift = Math.min(room - 2, rng.int(3, 5));
      const y = gy * 16 - lift * 16;
      return free(r, px, y, ft.hw + 2, ft.hh + 2) ? { x: px, y, enemy: ft.id, up: 1, wave: 0 } : null;
    }
    default: {
      const y = gy * 16 - ft.hh;
      return onMain && levelGround(r, x) && free(r, px, y, ft.hw, ft.hh) ? { x: px, y, enemy: ft.id, up: 1, wave: 0 } : null;
    }
  }
}

/** How many enemies an arena's wave has: 3 then 4 across two screens, 2 then 3 in one, and one more in the last zones (4 and up). */
export const waveSize = (r: RoomDef, wave: number): number => (r.w > 32 ? 1 + wave : wave) + (r.zone >= 4 ? 1 : 0) + 1;
/** Two waves for an arena, never fewer enemies than meant: random spots first, then every spot there is. */
function fillArena(r: RoomDef, types: FoeType[], bestiary: FoeType[], rng: RNG): void {
  const cols = columns(r, true), close = columns(r, true, 4); // (close: nearer the side doors, for rooms with one on each side of a pit)
  // nothing that belongs on a ceiling; if none of the zone's own enemies finds a place, whatever flies does (any open column will do for it)
  const near = bestiary.filter(t => t.boss < 0 && t.tier <= r.zone && t.move !== MOVE.CEIL).sort((a, b) => b.tier - a.tier);
  // (a world can draw nothing but ceiling dwellers for its first zones: then the first that stand or fly in a later one come early)
  const later = bestiary.filter(t => t.boss < 0 && t.move !== MOVE.CEIL).sort((a, b) => a.tier - b.tier);
  const ok = [types.filter(t => t.move !== MOVE.CEIL), near.filter(t => t.tier >= r.zone - 1), near, later.filter(t => t.tier === later[0].tier)].find(l => l.length) ?? types;
  const fliers = near.filter(t => t.move === MOVE.FLOAT || t.move === MOVE.DART).slice(0, 2);
  // (a few tries at each wave: where there is little room, whoever takes the middle of it leaves none for the others)
  for (let wave = 1; wave <= 2; wave++) for (let again = 0; again < 8; again++) {
    const n = waveSize(r, wave);
    let have = 0;
    r.spawns = r.spawns.filter(s => s.wave !== wave);
    const add = (ft: FoeType, x: number, gap: number, side = false): void => {
      const s = place(r, ft, x, rng, true, side);
      if (!s || r.spawns.some(q => q.wave === wave && Math.abs(q.x - s.x) < gap)) return;
      s.wave = wave; r.spawns.push(s); have++;
    };
    if (close.length) for (let i = 0; i < n; i++) { const h0 = have; for (let tries = 0; tries < 12 && have === h0; tries++) add(rng.pick(ok), rng.pick(cols.length ? cols : close), 40); }
    for (const [set, gap, side] of [[ok, 40, false], [ok, 40, true], [fliers, 40, true], [ok, 26, true], [fliers, 26, true]] as [FoeType[], number, boolean][]) {
      if (have >= n) break;
      for (const x of rng.shuffle((side ? close : cols).slice())) for (const ft of rng.shuffle(set.slice())) if (have < n) add(ft, x, gap, side);
    }
    if (have >= n) break;
  }
}

/** Beds of loose soil for a boss whose shock is dodged by burrowing: always there, each in the surface of its own stretch of floor. */
function soilBeds(r: RoomDef): void {
  const at = (x: number, y: number) => r.t[y * r.w + x];
  const taken: number[] = []; // columns
  // a stretch [a, a+n) of level rock floor with headroom, clear of hatches and other beds; returns its surface row
  const level = (a: number, n: number): number => {
    const g = r.ground[a];
    if (a < 2 || a + n > r.w - 2 || g < 6) return -1;
    for (let x = a - 1; x <= a + n; x++) {
      if (r.ground[x] !== g || at(x, g) !== T.SOLID) return -1;
      for (let y = g - 4; y < g; y++) if (at(x, y) !== T.EMPTY) return -1;
      if (taken.includes(x)) return -1;
      if (g === r.h - 1 && r.pickups.some(pk => Math.abs(pk.x - (x * 16 + 8)) < 20)) return -1;
    }
    return g;
  };
  for (const fx of [0.2, 0.5, 0.8]) {
    const want = Math.round(r.w * fx) - 3;
    bed: for (const n of [7, 5, 4]) for (let d = 0; d < r.w * 0.2; d++) for (const a of [want + d, want - d]) {
      const g = level(a, n);
      if (g < 0) continue;
      for (let x = a; x < a + n; x++) {
        taken.push(x);
        // where the floor is the room's own bottom row nothing can be dug: there the bed is a low mound on top of it
        if (g === r.h - 1) { r.t[(g - 1) * r.w + x] = T.SOIL; continue; }
        r.t[g * r.w + x] = T.SOIL;
        if (g + 1 < r.h - 1 && at(x, g + 1) === T.SOLID) r.t[(g + 1) * r.w + x] = T.SOIL;
      }
      break bed;
    }
  }
}

/**
 * Rings for a boss whose shock is dodged by Tether: every eight columns or so, so that wherever the player stands one is a step
 * away. The pull ends at the ring and throws the player on; what counts is how long they stay up. So each ring hangs eight tiles
 * over its own stretch of floor (not over the arena's lowest), with air above it, and clear of the one-way ledges of a hatch:
 * whoever comes down on one of those is standing on something again, too soon.
 */
function rings(r: RoomDef): void {
  const at = (x: number, y: number) => (y < 0 ? T.SOLID : r.t[y * r.w + x]), n = Math.round((r.w - 4) / 8);
  let last = -9;
  for (let i = 0; i < n; i++) {
    const mid = 2 + ((r.w - 4) * (i + 0.5)) / n;
    let bx = -1, by = 0, bs = -1e9;
    for (let x = Math.max(3, Math.round(mid) - 4); x <= Math.min(r.w - 4, Math.round(mid) + 4); x++) {
      const g = r.ground[x];
      if (g < 9 || x - last < 5) continue;
      for (const up of [8, 7, 6]) {
        const y = g - up;
        let s = -Math.abs(x - mid) - 6 * (8 - up), open = true;
        for (let k = y - 1; k < g; k++) if (SOLID_T[at(x, k)]) open = false;
        if (!open) continue;
        for (let k = y - 2; k >= y - 4; k--) if (SOLID_T[at(x, k)]) s -= 3;
        for (let c = x - 2; c <= x + 2; c++) { if (r.ground[c] < g) s -= 2; for (let k = y - 2; k < r.ground[c]; k++) if (at(c, k) === T.ONEWAY) s -= 5; }
        if (s > bs) { bs = s; bx = x; by = y; }
      }
    }
    if (bx >= 0) { r.anchors.push(bx * 16 + 8, by * 16); last = bx; }
  }
}

export function populate(rooms: RoomDef[], abilities: number[], zoneBiome: number[], finalRoom: number, nPickups0: number, rng: RNG, pool: Pool = FULL_POOL): Populated {
  // ---- who lives where ----
  const bestiary: FoeType[] = [];
  const zoneFoes: number[][] = [];
  const used = new Set<number>();
  for (let z = 0; z <= 6; z++) {
    const n = z === 0 ? 2 : z === 6 ? 2 : 3;
    const ids: number[] = [];
    const local = new Set<number>(used);
    for (let i = 0, again = 0; i < n; i++) {
      // (a second try needs a stream of its own: the same one would draw the same enemy for ever)
      const f = makeFoe(rng.fork(`foe${z}.${i}${again ? '.' + again : ''}`), bestiary.length, zoneBiome[z], z, local, z === 0 || (z === 1 && i === 0), pool.parts);
      // one mover of each kind per zone keeps a zone's enemies distinct from each other
      if (again < 50 && ids.some(j => bestiary[j].move === f.move && bestiary[j].atk === f.atk)) { i--; again++; continue; }
      again = 0;
      used.add(f.move * 16 + f.atk);
      bestiary.push(f); ids.push(f.id);
    }
    zoneFoes.push(ids);
  }
  // the last stretch brings back the worst of what came before
  zoneFoes[6].push(...zoneFoes[5].slice(0, 2), zoneFoes[4][0]);

  // ---- bosses ----
  const bosses: BossDef[] = [];
  const addBoss = (bd: BossDef): number => {
    const foe: FoeType = { id: bestiary.length, name: bd.name, biome: bd.biome, tier: bd.zone, body: 1, move: MOVE.ANCHOR, atk: ATK.NONE, trig: 0, def: 0, hw: bd.hw, hh: bd.hh, hp: bd.hp, speed: 1, seed: bd.seed, boss: bd.id };
    bestiary.push(foe); bd.foe = foe.id; bosses.push(bd);
    return foe.id;
  };

  let gid = nPickups0;
  const weaponsIn = WEAPONS.map((_, i) => i).filter(i => pool.wp & (1 << i));
  const startWeapon = weaponsIn[rng.fork('w0').int(0, weaponsIn.length - 1)];
  // loot order: every run sees a different handful of weapons and modifiers
  const lr = rng.fork('loot');
  const weaponPool = lr.shuffle(weaponsIn.filter(i => i !== startWeapon));
  const modPool = lr.shuffle(MODS.map((_, i) => i).filter(i => pool.md & (1 << i)));
  let wi = 0, mi = 0;
  const nextWeapon = () => weaponPool[wi++ % weaponPool.length];
  const nextMod = () => modPool[mi++ % modPool.length];

  let cacheN = 0;
  const cachePlan = ['mod', 'weapon', 'maxhp', 'mod', 'mod', 'weapon', 'maxhp', 'mod'];
  for (const r of rooms) {
    const rr = rng.fork('pop' + r.id);
    // ---- treasure ----
    for (const pk of r.pickups) {
      if (pk.kind !== 'cache') continue;
      const what = cachePlan[cacheN++ % cachePlan.length];
      pk.kind = what; pk.id = what === 'mod' ? nextMod() : what === 'weapon' ? nextWeapon() : 0;
    }
    if (r.feature === 'start') {
      // a second weapon lies beside the start, so the first choice of the run is made at once
      const gx = Math.floor(r.spot.x / 16), gy = Math.floor(r.spot.y / 16);
      for (const dx of [4, -4, 5, -5, 6, -6]) {
        const x = gx + dx;
        if (x < 3 || x >= r.w - 3 || r.ground[x] !== gy || r.t[(gy - 1) * r.w + x] !== T.EMPTY || r.t[gy * r.w + x] !== T.SOLID) continue;
        r.pickups.push({ gid: gid++, kind: 'weapon', id: nextWeapon(), x: x * 16 + 8, y: gy * 16 - 14 });
        break;
      }
    }
    if (r.feature === 'boss' || r.feature === 'arena') {
      r.pickups.push({ gid: gid++, kind: 'core', id: r.zone, x: r.spot.x, y: r.spot.y - 14, after: true });
      const side = r.spot.x > r.w * 8 ? -1 : 1;
      // the second prize stands on the floor of its own column (an arena floor may step: never bury it)
      const sc = Math.floor(r.spot.x / 16), srow = Math.floor(r.spot.y / 16);
      const floorAt = (c: number) => { const gy = r.ground[c]; return c > 2 && c < r.w - 3 && gy > 3 && gy < r.h && r.t[gy * r.w + c] === T.SOLID && r.t[(gy - 1) * r.w + c] === T.EMPTY && r.t[(gy - 2) * r.w + c] === T.EMPTY ? gy : -1; };
      let px2 = r.spot.x + side * 48, py2 = r.spot.y, found = false;
      for (const same of [true, false]) { for (const d of [3, 4, 2, 5, -3, -4, -2, -5, 6, -6]) { const c = sc + side * d, gy = floorAt(c); if (gy < 0 || (same && gy !== srow)) continue; px2 = c * 16 + 8; py2 = gy * 16; found = true; break; } if (found) break; }
      r.pickups.push({ gid: gid++, kind: r.feature === 'boss' ? 'mod' : 'maxhp', id: r.feature === 'boss' ? nextMod() : 0, x: px2, y: py2 - 14, after: true });
    }

    // ---- enemies ----
    r.spawns = [];
    if (NO_FOES.has(r.feature) || r.role === 'start') continue;
    const types = zoneFoes[r.zone].map(i => bestiary[i]);
    const lowGrav = BIOMES[r.biome].cls === 'L';
    if (r.feature === 'boss' || r.feature === 'final') {
      const final = r.feature === 'final';
      const ability = final ? abilities[abilities.length - 1] : abilities[r.zone - 1];
      const bd = makeBoss(rr.fork('boss'), bosses.length, r.zone, r.biome, ability, lowGrav, final, abilities.slice().reverse());
      const foe = addBoss(bd);
      r.boss = bd.id;
      r.spawns.push({ x: r.spot.x, y: r.spot.y - 70, enemy: foe, up: 1, wave: 0 });
      // what the arena must offer for the boss's ability attack
      const needs = (a: number) => bd.sweeps.some(s => s.ability === a);
      if (needs(AB.TETHER)) {
        rings(r); // rings to be thrown up by
      }
      if (needs(AB.BURROW)) {
        soilBeds(r); // beds of soil to dive into
      }
      void SWEEP;
      continue;
    }
    if (r.feature === 'arena') {
      fillArena(r, types, bestiary, rr); // two waves across the floor and the air above it
      continue;
    }
    const cols = columns(r);
    if (!cols.length) continue;
    const cells = r.cw * r.ch;
    const dens = r.zone === 0 ? 0.7 : r.gate ? 0.8 : 1.25;
    let n = Math.round(cells * dens + rr.f() * 0.9 - 0.2);
    if (r.role === 'cache') n = Math.max(1, n);
    n = Math.min(n, 2 + cells * 2, 7);
    for (let i = 0; i < n; i++) {
      for (let tries = 0; tries < 14; tries++) {
        const ft = rr.pick(types);
        const s = place(r, ft, rr.pick(cols), rr);
        if (!s) continue;
        if (r.spawns.some(q => Math.abs(q.x - s.x) < 56 && Math.abs(q.y - s.y) < 48)) continue;
        r.spawns.push(s); break;
      }
    }
  }
  void finalRoom;
  return { bestiary, bosses, zoneFoes, startWeapon, coresNeeded: 5, nPickups: gid };
}
