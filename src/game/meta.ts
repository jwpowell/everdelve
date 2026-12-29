// What carries over between runs: the pool that new worlds are drawn from, and some counters.
// Nothing here makes the player stronger. Beating wardens earns marks; marks add the next thing in
// UNLOCK_ORDER to the pool, so later runs are drawn from more abilities, weapons, modifiers and parts.
import { Pool, STARTER_POOL, FULL_POOL, UNLOCK_ORDER, poolWith, poolValid, PART_NAMES } from '../core/pool';
import { ABILITIES } from '../core/consts';
import { WEAPONS, MODS } from '../sim/arms';
import { readKey, writeKey, removeKey } from './store';

export interface Profile {
  unlocked: number; // how many entries of UNLOCK_ORDER have joined the pool
  marks: number; // lifetime marks earned
  runs: number; wins: number; deaths: number; abandoned: number;
  bosses: number; kills: number; rooms: number;
  bestWin: number; // frames of the fastest winning run, 0 if none
}

/** marks needed for the 1st, 2nd, ... unlock. A warden is worth 1, the last boss 1, a win 2 more:
 *  a full winning run earns 6, so ten good runs open everything; the first warden ever opens the first. */
export const MARKS_FOR = [1, 3, 5, 8, 11, 14, 18, 22, 26, 30, 34, 38, 42, 46, 50, 54, 58];
export const MARK_RULE = 'Each warden beaten earns a mark, the last boss one more, and a finished run two on top. Marks add to the pool.';

export function newProfile(): Profile { return { unlocked: 0, marks: 0, runs: 0, wins: 0, deaths: 0, abandoned: 0, bosses: 0, kills: 0, rooms: 0, bestWin: 0 }; }
export function loadProfile(): Profile {
  const p = { ...newProfile(), ...readKey<Partial<Profile>>('profile', {}) };
  p.unlocked = Math.max(0, Math.min(UNLOCK_ORDER.length, p.unlocked | 0));
  return p;
}
export function saveProfile(p: Profile): void { writeKey('profile', p); }
export function eraseProfile(): void { removeKey('profile'); }

/** The pool a profile's new runs are drawn from. */
export function profilePool(p: Profile): Pool {
  let pool = STARTER_POOL;
  for (let i = 0; i < p.unlocked && i < UNLOCK_ORDER.length; i++) pool = poolWith(pool, UNLOCK_ORDER[i].kind, UNLOCK_ORDER[i].id);
  return poolValid(pool) ? pool : FULL_POOL;
}

export interface UnlockInfo { kind: 'ab' | 'wp' | 'md' | 'parts'; id: number; name: string; what: string; desc: string; }
export function describeUnlock(i: number): UnlockInfo {
  const u = UNLOCK_ORDER[i];
  if (u.kind === 'ab') return { ...u, name: ABILITIES[u.id].name, what: 'Ability', desc: ABILITIES[u.id].desc };
  if (u.kind === 'wp') return { ...u, name: WEAPONS[u.id].name, what: 'Weapon', desc: WEAPONS[u.id].desc };
  if (u.kind === 'md') return { ...u, name: MODS[u.id].name, what: 'Modifier', desc: MODS[u.id].desc };
  return { ...u, name: PART_NAMES[u.id], what: 'Enemy part', desc: PART_DESC[u.id] };
}
export const PART_DESC = [
  'Enemies that hang from ceilings and work from above.',
  'Enemies that fire a held beam after a long warning.',
  'Enemies inside a ward that must be broken before they can be hurt.',
  'Enemies that come apart into two smaller ones.',
];

export interface RunResult { won: boolean; died: boolean; bosses: number; kills: number; rooms: number; frames: number; }
export interface Credit { marks: number; unlocked: UnlockInfo[]; toNext: number; }

/** Marks a finished run is worth. */
export function marksFor(r: RunResult): number { return r.bosses + (r.won ? 3 : 0); }

/** Bank a finished run. Returns what it earned and what joined the pool. */
export function creditRun(p: Profile, r: RunResult): Credit {
  const marks = marksFor(r);
  p.runs++; p.bosses += r.bosses + (r.won ? 1 : 0); p.kills += r.kills; p.rooms += r.rooms;
  if (r.won) { p.wins++; if (!p.bestWin || r.frames < p.bestWin) p.bestWin = r.frames; } else if (r.died) p.deaths++; else p.abandoned++;
  p.marks += marks;
  const unlocked: UnlockInfo[] = [];
  while (p.unlocked < UNLOCK_ORDER.length && p.marks >= MARKS_FOR[p.unlocked]) { unlocked.push(describeUnlock(p.unlocked)); p.unlocked++; }
  saveProfile(p);
  return { marks, unlocked, toNext: marksToNext(p) };
}
/** Marks still needed for the next unlock (0 when everything is in the pool). */
export function marksToNext(p: Profile): number { return p.unlocked >= UNLOCK_ORDER.length ? 0 : Math.max(0, MARKS_FOR[p.unlocked] - p.marks); }
