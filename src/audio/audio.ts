// Sound. Every effect and every note is synthesised here from oscillators and noise; nothing is
// loaded. The game hands over the sim's events once a frame and the scene whenever it changes.
//
// Rules this file keeps:
//  - telegraphs first: an enemy winding up and a boss announcing a sweep are the loudest ordinary
//    sounds, each attack kind has its own shape, and they are never stolen by lesser sounds;
//  - sounds that play thousands of times (landing, hits, shots) are quiet, vary a little each time
//    and are rate-limited, so they never turn into a drone or a machine-gun of identical clicks;
//  - at most 24 voices; each category has its own ceiling; the oldest, least important one goes first;
//  - the master chain ends in a compressor and a clamp, so no sum of sounds can clip.
//
// No browser API is touched until unlock() (or attach(), which tests use with an offline context).
import type { GEvent } from '../sim/run';
import { Kit } from './synth';
import type { Ctx, ToneOpts, NoiseOpts, FmOpts } from './synth';
import { Conductor } from './music';
import type { AudioScene, UiSound } from '../game/audioport';

export type { AudioScene, UiSound };

// voice categories: [ceiling, priority]
const MOVE = 0, GUN = 1, HIT = 2, FOE = 3, TELE = 4, BLAST = 5, WORLD = 6, REWARD = 7, BIG = 8, UI = 9;
const CAT_MAX = [3, 4, 4, 4, 4, 3, 3, 3, 3, 2];
const CAT_PRI = [0, 1, 0, 1, 3, 2, 1, 3, 3, 2];
export const MAX_VOICES = 24;
const LOOK = 0.25; // seconds of music written ahead of the clock
// how much of each biome's room the effects are heard in: the cave and the flooded halls ring, the open wind does not
const ROOM: Record<string, number> = { moss: 0.07, sky: 0.2, umbra: 0.32, gale: 0.03, sunken: 0.26, forge: 0.14 }, ROOM_OUT = 0.06;
const START_RATE = 50, START_BURST = 10; // sounds a second that may start, and how many at once, before the least important are dropped

interface Voice { cat: number; end: number; g: GainNode; src: AudioScheduledSourceNode[]; }

/** every event the sim emits that has a sound, for the rate limiter (and for tools that list them) */
export const SOUND_EVENTS = [
  'land', 'skyhop', 'dash', 'blink', 'kick', 'cling', 'slide', 'surge', 'coilReady', 'slamStart', 'slamLand', 'pogo', 'bounce', 'ram', 'bonk',
  'tether', 'tetherMiss', 'tetherEnd', 'flip', 'unflip', 'deny', 'burrow', 'emerge', 'swim',
  'plate', 'break', 'mist', 'room', 'pickup', 'ability', 'hurt', 'death', 'victory', 'lock', 'cleared', 'unseal', 'spawn', 'wake',
  'shoot', 'beam', 'spark', 'ping', 'stick', 'blast', 'foeHit', 'tink', 'foeDie', 'bossDie', 'wardHit', 'wardBreak', 'wardUp', 'armorBreak', 'espark',
  'windup', 'attack', 'dart', 'hop', 'thud', 'slam', 'ramHit', 'sweepWarn', 'bossPhase', 'bossPhaseOn', 'heal', 'jump', 'coilJump',
] as const;
const ID: Record<string, number> = {};
SOUND_EVENTS.forEach((k, i) => { ID[k] = i; });

export class AudioEngine {
  private ctx: Ctx | null = null;
  private kit!: Kit;
  private offline = false; private held = false;
  private sfxBus!: GainNode; private sfxVol!: GainNode; private musVol!: GainNode; private musLP!: BiquadFilterNode; private musDuck!: GainNode; private musPause!: GainNode; private master!: GainNode; private sfxRoom!: GainNode;
  private music!: Conductor;
  private voices: Voice[] = [];
  private last = new Float64Array(SOUND_EVENTS.length * 16).fill(-1);
  private vol = [1, 0.8, 0.8]; // (the designed balance: both sliders at 0.8 leaves room to bring either up)
  private scene: AudioScene = { mode: 'title', biome: null, fight: 0, lowHealth: false, seed: 0 };
  private sceneSet = false;
  private lx = 0; private ly = 0;
  private budget = 10; private budgetT = 0; // how many more sounds may start just now (see V)
  private panOnly = false; // the next positioned voice is placed left or right but not faded with distance
  // the last few windups, by enemy, so the attack itself can cut its own warning short
  private teleId = new Int32Array(8).fill(-1); private teleV: (Voice | null)[] = [null, null, null, null, null, null, null, null]; private teleI = 0;
  private tAt = -1; // offline renders place sounds by hand
  // the voice being built
  private vo!: AudioNode; private vt = 0; private cv!: Voice;
  // the one sustained weapon sound
  private beamG: GainNode | null = null;
  /** how many voices were sounding at the busiest moment (for the stress check) */
  peakVoices = 0;

  get ready(): boolean { return !!this.ctx && (this.offline || (this.ctx.state === 'running' && !this.held)); }

  // ---------------------------------------------------------------- lifecycle

  /** Cheap and safe to call on every press: it is called from inside input events. */
  unlock(): void {
    if (this.ctx && this.ctx.state === 'running') return;
    if (!this.ctx) {
      const g = globalThis as any;
      const AC = g.AudioContext ?? g.webkitAudioContext;
      if (!AC) return;
      try { this.attach(new AC({ latencyHint: 'interactive' })); } catch { return; }
    }
    const c = this.ctx as AudioContext;
    if (!this.offline && !this.held && c.state === 'suspended' && typeof c.resume === 'function') void c.resume();
  }

  /** Build the graph on a context. unlock() does this with a live one; tests pass an OfflineAudioContext. */
  attach(ctx: Ctx): void {
    this.ctx = ctx;
    this.offline = typeof (ctx as any).startRendering === 'function';
    this.kit = new Kit(ctx);
    const c = ctx;
    // effects and music each have a bus; both meet at a compressor, then a clamp that cannot pass 0.97
    const mix = c.createGain(); mix.gain.value = 0.5;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.16;
    const clamp = c.createWaveShaper();
    const curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / 1024) - 1, ax = Math.abs(x);
      const y = ax <= 0.8 ? ax : 0.8 + 0.17 * (1 - Math.pow(1 - (ax - 0.8) / 0.2, 2)); // straight to 0.8, then eased to 0.97
      curve[i] = Math.sign(x) * y;
    }
    clamp.curve = curve;
    this.master = c.createGain();
    mix.connect(comp); comp.connect(clamp); clamp.connect(this.master); this.master.connect(c.destination);
    this.sfxBus = c.createGain(); this.sfxVol = c.createGain();
    this.sfxBus.connect(this.sfxVol); this.sfxVol.connect(mix);
    const musIn = c.createGain();
    this.musLP = c.createBiquadFilter(); this.musLP.type = 'lowpass'; this.musLP.frequency.value = 20000; this.musLP.Q.value = 0.5;
    this.musDuck = c.createGain(); this.musPause = c.createGain(); this.musVol = c.createGain();
    musIn.connect(this.musLP); this.musLP.connect(this.musDuck); this.musDuck.connect(this.musPause); this.musPause.connect(this.musVol); this.musVol.connect(mix);
    this.music = new Conductor(this.kit, musIn, this.sfxBus);
    // effects carry a little of the place they happen in: a short room, and how much of it depends on the biome
    this.sfxRoom = c.createGain(); this.sfxRoom.gain.value = ROOM_OUT;
    const rc = c.createConvolver(); rc.normalize = true; rc.buffer = this.kit.room(0.9, 2.2);
    const rw = c.createGain(); rw.gain.value = 0.6;
    this.sfxBus.connect(this.sfxRoom); this.sfxRoom.connect(rc); rc.connect(rw); rw.connect(this.sfxVol);
    this.setVolumes(this.vol[0], this.vol[1], this.vol[2]);
    if (this.sceneSet) this.applyScene(true);
  }

  setVolumes(master: number, sfx: number, music: number): void {
    const cl = (x: number) => Math.max(0, Math.min(1, +x || 0));
    this.vol = [cl(master), cl(sfx), cl(music)];
    if (!this.ctx) return;
    const t = this.now();
    // (squared: a slider's halfway point should sound about half as loud)
    this.master.gain.setTargetAtTime(this.vol[0] * this.vol[0], t, 0.02);
    this.sfxVol.gain.setTargetAtTime(this.vol[1] * this.vol[1] * 1.8, t, 0.02);
    this.musVol.gain.setTargetAtTime(this.vol[2] * this.vol[2] * 0.78, t, 0.02);
  }

  setScene(s: AudioScene): void {
    const o = this.scene;
    if (this.sceneSet && o.mode === s.mode && o.biome === s.biome && o.fight === s.fight && o.lowHealth === s.lowHealth && o.seed === s.seed) return;
    const modeChanged = !this.sceneSet || o.mode !== s.mode;
    this.scene = { mode: s.mode, biome: s.biome, fight: s.fight, lowHealth: s.lowHealth, seed: s.seed };
    this.sceneSet = true;
    if (this.ctx) this.applyScene(modeChanged);
  }
  private applyScene(modeChanged: boolean): void {
    const t = this.now(), s = this.scene;
    this.music.setScene(s, t);
    this.sfxRoom.gain.setTargetAtTime(s.mode === 'play' ? ROOM[s.biome ?? ''] ?? ROOM_OUT : ROOM_OUT, t, 0.25);
    if (modeChanged) {
      const paused = s.mode === 'pause';
      this.musLP.frequency.cancelScheduledValues(t); this.musLP.frequency.setTargetAtTime(paused ? 650 : 20000, t, paused ? 0.07 : 0.12);
      this.musPause.gain.cancelScheduledValues(t); this.musPause.gain.setTargetAtTime(paused ? 0.5 : 1, t, 0.1);
    }
  }

  suspend(): void { this.held = true; const c = this.ctx as AudioContext | null; if (c && !this.offline && typeof c.suspend === 'function') void c.suspend(); }
  resume(): void { this.held = false; const c = this.ctx as AudioContext | null; if (c && !this.offline && typeof c.resume === 'function') void c.resume(); }

  /** once per rendered frame */
  tick(): void {
    if (!this.ready) return;
    const t = this.now();
    this.music.schedule(t, t + LOOK);
  }

  // ---------------------------------------------------------------- for offline renders (tools/audiocheck.ts)

  /** start the small random variations (pitch, timbre) from another place */
  seedVariation(n: number): void { if (this.ctx) this.kit.reseed(n); }
  /** place what follows at this time on the context's clock (-1: back to the live clock) */
  at(t: number): void { this.tAt = t; }
  /** write music up to this time in one go */
  renderMusicUntil(t: number): void { if (this.ctx) this.music.schedule(this.now(), t); }
  get voiceCount(): number { return this.voices.length; }

  /** a read-only look inside, for the check in the built page (tools/audiopage.ts) */
  get status() {
    const c = this.ctx as AudioContext | null, t = c ? this.now() : 0;
    return {
      context: c ? c.state : 'none', scene: this.sceneSet ? this.scene.mode : null,
      voices: this.voices.filter(v => v.end > t).length, peakVoices: this.peakVoices,
      musicGain: c ? this.musPause.gain.value : 1, musicCutoff: c ? this.musLP.frequency.value : 20000, // what pausing turns down
    };
  }

  // ---------------------------------------------------------------- voices

  private now(): number { return this.tAt >= 0 ? this.tAt : this.ctx!.currentTime; }

  /** true if this sound may play now (and notes that it did) */
  private gate(id: number, variant: number, gap: number): boolean {
    const i = id * 16 + (variant & 15), t = this.now();
    if (this.last[i] >= 0 && t - this.last[i] < gap && t >= this.last[i]) return false;
    this.last[i] = t;
    return true;
  }

  /** Begin a voice. With a position it is panned and fades with distance from the listener. */
  private V(cat: number, gain: number, x?: number, y?: number): boolean {
    const c = this.ctx!, t = this.now() + (this.offline ? 0 : 0.004);
    let pan = 0, att = 1;
    if (x !== undefined && y !== undefined) {
      const dx = x - this.lx, dy = y - this.ly, d = Math.hypot(dx, dy * 1.25);
      if (this.panOnly) { this.panOnly = false; pan = Math.max(-1, Math.min(1, dx / 200)) * 0.5; }
      else {
        if (d > 1100) return false;
        pan = Math.max(-1, Math.min(1, dx / 300)) * 0.8;
        att = 1 / (1 + (d / 250) * (d / 250));
        if (cat === TELE) att = Math.max(att, d < 480 ? 0.55 : 0.2); // a threat on or just off the screen is always heard
        if (att < 0.03) return false;
      }
    }
    // A budget on starts: in a storm of events the least important go unheard, the mix stays legible and the audio
    // thread keeps up. Ordinary play never comes near it.
    const since = t - this.budgetT; this.budgetT = t;
    this.budget = Math.min(START_BURST, this.budget + (since > 0 ? since : 0) * START_RATE);
    if (this.budget < 1 && CAT_PRI[cat] < 2) return false;
    this.budget -= 1;
    const vs = this.voices;
    let n = 0, oldest = -1;
    for (let i = vs.length - 1; i >= 0; i--) {
      if (vs[i].end <= t) { vs.splice(i, 1); if (oldest > i) oldest--; continue; }
      if (vs[i].cat === cat) { n++; oldest = i; }
    }
    if (n >= CAT_MAX[cat] && oldest >= 0) this.steal(oldest, t);
    if (vs.length >= MAX_VOICES) {
      let pick = -1;
      for (let i = 0; i < vs.length; i++) if (CAT_PRI[vs[i].cat] <= CAT_PRI[cat] && (pick < 0 || CAT_PRI[vs[i].cat] < CAT_PRI[vs[pick].cat])) pick = i;
      if (pick < 0) return false;
      this.steal(pick, t);
    }
    const g = c.createGain(); g.gain.value = gain * att;
    if (pan !== 0) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.sfxBus); } else g.connect(this.sfxBus);
    this.cv = { cat, end: t + 0.05, g, src: [] }; vs.push(this.cv);
    if (vs.length > this.peakVoices) this.peakVoices = vs.length;
    this.vo = g; this.vt = t;
    return true;
  }
  private steal(i: number, t: number): void {
    const v = this.voices[i];
    this.hush(v, t, 0.006);
    this.voices.splice(i, 1);
  }
  /** fade a voice out now and stop what feeds it (a silenced oscillator still costs the audio thread) */
  private hush(v: Voice, t: number, tc: number): void {
    v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, tc);
    const stop = t + tc * 7;
    if (v.end > stop) { for (let i = 0; i < v.src.length; i++) { try { v.src[i].stop(stop); } catch { /* already over */ } } v.end = stop; }
  }
  // (effects keep more of their body than music notes do: see Kit.floor)
  private T(o: ToneOpts, dt = 0): void { const k = this.kit; k.sink = this.cv.src; k.floor = 0.02; k.swell = 0.14; const e = k.tone(this.vo, this.vt + dt, o); k.sink = null; k.floor = 0.002; k.swell = 0.03; if (e > this.cv.end) this.cv.end = e; }
  private N(o: NoiseOpts, dt = 0): void { const k = this.kit; k.sink = this.cv.src; k.floor = 0.02; k.swell = 0.14; const e = k.noise(this.vo, this.vt + dt, o); k.sink = null; k.floor = 0.002; k.swell = 0.03; if (e > this.cv.end) this.cv.end = e; }
  private F(o: FmOpts, dt = 0): void { const k = this.kit; k.sink = this.cv.src; k.floor = 0.02; k.swell = 0.14; const e = k.fm(this.vo, this.vt + dt, o); k.sink = null; k.floor = 0.002; k.swell = 0.03; if (e > this.cv.end) this.cv.end = e; }

  /** pull the music down for a moment so something important is heard */
  private duck(depth: number, hold: number): void {
    const t = this.now(), g = this.musDuck.gain;
    g.cancelScheduledValues(t); g.setTargetAtTime(1 - depth, t, 0.015); g.setTargetAtTime(1, t + hold, 0.3);
  }

  // ---------------------------------------------------------------- menus

  ui(kind: UiSound): void {
    if (!this.ready) return;
    const k = this.kit;
    switch (kind) {
      case 'move': if (this.V(UI, 0.28)) { this.T({ w: 'triangle', f: 880 * k.vary(0.3), dur: 0.055, g: 1, a: 0.001, hold: 0.015 }); } break;
      case 'select': if (this.V(UI, 0.2)) { this.F({ f: 660, ratio: 2, idx: 1.2, dur: 0.12, g: 1 }); this.F({ f: 990, ratio: 2, idx: 1.2, dur: 0.22, g: 1 }, 0.07); } break;
      case 'back': if (this.V(UI, 0.24)) { this.F({ f: 660, ratio: 2, idx: 1, dur: 0.1, g: 1 }); this.F({ f: 440, ratio: 2, idx: 1, dur: 0.18, g: 1 }, 0.06); } break;
      case 'pause': if (this.V(UI, 0.22)) { this.T({ w: 'triangle', f: 392, dur: 0.09, g: 1, lp: 1500 }); this.T({ w: 'triangle', f: 262, dur: 0.2, g: 1, lp: 1200 }, 0.08); } break;
      case 'resume': if (this.V(UI, 0.22)) { this.T({ w: 'triangle', f: 262, dur: 0.09, g: 1, lp: 1500 }); this.T({ w: 'triangle', f: 392, dur: 0.2, g: 1, lp: 2000 }, 0.08); } break;
      case 'error': if (this.V(UI, 0.22)) { this.T({ w: 'square', f: 123, dur: 0.07, g: 1, env: 2, lp: 600 }); this.T({ w: 'square', f: 110, dur: 0.11, g: 1, env: 2, lp: 600 }, 0.1); } break;
      case 'type': if (this.V(UI, 0.22)) { this.N({ dur: 0.02, g: 1, hp: 3000 }); this.T({ f: 1250 * k.vary(2), dur: 0.045, g: 0.7, hold: 0.01 }); } break;
      case 'unlock': if (this.V(REWARD, 0.24)) {
        [0, 4, 7, 11, 14].forEach((m, i) => this.F({ f: 523.25 * Math.pow(2, m / 12), ratio: 3.5, idx: 1.6, idx2: 0.05, it: 0.3, dur: 0.9, g: 0.7 }, i * 0.075));
        this.N({ dur: 0.7, g: 0.12, env: 1, hp: 5000, hp2: 9000 }, 0.1);
        this.T({ f: 130.8, dur: 0.9, g: 0.5, env: 2, a: 0.1, rel: 0.5 }, 0.05);
      } break;
    }
  }

  // ---------------------------------------------------------------- the game's events

  events(evs: GEvent[], lx: number, ly: number): void {
    this.lx = lx; this.ly = ly;
    if (!this.ready || evs.length === 0) return;
    for (let i = 0; i < evs.length; i++) this.play(evs[i]);
  }

  private play(e: GEvent): void {
    const k = this.kit, id = ID[e.k];
    if (id === undefined) return;
    const a = e.a ?? 0, b = e.b ?? 0;
    switch (e.k) {
      // ------------------------------------------------ the player's body (never tiring: quiet, varied, limited)
      case 'land': {
        const fv = Math.abs(a);
        if (fv < 1.3 || !this.gate(id, 0, 0.07) || !this.V(MOVE, Math.min(0.48, 0.14 + fv * 0.05))) break;
        this.T({ f: 124 * k.vary(2), f2: 60, dur: 0.11, g: 1, a: 0.002, hold: 0.015 }); this.N({ dur: 0.08, g: 0.6, lp: 700, lp2: 200 });
        switch (this.scene.mode === 'play' ? this.scene.biome : null) { // what the ground is made of
          case 'moss': this.N({ dur: 0.07, g: 0.22, hp: 3200, a: 0.006 }); break; // leaf litter
          case 'sky': this.T({ w: 'triangle', f: 990 * k.vary(2), f2: 780, dur: 0.09, g: 0.4 }); break; // ringing stone
          case 'gale': this.N({ pink: true, dur: 0.09, g: 1, bp: 1000, q: 0.8 }); break; // grit
          case 'sunken': this.N({ dur: 0.13, g: 0.32, bp: 1500, bp2: 700, q: 1.2, a: 0.012 }); break; // a splash
          case 'forge': this.F({ f: 1500 * k.vary(3), ratio: 2.76, idx: 2.2, dur: 0.07, g: 0.22 }); break; // plate iron
          case 'umbra': this.T({ f: 110, f2: 58, dur: 0.09, g: 0.32 }, 0.115); this.N({ dur: 0.05, g: 0.16, lp: 600 }, 0.115); break; // the step comes back off the far wall
        }
        break;
      }
      case 'jump': if (this.gate(id, 0, 0.05) && this.V(MOVE, 0.28)) { const v = k.vary(1.5); this.T({ f: 205 * v, f2: 340 * v, dur: 0.11, g: 1, a: 0.004, hold: 0.03 }); this.T({ w: 'triangle', f: 410 * v, f2: 680 * v, dur: 0.08, g: 0.3, a: 0.004 }); this.N({ dur: 0.04, g: 0.4, lp: 900 }); } break;
      case 'coilJump': if (this.V(MOVE, 0.3)) { const v = k.vary(1); this.T({ f: 170 * v, f2: 760 * v, ft: 0.16, dur: 0.26, g: 0.9, vib: 24, vibD: 22 }); this.T({ w: 'triangle', f: 340 * v, f2: 1500 * v, ft: 0.14, dur: 0.14, g: 0.3 }); this.N({ dur: 0.18, g: 0.5, bp: 700, bp2: 3000, q: 1.2, a: 0.01 }); } break; // the stored spring let go
      case 'skyhop': if (this.V(MOVE, 0.38)) { const v = k.vary(1); this.T({ w: 'triangle', f: 390 * v, f2: 800 * v, dur: 0.13, g: 1, hold: 0.03 }); this.N({ dur: 0.09, g: 0.4, bp: 1900, q: 1.5, a: 0.01 }); } break;
      case 'dash': if (this.V(MOVE, 0.6)) { this.N({ dur: 0.17, g: 1, env: 2, a: 0.012, rel: 0.1, bp: 650, bp2: 3400, q: 2 }); this.T({ w: 'sawtooth', f: 230 * k.vary(1), f2: 130, dur: 0.14, g: 0.3, lp: 1200, hold: 0.04 }); } break;
      case 'blink': if (this.V(MOVE, 0.24)) {
        this.T({ f: 1500, f2: 280, dur: 0.065, g: 0.9 }); this.T({ f: 520, f2: 1900, dur: 0.05, g: 0.9 }, 0.075);
        this.F({ f: 2093 * k.vary(1), ratio: 3.5, idx: 1.5, dur: 0.22, g: 0.35 }, 0.09);
      } break;
      case 'kick': if (this.gate(id, 0, 0.05) && this.V(MOVE, 0.34)) { const v = k.vary(2); this.T({ w: 'triangle', f: 300 * v, f2: 540 * v, dur: 0.08, g: 1, hold: 0.02 }); this.N({ dur: 0.03, g: 0.5, hp: 2500 }); } break;
      case 'cling': if (this.gate(id, 0, 0.12) && this.V(MOVE, 0.56)) { this.N({ dur: 0.06, g: 1, bp: 2500 * k.vary(3), q: 3, hold: 0.012 }); } break;
      case 'slide': if (this.V(MOVE, 0.3)) { this.N({ pink: true, dur: 0.24, g: 2.4, env: 2, a: 0.012, rel: 0.14, bp: 1500, bp2: 500, q: 0.9 }); } break;
      case 'surge': if (this.V(MOVE, 0.36)) {
        this.T({ w: 'sawtooth', f: 160, f2: 900, dur: 0.24, g: 0.6, lp: 600, lp2: 4200, a: 0.006 }); this.N({ dur: 0.26, g: 0.7, hp: 900, hp2: 3500, a: 0.01 });
      } break;
      case 'coilReady': if (this.V(MOVE, 0.24)) { this.F({ f: 880, ratio: 2, idx: 0.8, dur: 0.16, g: 1 }); this.F({ f: 1320, ratio: 2, idx: 0.8, dur: 0.22, g: 0.8 }, 0.035); } break;
      case 'slamStart': if (this.V(MOVE, 0.36)) { this.T({ w: 'sawtooth', f: 720, f2: 170, dur: 0.13, g: 1, lp: 2200, hold: 0.04 }); } break;
      case 'slamLand': if (this.V(BIG, 0.66)) {
        this.T({ f: 92, f2: 38, ft: 0.16, dur: 0.26, g: 1, a: 0.002 }); this.N({ dur: 0.14, g: 0.7, lp: 900, lp2: 200 }); this.N({ dur: 0.02, g: 0.4, hp: 2000 });
      } break;
      case 'pogo': if (this.V(MOVE, 0.42)) { const v = k.vary(1.5); this.T({ w: 'triangle', f: 260 * v, f2: 590 * v, ft: 0.07, dur: 0.12, g: 1 }); this.N({ dur: 0.03, g: 0.4, bp: 1400, q: 1 }); } break;
      case 'bounce': if (this.V(MOVE, 0.34)) {
        const v = k.vary(1);
        this.T({ f: 175 * v, f2: 560 * v, ft: 0.11, dur: 0.22, g: 1, vib: 31, vibD: 26 }); this.T({ w: 'triangle', f: 350 * v, f2: 1100 * v, ft: 0.1, dur: 0.1, g: 0.3 }); this.N({ dur: 0.025, g: 0.4, lp: 900 });
      } break;
      case 'ram': if (this.V(MOVE, 0.15)) {
        this.T({ w: 'sawtooth', f: 68, f2: 150, dur: 0.46, g: 1, env: 1, lp: 320, lp2: 1000, trem: 19, tremD: 0.6 }); this.N({ pink: true, dur: 0.46, g: 1.4, env: 1, lp: 500 });
      } break;
      case 'bonk': if (this.gate(id, 0, 0.15) && this.V(MOVE, 0.4)) { this.T({ f: 165, f2: 88, dur: 0.09, g: 1 }); this.N({ dur: 0.045, g: 0.6, lp: 600 }); } break;
      case 'tether': if (this.V(MOVE, 0.28)) { this.N({ dur: 0.075, g: 0.9, hp: 4200, hp2: 1500 }); this.F({ f: 2200, ratio: 2.7, idx: 2, dur: 0.07, g: 0.7 }, 0.06); } break;
      case 'tetherMiss': if (this.gate(id, 0, 0.12) && this.V(MOVE, 0.3)) { this.N({ dur: 0.08, g: 1, bp: 2600, bp2: 1200, q: 1.5, hold: 0.02 }); this.T({ f: 210, f2: 150, dur: 0.06, g: 0.5 }, 0.03); } break;
      case 'tetherEnd': if (this.V(MOVE, 0.28)) { this.T({ w: 'triangle', f: 540, f2: 250, dur: 0.12, g: 1, hold: 0.03 }); } break;
      case 'flip': if (this.V(MOVE, 0.3)) { this.T({ f: 300, f2: 920, dur: 0.19, g: 0.8 }); this.T({ f: 920, f2: 300, dur: 0.19, g: 0.8 }); this.N({ dur: 0.18, g: 0.25, bp: 1500, q: 2, env: 1 }); } break;
      case 'unflip': if (this.V(MOVE, 0.22)) { this.T({ f: 800, f2: 240, dur: 0.11, g: 0.9 }); this.T({ f: 110, f2: 70, dur: 0.1, g: 0.8 }, 0.08); } break;
      case 'deny': if (this.gate(id, 0, 0.25) && this.V(MOVE, 0.15)) { this.T({ w: 'square', f: 140, dur: 0.05, g: 1, env: 2, lp: 650 }); this.T({ w: 'square', f: 132, dur: 0.06, g: 1, env: 2, lp: 650 }, 0.09); } break;
      case 'burrow': if (this.V(MOVE, 0.3)) { this.N({ pink: true, dur: 0.22, g: 2.6, lp: 620, trem: 34, tremD: 0.8 }); this.T({ f: 210, f2: 78, dur: 0.18, g: 0.6 }); } break;
      case 'emerge': if (this.V(MOVE, 0.42)) { this.N({ pink: true, dur: 0.14, g: 2.6, bp: 700, bp2: 2400, q: 0.9 }); this.T({ f: 90, f2: 270, dur: 0.11, g: 0.7 }); } break;
      case 'swim': if (this.gate(id, 0, 0.18) && this.V(MOVE, 0.38)) { this.N({ pink: true, dur: 0.16, g: 2.2, env: 2, a: 0.02, rel: 0.09, bp: 480, bp2: 950, q: 2 }); this.T({ f: 410 * k.vary(3), f2: 720, ft: 0.03, dur: 0.035, g: 0.4, env: 1 }, 0.05); } break;

      // ------------------------------------------------ the world
      case 'plate': if (this.V(WORLD, 0.4, e.x, e.y)) {
        const up = a ? 1.26 : 1; // the two kinds of plate answer at different pitches
        this.T({ w: 'square', f: 92, dur: 0.07, g: 0.7, lp: 500 }); this.N({ dur: 0.02, g: 0.5, hp: 1800 });
        this.F({ f: 659 * up, ratio: 2, idx: 1.4, dur: 0.3, g: 0.5 }, 0.1); this.F({ f: 988 * up, ratio: 2, idx: 1.4, dur: 0.5, g: 0.5 }, 0.2);
      } break;
      case 'break': {
        const brittle = a === 5;
        if (!this.gate(id, brittle ? 1 : 0, 0.09) || !this.V(WORLD, 0.36, e.x, e.y)) break;
        if (brittle) { // thin, glassy
          for (let i = 0; i < 3; i++) this.N({ dur: 0.09, g: 0.7, hp: 2600 + i * 900 }, i * 0.035);
          for (let i = 0; i < 4; i++) this.F({ f: (1700 + k.rand() * 2200), ratio: 2.3, idx: 2, dur: 0.14, g: 0.25 }, 0.02 + i * 0.03);
          this.T({ f: 150, f2: 70, dur: 0.12, g: 0.5 });
        } else { // a wall coming down
          this.N({ pink: true, dur: 0.32, g: 3, lp: 1500, lp2: 260 }); this.T({ f: 86, f2: 42, dur: 0.26, g: 0.9 });
          for (let i = 0; i < 4; i++) this.N({ dur: 0.04, g: 0.35, bp: 700 + k.rand() * 900, q: 2 }, 0.08 + i * 0.05 + k.rand() * 0.02);
        }
        break;
      }
      case 'mist': if (this.V(WORLD, 0.36)) { this.N({ pink: true, dur: 0.4, g: 2.2, bp: 1300, bp2: 280, q: 1, a: 0.03 }); this.T({ f: 520, f2: 190, dur: 0.34, g: 0.45, a: 0.02 }); } break;
      case 'room': if (this.gate(id, 0, 0.3) && this.V(WORLD, 0.18)) { this.N({ pink: true, dur: 0.22, g: 2, env: 1, bp: 500, bp2: 1100, q: 1 }); } break; // a door of air
      case 'pickup': {
        if (!this.V(REWARD, 0.34, e.x, e.y)) break;
        switch (e.s) {
          case 'weapon': this.N({ dur: 0.12, g: 0.4, hp: 3500, hp2: 7000, env: 1 }); this.F({ f: 523, ratio: 2.76, idx: 2.2, dur: 0.3, g: 0.6 }, 0.08); this.F({ f: 784, ratio: 2, idx: 1.4, dur: 0.5, g: 0.6 }, 0.18); break;
          case 'mod': [0, 4, 7, 12].forEach((m, i) => this.F({ f: 659 * Math.pow(2, m / 12), ratio: 3.5, idx: 1.4, idx2: 0.05, it: 0.2, dur: 0.5, g: 0.55 }, i * 0.06)); break;
          case 'maxhp': [0, 4, 7].forEach((m, i) => this.T({ w: 'triangle', f: 392 * Math.pow(2, m / 12), dur: 0.9, g: 0.5, a: 0.01, hold: 0.25 }, i * 0.1)); this.T({ f: 98, dur: 1, g: 0.35, env: 2, a: 0.15, rel: 0.5 }); this.F({ f: 1568, ratio: 3.5, idx: 1, dur: 0.8, g: 0.2 }, 0.3); break;
          case 'core': this.F({ f: 196, ratio: 1.41, idx: 3, idx2: 0.2, it: 0.5, dur: 1.2, g: 0.8, a: 0.004 }); this.F({ f: 587, ratio: 2, idx: 1, dur: 0.7, g: 0.4 }, 0.12); this.F({ f: 880, ratio: 2, idx: 1, dur: 0.9, g: 0.4 }, 0.26); this.N({ dur: 0.6, g: 0.1, env: 1, hp: 5000 }, 0.1); break;
          default: this.T({ w: 'triangle', f: 523, dur: 0.14, g: 0.7 }); this.T({ w: 'triangle', f: 659, dur: 0.3, g: 0.7 }, 0.08);
        }
        if (e.s === 'core' || e.s === 'maxhp') this.duck(0.4, 0.5);
        break;
      }
      case 'ability': if (this.V(REWARD, 0.33)) {
        // the big one: five rising notes whose shape belongs to the ability, over a swell
        const shapes = [[0, 4, 7, 12, 16], [0, 7, 12, 14, 19], [0, 5, 7, 12, 17], [0, 2, 7, 12, 14], [0, 4, 9, 12, 16], [0, 7, 9, 14, 16], [0, 5, 9, 12, 17]];
        const sh = shapes[a % shapes.length], base = 293.66 * Math.pow(2, (a % 5) / 12);
        sh.forEach((m, i) => { this.F({ f: base * Math.pow(2, m / 12), ratio: 3.5, idx: 1.8, idx2: 0.05, it: 0.4, dur: 1.3, g: 0.6 }, i * 0.11); this.T({ w: 'triangle', f: base * Math.pow(2, (m - 12) / 12), dur: 0.5, g: 0.35 }, i * 0.11); });
        for (const m of [0, 7, 12]) this.T({ w: 'sawtooth', f: base * Math.pow(2, (m - 12) / 12), dur: 1.8, g: 0.16, env: 2, a: 0.5, rel: 0.9, lp: 1400 }, 0.1);
        this.N({ dur: 0.9, g: 0.12, env: 1, hp: 4000, hp2: 9000 }, 0.2);
        this.duck(0.6, 1.2);
      } break;
      case 'heal': if (this.V(REWARD, 0.26)) { this.T({ w: 'triangle', f: 587, dur: 0.12, g: 0.8 }); this.T({ w: 'triangle', f: 740, dur: 0.28, g: 0.8 }, 0.07); } break;
      case 'hurt': if (this.V(BIG, 0.84)) {
        this.N({ dur: 0.07, g: 0.9, hp: 700 }); this.T({ w: 'sawtooth', f: 330, f2: 82, dur: 0.2, g: 0.9, lp: 2600 }); this.T({ w: 'square', f: 165, f2: 55, dur: 0.22, g: 0.5, lp: 900 }); this.T({ f: 80, f2: 45, dur: 0.16, g: 0.8 });
        this.duck(0.5, 0.25);
      } break;
      case 'death': if (this.V(BIG, 0.28)) {
        this.T({ w: 'sawtooth', f: 420, f2: 40, dur: 1, g: 0.8, lp: 3000, lp2: 200 }); this.T({ w: 'square', f: 210, f2: 30, dur: 1.1, g: 0.4, lp: 1200, lp2: 150 }); this.N({ pink: true, dur: 1.2, g: 2, lp: 2500, lp2: 150 });
      } break;
      case 'victory': if (this.V(REWARD, 0.3)) { this.N({ dur: 1.2, g: 0.3, env: 1, hp: 3000, hp2: 9000 }); this.T({ f: 220, f2: 880, dur: 1.1, g: 0.5, env: 1 }); } break;
      case 'lock': if (this.V(WORLD, 0.5)) {
        const f = a ? 82 : 110; // a boss room shuts lower and longer
        this.F({ f, ratio: 2.76, idx: 4, idx2: 0.2, it: 0.3, dur: a ? 0.9 : 0.55, g: 0.8, a: 0.002 }); this.T({ f: 60, f2: 36, dur: 0.3, g: 0.9 }); this.N({ dur: 0.05, g: 0.5, lp: 1800 });
        if (a) { this.T({ w: 'sawtooth', f: 55, dur: 1.3, g: 0.3, env: 1, lp: 300, lp2: 700 }, 0.15); this.duck(0.5, 0.6); }
      } break;
      case 'cleared': if (this.V(REWARD, a ? 0.3 : 0.36)) {
        this.T({ w: 'square', f: 98, dur: 0.08, g: 0.5, lp: 500 });
        (a ? [0, 4, 7, 12, 16] : [0, 4, 7]).forEach((m, i) => this.F({ f: 392 * Math.pow(2, m / 12), ratio: 2, idx: 1.3, dur: a ? 1.4 : 0.8, g: 0.5 }, 0.08 + i * 0.07));
        if (a) { this.N({ dur: 1, g: 0.15, env: 1, hp: 3000, hp2: 8000 }, 0.1); this.T({ f: 98, dur: 1.4, g: 0.5, env: 2, a: 0.1, rel: 0.7 }, 0.1); }
      } break;
      case 'unseal': if (this.V(BIG, 0.26, e.x, e.y)) {
        for (let i = 0; i < 5; i++) this.F({ f: 523 * Math.pow(2, [0, 2, 4, 7, 9][i] / 12), ratio: 3.5, idx: 1.5, dur: 0.4, g: 0.5 }, i * 0.09);
        this.N({ dur: 0.1, g: 0.9 }, 0.55); this.T({ f: 70, f2: 30, dur: 0.9, g: 1 }, 0.55); this.N({ pink: true, dur: 0.9, g: 2, lp: 700, lp2: 120 }, 0.55);
        this.duck(0.5, 1);
      } break;
      case 'spawn': if (this.gate(id, 0, 0.06) && this.V(FOE, 0.32, e.x, e.y)) { this.N({ dur: 0.2, g: 0.8, env: 1, bp: 600, bp2: 2000, q: 2 }); this.T({ f: 180, f2: 360, dur: 0.2, g: 0.5, env: 1 }); this.T({ f: 360, f2: 250, dur: 0.08, g: 0.5 }, 0.2); } break;
      case 'wake': if (this.gate(id, 0, 0.14) && this.V(FOE, 0.14, e.x, e.y)) { const v = 1 + ((a * 7) % 5) * 0.06; this.T({ w: 'square', f: 620 * v, dur: 0.04, g: 0.8, env: 2, lp: 2400 }); this.T({ w: 'square', f: 830 * v, dur: 0.06, g: 0.8, env: 2, lp: 2400 }, 0.055); } break;

      // ------------------------------------------------ the player's weapons
      case 'shoot': {
        const w = a & 7, echo = b ? 1 : 0;
        if (!this.gate(id, w, 0.035) || !this.V(GUN, echo ? 0.2 : 0.36)) break;
        const v = k.vary(0.6) * (echo ? 1.12 : 1);
        switch (w) {
          case 0: this.T({ w: 'square', f: 1300 * v, f2: 660 * v, dur: 0.075, g: 0.8, lp: 5200, hold: 0.015 }); this.N({ dur: 0.02, g: 0.4, hp: 4000 }); break; // Needle
          case 1: this.N({ dur: 0.1, g: 1, bp: 1500 * v, q: 0.7 }); this.T({ f: 125, f2: 58, dur: 0.11, g: 0.9 }); this.N({ dur: 0.05, g: 0.4, hp: 5000 }, 0.01); break; // Fanfare
          case 2: this.T({ w: 'sawtooth', f: 441 * v, f2: 330 * v, dur: 0.12, g: 2.5, bp: 1500, q: 2, hold: 0.03 }); this.N({ dur: 0.03, g: 0.3, hp: 4000 }); break; // Lumen (its echo: the beam itself is one held voice)
          case 3: this.T({ f: 185 * v, f2: 68, dur: 0.12, g: 1 }); this.N({ dur: 0.06, g: 0.6, lp: 760 }); break; // Clod
          case 4: this.N({ dur: 0.075, g: 0.9, hp: 3200, hp2: 1200 }); this.F({ f: 1800 * v, ratio: 2.4, idx: 1.5, dur: 0.05, g: 0.5 }, 0.045); break; // Pike
          case 5: this.T({ f: 700 * v, f2: 1120 * v, dur: 0.19, g: 0.8, vib: 26, vibD: 40, a: 0.01 }); this.N({ dur: 0.1, g: 0.2, bp: 3000, q: 2 }); break; // Wisp
          case 6: this.N({ dur: 0.03, g: 0.8, bp: 1100, q: 2.5 }); this.N({ dur: 0.03, g: 0.8, bp: 1700, q: 2.5 }, 0.045); this.T({ w: 'triangle', f: 180 * v, f2: 340 * v, dur: 0.1, g: 0.9, hold: 0.03 }, 0.04); break; // Burr: a latch, a latch, and something tacky let go
          case 7: this.T({ w: 'sawtooth', f: 330 * v, f2: 300 * v, dur: 0.27, g: 1.7, bp: 2000, q: 1.5, trem: 46, tremD: 0.9 }); this.N({ dur: 0.2, g: 0.2, hp: 5000, trem: 46, tremD: 0.9 }); break; // Saw
          default: this.T({ w: 'square', f: 900 * v, f2: 500, dur: 0.06, g: 0.8, lp: 4000 });
        }
        break;
      }
      case 'beam': this.beam(); break;
      case 'spark': if (this.gate(id, 0, 0.05) && this.V(HIT, 0.14, e.x, e.y)) { this.N({ dur: 0.03, g: 1, hp: 4200 }); this.T({ f: (900 + (a & 7) * 130) * k.vary(2), dur: 0.035, g: 0.5 }); } break;
      case 'ping': if (this.gate(id, 0, 0.05) && this.V(HIT, 0.24, e.x, e.y)) { const v = k.vary(2); this.T({ f: 1800 * v, f2: 2700 * v, dur: 0.07, g: 1 }); } break;
      case 'stick': if (this.gate(id, 0, 0.05) && this.V(HIT, 0.42, e.x, e.y)) { this.N({ dur: 0.04, g: 1, bp: 1200, q: 1.5, hold: 0.01 }); this.T({ f: 300, f2: 220, dur: 0.05, g: 0.8, hold: 0.01 }); } break;
      case 'blast': {
        const own = b ? 1 : 0, r = Math.max(10, a);
        if (!this.gate(id, own, 0.06) || !this.V(BLAST, Math.min(0.37, 0.19 + r * 0.004), e.x, e.y)) break;
        const len = 0.16 + r * 0.006, v = k.vary(1.5) * (own ? 0.8 : 1);
        this.N({ pink: true, dur: len + 0.1, g: 2.6, lp: 1700 * v, lp2: 180 }); this.T({ f: 110 * v, f2: 34, dur: len + 0.05, g: 0.9 }); this.N({ dur: 0.03, g: 0.6, hp: 2500 });
        break;
      }
      case 'foeHit': if (this.gate(id, 0, 0.05) && this.V(HIT, Math.min(0.6, 0.36 + a * 0.04), e.x, e.y)) { const v = k.vary(2) / (1 + Math.min(4, a) * 0.08); this.N({ dur: 0.05, g: 1, bp: 2300 * v, q: 1, hold: 0.012 }); this.T({ w: 'square', f: 230 * v, f2: 150 * v, dur: 0.06, g: 0.7, lp: 1800, hold: 0.012 }); } break;
      case 'tink': if (this.gate(id, a ? 1 : 0, 0.07) && this.V(HIT, a ? 0.3 : 0.24, e.x, e.y)) {
        // "that did nothing": bright and hollow, never mistaken for a hit
        if (a) this.F({ f: 880 * k.vary(1), ratio: 2.76, idx: 3, idx2: 0.3, it: 0.1, dur: 0.22, g: 1 });
        else this.F({ f: 2400 * k.vary(1.5), ratio: 3.37, idx: 2.4, idx2: 0.2, it: 0.05, dur: 0.09, g: 1 });
      } break;
      case 'foeDie': if (this.V(FOE, 0.34, e.x, e.y)) {
        const size = Math.max(4, Math.min(16, b || 7)), f = 640 - size * 26, v = k.vary(1.5);
        this.T({ f: f * v, f2: f * 0.36 * v, dur: 0.14, g: 0.9 }); this.N({ dur: 0.1, g: 0.7, hp: 1300, a: 0.002 }); this.F({ f: f * 1.5 * v, f2: f * 0.5, ratio: 1.41, idx: 2, dur: 0.16, g: 0.4 }, 0.02);
        if (size > 9) this.T({ f: 90, f2: 45, dur: 0.18, g: 0.7 });
      } break;
      case 'bossDie': if (this.V(BIG, 0.27, e.x, e.y)) {
        for (let i = 0; i < 4; i++) { this.N({ pink: true, dur: 0.4, g: 2.6, lp: 1900, lp2: 200 }, i * 0.26); this.T({ f: 120 - i * 14, f2: 32, dur: 0.36, g: 0.9 }, i * 0.26); }
        this.T({ w: 'sawtooth', f: 620, f2: 30, dur: 1.7, g: 0.5, lp: 3000, lp2: 150 }); this.N({ pink: true, dur: 1.5, g: 2, lp: 900, lp2: 100 }, 1.0); this.T({ f: 58, f2: 26, dur: 1.2, g: 1 }, 1.04);
        this.duck(0.7, 1.8);
      } break;
      case 'wardHit': if (this.gate(id, 0, 0.06) && this.V(HIT, 0.28, e.x, e.y)) { this.T({ f: 1500 * k.vary(1), dur: 0.09, g: 1, vib: 60, vibD: 120 }); this.N({ dur: 0.04, g: 0.3, bp: 5000, q: 3 }); } break;
      case 'wardBreak': if (this.V(FOE, 0.4, e.x, e.y)) { for (let i = 0; i < 3; i++) this.N({ dur: 0.1, g: 0.6, hp: 3000 + i * 800 }, i * 0.03); for (let i = 0; i < 5; i++) this.F({ f: 2600 - i * 320, ratio: 2.3, idx: 2, dur: 0.16, g: 0.3 }, i * 0.035); } break;
      case 'wardUp': if (this.V(TELE, 0.31, e.x, e.y)) { this.T({ f: 400, f2: 1600, dur: 0.26, g: 0.8, env: 1, vib: 40, vibD: 30 }); this.F({ f: 1600, ratio: 2, idx: 1, dur: 0.2, g: 0.5 }, 0.24); } break;
      case 'armorBreak': if (this.V(BIG, 0.55, e.x, e.y)) {
        this.N({ dur: 0.16, g: 1 }); this.F({ f: 180, ratio: 2.4, idx: 5, idx2: 0.3, it: 0.3, dur: 0.8, g: 0.9, a: 0.002 }); this.T({ f: 110, f2: 34, dur: 0.5, g: 1 });
        for (let i = 0; i < 5; i++) this.F({ f: 900 + k.rand() * 1800, ratio: 2.76, idx: 2, dur: 0.15, g: 0.25 }, 0.1 + i * 0.06);
        this.duck(0.5, 0.5);
      } break;
      case 'espark': if (this.gate(id, 0, 0.07) && this.V(HIT, 0.2, e.x, e.y)) { this.N({ dur: 0.05, g: 1, bp: 2800, q: 1.2, hold: 0.012 }); } break;

      // ------------------------------------------------ telegraphs: one shape per attack kind, timed to end as the attack leaves
      case 'windup': {
        if (!this.gate(id, a, 0.05) || !this.V(TELE, 0.42, e.x, e.y)) break;
        this.teleId[this.teleI] = b; this.teleV[this.teleI] = this.cv; this.teleI = (this.teleI + 1) & 7;
        const v = k.vary(0.7);
        switch (a) {
          case 1: this.T({ w: 'square', f: 440 * v, f2: 700 * v, dur: 0.5, g: 0.8, env: 1, lp: 900, lp2: 3600 }); break; // aimed shot: one rising whine
          case 2: for (let i = 0; i < 3; i++) this.T({ w: 'square', f: [500, 630, 794][i] * v, dur: 0.11, g: 0.8, env: 2, lp: 3000 }, i * 0.18); break; // fan: three steps up
          case 3: this.T({ f: 150 * v, f2: 105 * v, dur: 0.09, g: 1 }); this.N({ dur: 0.03, g: 0.7, bp: 1700, q: 1 }); this.T({ f: 205 * v, f2: 150 * v, dur: 0.09, g: 1 }, 0.13); this.N({ dur: 0.03, g: 0.7, bp: 2100, q: 1 }, 0.13);
            this.N({ dur: 0.3, g: 2.4, env: 1, bp: 240, bp2: 560, q: 6 }, 0.2); this.T({ f: 125 * v, f2: 250 * v, dur: 0.3, g: 0.7, env: 1 }, 0.2); this.N({ dur: 0.3, g: 0.22, env: 1, bp: 1400, bp2: 2600, q: 2 }, 0.2); break; // mortar: two knocks of a shell going in, then a hollow breath drawn up the tube
          case 4: this.T({ w: 'sawtooth', f: 180 * v, f2: 620 * v, dur: 0.78, g: 0.8, env: 1, lp: 700, lp2: 5000, trem: 17, tremD: 0.5 }); this.T({ f: 1240 * v, f2: 2480 * v, dur: 0.78, g: 0.2, env: 1 }); break; // beam: a long charge
          case 5: this.T({ f: 262 * v, dur: 0.66, g: 0.7, env: 1, trem: 13, tremD: 0.95 }); this.T({ f: 393 * v, dur: 0.66, g: 0.4, env: 1, trem: 13, tremD: 0.95 }); this.T({ w: 'triangle', f: 786 * v, dur: 0.66, g: 0.3, env: 1, trem: 13, tremD: 0.95 }); this.N({ dur: 0.66, g: 0.4, env: 1, bp: 2200, q: 1, trem: 13, tremD: 0.95 }); break; // ring: a throbbing swell
          case 6: this.T({ w: 'sawtooth', f: 92 * v, f2: 70 * v, dur: 0.44, g: 0.8, env: 1, lp: 800, lp2: 2800, trem: 31, tremD: 0.9 }); this.N({ pink: true, dur: 0.44, g: 1.2, env: 1, lp: 700, lp2: 2200 }); this.T({ w: 'square', f: 184 * v, f2: 140 * v, dur: 0.44, g: 0.25, env: 1, lp: 1800, trem: 31, tremD: 0.9 }); break; // lunge: a growl building
          case 7: this.N({ dur: 0.03, g: 0.9, hp: 2500 }); this.N({ dur: 0.03, g: 0.9, hp: 2500 }, 0.11); this.T({ f: 1250 * v, f2: 940 * v, dur: 0.21, g: 1, a: 0.01, hold: 0.09 }, 0.115); break; // drop: two latches and a whistle starting
          case 8: this.T({ w: 'triangle', f: 900 * v, f2: 1700 * v, dur: 0.3, g: 0.9, env: 1, vib: 38, vibD: 60 }); break; // dart: a shrill chirp
          case 9: this.T({ f: 46, f2: 120, dur: 0.42, g: 0.8, env: 2, a: 0.03, rel: 0.04 }); for (let i = 0; i < 6; i++) { this.N({ dur: 0.02, g: 0.7, bp: 1500 + i * 260, q: 2.5 }, 0.42 * (1 - Math.pow(0.62, i))); } this.T({ w: 'triangle', f: 184, f2: 480, dur: 0.42, g: 0.25, env: 1 }); break; // the stomper gathers itself: a ratchet winding tighter over a rising weight
          default: this.T({ w: 'square', f: 500, f2: 700, dur: 0.4, g: 0.8, env: 1, lp: 2500 });
        }
        break;
      }
      case 'sweepWarn': if ((this.panOnly = a !== 4), this.V(TELE, 0.44, e.x, e.y)) {
        // the boss's ability-keyed attack: a horn call that says which way out. Always at full strength; a wall is heard
        // from the side it will come from.
        const horn = (f: number, dt: number, d: number, f2?: number, bright = 2400, trem = 0, thin = false) => { for (const det of [-8, 8]) this.T({ w: 'sawtooth', f, f2, det, dur: d, g: 0.5, env: 2, a: Math.min(0.02, d * 0.15), rel: Math.min(0.05, d * 0.3), lp: 700, lp2: bright, fs: Math.min(0.06, d * 0.5), trem: trem || undefined, tremD: 0.9 }, dt); if (!thin) this.T({ w: 'square', f: f / 2, f2: f2 ? f2 / 2 : undefined, dur: d, g: 0.25, env: 2, a: Math.min(0.02, d * 0.15), rel: Math.min(0.05, d * 0.3), lp: 600 }, dt); };
        switch (a) {
          case 0: horn(196, 0, 0.12, undefined, 1800); horn(392, 0.2, 0.56, undefined, 3000); break; // over: a short low note and a long one an octave up (a hop)
          case 1: for (let i = 0; i < 6; i++) horn(330, i * 0.105, 0.072, undefined, 3000); break; // through: a stutter on one note
          case 2: horn(392, 0, 0.5, 147, 1500); horn(98, 0.56, 0.22, undefined, 900); break; // under: one long fall to a low growl
          case 3: [392, 523, 659, 784, 1047, 1319].forEach((f, i) => horn(f, i * 0.07, 0.055, undefined, 3000 + i * 500, 0, true)); horn(1568, 0.42, 0.34, undefined, 6000, 15, true); break; // above: a thin run up two octaves to a high trill, nothing underneath it
          default: for (let i = 0; i < 3; i++) { horn(294, i * 0.3, 0.14, undefined, 2200); horn(233, i * 0.3 + 0.15, 0.14, undefined, 1600); this.N({ dur: 0.1, g: 0.3, hp: 3200, trem: 60, tremD: 1 }, i * 0.3 + 0.15); } this.T({ f: 55, dur: 0.95, g: 0.5, env: 2, a: 0.05, rel: 0.1, trem: 8, tremD: 0.9 }); this.T({ w: 'sawtooth', f: 110, dur: 0.95, g: 0.2, env: 2, a: 0.05, rel: 0.1, lp: 500, trem: 8, tremD: 0.9 }); // floor: a two-note siren that crackles, over a rumble
        }
        this.duck(0.45, 0.7);
      } break;

      // ------------------------------------------------ enemies acting
      case 'attack': {
        // (the warning for this attack has done its work: it stops as the attack leaves, however long the windup was)
        for (let i = 0; i < 8; i++) if (this.teleId[i] === b && this.teleV[i]) {
          const tv = this.teleV[i]!, t = this.now();
          if (tv.end > t) this.hush(tv, t, 0.012);
          this.teleV[i] = null; this.teleId[i] = -1;
        }
        if (!this.gate(id, a, 0.04) || !this.V(FOE, 0.46, e.x, e.y)) break;
        const v = k.vary(1);
        switch (a) {
          case 1: this.T({ w: 'square', f: 520 * v, f2: 200 * v, dur: 0.1, g: 0.8, lp: 2600 }); this.T({ f: 190, f2: 80, dur: 0.1, g: 0.8 }); this.N({ dur: 0.03, g: 0.5, lp: 2000 }); break;
          case 2: for (let i = 0; i < 3; i++) { this.N({ dur: 0.045, g: 0.8, bp: (1500 + i * 700) * v, q: 1.5 }, i * 0.055); this.T({ w: 'square', f: (640 + i * 150) * v, f2: 400 * v, dur: 0.04, g: 0.5, lp: 3200 }, i * 0.055); } break;
          case 3: this.T({ f: 170 * v, f2: 62, dur: 0.16, g: 1 }); this.N({ pink: true, dur: 0.09, g: 2, lp: 650 }); this.T({ f: 420 * v, f2: 1150 * v, dur: 0.5, g: 0.3, env: 2, a: 0.03, rel: 0.3 }, 0.04); break; // mortar: a thump, and the shell whistling up and away
          case 4: this.T({ w: 'sawtooth', f: 141 * v, dur: 0.4, g: 0.4, env: 2, a: 0.004, rel: 0.12, lp: 2600 }); this.T({ w: 'sawtooth', f: 212 * v, dur: 0.4, g: 0.28, env: 2, a: 0.004, rel: 0.12, lp: 2600 }); this.N({ dur: 0.4, g: 0.2, env: 2, rel: 0.12, hp: 3500 }); break;
          case 5: this.N({ dur: 0.3, g: 1, bp: 3800, bp2: 420, q: 1.4, trem: 36, tremD: 0.95 }); this.T({ w: 'triangle', f: 620 * v, f2: 200 * v, dur: 0.22, g: 0.5, trem: 36, tremD: 0.95 }); this.T({ f: 150, f2: 70, dur: 0.1, g: 0.6 }); break; // ring: a fluttering burst that dulls as it spreads
          case 6: this.T({ w: 'sawtooth', f: 140 * v, f2: 520 * v, dur: 0.24, g: 0.8, lp: 2400, trem: 27, tremD: 0.8 }); this.N({ dur: 0.12, g: 0.3, env: 1, hp: 1800 }); break; // lunge: a snarl tearing upward
          case 7: this.N({ dur: 0.014, g: 0.8, hp: 2500 }); this.T({ f: 1400 * v, f2: 480 * v, dur: 0.36, g: 0.6, a: 0.01 }); break;
          default: this.T({ w: 'square', f: 400, f2: 220, dur: 0.08, g: 0.9, lp: 2400 });
        }
        break;
      }
      case 'dart': if (this.V(FOE, 0.3, e.x, e.y)) { this.N({ dur: 0.16, g: 0.9, bp: 2600, bp2: 800, q: 1.5, hold: 0.04 }); this.T({ w: 'triangle', f: 1200, f2: 480, dur: 0.15, g: 0.6 }); } break;
      case 'hop': if (this.gate(id, 0, 0.06) && this.V(FOE, 0.26, e.x, e.y)) { const v = k.vary(2); this.T({ f: 150 * v, f2: 310 * v, dur: 0.1, g: 1 }); } break;
      case 'thud': if (this.gate(id, 0, 0.06) && this.V(FOE, 0.32, e.x, e.y)) { this.T({ f: 105 * k.vary(2), f2: 52, dur: 0.12, g: 1 }); this.N({ dur: 0.06, g: 0.5, lp: 480 }); } break;
      case 'slam': if (this.V(BIG, 0.5, e.x, e.y)) {
        this.T({ f: 58, f2: 27, ft: 0.3, dur: 0.46, g: 1, a: 0.002 }); this.N({ pink: true, dur: 0.34, g: 3, lp: 800, lp2: 140 }); this.N({ dur: 0.03, g: 0.6, hp: 1500 });
        for (let i = 0; i < 4; i++) this.N({ dur: 0.03, g: 0.25, bp: 600 + k.rand() * 800, q: 2 }, 0.12 + i * 0.06);
        this.duck(0.4, 0.3);
      } break;
      case 'ramHit': if (this.V(HIT, 0.4)) { this.N({ dur: 0.1, g: 1, bp: 900, q: 0.8 }); this.T({ w: 'square', f: 125, f2: 58, dur: 0.11, g: 0.9, lp: 900 }); } break;
      case 'bossPhase': if (this.V(BIG, 0.44, e.x, e.y)) {
        // parts coming off
        for (let i = 0; i < 3; i++) this.F({ f: [147, 196, 123][i], ratio: 2.76, idx: 4, idx2: 0.3, it: 0.25, dur: 0.7, g: 0.6, a: 0.002 }, i * 0.14);
        this.N({ pink: true, dur: 0.5, g: 2.6, lp: 2000, lp2: 200 }); this.T({ w: 'sawtooth', f: 400, f2: 60, dur: 0.9, g: 0.4, lp: 1800, lp2: 300 });
        this.duck(0.6, 1);
      } break;
      case 'bossPhaseOn': if (this.V(TELE, 0.46, e.x, e.y)) {
        // and it is awake again
        this.T({ w: 'sawtooth', f: 80, f2: 330, dur: 0.6, g: 0.8, env: 1, lp: 500, lp2: 3000 }); this.F({ f: 880, ratio: 2, idx: 1.5, dur: 0.3, g: 0.6 }, 0.58); this.F({ f: 880, ratio: 2, idx: 1.5, dur: 0.3, g: 0.5 }, 0.74);
      } break;
    }
  }

  /** Lumen: one held voice kept alive by the beam's own events, so a steady beam is a steady tone and not a stutter. */
  private beam(): void {
    const c = this.ctx!, t = this.now();
    if (!this.beamG) {
      const g = c.createGain(); g.gain.value = 0;
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 2.5;
      const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 11; lg.gain.value = 520; l.connect(lg); lg.connect(bp.frequency); l.start();
      for (const [f, w] of [[220, 0.5], [330.6, 0.35], [441.5, 0.2]] as [number, number][]) { const o = c.createOscillator(), og = c.createGain(); o.type = 'sawtooth'; o.frequency.value = f; og.gain.value = w; o.connect(og); og.connect(bp); o.start(); }
      bp.connect(g); g.connect(this.sfxBus);
      this.beamG = g;
    }
    // (held open by each event and let go on the audio clock itself, so it can never be left sounding if frames stop coming)
    const g = this.beamG.gain;
    g.cancelScheduledValues(t); g.setTargetAtTime(0.5, t, 0.018); g.setTargetAtTime(0, t + 0.12, 0.03);
  }
}
