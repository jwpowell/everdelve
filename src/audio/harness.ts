// Browser side of tools/audiocheck.ts: renders the engine's sounds in an OfflineAudioContext and
// measures them. Not part of the game (nothing imports it but the tool's page bundle).
import { AudioEngine, AudioScene, UiSound } from './audio';
import type { GEvent } from '../sim/run';
import { MUSIC_INFO } from './music';

const SR = 44100;
const LX = 1000, LY = 500;

// ---------------------------------------------------------------- what to render

export interface SfxCase { name: string; cls: string; dur: number; group?: string; run: (e: AudioEngine) => void; }
const ev = (k: string, a?: number, b?: number, s?: string, dx = 0, dy = 0): GEvent => ({ k, x: LX + dx, y: LY + dy, a, b, s });
const one = (name: string, cls: string, dur: number, k: string, a?: number, b?: number, s?: string, group?: string): SfxCase => ({ name, cls, dur, group, run: e => { e.at(0.02); e.events([ev(k, a, b, s)], LX, LY); } });

export function sfxCases(): SfxCase[] {
  const c: SfxCase[] = [];
  for (const [k, a] of [['land', 5], ['jump', 0], ['coilJump', 0], ['skyhop', 0], ['dash', 1], ['blink', 0], ['kick', 0], ['cling', 0], ['slide', 0], ['surge', 0], ['coilReady', 0], ['slamStart', 0], ['pogo', 0], ['bounce', 0], ['ram', 0], ['bonk', 0],
    ['tether', 0], ['tetherMiss', 0], ['tetherEnd', 0], ['flip', 0], ['unflip', 0], ['deny', 0], ['burrow', 0], ['emerge', 0], ['swim', 0]] as [string, number][]) c.push(one(k, 'move', 1, k, a));
  c.push(one('land-soft', 'move', 1, 'land', 2));
  c.push(one('slamLand', 'big', 1, 'slamLand'));
  c.push(one('plate-0', 'world', 1.2, 'plate', 0), one('plate-1', 'world', 1.2, 'plate', 1), one('break-brittle', 'world', 1, 'break', 5), one('break-cracked', 'world', 1, 'break', 6), one('mist', 'world', 1, 'mist'), one('room', 'quiet', 1, 'room', 3));
  for (const s of ['weapon', 'mod', 'maxhp', 'heal', 'core']) c.push(one('pickup-' + s, 'reward', 2, 'pickup', 0, 0, s));
  for (const a of [0, 4, 7, 9, 12]) c.push(one('ability-' + a, 'reward', 3, 'ability', a));
  c.push(one('heal', 'reward', 1, 'heal'), one('hurt', 'big', 1, 'hurt', 1), one('death', 'big', 2.2, 'death'), one('victory', 'reward', 2, 'victory'));
  c.push(one('lock-arena', 'world', 1.5, 'lock', 0), one('lock-boss', 'big', 2.2, 'lock', 1), one('cleared-arena', 'reward', 2, 'cleared', 0), one('cleared-boss', 'reward', 2.6, 'cleared', 1), one('unseal', 'big', 2.5, 'unseal'), one('spawn', 'foe', 1, 'spawn', 3), one('wake', 'quiet', 1, 'wake', 3));
  for (let w = 0; w < 8; w++) if (w !== 2) c.push(one('shoot-' + ['needle', 'fanfare', 'lumen', 'clod', 'pike', 'wisp', 'burr', 'saw'][w], 'gun', 1, 'shoot', w, 0, undefined, 'shoot'));
  c.push(one('shoot-needle-echo', 'amb', 1, 'shoot', 0, 1), one('shoot-lumen-echo', 'amb', 1, 'shoot', 2, 1));
  c.push({ name: 'beam-lumen', cls: 'gun', dur: 1.6, run: e => { for (let f = 0; f < 80; f++) { e.at(0.02 + f / 60); if (f < 54 && f % 3 === 0) e.events([ev('beam', 2)], LX, LY); e.tick(); } } });
  c.push(one('spark', 'quiet', 0.6, 'spark', 0), one('ping', 'hit', 0.6, 'ping'), one('stick', 'hit', 0.6, 'stick'), one('blast-own', 'blast', 1.2, 'blast', 26, 0), one('blast-enemy', 'blast', 1.4, 'blast', 44, 1));
  c.push(one('foeHit-light', 'hit', 0.6, 'foeHit', 1.3), one('foeHit-heavy', 'hit', 0.6, 'foeHit', 7), one('tink', 'hit', 0.6, 'tink', 0), one('tink-armour', 'hit', 0.8, 'tink', 1));
  c.push(one('foeDie-small', 'foe', 1, 'foeDie', 3, 6), one('foeDie-big', 'foe', 1, 'foeDie', 3, 13), one('bossDie', 'big', 3.4, 'bossDie', 0, 24));
  c.push(one('wardHit', 'hit', 0.6, 'wardHit'), one('wardBreak', 'foe', 1, 'wardBreak'), one('wardUp', 'tele', 1, 'wardUp'), one('armorBreak', 'big', 1.6, 'armorBreak', 1), one('espark', 'quiet', 0.5, 'espark'));
  const W = ['', 'cannon', 'fan', 'mortar', 'beam', 'ring', 'lunge', 'drop', 'dart', 'stomp'];
  for (let a = 1; a <= 9; a++) c.push(one('windup-' + W[a], 'tele', 1.4, 'windup', a, 1, undefined, 'windup'));
  const S = ['over', 'through', 'under', 'above', 'floor'];
  for (let a = 0; a < 5; a++) c.push(one('sweepWarn-' + S[a], 'tele', 1.8, 'sweepWarn', a, 0, undefined, 'sweep'));
  for (let a = 1; a <= 7; a++) c.push(one('attack-' + W[a], 'foe', 1.2, 'attack', a, 1, undefined, 'attack'));
  c.push(one('dart', 'amb', 0.8, 'dart'), one('hop', 'amb', 0.6, 'hop'), one('thud', 'amb', 0.6, 'thud'), one('slam', 'big', 1.2, 'slam', 1), one('ramHit', 'hit', 0.8, 'ramHit'), one('bossPhase', 'big', 1.8, 'bossPhase', 1, 3), one('bossPhaseOn', 'tele', 1.6, 'bossPhaseOn', 1));
  for (const u of ['move', 'select', 'back', 'pause', 'resume', 'error', 'type', 'unlock'] as UiSound[]) c.push({ name: 'ui-' + u, cls: u === 'unlock' ? 'reward' : 'ui', dur: u === 'unlock' ? 2 : 0.8, run: e => { e.at(0.02); e.ui(u); } });
  return c;
}

export interface MusicCase { name: string; dur: number; scene: AudioScene; kind: string; biome: string; }
export const BIOME_KEYS = ['moss', 'sky', 'umbra', 'gale', 'sunken', 'forge'];
export function musicCases(): MusicCase[] {
  const c: MusicCase[] = [];
  const sc = (mode: AudioScene['mode'], biome: string | null, fight: 0 | 1 | 2 | 3, seed: number): AudioScene => ({ mode, biome, fight, lowHealth: false, seed });
  for (const b of BIOME_KEYS) {
    c.push({ name: b + '-calm', dur: 24, scene: sc('play', b, 0, 1111), kind: 'calm', biome: b });
    c.push({ name: b + '-fight', dur: 24, scene: sc('play', b, 1, 1111), kind: 'fight', biome: b });
    c.push({ name: b + '-boss', dur: 24, scene: sc('play', b, 2, 1111), kind: 'boss', biome: b });
    c.push({ name: b + '-calm-seed2', dur: 24, scene: sc('play', b, 0, 987654321), kind: 'calm2', biome: b });
    c.push({ name: b + '-calm-seed3', dur: 24, scene: sc('play', b, 0, 424242), kind: 'calm3', biome: b });
  }
  c.push({ name: 'final-boss', dur: 24, scene: sc('play', 'forge', 3, 1111), kind: 'final', biome: 'final' });
  c.push({ name: 'title', dur: 26, scene: sc('title', null, 0, 0), kind: 'title', biome: 'title' });
  c.push({ name: 'stinger-death', dur: 8, scene: sc('dead', 'moss', 0, 1111), kind: 'stinger', biome: '' });
  c.push({ name: 'stinger-victory', dur: 12, scene: sc('won', 'moss', 0, 1111), kind: 'stinger', biome: '' });
  c.push({ name: 'low-health', dur: 8, scene: { mode: 'play', biome: 'umbra', fight: 0, lowHealth: true, seed: 1111 }, kind: 'low', biome: '' });
  return c;
}

// ---------------------------------------------------------------- measuring

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const tr = re[i]; re[i] = re[j]; re[j] = tr; const ti = im[i]; im[i] = im[j]; im[j] = ti; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

export interface Stats {
  peak: number; rms: number; dc: number; tail: number; nan: boolean; clampFrac: number; start: number; end: number; // seconds of first/last sample above -60 dB
  centroid: number; left: number; right: number;
  sig: number[]; // the sound's outline, for telling family members apart (see below)
  bandAbs: number[]; // power in each of the six bands, dB re full scale: music, its mean; an effect, its loudest 12 ms
  bandFrames: number[]; // an effect only: the six band levels of every 3 ms step, in tenths of a dB
  // music only
  onsets?: number; tempo?: number; chroma?: number[]; bands?: number[]; minWin?: number; flat?: number; flux?: number; sway?: number; loud?: number;
}

const BAND_EDGES = [0, 120, 300, 800, 2000, 5000, 22050];

export const SFX_HOP_MS = (128 / SR) * 1000;
export function analyze(L: Float32Array, R: Float32Array, from: number, music: boolean): Stats {
  const n = L.length, i0 = Math.min(n - 1, Math.floor(from * SR));
  let peak = 0, sum = 0, sq = 0, nan = false, clamp = 0, first = -1, last = -1, sl = 0, sr = 0;
  const mono = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const l = L[i], r = R[i];
    if (l !== l || r !== r) nan = true;
    const m = (l + r) / 2; mono[i] = m;
    const a = Math.max(Math.abs(l), Math.abs(r));
    if (a > peak) peak = a;
    if (a >= 0.96) clamp++;
    if (a > 0.001) { if (first < 0) first = i; last = i; }
    if (i >= i0) { sum += m; sq += m * m; sl += l * l; sr += r * r; }
  }
  const cnt = Math.max(1, n - i0);
  let tl = 0; const tn = Math.min(n, Math.floor(SR * 0.1)); for (let i = n - tn; i < n; i++) tl += mono[i];
  const st: Stats = { peak, rms: Math.sqrt(sq / cnt), dc: sum / cnt, tail: Math.abs(tl / tn), nan, clampFrac: clamp / n, start: first < 0 ? -1 : first / SR, end: last < 0 ? -1 : last / SR, centroid: 0, left: Math.sqrt(sl / cnt), right: Math.sqrt(sr / cnt), sig: [], bandAbs: [], bandFrames: [] };
  // spectrum
  const N = music ? 4096 : 512, hop = music ? 1024 : 128, half = N / 2;
  const win = new Float64Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const re = new Float64Array(N), im = new Float64Array(N), mag = new Float64Array(half);
  let cNum = 0, cDen = 0, aDen = 0;
  // (A-weighting: how loud a level sounds depends on where in the spectrum it sits)
  const aw = new Float64Array(half);
  for (let b = 1; b < half; b++) { const f2 = ((b * SR) / N) ** 2; const ra = (12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2)); aw[b] = (ra * 1.2589) ** 2; }
  const chroma = new Float64Array(12), bands = new Float64Array(6), bandP = new Float64Array(6), flux: number[] = [], env: number[] = [];
  // (attacks are looked for in 24 bands a third of an octave or so wide: bin by bin, a noise bed would look like one long attack)
  const fb = new Float64Array(24), fbPrev = new Float64Array(24), fbOf = new Int8Array(half);
  for (let b = 1; b < half; b++) { const f = (b * SR) / N; fbOf[b] = f < 40 ? -1 : Math.min(23, Math.floor((Math.log2(f / 40) / Math.log2(16000 / 40)) * 24)); }
  let geo = 0, ari = 0, frames = 0;
  const a0 = music ? i0 : Math.max(0, first - N / 2); // (an effect's first window is centred on its first sample)
  const perFrame: number[] = [];
  const a1 = music ? n - N : Math.min(n - N, Math.max(a0 + 1, last - N / 2));
  for (let p = a0; p <= a1; p += hop) {
    for (let i = 0; i < N; i++) { re[i] = mono[p + i] * win[i]; im[i] = 0; }
    fft(re, im);
    let fl = 0, e = 0;
    fb.fill(0);
    const b0 = bandP[0], b1 = bandP[1], b2 = bandP[2], b3 = bandP[3], b4 = bandP[4], b5 = bandP[5];
    for (let b = 1; b < half; b++) {
      const m = Math.hypot(re[b], im[b]); mag[b] = m;
      const f = (b * SR) / N, pw = m * m;
      cNum += f * pw; cDen += pw; e += pw; aDen += pw * aw[b];
      bandP[f < 120 ? 0 : f < 300 ? 1 : f < 800 ? 2 : f < 2000 ? 3 : f < 5000 ? 4 : 5] += pw;
      if (music) {
        if (fbOf[b] >= 0) fb[fbOf[b]] += pw;
        if (f > 190 && f < 2100) chroma[((Math.round(12 * Math.log2(f / 440)) % 12) + 12 + 9) % 12] += pw;
        for (let q = 0; q < 6; q++) if (f >= BAND_EDGES[q] && f < BAND_EDGES[q + 1]) { bands[q] += pw; break; }
      }
    }
    if (music) {
      for (let q = 0; q < 24; q++) { const v = Math.log(1 + Math.sqrt(fb[q])); if (v > fbPrev[q]) fl += v - fbPrev[q]; fbPrev[q] = v; }
      flux.push(fl); env.push(Math.sqrt(e));
      let g = 0, ar = 0; for (let b = 4; b < half; b += 4) { g += Math.log(mag[b] * mag[b] + 1e-12); ar += mag[b] * mag[b] + 1e-12; }
      const cntB = (half - 4) / 4; geo += Math.exp(g / cntB) / (ar / cntB); ari++;
    }
    if (!music) perFrame.push(bandP[0] - b0, bandP[1] - b1, bandP[2] - b2, bandP[3] - b3, bandP[4] - b4, bandP[5] - b5);
    frames++;
  }
  st.centroid = cDen > 0 ? cNum / cDen : 0;
  const lvl = (p: number) => 10 * Math.log10((2 * p) / (N * N * 0.375) + 1e-12); // (0.375 N: the Hann window's energy)
  if (music) st.bandAbs = Array.from(bandP, p => lvl(p / Math.max(1, frames)));
  else for (let q = 0; q < 6; q++) {
    const v: number[] = []; for (let i = q; i < perFrame.length; i += 6) v.push(perFrame[i]);
    v.sort((x, y) => x - y);
    st.bandAbs.push(lvl(v.length ? v[v.length - 1] : 0));
  }
  if (!music) st.bandFrames = perFrame.map(p => Math.round(lvl(p) * 10));
  st.loud = cDen > 0 ? st.rms * Math.sqrt(aDen / cDen) : 0;
  // The outline of a sound: what a listener uses to tell two of a family apart. In absolute time (eight
  // 0.1 s slices: rhythm and length) and in the sound's own time (four quarters: its shape whatever its
  // length), each slice by loudness, brightness and how much of it is noise rather than tone; then its
  // length and how much of it sits in the bass. All scaled to 0..1.
  if (!music && first >= 0) {
    const slice = (p0: number, len: number): [number, number, number, number] => {
      let SN = 256; while (SN < len && SN < 4096) SN <<= 1;
      const sre = new Float64Array(SN), sim = new Float64Array(SN);
      let e = 0;
      for (let i = 0; i < SN; i++) { const x = i < len && p0 + i < n ? mono[p0 + i] : 0; sre[i] = x * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(2, Math.min(len, SN)))); sim[i] = 0; e += x * x; }
      fft(sre, sim);
      let num = 0, den = 0, g = 0, lowE = 0, cntB = 0;
      for (let b = 1; b < SN / 2; b++) { const pw = sre[b] * sre[b] + sim[b] * sim[b], f = (b * SR) / SN; num += f * pw; den += pw; if (f < 200) lowE += pw; if (f > 150 && f < 9000) { g += Math.log(pw + 1e-14); cntB++; } }
      let ar = 0; for (let b = 1; b < SN / 2; b++) { const f = (b * SR) / SN; if (f > 150 && f < 9000) ar += sre[b] * sre[b] + sim[b] * sim[b] + 1e-14; }
      const flat = cntB ? Math.exp(g / cntB) / (ar / cntB) : 0;
      return [Math.sqrt(e / Math.max(1, len)), den > 1e-10 ? Math.min(1, Math.log2(Math.max(60, num / den) / 60) / 7) : 0, Math.min(1, Math.max(0, 1 + Math.log10(flat + 1e-6) / 3)), den > 1e-10 ? lowE / den : 0];
    };
    const sig: number[] = [];
    const abs = Array.from({ length: 8 }, (_, s) => slice(first + Math.floor(s * 0.1 * SR), Math.floor(0.1 * SR)));
    const amx = Math.max(1e-9, ...abs.map(x => x[0]));
    for (const x of abs) sig.push(x[0] / amx);
    for (const x of abs) sig.push(x[0] / amx > 0.05 ? x[1] : 0);
    // (its own time runs from where it first comes within 30 dB of its peak to where it last is: a faint tail would move the quarters about)
    let f30 = first, l30 = last; for (let i = first; i <= last; i++) if (Math.abs(mono[i]) > peak * 0.03) { f30 = i; break; } for (let i = last; i >= first; i--) if (Math.abs(mono[i]) > peak * 0.03) { l30 = i; break; }
    const own = Math.max(Math.floor(0.02 * SR), l30 - f30), q = Math.floor(own / 4);
    const rel = Array.from({ length: 4 }, (_, s) => slice(f30 + s * q, q));
    const rmx = Math.max(1e-9, ...rel.map(x => x[0]));
    for (const x of rel) sig.push(x[0] / rmx);
    for (const x of rel) sig.push(x[0] / rmx > 0.05 ? x[1] : 0); // (a quarter that is all but silent has no colour worth comparing)
    for (const x of rel) sig.push(x[0] / rmx > 0.05 ? x[2] : 0);
    const whole = slice(f30, Math.min(own, 4096 * 8));
    sig.push(Math.min(1, Math.log2(own / SR / 0.02) / 6), Math.min(1, whole[3] * 1.5), whole[1], whole[2]);
    st.sig = sig;
  }
  if (music) {
    const tot = bands.reduce((a, b) => a + b, 0) || 1, ct = chroma.reduce((a, b) => a + b, 0) || 1;
    st.bands = Array.from(bands, b => 10 * Math.log10(b / tot + 1e-9));
    st.chroma = Array.from(chroma, c => c / ct);
    st.flat = ari ? geo / ari : 0;
    // onsets: peaks of the flux that stand clear of their surroundings
    const fps = SR / hop, W = Math.round(fps * 0.5);
    let on = 0;
    for (let i = 1; i < flux.length - 1; i++) {
      if (flux[i] <= flux[i - 1] || flux[i] < flux[i + 1]) continue;
      let m = 0, c = 0; for (let j = Math.max(0, i - W); j < Math.min(flux.length, i + W); j++) { m += flux[j]; c++; }
      m /= c;
      let v = 0; for (let j = Math.max(0, i - W); j < Math.min(flux.length, i + W); j++) v += (flux[j] - m) * (flux[j] - m);
      if (flux[i] > m + 1.2 * Math.sqrt(v / c)) on++;
    }
    st.onsets = on / (flux.length / fps);
    st.flux = flux.reduce((a, b) => a + b, 0) / Math.max(1, flux.length);
    // how much the loudness moves from moment to moment (plucked and struck music sways, pads and drones do not)
    { const m = env.reduce((a, b) => a + b, 0) / Math.max(1, env.length); let v = 0; for (const x of env) v += (x - m) * (x - m); st.sway = m > 0 ? Math.sqrt(v / env.length) / m : 0; }
    // pulse: the period (between 40 and 200 a minute) whose multiples the attacks line up on best
    const mean = flux.reduce((a, b) => a + b, 0) / Math.max(1, flux.length);
    const ac = (lag: number) => { const l0 = Math.floor(lag), fr = lag - l0; let s = 0; for (let i = l0 + 1; i < flux.length; i++) s += (flux[i] - mean) * ((flux[i - l0] - mean) * (1 - fr) + (flux[i - l0 - 1] - mean) * fr); return s / (flux.length - l0 - 1); };
    let best = -Infinity, bestLag = 1;
    for (let bpm = 40; bpm <= 200; bpm += 0.25) {
      const lag = (fps * 60) / bpm;
      let sc = 0; for (let k = 1; k <= 4; k++) sc += ac(lag * k);
      if (sc > best) { best = sc; bestLag = lag; }
    }
    st.tempo = (fps * 60) / bestLag;
    // the quietest two seconds (nothing should fall silent)
    const win2 = SR * 2; let mn = Infinity;
    for (let p = i0; p + win2 <= n; p += SR) { let s = 0; for (let i = p; i < p + win2; i += 4) s += mono[i] * mono[i]; mn = Math.min(mn, Math.sqrt(s / (win2 / 4))); }
    st.minWin = mn === Infinity ? 0 : mn;
  }
  return st;
}

function wavBase64(L: Float32Array, R: Float32Array): string {
  const n = L.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) { v.setInt16(44 + i * 4, Math.max(-32767, Math.min(32767, Math.round(L[i] * 32767))), true); v.setInt16(46 + i * 4, Math.max(-32767, Math.min(32767, Math.round(R[i] * 32767))), true); }
  const u8 = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000) as unknown as number[]);
  return btoa(s);
}

async function render(dur: number, fn: (e: AudioEngine) => void): Promise<[Float32Array, Float32Array, AudioEngine]> {
  const ctx = new OfflineAudioContext(2, Math.ceil(dur * SR), SR);
  const e = new AudioEngine();
  e.attach(ctx); e.setVolumes(1, 0.8, 0.8); // the designed balance (the mix tests below turn everything up)
  fn(e);
  const buf = await ctx.startRendering();
  return [buf.getChannelData(0), buf.getChannelData(1), e];
}

// ---------------------------------------------------------------- entry points called by the tool

const api = {
  sfxNames: () => sfxCases().map(c => ({ name: c.name, cls: c.cls, group: c.group ?? '' })),
  musicNames: () => musicCases().map(c => ({ name: c.name, kind: c.kind, biome: c.biome })),
  musicInfo: () => MUSIC_INFO,

  async sfx(i: number, wav: boolean, variation = 0) {
    const c = sfxCases()[i];
    const [L, R] = await render(c.dur + 0.4, e => { if (variation) e.seedVariation(variation); c.run(e); });
    return { name: c.name, stats: analyze(L, R, 0, false), wav: wav ? wavBase64(L, R) : '' };
  },
  /** the same sound placed 220 px to the right and far away: panning and distance */
  async placed() {
    const run = (dx: number) => render(1, e => { e.at(0.02); e.events([{ k: 'foeDie', x: LX + dx, y: LY, a: 1, b: 8 }], LX, LY); });
    const [l0, r0] = await run(0), [l1, r1] = await run(220), [l2, r2] = await run(-640);
    return { centre: analyze(l0, r0, 0, false), right: analyze(l1, r1, 0, false), farLeft: analyze(l2, r2, 0, false) };
  },
  async music(i: number, wav: boolean) {
    const c = musicCases()[i];
    const [L, R] = await render(c.dur, e => { e.at(0); e.setScene(c.scene); e.renderMusicUntil(c.dur); });
    return { name: c.name, stats: analyze(L, R, c.kind === 'stinger' || c.kind === 'low' ? 0 : 3, c.kind !== 'stinger' && c.kind !== 'low'), wav: wav ? wavBase64(L, R) : '' };
  },
  /** frames that come late: a stall of 0.6 s (longer than the music is written ahead), then three seconds of ragged frames */
  async stall() {
    const D = 12;
    let seed = 4242; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const [L, R] = await render(D, e => {
      e.at(0); e.setScene({ mode: 'play', biome: 'moss', fight: 1, lowHealth: false, seed: 5 });
      let t = 0;
      while (t < D) {
        e.at(t); e.tick();
        t += t >= 4 && t < 4.01 ? 0.6 : t >= 6.5 && t < 9.5 ? 0.01 + rnd() * 0.07 : 1 / 60;
      }
    });
    const part = (a: number, b: number) => analyze(L.subarray(Math.floor(a * SR), Math.floor(b * SR)), R.subarray(Math.floor(a * SR), Math.floor(b * SR)), 0, true);
    return { steady: part(1.2, 4), during: part(4.3, 4.6), after: part(4.8, 6.5), ragged: part(6.5, 9.5), end: part(9.5, D) };
  },
  /** scene changes on one timeline: calm, fight, another biome, pause */
  async transitions(wav: boolean) {
    const D = 20;
    const [L, R] = await render(D, e => {
      const s = (t: number, sc: AudioScene) => { e.at(t); e.setScene(sc); };
      const run = (from: number, to: number) => { for (let t = from; t < to; t += 1 / 60) { e.at(t); e.tick(); } };
      s(0, { mode: 'play', biome: 'moss', fight: 0, lowHealth: false, seed: 5 }); run(0, 5);
      s(5, { mode: 'play', biome: 'moss', fight: 1, lowHealth: false, seed: 5 }); run(5, 9);
      s(9, { mode: 'play', biome: 'forge', fight: 0, lowHealth: false, seed: 5 }); run(9, 15);
      s(15, { mode: 'pause', biome: 'forge', fight: 0, lowHealth: false, seed: 5 }); run(15, D);
    });
    const part = (a: number, b: number) => analyze(L.subarray(Math.floor(a * SR), Math.floor(b * SR)), R.subarray(Math.floor(a * SR), Math.floor(b * SR)), 0, true);
    return { calm: part(1.5, 5), fight: part(6, 9), forge: part(11.5, 15), paused: part(16.5, D), wav: wav ? wavBase64(L, R) : '' };
  },
  /** the same landing in each biome, music slider at zero: the ground and the room must colour it */
  async landings() {
    const out: { biome: string; stats: Stats }[] = [];
    for (const b of BIOME_KEYS) {
      const [L, R] = await render(1.6, e => { e.setVolumes(1, 0.8, 0); e.at(0); e.setScene({ mode: 'play', biome: b, fight: 0, lowHealth: false, seed: 3 }); e.at(0.4); e.events([ev('land', 5)], LX, LY); });
      out.push({ biome: b, stats: analyze(L, R, 0, false) });
    }
    return out;
  },
  /** the low-health heartbeat with the music slider at zero */
  async heartbeat() {
    const [L, R] = await render(4, e => { e.setVolumes(1, 0.8, 0); e.at(0); e.setScene({ mode: 'play', biome: 'moss', fight: 0, lowHealth: true, seed: 3 }); e.renderMusicUntil(4); });
    return analyze(L, R, 0.2, true);
  },
  /** more long sounds at once than there are voices: the ceiling must hold, and the least important must be the ones to go */
  async crowd() {
    let most = 0, asked = 0;
    const [L, R, eng] = await render(5, e => {
      e.setVolumes(1, 1, 1); e.at(0); e.setScene({ mode: 'play', biome: 'final', fight: 3, lowHealth: false, seed: 9 });
      const fire = (t: number, evs: GEvent[]) => { e.at(t); e.events(evs, LX, LY); asked += evs.length; most = Math.max(most, e.voiceCount); };
      // one frame: ten ordinary long sounds (all the start budget allows at once), then fourteen that nothing may refuse
      fire(0.05, [ev('plate', 0), ev('plate', 1), ev('break', 6), ev('ram'), ev('attack', 4, 1), ev('attack', 7, 2), ev('spawn', 1), ev('shoot', 7), ev('surge'), ev('slide'),
        ev('ability', 3), ev('pickup', 0, 0, 'core'), ev('cleared', 1), ev('death'), ev('bossDie', 0, 24), ev('unseal'),
        ev('sweepWarn', 4), ev('windup', 4, 3), ev('windup', 5, 4), ev('bossPhaseOn', 1), ev('blast', 40, 0), ev('blast', 40, 1)]);
      e.ui('select'); e.ui('back'); asked += 2; most = Math.max(most, e.voiceCount);
      // and then more, a few frames apart
      const more = [ev('tink', 1), ev('shoot', 5), ev('foeDie', 1, 14), ev('tink', 0), ev('shoot', 1), ev('wardBreak'), ev('hurt', 1), ev('armorBreak', 1)];
      more.forEach((m, i) => fire(0.05 + (i + 1) * 2 / 60, [m]));
      e.renderMusicUntil(5);
    });
    return { stats: analyze(L, R, 0, false), fired: asked, sounding: most, peakVoices: eng.peakVoices };
  },
  /** everything at once: boss music and two hundred events a second, sliders at full */
  async storm(wav: boolean) {
    const D = 20, all = sfxCases().filter(c => !c.name.startsWith('ui-') && c.name !== 'beam-lumen');
    let seed = 12345; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const kinds: GEvent[] = [];
    // collect the events the cases fire by running them against a recorder
    for (const c of all) { const rec = { at() { /* */ }, tick() { /* */ }, ui() { /* */ }, events(evs: GEvent[]) { kinds.push(...evs); } } as unknown as AudioEngine; c.run(rec); }
    // The graph is built as the render goes (the offline context stops at every frame for the engine to be called, on
    // its own clock, exactly as a live one would be): so the time the render takes is what this load costs the audio thread.
    const ctx = new OfflineAudioContext(2, D * SR, SR);
    const eng = new AudioEngine();
    eng.attach(ctx); eng.setVolumes(1, 1, 1); eng.setScene({ mode: 'play', biome: 'forge', fight: 2, lowHealth: true, seed: 77 });
    let carry = 0, js = 0;
    for (let f = 1; f < D * 60; f++) {
      void ctx.suspend((Math.ceil((f / 60) * SR / 128) * 128) / SR).then(() => {
        const a = performance.now();
        carry += 200 / 60;
        const evs: GEvent[] = [];
        while (carry >= 1) { carry--; const k = kinds[Math.floor(rnd() * kinds.length)]; evs.push({ ...k, x: LX + (rnd() - 0.5) * 500, y: LY + (rnd() - 0.5) * 260 }); }
        if (f % 3 === 0) evs.push({ k: 'beam', x: LX, y: LY, a: 2 });
        eng.events(evs, LX, LY); eng.tick();
        js += performance.now() - a;
        void ctx.resume();
      });
    }
    const w0 = performance.now();
    const buf = await ctx.startRendering();
    const seconds = (performance.now() - w0 - js) / 1000;
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    return { stats: analyze(L, R, 1, true), peakVoices: eng.peakVoices, seconds, wav: wav ? wavBase64(L, R) : '' };
  },
  /** the cost of a frame on the main thread, on a live (muted) context, in real time */
  async cost(seconds: number, rate: number) {
    const e = new AudioEngine();
    const u0 = performance.now();
    e.unlock();
    const unlockMs = performance.now() - u0;
    await new Promise(r => setTimeout(r, 300));
    e.unlock();
    await new Promise(r => setTimeout(r, 200));
    e.setVolumes(1, 1, 1);
    e.setScene({ mode: 'play', biome: 'forge', fight: 2, lowHealth: true, seed: 77 });
    const all = sfxCases().filter(c => !c.name.startsWith('ui-') && c.name !== 'beam-lumen');
    const kinds: GEvent[] = [];
    for (const c of all) { const rec = { at() { /* */ }, tick() { /* */ }, ui() { /* */ }, events(evs: GEvent[]) { kinds.push(...evs); } } as unknown as AudioEngine; c.run(rec); }
    let seed = 999; const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const costs: number[] = [];
    const frames = Math.round(seconds * 60);
    const ctx = (e as unknown as { ctx: AudioContext }).ctx;
    const t0 = performance.now(), c0 = ctx ? ctx.currentTime : 0;
    let carry = 0, played = 0;
    for (let f = 0; f < frames; f++) {
      const due = t0 + (f * 1000) / 60;
      const wait = due - performance.now();
      if (wait > 1) await new Promise(r => setTimeout(r, wait));
      carry += rate / 60;
      const evs: GEvent[] = [];
      while (carry >= 1) { carry--; const k = kinds[Math.floor(rnd() * kinds.length)]; evs.push({ ...k, x: LX + (rnd() - 0.5) * 500, y: LY + (rnd() - 0.5) * 260 }); played++; }
      if (rate > 0 && f % 3 === 0) evs.push({ k: 'beam', x: LX, y: LY, a: 2 });
      const a = performance.now();
      e.events(evs, LX, LY); e.tick();
      costs.push(performance.now() - a);
    }
    costs.sort((x, y) => x - y);
    const out = { unlockMs, ready: e.ready, state: ctx ? ctx.state : 'none', clock: ctx ? ctx.currentTime - c0 : 0, wall: (performance.now() - t0) / 1000, frames, events: played, mean: costs.reduce((x, y) => x + y, 0) / costs.length, p50: costs[costs.length >> 1], p99: costs[Math.floor(costs.length * 0.99)], max: costs[costs.length - 1], peakVoices: e.peakVoices };
    e.suspend();
    if (ctx) await ctx.close();
    return out;
  },
};
(globalThis as unknown as { EVAUDIO: typeof api }).EVAUDIO = api;
export type Harness = typeof api;
