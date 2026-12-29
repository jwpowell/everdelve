// Playtest notes: typed in the middle of a run and kept with everything needed to find the spot again.
import { Run } from '../sim/run';
import { ABILITIES } from '../core/consts';
import { WEAPONS, MODS } from '../sim/arms';
import { BIOMES } from '../gen/biomes';
import { readKey, writeKey } from './store';

export interface Note {
  when: string; // wall-clock time, ISO
  seed: string;
  room: number; role: string; zone: number; biome: string;
  x: number; y: number;
  frame: number; time: string;
  hp: number; maxHp: number; sigils: number;
  abilities: string[]; weapon: string; mods: string[];
  text: string;
}

export function clockText(frames: number): string {
  const s = Math.floor(frames / 60), m = Math.floor(s / 60), h = Math.floor(m / 60);
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m % 60)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** Abilities in the order they were found this run. */
export function abilitiesHeld(run: Run): number[] { return run.world.abilities.filter(a => run.player.abil & (1 << a)); }

export function makeNote(run: Run, text: string): Note {
  const r = run.room, p = run.player;
  return {
    when: new Date().toISOString(), seed: run.world.seed,
    room: r.id, role: r.role, zone: r.zone, biome: BIOMES[r.biome].name,
    x: Math.round(p.x), y: Math.round(p.y), frame: run.frame, time: clockText(run.frame),
    hp: p.hp, maxHp: p.maxHp, sigils: run.cores,
    abilities: abilitiesHeld(run).map(a => ABILITIES[a].name), weapon: WEAPONS[run.weapon].name, mods: run.mods.map(m => MODS[m].name),
    text,
  };
}

export function loadNotes(): Note[] { const n = readKey<Note[]>('notes', []); return Array.isArray(n) ? n : []; }
export function addNote(n: Note): Note[] { const all = loadNotes(); all.push(n); writeKey('notes', all); return all; }
export function clearNotes(): void { writeKey('notes', []); }

/** The notes as plain text, newest last, ready to paste into a message. */
export function notesAsText(notes: Note[]): string {
  if (!notes.length) return 'No notes yet.\n';
  let out = `Everdelve playtest notes (${notes.length})\n`;
  for (const n of notes) {
    out += `\n[${n.when.replace('T', ' ').slice(0, 16)}] seed ${n.seed}, room ${n.room} (${n.role}, ${n.biome}, zone ${n.zone}) at ${n.x},${n.y}, run time ${n.time}\n`;
    out += `  health ${n.hp}/${n.maxHp}, sigils ${n.sigils}, weapon ${n.weapon}${n.mods.length ? ' + ' + n.mods.join(', ') : ''}, abilities ${n.abilities.length ? n.abilities.join(', ') : 'none'}\n`;
    out += `  ${n.text.replace(/\n/g, '\n  ')}\n`;
  }
  return out;
}

/** Offer a file for download (works from file://). */
export function download(name: string, text: string, type = 'text/plain'): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Put text on the clipboard; falls back to the old selection trick when the modern API is refused. */
export function copyText(text: string): void {
  const fallback = () => {
    const t = document.createElement('textarea');
    t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); } catch { /* nothing more to try */ }
    t.remove();
  };
  try { if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(fallback); else fallback(); } catch { fallback(); }
}
