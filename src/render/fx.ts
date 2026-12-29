// Particles, screen shake and flashes: everything that answers a sim event for a few frames and is gone.
import { GEvent } from '../sim/run';
import { T } from '../core/consts';
import { C, Skin, rgba } from './palette';

type G = CanvasRenderingContext2D;
const CAP = 700;
// kinds: 0 spark (square), 1 dust (soft disc), 2 ring, 3 debris (falls), 4 streak (line along velocity)
export class Fx {
  n = 0;
  x = new Float32Array(CAP); y = new Float32Array(CAP); vx = new Float32Array(CAP); vy = new Float32Array(CAP);
  life = new Float32Array(CAP); max = new Float32Array(CAP); size = new Float32Array(CAP); kind = new Uint8Array(CAP);
  col: string[] = new Array(CAP).fill('#fff');
  shake = 0; flash = 0; flashCol = '#ffffff'; fade = 0;
  lights: { x: number; y: number; r: number; t: number }[] = []; // short-lived lights for the dark biome
  private rs = 12345;
  private r(): number { this.rs = (this.rs * 1664525 + 1013904223) | 0; return (this.rs >>> 8) / 16777216; }

  clear(): void { this.n = 0; this.lights.length = 0; }
  add(kind: number, x: number, y: number, vx: number, vy: number, life: number, size: number, col: string): void {
    let i = this.n;
    if (i >= CAP) i = (this.r() * CAP) | 0; else this.n++;
    this.kind[i] = kind; this.x[i] = x; this.y[i] = y; this.vx[i] = vx; this.vy[i] = vy; this.life[i] = life; this.max[i] = life; this.size[i] = size; this.col[i] = col;
  }
  burst(x: number, y: number, n: number, speed: number, life: number, size: number, col: string, kind = 0, up = 0): void {
    for (let i = 0; i < n; i++) { const a = this.r() * 6.283, v = speed * (0.35 + this.r() * 0.65); this.add(kind, x, y, Math.cos(a) * v, Math.sin(a) * v - up, life * (0.6 + this.r() * 0.4), size * (0.7 + this.r() * 0.6), col); }
  }
  ring(x: number, y: number, r0: number, grow: number, life: number, col: string): void { this.add(2, x, y, grow, 0, life, r0, col); }
  dust(x: number, y: number, n: number, _col: string, spread = 1): void { for (let i = 0; i < n; i++) this.add(1, x + (this.r() - 0.5) * 8, y, (this.r() - 0.5) * 1.6 * spread, -this.r() * 0.5, 14 + this.r() * 8, 1.1 + this.r() * 1.1, 'rgba(232,232,240,0.28)'); }

  /** Turn this frame's sim events into effects. */
  events(evs: GEvent[], skin: Skin, px: number, py: number): void {
    for (const e of evs) {
      const x = e.x, y = e.y;
      switch (e.k) {
        case 'land': this.dust(x, y + 10, 3, rgba(skin.rimLight, 0.5)); break;
        case 'skyhop': this.ring(x, y + 9, 3, 0.9, 12, C.scarf); this.burst(x, y + 9, 5, 1.6, 12, 1.4, C.scarf); break;
        case 'dash': for (let i = 0; i < 7; i++) this.add(4, x, y + (this.r() - 0.5) * 16, -Math.sign(e.a ?? 1) * (2 + this.r() * 2), 0, 12, 1, C.scarf); this.ring(x, y, 4, 1, 8, '#ffffff'); break;
        case 'blink': this.burst(x, y, 12, 2.2, 16, 1.6, C.scarf); this.ring(x, y, 3, 1.6, 12, '#ffffff'); this.lights.push({ x, y, r: 50, t: 16 }); break;
        case 'kick': this.dust(x, y, 3, rgba(skin.rimLight, 0.5)); this.burst(x, y, 3, 1.5, 10, 1.2, '#ffffff'); break;
        case 'cling': this.dust(x, y, 1, rgba(skin.rimLight, 0.4)); break;
        case 'slide': this.dust(x, y + 9, 4, rgba(skin.rimLight, 0.5), 2); break;
        case 'surge': for (let i = 0; i < 12; i++) this.add(4, x + (this.r() - 0.5) * 8, y + 8, (this.r() - 0.5) * 1.2, 2 + this.r() * 2.5, 14, 1.2, i % 3 ? C.scarf : '#ffffff'); this.ring(x, y + 8, 4, 1.4, 10, C.scarf); break;
        case 'coilReady': this.ring(x, y + 9, 12, -0.8, 10, '#ffffff'); break;
        case 'slamLand': this.ring(x, y + 9, 5, 2.4, 12, '#ffffff'); this.dust(x, y + 9, 8, rgba(skin.rimLight, 0.6), 3); this.shake = Math.max(this.shake, 3.5); break;
        case 'pogo': this.ring(x, y, 4, 1.8, 10, '#ffffff'); this.burst(x, y, 6, 2, 12, 1.4, C.scarf); break;
        case 'bounce': this.ring(x, y + 9, 5, 1.6, 12, C.bounce); this.burst(x, y + 9, 5, 1.5, 12, 1.4, C.bounceDot); break;
        case 'bonk': this.burst(x, y, 7, 2, 14, 1.5, '#ffffff'); this.shake = Math.max(this.shake, 2.5); break;
        case 'tether': this.ring(x, y, 3, 1.2, 10, C.scarf); break;
        case 'tetherMiss': case 'deny': this.burst(x, y - 12, 4, 0.8, 12, 1.2, '#8a8a96'); break;
        case 'flip': case 'unflip': for (let i = 0; i < 8; i++) this.add(4, x + (this.r() - 0.5) * 12, y, 0, (i % 2 ? 1 : -1) * (1.5 + this.r() * 1.5), 12, 1, C.scarf); break;
        case 'burrow': case 'emerge': this.burst(x, y, 10, 2, 20, 1.8, C.soilDot, 3, 1.2); this.burst(x, y, 6, 1.4, 20, 1.6, C.soilDark, 3, 1); break;
        case 'swim': this.add(2, x, y - 8, 0.15, 0, 26, 1.5, C.waterTop); break;
        case 'plate': this.ring(x, y, 3, 1.5, 16, C.plate); this.burst(x, y - 2, 6, 1.4, 16, 1.3, C.plate, 0, 1); break;
        case 'break': { const c = e.a === T.BRITTLE ? C.brittle : C.cracked, d = e.a === T.BRITTLE ? C.brittleDark : C.crackedDark; this.burst(x, y, 5, 2, 26, 2.4, c, 3, 1); this.burst(x, y, 3, 1.6, 26, 2, d, 3, 1); this.shake = Math.max(this.shake, 2); break; }
        case 'mist': this.burst(x, y, 10, 1.2, 26, 3, rgba(C.mist, 0.5), 1); break;
        case 'pickup': { const c = e.s === 'maxhp' || e.s === 'heal' ? C.health : e.s === 'core' ? C.sigil : C.gold; this.burst(x, y, 14, 2.2, 24, 1.6, c, 0, 0.6); this.ring(x, y, 4, 1.8, 16, c); this.lights.push({ x, y, r: 70, t: 24 }); break; }
        case 'ability': this.burst(x, y, 30, 3, 40, 1.8, C.ability, 0, 0.5); this.ring(x, y, 4, 3, 26, C.ability); this.ring(x, y, 4, 1.6, 34, '#ffffff'); this.flash = 0.35; this.flashCol = C.ability; this.shake = Math.max(this.shake, 2); this.lights.push({ x, y, r: 140, t: 50 }); break;
        case 'hurt': this.burst(px, py, 10, 2.4, 16, 1.6, C.haz); this.flash = Math.max(this.flash, 0.3); this.flashCol = C.haz; this.shake = Math.max(this.shake, 5); break;
        case 'death': this.burst(x, y, 40, 3.4, 50, 2, C.you, 3, 1.5); this.burst(x, y, 20, 2.4, 40, 1.8, C.scarf); this.ring(x, y, 4, 3, 30, '#ffffff'); this.flash = 0.5; this.flashCol = C.haz; this.shake = 8; break;
        case 'heal': this.burst(x, y, 8, 1.4, 22, 1.5, C.health, 0, 0.8); break;
        case 'lock': this.shake = Math.max(this.shake, 3); this.flash = Math.max(this.flash, 0.12); this.flashCol = C.lock; break;
        case 'cleared': this.burst(px, py - 20, 26, 3, 46, 1.6, C.gold, 3, 2.2); this.flash = Math.max(this.flash, 0.15); this.flashCol = C.gold; break;
        case 'unseal': this.ring(x, y, 10, 3, 30, C.sigil); this.shake = Math.max(this.shake, 4); break;
        case 'shoot': this.add(2, x, y, 0.7, 0, 5, 2, '#ffffff'); break;
        case 'spark': this.burst(x, y, 3, 1.6, 9, 1.2, C.shot); break;
        case 'espark': this.burst(x, y, 3, 1.4, 9, 1.2, C.eshot); break;
        case 'tink': this.burst(x, y, 4, 1.8, 10, 1.1, C.steelLight); this.ring(x, y, 2, 1, 6, C.steelLight); break;
        case 'stick': case 'ping': this.burst(x, y, 2, 1.2, 8, 1, C.shotCore); break;
        case 'foeHit': this.burst(x, y, 4, 2, 11, 1.4, '#ffffff'); break;
        case 'foeDie': { const r = (e.b ?? 8); this.burst(x, y, 12, 2.4, 22, 2, skin.foeA, 3, 1); this.burst(x, y, 6, 2, 18, 1.6, C.eye); this.ring(x, y, r * 0.6, 1.8, 12, '#ffffff'); this.shake = Math.max(this.shake, 1.5); this.lights.push({ x, y, r: 46, t: 14 }); break; }
        case 'bossDie': for (let i = 0; i < 5; i++) this.ring(x + (this.r() - 0.5) * 30, y + (this.r() - 0.5) * 20, 6, 2 + i * 0.6, 26 + i * 6, i % 2 ? '#ffffff' : C.eye); this.burst(x, y, 60, 4, 60, 2.6, skin.foeA, 3, 2); this.burst(x, y, 30, 3, 46, 2, C.steel, 3, 1.5); this.flash = 0.6; this.flashCol = '#ffffff'; this.shake = 10; this.lights.push({ x, y, r: 200, t: 60 }); break;
        case 'blast': { const r = e.a ?? 20; this.ring(x, y, r * 0.35, r * 0.07, 10, e.b ? C.eshot : C.shot); this.ring(x, y, 2, r * 0.1, 8, '#ffffff'); this.burst(x, y, 8, r * 0.09, 14, 1.8, e.b ? C.eshot : C.shot); this.dust(x, y, 4, 'rgba(60,60,70,0.5)', 2); this.shake = Math.max(this.shake, Math.min(4, r * 0.1)); this.lights.push({ x, y, r: r * 2.4, t: 12 }); break; }
        case 'wake': this.add(4, x, y - 14, 0, -0.8, 16, 1.4, C.eye); break;
        case 'dart': this.burst(x, y, 5, 1.6, 10, 1.3, C.eshot); break;
        case 'hop': case 'thud': this.dust(x, y, 3, rgba(skin.rimLight, 0.45), 2); break;
        case 'slam': this.dust(x, y, 14, rgba(skin.rimLight, 0.6), 5); this.shake = Math.max(this.shake, 6); break;
        case 'ramHit': this.burst(x, y, 10, 2.6, 14, 1.6, '#ffffff'); this.shake = Math.max(this.shake, 3); break;
        case 'spawn': this.ring(x, y, 18, -1.2, 14, C.eye); this.burst(x, y, 8, 1.4, 16, 1.4, C.eye); break;
        case 'wardHit': this.burst(x, y, 4, 1.8, 10, 1.3, C.ward); break;
        case 'wardBreak': this.ring(x, y, 8, 2.4, 14, C.ward); this.burst(x, y, 14, 2.6, 18, 1.5, C.ward); break;
        case 'wardUp': this.ring(x, y, 22, -1.3, 12, C.ward); break;
        case 'armorBreak': { const c = e.a === 1 ? C.brittle : C.cracked; this.burst(x, y, 24, 3.2, 36, 2.8, c, 3, 2); this.ring(x, y, 8, 3, 16, '#ffffff'); this.flash = Math.max(this.flash, 0.25); this.flashCol = '#ffffff'; this.shake = Math.max(this.shake, 6); break; }
        case 'bossPhase': this.burst(x, y, 30, 3.4, 44, 2.6, C.steel, 3, 2); this.ring(x, y, 10, 4, 22, '#ffffff'); this.flash = Math.max(this.flash, 0.3); this.flashCol = '#ffffff'; this.shake = Math.max(this.shake, 7); this.lights.push({ x, y, r: 160, t: 40 }); break;
        case 'bossPhaseOn': this.ring(x, y, 40, -2.4, 16, C.eye); break;
        case 'victory': this.burst(px, py - 30, 50, 4, 70, 2, C.sigil, 3, 3); break;
        case 'room': this.fade = 1; break;
        default:
      }
    }
  }

  step(): void {
    for (let i = 0; i < this.n; i++) {
      this.life[i]--;
      if (this.life[i] <= 0) { // swap-remove
        const j = --this.n;
        this.kind[i] = this.kind[j]; this.x[i] = this.x[j]; this.y[i] = this.y[j]; this.vx[i] = this.vx[j]; this.vy[i] = this.vy[j]; this.life[i] = this.life[j]; this.max[i] = this.max[j]; this.size[i] = this.size[j]; this.col[i] = this.col[j];
        i--; continue;
      }
      const k = this.kind[i];
      if (k === 2) { this.size[i] = Math.max(0.1, this.size[i] + this.vx[i]); continue; }
      this.x[i] += this.vx[i]; this.y[i] += this.vy[i];
      if (k === 3) this.vy[i] += 0.16; else if (k === 1) { this.vx[i] *= 0.92; this.vy[i] *= 0.92; } else { this.vx[i] *= 0.94; this.vy[i] *= 0.94; }
    }
    this.shake *= 0.86; if (this.shake < 0.15) this.shake = 0;
    this.flash *= 0.86; if (this.flash < 0.01) this.flash = 0;
    this.fade *= 0.72; if (this.fade < 0.02) this.fade = 0;
    for (let i = this.lights.length - 1; i >= 0; i--) if (--this.lights[i].t <= 0) this.lights.splice(i, 1);
  }

  draw(g: G): void {
    for (let i = 0; i < this.n; i++) {
      const a = this.life[i] / this.max[i], s = this.size[i];
      g.globalAlpha = Math.min(1, a * 1.6);
      switch (this.kind[i]) {
        case 1: g.fillStyle = this.col[i]; g.beginPath(); g.arc(this.x[i], this.y[i], s * (1.4 - a * 0.4), 0, 6.283); g.fill(); break;
        case 2: g.strokeStyle = this.col[i]; g.lineWidth = 0.6 + a * 1.4; g.beginPath(); g.arc(this.x[i], this.y[i], s, 0, 6.283); g.stroke(); break;
        case 4: g.strokeStyle = this.col[i]; g.lineWidth = s; g.beginPath(); g.moveTo(this.x[i], this.y[i]); g.lineTo(this.x[i] - this.vx[i] * 3, this.y[i] - this.vy[i] * 3); g.stroke(); break;
        default: g.fillStyle = this.col[i]; g.fillRect(this.x[i] - s / 2, this.y[i] - s / 2, s, s);
      }
    }
    g.globalAlpha = 1;
  }
}
