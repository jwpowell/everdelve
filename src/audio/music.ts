// Generated music. Each biome is a small rule-based piece: its own mode, tempo, metre, instruments
// and texture (so a biome can be named with eyes shut), with the notes themselves drawn from the
// run's seed (so two runs differ). Pieces are written a bar at a time and scheduled a moment ahead
// on the audio clock; fights bring in further layers instead of changing the piece.
import { Kit, mtof } from './synth';

type Inst = (k: Kit, out: AudioNode, t: number, f: number, dur: number, v: number, x: number) => void;
type Rand = () => number;

function rng(seed: number): Rand {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hash(s: string): number { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
const pick = <T>(R: Rand, a: T[]): T => a[Math.floor(R() * a.length) % a.length];
function shuffled<T>(R: Rand, a: T[]): T[] { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }

// ---------------------------------------------------------------- instruments

const kalimba: Inst = (k, o, t, f, d, v) => {
  k.tone(o, t, { f, dur: Math.min(0.9, d + 0.35), g: v * 0.5, a: 0.002 });
  k.tone(o, t, { f: f * 4.07, dur: 0.07, g: v * 0.13 });
  k.noise(o, t, { dur: 0.012, g: v * 0.1, hp: 3000 });
};
const marimba: Inst = (k, o, t, f, _d, v) => {
  k.tone(o, t, { f, dur: 0.5, g: v * 0.55, a: 0.002 });
  k.tone(o, t, { w: 'triangle', f: f * 2, dur: 0.18, g: v * 0.14 });
  k.tone(o, t, { f: f * 3.9, dur: 0.05, g: v * 0.1 });
};
const padWarm: Inst = (k, o, t, f, d, v) => {
  for (const det of [-7, 7]) k.tone(o, t, { w: 'sawtooth', f, det, dur: d, g: v * 0.3, env: 2, a: Math.min(0.7, d * 0.3), rel: Math.min(0.9, d * 0.3), lp: 600 + f * 0.9, q: 0.5 });
};
const padSway: Inst = (k, o, t, f, d, v, x) => {
  for (const det of [-9, 9]) k.tone(o, t, { w: 'sawtooth', f, det, dur: d, g: v * 0.34, env: 2, a: Math.min(0.7, d * 0.3), rel: Math.min(0.9, d * 0.3), lp: 500 + f * 0.8, q: 0.5, trem: x || 1, tremD: 0.65 });
};
const padAir: Inst = (k, o, t, f, d, v) => {
  k.tone(o, t, { w: 'triangle', f, dur: d, g: v * 0.4, env: 2, a: Math.min(1.4, d * 0.4), rel: Math.min(1.6, d * 0.4), det: -5 });
  k.tone(o, t, { f: f * 2, dur: d, g: v * 0.16, env: 2, a: Math.min(1.8, d * 0.45), rel: Math.min(1.6, d * 0.4), det: 6, vib: 0.31, vibD: f * 0.004 });
};
const bellGlass: Inst = (k, o, t, f, d, v) => {
  k.fm(o, t, { f, ratio: 3.5, idx: 2.2, idx2: 0.05, it: 0.5, dur: Math.max(1.6, d), g: v * 0.42, a: 0.002 });
  k.tone(o, t, { f: f * 2, dur: Math.max(0.9, d * 0.5), g: v * 0.1 });
};
const bellDark: Inst = (k, o, t, f, d, v) => {
  k.fm(o, t, { f, ratio: 1.41, idx: 3.2, idx2: 0.2, it: 1.2, dur: Math.max(2.2, d), g: v * 0.45, a: 0.003 });
  k.tone(o, t, { f: f * 0.5, dur: Math.max(1.4, d * 0.7), g: v * 0.2, a: 0.01 });
};
const sub: Inst = (k, o, t, f, d, v) => { k.tone(o, t, { f, dur: d, g: v * 0.6, env: 2, a: Math.min(0.6, d * 0.35), rel: Math.min(0.8, d * 0.4) }); };
const subPulse: Inst = (k, o, t, f, _d, v) => { k.tone(o, t, { f, dur: 0.28, g: v * 0.6, a: 0.008 }); };
const rim: Inst = (k, o, t, _f, _d, v) => { k.tone(o, t, { w: 'triangle', f: 1750, dur: 0.02, g: v * 0.4 }); k.noise(o, t, { dur: 0.016, g: v * 0.35, bp: 2600, q: 1.2 }); };
const hat: Inst = (k, o, t, _f, d, v) => { k.noise(o, t, { dur: Math.max(0.03, d), g: v * 0.5, hp: 7000, a: 0.001 }); };
const kick: Inst = (k, o, t, _f, _d, v) => { k.tone(o, t, { f: 135, f2: 46, ft: 0.09, dur: 0.24, g: v * 0.58, a: 0.002 }); k.noise(o, t, { dur: 0.012, g: v * 0.25, lp: 1400 }); };
const kickSoft: Inst = (k, o, t, _f, _d, v) => { k.tone(o, t, { f: 110, f2: 52, ft: 0.12, dur: 0.3, g: v * 0.6, a: 0.006, lp: 300 }); };
const snare: Inst = (k, o, t, _f, _d, v) => { k.noise(o, t, { dur: 0.15, g: v * 0.55, bp: 1900, q: 0.7 }); k.tone(o, t, { w: 'triangle', f: 196, f2: 150, dur: 0.09, g: v * 0.4 }); };
const tom: Inst = (k, o, t, f, _d, v) => { k.tone(o, t, { f, f2: f * 0.6, ft: 0.16, dur: 0.26, g: v * 0.8, a: 0.003 }); k.noise(o, t, { dur: 0.03, g: v * 0.2, lp: 700 }); };
const wood: Inst = (k, o, t, f, _d, v) => { k.fm(o, t, { f, ratio: 1.42, idx: 1.3, idx2: 0.02, it: 0.03, dur: 0.07, g: v * 0.5, a: 0.001 }); };
const shaker: Inst = (k, o, t, _f, _d, v) => { k.noise(o, t, { dur: 0.05, g: v * 0.5, bp: 6200, q: 1.4, a: 0.012 }); };
const droneDark: Inst = (k, o, t, f, d, v) => {
  // two sines a fraction of a hertz apart (the slow beat), and a dull reed above them so small speakers have something to hold
  k.tone(o, t, { f, dur: d, g: v * 0.18, env: 2, a: Math.min(1.4, d * 0.3), rel: Math.min(1.4, d * 0.3) });
  k.tone(o, t, { f: f * 1.006, dur: d, g: v * 0.18, env: 2, a: Math.min(1.4, d * 0.3), rel: Math.min(1.4, d * 0.3) });
  k.tone(o, t, { w: 'sawtooth', f, det: -4, dur: d, g: v * 0.42, env: 2, a: Math.min(2, d * 0.4), rel: Math.min(1.4, d * 0.3), lp: 420, q: 1.5 });
  k.tone(o, t, { w: 'sawtooth', f: f * 2.003, dur: d, g: v * 0.24, env: 2, a: Math.min(2.4, d * 0.45), rel: Math.min(1.4, d * 0.3), lp: 620, q: 1 });
};
const thump: Inst = (k, o, t, _f, _d, v) => { k.tone(o, t, { f: 96, f2: 50, ft: 0.1, dur: 0.2, g: v * 0.8, a: 0.004 }); k.tone(o, t, { w: 'triangle', f: 190, f2: 110, ft: 0.06, dur: 0.09, g: v * 0.3, a: 0.003 }); k.noise(o, t, { dur: 0.04, g: v * 0.3, lp: 520 }); };
const bottle: Inst = (k, o, t, f, d, v) => {
  k.noise(o, t, { dur: d, g: v * 5, env: 2, a: Math.min(0.3, d * 0.3), rel: Math.min(0.9, d * 0.5), bp: f, q: 28 });
  k.tone(o, t, { f, dur: d, g: v * 0.22, env: 2, a: Math.min(0.35, d * 0.3), rel: Math.min(0.9, d * 0.5) });
};
const drip: Inst = (k, o, t, f, _d, v) => { k.tone(o, t, { f: f * 1.9, f2: f, ft: 0.035, dur: 0.1, g: v, a: 0.001 }); };
const tick: Inst = (k, o, t, _f, _d, v) => { k.noise(o, t, { dur: 0.008, g: v * 0.6, hp: 4000 }); k.tone(o, t, { f: 2400, dur: 0.008, g: v * 0.3 }); };
const growl: Inst = (k, o, t, f, d, v) => { k.tone(o, t, { w: 'sawtooth', f, dur: d, g: v, env: 2, a: 0.3, rel: 0.5, lp: 230, q: 4, trem: 13, tremD: 0.7 }); };
const stab: Inst = (k, o, t, f, d, v) => {
  k.tone(o, t, { w: 'sawtooth', f, dur: Math.max(0.2, d), g: v * 0.4, a: 0.004, hold: 0.05, lp: 2600, lp2: 600, q: 1.2 });
  k.tone(o, t, { w: 'square', f, det: 9, dur: Math.max(0.2, d), g: v * 0.22, a: 0.004, hold: 0.05, lp: 2000, lp2: 500 });
};
const wind: Inst = (k, o, t, f, d, v, x) => { k.noise(o, t, { pink: true, dur: d, g: v * 2.4, env: 2, a: Math.min(0.5, d * 0.3), rel: Math.min(0.5, d * 0.3), bp: f, bp2: x || f, q: 0.8 }); };
const pluckLow: Inst = (k, o, t, f, _d, v) => {
  k.tone(o, t, { w: 'triangle', f, dur: 0.8, g: v * 0.5, a: 0.002 });
  k.tone(o, t, { w: 'sawtooth', f, dur: 0.5, g: v * 0.25, a: 0.002, lp: 1400, lp2: 300 });
};
const flute: Inst = (k, o, t, f, d, v) => {
  k.tone(o, t, { f, dur: d, g: v * 0.5, env: 2, a: 0.028, rel: Math.min(0.08, d * 0.4), vib: 5.4, vibD: d > 0.3 ? f * 0.007 : 0 });
  k.tone(o, t, { w: 'triangle', f: f * 2, dur: d, g: v * 0.07, env: 2, a: 0.03, rel: Math.min(0.08, d * 0.4) });
  k.noise(o, t, { dur: Math.min(d, 0.12), g: v * 0.5, bp: f * 2.2, q: 5 });
};
const frameLo: Inst = (k, o, t, _f, _d, v) => { k.tone(o, t, { f: 98, f2: 60, ft: 0.1, dur: 0.24, g: v * 0.8, a: 0.003 }); k.noise(o, t, { dur: 0.045, g: v * 0.2, lp: 500 }); };
const frameTap: Inst = (k, o, t, _f, _d, v) => { k.noise(o, t, { dur: 0.05, g: v * 0.5, bp: 950, q: 2 }); k.tone(o, t, { f: 310, dur: 0.035, g: v * 0.3 }); };
const epiano: Inst = (k, o, t, f, d, v) => {
  k.fm(o, t, { f, ratio: 1, idx: 1.5, idx2: 0.15, it: 0.6, dur: Math.max(1.8, d), g: v * 0.45, a: 0.004, vib: 4.6, vibD: f * 0.006 });
  k.tone(o, t, { f: f * 2, dur: 0.6, g: v * 0.06 });
};
const bubble: Inst = (k, o, t, f, _d, v) => { k.tone(o, t, { f, f2: f * 1.7, ft: 0.05, dur: 0.07, g: v, env: 1 }); };
const whale: Inst = (k, o, t, f, d, v, x) => { k.tone(o, t, { f, f2: x || f * 0.94, dur: d, g: v, env: 2, a: Math.min(0.5, d * 0.3), rel: Math.min(0.7, d * 0.4), vib: 3, vibD: f * 0.01 }); };
const brush: Inst = (k, o, t, _f, _d, v) => { k.noise(o, t, { pink: true, dur: 0.13, g: v * 2, env: 1, bp: 2400, q: 0.8 }); };
const seqBass: Inst = (k, o, t, f, d, v) => {
  k.tone(o, t, { w: 'sawtooth', f, dur: d, g: v * 0.55, a: 0.003, hold: d * 0.45, lp: Math.min(5000, f * 9), lp2: f * 1.6, q: 3 });
  k.tone(o, t, { w: 'square', f: f * 0.5, dur: d, g: v * 0.3, a: 0.003, hold: d * 0.45, lp: 400 });
};
const steam: Inst = (k, o, t, _f, _d, v) => { k.noise(o, t, { dur: 0.035, g: v, hp: 6000, a: 0.001 }); };
const clank: Inst = (k, o, t, f, _d, v) => { k.fm(o, t, { f, ratio: 2.76, idx: 3, idx2: 0.1, it: 0.12, dur: 0.24, g: v * 0.5, a: 0.001 }); k.noise(o, t, { dur: 0.012, g: v * 0.3, hp: 3000 }); };
const power: Inst = (k, o, t, f, d, v) => { k.tone(o, t, { w: 'sawtooth', f, dur: d, g: v, env: 2, a: 0.25, rel: 0.3, lp: 420, lp2: 900, q: 2 }); };
const sqLead: Inst = (k, o, t, f, d, v) => {
  k.tone(o, t, { w: 'square', f, dur: d, g: v * 0.4, env: 2, a: 0.005, rel: 0.04, lp: 2400 });
  k.tone(o, t, { w: 'sawtooth', f, det: 9, dur: d, g: v * 0.25, env: 2, a: 0.005, rel: 0.04, lp: 2400 });
};
const hiss: Inst = (k, o, t, _f, d, v) => { k.noise(o, t, { dur: d, g: v, env: 1, hp: 2500, hp2: 6500 }); };
const siren: Inst = (k, o, t, f, d, v, x) => { k.tone(o, t, { w: 'sawtooth', f, f2: x || f * 1.06, dur: d, g: v, env: 2, a: 0.05, rel: 0.1, lp: 1700, q: 2 }); };
const choir: Inst = (k, o, t, f, d, v) => {
  const a = Math.min(1.1, d * 0.35), rel = Math.min(1.5, d * 0.4);
  k.tone(o, t, { w: 'sawtooth', f, det: -6, dur: d, g: v * 1.1, env: 2, a, rel, bp: 640, q: 2.4 });
  k.tone(o, t, { w: 'sawtooth', f, det: 6, dur: d, g: v * 0.9, env: 2, a, rel, bp: 1120, q: 3.4 });
  k.tone(o, t, { f, dur: d, g: v * 0.12, env: 2, a, rel });
};
const strings: Inst = (k, o, t, f, d, v) => {
  for (const det of [-8, 8]) k.tone(o, t, { w: 'sawtooth', f, det, dur: d, g: v * 0.4, env: 2, a: 0.07, rel: Math.min(0.2, d * 0.4), lp: 3200, trem: 11, tremD: 0.55 });
};
const brass: Inst = (k, o, t, f, d, v) => {
  for (const det of [0, 11]) k.tone(o, t, { w: 'sawtooth', f, det, dur: Math.max(0.25, d), g: v * 0.4, a: 0.012, hold: Math.max(0.05, d * 0.5), lp: 500, lp2: 2800, fs: 0.07, q: 1 });
};

// ---------------------------------------------------------------- tracks

interface Note { at: number; layer: number; pan: number; inst: Inst; f: number; dur: number; v: number; x: number; }

interface TrackDef {
  key: string; bpm: number; beats: number; steps: number; swing?: number;
  scale: number[]; root: number; shift: number[];
  rev: number; delay?: { steps: number; fb: number; mix: number; lp: number }; lp?: number;
  gain: number;
  setup(tr: Track, R: Rand): void;
  bar(tr: Track, bar: number, R: Rand): void;
}

/** a short melodic idea: [step, scale degree relative to the chord, length in steps] */
function motif(R: Rand, steps: number, grid: number[], count: number, lo: number, hi: number, start: number[]): number[][] {
  const on = shuffled(R, grid).slice(0, count).sort((a, b) => a - b);
  let d = pick(R, start);
  const out: number[][] = [];
  for (let i = 0; i < on.length; i++) {
    out.push([on[i], d, (on[i + 1] ?? steps) - on[i]]);
    const r = R();
    d += r < 0.36 ? 1 : r < 0.7 ? -1 : r < 0.83 ? 2 : r < 0.94 ? -2 : R() < 0.5 ? 4 : -3;
    d = Math.max(lo, Math.min(hi, d));
  }
  const last = out[out.length - 1];
  last[1] = [0, 2, 4, 7].reduce((b, c) => (Math.abs(c - last[1]) < Math.abs(b - last[1]) ? c : b), 0);
  return out;
}

export class Track {
  out: GainNode;
  private layerG: GainNode[] = [];
  private pans: AudioNode[][] = [];
  private lt = [1, 0, 0]; private offAt = [0, 0, 0];
  notes: Note[] = []; private ni = 0;
  bar = -1; barT = 0; barLen: number; stepLen: number;
  started = false; active = false; idleAt = 0; startAt = 0;
  root: number;
  /** seeded choices made once for the run */
  s: Record<string, any> = {};
  private R: Rand;

  constructor(private kit: Kit, public def: TrackDef, private seed: number, dest: AudioNode, revIn: AudioNode) {
    const c = kit.ctx;
    this.barLen = (60 / def.bpm) * def.beats; this.stepLen = this.barLen / def.steps;
    this.R = rng(seed ^ hash(def.key));
    this.root = def.root + pick(this.R, def.shift);
    this.out = c.createGain(); this.out.gain.value = 0;
    const pre = c.createGain();
    let tail: AudioNode = pre;
    if (def.lp) {
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = def.lp; f.Q.value = 0.6;
      const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 0.09; lg.gain.value = def.lp * 0.36; l.connect(lg); lg.connect(f.frequency); l.start();
      pre.connect(f); tail = f;
    }
    tail.connect(this.out);
    if (def.delay) {
      const send = c.createGain(), dl = c.createDelay(2), lp = c.createBiquadFilter(), fb = c.createGain();
      send.gain.value = def.delay.mix; dl.delayTime.value = def.delay.steps * this.stepLen; lp.type = 'lowpass'; lp.frequency.value = def.delay.lp; fb.gain.value = def.delay.fb;
      tail.connect(send); send.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl); lp.connect(this.out);
    }
    if (def.rev > 0) { const rs = c.createGain(); rs.gain.value = def.rev; this.out.connect(rs); rs.connect(revIn); }
    this.out.connect(dest);
    for (let i = 0; i < 3; i++) {
      const g = c.createGain(); g.gain.value = i === 0 ? 1 : 0; g.connect(pre); this.layerG.push(g);
      const row: AudioNode[] = [];
      for (const p of [-0.5, 0, 0.5]) { const pn = c.createStereoPanner(); pn.pan.value = p; pn.connect(g); row.push(pn); }
      this.pans.push(row);
    }
    def.setup(this, this.R);
  }

  /** scale degree (0 = tonic) to MIDI, any octave */
  deg(d: number, oct = 0): number {
    const sc = this.def.scale, n = sc.length, o = Math.floor(d / n);
    return this.root + sc[((d % n) + n) % n] + 12 * (o + oct);
  }
  /** write a note into the bar being composed */
  n(inst: Inst, step: number, durSteps: number, midi: number, v: number, layer = 0, pan = 0, x = 0): void {
    const whole = Math.floor(step), sw = this.def.swing && whole % 2 === 1 ? this.def.swing : 0;
    this.notes.push({ at: (step + sw) * this.stepLen, layer, pan, inst, f: midi > 0 ? mtof(midi) : 0, dur: durSteps * this.stepLen, v, x });
  }

  private compose(): void {
    this.notes.length = 0; this.ni = 0;
    this.def.bar(this, this.bar, rng((this.seed ^ hash(this.def.key)) + Math.imul(this.bar + 1, 7919)));
    this.notes.sort((a, b) => a.at - b.at);
  }

  setLayers(fight: number, now: number): void {
    const want = [1, fight >= 1 ? 1 : 0, fight >= 2 ? 1 : 0];
    for (let i = 1; i < 3; i++) {
      if (want[i] === this.lt[i]) continue;
      this.lt[i] = want[i];
      const g = this.layerG[i].gain;
      g.cancelScheduledValues(now); g.setTargetAtTime(want[i], now, want[i] ? 0.22 : 0.9);
      if (!want[i]) this.offAt[i] = now + 3.6;
    }
  }

  fade(to: number, now: number, tc: number, delay = 0): void {
    const g = this.out.gain;
    g.cancelScheduledValues(now); g.setTargetAtTime(to * this.def.gain, now + delay, tc);
    if (to > 0) { if (!this.active && now >= this.idleAt) this.started = false; this.active = true; this.startAt = now + delay; }
    else { this.active = false; this.idleAt = now + delay + tc * 6; }
  }
  live(now: number): boolean { return this.active || now < this.idleAt; }

  schedule(now: number, until: number): void {
    if (!this.started) {
      if (until < this.startAt) return;
      this.barT = Math.max(now + 0.06, this.startAt); this.bar++; this.compose(); this.started = true;
    } else if (this.barT + this.barLen * 2 < now) { this.barT = now + 0.06; this.bar++; this.compose(); } // fell far behind (a stalled tab): pick up from here
    for (;;) {
      while (this.ni < this.notes.length) {
        const nt = this.notes[this.ni], t = this.barT + nt.at;
        if (t > until) return;
        this.ni++;
        if (t < now - 0.03) continue; // too late to play: dropping it beats a pile-up
        if (this.lt[nt.layer] === 0 && t > this.offAt[nt.layer]) continue;
        nt.inst(this.kit, this.pans[nt.layer][nt.pan < -0.2 ? 0 : nt.pan > 0.2 ? 2 : 1], Math.max(t, now), nt.f, nt.dur, nt.v, nt.x);
      }
      if (this.barT + this.barLen > until) return;
      this.barT += this.barLen; this.bar++; this.compose();
    }
  }
}

// ---------------------------------------------------------------- the pieces

const DORIAN = [0, 2, 3, 5, 7, 9, 10], LYDIAN = [0, 2, 4, 6, 7, 9, 11], PHRYGIAN = [0, 1, 3, 5, 7, 8, 10], MIXO = [0, 2, 4, 5, 7, 9, 10], AEOLIAN = [0, 2, 3, 5, 7, 8, 10], PHRYG_DOM = [0, 1, 4, 5, 7, 8, 10];

/** Mossgrave: springy. Swung kalimba figures that bounce up an octave, woody bass, soft shaker. */
const MOSS: TrackDef = {
  key: 'moss', bpm: 96, beats: 4, steps: 16, swing: 0.3, scale: DORIAN, root: 50, shift: [0, 2, -2], rev: 0.22, delay: { steps: 3, fb: 0.25, mix: 0.16, lp: 2600 }, gain: 1.1,
  setup(tr, R) {
    tr.s.prog = pick(R, [[0, 3, 0, 4], [0, 6, 3, 0], [0, 2, 3, 4], [0, 3, 6, 4]]);
    tr.s.a = motif(R, 16, [0, 2, 3, 6, 8, 10, 11, 14], 5, -1, 8, [0, 2, 4]);
    tr.s.b = motif(R, 16, [0, 3, 4, 6, 8, 11, 12, 14], 6, 0, 9, [4, 2, 7]);
    tr.s.toms = shuffled(R, [0, 3, 6, 7, 10, 11, 13, 14, 15]).slice(0, 6);
  },
  bar(tr, bar, R) {
    const c = tr.s.prog[bar % 4];
    for (const [i, p] of [[0, -1], [2, 0], [4, 1]]) tr.n(padWarm, 0, 17, tr.deg(c + i, 1), 0.24, 0, p);
    tr.n(marimba, 0, 3, tr.deg(c, -1), 0.32);
    tr.n(marimba, 10, 2, tr.deg(c + 4, -1), 0.25);
    if (R() < 0.35) tr.n(marimba, 14, 2, tr.deg(c + 2, -1), 0.28);
    const m: number[][] = bar % 4 === 2 ? tr.s.b : tr.s.a;
    m.forEach(([s, d, l], i) => {
      if (bar % 4 === 3 && i === m.length - 1 && R() < 0.6) return; // leave a breath before the phrase turns round
      tr.n(kalimba, s, l, tr.deg(c + d, 1), 0.34, 0, i % 2 ? 0.5 : -0.5);
      if (l >= 2) tr.n(kalimba, s + 1, 1, tr.deg(c + d, 2), 0.17, 0, i % 2 ? -0.5 : 0.5); // the bounce: the same note an octave up, softer
    });
    for (const s of [2, 6, 10, 14]) tr.n(shaker, s, 1, 0, 0.13, 0, 0.5);
    // skirmish: woodblock and a light kick
    for (let s = 0; s < 16; s += 2) tr.n(wood, s, 1, s % 8 === 4 ? 79 : 84, s % 4 === 0 ? 0.3 : 0.18, 1, -0.5);
    tr.n(kick, 0, 1, 0, 0.5, 1); tr.n(kick, 8, 1, 0, 0.42, 1); tr.n(kick, 11, 1, 0, 0.28, 1);
    tr.n(rim, 4, 1, 0, 0.4, 1, 0.5); tr.n(rim, 12, 1, 0, 0.4, 1, 0.5);
    // boss: toms, the bass in octaves, a stab on the turn
    for (const s of tr.s.toms as number[]) tr.n(tom, s, 1, tr.deg(c + (s % 3) * 2, -1), s % 4 === 3 ? 0.42 : 0.3, 2, s % 2 ? 0.5 : -0.5);
    for (let s = 0; s < 16; s += 2) tr.n(seqBass, s, 1.5, tr.deg(c, s % 4 === 2 ? 0 : -1), 0.34, 2);
    for (const i of [0, 2, 4]) tr.n(stab, 0, 3, tr.deg(c + i, 0), 0.26, 2);
    tr.n(snare, 4, 1, 0, 0.4, 2); tr.n(snare, 12, 1, 0, 0.45, 2);
  },
};

/** Skyvault: weightless. Slow glass bells climbing wide intervals, a high airy pad, almost no bass. */
const SKY: TrackDef = {
  key: 'sky', bpm: 66, beats: 4, steps: 16, scale: LYDIAN, root: 53, shift: [0, 2, -1], rev: 0.6, delay: { steps: 6, fb: 0.45, mix: 0.3, lp: 3800 }, gain: 1.0,
  setup(tr, R) {
    tr.s.prog = pick(R, [[0, 1, 0, 4], [0, 4, 1, 0], [0, 2, 1, 4], [0, 1, 4, 1]]);
    tr.s.on = pick(R, [[0, 6, 11], [0, 5, 10], [2, 7, 12], [0, 7, 13]]);
    tr.s.climb = pick(R, [[0, 4, 9], [0, 7, 11], [2, 7, 9], [4, 8, 14]]);
  },
  bar(tr, bar, R) {
    const c = tr.s.prog[bar % 4];
    for (const [i, o, p] of [[0, 1, -1], [4, 1, 1], [2, 2, 0], [8, 1, 0]]) tr.n(padAir, 0, 20, tr.deg(c + i, o), 0.14, 0, p);
    const on: number[] = tr.s.on, climb: number[] = tr.s.climb;
    for (let i = 0; i < 3; i++) {
      if (bar % 4 === 3 && i === 2) continue;
      tr.n(bellGlass, on[i], 12, tr.deg(c + climb[(i + (bar % 2)) % 3], 1 + (i === 2 ? 1 : 0)), 0.3 - i * 0.05, 0, i === 1 ? 0.5 : i === 2 ? 0 : -0.5);
    }
    if (bar % 4 === 0) tr.n(sub, 0, 16, tr.deg(c, 0), 0.1);
    if (R() < 0.4) tr.n(bellGlass, 3 + Math.floor(R() * 10), 8, tr.deg(c + pick(R, [4, 7, 8, 11]), 3), 0.07, 0, R() < 0.5 ? -0.5 : 0.5);
    // skirmish: a pulse you could lose in the air
    for (const s of [0, 4, 8, 12]) { tr.n(subPulse, s, 1, tr.deg(c, -1), 0.4, 1); tr.n(rim, s, 1, 0, 0.2, 1, -0.5); }
    for (const s of [2, 6, 10, 14]) tr.n(hat, s, 0.3, 0, 0.13, 1, 0.5);
    // boss: slow heavy kick, bells rolling underneath, a trembling fifth
    tr.n(kick, 0, 1, 0, 0.6, 2); tr.n(kick, 8, 1, 0, 0.5, 2); tr.n(snare, 12, 1, 0, 0.3, 2);
    for (let s = 0; s < 16; s += 2) tr.n(bellGlass, s, 2, tr.deg(c + [0, 4, 2, 4, 7, 4, 2, 4][s / 2], 0), 0.2, 2, s % 4 ? 0.5 : -0.5);
    tr.n(strings, 0, 16, tr.deg(c, -1), 0.22, 2); tr.n(strings, 0, 16, tr.deg(c + 4, -1), 0.17, 2);
  },
};

/** Umbral Deep: dark and close. A low beating drone, a slow thump, single notes with long silences, drips. Almost dry. */
const UMBRA: TrackDef = {
  key: 'umbra', bpm: 54, beats: 4, steps: 16, scale: PHRYGIAN, root: 40, shift: [0, 1, -2], rev: 0.05, gain: 1.4,
  setup(tr, R) {
    tr.s.last = pick(R, [0, 4]);
    tr.s.toms = shuffled(R, [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15]).slice(0, 7);
    tr.s.beat = pick(R, [[0, 3], [0, 5], [0, 3, 10]]);
  },
  bar(tr, bar, R) {
    tr.n(droneDark, 0, 18, tr.deg(0, 0), 0.3); tr.n(sub, 0, 17, tr.deg(0, -1), 0.035);
    if (bar % 4 === 0) tr.n(bellDark, 0, 14, tr.deg(0, 1), 0.13); // a toll, far off, at the head of each phrase
    if (bar % 4 === 3) tr.n(droneDark, 0, 16, tr.deg(1, 1), 0.07); // the flat second leans in every fourth bar
    else if (bar % 2 === 1) tr.n(droneDark, 0, 16, tr.deg(4, 0), 0.1);
    (tr.s.beat as number[]).forEach((s, i) => tr.n(thump, s, 1, 0, i === 0 ? 0.5 : 0.3));
    const count = pick(R, [0, 1, 1, 2, 2]);
    const spots = shuffled(R, [4, 6, 9, 11, 13]).slice(0, count).sort((a, b) => a - b);
    for (const s of spots) {
      // move by a semitone where the mode allows it, otherwise stay close
      const near: Record<number, number[]> = { 0: [1, 0, 6], 1: [0, 2], 2: [1, 4], 4: [5, 4, 2], 5: [4, 7], 6: [7, 5], 7: [8, 6, 5], 8: [7, 4] };
      const d = pick(R, near[tr.s.last as number] ?? [0, 4]);
      tr.s.last = d;
      tr.n(bottle, s, 6, tr.deg(d, 1), 0.3, 0, R() < 0.5 ? -0.5 : 0.5);
    }
    const drips = 1 + Math.floor(R() * 3);
    for (let i = 0; i < drips; i++) tr.n(drip, R() * 15.5, 1, tr.deg(Math.floor(R() * 7), 4), 0.07 + R() * 0.06, 0, R() < 0.5 ? -0.5 : 0.5);
    // skirmish: a muffled pulse and a dry clock
    for (const s of [0, 4, 8, 12]) tr.n(tom, s, 1, tr.deg(0, 1), 0.3, 1);
    for (let s = 2; s < 16; s += 2) if (s % 4) tr.n(tick, s, 1, 0, 0.2, 1, 0.5);
    // boss: a growl on the flat second, restless toms, a cluster
    tr.n(growl, 0, 16, tr.deg(1, 0), 0.18, 2);
    for (const s of tr.s.toms as number[]) tr.n(tom, s, 1, tr.deg(s % 2 ? 0 : 4, 1), s % 4 === 3 ? 0.28 : 0.19, 2, s % 2 ? 0.5 : -0.5);
    if (bar % 2 === 0) for (const d of [0, 1, 4]) tr.n(stab, 0, 3, tr.deg(d, 1), 0.16, 2);
    tr.n(kickSoft, 0, 1, 0, 0.5, 2); tr.n(kickSoft, 10, 1, 0, 0.36, 2);
  },
};

/** Gale Reach: carried along. A wind bed that never stops, quick flute runs in a rolling six-eight, an open strummed drone. */
const GALE: TrackDef = {
  key: 'gale', bpm: 112, beats: 2, steps: 12, scale: MIXO, root: 55, shift: [0, -2, 2], rev: 0.3, delay: { steps: 3, fb: 0.2, mix: 0.14, lp: 3200 }, gain: 0.8,
  setup(tr, R) {
    // (the beat is a dotted crotchet: a bar is two of them, six quavers, twelve steps)
    tr.s.prog = pick(R, [[0, 6, 3, 0], [0, 3, 6, 0], [0, 4, 3, 0], [0, 6, 0, 3]]);
    tr.s.shape = pick(R, [[1, 1, 1, 1, 1, -1, -1, 1, 1, 1], [1, 1, 2, -1, 1, 1, 1, -2, 1, 1], [1, 2, 1, -1, -1, 1, 1, 1, 2, -1], [2, 1, 1, 1, -2, 1, 1, -1, 1, 2]]);
    tr.s.from = pick(R, [0, 2, 4]);
    tr.s.wind = 700;
  },
  bar(tr, bar, R) {
    const c = tr.s.prog[(bar >> 1) % 4]; // (a chord lasts two bars: the tune hurries, the ground does not)
    const to = 320 + R() * 1100;
    tr.n(wind, 0, 13.5, 0, 0.3, 0, bar % 2 ? 0.5 : -0.5, to); tr.notes[tr.notes.length - 1].f = tr.s.wind; tr.s.wind = to;
    tr.n(wind, 0, 13.5, 0, 0.075, 0, bar % 2 ? -0.5 : 0.5, to * 3.1); tr.notes[tr.notes.length - 1].f = (tr.s.wind2 as number) || 2400; tr.s.wind2 = to * 3.1; // and its whistle, higher up
    tr.n(pluckLow, 0, 6, tr.deg(c, -1), 0.28, 0, -0.5); tr.n(pluckLow, 6, 6, tr.deg(c + 4, -1), 0.21, 0, 0.5);
    tr.n(padWarm, 0, 13, tr.deg(c, 0), 0.05); tr.n(padWarm, 0, 13, tr.deg(c + 4, 0), 0.045);
    // a four-bar breath: a gust of a run, the note it lands on, an answer from lower down, and three notes leaning into the next gust
    const ph = bar % 4;
    if (ph === 0) {
      let d = c + (tr.s.from as number) + (bar % 8 === 4 ? 2 : 0);
      const shape: number[] = tr.s.shape, n = 8 + Math.floor(R() * 3), s0 = 12 - n;
      for (let i = 0; i < n; i++) { tr.n(flute, s0 + i, 1.15, tr.deg(d, 1), 0.14 + (i / n) * 0.07, 0, i % 2 ? 0.5 : 0); d += shape[i % shape.length]; }
      tr.s.land = d;
    } else {
      const d = (tr.s.land as number) ?? c + 4;
      const chord = [c, c + 2, c + 4, c + 7, c + 9].reduce((b, x) => (Math.abs(x - d) < Math.abs(b - d) ? x : b), c + 4);
      if (ph === 1) tr.n(flute, 0, 10, tr.deg(chord, 1), 0.2);
      else if (ph === 2) tr.n(flute, 2, 8, tr.deg(chord - 2, 1), 0.15, 0, -0.5);
      else for (let i = 0; i < 3; i++) tr.n(flute, 9 + i, 1.1, tr.deg(c + (tr.s.from as number) - 3 + i, 1), 0.12 + i * 0.02);
    }
    // skirmish: frame drum in six-eight
    tr.n(frameLo, 0, 1, 0, 0.6, 1); tr.n(frameLo, 6, 1, 0, 0.5, 1);
    tr.n(frameTap, 4, 1, 0, 0.42, 1, 0.5); tr.n(frameTap, 10, 1, 0, 0.46, 1, 0.5); tr.n(frameTap, 8, 1, 0, 0.26, 1, 0.5);
    for (let s = 0; s < 12; s++) tr.n(shaker, s, 1, 0, s % 2 ? 0.09 : 0.16, 1, -0.5);
    // boss: a driving pedal, a crack on the second beat, a whistle overhead
    for (let s = 0; s < 12; s += 2) tr.n(seqBass, s, 1.6, tr.deg(s % 6 === 4 ? c + 6 : c, -1), 0.36, 2);
    tr.n(snare, 6, 1, 0, 0.5, 2); tr.n(kick, 0, 1, 0, 0.6, 2); tr.n(kick, 9, 1, 0, 0.4, 2);
    tr.n(strings, 0, 12, tr.deg(c + 4, 2), 0.11, 2);
  },
};

/** Sunken Archive: under water. Everything behind a slow low-pass, wavering keys in a swaying twelve-eight, swells from below, bubbles. */
const SUNKEN: TrackDef = {
  key: 'sunken', bpm: 72, beats: 4, steps: 12, scale: AEOLIAN, root: 48, shift: [0, 1, 3], rev: 0.5, delay: { steps: 2, fb: 0.45, mix: 0.3, lp: 900 }, lp: 1250, gain: 1.3,
  setup(tr, R) {
    tr.s.prog = pick(R, [[0, 5, 3, 4], [0, 3, 5, 4], [0, 5, 2, 6], [0, 2, 5, 3]]);
    tr.s.on = pick(R, [[0, 2, 4, 6], [0, 3, 6, 9], [0, 2, 5, 8], [1, 3, 6, 8]]);
    tr.s.order = pick(R, [[0, 4, 7, 8], [0, 2, 4, 8], [4, 7, 8, 9], [0, 4, 8, 11]]);
  },
  bar(tr, bar, R) {
    const c = tr.s.prog[bar % 4];
    for (const [i, o, p] of [[0, 0, -1], [2, 1, 1], [4, 0, 0]]) tr.n(padSway, 0, 14, tr.deg(c + i, o), 0.15, 0, p, 1.2); // (swelling once a beat: the sway of the water)
    const on: number[] = tr.s.on, order: number[] = tr.s.order;
    for (let i = 0; i < 4; i++) { if (bar % 4 === 3 && i === 3) continue; tr.n(epiano, on[i], 6, tr.deg(c + order[i], 1), 0.34 - i * 0.02, 0, i % 2 ? 0.5 : -0.5); }
    tr.n(sub, 0, 10, tr.deg(c, -1), 0.13);
    const clusters = 1 + Math.floor(R() * 2);
    for (let q = 0; q < clusters; q++) {
      const s = R() * 10, n = 2 + Math.floor(R() * 3), p = R() < 0.5 ? -0.5 : 0.5;
      for (let i = 0; i < n; i++) tr.n(bubble, s + i * (0.25 + R() * 0.12), 1, 84 + Math.floor(R() * 14), 0.05, 0, p);
    }
    // skirmish: a kick heard through water, something brushing past
    tr.n(kickSoft, 0, 1, 0, 0.6, 1); tr.n(kickSoft, 6, 1, 0, 0.5, 1);
    for (let s = 0; s < 12; s++) tr.n(brush, s, 1, 0, s % 3 === 0 ? 0.09 : 0.045, 1, 0.5);
    // boss: a bell tolling, the bass pacing in threes, something large gliding by
    tr.n(bellDark, 0, 12, tr.deg(0, -1), 0.24, 2);
    for (const s of [0, 2, 3, 5, 6, 8, 9, 11]) tr.n(seqBass, s, 1.3, tr.deg(s % 3 === 2 ? c + 4 : c, -1), 0.27, 2);
    if (bar % 2 === 1) tr.n(whale, 6, 6, tr.deg(c + 4, 1), 0.14, 2, -0.5, mtof(tr.deg(c + 3, 1)));
    tr.n(snare, 9, 1, 0, 0.22, 2);
  },
};

/** Cinder Foundry: the belt never stops. A sequenced bass and steam hats even at rest, anvils, square riffs. */
const FORGE: TrackDef = {
  key: 'forge', bpm: 126, beats: 4, steps: 16, scale: AEOLIAN, root: 45, shift: [0, -2, 1], rev: 0.14, delay: { steps: 3, fb: 0.3, mix: 0.12, lp: 2200 }, gain: 0.95,
  setup(tr, R) {
    tr.s.prog = pick(R, [[0, 0, 5, 6], [0, 0, 3, 4], [0, 5, 0, 6], [0, 0, 6, 5]]);
    tr.s.riff = pick(R, [[0, 0, 12, 0, 10, 0, 6, 7], [0, 12, 0, 10, 0, 7, 6, 3], [0, 0, 3, 0, 5, 6, 7, 10], [0, 7, 0, 6, 0, 5, 3, 0]]);
    // a two-bar call in the blues hexatonic, mostly off the beat
    const hex = [0, 3, 5, 6, 7, 10, 12, 15];
    const on = shuffled(R, [1, 3, 6, 7, 9, 11, 14, 17, 19, 22, 23, 25, 27, 30]).slice(0, 8).sort((a, b) => a - b);
    let i = pick(R, [2, 4, 6]);
    tr.s.call = on.map(s => { const n = [s, hex[i]]; i = Math.max(0, Math.min(7, i + pick(R, [-2, -1, -1, 1, 1, 2]))); return n; });
    tr.s.clanks = shuffled(R, [2, 6, 7, 10, 11, 15]).slice(0, 3);
  },
  bar(tr, bar, R) {
    const c = tr.s.prog[bar % 4], riff: number[] = tr.s.riff;
    for (let i = 0; i < 8; i++) tr.n(seqBass, i * 2, 1.6, tr.deg(c, -1) + riff[i], i % 2 ? 0.23 : 0.3);
    for (let s = 0; s < 16; s++) tr.n(steam, s, 1, 0, [0.1, 0.035, 0.065, 0.035][s % 4], 0, 0.5);
    tr.n(clank, 4, 1, 62, 0.24, 0, -0.5); tr.n(clank, 14, 1, 67, 0.17, 0, -0.5);
    tr.n(power, 0, 16, tr.deg(c, 0), 0.12); tr.n(power, 0, 16, tr.deg(c + 4, 0), 0.1);
    if (bar % 2 === 1) for (const [s, semi] of tr.s.call as number[][]) { const st = s - 16 * (bar % 4 === 3 ? 1 : 0); if (st >= 0 && st < 16) tr.n(sqLead, st, 1.4, tr.deg(c, 2) + semi, 0.22, 0, 0.5); }
    if (bar % 2 === 0) tr.n(hiss, 12, 3.5, 0, 0.07, 0, -0.5);
    void R;
    // skirmish: four on the floor
    for (const s of [0, 4, 8, 12]) tr.n(kick, s, 1, 0, 0.5, 1);
    tr.n(snare, 4, 1, 0, 0.4, 1); tr.n(snare, 12, 1, 0, 0.42, 1); tr.n(snare, 15, 1, 0, 0.16, 1);
    for (const s of [2, 6, 10, 14]) tr.n(hat, s, 0.6, 0, 0.2, 1, 0.5);
    if (bar % 4 === 3) for (let i = 0; i < 4; i++) tr.n(tom, 12 + i, 1, 57 - i * 3, 0.22 + i * 0.04, 1, i % 2 ? 0.5 : -0.5); // a fill into the turn
    // boss: the belt doubles, more iron, a siren a semitone wide
    for (let s = 1; s < 16; s += 2) tr.n(seqBass, s, 0.9, tr.deg(c, 0) + riff[(s >> 1) % 8], 0.26, 2);
    for (const s of tr.s.clanks as number[]) tr.n(clank, s, 1, 74, 0.22, 2, 0.5);
    if (bar % 2 === 0) tr.n(siren, 0, 8, tr.deg(c + 4, 1), 0.14, 2, 0, mtof(tr.deg(c + 5, 1)));
    else tr.n(siren, 0, 8, tr.deg(c + 5, 1), 0.14, 2, 0, mtof(tr.deg(c + 4, 1)));
  },
};

/** Title: the way down. A slow descending figure on a dark bell, answered from below, over voices. */
const TITLE: TrackDef = {
  key: 'title', bpm: 60, beats: 4, steps: 16, scale: AEOLIAN, root: 47, shift: [0], rev: 0.55, delay: { steps: 6, fb: 0.35, mix: 0.2, lp: 2400 }, gain: 1.1,
  setup(tr, R) {
    tr.s.prog = pick(R, [[0, 5, 2, 6], [0, 5, 3, 6], [0, 2, 5, 6]]);
    tr.s.fall = pick(R, [[0, 3, 6, 10], [0, 4, 8, 11], [0, 3, 7, 10]]);
    tr.s.rise = pick(R, [[2, 6, 10], [3, 6, 11], [2, 7, 10]]);
  },
  bar(tr, bar, R) {
    const c = tr.s.prog[bar % 4];
    for (const [i, o, p] of [[0, 0, 0], [0, 1, -1], [2, 1, 1], [4, 1, 0]]) tr.n(choir, 0, 19, tr.deg(c + i, o), 0.11, 0, p);
    tr.n(sub, 0, 12, tr.deg(c, -1), 0.13); tr.n(sub, 8, 7, tr.deg(c + 4, -1), 0.07);
    if (bar % 2 === 0) (tr.s.fall as number[]).forEach((s, i) => tr.n(bellDark, s, 8, tr.deg(c + [4, 3, 2, 0][i], 1), 0.3 - i * 0.03, 0, i % 2 ? 0.5 : -0.5));
    else (tr.s.rise as number[]).forEach((s, i) => tr.n(bellDark, s, 8, tr.deg(c + [0, 2, 4][i], 0), 0.2, 0, i % 2 ? -0.5 : 0.5));
    tr.n(padAir, 0, 18, tr.deg(c + 4, 2), 0.11, 0, 1); tr.n(padAir, 0, 18, tr.deg(c + 7, 2), 0.08, 0, -1);
    for (const s of [5, 13]) if (R() < 0.75) tr.n(bellGlass, s + Math.floor(R() * 3), 6, tr.deg(c + pick(R, [4, 7, 9, 11]), 2 + (R() < 0.4 ? 1 : 0)), 0.12, 0, R() < 0.5 ? -0.5 : 0.5); // far lights
  },
};

/** The last boss: seven-eight, pounding, a mode with its teeth showing. */
const FINAL: TrackDef = {
  key: 'final', bpm: 138, beats: 3.5, steps: 14, scale: PHRYG_DOM, root: 50, shift: [0, -1, 2], rev: 0.25, delay: { steps: 4, fb: 0.2, mix: 0.1, lp: 2600 }, gain: 1.2,
  setup(tr, R) {
    tr.s.prog = pick(R, [[0, 0, 1, 0, 0, 0, 5, 1], [0, 0, 1, 0, 3, 3, 1, 0], [0, 1, 0, 0, 5, 5, 1, 0]]);
    tr.s.line = motif(R, 28, [0, 4, 8, 14, 18, 22, 24], 5, 0, 9, [4, 7, 2]);
  },
  bar(tr, bar, R) {
    const c = tr.s.prog[bar % 8];
    // two, two, three
    [0, 2, 4, 6, 8, 10, 12].forEach((s, i) => tr.n(seqBass, s, 1.5, tr.deg(i === 5 ? c + 1 : c, -1), s === 0 || s === 4 || s === 8 ? 0.42 : 0.3));
    tr.n(kick, 0, 1, 0, 0.62); tr.n(kick, 4, 1, 0, 0.5); tr.n(kick, 8, 1, 0, 0.56); if (bar % 2) tr.n(kick, 11, 1, 0, 0.36);
    tr.n(snare, 12, 1, 0, 0.42); tr.n(snare, 6, 1, 0, 0.16);
    for (let s = 0; s < 14; s += 2) tr.n(hat, s, 0.4, 0, 0.09, 0, 0.5);
    for (const s of [9, 11, 13]) tr.n(hat, s, 0.3, 0, 0.06, 0, 0.5);
    if (bar % 2 === 0) for (const i of [0, 2, 4]) tr.n(brass, 0, 3, tr.deg(c + i, 0), 0.36, 0, -0.5);
    else for (const i of [0, 2, 4]) tr.n(brass, 8, 2.5, tr.deg(c + i + (R() < 0.3 ? 1 : 0), 0), 0.31, 0, -0.5);
    for (const [s, d, l] of tr.s.line as number[][]) { const st = s - 14 * (bar % 2); if (st >= 0 && st < 14) tr.n(strings, st, Math.min(8, l + 1), tr.deg(c + d, 1), 0.22, 0, 0.5); }
    for (const [i, o] of [[0, 0], [4, 0], [2, 1]]) tr.n(choir, 0, 15, tr.deg(c + i, o), 0.1);
  },
};

const DEFS: Record<string, TrackDef> = { moss: MOSS, sky: SKY, umbra: UMBRA, gale: GALE, sunken: SUNKEN, forge: FORGE, title: TITLE, final: FINAL };
export const MUSIC_KEYS = Object.keys(DEFS);
/** what each piece is meant to be, for the sound check */
export const MUSIC_INFO: Record<string, { bpm: number; beats: number; steps: number }> = {};
for (const k of MUSIC_KEYS) MUSIC_INFO[k] = { bpm: DEFS[k].bpm, beats: DEFS[k].beats, steps: DEFS[k].steps };

// ---------------------------------------------------------------- the conductor

export interface MusicScene { mode: string; biome: string | null; fight: number; lowHealth: boolean; seed: number; }

export class Conductor {
  private tracks = new Map<string, Track>();
  private list: Track[] = []; // the same tracks, for walking every frame without an iterator
  private dying: { tr: Track; at: number }[] = [];
  private cur: Track | null = null;
  private seed = -1; private mode = ''; private low = false; private hb = 0;
  private revIn: GainNode; private sting: GainNode;

  constructor(private kit: Kit, private dest: AudioNode, private pulseOut: AudioNode) {
    const c = kit.ctx;
    // one shared room: decaying noise, darker toward the tail
    const len = Math.floor(c.sampleRate * 2.4), ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0;
      for (let i = 0; i < len; i++) { const k = i / len; lp += ((kit.rand() * 2 - 1) - lp) * (0.75 - 0.55 * k); d[i] = lp * Math.pow(1 - k, 2.6) * (i < 400 ? i / 400 : 1); }
    }
    const conv = c.createConvolver(); conv.normalize = true; conv.buffer = ir;
    const wet = c.createGain(); wet.gain.value = 0.55;
    this.revIn = c.createGain(); this.revIn.connect(conv); conv.connect(wet); wet.connect(dest);
    this.sting = c.createGain(); this.sting.connect(dest);
    const ss = c.createGain(); ss.gain.value = 0.35; this.sting.connect(ss); ss.connect(this.revIn);
  }

  private track(key: string): Track {
    let tr = this.tracks.get(key);
    if (!tr) { tr = new Track(this.kit, DEFS[key], key === 'title' ? 0 : this.seed, this.dest, this.revIn); this.tracks.set(key, tr); this.list.push(tr); } // (the title theme is the game's, not a seed's)
    return tr;
  }

  setScene(s: MusicScene, now: number): void {
    if (s.seed !== this.seed) {
      // a new run: new themes. Let the old ones fade and be forgotten.
      const title = this.tracks.get('title');
      for (const tr of this.tracks.values()) if (tr !== title) { tr.fade(0, now, 0.4); this.dying.push({ tr, at: now + 3 }); }
      this.tracks.clear(); this.list.length = 0; if (title) { this.tracks.set('title', title); this.list.push(title); }
      if (this.cur !== title) this.cur = null;
      this.seed = s.seed;
    }
    const prev = this.mode; this.mode = s.mode; this.low = s.lowHealth && s.mode === 'play';
    let key: string | null;
    if (s.mode === 'dead') key = null;
    else if (s.mode === 'title' || s.mode === 'won') key = 'title';
    else key = s.fight >= 3 ? 'final' : s.biome && DEFS[s.biome] ? s.biome : 'title';
    let delay = 0;
    if (s.mode === 'dead' && prev !== 'dead') this.death(now + 0.05);
    if (s.mode === 'won' && prev !== 'won') { this.victory(now + 0.05); delay = 4.2; }
    const want = key ? this.track(key) : null;
    if (want !== this.cur) {
      if (this.cur) this.cur.fade(0, now, s.mode === 'dead' || s.mode === 'won' ? 0.25 : 0.6);
      this.cur = want;
      if (want) want.fade(s.mode === 'won' ? 0.8 : 1, now, 0.5, delay);
    }
    if (this.cur) this.cur.setLayers(s.mode === 'title' || s.mode === 'won' ? 0 : s.fight, now);
  }

  /** write everything that sounds before `until` into the audio graph */
  schedule(now: number, until: number): void {
    for (let i = 0; i < this.list.length; i++) if (this.list[i].live(now)) this.list[i].schedule(now, until);
    for (let i = this.dying.length - 1; i >= 0; i--) if (now > this.dying[i].at) { this.dying[i].tr.out.disconnect(); this.dying.splice(i, 1); }
    // low health: a heartbeat under everything
    if (this.low) {
      if (this.hb < now) this.hb = now + 0.1;
      while (this.hb < until) {
        // (two beats, each a low body and a knock above it that small speakers can carry)
        const k = this.kit, o = this.pulseOut;
        k.tone(o, this.hb, { f: 84, f2: 50, ft: 0.09, dur: 0.17, g: 0.18, a: 0.004 }); k.tone(o, this.hb, { w: 'triangle', f: 230, f2: 135, ft: 0.07, dur: 0.13, g: 0.19, a: 0.003 });
        k.tone(o, this.hb + 0.21, { f: 74, f2: 46, ft: 0.09, dur: 0.15, g: 0.12, a: 0.004 }); k.tone(o, this.hb + 0.21, { w: 'triangle', f: 200, f2: 120, ft: 0.07, dur: 0.11, g: 0.13, a: 0.003 });
        k.noise(o, this.hb, { dur: 0.04, g: 0.11, lp: 650 }); k.noise(o, this.hb + 0.21, { dur: 0.035, g: 0.06, lp: 650 });
        this.hb += 0.98;
      }
    }
  }

  private death(t: number): void {
    const k = this.kit, o = this.sting, r = 50;
    [[0, r + 19], [0.36, r + 15], [0.74, r + 14], [1.2, r + 12]].forEach(([dt, m]) => bellDark(k, o, t + dt, mtof(m), 2.4, 0.42, 0));
    bellDark(k, o, t + 1.9, mtof(r - 12), 4, 0.6, 0);
    for (const m of [r, r + 3, r + 7]) choir(k, o, t + 0.2, mtof(m), 4.2, 0.1, 0);
    k.tone(o, t + 1.9, { f: 70, f2: 34, ft: 0.5, dur: 1.2, g: 0.6, a: 0.005 });
  }
  private victory(t: number): void {
    const k = this.kit, o = this.sting, r = 50;
    [0, 4, 7, 12, 16, 19].forEach((m, i) => { bellGlass(k, o, t + i * 0.115, mtof(r + 12 + m), 1.6, 0.34, 0); kalimba(k, o, t + i * 0.115, mtof(r + m), 0.4, 0.4, 0); });
    for (const m of [12, 16, 19, 26]) bellGlass(k, o, t + 0.82, mtof(r + 12 + m), 4, 0.3, 0);
    for (const m of [0, 7, 12, 16]) choir(k, o, t + 0.7, mtof(r + m), 4.4, 0.12, 0);
    sub(k, o, t + 0.8, mtof(r - 12), 3.6, 0.4, 0);
    for (let i = 0; i < 14; i++) bellGlass(k, o, t + 1 + i * 0.17 + k.rand() * 0.08, mtof(r + 36 + [0, 4, 7, 12, 14][Math.floor(k.rand() * 5)]), 1, 0.06, 0);
  }
}
