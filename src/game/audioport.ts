// What the game shell asks of the sound engine. The shell talks only to this interface; the real
// engine is plugged in with `game.audio = engine`. The default is silent, so the game runs without one.
import type { GEvent } from '../sim/run';

export interface AudioScene {
  mode: 'title' | 'play' | 'pause' | 'dead' | 'won';
  biome: string | null; // biome key (moss, sky, umbra, gale, sunken, forge) or null when there is no run
  fight: 0 | 1 | 2 | 3; // 0 calm, 1 enemies about or an arena fight, 2 a boss, 3 the last boss
  lowHealth: boolean;
  seed: number; // the world's numeric seed, so a run can have its own variations
}
export type UiSound = 'move' | 'select' | 'back' | 'pause' | 'resume' | 'error' | 'type' | 'unlock';

export interface AudioPort {
  /** called on every key, button, mouse or touch press, from inside the event where there is one (browsers only allow sound after a gesture) */
  unlock(): void;
  setVolumes(master: number, sfx: number, music: number): void;
  /** called whenever anything in the scene changes */
  setScene(scene: AudioScene): void;
  /** called once per simulated frame with what happened in it, and where the listener (the player) is */
  events(evs: GEvent[], lx: number, ly: number): void;
  ui(kind: UiSound): void;
  /** called once per rendered frame */
  tick(): void;
  suspend(): void;
  resume(): void;
}

export class SilentAudio implements AudioPort {
  log: string[] | null = null; // tests can set this to see what would have been asked for
  private note(s: string): void { if (this.log) { this.log.push(s); if (this.log.length > 400) this.log.shift(); } }
  unlock(): void { this.note('unlock'); }
  setVolumes(m: number, s: number, mu: number): void { this.note(`vol ${m} ${s} ${mu}`); }
  setScene(sc: AudioScene): void { this.note(`scene ${sc.mode} ${sc.biome} ${sc.fight} ${sc.lowHealth ? 'low' : 'ok'}`); }
  events(_evs: GEvent[], _lx: number, _ly: number): void { /* silent */ }
  ui(kind: UiSound): void { this.note('ui ' + kind); }
  tick(): void { /* silent */ }
  suspend(): void { this.note('suspend'); }
  resume(): void { this.note('resume'); }
}
