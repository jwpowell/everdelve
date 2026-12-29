// Show rooms whose biome feature had to be taken out again, with the cells the validator complained about.
//   node run.mjs tools/featdbg.ts [worlds] [biome] [show]
import { generateWorld } from '../src/gen/worldgen';
import { featFail } from '../src/gen/interior';
import { Nav } from '../src/gen/nav';
const N = +(process.argv[2] ?? 10), biome = process.argv[3] ? +process.argv[3] : -1, show = +(process.argv[4] ?? 3);
featFail.keep = true;
for (let i = 0; i < N; i++) generateWorld('S' + i);
console.log(featFail.n, 'of', featFail.tried, featFail.why);
const TCH: Record<number, string> = { 0: ' ', 1: '#', 2: '%', 3: '=', 4: '^', 5: 'b', 6: 'c', 7: 's', 8: 'G', 9: 'o', 10: '<', 11: '>', 12: 'X', 13: '~', 14: ':', 15: 'L', 16: 'm', 17: 'v' };
let n = 0;
for (const s of featFail.shots) {
  if (biome >= 0 && s.biome !== biome) continue;
  if (n++ >= show) break;
  const h = s.t.length / s.w;
  console.log(`biome ${s.biome}: ${s.why}`);
  const nav = new Nav({ w: s.w, h, t: s.t }, s.biome === 1 ? 'L' : s.biome === 3 ? 'W' : 'N', 1);
  const reach = nav.reach([s.cells[0]]);
  for (let y = 0; y < h; y++) { let row = ''; for (let x = 0; x < s.w; x++) row += s.cells.includes(y * s.w + x) ? '@' : reach[y * s.w + x] < Infinity ? '.' : TCH[s.t[y * s.w + x]] ?? '?'; console.log(row); }
}
