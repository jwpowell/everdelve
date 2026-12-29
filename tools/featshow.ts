// Print a few rooms of one biome that carry its feature.  node run.mjs tools/featshow.ts SEED BIOME [count] [skip]
import { generateWorld } from '../src/gen/worldgen';
import { FEATURE_TILES } from '../src/gen/features';
const w = generateWorld(process.argv[2] ?? 'S0');
const biome = +(process.argv[3] ?? 4), count = +(process.argv[4] ?? 3), skip = +(process.argv[5] ?? 0);
const TCH: Record<number, string> = { 0: ' ', 1: '#', 2: '%', 3: '=', 4: '^', 5: 'b', 6: 'c', 7: 's', 8: 'G', 9: 'o', 10: '<', 11: '>', 12: 'X', 13: '~', 14: ':', 15: 'L', 16: 'm', 17: 'v' };
let n = 0;
for (const r of w.rooms) {
  if (r.biome !== biome || !r.t.some(v => FEATURE_TILES.includes(v))) continue;
  if (n++ < skip) continue;
  if (n > skip + count) break;
  const g: string[][] = [];
  for (let y = 0; y < r.h; y++) { g.push([]); for (let x = 0; x < r.w; x++) g[y].push(TCH[r.t[y * r.w + x]] ?? '?'); }
  for (const s of r.spawns) g[Math.floor(s.y / 16)][Math.floor(s.x / 16)] = 'e';
  for (const p of r.pickups) g[Math.floor(p.y / 16)][Math.floor(p.x / 16)] = '$';
  for (const l of r.lights) { const lx = Math.floor(l.x / 16), ly = Math.floor(l.y / 16); if (g[ly]?.[lx] === ' ') g[ly][lx] = '*'; }
  console.log(`room ${r.id} ${r.role}/${r.feature} ${r.w}x${r.h} biome ${r.biome} doors ${r.doors.map(d => 'LRUD'[d.side] + d.pos).join(' ')}${r.gate ? ' gate ' + r.gate.spec.fam : ''}`);
  for (const row of g) console.log(row.join(''));
}
