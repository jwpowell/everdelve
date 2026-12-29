// Everything the game keeps between sessions lives in localStorage under these keys. If storage is
// not available (private windows, odd file:// rules) the game still runs, it just forgets on reload.
import { KeyMap, PadMap, DEFAULT_KEYS, DEFAULT_PAD, ACTIONS } from './input';
import type { SaveData } from '../sim/run';

const PREFIX = 'everdelve.v1.';
const mem = new Map<string, string>();
let usable: boolean | null = null;

function storage(): Storage | null {
  if (usable === false) return null;
  try {
    const s = window.localStorage;
    if (usable === null) { s.setItem(PREFIX + 'probe', '1'); s.removeItem(PREFIX + 'probe'); usable = true; }
    return s;
  } catch { usable = false; return null; }
}
export function storageWorks(): boolean { return storage() !== null; }

export function readKey<T>(key: string, fallback: T): T {
  try {
    const s = storage();
    const raw = s ? s.getItem(PREFIX + key) : mem.get(key) ?? null;
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch { return fallback; }
}
export function writeKey(key: string, value: unknown): boolean {
  const raw = JSON.stringify(value);
  try { const s = storage(); if (s) { s.setItem(PREFIX + key, raw); return true; } } catch { /* full or blocked: fall through to memory */ }
  mem.set(key, raw);
  return false;
}
export function removeKey(key: string): void {
  mem.delete(key);
  try { storage()?.removeItem(PREFIX + key); } catch { /* nothing to do */ }
}

// ---- settings ----
export interface Settings {
  master: number; sfx: number; music: number; // 0..1
  shake: boolean; flashes: boolean; clock: boolean; perf: boolean;
  fullscreen: boolean; // asked for again on the first key or click of a visit (a page may not do it unasked)
  allUnlocked: boolean; // playtester: draw new runs from the whole pool
  keys: KeyMap; pad: PadMap;
}
export function defaultSettings(): Settings {
  return {
    master: 1, sfx: 0.8, music: 0.8, // the balance the mix was measured at (src/audio)
    shake: true, flashes: true, clock: false, perf: false, fullscreen: false, allUnlocked: false,
    keys: JSON.parse(JSON.stringify(DEFAULT_KEYS)), pad: JSON.parse(JSON.stringify(DEFAULT_PAD)),
  };
}
export function loadSettings(): Settings {
  const d = defaultSettings();
  const s = readKey<Partial<Settings>>('settings', {});
  const out: Settings = { ...d, ...s, keys: d.keys, pad: d.pad };
  // bindings: keep only well-formed entries, so an old or damaged save can never leave an action unbound by accident
  for (const a of ACTIONS) {
    const k = s.keys?.[a], p = s.pad?.[a];
    if (Array.isArray(k) && k.every(x => typeof x === 'string')) out.keys[a] = k.slice(0, 2);
    if (Array.isArray(p) && p.every(x => typeof x === 'number')) out.pad[a] = p.slice(0, 2);
  }
  for (const key of ['master', 'sfx', 'music'] as const) out[key] = Math.max(0, Math.min(1, +out[key] || 0));
  return out;
}
export function saveSettings(s: Settings): void { writeKey('settings', s); }

// ---- the one save slot ----
export function loadSave(): SaveData | null {
  const s = readKey<SaveData | null>('save', null);
  return s && typeof s.seed === 'string' && s.v === 1 ? s : null;
}
export function writeSave(s: SaveData): void { writeKey('save', s); }
export function clearSave(): void { removeKey('save'); }
/** Keep a save that could not be loaded, out of the way, so it can be looked at. */
export function setAside(s: SaveData): void { writeKey('save.unreadable', s); }
