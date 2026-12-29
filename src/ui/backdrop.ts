// The picture behind the title: looking down a shaft that never ends, walls sliding past, a few
// motes of light rising. Drawn from nothing but rectangles and a hash, so it is the same every time.
import { UI } from './ui';

function hash(n: number): number { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
/** smooth noise along one axis */
function noise(x: number, seed: number): number {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return hash(i * 7919 + seed) * (1 - u) + hash((i + 1) * 7919 + seed) * u;
}

const LAYERS = [
  { col: '#161d36', speed: 0.12, base: 0.20, amp: 0.10, period: 37, seed: 11 },
  { col: '#10152a', speed: 0.25, base: 0.12, amp: 0.13, period: 29, seed: 23 },
  { col: '#090c18', speed: 0.5, base: 0.04, amp: 0.14, period: 23, seed: 41 },
];
const SKY = ['#1d2646', '#1b2342', '#19203d', '#171d38', '#151a33', '#13172e', '#111429', '#0f1224'];

export function drawBackdrop(ui: UI, calm = false): void {
  const W = ui.W, H = ui.H, t = ui.t;
  const band = Math.ceil(H / SKY.length);
  for (let i = 0; i < SKY.length; i++) ui.rect(0, i * band, W, band, SKY[i]);
  // a glow far below
  const pulse = 0.5 + 0.5 * Math.sin(t * 0.02);
  for (let y = 0; y < 46; y += 2) {
    const k = 1 - y / 46, w = Math.round(W * (0.16 + 0.5 * k * k));
    ui.rect((W - w) / 2, H - 2 - y, w, 2, '#ff9e58', (0.03 + 0.015 * pulse) * (0.4 + k));
  }
  // walls
  for (const L of LAYERS) {
    const scroll = (calm ? 0 : t * L.speed);
    for (let y = 0; y < H; y += 2) {
      const v = (y + scroll) / L.period;
      const wl = Math.round((L.base + L.amp * (noise(v, L.seed) + 0.5 * noise(v * 3.1, L.seed + 5))) * W);
      const wr = Math.round((L.base + L.amp * (noise(v + 50, L.seed + 9) + 0.5 * noise(v * 2.7 + 9, L.seed + 14))) * W);
      ui.rect(0, y, wl, 2, L.col); ui.rect(W - wr, y, wr, 2, L.col);
    }
  }
  // motes
  for (let i = 0; i < 26; i++) {
    const sp = 0.1 + hash(i * 31 + 3) * 0.3, x = (0.2 + hash(i * 17 + 1) * 0.6) * W + Math.sin(t * 0.01 + i) * 6;
    const y = H - ((hash(i * 13 + 7) * H + (calm ? 0 : t * sp)) % (H + 20));
    ui.rect(x, y, 1, 1, i % 5 === 0 ? '#ffd98a' : '#8fa4d8', 0.35 + 0.35 * hash(i * 5 + 2));
  }
}
