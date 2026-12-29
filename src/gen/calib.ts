// Runtime access to the build-time calibration (reach envelopes + base-move atlas).
import raw from './calib.json';
import { FAMILIES, GateOption, GateSpec } from './gates';
import { AB } from '../core/consts';
import type { RNG } from '../core/rng';

const data = raw as unknown as {
  env: Record<string, Record<string, Record<string, number>>>;
  atlas: Record<string, { dx: number; dy: number; f: number; m: number[][] }[]>;
  wind: number; lowg: number;
};

export const WIND = data.wind;
export const LOWG = data.lowg;

/** Largest size of a gate family that the ability set `mask` can still cross (pmin-1 if none). */
export function envMax(cls: string, fam: string, nf: boolean, mask: number): number {
  const f = FAMILIES[fam];
  let m = 0;
  for (const a of f.rel) if (mask & (1 << a)) m |= 1 << a;
  void nf; // (a grounding field makes Invert irrelevant inside an obstacle, so one table serves both cases)
  const tab = data.env[cls][fam];
  const v = tab[m];
  return v === undefined ? NaN : v; // NaN: combination not calibrated, family unusable here
}

/**
 * Choose a size for a gate that needs every ability in `required`, given everything the player
 * holds at that point (`full`, which includes the required ones). Returns null if no size leaves
 * a full tile of margin on both sides (impossible without, comfortable with).
 */
export function pickGate(opt: GateOption, cls: string, full: number, required: number[], rng: RNG, maxP: number, hatch: boolean, minimal = false): GateSpec | null {
  const f = FAMILIES[opt.fam];
  for (const b of opt.blockedBy) if (full & (1 << b)) return null;
  // owning Invert puts a grounding field over every obstacle that is not Invert's own
  const nf = (full & (1 << AB.INVERT)) !== 0 && !required.includes(AB.INVERT);
  if (f.fixed) return { fam: f.key, p: 0, variant: opt.variant, nf, hatch: hatch && f.hatchable };
  let lo = f.pmin;
  let relAll = true;
  for (const r of required) {
    lo = Math.max(lo, envMax(cls, f.key, nf, full & ~(1 << r)) + 2);
    if (!f.rel.includes(r)) relAll = false;
  }
  let hi: number;
  if (opt.mode === 'rel' && relAll) hi = envMax(cls, f.key, nf, full) - 1;
  else hi = lo + 3;
  hi = Math.min(hi, maxP, f.pmax);
  if (!(lo <= hi)) return null;
  const p = minimal ? lo : rng.int(lo, hi);
  return { fam: f.key, p, variant: opt.variant, nf, hatch: hatch && f.hatchable };
}

// ---- base-move atlas ----
export interface AtlasMove { dx: number; dy: number; f: number; masks: Int8Array[]; comfy: boolean; }
const atlasCache: Record<string, AtlasMove[]> = {};

/** Moves for a physics class. `wind` < 0 mirrors the wind atlas. */
export function atlas(cls: string, windSign: number): AtlasMove[] {
  const key = cls + (cls === 'W' && windSign < 0 ? '-' : '');
  let a = atlasCache[key];
  if (a) return a;
  const src = data.atlas[cls];
  const flip = cls === 'W' && windSign < 0;
  const have = new Set<number>();
  for (const m of src) have.add((flip ? -m.dx : m.dx) * 100 + m.dy);
  a = src.map(m => {
    const dx = flip ? -m.dx : m.dx;
    const masks = m.m.map(cells => {
      // triples: dx, dy, soft (1 = a one-way platform in this cell does not disturb the move)
      const out = new Int8Array(cells.length * 3);
      for (let i = 0; i < cells.length; i++) {
        const cx = (cells[i] & 255) - 32, cy = ((cells[i] >> 8) & 255) - 32;
        out[i * 3] = flip ? -cx : cx; out[i * 3 + 1] = cy; out[i * 3 + 2] = cells[i] >> 16;
      }
      return out;
    });
    // comfortable = a target one tile farther out is also reachable
    const comfy = dx === 0 || Math.abs(dx) === 1 || have.has((dx + Math.sign(dx)) * 100 + m.dy);
    // (measured times include settling; plain walking is simply distance over speed)
    return { dx, dy: m.dy, f: m.dy === 0 && Math.abs(dx) === 1 ? 7.3 : m.f, masks, comfy };
  });
  atlasCache[key] = a;
  return a;
}
