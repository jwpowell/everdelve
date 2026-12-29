// The game shell: the fixed-step loop, the stack of screens, and the glue between input, the
// simulation, drawing, sound, saving and what carries over between runs.
import { Input } from './input';
import { generateWorld } from '../gen/worldgen';
import { Run, newRun, stepRun, saveRun, loadRun } from '../sim/run';
import { grantAbility } from '../sim/player';
import { Renderer } from '../render/renderer';
import { randomSeedString } from '../core/rng';
import { ABILITIES } from '../core/consts';
import { FULL_POOL, seedFor } from '../core/pool';
import { BIOMES } from '../gen/biomes';
import type { WorldDef } from '../gen/types';
import { UI, COL } from '../ui/ui';
import { Hud } from '../ui/hud';
import type { Screen } from '../ui/screen';
import { TitleScreen, PauseScreen, SummaryScreen, AbilityScreen, SettingsScreen, BindScreen, CollectionScreen, SeedScreen, NotesScreen, NoteEntryScreen } from '../ui/screens';
import { MapScreen } from '../ui/mapview';
import { AudioPort, AudioScene, SilentAudio } from './audioport';
import { Settings, loadSettings, saveSettings, loadSave, writeSave, clearSave, setAside } from './store';
import { Profile, loadProfile, profilePool, creditRun, Credit } from './meta';
import { makeNote, addNote, clockText, abilitiesHeld } from './notes';
import { WEAPONS, MODS } from '../sim/arms';
import { setLoadout, enterRoom, hurtPlayer } from '../sim/run';

const STEP = 1000 / 60;

/** A short mark of a world's shape, kept in the save so a run is never loaded into a different world. */
const marks = new WeakMap<WorldDef, string>();
function worldMark(w: WorldDef): string {
  let m = marks.get(w);
  if (m === undefined) {
    let h = 2166136261 >>> 0;
    const eat = (n: number) => { h ^= n & 0xffff; h = Math.imul(h, 16777619) >>> 0; };
    for (const r of w.rooms) { eat(r.cx); eat(r.cy); eat(r.w); eat(r.h); eat(r.biome); eat(r.doors.length); eat(r.pickups.length); for (const d of r.doors) { eat(d.side); eat(d.pos); eat(d.to); } }
    for (const a of w.abilities) eat(a);
    eat(w.gates.length); eat(w.startRoom); eat(w.finalRoom);
    m = w.rooms.length + '.' + h.toString(36);
    marks.set(w, m);
  }
  return m;
}

export class Game {
  input: Input;
  renderer: Renderer;
  ui = new UI();
  hud = new Hud();
  /** the sound engine; silent until a real one is assigned */
  audio: AudioPort = new SilentAudio();
  settings: Settings;
  profile: Profile;
  run: Run | null = null;
  private stack: Screen[] = [];
  private acc = 0; private last = 0;
  private endT = 0; private ended = false; private banked: Credit | null = null;
  private scene = '';
  private unlocked = false;
  frames = 0; // rendered frames
  /** recent frame times and interface drawing times (ms) */
  frameMs: number[] = []; uiMs: number[] = [];
  /** when set, the loop is driven from outside (tests) */
  manual = false;

  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new Renderer(canvas);
    this.settings = loadSettings();
    this.profile = loadProfile();
    this.input = new Input(this.settings.keys, this.settings.pad);
    this.input.onGesture = () => this.audio.unlock();
    this.input.attach(window);
    this.hud.flashes = this.settings.flashes; this.hud.clock = this.settings.clock;
    window.addEventListener('resize', () => this.renderer.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.saveNow(); if (this.playing()) this.push(new PauseScreen(this)); this.audio.suspend(); }
      else { this.audio.resume(); this.last = performance.now(); this.input.release(); }
    });
    window.addEventListener('pagehide', () => this.saveNow());
    document.addEventListener('fullscreenchange', () => {
      const kb = (navigator as unknown as { keyboard?: { lock?: (keys: string[]) => Promise<void>; unlock?: () => void } }).keyboard;
      if (document.fullscreenElement) {
        // where the browser allows it, keep Esc for the game while fullscreen (holding Esc still leaves)
        try { void kb?.lock?.(['Escape'])?.catch(() => { /* not allowed here */ }); } catch { /* not available */ }
      } else {
        try { kb?.unlock?.(); } catch { /* not available */ }
        // left by the browser's own key: remember it, and do not leave the game running unwatched
        if (this.settings.fullscreen) { this.settings.fullscreen = false; saveSettings(this.settings); }
        if (this.playing()) this.push(new PauseScreen(this));
      }
      this.renderer.resize();
    });
    window.addEventListener('blur', () => { if (this.playing()) this.push(new PauseScreen(this)); });
    window.addEventListener('paste', e => {
      const top = this.top() as (Screen & { paste?: (s: string) => void }) | undefined;
      const text = e.clipboardData?.getData('text') ?? '';
      if (top?.paste && text) { top.paste(text); e.preventDefault(); }
    });
    this.wireNoteBox();
  }

  // ------------------------------------------------------------ screens
  top(): Screen | undefined { return this.stack[this.stack.length - 1]; }
  /** 'play' while the game itself has the input */
  screenName(): string { return this.top()?.name ?? (this.run ? 'play' : 'none'); }
  playing(): boolean { return !!this.run && !this.run.over && this.stack.length === 0; }
  push(s: Screen): void { this.stack.push(s); s.enter?.(); this.input.clearPressed(); this.sceneChanged(); }
  pop(): void { const s = this.stack.pop(); s?.leave?.(); this.top()?.enter?.(); this.input.clearPressed(); this.sceneChanged(); }
  replace(s: Screen): void { const o = this.stack.pop(); o?.leave?.(); this.stack.push(s); s.enter?.(); this.input.clearPressed(); }
  private clearStack(): void { while (this.stack.length) this.stack.pop()!.leave?.(); }
  /** Close every screen and go back to playing. */
  resume(): void { this.clearStack(); this.input.release(); this.audio.ui('resume'); this.last = performance.now(); this.sceneChanged(); }
  toTitle(message = ''): void {
    this.clearStack(); this.run = null;
    const t = new TitleScreen(this); t.message = message;
    this.push(t);
  }
  openMap(route: boolean): void { if (!this.run) return; this.clearStack(); this.push(new MapScreen(this, route)); this.audio.ui('pause'); }

  // ------------------------------------------------------------ runs
  /** Start a run. A given seed is played exactly as written; with none, a new world is drawn from the player's pool. */
  newRun(seed?: string): void {
    const s = seed && seed.trim() ? seed
      : seedFor(randomSeedString((Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0), this.settings.allUnlocked ? FULL_POOL : profilePool(this.profile));
    this.begin(newRun(generateWorld(s)));
    this.saveNow();
  }
  continueRun(): boolean {
    const save = loadSave();
    if (!save) return false;
    try {
      const world = generateWorld(save.seed);
      // a save only fits the world it was made in; a newer build of the game may make a different world from the same seed
      const made = (save.extra as { world?: string } | undefined)?.world;
      if (made !== undefined && made !== worldMark(world)) throw new Error('the saved run belongs to a world this build no longer makes');
      this.begin(loadRun(world, save));
      return true;
    } catch (e) {
      console.warn('Everdelve: could not continue the saved run:', e);
      setAside(save); clearSave();
      this.toTitle('The saved run does not fit this version of the game, and has been put aside.');
      return false;
    }
  }
  private begin(run: Run): void {
    this.clearStack();
    this.run = run; this.endT = 0; this.ended = false; this.banked = null;
    this.renderer.setRun(run); this.renderer.resize();
    this.hud.reset(run);
    this.input.release();
    this.last = performance.now(); this.acc = 0;
    this.sceneChanged();
  }
  saveNow(): void {
    const run = this.run;
    if (!run || run.over || this.ended || this.banked) return;
    const s = saveRun(run);
    s.extra = { world: worldMark(run.world) };
    writeSave(s);
  }
  saveAndQuit(): void { this.saveNow(); this.toTitle('The run is saved.'); }
  /** The run is over, one way or another: bank it, drop the save, show what happened. */
  finishRun(kind: 'dead' | 'won' | 'abandon'): void {
    const run = this.run;
    if (!run || this.ended) return;
    const credit = this.bank(kind);
    this.ended = true;
    this.clearStack();
    this.push(new SummaryScreen(this, run, kind, credit));
    if (credit.unlocked.length) this.audio.ui('unlock');
  }
  /** Drop the save and count the run, once, the moment it ends (so closing the page then changes nothing). */
  private bank(kind: 'dead' | 'won' | 'abandon'): Credit {
    const run = this.run!;
    if (!this.banked) {
      clearSave();
      this.banked = creditRun(this.profile, { won: kind === 'won', died: kind === 'dead', bosses: run.stats.bosses, kills: run.stats.kills, rooms: run.stats.rooms, frames: run.frame });
    }
    return this.banked;
  }

  // ------------------------------------------------------------ sound
  /** Plug in the sound engine (any time, before or after start): it is brought up to date at once. */
  setAudio(engine: AudioPort): void {
    this.audio = engine;
    const s = this.settings;
    engine.setVolumes(s.master, s.sfx, s.music);
    if (this.unlocked) engine.unlock();
    this.scene = ''; this.sceneChanged();
  }

  // ------------------------------------------------------------ settings
  applySettings(): void {
    const s = this.settings;
    s.keys = this.input.keys; s.pad = this.input.pad;
    this.hud.flashes = s.flashes; this.hud.clock = s.clock;
    this.audio.setVolumes(s.master, s.sfx, s.music);
    // the world renderer may take these two; it is asked, not assumed
    (this.renderer as unknown as { setOptions?: (o: { shake: boolean; flashes: boolean }) => void }).setOptions?.({ shake: s.shake, flashes: s.flashes });
    saveSettings(s);
  }
  toggleFullscreen(): void { const want = !document.fullscreenElement; this.setFullscreen(want); this.settings.fullscreen = want; saveSettings(this.settings); }
  private setFullscreen(on: boolean): void {
    try {
      if (!on) { if (document.fullscreenElement) void document.exitFullscreen(); }
      else if (!document.fullscreenElement) void document.documentElement.requestFullscreen().catch(() => { /* refused (no key or click behind it): F11 still works */ });
    } catch { /* not available */ }
  }

  // ------------------------------------------------------------ notes
  private noteBox: HTMLElement | null = null; private noteText: HTMLTextAreaElement | null = null;
  private wireNoteBox(): void {
    this.noteBox = document.getElementById('note'); this.noteText = document.getElementById('noteText') as HTMLTextAreaElement | null;
    this.noteText?.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.closeNote(true); }
      else if (e.key === 'Escape') { e.preventDefault(); this.closeNote(false); }
    });
  }
  openNote(): void {
    const run = this.run;
    if (!run || !this.noteBox || !this.noteText) return;
    this.clearStack(); this.push(new NoteEntryScreen(this));
    const r = run.room, head = document.getElementById('noteHead');
    if (head) head.textContent = `Note: seed ${run.world.seed}, room ${r.id} (${r.role}, ${BIOMES[r.biome].name}), ${clockText(run.frame)}, ${WEAPONS[run.weapon].name}${run.mods.length ? ' + ' + run.mods.map(m => MODS[m].name).join(', ') : ''}, ${abilitiesHeld(run).map(a => ABILITIES[a].name).join(', ') || 'no abilities'}`;
    this.noteText.value = '';
    this.noteBox.style.display = 'block';
    this.noteText.focus();
    this.audio.ui('pause');
  }
  /** Close the note box, keeping what was typed or not. Also what tests call. */
  closeNote(keep: boolean, text?: string): void {
    if (!this.noteBox || !this.noteText) return;
    const t = (text ?? this.noteText.value).trim();
    this.noteBox.style.display = 'none';
    this.noteText.blur(); this.canvas.focus();
    if (keep && t && this.run) { addNote(makeNote(this.run, t)); this.hud.say('Note kept', COL.good); this.audio.ui('select'); } else this.audio.ui('back');
    if (this.top()?.name === 'note') this.pop();
    this.input.release();
    this.last = performance.now();
  }

  // ------------------------------------------------------------ the loop
  start(): void {
    const m = /[#&]seed=([A-Za-z0-9-]+)/.exec(location.hash);
    if (m) this.newRun(m[1]); else this.toTitle();
    this.renderer.resize();
    this.applySettings();
    this.last = performance.now();
    if (!this.manual) requestAnimationFrame(t => this.frame(t));
  }

  /** One simulation step with the given input word, and everything that follows from it. */
  tick(inp: number): void {
    const run = this.run;
    if (!run) return;
    this.renderer.beforeStep();
    stepRun(run, inp);
    this.renderer.afterStep();
    const p = run.player;
    this.audio.events(run.events, p.x, p.y);
    this.hud.onEvents(run, run.events);
    for (const e of run.events) {
      if (e.k === 'room') this.saveNow();
      else if (e.k === 'ability' && e.a !== undefined && !this.manual) this.push(new AbilityScreen(this, e.a));
      else if (e.k === 'pickup' && (e.s === 'core' || e.s === 'maxhp')) this.saveNow();
    }
    if (run.over && !this.ended) this.bank(run.over === 2 ? 'won' : 'dead');
    this.sceneChanged();
  }

  /** One 60 Hz step of whatever has the input. */
  step(): void {
    this.ui.t++;
    this.hud.step();
    const inp = this.input;
    if (inp.anyPress) {
      inp.anyPress = false;
      // (keys, mouse and touch have already asked from inside their own event, see input.onGesture; this is for
      // a gamepad, which has no DOM event. Asked on every press, not only the first: a browser does not count Esc
      // or a pad button as the gesture that lets sound start, so the engine may still be asleep)
      this.audio.unlock();
      if (!this.unlocked) { this.unlocked = true; this.applySettings(); if (this.settings.fullscreen) this.setFullscreen(true); }
    }
    if (inp.takeKey('F3')) { this.settings.perf = !this.settings.perf; saveSettings(this.settings); }
    const top = this.top();
    if (top) { top.update(inp.nav()); inp.clearPressed(); return; }
    const run = this.run;
    if (!run) { this.toTitle(); return; }
    if (run.over) {
      // let the moment land, then the summary
      // (the simulation does nothing once a run is over, but the renderer and the sound still get their steps, so what they started can play out)
      this.tick(0);
      if (++this.endT > (run.over === 2 ? 70 : 85)) this.finishRun(run.over === 2 ? 'won' : 'dead');
      inp.clearPressed();
      return;
    }
    if (inp.take('pause') || inp.takeKey('Escape')) { this.audio.ui('pause'); this.push(new PauseScreen(this)); return; }
    if (inp.take('map')) { this.openMap(false); return; }
    if (inp.take('route')) { this.openMap(true); return; }
    if (inp.take('note')) { this.openNote(); return; }
    inp.clearPressed();
    this.tick(inp.word());
  }

  private sceneChanged(): void {
    const run = this.run, top = this.top();
    let sc: AudioScene;
    if (!run) sc = { mode: 'title', biome: null, fight: 0, lowHealth: false, seed: 0 };
    else {
      const p = run.player, r = run.room;
      const boss = run.foes.some(f => f.boss >= 0 && f.hp > 0 && !f.sealed);
      const near = run.fight.state === 1 || run.fight.state === 2 || run.foes.some(f => f.awake && f.hp > 0 && Math.abs(f.x - p.x) < 240 && Math.abs(f.y - p.y) < 150);
      const fight = boss ? (r.id === run.world.finalRoom ? 3 : 2) : near ? 1 : 0;
      const mode = run.over === 2 ? 'won' : run.over === 1 || this.ended ? 'dead' : top && top.name !== 'ability' ? 'pause' : 'play';
      sc = { mode, biome: BIOMES[r.biome].key, fight: fight as 0 | 1 | 2 | 3, lowHealth: p.hp > 0 && p.hp <= 2, seed: run.world.seedN };
    }
    const key = `${sc.mode}|${sc.biome}|${sc.fight}|${sc.lowHealth}|${sc.seed}`;
    if (key !== this.scene) { this.scene = key; this.audio.setScene(sc); }
  }

  private frame(t: number): void {
    const dt = Math.max(0, Math.min(100, t - this.last));
    this.last = t;
    this.frameMs.push(dt); if (this.frameMs.length > 240) this.frameMs.shift();
    this.input.poll();
    this.acc += dt;
    let n = 0;
    if (this.manual) this.acc = 0; // someone else is stepping the game
    while (this.acc >= STEP && n < 5) { this.step(); this.acc -= STEP; n++; }
    if (n === 5) this.acc = 0;
    this.draw(this.playing() ? this.acc / STEP : 1);
    this.audio.tick();
    this.frames++;
    requestAnimationFrame(tt => this.frame(tt));
  }

  /** Draw everything: the world if there is one to see, then the interface over it. */
  draw(alpha = 1): void {
    const r = this.renderer, g = r.ctx, run = this.run;
    const covered = this.stack.some(s => s.opaque);
    if (run && !covered) r.draw(alpha);
    else { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, this.canvas.width, this.canvas.height); }
    const t0 = performance.now();
    const ui = this.ui;
    ui.begin(r);
    if (run && !covered) {
      // the HUD belongs to play: under a menu or the map it would only be clutter
      if (!this.stack.length || this.top()!.name === 'ability') {
        const cam = typeof r.camX === 'number' && typeof r.camY === 'number' ? { x: r.camX, y: r.camY, s: r.ts / 16 / ui.k } : null;
        this.hud.draw(ui, run, this.input, this.stack.length > 0, cam);
      }
      if (run.over && !this.ended) ui.shade(Math.min(0.6, this.endT / 120), run.over === 2 ? '#fff4d0' : COL.ink);
    }
    for (const s of this.stack) s.draw(ui);
    if (this.settings.perf) this.drawPerf(ui);
    ui.end();
    this.uiMs.push(performance.now() - t0); if (this.uiMs.length > 240) this.uiMs.shift();
  }
  private drawPerf(ui: UI): void {
    const f = this.frameMs, u = this.uiMs;
    if (!f.length) return;
    const avg = f.reduce((a, b) => a + b, 0) / f.length, worst = Math.max(...f), uavg = u.length ? u.reduce((a, b) => a + b, 0) / u.length : 0;
    const late = f.filter(x => x > 20).length;
    ui.text(`${(1000 / avg).toFixed(0)} fps  ${avg.toFixed(1)} ms  worst ${worst.toFixed(0)}  late ${late}/${f.length}  ui ${uavg.toFixed(2)} ms`, ui.W - 6, this.settings.clock ? 17 : 6, worst > 34 ? COL.bad : COL.good, { align: 2, outline: true });
  }

  // ------------------------------------------------------------ for tests and screenshots
  debug = {
    /** Start a run on exactly this seed. */
    start: (seed: string) => { this.newRun(seed); },
    /** Jump to a screen by name. */
    goto: (name: string) => {
      const run = this.run;
      const needRun = () => { if (!this.run) this.newRun('EVERDELVE'); return this.run!; };
      switch (name) {
        case 'title': this.toTitle(); break;
        case 'play': if (this.run) this.resume(); else this.newRun('EVERDELVE'); break;
        case 'pause': needRun(); this.clearStack(); this.push(new PauseScreen(this)); break;
        case 'map': needRun(); this.clearStack(); this.push(new MapScreen(this, false)); break;
        case 'route': needRun(); this.clearStack(); this.push(new MapScreen(this, true)); break;
        case 'settings': this.push(new SettingsScreen(this)); break;
        case 'keys': this.push(new BindScreen(this, 'keys')); break;
        case 'pad': this.push(new BindScreen(this, 'pad')); break;
        case 'collection': this.push(new CollectionScreen(this)); break;
        case 'seed': this.push(new SeedScreen(this)); break;
        case 'notes': this.push(new NotesScreen(this)); break;
        case 'ability': { const r2 = needRun(); this.clearStack(); const a = r2.world.abilities[0]; grantAbility(r2.player, a, ABILITIES[a].active); this.push(new AbilityScreen(this, a)); break; }
        case 'dead': { const r2 = needRun(); r2.player.hp = 0; r2.over = 1; r2.causeOfDeath = 'enemy'; this.finishRun('dead'); break; }
        case 'won': { const r2 = needRun(); r2.over = 2; this.finishRun('won'); break; }
        default: throw new Error('no such screen: ' + name + (run ? '' : ''));
      }
    },
    /** Give the next n abilities of this world, in order. */
    grant: (n = 1) => { const run = this.run; if (!run) return; for (const a of run.world.abilities) { if (n <= 0) break; if (!(run.player.abil & (1 << a))) { grantAbility(run.player, a, ABILITIES[a].active); n--; } } },
    setHp: (hp: number, max?: number) => { if (this.run) { if (max) this.run.player.maxHp = max; this.run.player.hp = hp; } },
    loadout: (weapon: number, mods: number[]) => { if (this.run) setLoadout(this.run, weapon, mods); },
    cores: (n: number) => { if (this.run) this.run.cores = n; },
    /** Hurt the player through the simulation's own rule (enough of it is a real death). */
    hurt: (n = 1, hazard = false) => { const run = this.run; if (run && !run.over) { run.player.inv = 0; hurtPlayer(run, n, run.player.x, hazard); } },
    /**
     * What drawing costs, in ms per frame, each forced through to pixels: the world alone, then the
     * world with the interface as it stands now (HUD, or whatever screen is up).
     */
    bench: (n = 120) => {
      const g = this.renderer.ctx, run = this.run;
      const time = (f: () => void) => { const t0 = performance.now(); for (let i = 0; i < n; i++) { f(); g.getImageData(0, 0, 1, 1); } return (performance.now() - t0) / n; };
      const covered = this.stack.some(s => s.opaque);
      const world = run && !covered ? time(() => this.renderer.draw(1)) : time(() => { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, this.canvas.width, this.canvas.height); });
      const all = time(() => { this.ui.t++; this.draw(1); });
      return { world, all, ui: all - world };
    },
    /** Mark rooms as seen (all, or the first n along the intended route) and note their obstacles. */
    reveal: (n = 9999) => {
      const run = this.run; if (!run) return;
      const order = [...new Set(run.world.route.flatMap(s => s.path))];
      const ids = n >= 9999 ? run.world.rooms.map(r => r.id) : order.slice(0, n);
      for (const id of ids) { run.visited[id] = 1; const g = run.world.rooms[id].gate; if (g) run.gateSeen[g.id] = 1; }
    },
    /** Put the player in a room (at its feature spot, or at x,y). */
    tp: (room: number, x?: number, y?: number) => {
      const run = this.run; if (!run) return;
      enterRoom(run, room);
      const r = run.room; run.player.x = x ?? r.spot.x; run.player.y = y ?? r.spot.y - 12; run.player.vx = 0; run.player.vy = 0;
      this.hud.onEvents(run, [{ k: 'room', x: 0, y: 0, a: room }]);
    },
    /** What a test needs to know about where things stand. */
    state: () => {
      const run = this.run;
      return {
        screen: this.screenName(), seed: run?.world.seed ?? null, room: run?.roomId ?? -1, x: run?.player.x ?? 0, y: run?.player.y ?? 0, hp: run?.player.hp ?? 0,
        frame: run?.frame ?? 0, over: run?.over ?? 0, weapon: run?.weapon ?? -1, mods: run?.mods.slice() ?? [], abil: run?.player.abil ?? 0, cores: run?.cores ?? 0,
        ui: { W: this.ui.W, H: this.ui.H, k: this.ui.k }, marks: this.profile.marks, unlocked: this.profile.unlocked,
      };
    },
    /** Average and worst cost of drawing the interface over the last frames, in milliseconds. */
    uiCost: () => { const u = this.uiMs; return u.length ? { avg: u.reduce((a, b) => a + b, 0) / u.length, max: Math.max(...u), n: u.length } : { avg: 0, max: 0, n: 0 }; },
  };
}
