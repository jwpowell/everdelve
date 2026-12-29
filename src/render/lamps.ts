// Light fixtures: the visible source of every light the generator places (RoomDef.lights). Each one is fixed to
// something real near its light (a post on the floor, a chain from the ceiling, a bracket on a wall; in the dark
// biome crystals that grow from the rock) and is painted once into the cached terrain chunks, glow and all.
// Colours: muted and warm or biome-tinted, never the red of danger, the cyan of the player, gold or health green.
import { T, SOLID_T } from '../core/consts';
import { RoomDef } from '../gen/types';
import { LIGHT } from '../gen/biomes';
import { Skin, h2, rgba, glow, poly } from './palette';

type G = CanvasRenderingContext2D;
export const MOUNT = { FLOOR: 0, CEIL: 1, WALL_L: 2, WALL_R: 3, AIR: 4 } as const;
/** x, y = where the light burns, r = how far it reaches in the dark; bx, by = where it is fixed. */
export interface Lamp { x: number; y: number; r: number; bx: number; by: number; mount: number; c: number; seed: number; }

/** what burns in each biome's lamps: glass, its bright middle, and the glow around it */
const FLAME: Record<string, [string, string, string]> = {
  moss: ['#a3b070', '#dfe2b4', '#a6b06c'],
  sky: ['#c9a676', '#ecd6ac', '#d8b27c'],
  umbra: ['#7a69d6', '#c3baf6', '#7f6ee6'],
  gale: ['#c99a62', '#f2dcb0', '#d8a870'],
  sunken: ['#87a076', '#d2dcb4', '#86a478'],
  forge: ['#c08a52', '#efd3a4', '#cf9458'],
};
const METAL: Record<string, [string, string]> = { // dark, and its lit edge
  moss: ['#3a4a30', '#5d7a48'], sky: ['#4a4a68', '#8486a8'], umbra: ['#2c2550', '#5c4ca6'],
  gale: ['#4a3a30', '#85684c'], sunken: ['#2c4a4a', '#5a8a80'], forge: ['#3c3634', '#75695f'],
};

const hung = (l: Lamp) => l.mount === MOUNT.AIR || (l.mount === MOUNT.CEIL && l.y - l.by > 26);

/** Find something to fix each light to. In a bright room lamps are decoration and stand well apart. */
export function placeLamps(r: RoomDef, t: Uint8Array, dark: boolean, shards: boolean): Lamp[] {
  const out: Lamp[] = [];
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= r.w || y >= r.h ? -1 : t[y * r.w + x]);
  const solid = (x: number, y: number) => at(x, y) === T.SOLID;
  const air = (x: number, y: number) => at(x, y) === T.EMPTY;
  const apart = dark ? 40 : 104;
  for (const l of r.lights) {
    if (l.c === LIGHT.HAZARD) continue; // spikes are bright themselves
    if (!dark && (l.c === LIGHT.PICKUP || l.c === LIGHT.PLATE)) continue; // these glow by themselves
    if (out.some(q => Math.hypot(q.x - l.x, q.y - l.y) < apart)) continue; // a lamp already burns here
    const tx = Math.floor(l.x / 16), ty = Math.floor(l.y / 16);
    const big = l.c === LIGHT.FEATURE, beside = big || l.c === LIGHT.PICKUP || l.c === LIGHT.PLATE; // leave the thing itself in view
    let best: Lamp | null = null, bs = dark ? 56 : 44;
    const seed = (r.seedN ^ (l.x * 31 + l.y)) & 0xffff;
    const offer = (x: number, y: number, bx: number, by: number, mount: number, cost: number) => {
      const s = Math.hypot(x - l.x, y - l.y) + cost;
      if (s < bs) { bs = s; best = { x, y, r: 40, bx, by, mount, c: l.c, seed }; }
    };
    // the nearest rock face, for a light nothing hangs or stands near
    const nearest = (limit: number, rad: number, open: boolean) => {
      const face = (x: number, y: number, bx: number, by: number, mount: number) => {
        const q = Math.hypot(bx - l.x, by - l.y);
        if (q >= limit) return;
        if (open) for (let k = 0; k < 1; k += 0.1) if (solid(Math.floor((x + (l.x - x) * k) / 16), Math.floor((y + (l.y - y) * k) / 16))) return; // rock in between
        limit = q; best = { x, y, r: rad, bx, by, mount, c: l.c, seed };
      };
      for (let y = ty - 5; y <= ty + 5; y++) for (let x = tx - 5; x <= tx + 5; x++) {
        if (!air(x, y) || r.plates.some(q => q.x === x && Math.abs(q.y - y) < 2)) continue;
        const px = x * 16, py = y * 16;
        if (solid(x, y + 1)) face(px + 8, py + 7, px + 8, py + 16, MOUNT.FLOOR);
        if (solid(x, y - 1)) face(px + 8, py + 9, px + 8, py, MOUNT.CEIL);
        if (solid(x - 1, y)) face(px + 9, py + 8, px, py + 8, MOUNT.WALL_L);
        if (solid(x + 1, y)) face(px + 7, py + 8, px + 16, py + 8, MOUNT.WALL_R);
      }
    };
    if (SOLID_T[at(tx, ty)]) { // inside the rock or an obstacle (lights are strung in straight lines through obstacles): it moves to the nearest face
      nearest(81, l.r, false);
      if (best && dark) out.push(best);
      continue;
    }
    for (let d = -3; d <= 3; d++) {
      const x = tx + d, px = x * 16 + 8;
      if (beside && Math.abs(px - l.x) < 18) continue;
      if (!air(x, ty)) continue;
      if (r.plates.some(q => q.x === x && Math.abs(q.y - ty) < 5) || r.pickups.some(q => Math.abs(q.x - px) < 14 && Math.abs(q.y - l.y) < 48)) continue; // never in front of something that matters
      // nothing solid between the light and its lamp
      let seen = true; for (let k = Math.min(0, d); k <= Math.max(0, d); k++) if (at(tx + k, ty) !== T.EMPTY && k !== 0) seen = false;
      if (!seen) continue;
      let f = ty; while (f < ty + 5 && air(x, f)) f++;
      const post = big ? 15 : 19;
      if (solid(x, f) && solid(x - 1, f) && solid(x + 1, f) && air(x, f - 2) && air(x - 1, f - 1) && air(x + 1, f - 1)) offer(px, f * 16 - post, px, f * 16, MOUNT.FLOOR, big || shards ? 0 : 7);
      let c = ty; while (c > ty - (dark ? 16 : 6) && air(x, c)) c--;
      if (solid(x, c)) { const top = (c + 1) * 16, y = Math.max(top + 11, Math.min(l.y - 6, top + (dark ? 240 : 46))); if (air(x, Math.floor((y + 6) / 16))) offer(px, y, px, top, MOUNT.CEIL, shards && y - top > 26 ? 12 : 3); }
      const wr = Math.floor((l.y - 13) / 16); // the bracket's own row: it needs wall behind it and air around it
      if (solid(x - 1, ty) && solid(x - 1, wr) && air(x, wr)) offer(x * 16 + 8, l.y - 4, x * 16, l.y - 4, MOUNT.WALL_L, 0);
      if (solid(x + 1, ty) && solid(x + 1, wr) && air(x, wr)) offer(x * 16 + 8, l.y - 4, x * 16 + 16, l.y - 4, MOUNT.WALL_R, 0);
    }
    if (!best && dark && !beside) nearest(64, 40, true);
    if (best) out.push(best);
    else if (dark && !beside) out.push({ x: l.x, y: l.y, r: 40, bx: l.x, by: l.y, mount: MOUNT.AIR, c: l.c, seed }); // (what lies beside a light is its own source)
  }
  for (const l of out) {
    if (shards && !hung(l)) { // a crystal burns in its own body, close to the rock
      const d = 9;
      l.x = l.bx + (l.mount === MOUNT.WALL_L ? d : l.mount === MOUNT.WALL_R ? -d : 0); l.y = l.by + (l.mount === MOUNT.FLOOR ? -d : l.mount === MOUNT.CEIL ? d : 0);
    } else if (r.wind && l.mount === MOUNT.CEIL) l.x += Math.sign(r.wind) * Math.min(5, (l.y - l.by) * 0.2); // hanging lamps lean with the wind
  }
  return out;
}

/** The glow around the lamps: painted over the terrain, so the rock near a lamp is lit too. */
export function paintGlow(g: G, lamps: Lamp[], skin: Skin, x0: number, y0: number, w: number, h: number, dark: boolean): void {
  const col = FLAME[skin.key][2];
  for (const l of lamps) {
    const r = l.c === LIGHT.FEATURE ? 52 : 40;
    if (l.x < x0 - r || l.x > x0 + w + r || l.y < y0 - r || l.y > y0 + h + r) continue;
    glow(g, l.x, l.y, r, col, dark ? 0.34 : 0.24); glow(g, l.x, l.y, r * 0.35, col, 0.2);
  }
}

/** The fixtures themselves: painted before the terrain, so they stand behind its edges. */
export function paintLamps(g: G, lamps: Lamp[], skin: Skin, x0: number, y0: number, w: number, h: number): void {
  for (const l of lamps) {
    if (l.x < x0 - 40 || l.x > x0 + w + 40 || l.y < y0 - 60 || l.y > y0 + h + 60) continue;
    if (skin.key === 'umbra') crystal(g, l, skin); else fixture(g, l, skin);
  }
}

/** Umbral Deep: a cluster of shards growing from whatever is nearest. */
function crystal(g: G, l: Lamp, skin: Skin): void {
  const [mid, core] = FLAME.umbra, dim = skin.rim;
  const shard = (len: number, w: number, a: number, col: string, lit: string) => {
    g.save(); g.rotate(a);
    g.fillStyle = col; poly(g, [-w, 1, -w * 0.9, -len * 0.66, 0, -len, w * 0.9, -len * 0.66, w, 1]); g.fill();
    g.fillStyle = lit; poly(g, [0, 1, 0, -len, w * 0.9, -len * 0.66, w, 1]); g.fill();
    g.restore();
  };
  g.save();
  const s = (k: number) => h2(l.seed, k, 3);
  if (hung(l)) { // one long shard, hung or hovering
    if (l.mount === MOUNT.CEIL) { g.strokeStyle = METAL.umbra[1]; g.lineWidth = 1; g.beginPath(); g.moveTo(l.bx, l.by); g.lineTo(l.x, l.y - 7); g.stroke(); }
    g.translate(l.x, l.y);
    g.fillStyle = mid; poly(g, [0, -8, 3.4, -2, 0, 9, -3.4, -2]); g.fill();
    g.fillStyle = core; poly(g, [0, -8, 3.4, -2, 0, 9]); g.fill();
    g.restore(); return;
  }
  const k = l.c === LIGHT.FEATURE ? 1.3 : 1;
  g.translate(l.bx, l.by); g.rotate(l.mount === MOUNT.CEIL ? Math.PI : l.mount === MOUNT.WALL_L ? Math.PI / 2 : l.mount === MOUNT.WALL_R ? -Math.PI / 2 : 0); g.scale(k, k);
  shard(7 + s(1) * 3, 1.9, -0.75, dim, mid); shard(8 + s(2) * 3, 2, 0.7, dim, mid);
  shard(11 + s(3) * 3, 2.3, -0.28 - s(4) * 0.1, mid, dim); shard(15 + s(5) * 3, 2.7, 0.12, mid, core);
  g.restore();
}

function fixture(g: G, l: Lamp, skin: Skin): void {
  const [md, ml] = METAL[skin.key], key = skin.key;
  const line = (pts: number[], w: number, col: string) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.stroke(); };
  const side = h2(l.seed, 1, 7) > 0.5 ? 1 : -1;
  g.save();
  // ---- what holds it ----
  const hx = l.x, hy = l.y;
  if (l.mount === MOUNT.FLOOR && l.c === LIGHT.FEATURE && key !== 'moss') { bowl(g, l, key); g.restore(); return; }
  if (key === 'moss') { // a stalk or a vine that ends in a pod
    g.strokeStyle = md; g.lineWidth = 1.7; g.lineCap = 'round'; g.beginPath();
    if (l.mount === MOUNT.FLOOR) { g.moveTo(l.bx - side * 5, l.by); g.bezierCurveTo(l.bx - side * 8, hy - 2, l.bx - side * 3, hy - 9, hx, hy - 4); }
    else if (l.mount === MOUNT.CEIL) { g.moveTo(l.bx + side * 2, l.by); g.quadraticCurveTo(l.bx - side * 3, (l.by + hy) / 2, hx, hy - 4); }
    else { g.moveTo(l.bx, l.by + 3); g.quadraticCurveTo((l.bx + hx) / 2, l.by - 9, hx, hy - 4); }
    g.stroke();
    if (l.mount === MOUNT.FLOOR) { g.fillStyle = md; for (const d of [-1, 1]) { poly(g, [l.bx - side * 5, l.by, l.bx - side * 5 + d * 6, l.by - 5, l.bx - side * 5 + d * 3, l.by]); g.fill(); } }
  } else if (l.mount === MOUNT.FLOOR) {
    g.fillStyle = md; g.fillRect(l.bx - 3.5, l.by - 2, 7, 2); g.fillRect(l.bx - 1, hy + 3, 2, l.by - hy - 3);
    g.fillStyle = ml; g.fillRect(l.bx - 1, hy + 3, 0.7, l.by - hy - 5);
  } else if (l.mount === MOUNT.CEIL) {
    g.fillStyle = md; g.fillRect(l.bx - 3, l.by, 6, 1.6);
    line([l.bx, l.by, hx, hy - 6], 1, ml);
  } else {
    line([l.bx, l.by - 7, hx, l.by - 7, hx, hy - 5], 1.5, md);
    line([l.bx, l.by - 1, (l.bx + hx) / 2, l.by - 7], 1, ml);
  }
  // ---- the lamp ----
  g.translate(hx, hy);
  const [glass, core] = FLAME[key];
  switch (key) {
    case 'moss': {
      g.fillStyle = glass; g.beginPath(); g.moveTo(0, -4); g.bezierCurveTo(5, -2, 4, 5, 0, 6); g.bezierCurveTo(-4, 5, -5, -2, 0, -4); g.fill();
      g.fillStyle = core; g.beginPath(); g.ellipse(0, 2, 1.5, 2.3, 0, 0, 7); g.fill();
      g.fillStyle = ml; poly(g, [-3.6, -0.6, 0, -5.4, 3.6, -0.6, 1.4, -2, 0, 0, -1.4, -2]); g.fill();
      break;
    }
    case 'sunken': { // a glass float in a bronze ring
      g.fillStyle = glass; g.beginPath(); g.arc(0, 0, 4, 0, 7); g.fill();
      g.fillStyle = core; g.beginPath(); g.arc(-0.6, -0.6, 1.9, 0, 7); g.fill();
      g.strokeStyle = md; g.lineWidth = 1.4; g.beginPath(); g.arc(0, 0, 4.6, 0, 7); g.stroke();
      g.fillStyle = md; g.fillRect(-2.2, -6.4, 4.4, 2); g.fillRect(-2.2, 4, 4.4, 1.8);
      break;
    }
    default: { // a framed lantern: a peaked roof in the sky, a wide hood in the wind, a cage in the foundry
      g.fillStyle = glass; g.fillRect(-3, -3.4, 6, 7);
      g.fillStyle = core; g.fillRect(-1.3, -2, 2.6, 4.6);
      g.fillStyle = md; g.fillRect(-3.8, 3.2, 7.6, 1.6);
      if (key === 'sky') { poly(g, [-4.4, -3, 0, -7.4, 4.4, -3]); g.fill(); }
      else if (key === 'gale') { poly(g, [-5.6, -2.4, -2.2, -6.4, 2.2, -6.4, 5.6, -2.4]); g.fill(); }
      else { g.fillRect(-3.8, -5.4, 7.6, 2.2); g.fillRect(-0.4, -3.4, 0.8, 7); }
      g.fillRect(-3.5, -3.4, 0.9, 7); g.fillRect(2.6, -3.4, 0.9, 7);
      g.fillStyle = ml; g.fillRect(-3.5, 3.2, 7, 0.6);
    }
  }
  g.restore();
}

/** Beside a room's own spot: a low fire bowl on a foot. */
function bowl(g: G, l: Lamp, key: string): void {
  const [md, ml] = METAL[key], [glass, core] = FLAME[key];
  g.translate(l.bx, l.by);
  g.fillStyle = md; poly(g, [-5, 0, -2, -3, -1.6, -9, 1.6, -9, 2, -3, 5, 0]); g.fill();
  g.fillStyle = glass; poly(g, [-4.6, -13, -2.6, -17, -1.2, -14.6, 0.6, -20, 2.2, -15, 3.4, -16.6, 4.6, -13]); g.fill();
  g.fillStyle = core; poly(g, [-2.2, -13, -0.6, -15, 0.6, -17, 2, -13]); g.fill();
  g.fillStyle = md; poly(g, [-7, -13.4, 7, -13.4, 4, -8.6, -4, -8.6]); g.fill();
  g.fillStyle = ml; g.fillRect(-7, -13.8, 14, 1);
}
