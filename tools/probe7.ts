// Biome feature physics, measured with the real player and no abilities:
//   pools (how deep, how far below the bank the surface may lie, both ways across and out from the bottom),
//   springcaps (how high a ledge beside one can be), belts (walking against one).
//   node run.mjs tools/probe7.ts
import { T } from '../src/core/consts';
import { Env, newPlayer, stepPlayer, HH } from '../src/sim/player';
import { search } from '../src/bot/search';
import { LOWG, WIND } from '../src/gen/calib';

const W = 40, H = 24;
function blank(): Uint8Array { const t = new Uint8Array(W * H).fill(T.EMPTY); for (let x = 0; x < W; x++) { t[x] = T.SOLID; t[(H - 1) * W + x] = T.SOLID; } for (let y = 0; y < H; y++) { t[y * W] = T.SOLID; t[y * W + W - 1] = T.SOLID; } return t; }
function rect(t: Uint8Array, x0: number, y0: number, x1: number, y1: number, v: number) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) t[y * W + x] = v; }
function go(t: Uint8Array, cls: string, fx: number, fy: number, tx: number, ty: number, inWater = false): string {
  const env: Env = { w: W, h: H, t, grav: cls === 'L' ? LOWG : 1, wind: cls === 'WT' ? WIND : cls === 'WH' ? -WIND : 0, anchors: [] };
  const p = newPlayer(fx * 16 + 8, (fy + 1) * 16 - HH);
  if (!inWater) for (let i = 0; i < 3; i++) stepPlayer(p, 0, env, null);
  const goal = { x0: tx * 16 + 2, x1: tx * 16 + 14, y0: ty * 16, y1: ty * 16 + 16 };
  const a = search(env, [p], { goal, needGround: true, guided: true, weight: 2, maxStates: 1500000 });
  if (a.ok) return `yes(${a.frames}f)`;
  const b = search(env, [newPlayerAt(env, fx, fy, inWater)], { goal, needGround: true, guided: false, maxStates: 6000000 });
  return b.ok ? `flood-only(${b.frames}f)` : b.capped ? 'capped' : 'NO';
}
function newPlayerAt(env: Env, fx: number, fy: number, inWater: boolean) { const p = newPlayer(fx * 16 + 8, (fy + 1) * 16 - HH); if (!inWater) for (let i = 0; i < 3; i++) stepPlayer(p, 0, env, null); return p; }

const G = 14; // bank floor row
console.log('POOLS: bank floor at row 14; pool of length L, depth d (tiles of basin below the bank), surface s tiles below the bank top');
for (const cls of ['N', 'L', 'WT', 'WH']) for (const s of [0, 1, 2]) for (const d of [1, 2, 3, 5]) {
  if (d <= s) continue;
  const out: string[] = [];
  for (const L of [1, 2, 4, 9]) {
    const t = blank();
    rect(t, 1, G, W - 2, H - 2, T.SOLID);
    const a = 12, b = a + L - 1;
    rect(t, a, G, b, G + d - 1, T.EMPTY);
    rect(t, a, G + s, b, G + d - 1, T.WATER);
    const across = go(t, cls, a - 3, G - 1, b + 3, G - 1), back = go(t, cls, b + 3, G - 1, a - 3, G - 1);
    const up1 = go(t, cls, a, G + d - 1, a - 2, G - 1, true), up2 = go(t, cls, b, G + d - 1, b + 2, G - 1, true);
    out.push(`L${L}: ${across} ${back} out ${up1} ${up2}`);
  }
  console.log(`  [${cls}] s=${s} d=${d}  ${out.join(' | ')}`);
}
console.log('POOL under a low ceiling (2 tiles of air over the bank), s=0/1, d=2, L=6');
for (const s of [0, 1]) for (const head of [2, 3]) {
  const t = blank();
  rect(t, 1, G, W - 2, H - 2, T.SOLID); rect(t, 1, 1, W - 2, G - head - 1, T.SOLID);
  rect(t, 12, G, 17, G + 1, T.EMPTY); rect(t, 12, G + s, 17, G + 1, T.WATER);
  console.log(`  s=${s} head=${head}: ${go(t, 'N', 9, G - 1, 20, G - 1)} ${go(t, 'N', 20, G - 1, 9, G - 1)} out ${go(t, 'N', 12, G + 1, 10, G - 1, true)}`);
}
console.log('SPRINGCAPS: cap in a flat floor, ledge k tiles high beginning g tiles to the right; from 4 tiles left of the cap');
for (const cls of ['N', 'L', 'WT', 'WH']) {
  const rows: string[] = [];
  for (const g of [1, 2, 3]) {
    let best = 0;
    for (let k = 3; k <= 12; k++) {
      const t = blank();
      rect(t, 1, G, W - 2, H - 2, T.SOLID);
      t[G * W + 14] = T.BOUNCE;
      rect(t, 14 + g, G - k, W - 2, G - 1, T.SOLID);
      if (go(t, cls, 10, G - 1, 14 + g + 1, G - k - 1).startsWith('NO')) break;
      best = k;
    }
    rows.push(`gap ${g}: up to ${best}`);
  }
  // without the cap
  let plain = 0;
  for (let k = 1; k <= 6; k++) { const t = blank(); rect(t, 1, G, W - 2, H - 2, T.SOLID); rect(t, 15, G - k, W - 2, G - 1, T.SOLID); if (go(t, cls, 10, G - 1, 16, G - k - 1).startsWith('NO')) break; plain = k; }
  console.log(`  [${cls}] ${rows.join(', ')} (a plain jump: ${plain})`);
}
console.log('SPRINGCAP in a pit: cap at the bottom of a pit w wide and d deep: out to either side?');
for (const cls of ['N', 'L', 'WT', 'WH']) {
  const out: string[] = [];
  for (const w of [1, 2, 3]) for (const d of [1, 2, 3, 4, 5]) {
    const t = blank();
    rect(t, 1, G, W - 2, H - 2, T.SOLID);
    rect(t, 14, G, 14 + w - 1, G + d - 1, T.EMPTY); rect(t, 14, G + d, 14 + w - 1, G + d, T.BOUNCE);
    out.push(`w${w}d${d}:${go(t, cls, 14, G + d - 1, 11, G - 1).replace(/\(.*/, '')}/${go(t, cls, 14, G + d - 1, 14 + w + 2, G - 1).replace(/\(.*/, '')}`);
  }
  console.log(`  [${cls}] ${out.join(' ')}`);
}
console.log('BELTS: 10 tiles of belt in a flat floor, walking across both ways');
for (const cls of ['N', 'L', 'WT', 'WH']) for (const dir of [T.BELT_L, T.BELT_R]) {
  const t = blank();
  rect(t, 1, G, W - 2, H - 2, T.SOLID); rect(t, 12, G, 21, G, dir);
  console.log(`  [${cls}] belt ${dir === T.BELT_L ? 'left' : 'right'}: ${go(t, cls, 9, G - 1, 24, G - 1)} ${go(t, cls, 24, G - 1, 9, G - 1)}`);
}
