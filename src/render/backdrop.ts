// What lies behind the room: a gradient and two layers of big, dim silhouettes that slide with the camera.
// Each biome has its own shapes; nothing here is brighter than the terrain's lit edges.
import { Skin, h2, rgba, poly } from './palette';

type G = CanvasRenderingContext2D;
export const BACK_W = 768, BACK_H = 384; // world px of one tileable layer

function layer(skin: Skin, far: boolean, scale: number, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(BACK_W * scale); c.height = Math.round(BACK_H * scale);
  // the far layer carries the sky too and is opaque: one plain copy fills the screen
  const g = c.getContext('2d', { alpha: !far })!;
  g.scale(c.width / BACK_W, c.height / BACK_H);
  if (far) {
    const gr = g.createLinearGradient(0, 0, 0, BACK_H); gr.addColorStop(0, skin.sky0); gr.addColorStop(0.75, skin.sky1); gr.addColorStop(1, skin.sky1); g.fillStyle = gr; g.fillRect(0, 0, BACK_W, BACK_H);
    if (skin.key === 'forge') { const em = g.createLinearGradient(0, BACK_H * 0.45, 0, BACK_H); em.addColorStop(0, rgba(skin.glow, 0)); em.addColorStop(1, rgba(skin.glow, 0.22)); g.fillStyle = em; g.fillRect(0, 0, BACK_W, BACK_H); } // the glow of the fires below
  }
  const col = far ? skin.far : skin.mid;
  g.fillStyle = col; g.strokeStyle = col;
  const R = (i: number, s = 0) => h2(i, far ? 1 : 2, seed + s);
  // every shape is drawn twice, one layer-width apart, so the layer tiles without a seam
  const twice = (fn: (ox: number) => void) => { fn(0); fn(-BACK_W); fn(BACK_W); };
  switch (skin.key) {
    case 'moss': {
      const n = far ? 7 : 5;
      for (let i = 0; i < n; i++) {
        const x = (i + R(i) * 0.7) * (BACK_W / n), w = (far ? 16 : 30) + R(i, 1) * (far ? 22 : 44);
        twice(ox => {
          poly(g, [ox + x - w * 0.6, BACK_H, ox + x - w * 0.42, 0, ox + x + w * 0.42, 0, ox + x + w * 0.6, BACK_H]); g.fill();
          g.beginPath(); g.ellipse(ox + x, 8 + R(i, 2) * 30, w * 2.1, 34 + R(i, 3) * 30, 0, 0, 7); g.fill();
          g.lineWidth = 2; g.beginPath(); const vx = ox + x + w * (R(i, 4) - 0.5) * 3; g.moveTo(vx, 30); g.quadraticCurveTo(vx + 14, 90 + R(i, 5) * 60, vx - 4, 130 + R(i, 6) * 90); g.stroke();
        });
      }
      break;
    }
    case 'sky': {
      const n = far ? 6 : 4;
      for (let i = 0; i < n; i++) {
        const x = (i + R(i) * 0.8) * (BACK_W / n), y = 40 + R(i, 1) * (BACK_H - 120), w = (far ? 50 : 80) + R(i, 2) * 60;
        twice(ox => {
          if (R(i, 3) > 0.45) { // cloud bank
            g.beginPath(); for (let k = 0; k < 5; k++) g.ellipse(ox + x + (k - 2) * w * 0.26, y + ((k % 2) ? -6 : 3), w * 0.24, 13 + R(i * 7 + k, 4) * 12, 0, 0, 7); g.fill();
            g.fillRect(ox + x - w * 0.6, y + 2, w * 1.2, 14);
          } else { // floating rock
            poly(g, [ox + x - w * 0.5, y, ox + x + w * 0.5, y, ox + x + w * 0.2, y + w * 0.5, ox + x - w * 0.05, y + w * 0.8, ox + x - w * 0.3, y + w * 0.4]); g.fill();
            g.fillRect(ox + x - w * 0.55, y - 5, w * 1.1, 7);
          }
        });
      }
      break;
    }
    case 'umbra': {
      const n = far ? 11 : 8;
      for (let i = 0; i < n; i++) {
        const x = (i + R(i) * 0.8) * (BACK_W / n), w = 12 + R(i, 1) * (far ? 26 : 40), ht = 50 + R(i, 2) * (far ? 120 : 170);
        twice(ox => {
          if (i % 2) poly(g, [ox + x - w, 0, ox + x + w, 0, ox + x + (R(i, 3) - 0.5) * w, ht]); else poly(g, [ox + x - w, BACK_H, ox + x + w, BACK_H, ox + x + (R(i, 3) - 0.5) * w, BACK_H - ht]);
          g.fill();
        });
      }
      if (!far) { g.fillStyle = rgba(skin.glow, 0.16); for (let i = 0; i < 9; i++) twice(ox => { g.fillRect(ox + R(i, 8) * BACK_W, 40 + R(i, 9) * (BACK_H - 80), 2, 2); }); }
      break;
    }
    case 'gale': {
      const n = far ? 5 : 4;
      for (let i = 0; i < n; i++) {
        const x = (i + R(i) * 0.6) * (BACK_W / n), w = (far ? 60 : 90) + R(i, 1) * 70, ht = 90 + R(i, 2) * (far ? 150 : 210);
        twice(ox => {
          poly(g, [ox + x - w * 0.62, BACK_H, ox + x - w * 0.5, BACK_H - ht * 0.6, ox + x - w * 0.34, BACK_H - ht * 0.62, ox + x - w * 0.3, BACK_H - ht, ox + x + w * 0.28, BACK_H - ht, ox + x + w * 0.36, BACK_H - ht * 0.7, ox + x + w * 0.5, BACK_H - ht * 0.72, ox + x + w * 0.6, BACK_H]); g.fill();
        });
      }
      g.lineWidth = far ? 1.5 : 2.5; g.globalAlpha = 0.7;
      for (let i = 0; i < 7; i++) twice(ox => { const y = 20 + R(i, 5) * 160, x = R(i, 6) * BACK_W, l = 60 + R(i, 7) * 120; g.beginPath(); g.moveTo(ox + x, y); g.quadraticCurveTo(ox + x + l * 0.5, y - 5, ox + x + l, y + 2); g.stroke(); });
      g.globalAlpha = 1;
      break;
    }
    case 'sunken': {
      const n = far ? 6 : 4, gap = BACK_W / n;
      for (let i = 0; i < n; i++) {
        const x = i * gap + gap * 0.5, w = far ? 16 : 26;
        twice(ox => {
          g.fillRect(ox + x - w / 2, 60, w, BACK_H); g.fillRect(ox + x - w * 0.8, 52, w * 1.6, 10); g.fillRect(ox + x - w * 0.8, BACK_H - 26, w * 1.6, 26);
          g.lineWidth = far ? 8 : 12; g.beginPath(); g.arc(ox + x + gap / 2, 62, gap / 2 - w / 2, Math.PI, 0); g.stroke();
          if (R(i, 2) > 0.4) for (let k = 0; k < 3; k++) g.fillRect(ox + x + w, 120 + k * 60 + R(i, 3) * 20, gap - w * 2, far ? 3 : 5);
        });
      }
      g.fillRect(0, 0, BACK_W, 30);
      break;
    }
    default: { // forge
      const n = far ? 5 : 4;
      for (let i = 0; i < n; i++) {
        const x = (i + R(i) * 0.7) * (BACK_W / n), w = (far ? 10 : 16) + R(i, 1) * 10;
        twice(ox => {
          g.fillRect(ox + x - w / 2, 0, w, BACK_H);
          for (let k = 0; k < 4; k++) g.fillRect(ox + x - w * 0.8, 40 + k * 90 + R(i, 2) * 30, w * 1.6, 7);
          const y = 60 + R(i, 3) * (BACK_H - 140);
          g.fillRect(ox + x, y, BACK_W / n * 0.8, w * 0.7);
          if (R(i, 4) > 0.35) { // a toothed wheel with an open hub
            const gx = ox + x + 50 + R(i, 5) * 40, gy = 90 + R(i, 6) * 180, gr = (far ? 20 : 34) + R(i, 7) * 14, teeth = far ? 9 : 11, a0 = R(i, 8);
            g.beginPath();
            for (let t = 0; t < teeth * 4; t++) { const a = a0 + (t / (teeth * 4)) * 6.283, rr = (t & 3) < 2 ? gr : gr * 0.8; g.lineTo(gx + Math.cos(a) * rr, gy + Math.sin(a) * rr); }
            g.closePath();
            g.moveTo(gx + gr * 0.34, gy); g.arc(gx, gy, gr * 0.34, 0, 6.283, true);
            for (let k = 0; k < 5; k++) { const a = a0 + (k / 5) * 6.283, hx = gx + Math.cos(a) * gr * 0.58, hy = gy + Math.sin(a) * gr * 0.58; g.moveTo(hx + gr * 0.1, hy); g.arc(hx, hy, gr * 0.1, 0, 6.283, true); }
            g.fill('evenodd');
          }
        });
      }
      if (!far) { for (let i = 0; i < 4; i++) twice(ox => { const x = ox + R(i, 9) * BACK_W, y = 70 + R(i, 10) * 200; g.fillStyle = rgba(skin.glow, 0.2); g.fillRect(x, y, 14, 9); g.fillStyle = rgba(skin.glow, 0.1); g.fillRect(x - 3, y - 3, 20, 15); }); }
    }
  }
  return c;
}

export class Backdrop {
  private far: HTMLCanvasElement; private mid: HTMLCanvasElement;
  /** `scale` = device pixels per world pixel: the layers are made at screen size so drawing them is a plain copy. */
  constructor(public skin: Skin, private scale: number, seed: number) {
    this.far = layer(skin, true, scale, seed); this.mid = layer(skin, false, scale, seed + 5);
  }
  /** Fill the viewport (device px rect) for a camera at camX, camY (world px) in a room of the given world size. */
  draw(g: G, ox: number, oy: number, vw: number, vh: number, camX: number, camY: number, roomH: number, midLayer = true): void {
    const span = Math.max(1, roomH - 288), s = this.scale;
    const w = this.far.width, h = this.far.height;
    for (const [img, par] of [[this.far, 0.12], [this.mid, 0.3]] as [HTMLCanvasElement, number][]) {
      if (img === this.mid && !midLayer) break;
      let x = -Math.round(((camX * par) % BACK_W) * s); if (x > 0) x -= w;
      const y = Math.round(Math.max(vh - h, Math.min(0, -(camY / span) * (BACK_H - 288) * s * (0.5 + par)))); // a tall room slides the layer by its spare height
      for (let dx = x; dx < vw; dx += w) g.drawImage(img, ox + dx, oy + y);
    }
  }
}
