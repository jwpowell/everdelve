// Drawing the world. All art is generated in code: see palette.ts for the colour rules, tiles.ts for
// terrain, backdrop.ts for what lies behind it, actors.ts for everything that moves, fx.ts for effects.
// The interface (HUD, map, screens) is drawn afterwards by the game shell, on the same canvas.
import { Run } from '../sim/run';
import { T, AB, OPAQUE_T, SOLID_T } from '../core/consts';
import { RoomDef } from '../gen/types';
import { BIOMES } from '../gen/biomes';
import { SKINS, Skin, C, rgba, glow, poly, h2 } from './palette';
import { roomDepth, drawChunk, drawAnims, Anim } from './tiles';
import { Lamp, placeLamps, paintLamps, paintGlow } from './lamps';
import { Backdrop } from './backdrop';
import { Fx } from './fx';
import { newScarf, stepScarf, drawPlayer, drawFoe, drawBoss, drawPlayerShots, drawEnemyShots, drawBeams, drawHaz, drawPickup, heart, pickupNow } from './actors';

const VIEW_TX = 32, VIEW_TY = 18;
interface Chunk { c: HTMLCanvasElement; anims: Anim[]; }
interface Mote { x: number; y: number; s: number; p: number; }

export class Renderer {
  ctx: CanvasRenderingContext2D;
  run: Run | null = null;
  ts = 16; // device pixels per tile
  vw = 512; vh = 288; ox = 0; oy = 0; // viewport in device pixels
  camX = 0; camY = 0; // world px of the view's top-left
  /** player preferences, set by the settings screen */
  opts = { shake: true, flashes: true };
  maxW = 1920; maxH = 1200;
  /** 2 = everything; 1 = at most 720p, no vignette; 0 = at most 540p, one backdrop layer. Steps down by itself
   *  when frames keep arriving late (a machine drawing without a graphics card), unless `autoQuality` is off. */
  quality = 2; autoQuality = true;
  private lastDraw = 0; private gapN = 0; private slowN = 0; private warm = 0;
  skip = 0; // debugging: leave passes out (1 backdrop, 2 terrain, 4 actors, 8 fx+motes, 16 darkness, 32 vignette)
  fx = new Fx();
  private pcx = 0; private pcy = 0; // camera before the last step (for interpolation)
  private px = 0; private py = 0; private prevRoom = -1;
  private chunks = new Map<string, Chunk>();
  private depth = new Map<number, Uint8Array>();
  private lamps = new Map<number, Lamp[]>();
  private backs = new Map<number, Backdrop>();
  private scarf = newScarf();
  private motes: Mote[] = [];
  private dark: HTMLCanvasElement | null = null;
  private hole: HTMLCanvasElement | null = null;
  private vig: HTMLCanvasElement | null = null;
  private lit = 0; // how dark the current room is drawn (eases in and out between rooms)
  private liveAnims: Anim[][] = [];
  private lastFrame = -1;

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    for (let i = 0; i < 44; i++) this.motes.push({ x: h2(i, 1) * 512, y: h2(i, 2) * 288, s: 0.4 + h2(i, 3) * 0.6, p: h2(i, 4) * 6.283 });
  }
  setOptions(o: { shake: boolean; flashes: boolean }): void { this.opts.shake = o.shake; this.opts.flashes = o.flashes; }
  setRun(run: Run): void { this.run = run; this.lastFrame = -1; this.chunks.clear(); this.depth.clear(); this.lamps.clear(); this.prevRoom = -1; this.fx.clear(); stepScarf(this.scarf, run.player, true); }
  resize(): void {
    // Drawn at the screen's own resolution up to 1080p; beyond that the picture is scaled up by the browser
    // (4K would cost four times the fill and hundreds of megabytes of cached terrain for no visible gain).
    const dpr = window.devicePixelRatio || 1;
    let W = this.canvas.clientWidth * dpr, H = this.canvas.clientHeight * dpr;
    const capW = this.quality >= 2 ? this.maxW : this.quality === 1 ? 1280 : 960, capH = this.quality >= 2 ? this.maxH : this.quality === 1 ? 800 : 600;
    const k = Math.min(1, capW / W, capH / H);
    W = Math.max(320, Math.floor(W * k)); H = Math.max(180, Math.floor(H * k));
    this.canvas.width = W; this.canvas.height = H;
    this.ts = Math.max(4, Math.floor(Math.min(W / VIEW_TX, H / VIEW_TY)));
    this.vw = this.ts * VIEW_TX; this.vh = this.ts * VIEW_TY;
    this.ox = (W - this.vw) >> 1; this.oy = (H - this.vh) >> 1;
    this.chunks.clear(); this.backs.clear(); this.dark = null; this.vig = null; this.warm = 90;
  }
  beforeStep(): void { if (this.run) { this.px = this.run.player.x; this.py = this.run.player.y; this.pcx = this.camX; this.pcy = this.camY; } }
  afterStep(): void {
    const run = this.run!;
    const skin = SKINS[run.room.biome] ?? SKINS[0];
    let redraw = false;
    // a frozen run (the moment after death or victory) keeps its last events: they are played once only
    const fresh = run.frame !== this.lastFrame;
    this.lastFrame = run.frame;
    if (fresh) for (const e of run.events) if (e.k === 'plate' || e.k === 'break' || e.k === 'lock' || e.k === 'cleared') redraw = true;
    if (redraw) this.invalidate(run.roomId);
    if (fresh) this.fx.events(run.events, skin, run.player.x, run.player.y);
    this.fx.step();
    if (run.transition || this.prevRoom !== run.roomId) { this.prevRoom = run.roomId; this.px = run.player.x; this.py = run.player.y; this.snapCamera(); stepScarf(this.scarf, run.player, true); this.fx.clear(); this.fx.fade = 1; }
    else stepScarf(this.scarf, run.player, false);
    this.followCamera();
  }
  invalidate(room: number): void { this.lamps.delete(room); for (const k of [...this.chunks.keys()]) if (k.startsWith(room + ':')) this.chunks.delete(k); }
  private target(): [number, number] {
    const run = this.run!, r = run.room, p = run.player;
    const tx = Math.max(0, Math.min(r.w * 16 - 512, p.x - 256 + p.face * 24));
    const ty = Math.max(0, Math.min(r.h * 16 - 288, p.y - 150));
    return [tx, ty];
  }
  snapCamera(): void { [this.camX, this.camY] = this.target(); this.pcx = this.camX; this.pcy = this.camY; }
  private followCamera(): void {
    const [tx, ty] = this.target();
    this.camX += (tx - this.camX) * 0.12; this.camY += (ty - this.camY) * 0.14;
  }

  private chunk(r: RoomDef, cx: number, cy: number, skin: Skin): Chunk {
    const key = r.id + ':' + cx + ':' + cy;
    let ch = this.chunks.get(key);
    if (ch) return ch;
    const c = document.createElement('canvas');
    c.width = 32 * this.ts; c.height = 18 * this.ts;
    const g = c.getContext('2d')!;
    const t = this.run!.env.t;
    let d = this.depth.get(r.id);
    if (!d) { d = roomDepth(t, r.w, r.h); this.depth.set(r.id, d); }
    const dark = BIOMES[r.biome].dark, x0 = cx * 512, y0 = cy * 288, k = this.ts / 16;
    let lamps = this.lamps.get(r.id);
    if (!lamps) { lamps = placeLamps(r, t, dark, skin.key === 'umbra'); this.lamps.set(r.id, lamps); }
    g.setTransform(k, 0, 0, k, -x0 * k, -y0 * k); paintLamps(g, lamps, skin, x0, y0, 512, 288); g.setTransform(1, 0, 0, 1, 0, 0);
    const anims = drawChunk(g, t, r.w, r.h, d, cx * 32, cy * 18, skin, this.ts, r.seedN & 0xffff, r.wind);
    g.setTransform(k, 0, 0, k, -x0 * k, -y0 * k); paintGlow(g, lamps, skin, x0, y0, 512, 288, dark); g.setTransform(1, 0, 0, 1, 0, 0);
    ch = { c, anims };
    this.chunks.set(key, ch);
    if (this.chunks.size > 8) { for (const k of this.chunks.keys()) { if (!k.startsWith(r.id + ':')) { this.chunks.delete(k); break; } } }
    return ch;
  }

  /** Draw the world. `alpha` = how far we are between the last sim step and the next. */
  draw(alpha: number): void {
    const g = this.ctx, run = this.run;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000'; g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!run) return;
    this.pace();
    const r = run.room, ts = this.ts, s = ts / 16, p = run.player;
    const biome = BIOMES[r.biome], skin = SKINS[r.biome] ?? SKINS[0];
    if (this.prevRoom !== r.id) { this.prevRoom = r.id; this.px = p.x; this.py = p.y; this.snapCamera(); stepScarf(this.scarf, p, true); }
    const time = run.frame + alpha;
    const sh = this.opts.shake ? this.fx.shake : 0;
    const camX = this.pcx + (this.camX - this.pcx) * alpha + (sh ? Math.sin(time * 2.3) * sh : 0);
    const camY = this.pcy + (this.camY - this.pcy) * alpha + (sh ? Math.cos(time * 2.9) * sh * 0.7 : 0);
    g.save();
    g.beginPath(); g.rect(this.ox, this.oy, this.vw, this.vh); g.clip();
    let back = this.backs.get(r.biome);
    if (!back) { if (this.backs.size >= 2) this.backs.clear(); back = new Backdrop(skin, s, (run.world.seedN & 0xfff) + r.biome * 31); this.backs.set(r.biome, back); this.warm = Math.max(this.warm, 20); }
    if (!(this.skip & 1)) back.draw(g, this.ox, this.oy, this.vw, this.vh, camX, camY, r.h * 16, this.quality > 0); else { g.fillStyle = skin.sky1; g.fillRect(this.ox, this.oy, this.vw, this.vh); }
    const cx = Math.round(camX * s), cy = Math.round(camY * s);
    // ---- world space from here: 1 unit = 1 world px ----
    g.setTransform(s, 0, 0, s, this.ox - cx, this.oy - cy);
    // things behind the terrain
    if (p.abil & (1 << AB.INVERT)) this.drawFields(g, r, time);
    // drifting motes: the air of the place (and, in wind, which way it blows); terrain covers them
    if (!(this.skip & 8)) this.drawMotes(g, skin, r, camX, camY, time);
    // terrain chunks (in device px, so the cached canvases land on whole pixels)
    g.setTransform(1, 0, 0, 1, this.ox - cx, this.oy - cy);
    const c0 = Math.max(0, Math.floor(camX / 512)), c1 = Math.min(r.cw - 1, Math.floor((camX + 511.9) / 512));
    const r0 = Math.max(0, Math.floor(camY / 288)), r1 = Math.min(r.ch - 1, Math.floor((camY + 287.9) / 288));
    const live: Anim[][] = []; this.liveAnims = live;
    for (let yy = r0; yy <= r1; yy++) for (let xx = c0; xx <= c1; xx++) { const ch = this.chunk(r, xx, yy, skin); if (!(this.skip & 2)) g.drawImage(ch.c, xx * 32 * ts, yy * 18 * ts); live.push(ch.anims); }
    g.setTransform(s, 0, 0, s, this.ox - cx, this.oy - cy);
    for (const a of live) drawAnims(g, a, time, 0);
    // ---- fixtures ----
    for (const pl of r.plates) {
      const down = pl.kind === 0 ? run.hatches.has(pl.id * 4 + pl.idx) : run.shutters.has(pl.id);
      const x = pl.x * 16, y = (pl.y + 1) * 16;
      g.fillStyle = C.plateDark; g.fillRect(x + 1, y - 1.5, 14, 1.5);
      if (!down) {
        g.fillStyle = C.plate; g.fillRect(x + 2, y - 4, 12, 2.6); g.fillStyle = '#fff8c8'; g.fillRect(x + 2, y - 4, 12, 0.8);
        const b = Math.sin(time * 0.1) * 1.2; g.fillStyle = rgba(C.plate, 0.85); poly(g, [x + 5, y - 11 + b, x + 11, y - 11 + b, x + 8, y - 7 + b]); g.fill();
        glow(g, x + 8, y - 4, 12, C.plate, 0.35);
      }
    }
    for (let i = 0; i < run.env.anchors.length; i += 2) {
      const x = run.env.anchors[i], y = run.env.anchors[i + 1], held = p.gs > 0 && p.gx === x && p.gy === y;
      glow(g, x, y, held ? 16 : 11, C.scarf, held ? 0.7 : 0.3);
      g.strokeStyle = C.ink; g.lineWidth = 3.2; g.beginPath(); g.arc(x, y, 4.5, 0, 6.3); g.stroke();
      g.strokeStyle = C.ring; g.lineWidth = 1.7; g.beginPath(); g.arc(x, y, 4.5, 0, 6.3); g.stroke();
      g.fillStyle = C.scarf; g.fillRect(x - 1, y - 1, 2, 2);
    }
    for (const pk of r.pickups) {
      if (run.taken.has(pk.gid) || (pk.after && !run.cleared.has(r.id))) continue;
      const now = pickupNow(run, pk);
      drawPickup(g, now.kind, now.id, pk.x, pk.y, time, run.near === pk.gid);
    }
    for (const d of run.drops) { glow(g, d.x, d.y, 9, C.health, 0.5); heart(g, d.x, d.y, 3.4, C.health, false); }
    // ---- enemies ----
    for (const f of run.foes) {
      const ft = run.world.bestiary[f.type];
      if (f.x < camX - 60 || f.x > camX + 572 || f.y < camY - 80 || f.y > camY + 368) continue;
      if (ft.boss >= 0) drawBoss(g, f, run.world.bosses[ft.boss], skin, run, time, this.ray);
      else drawFoe(g, f, ft, skin, p.x, p.y, time, this.ray);
    }
    for (const h of run.hz) drawHaz(g, h, run, time);
    drawBeams(g, run.beams);
    drawPlayerShots(g, run.ps, time, alpha);
    drawEnemyShots(g, run.es, time, alpha);
    // ---- the player ----
    if (run.over !== 1) {
      const x = this.px + (p.x - this.px) * alpha, y = this.py + (p.y - this.py) * alpha;
      drawPlayer(g, p, x, y, this.scarf, run.frame, !this.opts.flashes);
    }
    this.fx.draw(g);
    // ---- water lies over everything in it ----
    for (const a of live) for (const w of a) {
      if (w.v !== T.WATER) continue;
      g.fillStyle = rgba(C.water, 0.3); g.fillRect(w.x * 16, w.y * 16, w.n * 16, 16);
      for (let k = 0; k < w.n; k++) {
        const above = w.y > 0 ? run.env.t[(w.y - 1) * r.w + w.x + k] : T.SOLID;
        if (above === T.WATER || above === T.SOLID) continue;
        const wx = (w.x + k) * 16, wy = w.y * 16;
        // one unbroken line from bank to bank
        g.strokeStyle = rgba(C.waterTop, 0.75); g.lineWidth = 1.3; g.beginPath();
        for (let q = 0; q <= 4; q++) { const sx = wx + q * 4, sy = wy + 0.9 + Math.sin(time * 0.07 + sx * 0.056) * 0.8; if (q) g.lineTo(sx, sy); else g.moveTo(sx, sy); }
        g.stroke();
        g.fillStyle = rgba(C.waterTop, 0.25); g.fillRect(wx + 3 + Math.sin(time * 0.05 + k) * 2, wy + 3, 7, 0.8);
      }
    }
    // ---- darkness ----
    const wantDark = biome && biome.dark ? 1 : 0;
    this.lit += (wantDark - this.lit) * 0.2; if (Math.abs(wantDark - this.lit) < 0.01) this.lit = wantDark;
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (this.lit > 0.01 && !(this.skip & 16)) this.drawDark(g, run, r, camX, camY, s);
    // ---- screen effects ----
    if (this.quality >= 2 && !(this.skip & 32)) { if (!this.vig) this.vig = this.makeVignette(); g.globalAlpha = 1 - this.lit * 0.6; g.drawImage(this.vig, this.ox, this.oy); g.globalAlpha = 1; }
    if (this.fx.flash > 0) { g.fillStyle = rgba(this.fx.flashCol, Math.min(this.opts.flashes ? 0.5 : 0.1, this.fx.flash)); g.fillRect(this.ox, this.oy, this.vw, this.vh); }
    if (this.fx.fade > 0) { g.fillStyle = `rgba(0,0,0,${this.fx.fade})`; g.fillRect(this.ox, this.oy, this.vw, this.vh); }
    g.restore();
  }

  /** How far a straight line gets before terrain stops it (for aim lines). */
  private ray = (x: number, y: number, ax: number, ay: number, max: number): number => {
    const env = this.run!.env;
    let d = 8;
    for (; d < max; d += 4) {
      const tx = Math.floor((x + ax * d) / 16), ty = Math.floor((y + ay * d) / 16);
      if (tx < 0 || ty < 0 || tx >= env.w || ty >= env.h || OPAQUE_T[env.t[ty * env.w + tx]]) break;
    }
    return d;
  };

  /** Where Invert is switched off: shown only to a player who holds it. */
  private drawFields(g: CanvasRenderingContext2D, r: RoomDef, time: number): void {
    for (let i = 0; i < r.fields.length; i += 4) {
      const x0 = r.fields[i], y0 = r.fields[i + 1], x1 = r.fields[i + 2], y1 = r.fields[i + 3];
      g.fillStyle = rgba(C.steelLight, 0.05); g.fillRect(x0, y0, x1 - x0, y1 - y0);
      g.fillStyle = rgba(C.steelLight, 0.22);
      for (let x = x0 + 8; x < x1; x += 24) for (let y = y0 + 6 + ((time * 0.25) % 24); y < y1 - 4; y += 24) poly(g, [x - 2.5, y - 2, x + 2.5, y - 2, x, y + 2.5]), g.fill();
    }
  }

  private drawMotes(g: CanvasRenderingContext2D, skin: Skin, r: RoomDef, camX: number, camY: number, time: number): void {
    const wind = r.wind;
    const n = wind ? 44 : 30;
    for (let i = 0; i < n; i++) {
      const m = this.motes[i];
      let x: number, y: number;
      if (wind) { // streaks that run with the wind
        const v = (wind / 60) * (1.6 + m.s * 1.8);
        x = (((m.x + time * v - camX * 0.9) % 560) + 560) % 560 - 24; y = (((m.y + Math.sin(time * 0.02 + m.p) * 6 - camY * 0.9) % 288) + 288) % 288;
        g.strokeStyle = rgba(skin.mote, 0.16 + m.s * 0.2); g.lineWidth = 0.8;
        g.beginPath(); g.moveTo(camX + x, camY + y); g.lineTo(camX + x - Math.sign(wind) * (8 + m.s * 14), camY + y); g.stroke();
        continue;
      }
      const rise = skin.key === 'sky' ? 0.12 : skin.key === 'sunken' ? 0.3 : skin.key === 'forge' ? 0.38 : skin.key === 'moss' ? -0.05 : 0.03;
      x = (((m.x + Math.sin(time * 0.013 + m.p) * 14 - camX * 0.8) % 512) + 512) % 512;
      y = (((m.y - time * rise * (0.5 + m.s) - camY * 0.8) % 288) + 288) % 288;
      const tw = 0.5 + 0.5 * Math.sin(time * 0.05 + m.p * 3);
      if (skin.key === 'sunken') { g.strokeStyle = rgba(skin.mote, 0.25 + 0.2 * m.s); g.lineWidth = 0.6; g.beginPath(); g.arc(camX + x, camY + y, 0.8 + m.s * 1.4, 0, 6.283); g.stroke(); }
      else { g.fillStyle = rgba(skin.mote, (skin.key === 'forge' ? 0.5 : 0.28) * tw * (0.4 + m.s)); const sz = skin.key === 'sky' ? 1.3 : 1 + m.s * 0.8; g.fillRect(camX + x, camY + y, sz, sz); }
    }
  }

  private makeVignette(): HTMLCanvasElement { // made at screen size: drawing it is a plain copy
    const c = document.createElement('canvas'); c.width = this.vw; c.height = this.vh;
    const q = c.getContext('2d')!;
    q.scale(this.vw / 256, this.vh / 144);
    const gr = q.createRadialGradient(128, 72, 60, 128, 72, 160);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.42)');
    q.fillStyle = gr; q.fillRect(0, 0, 256, 144);
    return c;
  }

  /** Watch how often frames come late and give up detail before giving up smoothness. */
  private pace(): void {
    const now = performance.now(), gap = now - this.lastDraw;
    this.lastDraw = now;
    if (this.warm > 0) { this.warm--; return; }
    if (gap > 250) return; // the tab was away
    this.gapN++; if (gap > 21) this.slowN++;
    if (this.gapN < 150) return;
    const slow = this.slowN > 45;
    this.gapN = this.slowN = 0;
    if (slow && this.autoQuality && this.quality > 0) { this.quality--; this.resize(); }
  }

  /** The dark biome: black everywhere except round lights, the player, and anything that glows. */
  private drawDark(g: CanvasRenderingContext2D, run: Run, r: RoomDef, camX: number, camY: number, s: number): void {
    const DW = 256, DH = 144, k = DW / 512;
    if (!this.dark) { this.dark = document.createElement('canvas'); this.dark.width = DW; this.dark.height = DH; }
    if (!this.hole) {
      this.hole = document.createElement('canvas'); this.hole.width = this.hole.height = 128;
      const q = this.hole.getContext('2d')!;
      const gr = q.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.85)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      q.fillStyle = gr; q.fillRect(0, 0, 128, 128);
    }
    const d = this.dark.getContext('2d')!;
    d.globalCompositeOperation = 'source-over'; d.fillStyle = `rgba(4,3,10,${0.86 * this.lit})`; d.clearRect(0, 0, DW, DH); d.fillRect(0, 0, DW, DH);
    d.globalCompositeOperation = 'destination-out';
    const hole = this.hole;
    const light = (x: number, y: number, rad: number, a = 1) => {
      const sx = (x - camX) * k, sy = (y - camY) * k, rr = rad * k;
      if (sx < -rr || sy < -rr || sx > DW + rr || sy > DH + rr) return;
      d.globalAlpha = a; d.drawImage(hole, sx - rr, sy - rr, rr * 2, rr * 2);
    };
    const p = run.player;
    light(p.x, p.y, 104);
    for (const a of this.liveAnims) for (const w of a) if (w.v === T.SPIKE || w.v === T.RIFT) for (let i = 0; i < w.n; i += 2) light((w.x + i) * 16 + 12, w.y * 16 + 8, 26, 0.75);
    // (the pools fade toward their rims, so they are drawn a little wider than the radius the generator counts on)
    if (r.lights.length) { 
      for (const l of r.lights) if (!SOLID_T[run.env.t[Math.floor(l.y / 16) * r.w + Math.floor(l.x / 16)]]) light(l.x, l.y, l.r * 1.25, 0.9); // (one inside the rock shines from its lamp instead)
      for (const l of this.lamps.get(r.id) ?? []) light(l.x, l.y, l.r * 1.25, 0.9);
    }
    else { // no placed lights: at least show the ways out
      for (const c of r.doorCells) light((c % r.w) * 16 + 8, Math.floor(c / r.w) * 16, 44, 0.8);
    }
    for (const pk of r.pickups) if (!run.taken.has(pk.gid) && !(pk.after && !run.cleared.has(r.id))) light(pk.x, pk.y, 40, 0.9);
    for (const pl of r.plates) light(pl.x * 16 + 8, pl.y * 16 + 8, 24, 0.8);
    for (let i = 0; i < run.env.anchors.length; i += 2) light(run.env.anchors[i], run.env.anchors[i + 1], 22, 0.8);
    for (const f of run.foes) { const boss = run.world.bestiary[f.type].boss >= 0; light(f.x, f.y, boss ? 80 : f.m[0] && f.m[0].st ? 34 : f.awake ? 22 : 13, boss ? 1 : f.awake ? 0.85 : 0.6); }
    for (const sh of run.ps) light(sh.x, sh.y, 16, 0.8);
    for (const sh of run.es) light(sh.x, sh.y, 15, 0.8);
    for (const b of run.beams) for (let i = 0; i < b.length; i += 2) light(b[i], b[i + 1], 22, 0.7);
    for (const h of run.hz) { light(h.x, h.y, 40, 0.8); if (h.x2 || h.y2) light(h.x2 || h.x, h.y2 || h.y, 40, 0.8); }
    for (const d2 of run.drops) light(d2.x, d2.y, 16, 0.8);
    for (const l of this.fx.lights) light(l.x, l.y, l.r, Math.min(1, l.t / 10));
    d.globalAlpha = 1;
    g.imageSmoothingEnabled = true;
    g.drawImage(this.dark, this.ox, this.oy, this.vw, this.vh);
    void s;
  }
}
