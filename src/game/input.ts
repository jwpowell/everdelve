// Keyboard and gamepad input with rebinding. Produces the same input word the sim and bot use.
import { IN } from '../core/consts';

export const ACTIONS = ['left', 'right', 'up', 'down', 'jump', 'fire', 'a1', 'a2', 'a3', 'map', 'pause', 'route', 'note'] as const;
export type Action = (typeof ACTIONS)[number];
export const ACTION_LABEL: Record<Action, string> = {
  left: 'Move left', right: 'Move right', up: 'Up / aim up', down: 'Down / crouch', jump: 'Jump', fire: 'Fire',
  a1: 'Ability 1', a2: 'Ability 2', a3: 'Ability 3', map: 'Map', pause: 'Pause', route: 'Route overlay (playtest)', note: 'Write a note (playtest)',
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
  left: [14], right: [15], up: [12], down: [13], jump: [0], fire: [2], a1: [5], a2: [7], a3: [4], map: [8], pause: [9], route: [], note: [],
};
export const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'D-Up', 'D-Down', 'D-Left', 'D-Right', 'Home'];

export function keyName(code: string): string {
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow/, '').replace('Semicolon', ';').replace('Escape', 'Esc');
}

export class Input {
  keys: KeyMap; pad: PadMap;
  private down = new Set<string>();
  private padDown: boolean[] = [];
  private padAxes: number[] = [0, 0];
  /** actions pressed since the last call to consume() */
  private pressed = new Set<Action>();
  private prevPadAct = new Set<Action>();
  /** raw listeners for rebinding and text entry */
  onRawKey: ((code: string, key: string) => boolean) | null = null;
  lastDevice: 'keys' | 'pad' = 'keys';
  anyPress = false;

  constructor(keys?: KeyMap, pad?: PadMap) {
    this.keys = keys ?? JSON.parse(JSON.stringify(DEFAULT_KEYS));
    this.pad = pad ?? JSON.parse(JSON.stringify(DEFAULT_PAD));
  }
  attach(target: Window): void {
    target.addEventListener('keydown', e => {
      if ((e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (this.onRawKey && this.onRawKey(e.code, e.key)) { e.preventDefault(); return; }
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (e.repeat) return;
      this.down.add(e.code); this.lastDevice = 'keys'; this.anyPress = true;
      for (const a of ACTIONS) if (this.keys[a].includes(e.code)) this.pressed.add(a);
    });
    target.addEventListener('keyup', e => { this.down.delete(e.code); });
    target.addEventListener('blur', () => { this.down.clear(); });
  }
  /** Poll the gamepad; call once per rendered frame. */
  poll(): void {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp: Gamepad | null = null;
    for (const p of pads) if (p && p.connected) { gp = p; break; }
    const now = new Set<Action>();
    if (gp) {
      this.padDown = gp.buttons.map(b => b.pressed || b.value > 0.5);
      this.padAxes = [gp.axes[0] ?? 0, gp.axes[1] ?? 0];
      for (const a of ACTIONS) if (this.pad[a].some(b => this.padDown[b])) now.add(a);
      if (this.padAxes[0] < -0.45) now.add('left'); if (this.padAxes[0] > 0.45) now.add('right');
      if (this.padAxes[1] < -0.55) now.add('up'); if (this.padAxes[1] > 0.55) now.add('down');
      for (const a of now) if (!this.prevPadAct.has(a)) { this.pressed.add(a); this.lastDevice = 'pad'; this.anyPress = true; }
    } else { this.padDown = []; this.padAxes = [0, 0]; }
    this.prevPadAct = now;
  }
  held(a: Action): boolean { return this.keys[a].some(k => this.down.has(k)) || this.prevPadAct.has(a); }
  /** Was the action pressed since last asked? (menus, toggles) */
  take(a: Action): boolean { const h = this.pressed.has(a); this.pressed.delete(a); return h; }
  clearPressed(): void { this.pressed.clear(); this.anyPress = false; }
  /** first gamepad button currently down (for rebinding), or -1 */
  padButtonDown(): number { return this.padDown.findIndex(b => b); }
  /** The sim's input word for this frame. */
  word(): number {
    let w = 0;
    for (const a of ACTIONS) { const b = BIT[a]; if (b && this.held(a)) w |= b; }
    if ((w & IN.L) && (w & IN.R)) w &= ~(IN.L | IN.R);
    if ((w & IN.U) && (w & IN.D)) w &= ~(IN.U | IN.D);
    return w;
  }
  label(a: Action): string {
    if (this.lastDevice === 'pad' && this.pad[a].length) return PAD_NAMES[this.pad[a][0]] ?? 'Btn' + this.pad[a][0];
    return this.keys[a].length ? keyName(this.keys[a][0]) : '?';
  }
}
