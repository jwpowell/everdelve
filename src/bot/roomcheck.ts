// Real-physics helpers shared by the verifier and the bot: build a room's physics
// environment, stand a player in a cell, and search for a way between two cells.
import { ABILITIES } from '../core/consts';
import { Env, Player, newPlayer, grantAbility, stepPlayer, HH } from '../sim/player';
import { search, SearchResult, Rect } from './search';
import { RoomDef, GateInst } from '../gen/types';
import { LOWG } from '../gen/calib';

export function roomEnv(r: RoomDef, tiles?: Uint8Array): Env {
  return { w: r.w, h: r.h, t: tiles ?? r.t, grav: r.cls === 'L' ? LOWG : 1, wind: r.wind, anchors: r.anchors, fields: r.fields };
}
/** The room's tiles with an obstacle's hatch opened. */
export function hatchOpen(r: RoomDef, g: GateInst): Uint8Array {
  const t = r.t.slice();
  for (const h of g.stamp.hatches) { const e = h.edits; for (let i = 0; i < e.length; i += 3) t[(g.oy + e[i + 1]) * r.w + g.ox + e[i]] = e[i + 2]; }
  return t;
}
export function playerWith(mask: number, x: number, y: number): Player {
  const p = newPlayer(x, y);
  for (let a = 0; a < ABILITIES.length; a++) if (mask & (1 << a)) grantAbility(p, a, ABILITIES[a].active);
  return p;
}
export function standIn(r: RoomDef, env: Env, cell: number, mask: number): Player {
  const cx = cell % r.w, cy = (cell - cx) / r.w;
  const p = playerWith(mask, cx * 16 + 8, (cy + 1) * 16 - HH);
  for (let i = 0; i < 3; i++) stepPlayer(p, 0, env, null);
  return p;
}
export function cellRect(r: RoomDef, cell: number): Rect {
  const cx = cell % r.w, cy = (cell - cx) / r.w;
  return { x0: cx * 16 + 2, x1: cx * 16 + 14, y0: cy * 16, y1: cy * 16 + 16 };
}
/** Guided search: can a player with `mask` get from one cell to another in this room? */
export function travel(r: RoomDef, env: Env, from: number, to: number, mask: number, maxStates = 1500000, wantPath = false): SearchResult {
  return search(env, [standIn(r, env, from, mask)], { goal: cellRect(r, to), needGround: true, guided: true, weight: 2, maxStates, wantPath });
}
/** Exhaustive flood around an obstacle: is its far mouth unreachable for `mask`? */
export function blocked(r: RoomDef, env: Env, g: GateInst, nearCell: number, farCell: number, mask: number, maxStates = 20000000): SearchResult {
  const st = g.stamp;
  const bounds: Rect = {
    x0: Math.max(-12, (g.ox - 8) * 16), x1: Math.min(r.w * 16 + 12, (g.ox + st.w + 8) * 16),
    y0: Math.max(-12, (g.oy - 2) * 16), y1: Math.min(r.h * 16 + 12, (g.oy + st.h + 2) * 16),
  };
  return search(env, [standIn(r, env, nearCell, mask)], { goal: cellRect(r, farCell), needGround: true, flyOk: true, guided: false, bounds, maxStates });
}
/** Cells just inside each mouth of an obstacle (near, far). */
export function mouthCells(r: RoomDef, g: GateInst): { near: number; far: number } {
  const st = g.stamp;
  const nx = g.mirrored ? g.ox + st.w - 1 : g.ox, fx = g.mirrored ? g.ox : g.ox + st.w - 1;
  return { near: (g.oy + st.nearY - 1) * r.w + nx, far: (g.oy + st.farY - 1) * r.w + fx };
}
