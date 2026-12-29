// Print rooms of a seed with their lights: '*' a light's centre, '.' air inside a light.  node run.mjs tools/lightshow.ts SEED [biome] [count] [skip]
import { generateWorld } from '../src/gen/worldgen';
const w = generateWorld(process.argv[2] ?? 'S0');
const biome = +(process.argv[3] ?? 2), count = +(process.argv[4] ?? 3), skip = +(process.argv[5] ?? 0);
const TCH: Record<number, string> = { 0: ' ', 1: '#', 2: '%', 3: '=', 4: '^', 5: 'b', 6: 'c', 7: 's', 8: 'G', 9: 'o', 10: '<', 11: '>', 12: 'X', 13: '~', 14: ':', 15: 'L', 16: 'm', 17: 'v' };
let n = 0, rooms = 0, lights = 0;
for (const r of w.rooms) { rooms++; lights += r.lights.length; }
console.log(`${rooms} rooms, ${(lights / rooms).toFixed(1)} lights per room`);
for (const r of w.rooms) {
  if (r.biome !== biome) continue;
  if (n++ < skip) continue;
  if (n > skip + count) break;
  console.log(`room ${r.id} ${r.role}/${r.feature} ${r.w}x${r.h} doors ${r.doors.map(d => 'LRUD'[d.side] + d.pos).join(' ')}${r.gate ? ' gate ' + r.gate.spec.fam + '(' + r.gate.spec.p + ')' : ''} lights ${r.lights.length}: ${[0, 1, 2, 3, 4, 5, 6].map(c => r.lights.filter(l => l.c === c).length).join('/')}`);
  for (let y = 0; y < r.h; y++) {
    let row = '';
    for (let x = 0; x < r.w; x++) {
      const v = r.t[y * r.w + x];
      const px = x * 16 + 8, py = y * 16 + 8;
      const c = r.lights.some(l => Math.floor(l.x / 16) === x && Math.floor(l.y / 16) === y);
      const lit = r.lights.some(l => Math.hypot(l.x - px, l.y - py) <= l.r);
      row += c ? '*' : v === 0 ? (lit ? '.' : ' ') : TCH[v] ?? '?';
    }
    console.log(row);
  }
}
