// Sound check: renders every effect and every music scene in headless Chrome (muted) through the
// real engine on an OfflineAudioContext, measures them, and fails on anything silent, clipped,
// offset, endless, mislevelled or alike where it must differ. Writes WAVs to out/audio for ears.
//   node run.mjs tools/audiocheck.ts [--no-wav] [--quick] [--only=sfx|music|mix]
import puppeteer from 'puppeteer-core';
import { mkdirSync, writeFileSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { AudioEngine, SOUND_EVENTS } from '../src/audio/audio';
import type { Stats, Harness } from '../src/audio/harness';

const args = process.argv.slice(2);
const noWav = args.includes('--no-wav'), quick = args.includes('--quick');
const only = args.find(a => a.startsWith('--only='))?.slice(7) ?? '';

// (esbuild cannot be bundled into this tool, so it is loaded at run time)
const esb = await import(['es', 'build'].join(''));
const built = await esb.build({ entryPoints: ['src/audio/harness.ts'], bundle: true, format: 'iife', target: 'es2022', write: false, logLevel: 'warning' });
const js: string = built.outputFiles[0].text;

const fails: string[] = [];
const fail = (m: string) => { fails.push(m); };

// ------------------------------------------------------------ before any browser: the sim's events against the engine's list
{
  const emitted = new Set<string>();
  for (const f of readdirSync('src/sim')) {
    if (!f.endsWith('.ts')) continue;
    const src = readFileSync('src/sim/' + f, 'utf8');
    const take = (expr: string) => { for (const m of expr.matchAll(/'([A-Za-z]+)'/g)) emitted.add(m[1]); };
    for (const m of src.matchAll(/\bevent\(\s*run\s*,([^,]+),/g)) take(m[1]); // event(run, 'name' or a choice of names, x, y, ...)
    for (const m of src.matchAll(/\.push\(\{\s*k:([^,}]+)[,}]/g)) take(m[1]); // (run.events or the player's list).push({ k: 'name', ... })
  }
  const known = new Set<string>(SOUND_EVENTS);
  const silent = [...emitted].filter(k => !known.has(k)).sort(), unused = [...known].filter(k => !emitted.has(k)).sort();
  console.log(`EVENTS  the sim emits ${emitted.size} kinds of event; ${emitted.size - silent.length} have a sound` + (silent.length ? `; WITHOUT ONE: ${silent.join(', ')}` : '') + (unused.length ? `; sounds no event asks for: ${unused.join(', ')}` : ''));
  for (const k of silent) fail(`the sim emits '${k}' and nothing plays`);
  if (emitted.size < 40) fail(`only ${emitted.size} event kinds found in src/sim: the scan no longer matches how events are written`);
  // and the module must load and idle where there is no browser at all (the Node tools import the game)
  try {
    const e = new AudioEngine();
    e.unlock(); e.setVolumes(1, 1, 1); e.setScene({ mode: 'play', biome: 'moss', fight: 1, lowHealth: true, seed: 1 });
    e.events([{ k: 'hurt', x: 0, y: 0, a: 1 }], 0, 0); e.ui('select'); e.tick(); e.suspend(); e.resume();
    if (e.ready) fail('the engine claims to be ready without an audio context');
  } catch (err) { fail(`the engine throws without a browser: ${err}`); }
}

mkdirSync('out/audio/sfx', { recursive: true }); mkdirSync('out/audio/music', { recursive: true });
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, protocolTimeout: 600000, args: ['--no-sandbox', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars'] });
const db = (x: number) => (x > 0 ? (20 * Math.log10(x)).toFixed(1) : '-inf');
const pad = (s: string | number, n: number) => String(s).padEnd(n);
const lpad = (s: string | number, n: number) => String(s).padStart(n);

try {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('about:blank');
  await page.addScriptTag({ content: js });
  const call = <K extends keyof Harness>(fn: K, ...a: unknown[]) => page.evaluate((f, aa) => (window as any).EVAUDIO[f](...aa), fn as string, a) as Promise<any>;
  const saveWav = (file: string, b64: string) => { if (b64) writeFileSync(file, Buffer.from(b64, 'base64')); };
  const basic = (name: string, s: Stats, maxPeak: number, ends = true) => {
    if (s.nan) fail(`${name}: NaN in the output`);
    if (s.peak < 0.004) fail(`${name}: silent (peak ${s.peak.toFixed(4)})`);
    if (s.peak >= maxPeak) fail(`${name}: too hot (peak ${s.peak.toFixed(3)}, limit ${maxPeak})`);
    if (Math.abs(s.dc) > 0.01) fail(`${name}: DC offset ${s.dc.toFixed(4)}`);
    if (ends && s.tail > 0.002) fail(`${name}: something is left hanging at the end (${s.tail.toFixed(4)})`);
  };

  let sfxRes: { name: string; cls: string; group: string; s: Stats }[] = [], musRes: { name: string; kind: string; biome: string; s: Stats }[] = [];

  // ------------------------------------------------------------ effects
  if (!only || only === 'sfx') {
    const names: { name: string; cls: string; group: string }[] = await call('sfxNames');
    const res: { name: string; cls: string; group: string; s: Stats }[] = []; sfxRes = res;
    for (let i = 0; i < names.length; i++) {
      const r = await call('sfx', i, !noWav);
      saveWav(`out/audio/sfx/${r.name}.wav`, r.wav);
      res.push({ ...names[i], s: r.stats });
    }
    // how loud each kind of sound may be at the listener's own position, sliders at full (peak, linear)
    const RANGE: Record<string, [number, number]> = { quiet: [0.01, 0.16], amb: [0.04, 0.2], move: [0.03, 0.32], ui: [0.04, 0.3], hit: [0.06, 0.4], gun: [0.08, 0.3], foe: [0.12, 0.5], world: [0.12, 0.5], blast: [0.25, 0.6], reward: [0.14, 0.56], tele: [0.22, 0.6], big: [0.3, 0.62] };
    console.log(`\nEFFECTS (${res.length})   peak and rms in dBFS at the listener, centroid in Hz, length in ms`);
    console.log(pad('name', 22) + pad('class', 8) + lpad('peak', 7) + lpad('rms', 7) + lpad('centroid', 9) + lpad('length', 8));
    for (const r of res) {
      const len = r.s.end - r.s.start;
      console.log(pad(r.name, 22) + pad(r.cls, 8) + lpad(db(r.s.peak), 7) + lpad(db(r.s.rms), 7) + lpad(Math.round(r.s.centroid), 9) + lpad(Math.round(len * 1000), 8));
      basic(r.name, r.s, 0.93);
      const [lo, hi] = RANGE[r.cls];
      if (r.s.peak < lo || r.s.peak > hi) fail(`${r.name}: a ${r.cls} sound should peak between ${db(lo)} and ${db(hi)} dB, it peaks at ${db(r.s.peak)}`);
      if (r.s.end < 0 || r.s.end > (r.s as Stats).start + 4) fail(`${r.name}: does not end`);
      if (Math.abs(r.s.left - r.s.right) > 0.02 * Math.max(r.s.left, r.s.right) + 1e-4) fail(`${r.name}: a sound at the listener should sit in the centre (L ${r.s.left.toFixed(4)} R ${r.s.right.toFixed(4)})`);
    }
    // sounds that must be told apart by ear: every pair within a family has to differ in its loudness-and-brightness outline
    // (compared wherever either sound has something: a short sound is not made to look like another by the silence after both)
    const dist = (a: number[], b: number[]) => { let s = 0, n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== 0 || b[i] !== 0) { n++; s += (a[i] - b[i]) * (a[i] - b[i]); } return n ? Math.sqrt(s / n) : 0; };
    console.log('\nFAMILIES   smallest difference between any two members (0 = same outline, 1 = nothing in common)');
    for (const [g, min] of [['windup', 0.12], ['sweep', 0.12], ['attack', 0.12], ['shoot', 0.12]] as [string, number][]) {
      const fam = res.filter(r => r.group === g);
      // (how much each sound differs from itself between two plays, with its random variation: the yardstick for its pairs)
      const self: number[] = [];
      for (const f of fam) { const again = await call('sfx', names.findIndex(n => n.name === f.name), false, 77123); self.push(dist(f.s.sig, again.stats.sig)); }
      let worst = 9, pair = '', worstSelf = 0, bad = '';
      for (let i = 0; i < fam.length; i++) for (let j = i + 1; j < fam.length; j++) {
        const d = dist(fam[i].s.sig, fam[j].s.sig), own = Math.max(self[i], self[j]);
        if (d < worst) { worst = d; pair = `${fam[i].name} / ${fam[j].name}`; worstSelf = own; }
        if (d < min || d < own * 3) bad += `${fam[i].name} / ${fam[j].name} (${d.toFixed(3)}, own variation ${own.toFixed(3)}); `;
      }
      console.log(`  ${pad(g, 8)} ${fam.length} sounds, closest pair ${pair}: ${worst.toFixed(3)} (either against its own next play: ${worstSelf.toFixed(3)}); every pair must be over ${min} and over three times its own variation`);
      if (bad) fail(`${g}: sound too alike: ${bad}`);
    }
    // priorities
    const peakOf = (n: string) => res.find(r => r.name === n)!.s.peak;
    const moves = res.filter(r => r.cls === 'move').map(r => r.s.peak).sort((a, b) => a - b), teles = res.filter(r => r.group === 'windup' || r.group === 'sweep').map(r => r.s.peak).sort((a, b) => a - b);
    console.log(`\nPRIORITIES  movement median ${db(moves[moves.length >> 1])} dB, quietest telegraph ${db(teles[0])} dB, hurt ${db(peakOf('hurt'))} dB`);
    if (teles[0] < moves[moves.length >> 1] * 1.25) fail('the quietest telegraph must be clearly louder than an ordinary movement sound');
    if (peakOf('hurt') < moves[moves.length - 1]) fail('being hurt must be louder than any movement sound');
    const pl = await call('placed');
    console.log(`PLACING     a sound 220 px to the right: L ${db(pl.right.left)} R ${db(pl.right.right)} dB; at the centre ${db(pl.centre.rms)} dB; 640 px to the left ${db(pl.farLeft.rms)} dB (L ${db(pl.farLeft.left)} R ${db(pl.farLeft.right)})`);
    const lands: { biome: string; stats: Stats }[] = await call('landings');
    console.log(`BIOME COLOUR  one landing in each biome (length to -60 dB, centroid): ` + lands.map(l => `${l.biome} ${Math.round((l.stats.end - l.stats.start) * 1000)} ms ${Math.round(l.stats.centroid)} Hz`).join(', '));
    for (let i = 0; i < lands.length; i++) for (let j = i + 1; j < lands.length; j++) if (dist(lands[i].stats.sig, lands[j].stats.sig) < 0.02) fail(`a landing sounds the same in ${lands[i].biome} and ${lands[j].biome}`);
    const tailOf = (b: string) => { const s = lands.find(l => l.biome === b)!.stats; return s.end - s.start; };
    if (!(tailOf('umbra') > tailOf('gale') * 1.5)) fail('the cave must ring longer than the open wind');
    const hb: Stats = await call('heartbeat');
    console.log(`HEARTBEAT   alone: peak ${db(hb.peak)} dB, ${hb.onsets!.toFixed(2)} beats a second, ${(100 * (1 - Math.pow(10, hb.bands![0] / 10))).toFixed(0)} % of its energy above 120 Hz`);
    if (hb.peak < 0.1 || hb.peak > 0.5) fail(`the low-health heartbeat peaks at ${db(hb.peak)} dB (wanted -20..-6)`);
    if (hb.bands![0] > -1) fail('the low-health heartbeat is nearly all below 120 Hz: small speakers will not carry it');
    if (!(pl.right.right > pl.right.left * 1.5)) fail('a sound to the right must be louder in the right ear');
    if (!(pl.farLeft.left > pl.farLeft.right * 1.5)) fail('a sound to the left must be louder in the left ear');
    if (!(pl.farLeft.rms < pl.centre.rms * 0.45)) fail('a far sound must be much quieter than a near one');
  }

  // ------------------------------------------------------------ music
  if (!only || only === 'music') {
    const names: { name: string; kind: string; biome: string }[] = await call('musicNames');
    const info: Record<string, { bpm: number }> = await call('musicInfo');
    const res: { name: string; kind: string; biome: string; s: Stats }[] = []; musRes = res;
    for (let i = 0; i < names.length; i++) {
      const r = await call('music', i, !noWav);
      saveWav(`out/audio/music/${r.name}.wav`, r.wav);
      res.push({ ...names[i], s: r.stats });
    }
    console.log(`\nMUSIC (${res.length} scenes, 24 s each, measured after the fade-in)`);
    console.log(pad('scene', 22) + lpad('peak', 7) + lpad('rms', 7) + lpad('dBA', 7) + lpad('quietest2s', 11) + lpad('centroid', 9) + lpad('onsets/s', 9) + lpad('pulse/min', 10) + lpad('noisiness', 10) + lpad('sway', 6) + lpad('attack', 7) + '   bands dB (<120 <300 <800 <2k <5k 5k+)');
    for (const r of res) {
      const s = r.s;
      if (s.onsets === undefined) { console.log(pad(r.name, 22) + lpad(db(s.peak), 7) + lpad(db(s.rms), 7) + `   (${(s.end - s.start).toFixed(1)} s long)`); basic(r.name, s, 0.7, r.name === 'stinger-death'); continue; }
      console.log(pad(r.name, 22) + lpad(db(s.peak), 7) + lpad(db(s.rms), 7) + lpad(db(s.loud!), 7) + lpad(db(s.minWin!), 11) + lpad(Math.round(s.centroid), 9) + lpad(s.onsets.toFixed(2), 9) + lpad(Math.round(s.tempo!), 10) + lpad((s.flat! * 100).toFixed(1), 10) + lpad(s.sway!.toFixed(2), 6) + lpad(s.flux!.toFixed(2), 7) + '   ' + s.bands!.map(b => lpad(b.toFixed(0), 4)).join(' '));
      basic(r.name, s, r.kind.startsWith('calm') || r.kind === 'title' ? 0.6 : 0.7, false);
      const [lo, hi] = r.kind === 'boss' || r.kind === 'final' ? [-31, -22.5] : r.kind === 'fight' ? [-33, -24.5] : [-34, -26]; // (with the music slider at its designed 0.8)
      if (20 * Math.log10(s.rms) < lo || 20 * Math.log10(s.rms) > hi) fail(`${r.name}: music level ${db(s.rms)} dB rms is outside ${lo}..${hi}`);
      if (s.bands![0] > -2.2) fail(`${r.name}: more than 60 % of its energy is below 120 Hz (small speakers would play almost nothing)`);
      if (s.minWin! < 0.004) fail(`${r.name}: falls silent (${db(s.minWin!)} dB over two seconds)`);
      if (s.clampFrac > 0) fail(`${r.name}: music alone reaches the clamp`);
      // with drums in, the pulse found in the audio must sit on the tempo the piece was written at (or a simple fraction of it)
      if (r.kind === 'fight' || r.kind === 'boss' || r.kind === 'final') {
        const q = s.tempo! / info[r.biome].bpm;
        if (![0.5, 2 / 3, 0.75, 1, 4 / 3, 1.5, 2].some(x => Math.abs(q / x - 1) < 0.03)) fail(`${r.name}: written at ${info[r.biome].bpm} a minute, but the pulse measured is ${s.tempo!.toFixed(1)}`);
      }
    }
    // How unlike are two pieces? Five things a listener hears at once, each scaled so that 1 means "plainly different":
    // brightness (an octave of spectral centroid), busyness (twice the attack strength: the mean rise in level across
    // 24 bands from one moment to the next), where the weight sits (6 dB mean difference across six bands), how much
    // of it is noise rather than tone (a factor of three in spectral flatness, counted from a floor of 0.2 % below which
    // nobody hears the difference) and whether it is struck or sustained (0.2 in the variation of loudness over time).
    // Key, mode, tempo and metre differ too, by construction; they are left out because a seed may move them.
    const D = (a: Stats, b: Stats) => {
      const dc = Math.log2(a.centroid / b.centroid), dO = Math.log2((a.flux! + 0.1) / (b.flux! + 0.1)), dB = a.bands!.reduce((s, x, i) => s + Math.abs(Math.max(-40, x) - Math.max(-40, b.bands![i])), 0) / 6 / 6;
      const dF = Math.log((a.flat! + 0.002) / (b.flat! + 0.002)) / Math.log(3), dS = (a.sway! - b.sway!) / 0.2;
      return Math.sqrt(dc * dc + dO * dO + dB * dB + dF * dF + dS * dS);
    };
    const get = (biome: string, kind: string) => res.find(r => r.biome === biome && r.kind === kind)!;
    const biomes = [...new Set(res.filter(r => r.kind === 'calm').map(r => r.biome))];
    console.log('\nBIOMES APART   distance between the calm pieces (rows/columns in the same order), then each biome against itself under other seeds');
    let minInter = 9, minPair = '', maxIntra = 0, maxWho = '';
    for (const a of [...biomes, 'title', 'final']) {
      const row: string[] = [];
      for (const b of [...biomes, 'title', 'final']) {
        const sa = a === 'title' || a === 'final' ? get(a, a).s : get(a, 'calm').s, sb = b === 'title' || b === 'final' ? get(b, b).s : get(b, 'calm').s;
        const d = D(sa, sb); row.push(lpad(d.toFixed(2), 6));
        if (a < b && d < minInter) { minInter = d; minPair = `${a} / ${b}`; }
      }
      let intra = '';
      if (biomes.includes(a)) { const d = Math.max(D(get(a, 'calm').s, get(a, 'calm2').s), D(get(a, 'calm').s, get(a, 'calm3').s), D(get(a, 'calm2').s, get(a, 'calm3').s)); intra = `   other seeds: ${d.toFixed(2)}`; if (d > maxIntra) { maxIntra = d; maxWho = a; } }
      console.log('  ' + pad(a, 8) + row.join('') + intra);
    }
    console.log(`  closest two pieces: ${minPair} at ${minInter.toFixed(2)}; a biome differs from itself across seeds by at most ${maxIntra.toFixed(2)} (${maxWho})`);
    if (minInter < 0.6) fail(`music: ${minPair} measure alike (${minInter.toFixed(2)} < 0.6)`);
    if (minInter < maxIntra * 1.5) fail(`music: two biomes (${minPair}, ${minInter.toFixed(2)}) are no further apart than one biome under two seeds (${maxWho}, ${maxIntra.toFixed(2)})`);
    for (const b of biomes) {
      const c = get(b, 'calm').s, c2 = get(b, 'calm2').s, f = get(b, 'fight').s, bo = get(b, 'boss').s;
      if (D(c, c2) < 1e-6 && Math.abs(c.rms - c2.rms) < 1e-7) fail(`${b}: two seeds gave the same music`);
      if (!(f.rms > c.rms * 1.04)) fail(`${b}: the fight layer adds nothing (${db(c.rms)} -> ${db(f.rms)} dB)`);
      if (!(bo.rms > f.rms * 1.04)) fail(`${b}: the boss layer adds nothing (${db(f.rms)} -> ${db(bo.rms)} dB)`);
      if (!(f.onsets! > c.onsets! * 1.05 || f.flux! > c.flux! * 1.1)) fail(`${b}: the fight layer brings no pulse (onsets ${c.onsets!.toFixed(2)} -> ${f.onsets!.toFixed(2)}, attack strength ${c.flux!.toFixed(1)} -> ${f.flux!.toFixed(1)})`);
    }
    const sl = await call('stall');
    console.log(`\nLATE FRAMES  steady ${db(sl.steady.rms)} dB (peak ${db(sl.steady.peak)}); in the last half of a 0.6 s stall ${db(sl.during.rms)} dB; after it ${db(sl.after.rms)} dB (peak ${db(sl.after.peak)}); with frames 10 to 80 ms apart ${db(sl.ragged.rms)} dB (peak ${db(sl.ragged.peak)}), attacks ${sl.steady.flux.toFixed(2)} -> ${sl.ragged.flux.toFixed(2)}`);
    for (const [name, p] of [['after a stall', sl.after], ['with ragged frames', sl.ragged], ['at the end', sl.end]] as [string, Stats][]) {
      if (Math.abs(20 * Math.log10(p.rms / sl.steady.rms)) > 2.5) fail(`late frames: the music ${name} is ${db(p.rms)} dB against ${db(sl.steady.rms)} dB when steady`);
      if (p.peak > sl.steady.peak * 1.5) fail(`late frames: notes piled up ${name} (peak ${db(p.peak)} dB against ${db(sl.steady.peak)} dB)`);
    }
    if (Math.abs(sl.ragged.flux / sl.steady.flux - 1) > 0.2) fail('late frames: ragged frames changed the music');
    const tr = await call('transitions', !noWav);
    saveWav('out/audio/music/transitions.wav', tr.wav);
    console.log(`\nTRANSITIONS  moss calm ${db(tr.calm.rms)} dB -> fight ${db(tr.fight.rms)} dB -> forge ${db(tr.forge.rms)} dB (centroid ${Math.round(tr.calm.centroid)} -> ${Math.round(tr.forge.centroid)} Hz) -> paused ${db(tr.paused.rms)} dB, centroid ${Math.round(tr.paused.centroid)} Hz`);
    if (!(tr.fight.rms > tr.calm.rms)) fail('transition: entering a fight did not bring the pulse in');
    if (!(tr.forge.rms > 0.01)) fail('transition: the new biome did not come in');
    if (!(D(tr.forge, get('forge', 'calm').s) < D(tr.forge, get('moss', 'calm').s))) fail('transition: after the change it still sounds like the old biome');
    const highs = (st: Stats) => 10 * Math.log10(st.bands!.slice(3).reduce((x, b) => x + Math.pow(10, b / 10), 0)); // share of the energy above 800 Hz
    console.log(`             share of energy above 800 Hz: playing ${highs(tr.forge).toFixed(1)} dB, paused ${highs(tr.paused).toFixed(1)} dB`);
    if (!(tr.paused.rms < tr.forge.rms * 0.7 && highs(tr.paused) < highs(tr.forge) - 8)) fail('transition: pausing must duck and muffle the music');
  }

  // ------------------------------------------------------------ can each effect be heard over the music?
  // An effect is heard while, in at least one band of the spectrum, it stands 6 dB clear of what the music puts there.
  // Each effect is followed in 3 ms steps, at the listener; the music is taken by its average, and in every band the
  // loudest piece there is (no one piece is that loud everywhere, and the ducking that big sounds apply is left out:
  // both make this strict). Every effect must be clear of calm music for at least 20 ms (a click's worth); a warning
  // must be clear of boss music for long enough to be recognised: 150 ms, a boss's sweep call 300 ms, being hurt 80 ms.
  const MUSIC_CACHE = '.cache/audiocheck-music.json';
  if (musRes.length) { mkdirSync('.cache', { recursive: true }); writeFileSync(MUSIC_CACHE, JSON.stringify(musRes)); }
  else if (only === 'sfx' && existsSync(MUSIC_CACHE)) { musRes = JSON.parse(readFileSync(MUSIC_CACHE, 'utf8')); console.log('\n(music levels below are from the last run that measured the music)'); }
  if (sfxRes.length && musRes.length) {
    const floor = (kinds: string[]) => [0, 1, 2, 3, 4, 5].map(q => Math.max(...musRes.filter(m => kinds.includes(m.kind) && m.s.onsets !== undefined).map(m => m.s.bandAbs[q])));
    const calm = floor(['calm', 'calm2', 'calm3', 'title']), boss = floor(['boss', 'final']);
    const HOP = (128 / 44100) * 1000;
    const clearMs = (st: Stats, over: number[], by: number) => { let n = 0; for (let i = 0; i < st.bandFrames.length; i += 6) { let ok = false; for (let q = 0; q < 6; q++) if (st.bandFrames[i + q] / 10 - over[q] >= by) ok = true; if (ok) n++; } return n * HOP; };
    console.log(`\nHEARD OVER THE MUSIC   the loudest music in each band, dB (<120 <300 <800 <2k <5k 5k+): calm ${calm.map(x => x.toFixed(0)).join(' ')}; boss ${boss.map(x => x.toFixed(0)).join(' ')}`);
    const rows = sfxRes.map(r => ({ r, c: clearMs(r.s, calm, 6), b: clearMs(r.s, boss, 6) })).sort((x, y) => x.c - y.c);
    console.log(`  shortest time clear of calm music: ` + rows.slice(0, 8).map(x => `${x.r.name} ${x.c.toFixed(0)} ms`).join(', '));
    const need = (x: { r: { name: string; cls: string; group: string } }) => (x.r.group === 'sweep' ? 300 : x.r.name === 'hurt' ? 80 : 150);
    const loud = rows.filter(x => x.r.cls === 'tele' || x.r.name === 'hurt').sort((x, y) => x.b / need(x) - y.b / need(y));
    console.log(`  warnings, time clear of boss music: ` + loud.map(x => `${x.r.name.replace('windup-', 'w-').replace('sweepWarn-', 's-')} ${x.b.toFixed(0)}`).join(', ') + ' ms');
    for (const x of rows) if (x.c < (x.r.cls === 'quiet' || x.r.cls === 'amb' ? 10 : 20)) fail(`${x.r.name}: clear of calm music for only ${x.c.toFixed(0)} ms: it will not be heard`);
    for (const x of loud) if (x.b < need(x)) fail(`${x.r.name}: clear of boss music for only ${x.b.toFixed(0)} ms (wanted ${need(x)}): a warning must cut through`);
  }

  // ------------------------------------------------------------ everything at once
  if (!only || only === 'mix') {
    const st = await call('storm', !noWav);
    saveWav('out/audio/storm.wav', st.wav);
    const s: Stats = st.stats;
    console.log(`\nSTORM  boss music, heartbeat, a held beam and 200 events a second for 20 s, sliders at full: peak ${s.peak.toFixed(3)} (${db(s.peak)} dB), rms ${db(s.rms)} dB, samples at the clamp ${(s.clampFrac * 100).toFixed(3)} %, most voices at once ${st.peakVoices}; the audio thread's share of this: rendered ${(20 / st.seconds).toFixed(1)} times faster than it plays (${(100 * st.seconds / 20).toFixed(0)} % of one core)`);
    if (st.seconds / 20 > 0.4) fail(`storm: rendering takes ${(100 * st.seconds / 20).toFixed(0)} % of real time on one core: too close to dropping out`);
    if (s.nan) fail('storm: NaN');
    if (s.peak >= 0.98) fail(`storm: clips (peak ${s.peak.toFixed(3)})`);
    if (s.clampFrac > 0.002) fail(`storm: ${(s.clampFrac * 100).toFixed(2)} % of samples sit on the clamp (audible distortion)`);
    if (st.peakVoices > 24) fail(`storm: ${st.peakVoices} voices at once (limit 24)`);
    const cr = await call('crowd');
    console.log(`CROWD  ${cr.fired} long sounds asked for within a quarter of a second, over the final boss's music: ${cr.peakVoices} voices at the most (the ceiling is 24), peak ${cr.stats.peak.toFixed(3)}, at the clamp ${(cr.stats.clampFrac * 100).toFixed(3)} % of samples`);
    if (cr.peakVoices !== 24) fail(`crowd: ${cr.peakVoices} voices at the most: the ceiling of 24 was ${cr.peakVoices > 24 ? 'broken' : 'never reached, so never tested'}`);
    if (cr.stats.nan || cr.stats.peak >= 0.98) fail(`crowd: clips (peak ${cr.stats.peak.toFixed(3)})`);
    if (!quick) {
      // the same on a live (muted) context in real time: what a frame costs the game, and whether the audio thread keeps up
      console.log(`COST   events() + tick() per frame on a live context (a frame is 16.67 ms), and how much of real time the audio clock covered`);
      for (const [label, secs, rate] of [['music alone', 10, 0], ['a busy fight, 20 events/s', 10, 20], ['a storm, 200 events/s', 30, 200]] as [string, number, number][]) {
        const c = await call('cost', secs, rate);
        console.log(`       ${pad(label, 27)} ${c.frames} frames, ${lpad(c.events, 4)} events: mean ${c.mean.toFixed(3)} ms, median ${c.p50.toFixed(3)} ms, 99th percentile ${c.p99.toFixed(2)} ms, worst ${c.max.toFixed(2)} ms; most voices ${lpad(c.peakVoices, 2)}; audio clock ${(100 * c.clock / c.wall).toFixed(1)} % of real time; unlock() took ${c.unlockMs.toFixed(1)} ms`);
        if (c.state !== 'running') fail(`cost (${label}): the live context did not run (${c.state})`);
        if (c.clock < c.wall * 0.97) fail(`cost (${label}): the audio thread fell behind (${c.clock.toFixed(1)} s of audio in ${c.wall.toFixed(1)} s)`);
        if (c.mean > 1.0) fail(`cost (${label}): ${c.mean.toFixed(2)} ms a frame on average is too much`);
        if (c.p99 > 4) fail(`cost (${label}): 99th percentile ${c.p99.toFixed(2)} ms is too much`);
        if (c.peakVoices > 24) fail(`cost (${label}): ${c.peakVoices} voices at once`);
      }
    }
  }
  if (errors.length) { console.log('\nPAGE ERRORS:\n' + errors.join('\n')); fail(`${errors.length} page error(s)`); }
} finally { await browser.close(); }

console.log(fails.length ? `\n${fails.length} FAILED:\n  ` + fails.join('\n  ') : '\naudio check: all passed');
if (!noWav) console.log('WAVs in out/audio/');
process.exit(fails.length ? 1 : 0);
