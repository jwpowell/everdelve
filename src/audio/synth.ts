// Synthesis primitives. Everything the game plays is built from three things: an oscillator, a noise
// source and an FM pair, each with an envelope and an optional filter. They work on any
// BaseAudioContext, so the same code runs live and in an offline render (tools/audiocheck.ts).
// No browser API is touched when this module loads.

export type Ctx = BaseAudioContext;

/** envelope shapes: 0 struck (fast attack, exponential decay), 1 swell (grows to the end, then cut), 2 held (attack, sustain, release) */
export type Env = 0 | 1 | 2;

export interface Shape {
  dur: number; // seconds, whole length
  g: number; // peak gain
  a?: number; // attack seconds
  hold?: number; // struck: seconds at peak before the decay
  rel?: number; // held: release seconds
  env?: Env;
}
export interface Filt {
  lp?: number; lp2?: number; hp?: number; hp2?: number; bp?: number; bp2?: number; q?: number;
  fs?: number; // filter sweep time (default: the whole length)
}
export interface ToneOpts extends Shape, Filt {
  w?: OscillatorType; f: number; f2?: number; ft?: number; // pitch glide to f2 over ft seconds
  det?: number; // cents
  vib?: number; vibD?: number; // vibrato rate (Hz) and depth (Hz)
  trem?: number; tremD?: number; // tremolo rate (Hz) and depth 0..1
}
export interface NoiseOpts extends Shape, Filt { pink?: boolean; trem?: number; tremD?: number; }
export interface FmOpts extends Shape, Filt {
  f: number; f2?: number; ft?: number; ratio: number; idx: number; idx2?: number; it?: number; // modulation index falls to idx2 over it seconds
  w?: OscillatorType; mw?: OscillatorType; det?: number; vib?: number; vibD?: number;
}

const MINV = 1e-4;

export class Kit {
  private white: AudioBuffer; private pinkB: AudioBuffer;
  private rs: number;
  /** when set, every source started is noted here, so its owner can stop it early */
  sink: AudioScheduledSourceNode[] | null = null;
  /** how far a struck sound falls over its length before it is closed off (0.002: a note dying away; 0.02: an effect that keeps its body) */
  floor = 0.002;
  /** where a swell starts, as a share of its peak */
  swell = 0.03;

  constructor(public ctx: Ctx, seed = 0x2f6e2b1) {
    this.rs = seed >>> 0 || 1;
    const n = Math.floor(ctx.sampleRate * 2);
    this.white = ctx.createBuffer(1, n, ctx.sampleRate);
    this.pinkB = ctx.createBuffer(1, n, ctx.sampleRate);
    const w = this.white.getChannelData(0), p = this.pinkB.getChannelData(0);
    // (Paul Kellet's economy pinking filter)
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) {
      const x = this.rand() * 2 - 1;
      w[i] = x;
      b0 = 0.99765 * b0 + x * 0.099046; b1 = 0.963 * b1 + x * 0.2965164; b2 = 0.57 * b2 + x * 1.0526913;
      p[i] = (b0 + b1 + b2 + x * 0.1848) * 0.22;
    }
    // make both loop without a click
    const fade = 512;
    for (let i = 0; i < fade; i++) { const k = i / fade; w[n - fade + i] = w[n - fade + i] * (1 - k) + w[i] * k; p[n - fade + i] = p[n - fade + i] * (1 - k) + p[i] * k; }
  }

  /** the sound of a room: decaying noise, darker toward the tail, for a ConvolverNode */
  room(seconds: number, steep: number): AudioBuffer {
    const c = this.ctx, len = Math.floor(c.sampleRate * seconds), ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0;
      for (let i = 0; i < len; i++) { const k = i / len; lp += ((this.rand() * 2 - 1) - lp) * (0.75 - 0.55 * k); d[i] = lp * Math.pow(1 - k, steep) * (i < 400 ? i / 400 : 1); }
    }
    return ir;
  }

  reseed(n: number): void { this.rs = (n >>> 0) || 1; }
  /** deterministic 0..1 (sound variation must not disturb anything else, and offline renders must repeat) */
  rand(): number {
    let x = this.rs; x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; this.rs = x || 1;
    return x / 4294967296;
  }
  /** a pitch factor within +-semis semitones */
  vary(semis: number): number { return Math.pow(2, ((this.rand() * 2 - 1) * semis) / 12); }

  private shape(g: AudioParam, t: number, o: Shape): void {
    const peak = Math.max(MINV, o.g), a = Math.max(0.001, o.a ?? 0.003), dur = Math.max(a + 0.004, o.dur);
    if (o.env === 1) {
      g.setValueAtTime(0, t); g.linearRampToValueAtTime(peak * this.swell, t + Math.min(0.008, dur * 0.1));
      g.exponentialRampToValueAtTime(peak, t + dur * 0.86);
      g.linearRampToValueAtTime(0, t + dur);
    } else if (o.env === 2) {
      const rel = Math.min(Math.max(0.005, o.rel ?? 0.03), dur - a);
      g.setValueAtTime(0, t);
      g.linearRampToValueAtTime(peak, t + a);
      g.setValueAtTime(peak, t + dur - rel);
      g.linearRampToValueAtTime(0, t + dur);
    } else {
      const hold = Math.min(o.hold ?? 0, Math.max(0, dur - a - 0.004));
      g.setValueAtTime(0, t);
      g.linearRampToValueAtTime(peak, t + a);
      if (hold > 0) g.setValueAtTime(peak, t + a + hold);
      g.exponentialRampToValueAtTime(peak * this.floor, t + dur);
      g.linearRampToValueAtTime(0, t + dur + 0.006);
    }
  }

  private filt(src: AudioNode, t: number, o: Filt, dur: number): AudioNode {
    const c = this.ctx, fs = o.fs ?? dur;
    let node = src;
    const add = (type: BiquadFilterType, f: number, f2: number | undefined, q: number) => {
      const b = c.createBiquadFilter();
      b.type = type; b.Q.value = q;
      b.frequency.setValueAtTime(Math.max(20, f), t);
      if (f2 !== undefined) b.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + fs);
      node.connect(b); node = b;
    };
    if (o.hp !== undefined) add('highpass', o.hp, o.hp2, o.bp === undefined && o.lp === undefined ? o.q ?? 0.7 : 0.7);
    if (o.bp !== undefined) add('bandpass', o.bp, o.bp2, o.q ?? 1);
    if (o.lp !== undefined) add('lowpass', o.lp, o.lp2, o.bp === undefined ? o.q ?? 0.7 : 0.7);
    return node;
  }

  private trem(src: AudioNode, t: number, end: number, rate: number, depth: number): AudioNode {
    const c = this.ctx, g = c.createGain(), l = c.createOscillator(), lg = c.createGain();
    g.gain.value = 1 - depth / 2; l.frequency.value = rate; lg.gain.value = depth / 2;
    l.connect(lg); lg.connect(g.gain); l.start(t); l.stop(end);
    if (this.sink) this.sink.push(l);
    src.connect(g);
    return g;
  }

  /** One oscillator. Returns the time it ends. */
  tone(out: AudioNode, t: number, o: ToneOpts): number {
    const c = this.ctx, osc = c.createOscillator(), g = c.createGain();
    const end = t + o.dur + 0.03;
    osc.type = o.w ?? 'sine';
    osc.frequency.setValueAtTime(Math.max(1, o.f), t);
    if (o.f2 !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f2), t + (o.ft ?? o.dur));
    if (o.det) osc.detune.value = o.det;
    if (o.vib) {
      const l = c.createOscillator(), lg = c.createGain();
      l.frequency.value = o.vib; lg.gain.value = o.vibD ?? o.f * 0.01;
      l.connect(lg); lg.connect(osc.frequency); l.start(t); l.stop(end);
      if (this.sink) this.sink.push(l);
    }
    if (this.sink) this.sink.push(osc);
    let node = this.filt(osc, t, o, o.dur);
    if (o.trem) node = this.trem(node, t, end, o.trem, o.tremD ?? 0.6);
    this.shape(g.gain, t, o);
    node.connect(g); g.connect(out);
    osc.start(t); osc.stop(end);
    return end;
  }

  /** Filtered noise. */
  noise(out: AudioNode, t: number, o: NoiseOpts): number {
    const c = this.ctx, src = c.createBufferSource(), g = c.createGain();
    const end = t + o.dur + 0.03;
    src.buffer = o.pink ? this.pinkB : this.white; src.loop = true;
    if (this.sink) this.sink.push(src);
    let node = this.filt(src, t, o, o.dur);
    if (o.trem) node = this.trem(node, t, end, o.trem, o.tremD ?? 0.6);
    this.shape(g.gain, t, o);
    node.connect(g); g.connect(out);
    src.start(t, this.rand() * 1.6); src.stop(end);
    return end;
  }

  /** A carrier and one modulator: bells, metal, growls. */
  fm(out: AudioNode, t: number, o: FmOpts): number {
    const c = this.ctx, car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), g = c.createGain();
    const end = t + o.dur + 0.03;
    car.type = o.w ?? 'sine'; mod.type = o.mw ?? 'sine';
    const f = Math.max(1, o.f), mf = f * o.ratio;
    car.frequency.setValueAtTime(f, t); mod.frequency.setValueAtTime(mf, t);
    if (o.f2 !== undefined) {
      const f2 = Math.max(1, o.f2), ft = t + (o.ft ?? o.dur);
      car.frequency.exponentialRampToValueAtTime(f2, ft); mod.frequency.exponentialRampToValueAtTime(f2 * o.ratio, ft);
    }
    if (o.det) car.detune.value = o.det;
    if (o.vib) {
      const l = c.createOscillator(), lg = c.createGain();
      l.frequency.value = o.vib; lg.gain.value = o.vibD ?? f * 0.01;
      l.connect(lg); lg.connect(car.frequency); l.start(t); l.stop(end);
      if (this.sink) this.sink.push(l);
    }
    if (this.sink) this.sink.push(car, mod);
    mg.gain.setValueAtTime(Math.max(MINV, o.idx * mf), t);
    mg.gain.exponentialRampToValueAtTime(Math.max(MINV, (o.idx2 ?? 0.02) * mf), t + (o.it ?? o.dur));
    mod.connect(mg); mg.connect(car.frequency);
    const node = this.filt(car, t, o, o.dur);
    this.shape(g.gain, t, o);
    node.connect(g); g.connect(out);
    car.start(t); mod.start(t); car.stop(end); mod.stop(end);
    return end;
  }
}

export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
