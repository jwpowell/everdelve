// Every screen that is not the game itself: title, seed entry, the pool, settings, key and button
// binding, pause, questions, the ability panel, the end-of-run summary and the playtest notes.
import { UI, COL, BIOME_TINT } from './ui';
import { textWidth, fitText, wrapText } from './font';
import { Menu, Item, ROW_H } from './menu';
import { drawBackdrop } from './backdrop';
import { ICON, ABILITY_ICON, WEAPON_ICON, MOD_ICON, PART_ICON } from './icons';
import { howText, slotAction } from './hud';
import type { Screen } from './screen';
import type { Game } from '../game/game';
import { Nav, ACTIONS, ACTION_LABEL, Action, keyName, padName } from '../game/input';
import { ABILITIES, N_AB } from '../core/consts';
import { WEAPONS, MODS, MAX_MODS } from '../sim/arms';
import { BIOMES } from '../gen/biomes';
import { parseSeed, poolEq, FULL_POOL, PART_NAMES, N_WP, N_MD, UNLOCK_ORDER, Pool, poolSize } from '../core/pool';
import { profilePool, marksToNext, MARK_RULE, PART_DESC, Credit, eraseProfile, newProfile } from '../game/meta';
import { clockText, abilitiesHeld, loadNotes, notesAsText, clearNotes, download, copyText, Note } from '../game/notes';
import { saveSettings, loadSave, storageWorks } from '../game/store';
import { Run } from '../sim/run';

const onOff = (b: boolean) => (b ? 'On' : 'Off');
const pop = (m: number) => { let n = 0; for (; m; m &= m - 1) n++; return n; };
/** At most n lines; if some were cut, the last one says so. */
function clamp(lines: string[], n: number): string[] {
  if (lines.length <= n) return lines;
  const out = lines.slice(0, n);
  out[n - 1] = out[n - 1].replace(/[\s.,;:]+$/, '') + '\u2026';
  return out;
}

function menuFor(game: Game, items: Item[]): Menu {
  const m = new Menu(items);
  m.onSound = k => game.audio.ui(k);
  return m;
}
function footer(ui: UI, game: Game, parts: [string, string][]): void {
  let x = 8; const y = ui.H - 14;
  for (const [key, what] of parts) { x += ui.keycap(key, x, y) + 3; x += ui.text(what, x, y + 1, COL.dim) + 9; }
  void game;
}
const okKey = (game: Game) => (game.input.lastDevice === 'pad' ? 'A' : 'Enter');
const backKey = (game: Game) => (game.input.lastDevice === 'pad' ? 'B' : 'Esc');

function poolText(p: Pool): string {
  if (poolEq(p, FULL_POOL)) return 'drawn from everything';
  return `drawn from ${pop(p.ab)} abilities, ${pop(p.wp)} weapons, ${pop(p.md)} modifiers and ${pop(p.parts)} rare enemy parts`;
}

// ------------------------------------------------------------------ title
export class TitleScreen implements Screen {
  name = 'title'; opaque = true;
  private menu: Menu;
  message = '';
  constructor(private game: Game) { this.menu = this.build(); }
  private build(): Menu {
    const g = this.game, save = loadSave();
    const items: Item[] = [];
    if (save) items.push({ label: 'Continue', value: () => clockText(save.frame), act: () => g.continueRun(), hint: `Pick up the run you left: seed ${save.seed}, ${pop(save.player.abil)} abilit${pop(save.player.abil) === 1 ? 'y' : 'ies'} found.` });
    items.push({ label: 'New run', act: () => (save ? g.push(new ConfirmScreen(g, 'Start a new run?', 'The run you left will be lost.', 'Start anew', () => g.newRun())) : g.newRun()), hint: () => (g.settings.allUnlocked ? 'A new world, drawn from everything (playtester switch is on).' : `A new world, ${poolText(profilePool(g.profile))}.`) });
    items.push({ label: 'Enter a seed', act: () => g.push(new SeedScreen(g)), hint: 'Play a particular world. The same seed is always the same world.' });
    items.push({ label: 'The pool', value: () => `${poolSize(profilePool(g.profile))}/${poolSize(FULL_POOL)}`, act: () => g.push(new CollectionScreen(g)), hint: 'What new worlds are made from, and what has yet to join.' });
    items.push({ label: 'Settings', act: () => g.push(new SettingsScreen(g)), hint: 'Sound, display, keys and buttons, playtest switches.' });
    items.push({ label: 'Playtest notes', value: () => String(loadNotes().length), act: () => g.push(new NotesScreen(g)), hint: 'Read and export the notes written during runs.' });
    return menuFor(g, items);
  }
  enter(): void { const sel = this.menu.sel; this.menu = this.build(); this.menu.select(Math.min(sel, this.menu.items.length - 1)); }
  update(nav: Nav): void { this.menu.update(nav); }
  draw(ui: UI): void {
    const W = ui.W, H = ui.H;
    drawBackdrop(ui);
    // the name
    const name = 'EVERDELVE', sc = 4, tw = textWidth(name) * sc, tx = (W - tw) >> 1, ty = Math.round(H * 0.13);
    ui.text(name, tx + 2, ty + 3, COL.ink, { scale: sc, alpha: 0.8 });
    ui.text(name, tx, ty, '#ffe9b8', { scale: sc });
    const c = ui.g; c.save(); c.beginPath(); c.rect(0, ty + 16, W, 30); c.clip();
    ui.text(name, tx, ty, '#ffb648', { scale: sc }); c.restore();
    ui.rect(tx, ty + 33, tw, 1, '#ffb648', 0.7);
    ui.icon(ICON.sigil, (W >> 1) - 3, ty + 30, '#ffe9b8');
    ui.text('every delve is a new world', W / 2, ty + 41, COL.dim, { align: 1 });
    // the menu
    const mw = 190, rows = this.menu.items.length, mx = (W - mw) >> 1, my = Math.round(H * 0.47);
    ui.panel(mx - 6, my - 6, mw + 12, rows * ROW_H + 11);
    this.menu.draw(ui, mx, my, mw);
    const hint = this.message || this.menu.hint();
    const lines = wrapText(hint, Math.min(W - 40, 330));
    lines.forEach((l, i) => ui.text(l, W / 2, my + rows * ROW_H + 12 + i * 10, this.message ? COL.accent : COL.dim, { align: 1 }));
    footer(ui, this.game, [['\u2191\u2193', 'choose'], [okKey(this.game), 'accept']]);
    const p = this.game.profile;
    if (!storageWorks()) ui.text('This browser will not let the game keep anything between visits.', W - 8, H - 13, COL.bad, { align: 2 });
    else if (p.runs > 0) ui.text(`${p.runs} run${p.runs === 1 ? '' : 's'}  \u2022  ${p.wins} won` + (p.bestWin > 0 ? `  \u2022  best ${clockText(p.bestWin)}` : ''), W - 8, H - 13, COL.faint, { align: 2 });
  }
}

// ------------------------------------------------------------------ seed entry
export class SeedScreen implements Screen {
  name = 'seed'; opaque = true;
  text = '';
  constructor(private game: Game) {}
  enter(): void {
    const inp = this.game.input;
    inp.textMode = true;
    inp.onRawKey = (code, key, ctrl) => {
      if (ctrl || this.game.top() !== this) return false; // paste and friends; and nothing while a question is up
      if (code === 'Backspace') { this.text = this.text.slice(0, -1); this.game.audio.ui('type'); return true; }
      if (key.length === 1 && /[A-Za-z0-9-]/.test(key)) { this.add(key); return true; }
      return key.length === 1; // swallow other printable keys so they do nothing
    };
  }
  leave(): void { this.game.input.onRawKey = null; this.game.input.textMode = false; }
  add(s: string): void {
    const t = (this.text + s.toUpperCase().replace(/[^A-Z0-9-]/g, '')).slice(0, 21);
    if (t !== this.text) { this.text = t; this.game.audio.ui('type'); }
  }
  /** pasted text (Ctrl+V) arrives here */
  paste(s: string): void { if (this.game.top() !== this) return; this.text = ''; this.add(s.trim()); }
  update(nav: Nav): void {
    if (nav.back) { this.game.audio.ui('back'); this.game.pop(); return; }
    if (nav.ok) {
      const g = this.game, go = () => g.newRun(this.text || undefined, this.text !== '');
      g.audio.ui('select');
      if (loadSave()) g.push(new ConfirmScreen(g, 'Start a new run?', 'The run you left will be lost.', 'Start anew', go)); else go();
    }
  }
  draw(ui: UI): void {
    const W = ui.W, H = ui.H;
    drawBackdrop(ui, true); ui.shade(0.45);
    const w = Math.min(360, W - 40), x = (W - w) >> 1, y = Math.round(H * 0.2);
    ui.panel(x, y, w, 132);
    ui.text('ENTER A SEED', x + 10, y + 9, COL.accent);
    ui.text('Type it, or paste it with Ctrl+V.', x + 10, y + 22, COL.dim);
    ui.rect(x + 10, y + 38, w - 20, 26, '#04050a'); ui.frame(x + 10, y + 38, w - 20, 26, COL.lineHi);
    const shown = this.text, sc = textWidth(shown) * 2 > w - 36 ? 1 : 2;
    const tw = ui.text(shown, x + 18, y + (sc === 2 ? 43 : 47), COL.text, { scale: sc });
    if ((ui.t >> 4) & 1) ui.rect(x + 19 + tw + (shown ? sc : 0), y + 43, sc, 16, COL.accent);
    const p = parseSeed(this.text);
    let ly = y + 72;
    if (!this.text) { ui.text('Leave it empty for a world of your own.', x + 10, ly, COL.dim); }
    else {
      ui.text('World', x + 10, ly, COL.faint); ui.text(p.seed, x + 50, ly, COL.good); ly += 12;
      const cut = this.text.lastIndexOf('-');
      const badCode = cut >= 0 && poolEq(p.pool, FULL_POOL) && this.text.slice(cut + 1).length > 0 && p.seed.indexOf('-') < 0;
      for (const l of wrapText(badCode ? 'The part after the dash is not a pool code, so the whole thing is read as one name.' : 'This world is ' + poolText(p.pool) + '.', w - 20)) { ui.text(l, x + 10, ly, badCode ? COL.accent : COL.dim); ly += 10; }
    }
    ui.text('A seed alone decides its world, whatever you have unlocked.', x + 10, y + 116, COL.faint);
    footer(ui, this.game, [['Enter', this.text ? 'delve' : 'random world'], ['Esc', 'back']]);
  }
}

// ------------------------------------------------------------------ the pool
interface Entry { kind: 'ab' | 'wp' | 'md' | 'parts'; id: number; name: string; desc: string; icon: string[]; col: string; }
export class CollectionScreen implements Screen {
  name = 'collection'; opaque = true;
  private cols: Entry[][];
  private c = 0; private r = 0;
  constructor(private game: Game) {
    this.cols = [
      ABILITIES.map(a => ({ kind: 'ab' as const, id: a.id, name: a.name, desc: a.desc, icon: ABILITY_ICON[a.id], col: COL.ability })),
      WEAPONS.map((w, i) => ({ kind: 'wp' as const, id: i, name: w.name, desc: w.desc, icon: WEAPON_ICON[i], col: COL.weapon })),
      MODS.map((m, i) => ({ kind: 'md' as const, id: i, name: m.name, desc: m.desc, icon: MOD_ICON[i], col: COL.mod })),
      PART_NAMES.map((n, i) => ({ kind: 'parts' as const, id: i, name: n, desc: PART_DESC[i], icon: PART_ICON[i], col: COL.part })),
    ];
    void N_AB; void N_WP; void N_MD;
  }
  update(nav: Nav): void {
    const g = this.game;
    if (nav.back || nav.ok) { g.audio.ui('back'); g.pop(); return; }
    const before = this.c * 100 + this.r;
    if (nav.left) this.c = (this.c + 3) % 4;
    if (nav.right) this.c = (this.c + 1) % 4;
    const n = this.cols[this.c].length;
    if (nav.up) this.r = (Math.min(this.r, n - 1) + n - 1) % n;
    if (nav.down) this.r = (Math.min(this.r, n - 1) + 1) % n;
    this.r = Math.min(this.r, n - 1);
    if (before !== this.c * 100 + this.r) g.audio.ui('move');
  }
  draw(ui: UI): void {
    const g = this.game, W = ui.W, H = ui.H, pool = profilePool(g.profile);
    drawBackdrop(ui, true); ui.shade(0.6);
    ui.text('THE POOL', 10, 8, COL.accent);
    const have = poolSize(pool), all = poolSize(FULL_POOL);
    ui.text(`${have} of ${all} in`, 10 + textWidth('THE POOL') + 10, 8, COL.dim);
    const next = marksToNext(g.profile);
    ui.text(next > 0 ? `${g.profile.marks} marks  \u2022  next addition in ${next}` : 'Everything has joined the pool', W - 10, 8, next > 0 ? COL.dim : COL.good, { align: 2 });
    const heads = ['ABILITIES', 'WEAPONS', 'MODIFIERS', 'ENEMY PARTS'];
    const colW = Math.floor((W - 20) / 4), top = 34, rowH = Math.max(10, Math.min(12, Math.floor((H - top - 58) / 14)));
    for (let c = 0; c < 4; c++) {
      const x = 10 + c * colW;
      ui.text(heads[c], x + 2, 22, COL.faint);
      ui.rect(x, 31, colW - 6, 1, COL.line);
      this.cols[c].forEach((e, r) => {
        const y = top + r * rowH, inPool = (pool[e.kind] & (1 << e.id)) !== 0, on = c === this.c && r === this.r;
        if (on) { ui.rect(x, y - 1, colW - 6, rowH, COL.row); ui.rect(x, y - 1, 2, rowH, COL.accent); }
        if (inPool) { ui.icon(e.icon, x + 5, y + (e.icon.length > 7 ? -1 : 0), e.col); ui.text(fitText(e.name, colW - 26), x + 18, y, on ? COL.accent : COL.text); }
        else { ui.icon(ICON.lock, x + 5, y, '#4a4f66'); ui.text('? ? ?', x + 18, y, on ? COL.dim : COL.faint); }
      });
    }
    // the chosen entry
    const e = this.cols[this.c][Math.min(this.r, this.cols[this.c].length - 1)], inPool = (pool[e.kind] & (1 << e.id)) !== 0;
    const py = H - 54;
    ui.panel(8, py, W - 16, 36);
    if (inPool) {
      ui.icon(e.icon, 16, py + 6, e.col, 2);
      ui.text(e.name, 40, py + 6, e.col);
      wrapText(e.desc, W - 66).slice(0, 2).forEach((l, i) => ui.text(l, 40, py + 17 + i * 9, COL.text));
    } else {
      ui.icon(ICON.lock, 18, py + 8, '#5a6078', 2);
      ui.text('Not in the pool yet', 40, py + 6, COL.dim);
      const order = UNLOCK_ORDER.findIndex(u => u.kind === e.kind && u.id === e.id) - g.profile.unlocked;
      ui.text(order === 0 ? 'This is the next thing to join.' : `${order} other${order === 1 ? '' : 's'} will join before it.`, 40, py + 17, COL.faint);
    }
    ui.text(fitText(g.settings.allUnlocked ? 'Playtester switch is on: new runs draw from everything.' : 'Wardens beaten earn marks; marks add to the pool.', W - 170), W - 8, H - 13, COL.faint, { align: 2 });
    footer(ui, g, [['\u2190\u2191\u2193\u2192', 'look'], [backKey(g), 'back']]);
  }
}

// ------------------------------------------------------------------ settings
export class SettingsScreen implements Screen {
  name = 'settings'; opaque = false;
  private menu: Menu;
  constructor(private game: Game) {
    const g = game, s = g.settings;
    const vol = (key: 'master' | 'sfx' | 'music', label: string): Item => ({
      label, level: () => s[key], adjust: d => { s[key] = Math.round(Math.max(0, Math.min(1, s[key] + d * 0.1)) * 10) / 10; g.applySettings(); },
    });
    const flag = (key: 'shake' | 'clock' | 'perf' | 'allUnlocked', label: string, hint: string): Item => ({ label, value: () => onOff(s[key]), adjust: () => { s[key] = !s[key]; g.applySettings(); }, hint });
    this.menu = menuFor(g, [
      { label: 'Sound', header: true },
      vol('master', 'Overall volume'), vol('sfx', 'Effects'), vol('music', 'Music'),
      { label: 'Display', header: true },
      flag('shake', 'Screen shake', 'Whether hard hits jolt the view.'),
      { label: 'Flashes', value: () => (s.flashes ? 'Full' : 'Reduced'), adjust: () => { s.flashes = !s.flashes; g.applySettings(); }, hint: 'Reduced: no screen flashes or blinking warnings.' },
      { label: 'Fullscreen', value: () => onOff(!!document.fullscreenElement), adjust: () => g.toggleFullscreen(), act: () => g.toggleFullscreen(), hint: 'Remembered for next time. From a gamepad the browser may refuse; F11 does the same.' },
      flag('clock', 'Run clock', 'Show the time played, top right.'),
      flag('perf', 'Frame-time readout', 'Show how long frames take, for checking the game holds 60 a second.'),
      { label: 'Controls', header: true },
      { label: 'Keyboard', value: () => '\u25b6', act: () => g.push(new BindScreen(g, 'keys')), hint: 'Change which key does what.' },
      { label: 'Gamepad', value: () => (g.input.padConnected ? '\u25b6' : 'none found  \u25b6'), act: () => g.push(new BindScreen(g, 'pad')), hint: 'Change which button does what. Press any button to wake a pad.' },
      { label: 'Playtest', header: true },
      flag('allUnlocked', 'Everything unlocked', 'New runs are drawn from the whole pool, whatever has been earned. Earned progress is kept.'),
      { label: 'Playtest notes', value: () => String(loadNotes().length), act: () => g.push(new NotesScreen(g)), hint: 'Read and export notes.' },
      { label: 'Erase progress', act: () => g.push(new ConfirmScreen(g, 'Erase all progress?', 'The pool returns to where it began. Settings and notes are kept.', 'Erase', () => { eraseProfile(); g.profile = newProfile(); })), hint: 'Puts the pool back to its starting state.', color: COL.bad },
      { label: 'Back', act: () => g.pop() },
    ]);
  }
  update(nav: Nav): void {
    if (nav.back) { this.game.audio.ui('back'); this.game.pop(); return; }
    this.menu.update(nav);
  }
  draw(ui: UI): void {
    const W = ui.W, H = ui.H;
    if (!this.game.run) drawBackdrop(ui, true);
    ui.shade(this.game.run ? 0.86 : 0.72);
    const w = Math.min(300, W - 40), x = (W - w) >> 1, rows = Math.min(this.menu.items.length, Math.floor((H - 74) / ROW_H)), y = 30;
    ui.text('SETTINGS', x, 12, COL.accent);
    ui.panel(x - 6, y - 6, w + 12, rows * ROW_H + 11);
    this.menu.draw(ui, x, y, w, rows);
    wrapText(this.menu.hint(), w).slice(0, 2).forEach((l, i) => ui.text(l, x, y + rows * ROW_H + 10 + i * 10, COL.dim));
    footer(ui, this.game, [['\u2191\u2193', 'choose'], ['\u2190\u2192', 'change'], [backKey(this.game), 'back']]);
  }
}

// ------------------------------------------------------------------ keys and buttons
export class BindScreen implements Screen {
  name: string; opaque = false;
  private row = 0; private slot = 0;
  private waiting = false; private waitT = 0;
  constructor(private game: Game, private dev: 'keys' | 'pad') { this.name = dev === 'keys' ? 'bindKeys' : 'bindPad'; }
  private get rows(): number { return ACTIONS.length + 2; }
  leave(): void { this.game.input.captureKey = null; this.game.input.capturePad = null; }
  private cell(a: Action, slot: number): string {
    const inp = this.game.input;
    if (this.dev === 'keys') { const c = inp.keys[a][slot]; return c ? keyName(c) : ''; }
    const b = inp.pad[a][slot]; return b === undefined ? '' : padName(b);
  }
  private done(): void { this.waiting = false; this.game.input.captureKey = null; this.game.input.capturePad = null; this.game.input.release(); this.game.applySettings(); }
  update(nav: Nav): void {
    const g = this.game, inp = g.input;
    if (this.waiting) {
      // the capture callbacks do the work; a pad binding can be called off from the keyboard, or just times out
      if (++this.waitT > 480) { this.done(); g.audio.ui('back'); }
      return;
    }
    if (nav.back) { g.audio.ui('back'); g.pop(); return; }
    if (nav.up) { this.row = (this.row + this.rows - 1) % this.rows; g.audio.ui('move'); }
    if (nav.down) { this.row = (this.row + 1) % this.rows; g.audio.ui('move'); }
    if (nav.left || nav.right) { this.slot = 1 - this.slot; g.audio.ui('move'); }
    const a = ACTIONS[this.row];
    if (a && (inp.takeKey('Backspace') || inp.takeKey('Delete'))) {
      if (this.dev === 'keys') inp.unbindKey(a, this.slot); else inp.unbindPad(a, this.slot);
      g.applySettings(); g.audio.ui('back');
    }
    if (nav.ok) {
      if (this.row === ACTIONS.length) { if (this.dev === 'keys') inp.resetKeys(); else inp.resetPad(); g.applySettings(); g.audio.ui('select'); }
      else if (this.row === ACTIONS.length + 1) { g.audio.ui('back'); g.pop(); }
      else {
        this.waiting = true; this.waitT = 0; g.audio.ui('select');
        inp.release();
        if (this.dev === 'keys') inp.captureKey = code => { if (code !== 'Escape') { inp.bindKey(a, Math.min(this.slot, inp.keys[a].length), code); g.audio.ui('select'); } else g.audio.ui('back'); this.done(); };
        else {
          inp.capturePad = b => { inp.bindPad(a, Math.min(this.slot, inp.pad[a].length), b); g.audio.ui('select'); this.done(); };
          inp.captureKey = () => { g.audio.ui('back'); this.done(); };
        }
      }
    }
  }
  draw(ui: UI): void {
    const W = ui.W, H = ui.H, g = this.game;
    if (!g.run) drawBackdrop(ui, true);
    ui.shade(g.run ? 0.88 : 0.8);
    const w = Math.min(330, W - 30), x = (W - w) >> 1, rowH = Math.max(10, Math.min(12, Math.floor((H - 62) / this.rows))), y = 30;
    ui.text(this.dev === 'keys' ? 'KEYBOARD' : 'GAMEPAD', x, 12, COL.accent);
    if (this.dev === 'pad' && !g.input.padConnected) ui.text('no pad found: press a button on it', x + w, 12, COL.dim, { align: 2 });
    ui.panel(x - 6, y - 6, w + 12, this.rows * rowH + 11);
    const c1 = x + w - 130, c2 = x + w - 62;
    ACTIONS.forEach((a, r) => {
      const ry = y + r * rowH, on = r === this.row;
      if (on) { ui.rect(x, ry - 1, w, rowH, COL.row); ui.rect(x, ry - 1, 2, rowH, COL.accent); }
      ui.text(ACTION_LABEL[a], x + 8, ry, on ? COL.accent : COL.text);
      for (let s = 0; s < 2; s++) {
        const cx = s ? c2 : c1, hot = on && s === this.slot, label = this.cell(a, s);
        if (hot && this.waiting) ui.text(this.dev === 'keys' ? 'press a key\u2026' : 'press a button\u2026', cx, ry, (ui.t >> 3) & 1 ? COL.accent : COL.text);
        else if (label) ui.keycap(label, cx, ry - 1, hot);
        else ui.text('\u2014', cx + 2, ry, hot ? COL.accent : COL.faint);
        if (hot && !this.waiting) ui.frame(cx - 3, ry - 2, 62, rowH + 1, COL.accent, 0.6);
      }
    });
    const ry1 = y + ACTIONS.length * rowH, ry2 = ry1 + rowH;
    for (const [r, ry, label] of [[ACTIONS.length, ry1, 'Back to the defaults'], [ACTIONS.length + 1, ry2, 'Done']] as [number, number, string][]) {
      const on = this.row === r;
      if (on) { ui.rect(x, ry - 1, w, rowH, COL.row); ui.rect(x, ry - 1, 2, rowH, COL.accent); }
      ui.text(label, x + 8, ry, on ? COL.accent : COL.text);
    }
    ui.text('Arrows, Enter and Esc always work in menus, whatever is bound.', x, y + this.rows * rowH + 9, COL.faint);
    footer(ui, g, this.waiting ? [['Esc', 'leave it as it was']] : [[okKey(g), 'change'], ['Bksp', 'clear'], ['\u2190\u2192', 'which slot'], [backKey(g), 'back']]);
  }
}

// ------------------------------------------------------------------ a question
export class ConfirmScreen implements Screen {
  name = 'confirm';
  private menu: Menu;
  constructor(private game: Game, private title: string, private detail: string, yes: string, onYes: () => void) {
    this.menu = menuFor(game, [
      { label: 'No, go back', act: () => game.pop() },
      { label: yes, act: () => { game.pop(); onYes(); }, color: COL.bad },
    ]);
  }
  update(nav: Nav): void { if (nav.back) { this.game.audio.ui('back'); this.game.pop(); return; } this.menu.update(nav); }
  draw(ui: UI): void {
    const W = ui.W, H = ui.H, w = Math.min(280, W - 40), x = (W - w) >> 1;
    ui.shade(0.6);
    const lines = wrapText(this.detail, w - 20), h = 50 + lines.length * 10, y = (H - h) >> 1;
    ui.panel(x, y, w, h, COL.lineHi);
    ui.text(this.title, x + 10, y + 9, COL.accent);
    lines.forEach((l, i) => ui.text(l, x + 10, y + 22 + i * 10, COL.text));
    this.menu.draw(ui, x + 6, y + 24 + lines.length * 10, w - 12);
  }
}

// ------------------------------------------------------------------ pause
function drawLoadout(ui: UI, game: Game, run: Run, x: number, y: number, w: number, h: number): void {
  const p = run.player, inp = game.input;
  let ly = y;
  ui.text('ABILITIES', x, ly, COL.faint); ly += 11;
  const held = abilitiesHeld(run);
  if (!held.length) { ui.text('None yet. Shrines hold them.', x, ly, COL.dim); ly += 12; }
  for (const a of held) {
    if (ly > y + h - 60) break;
    ui.icon(ABILITY_ICON[a], x, ly, COL.ability);
    ui.text(ABILITIES[a].name, x + 13, ly, COL.ability);
    const act = slotAction(p, a);
    if (act) ui.keycap(inp.label(act), x + 17 + textWidth(ABILITIES[a].name), ly - 1);
    ly += 10;
    for (const l of wrapText(howText(a, inp, p), w - 13).slice(0, 2)) { ui.text(l, x + 13, ly, COL.dim); ly += 9; }
    ly += 2;
  }
  ly += 3;
  ui.text('WEAPON', x, ly, COL.faint); ly += 11;
  ui.icon(WEAPON_ICON[run.weapon], x, ly, COL.weapon); ui.text(WEAPONS[run.weapon].name, x + 13, ly, COL.weapon); ly += 10;
  for (const l of wrapText(WEAPONS[run.weapon].desc, w - 13).slice(0, 2)) { ui.text(l, x + 13, ly, COL.dim); ly += 9; }
  for (const m of run.mods) {
    if (ly > y + h - 9) break;
    ui.icon(MOD_ICON[m], x + 1, ly + 1, COL.mod);
    const nw = ui.text(MODS[m].name, x + 13, ly, COL.mod);
    ui.text(fitText(MODS[m].desc, w - 20 - nw), x + 18 + nw, ly, COL.dim); ly += 10;
  }
  if (!run.mods.length && ly <= y + h - 9) ui.text(`No modifiers (room for ${MAX_MODS}).`, x + 13, ly, COL.faint);
}

export class PauseScreen implements Screen {
  name = 'pause';
  private menu: Menu;
  private said = '';
  constructor(private game: Game) {
    const g = game;
    this.menu = menuFor(g, [
      { label: 'Resume', act: () => g.resume() },
      { label: 'Map', value: () => g.input.label('map'), act: () => g.openMap(false) },
      { label: 'Route and progression', value: () => g.input.label('route'), act: () => g.openMap(true), hint: 'Playtest: the intended order of everything in this world.' },
      { label: 'Write a note', value: () => g.input.label('note'), act: () => g.openNote(), hint: 'Playtest: saved with the seed, the room and what you carry.' },
      { label: 'Playtest notes', value: () => String(loadNotes().length), act: () => g.push(new NotesScreen(g)), hint: 'Playtest: read the notes so far, save them as a file.' },
      { label: 'Settings', act: () => g.push(new SettingsScreen(g)) },
      { label: 'Copy the seed', act: () => { copyText(g.run!.world.seed); this.said = 'Seed copied: ' + g.run!.world.seed; }, hint: () => this.said || 'Put this world\'s seed on the clipboard.' },
      { label: 'Save and quit', act: () => g.saveAndQuit(), hint: 'Keeps the run exactly as it is. "Continue" on the title brings it back.' },
      { label: 'Abandon the run', act: () => g.push(new ConfirmScreen(g, 'Abandon this run?', 'It ends here and cannot be continued.', 'Abandon', () => g.finishRun('abandon'))), color: COL.bad, hint: 'Ends the run for good.' },
    ]);
  }
  update(nav: Nav): void {
    const g = this.game;
    if (nav.back) { g.resume(); return; }
    if (g.input.take('map')) { g.openMap(false); return; }
    if (g.input.take('route')) { g.openMap(true); return; }
    if (g.input.take('note')) { g.openNote(); return; }
    this.menu.update(nav);
  }
  draw(ui: UI): void {
    const g = this.game, run = g.run!, W = ui.W, H = ui.H;
    ui.shade(0.74);
    ui.text('PAUSED', 12, 10, COL.accent, { scale: 2 });
    const r = run.room, b = BIOMES[r.biome];
    ui.text(b.name, W - 12, 8, BIOME_TINT[b.key] ?? COL.text, { align: 2 });
    ui.text(`seed ${run.world.seed}  \u2022  ${clockText(run.frame)}  \u2022  room ${r.id}`, W - 12, 19, COL.dim, { align: 2 });
    const mw = 168, my = 40, rows = this.menu.items.length;
    ui.panel(8, my - 6, mw + 12, rows * ROW_H + 11);
    this.menu.draw(ui, 14, my, mw);
    wrapText(this.menu.hint(), mw + 4).slice(0, 3).forEach((l, i) => ui.text(l, 12, my + rows * ROW_H + 12 + i * 10, COL.dim));
    const px = mw + 30, pw = W - px - 8, ph = H - my - 14;
    ui.panel(px, my - 6, pw, ph);
    drawLoadout(ui, g, run, px + 8, my, pw - 16, ph - 10);
    footer(ui, g, [['\u2191\u2193', 'choose'], [okKey(g), 'accept'], [backKey(g), 'resume']]);
  }
}

// ------------------------------------------------------------------ a new ability
export class AbilityScreen implements Screen {
  name = 'ability';
  private t = 0;
  constructor(private game: Game, private ability: number) {}
  update(nav: Nav): void {
    this.t++;
    if (this.t > 45 && (nav.ok || nav.back)) { this.game.audio.ui('select'); this.game.resume(); }
  }
  draw(ui: UI): void {
    const g = this.game, W = ui.W, H = ui.H, a = ABILITIES[this.ability], p = g.run!.player;
    const k = Math.min(1, this.t / 14);
    ui.shade(0.55 * k);
    const w = Math.min(300, W - 60), x = (W - w) >> 1;
    const how = wrapText(howText(this.ability, g.input, p), w - 24), desc = wrapText(a.desc, w - 24);
    const h = 70 + (how.length + desc.length) * 10, y = Math.round((H - h) / 2 - 10 + (1 - k) * 8);
    ui.panel(x, y, w, h, COL.ability);
    ui.text('NEW ABILITY', W / 2, y + 8, COL.faint, { align: 1 });
    const nw = textWidth(a.name) * 2;
    ui.icon(ABILITY_ICON[this.ability], W / 2 - nw / 2 - 26, y + 19, COL.ability, 2);
    ui.text(a.name, W / 2 - nw / 2, y + 21, COL.ability, { scale: 2 });
    let ly = y + 46;
    for (const l of desc) { ui.text(l, x + 12, ly, COL.text); ly += 10; }
    ly += 4;
    for (const l of how) { ui.text(l, x + 12, ly, COL.accent); ly += 10; }
    if (this.t > 45) { const kw = ui.keycapWidth(okKey(g)); ui.keycap(okKey(g), W / 2 - kw / 2 - 26, y + h - 15, (ui.t >> 4) & 1 ? true : false); ui.text('go on', W / 2 - kw / 2 + kw - 20, y + h - 14, COL.dim); }
  }
}

// ------------------------------------------------------------------ the end of a run
export class SummaryScreen implements Screen {
  name = 'summary'; opaque = true;
  private menu: Menu;
  private said = '';
  constructor(private game: Game, private run: Run, private kind: 'dead' | 'won' | 'abandon', private credit: Credit) {
    const g = game, seed = run.world.seed;
    this.menu = menuFor(g, [
      { label: 'New run', act: () => g.newRun() },
      { label: 'This world again', act: () => g.newRun(seed, true), hint: 'The same seed is the same world.' },
      { label: 'Copy the seed', act: () => { copyText(seed); this.said = 'Copied ' + seed; }, hint: () => this.said },
      { label: 'Title', act: () => g.toTitle() },
    ]);
  }
  update(nav: Nav): void { if (nav.back) { this.game.toTitle(); return; } this.menu.update(nav); }
  draw(ui: UI): void {
    const g = this.game, run = this.run, W = ui.W, H = ui.H, won = this.kind === 'won';
    drawBackdrop(ui, !won); ui.shade(won ? 0.45 : 0.62);
    const title = won ? 'THE HEART IS STILL' : this.kind === 'dead' ? 'THE DELVE ENDS' : 'RUN ABANDONED';
    const col = won ? COL.sigil : this.kind === 'dead' ? COL.bad : COL.dim;
    ui.text(title, W / 2, 10, col, { align: 1, scale: 2 });
    const r = run.room;
    const sub = won ? `You reached the bottom in ${clockText(run.frame)}.`
      : this.kind === 'dead' ? `Lost to ${run.causeOfDeath === 'hazard' ? 'a hazard' : 'an enemy'} in ${BIOMES[r.biome].name}, room ${r.id} (${r.role}).` : 'Left behind.';
    ui.text(sub, W / 2, 30, COL.text, { align: 1 });
    // ---- what happened ----
    const lw = Math.min(210, Math.floor(W * 0.48)), lx = Math.max(8, (W >> 1) - lw - 4), ty = 46, ph = H - ty - 64;
    ui.panel(lx, ty, lw, ph);
    let ly = ty + 7;
    const stat = (k: string, v: string, c: string = COL.text) => { ui.text(k, lx + 8, ly, COL.dim); ui.text(fitText(v, lw - 90), lx + lw - 8, ly, c, { align: 2 }); ly += 11; };
    const seen = run.visited.reduce((a, b) => a + b, 0);
    stat('Seed', run.world.seed, COL.accent);
    stat('Time', clockText(run.frame));
    stat('Rooms seen', `${seen} of ${run.world.rooms.length}`);
    stat('Sigils', `${run.cores} of ${run.world.coresNeeded}`, COL.sigil);
    stat('Wardens beaten', String(run.stats.bosses + (won ? 1 : 0)));
    stat('Enemies beaten', String(run.stats.kills));
    stat('Hits taken', String(run.stats.hurt));
    ly += 2;
    ui.text('Weapon', lx + 8, ly, COL.dim);
    ui.icon(WEAPON_ICON[run.weapon], lx + lw - 18 - textWidth(WEAPONS[run.weapon].name), ly - 1, COL.weapon);
    ui.text(WEAPONS[run.weapon].name, lx + lw - 8, ly, COL.weapon, { align: 2 }); ly += 11;
    if (run.mods.length) { ui.text('Modifiers', lx + 8, ly, COL.dim); ui.text(fitText(run.mods.map(m => MODS[m].name).join(', '), lw - 70), lx + lw - 8, ly, COL.mod, { align: 2 }); ly += 11; }
    const held = abilitiesHeld(run);
    ui.text('Abilities', lx + 8, ly, COL.dim);
    if (!held.length) ui.text('none', lx + lw - 8, ly, COL.faint, { align: 2 });
    else { let ax = lx + lw - 8 - held.length * 12; for (const a of held) { ui.icon(ABILITY_ICON[a], ax, ly - 1, COL.ability); ax += 12; } ly += 11; ui.text(fitText(held.map(a => ABILITIES[a].name).join(', '), lw - 16), lx + lw - 8, ly, COL.ability, { align: 2 }); }
    // ---- what joined the pool ----
    const rx = lx + lw + 8, rw = Math.min(lw, W - rx - 8);
    ui.panel(rx, ty, rw, ph);
    let ry = ty + 7;
    ui.text('THE POOL', rx + 8, ry, COL.faint);
    ui.text(`+${this.credit.marks} mark${this.credit.marks === 1 ? '' : 's'}`, rx + rw - 8, ry, this.credit.marks ? COL.accent : COL.faint, { align: 2 }); ry += 13;
    if (this.credit.unlocked.length) {
      ui.text('Joined the pool for runs to come:', rx + 8, ry, COL.text); ry += 12;
      for (const u of this.credit.unlocked) {
        if (ry > ty + ph - 22) break;
        const icon = u.kind === 'ab' ? ABILITY_ICON[u.id] : u.kind === 'wp' ? WEAPON_ICON[u.id] : u.kind === 'md' ? MOD_ICON[u.id] : PART_ICON[u.id];
        const c = u.kind === 'ab' ? COL.ability : u.kind === 'wp' ? COL.weapon : u.kind === 'md' ? COL.mod : COL.part;
        ui.icon(icon, rx + 8, ry, c); const nw = ui.text(u.name, rx + 21, ry, c); ui.text(u.what.toLowerCase(), rx + 26 + nw, ry, COL.faint); ry += 10;
        for (const l of clamp(wrapText(u.desc, rw - 30), this.credit.unlocked.length > 2 ? 2 : 3)) { ui.text(l, rx + 21, ry, COL.dim); ry += 9; }
        ry += 3;
      }
    } else {
      for (const l of wrapText(this.credit.toNext > 0 ? `Nothing new this time. ${this.credit.toNext} more mark${this.credit.toNext === 1 ? '' : 's'} for the next addition.` : 'Everything has already joined the pool.', rw - 16)) { ui.text(l, rx + 8, ry, COL.dim); ry += 10; }
    }
    const rule = wrapText(MARK_RULE, rw - 16);
    if (ry + 4 + rule.length * 9 <= ty + ph - 4) { ry = ty + ph - 5 - rule.length * 9; for (const l of rule) { ui.text(l, rx + 8, ry, COL.faint); ry += 9; } }
    // ---- what next ----
    const mw = 170, mx = (W - mw) >> 1, my = H - 58;
    this.menu.draw(ui, mx, my, mw);
    const hint = this.menu.hint();
    if (hint) ui.text(hint, mx + mw + 10, my + this.menu.sel * ROW_H + 1, COL.dim);
    void g;
  }
}

// ------------------------------------------------------------------ playtest notes
export class NotesScreen implements Screen {
  name = 'notes'; opaque = false;
  private menu: Menu;
  private notes: Note[] = [];
  private said = '';
  constructor(private game: Game) {
    const g = game;
    this.notes = loadNotes();
    const stamp = () => new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
    this.menu = menuFor(g, [
      { label: 'Save as a text file', act: () => { download(`everdelve-notes-${stamp()}.txt`, notesAsText(this.notes)); this.said = 'Saved to your downloads.'; }, disabled: () => !this.notes.length },
      { label: 'Save as JSON', act: () => { download(`everdelve-notes-${stamp()}.json`, JSON.stringify(this.notes, null, 2), 'application/json'); this.said = 'Saved to your downloads.'; }, disabled: () => !this.notes.length },
      { label: 'Copy them all', act: () => { copyText(notesAsText(this.notes)); this.said = 'Copied.'; }, disabled: () => !this.notes.length },
      { label: 'Delete them all', act: () => g.push(new ConfirmScreen(g, 'Delete every note?', 'Export them first if you want to keep them.', 'Delete', () => { clearNotes(); this.notes = []; })), color: COL.bad, disabled: () => !this.notes.length },
      { label: 'Back', act: () => g.pop() },
    ]);
  }
  enter(): void { this.notes = loadNotes(); }
  update(nav: Nav): void { if (nav.back) { this.game.audio.ui('back'); this.game.pop(); return; } this.menu.update(nav); }
  draw(ui: UI): void {
    const W = ui.W, H = ui.H, g = this.game;
    if (!g.run) drawBackdrop(ui, true);
    ui.shade(g.run ? 0.88 : 0.78);
    ui.text('PLAYTEST NOTES', 12, 10, COL.accent);
    ui.text(`${this.notes.length} kept`, 12 + textWidth('PLAYTEST NOTES') + 10, 10, COL.dim);
    const mw = 150;
    ui.panel(8, 26, mw + 12, this.menu.items.length * ROW_H + 11);
    this.menu.draw(ui, 14, 32, mw);
    ui.text(this.said || `Write one during a run with [${g.input.label('note')}].`, 12, 32 + this.menu.items.length * ROW_H + 12, this.said ? COL.good : COL.dim);
    const px = mw + 28, pw = W - px - 8, ph = H - 44;
    ui.panel(px, 26, pw, ph);
    let y = 33;
    if (!this.notes.length) ui.text('Nothing written yet.', px + 8, y, COL.dim);
    for (let i = this.notes.length - 1; i >= 0 && y < 26 + ph - 22; i--) {
      const n = this.notes[i];
      ui.text(fitText(`${n.seed}  room ${n.room} (${n.role})  ${n.time}  ${n.weapon}`, pw - 16), px + 8, y, COL.faint); y += 10;
      for (const l of wrapText(n.text, pw - 16).slice(0, 3)) { if (y > 26 + ph - 12) break; ui.text(l, px + 8, y, COL.text); y += 10; }
      y += 4;
    }
    footer(ui, g, [[okKey(g), 'accept'], [backKey(g), 'back']]);
  }
}

/** Shown under the note box while it is open (the box itself is a real text field in the page). */
export class NoteEntryScreen implements Screen {
  name = 'note';
  constructor(private game: Game) {}
  update(_nav: Nav): void { /* the text field has the keyboard */ }
  draw(ui: UI): void {
    ui.shade(0.7);
    ui.text('WRITING A NOTE', ui.W / 2, ui.H * 0.2, COL.accent, { align: 1 });
    void this.game;
  }
}
