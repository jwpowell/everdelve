// The picture behind the title: looking down a shaft that never ends, walls sliding past, a lone
// delver going down a rope with a lantern, a glow far below. Drawn from nothing but rectangles and
// a hash, so it is the same every time.
import { UI } from './ui';

function hash(n: number): number { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
/** smooth noise along one axis */
function noise(x: number, seed: number): number {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return hash(i * 7919 + seed) * (1 - u) + hash((i + 1) * 7919 + seed) * u;
}

// far to near: each nearer wall is darker, so the shaft reads as depth
const LAYERS = [
  { col: '#222e58', speed: 0.10, base: 0.24, amp: 0.09, period: 41, seed: 11 },
  { col: '#161d3c', speed: 0.22, base: 0.14, amp: 0.12, period: 31, seed: 23 },
  { col: '#080a14', speed: 0.45, base: 0.03, amp: 0.13, period: 23, seed: 41 },
];
const SKY = ['#324578', '#2d3e6e', '#283764', '#23305a', '#1f2a50', '#1b2446', '#181f3d', '#151a34', '#13172e', '#111428'];

// the delver, hanging on the rope: '#' body, 'o' lantern
const DELVER = ['..##.', '..##.', '.###.', '####o', '.###.', '.#.#.', '.#.#.', '##.#.'];

export function drawBackdrop(ui: UI, calm = false): void {
  const W = ui.W, H = ui.H, t = ui.t;
  const band = Math.ceil(H / SKY.length);
  for (let i = 0; i < SKY.length; i++) ui.rect(0, i * band, W, band, SKY[i]);
  // a glow far below
  const pulse = 0.5 + 0.5 * Math.sin(t * 0.02);
  for (let y = 0; y < 60; y += 2) {
    const k = 1 - y / 60, w = Math.round(W * (0.2 + 0.55 * k * k));
    ui.rect((W - w) / 2, H - 2 - y, w, 2, '#ff9a52', (0.035 + 0.02 * pulse) * (0.3 + k));
  }
  // walls
  LAYERS.forEach((L, li) => {
    const scroll = (calm ? 0 : t * L.speed);
    for (let y = 0; y < H; y += 2) {
      const v = (y + scroll) / L.period;
      const wl = Math.round((L.base + L.amp * (noise(v, L.seed) + 0.5 * noise(v * 3.1, L.seed + 5))) * W);
      const wr = Math.round((L.base + L.amp * (noise(v + 50, L.seed + 9) + 0.5 * noise(v * 2.7 + 9, L.seed + 14))) * W);
      ui.rect(0, y, wl, 2, L.col); ui.rect(W - wr, y, wr, 2, L.col);
      // the lip of each wall catches a little of the light from below
      if (li > 0) { const a = 0.05 + 0.1 * (y / H); ui.rect(wl - 1, y, 1, 2, '#ffb070', a); ui.rect(W - wr, y, 1, 2, '#ffb070', a); }
    }
  });
  // motes
  for (let i = 0; i < 26; i++) {
    const sp = 0.1 + hash(i * 31 + 3) * 0.3, x = (0.2 + hash(i * 17 + 1) * 0.6) * W + Math.sin(t * 0.01 + i) * 6;
    const y = H - ((hash(i * 13 + 7) * H + (calm ? 0 : t * sp)) % (H + 20));
    ui.rect(x, y, 1, 1, i % 5 === 0 ? '#ffd98a' : '#8fa4d8', 0.35 + 0.35 * hash(i * 5 + 2));
  }
  if (calm) return;
  // the delver on the rope, swaying a little, lantern lit
  const sway = Math.sin(t * 0.017), rx = Math.round(W * 0.215 + sway * 3), ry = Math.round(H * 0.56 + Math.sin(t * 0.031) * 2);
  for (let y = 0; y < ry; y += 4) ui.rect(Math.round(W * 0.215 + sway * 3 * (y / ry)), y, 1, 4, '#05060c');
  const flick = 0.75 + 0.25 * Math.sin(t * 0.23) * Math.sin(t * 0.071);
  // lantern light: three rough discs
  const lx = rx + 6, ly = ry + 7;
  for (const R of [22, 14, 7]) for (let dy = -R; dy < R; dy += 2) { const hw = Math.round(Math.sqrt(R * R - dy * dy)); ui.rect(lx - hw, ly + dy, hw * 2, 2, '#ffb45e', 0.07 * flick); }
  DELVER.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const c = row[i]; if (c === '#') ui.rect(rx - 4 + i * 2, ry + j * 2, 2, 2, '#05060c'); else if (c === 'o') ui.rect(rx - 4 + i * 2, ry + j * 2, 2, 2, '#fff0c0'); } });
}
