// Evaluate a gate module with real physics: can a given ability set cross it?
import { AB, ABILITIES, IN } from '../core/consts';
import { Env, newPlayer, grantAbility, stepPlayer, slotBit, RAM_V, Player } from '../sim/player';
import { search, SearchResult } from '../bot/search';
import { GateSpec, buildStamp, stampEnds, Stamp } from './gates';

export interface PhysClass { key: string; grav: number; wind: number; }
export const WIND = 55;
export const LOWG = 0.55;
export const CLASSES: Record<string, PhysClass> = {
  N: { key: 'N', grav: 1, wind: 0 },
  L: { key: 'L', grav: LOWG, wind: 0 },
  WT: { key: 'WT', grav: 1, wind: WIND }, // tailwind when crossing near -> far
  WH: { key: 'WH', grav: 1, wind: -WIND },
};

export function playerWith(mask: number, x: number, y: number): Player {
  const p = newPlayer(x, y);
  for (let a = 0; a < ABILITIES.length; a++) if (mask & (1 << a)) grantAbility(p, a, ABILITIES[a].active);
  return p;
}

export function stampEnv(st: Stamp, cls: PhysClass): Env {
  return { w: st.w, h: st.h, t: st.t, grav: cls.grav, wind: cls.wind, anchors: st.anchors, fields: st.fields.map(v => v * 16) };
}

/** Can `mask` cross the gate? dir 1 = near to far, -1 = far back to near. */
export function crossGate(spec: GateSpec, cls: PhysClass, mask: number, dir: number, maxStates = 3000000, wantPath = false, stampOverride?: Stamp): SearchResult {
  const st = stampOverride ?? buildStamp(spec);
  const env = stampEnv(st, cls);
  const e = stampEnds(st);
  const sx = dir > 0 ? e.nearX : e.farX, sy = dir > 0 ? e.nearYpx : e.farYpx;
  const p = playerWith(mask, sx, sy);
  p.face = dir;
  for (let i = 0; i < 3; i++) stepPlayer(p, 0, env, null);
  const starts = [p];
  if (mask & (1 << AB.RAM)) {
    // arriving at a full charge from outside the module
    const r = playerWith(mask, dir > 0 ? 8 : st.w * 16 - 8, sy);
    r.face = dir;
    for (let i = 0; i < 3; i++) stepPlayer(r, 0, env, null);
    r.ram = 1; r.vx = dir * RAM_V; r.prev = slotBit(r, AB.RAM) | (dir > 0 ? IN.R : IN.L);
    starts.push(r);
  }
  return search(env, starts, { goal: dir > 0 ? e.farRect : e.nearRect, needGround: true, flyOk: true, guided: true, weight: 2, maxStates, wantPath });
}

/**
 * The same crossing, searched another way. The search merges nearby states, so which marginal routes it
 * finds depends on the order it explores in; asking again with a different order (flood instead of guided,
 * another weight, a start one tile back) finds routes the first search lost. Used to tighten the envelopes.
 */
export function crossGateEx(spec: GateSpec, cls: PhysClass, mask: number, o: { guided: boolean; weight?: number; startX?: number; maxStates?: number }): SearchResult {
  const st = buildStamp(spec);
  const env = stampEnv(st, cls);
  const e = stampEnds(st);
  const p = playerWith(mask, o.startX ?? e.nearX, e.nearYpx);
  p.face = 1;
  for (let i = 0; i < 3; i++) stepPlayer(p, 0, env, null);
  const starts = [p];
  if (mask & (1 << AB.RAM)) {
    const r = playerWith(mask, 8, e.nearYpx);
    r.face = 1;
    for (let i = 0; i < 3; i++) stepPlayer(r, 0, env, null);
    r.ram = 1; r.vx = RAM_V; r.prev = slotBit(r, AB.RAM) | IN.R;
    starts.push(r);
  }
  return search(env, starts, { goal: e.farRect, needGround: true, flyOk: true, guided: o.guided, weight: o.weight ?? 2, maxStates: o.maxStates ?? 12000000 });
}

export function maskOf(ids: number[]): number { let m = 0; for (const i of ids) m |= 1 << i; return m; }
