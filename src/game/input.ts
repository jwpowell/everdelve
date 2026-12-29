// Keyboard and gamepad input with rebinding. Produces the same input word the sim and bot use,
// and a separate, never-rebindable set of menu keys so a bad binding can never lock anyone out.
import { IN } from '../core/consts';

export const ACTIONS = ['left', 'right', 'up', 'down', 'jump', 'fire', 'a1', 'a2', 'a3', 'map', 'pause', 'route', 'note'] as const;
export type Action = (typeof ACTIONS)[number];
export const ACTION_LABEL: Record<Action, string> = {
  left: 'Move left', right: 'Move right', up: 'Up / aim up / take', down: 'Down / crouch / aim down', jump: 'Jump', fire: 'Fire',
  a1: 'Ability 1', a2: 'Ability 2', a3: 'Ability 3', map: 'Map', pause: 'Pause', route: 'Route and progression', note: 'Write a note',
};
const BIT: Partial<Record<Action, number>> = { left: IN.L, right: IN.R, up: IN.U, down: IN.D, jump: IN.JUMP, fire: IN.FIRE, a1: IN.A1, a2: IN.A2, a3: IN.A3 };

export type KeyMap = Record<Action, string[]>;
export type PadMap = Record<Action, number[]>;
export const DEFAULT_KEYS: KeyMap = {
  left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'],
  jump: ['Space', 'KeyZ'], fire: ['KeyX', 'KeyJ'], a1: ['KeyC', 'KeyK'], a2: ['KeyV', 'KeyL'], a3: ['KeyB', 'Semicolon'],
  map: ['KeyM', 'Tab'], pause: ['Escape', 'KeyP'], route: ['KeyG'], note: ['KeyN'],
};
// standard-mapping gamepad buttons
export const DEFAULT_PAD: PadMap = {
  left: [14], right: [15], up: [12], down: [13], jump: [0], fire: [2], a1: [5], a2: [7], a3: [4], map: [8], pause: [9], route: [11], note: [],
};
export const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'D\u2191', 'D\u2193', 'D\u2190', 'D\u2192', 'Home'];
export function padName(b: number): string { return PAD_NAMES[b] ?? 'B' + b; }

const KEY_NAMES: Record<string, string> = {
  ArrowLeft: '\u2190', ArrowRight: '\u2192', ArrowUp: '\u2191', ArrowDown: '\u2193', Escape: 'Esc', Space: 'Space', Enter: 'Enter', Backspace: 'Bksp',
  Semicolon: ';', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Quote: "'", BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`',
  ShiftLeft: 'LShift', ShiftRight: 'RShift', ControlLeft: 'LCtrl', ControlRight: 'RCtrl', AltLeft: 'LAlt', AltRight: 'RAlt', Tab: 'Tab', CapsLock: 'Caps',
  Delete: 'Del', Insert: 'Ins', PageUp: 'PgUp', PageDown: 'PgDn', Home: 'Home', End: 'End',
};
export function keyName(code: string): string {
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad/.test(code)) return 'Num' + code.slice(6);
  return code.length > 6 ? code.slice(0, 6) : code;
}

/** One frame of menu input: edges, with auto-repeat on the directions. */
export interface Nav { up: boolean; down: boolean; left: boolean; right: boolean; ok: boolean; back: boolean; any: boolean; }

export class Input {
  keys: KeyMap; pad: PadMap;
  private down = new Set<string>();
  private padDown: boolean[] = [];
  private padPrev: boolean[] = [];
  private padAxes: number[] = [0, 0];
  private pressed = new Set<Action>(); // actions pressed since last taken
  private rawPressed = new Set<string>(); // key codes pressed since last cleared
  private padPressed = new Set<number>(); // pad buttons pressed since last cleared
  private padAct = new Set<Action>();
  private rep = { up: 0, down: 0, left: 0, right: 0 };
  /** text entry: gets every key first; return true to swallow it */
  onRawKey: ((code: string, key: string, ctrl: boolean) => boolean) | null = null;
  /** rebinding: the next key (or pad button) pressed goes here instead of anywhere else */
  captureKey: ((code: string) => void) | null = null;
  capturePad: ((button: number) => void) | null = null;
  lastDevice: 'keys' | 'pad' = 'keys';
  /** something was pressed since the game last looked (used to unlock sound) */
  anyPress = false;
  /** called from inside the DOM event of a key, mouse or touch press: the only place some browsers let sound start */
  onGesture: (() => void) | null = null;
  private padMute = false;
  padConnected = false;
  /** when set, bound game keys do not act as menu keys (a text field has the keyboard) */
  textMode = false;

  constructor(keys?: KeyMap, pad?: PadMap) {
    this.keys = keys ?? JSON.parse(JSON.stringify(DEFAULT_KEYS));
    this.pad = pad ?? JSON.parse(JSON.stringify(DEFAULT_PAD));
  }
  attach(target: Window): void {
    // capture phase: heard even where a handler further in stops the event (the note box does).
    // pointerup and touchend are here because a finger only counts as a gesture when it lifts.
    for (const type of ['keydown', 'pointerdown', 'pointerup', 'mousedown', 'touchstart', 'touchend'])
      target.addEventListener(type, () => this.onGesture?.(), { capture: true, passive: true });
    target.addEventListener('keydown', e => {
      if ((e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      this.anyPress = true;
      if (this.captureKey) { e.preventDefault(); if (!e.repeat) { const c = this.captureKey; this.captureKey = null; c(e.code); } return; }
      if (this.onRawKey && this.onRawKey(e.code, e.key, e.ctrlKey || e.metaKey)) { e.preventDefault(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return; // leave browser shortcuts alone
      if (e.code === 'Tab' || e.code === 'Space' || e.code === 'Backspace' || e.code.startsWith('Arrow') || e.code === 'Enter') e.preventDefault();
      if (e.repeat) return;
      this.down.add(e.code); this.lastDevice = 'keys';
      this.rawPressed.add(e.code);
      for (const a of ACTIONS) if (this.keys[a].includes(e.code)) this.pressed.add(a);
    });
    target.addEventListener('keyup', e => { this.down.delete(e.code); });
    target.addEventListener('blur', () => { this.down.clear(); });
  }
  /** Poll the gamepad; call once per rendered frame. */
  poll(): void {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    let gp: Gamepad | null = null;
    for (const p of pads) if (p && p.connected) { gp = p; break; }
    const now = new Set<Action>();
    this.padConnected = !!gp;
    if (gp) {
      this.padPrev = this.padDown;
      this.padDown = gp.buttons.map(b => b.pressed || b.value > 0.5);
      this.padAxes = [gp.axes[0] ?? 0, gp.axes[1] ?? 0];
      // after a binding is taken or a screen closes, buttons still held count for nothing until all are let go
      if (this.padMute) {
        if (this.padDown.some(d => d)) { this.padAct = now; return; }
        this.padMute = false;
      }
      for (let b = 0; b < this.padDown.length; b++) {
        if (this.padDown[b] && !this.padPrev[b]) {
          this.anyPress = true; this.lastDevice = 'pad';
          if (this.capturePad) { const c = this.capturePad; this.capturePad = null; c(b); this.padMute = true; this.padAct = new Set(); return; }
          this.padPressed.add(b);
        }
      }
      for (const a of ACTIONS) if (this.pad[a].some(b => this.padDown[b])) now.add(a);
      if (this.padAxes[0] < -0.45) now.add('left'); if (this.padAxes[0] > 0.45) now.add('right');
      if (this.padAxes[1] < -0.55) now.add('up'); if (this.padAxes[1] > 0.55) now.add('down');
      for (const a of now) if (!this.padAct.has(a)) { this.pressed.add(a); this.lastDevice = 'pad'; this.anyPress = true; }
    } else { this.padDown = []; this.padPrev = []; this.padAxes = [0, 0]; }
    this.padAct = now;
  }
  held(a: Action): boolean { return this.keys[a].some(k => this.down.has(k)) || this.padAct.has(a); }
  keyHeld(code: string): boolean { return this.down.has(code); }
  /** Was the action pressed since last asked? */
  take(a: Action): boolean { const h = this.pressed.has(a); this.pressed.delete(a); return h; }
  takeKey(code: string): boolean { const h = this.rawPressed.has(code); this.rawPressed.delete(code); return h; }
  clearPressed(): void { this.pressed.clear(); this.rawPressed.clear(); this.padPressed.clear(); }
  /** Forget everything held (after a modal that swallowed the key-ups). */
  release(): void { this.down.clear(); this.clearPressed(); this.padMute = true; this.padAct = new Set(); }

  /** Menu input for this step; does not use up the presses. Arrow keys, Enter and Escape always work; so do the bound moves, jump (accept) and pause (back), and A / B / Start on a pad. */
  nav(): Nav {
    const game = !this.textMode;
    const dirHeld = (a: 'up' | 'down' | 'left' | 'right', code: string) => this.down.has(code) || this.padAct.has(a) || (game && this.keys[a].some(k => this.down.has(k)));
    const dir = (a: 'up' | 'down' | 'left' | 'right', code: string): boolean => {
      let hit = this.rawPressed.has(code) || (this.pressed.has(a) && (game || this.padAct.has(a)));
      if (dirHeld(a, code)) { this.rep[a]++; if (this.rep[a] > 22 && (this.rep[a] - 22) % 5 === 0) hit = true; } else this.rep[a] = 0;
      return hit;
    };
    const n: Nav = {
      up: dir('up', 'ArrowUp'), down: dir('down', 'ArrowDown'), left: dir('left', 'ArrowLeft'), right: dir('right', 'ArrowRight'),
      ok: this.rawPressed.has('Enter') || this.rawPressed.has('NumpadEnter') || this.padPressed.has(0) || (game && this.pressed.has('jump')),
      back: this.rawPressed.has('Escape') || this.padPressed.has(1) || this.padPressed.has(9) || (game && this.pressed.has('pause')),
      any: this.rawPressed.size > 0 || this.padPressed.size > 0 || this.pressed.size > 0,
    };
    return n; // the caller clears the presses once the screen has had its look (see Game.step)
  }

  /** The sim's input word for this frame. */
  word(): number {
    let w = 0;
    for (const a of ACTIONS) { const b = BIT[a]; if (b && this.held(a)) w |= b; }
    if ((w & IN.L) && (w & IN.R)) w &= ~(IN.L | IN.R);
    if ((w & IN.U) && (w & IN.D)) w &= ~(IN.U | IN.D);
    return w;
  }
  /** What to print for an action on the device last used. */
  label(a: Action): string {
    if (this.lastDevice === 'pad' && this.pad[a].length) return padName(this.pad[a][0]);
    return this.keys[a].length ? keyName(this.keys[a][0]) : this.pad[a].length ? padName(this.pad[a][0]) : '?';
  }

  // ---- rebinding ----
  /** Put `code` in a slot of an action. If another action already has it, that action gets what was in this slot (a swap). */
  bindKey(a: Action, slot: number, code: string): void {
    const old = this.keys[a][slot] ?? '';
    for (const b of ACTIONS) for (let i = 0; i < this.keys[b].length; i++) {
      if (this.keys[b][i] !== code || (b === a && i === slot)) continue;
      if (old && !(b === a)) this.keys[b][i] = old; else this.keys[b].splice(i, 1);
    }
    while (this.keys[a].length < slot) this.keys[a].push('');
    this.keys[a][slot] = code;
    for (const b of ACTIONS) this.keys[b] = this.keys[b].filter((c, i, arr) => c && arr.indexOf(c) === i);
  }
  unbindKey(a: Action, slot: number): void { this.keys[a].splice(slot, 1); }
  bindPad(a: Action, slot: number, button: number): void {
    const old = this.pad[a][slot];
    for (const b of ACTIONS) for (let i = 0; i < this.pad[b].length; i++) {
      if (this.pad[b][i] !== button || (b === a && i === slot)) continue;
      if (old !== undefined && b !== a) this.pad[b][i] = old; else this.pad[b].splice(i, 1);
    }
    while (this.pad[a].length < slot) this.pad[a].push(-1);
    this.pad[a][slot] = button;
    for (const b of ACTIONS) this.pad[b] = this.pad[b].filter((c, i, arr) => c >= 0 && arr.indexOf(c) === i);
  }
  unbindPad(a: Action, slot: number): void { this.pad[a].splice(slot, 1); }
  resetKeys(): void { this.keys = JSON.parse(JSON.stringify(DEFAULT_KEYS)); }
  resetPad(): void { this.pad = JSON.parse(JSON.stringify(DEFAULT_PAD)); }
}
