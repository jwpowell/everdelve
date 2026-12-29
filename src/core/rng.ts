// Deterministic RNG. Integer-only state so worlds are identical on every engine.

export function hashStr(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function mix(a: number, b: number): number {
  let h = (a ^ Math.imul(b + 0x9e3779b9, 0x85ebca6b)) | 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

/** One mulberry32 step on a raw uint32 state. Returns [newState, value in 0..1). */
export function nextU32(s: number): number {
  return (s + 0x6d2b79f5) | 0;
}
export function outU32(s: number): number {
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) >>> 0;
}

export class RNG {
  s: number;
  constructor(seed: number) { this.s = seed | 0; }
  u32(): number { this.s = nextU32(this.s); return outU32(this.s); }
  /** float in [0,1) */
  f(): number { return this.u32() / 4294967296; }
  /** integer in [lo, hi] inclusive */
  int(lo: number, hi: number): number {
    if (hi <= lo) return lo;
    return lo + (this.u32() % (hi - lo + 1));
  }
  chance(p: number): boolean { return this.u32() < p * 4294967296; }
  pick<T>(a: readonly T[]): T { return a[this.u32() % a.length]; }
  /** weighted pick; weights are non-negative integers or floats */
  wpick<T>(items: readonly T[], weights: readonly number[]): T {
    let tot = 0;
    for (const w of weights) tot += w;
    let r = this.f() * tot;
    for (let i = 0; i < items.length; i++) { r -= weights[i]; if (r < 0) return items[i]; }
    return items[items.length - 1];
  }
  shuffle<T>(a: T[]): T[] {
    for (let i = a.length - 1; i > 0; i--) {
      const j = this.u32() % (i + 1);
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  /** independent child stream */
  fork(label: string | number): RNG {
    const l = typeof label === 'number' ? label : hashStr(label);
    return new RNG(mix(this.s, l));
  }
}

const SEED_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function randomSeedString(entropy: number): string {
  let s = '';
  let x = entropy >>> 0;
  for (let i = 0; i < 6; i++) { x = outU32(nextU32(x + i * 7919)); s += SEED_CHARS[x % SEED_CHARS.length]; }
  return s;
}
export function normalizeSeed(s: string): string {
  return s.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'EVERDELVE';
}
