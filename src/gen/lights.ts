// Lights for every room: doors, obstacles, things to collect, plates, hazards, and lamps along the way.
// In a dark biome the renderer shows only what lies inside a light or within the player's own glow, so the
// lamps are placed for that case: the way from each door to the others (and to the obstacle) is a chain of
// lit patches with gaps the player's glow bridges, every obstacle is lit at both mouths and through its
// inside, and every spike outside an obstacle has a light of its own. Lights change nothing physical.
import { T } from '../core/consts';
import { hypot } from '../core/trig';
import { RoomDef, LightDef } from './types';
import { Nav } from './nav';
import { LIGHT, PLAYER_GLOW } from './biomes';

export const WAY_R = 56; // radius of a lamp along the way
/** No point of a route between doors is farther than this from the edge of a light (the player's glow covers it). */
export const WAY_GAP = PLAYER_GLOW - 16;

export function lightRoom(r: RoomDef): void {
  const L: LightDef[] = [];
  const W = r.w * 16, H = r.h * 16;
  const add = (x: number, y: number, rad: number, c: number) => { L.push({ x: Math.round(Math.max(8, Math.min(W - 8, x))), y: Math.round(Math.max(8, Math.min(H - 8, y))), r: rad, c }); };
  const cellXY = (c: number): [number, number] => { const cx = c % r.w, cy = (c - cx) / r.w; return [cx * 16 + 8, cy * 16 + 8]; };
  // doors
  for (const c of r.doorCells) { const [x, y] = cellXY(c); add(x, y - 8, 64, LIGHT.DOOR); }
  // the obstacle: both mouths, and lamps through it
  const g = r.gate;
  let near = -1, far = -1;
  if (g) {
    const st = g.stamp;
    const nx = g.mirrored ? g.ox + st.w - 1 : g.ox, fx = g.mirrored ? g.ox : g.ox + st.w - 1;
    near = (g.oy + st.nearY - 1) * r.w + nx; far = (g.oy + st.farY - 1) * r.w + fx;
    const [ax, ay] = cellXY(near), [bx, by] = cellXY(far);
    add(ax, ay - 8, 72, LIGHT.GATE); add(bx, by - 8, 72, LIGHT.GATE);
    const d = hypot(bx - ax, by - ay), n = Math.floor(d / 104);
    for (let i = 1; i <= n; i++) { const f = i / (n + 1); add(ax + (bx - ax) * f, ay + (by - ay) * f - 8, 60, LIGHT.GATE); }
  }
  for (const pl of r.plates) add(pl.x * 16 + 8, pl.y * 16 + 8, 40, LIGHT.PLATE);
  for (const pk of r.pickups) add(pk.x, pk.y, 44, LIGHT.PICKUP);
  if (r.feature) add(r.spot.x, r.spot.y - 20, 72, LIGHT.FEATURE);
  // spikes outside the obstacle: one light per row of them
  for (let y = 1; y < r.h - 1; y++) for (let x = 1; x < r.w - 1; x++) {
    if (r.t[y * r.w + x] !== T.SPIKE) continue;
    let b = x;
    while (b + 1 < r.w - 1 && r.t[y * r.w + b + 1] === T.SPIKE) b++;
    const inStamp = g && y >= g.oy && y < g.oy + g.stamp.h && x >= g.ox && b < g.ox + g.stamp.w;
    if (!inStamp) for (let s = x; s <= b; s += 5) { const e = Math.min(b, s + 4); add((s + e + 1) * 8, y * 16, 32 + 8 * (e - s + 1), LIGHT.HAZARD); }
    x = b;
  }
  // lamps along the way: door to door, and door to its side's mouth (shutters taken as open)
  const t = r.t.slice();
  for (const sh of r.shutters) t[sh.y * r.w + sh.x] = sh.open;
  const nav = new Nav({ w: r.w, h: r.h, t }, r.cls, r.wind);
  const lit = (x: number, y: number) => L.some(l => hypot(l.x - x, l.y - y) <= l.r + WAY_GAP - 8);
  const along = (from: number, to: number) => {
    const p = nav.path(from, to);
    if (!p) return;
    for (let i = 0; i + 1 < p.length; i++) {
      const [x0, y0] = cellXY(p[i]), [x1, y1] = cellXY(p[i + 1]);
      const n = Math.max(1, Math.ceil(hypot(x1 - x0, y1 - y0) / 16));
      for (let k = 0; k <= n; k++) { const x = x0 + (x1 - x0) * k / n, y = y0 + (y1 - y0) * k / n; if (!lit(x, y)) add(x, y - 8, WAY_R, LIGHT.WAY); }
    }
  };
  const n = r.doors.length;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) if (i !== j && r.doors[i].area === r.doors[j].area) along(r.doorCells[i], r.doorCells[j]); // (the way back can be a different one)
    if (g) { if (r.doors[i].area === 0) along(r.doorCells[i], near); else along(far, r.doorCells[i]); }
  }
  r.lights = L;
}
