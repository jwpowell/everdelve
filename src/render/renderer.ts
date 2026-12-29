// Drawing. All art is generated in code. (First pass: plain shapes; the art pass builds on this.)
import { Run } from '../sim/run';
import { T } from '../core/consts';
import { HW, HH, CH } from '../sim/player';
import { RoomDef } from '../gen/types';

const VIEW_TX = 32, VIEW_TY = 18;

export class Renderer {
  ctx: CanvasRenderingContext2D;
  run: Run | null = null;
  ts = 16; // device pixels per tile
  vw = 512; vh = 288; ox = 0; oy = 0; // viewport in device pixels
  camX = 0; camY = 0; // world px of the view's top-left
  private px = 0; private py = 0; private prevRoom = -1;
  private chunks = new Map<string, HTMLCanvasElement>();
  private chunkStamp = new Map<string, number>();
  dirtyRoom = -1;

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }
  setRun(run: Run): void { this.run = run; this.chunks.clear(); this.prevRoom = -1; }
  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const W = Math.max(320, Math.floor(this.canvas.clientWidth * dpr)), H = Math.max(180, Math.floor(this.canvas.clientHeight * dpr));
    this.canvas.width = W; this.canvas.height = H;
    this.ts = Math.max(4, Math.floor(Math.min(W / VIEW_TX, H / VIEW_TY)));
    this.vw = this.ts * VIEW_TX; this.vh = this.ts * VIEW_TY;
    this.ox = (W - this.vw) >> 1; this.oy = (H - this.vh) >> 1;
    this.chunks.clear();
  }
  beforeStep(): void { if (this.run) { this.px = this.run.player.x; this.py = this.run.player.y; } }
  afterStep(): void {
    const run = this.run!;
    if (run.transition) { this.px = run.player.x; this.py = run.player.y; this.snapCamera(); }
    for (const e of run.events) if (e.k === 'plate' || e.k === 'break') this.invalidate(run.roomId);
    this.followCamera();
  }
  invalidate(room: number): void { for (const k of [...this.chunks.keys()]) if (k.startsWith(room + ':')) this.chunks.delete(k); }
  private target(): [number, number] {
    const run = this.run!, r = run.room, p = run.player;
    const tx = Math.max(0, Math.min(r.w * 16 - 512, p.x - 256 + p.face * 24));
    const ty = Math.max(0, Math.min(r.h * 16 - 288, p.y - 150));
    return [tx, ty];
  }
  snapCamera(): void { [this.camX, this.camY] = this.target(); }
  private followCamera(): void {
    const [tx, ty] = this.target();
    this.camX += (tx - this.camX) * 0.12; this.camY += (ty - this.camY) * 0.14;
  }

  private chunk(r: RoomDef, cx: number, cy: number): HTMLCanvasElement {
    const key = r.id + ':' + cx + ':' + cy;
    let c = this.chunks.get(key);
    if (c) return c;
    c = document.createElement('canvas');
    c.width = 32 * this.ts; c.height = 18 * this.ts;
    const g = c.getContext('2d')!;
    const ts = this.ts, t = this.run!.env.t;
    for (let y = 0; y < 18; y++) for (let x = 0; x < 32; x++) {
      const v = t[(cy * 18 + y) * r.w + cx * 32 + x];
      if (v === T.EMPTY) continue;
      g.fillStyle = TILE_COL[v] ?? '#f0f';
      if (v === T.ONEWAY) g.fillRect(x * ts, y * ts, ts, Math.ceil(ts / 4));
      else if (v === T.SPIKE || v === T.RIFT || v === T.MIST) g.fillRect(x * ts, y * ts + ts / 2, ts, ts / 2);
      else g.fillRect(x * ts, y * ts, ts, ts);
    }
    this.chunks.set(key, c);
    if (this.chunks.size > 24) this.chunks.delete(this.chunks.keys().next().value as string);
    return c;
  }

  draw(alpha: number): void {
    const g = this.ctx, run = this.run;
    g.fillStyle = '#000'; g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!run) return;
    const r = run.room, ts = this.ts, s = ts / 16;
    if (this.prevRoom !== r.id) { this.prevRoom = r.id; this.snapCamera(); }
    g.save();
    g.beginPath(); g.rect(this.ox, this.oy, this.vw, this.vh); g.clip();
    g.fillStyle = '#12121c'; g.fillRect(this.ox, this.oy, this.vw, this.vh);
    const cx = Math.round(this.camX * s), cy = Math.round(this.camY * s);
    g.translate(this.ox - cx, this.oy - cy);
    const c0 = Math.floor(this.camX / 512), c1 = Math.min(r.cw - 1, Math.floor((this.camX + 511.9) / 512));
    const r0 = Math.floor(this.camY / 288), r1 = Math.min(r.ch - 1, Math.floor((this.camY + 287.9) / 288));
    for (let yy = r0; yy <= r1; yy++) for (let xx = c0; xx <= c1; xx++) g.drawImage(this.chunk(r, xx, yy), xx * 32 * ts, yy * 18 * ts);
    // plates and pickups
    for (const pl of r.plates) { g.fillStyle = '#ffe14a'; g.fillRect(pl.x * ts, (pl.y + 1) * ts - ts / 5, ts, ts / 5); }
    for (const pk of r.pickups) if (!run.taken.has(pk.gid)) { g.fillStyle = pk.kind === 'ability' ? '#4af0ff' : '#ffd24a'; g.fillRect((pk.x - 5) * s, (pk.y - 5) * s, 10 * s, 10 * s); }
    for (let i = 0; i < r.anchors.length; i += 2) { g.strokeStyle = '#fff'; g.lineWidth = s * 1.5; g.beginPath(); g.arc(r.anchors[i] * s, r.anchors[i + 1] * s, 4 * s, 0, 6.3); g.stroke(); }
    // player
    const p = run.player;
    const x = this.px + (p.x - this.px) * alpha, y = this.py + (p.y - this.py) * alpha;
    const hh = p.crouch ? CH : HH;
    if (!(p.inv > 0 && (run.frame >> 2) & 1)) { g.fillStyle = '#f4efe2'; g.fillRect((x - HW) * s, (y - hh) * s, HW * 2 * s, hh * 2 * s); g.fillStyle = '#16161e'; g.fillRect((x + p.face * 2 - 1) * s, (y - hh + 3) * s, 2 * s, 3 * s); }
    g.restore();
  }
}

const TILE_COL: Record<number, string> = {
  [T.SOLID]: '#5d6b7a', [T.SLICK]: '#9fb4c8', [T.ONEWAY]: '#c9b27a', [T.SPIKE]: '#ff4a4a', [T.RIFT]: '#ff2a9a', [T.MIST]: '#8ff0e0',
  [T.BRITTLE]: '#d9c38a', [T.CRACKED]: '#b07050', [T.SOIL]: '#7a5230', [T.GRATE]: '#70e0ff', [T.BOUNCE]: '#ff90e0', [T.BELT_L]: '#f0a020', [T.BELT_R]: '#f0a020',
  [T.SHUT]: '#e8e8f0', [T.WATER]: '#2050a0', [T.UPDRAFT]: '#24404a', [T.LOCK]: '#ff8040',
};
