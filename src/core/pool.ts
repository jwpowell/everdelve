// The pool a world is drawn from. Playing adds abilities, weapons, modifiers and enemy parts to the
// pool; none of them makes the player stronger, they only widen what a run can be made of.
//
// A seed is "BODY" (everything in the pool) or "BODY-CODE", where CODE spells out the pool. So the
// seed string alone decides the world: the same seed is the same world for everyone, whatever they
// have unlocked, and a seed from a friend with a bigger pool plays exactly as it did for them.
import { ABILITIES, N_AB } from './consts';

export interface Pool { ab: number; wp: number; md: number; parts: number; }

export const N_WP = 8, N_MD = 14;
/** enemy parts that can be locked (the rest are always in) */
export const PART = { HANGER: 1, LANCER: 2, WARDED: 4, TWINNED: 8 } as const;
export const PART_NAMES = ['Hanger', 'Lancer', 'Warded', 'Twinned'];

const bits = (...ids: number[]) => ids.reduce((m, i) => m | (1 << i), 0);
export const FULL_POOL: Pool = { ab: (1 << N_AB) - 1, wp: (1 << N_WP) - 1, md: (1 << N_MD) - 1, parts: 15 };
/** what a new player's runs are drawn from */
export const STARTER_POOL: Pool = {
  ab: bits(0, 1, 2, 3, 4, 5, 7, 9, 10), // Skyhop Drift Plunge Slide Coil Wallkick Dash Ram Surge
  wp: bits(0, 1, 2, 3, 4), // Needle Fanfare Lumen Clod Pike
  md: bits(0, 1, 3, 4, 6, 7, 9, 10, 11), // Splinter Awl Rebound Twin Anvil Hasty Rime Volatile Kickback
  parts: 0,
};
/** the order things join the pool as the player reaches milestones */
export const UNLOCK_ORDER: { kind: 'ab' | 'wp' | 'md' | 'parts'; id: number }[] = [
  { kind: 'ab', id: 8 }, { kind: 'wp', id: 5 }, { kind: 'md', id: 2 }, { kind: 'parts', id: 0 },
  { kind: 'ab', id: 6 }, { kind: 'md', id: 5 }, { kind: 'wp', id: 7 }, { kind: 'parts', id: 1 },
  { kind: 'ab', id: 11 }, { kind: 'md', id: 8 }, { kind: 'parts', id: 2 }, { kind: 'wp', id: 6 },
  { kind: 'ab', id: 13 }, { kind: 'md', id: 12 }, { kind: 'parts', id: 3 }, { kind: 'ab', id: 12 }, { kind: 'md', id: 13 },
];

export function poolEq(a: Pool, b: Pool): boolean { return a.ab === b.ab && a.wp === b.wp && a.md === b.md && a.parts === b.parts; }
export function poolWith(p: Pool, kind: 'ab' | 'wp' | 'md' | 'parts', id: number): Pool { return { ...p, [kind]: p[kind] | (1 << id) }; }
export function poolHas(p: Pool, kind: 'ab' | 'wp' | 'md' | 'parts', id: number): boolean { return (p[kind] & (1 << id)) !== 0; }
const pop = (m: number) => { let n = 0; for (; m; m &= m - 1) n++; return n; };
export function poolSize(p: Pool): number { return pop(p.ab) + pop(p.wp) + pop(p.md) + pop(p.parts); }

/** Can a world be drawn from this pool at all? (five abilities with at most one wall move and one to three active ones; enough weapons and modifiers to stock it) */
export function poolValid(p: Pool): boolean {
  let free = 0, wall = 0, act = 0;
  for (let i = 0; i < N_AB; i++) if (p.ab & (1 << i)) { if (ABILITIES[i].active) act++; else if (ABILITIES[i].family === 'wall') wall++; else free++; }
  return act >= 1 && free + Math.min(1, wall) + Math.min(3, act) >= 5 && pop(p.wp) >= 4 && pop(p.md) >= 6;
}

const CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function encodePool(p: Pool): string {
  let v = p.ab + p.wp * 2 ** 14 + p.md * 2 ** 22 + p.parts * 2 ** 36, s = '';
  for (let i = 0; i < 8; i++) { s += CH[v % 32]; v = Math.floor(v / 32); }
  return s;
}
export function decodePool(code: string): Pool | null {
  if (code.length !== 8) return null;
  let v = 0;
  for (let i = 7; i >= 0; i--) { const k = CH.indexOf(code[i]); if (k < 0) return null; v = v * 32 + k; }
  const p: Pool = { ab: v % 2 ** 14, wp: Math.floor(v / 2 ** 14) % 2 ** 8, md: Math.floor(v / 2 ** 22) % 2 ** 14, parts: Math.floor(v / 2 ** 36) % 16 };
  return poolValid(p) ? p : null;
}

/** Tidy a typed seed. Returns the canonical seed string (the world's identity), its body and its pool. */
export function parseSeed(input: string): { seed: string; body: string; pool: Pool } {
  const up = input.trim().toUpperCase();
  const cut = up.lastIndexOf('-');
  let pool: Pool | null = null, bodyRaw = up;
  if (cut >= 0) { pool = decodePool(up.slice(cut + 1).replace(/[^A-Z0-9]/g, '')); if (pool) bodyRaw = up.slice(0, cut); }
  const body = bodyRaw.replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'EVERDELVE';
  if (!pool || poolEq(pool, FULL_POOL)) return { seed: body, body, pool: FULL_POOL };
  return { seed: body + '-' + encodePool(pool), body, pool };
}
/** The seed string for a body drawn from a pool. */
export function seedFor(body: string, pool: Pool): string { return parseSeed(poolEq(pool, FULL_POOL) ? body : body + '-' + encodePool(pool)).seed; }
