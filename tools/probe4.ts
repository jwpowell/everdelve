// Door-to-door (or cell-to-cell) probe: what the tile-level nav believes against what real physics finds.
//   node run.mjs tools/probe4.ts SEED ROOM fromDoor toDoor [mask] [maxStates]
import { generateWorld } from '../src/gen/worldgen';
import { roomEnv, travel } from '../src/bot/roomcheck';
import { Nav } from '../src/gen/nav';
import { atlas } from '../src/gen/calib';
const w = generateWorld(process.argv[2]);
const r = w.rooms[+process.argv[3]];
const i = +process.argv[4], j = +process.argv[5], mask = +(process.argv[6] ?? 0);
const tOpen = r.t.slice();
for (const sh of r.shutters) tOpen[sh.y * r.w + sh.x] = sh.open;
const env = roomEnv(r, tOpen);
console.log(`room ${r.id} ${r.role} cls ${r.cls} wind ${r.wind} biome ${r.biome} doors ${r.doors.map(d => 'LRUD'[d.side] + d.pos + 'a' + d.area).join(' ')} cells ${r.doorCells.map(c => (c % r.w) + ',' + Math.floor(c / r.w)).join(' ')}`);
const from = i >= 1000 ? i - 1000 : r.doorCells[i], to = j >= 1000 ? j - 1000 : r.doorCells[j];
const nav = new Nav({ w: r.w, h: r.h, t: tOpen }, r.cls, r.wind);
const d = nav.reach([from]);
console.log('nav frames', d[to]);
// nav path: walk back greedily
{
  const moves = atlas(r.cls, r.wind);
  const path: string[] = [];
  let c = to, guard = 0;
  const back = nav.reachTo([to]);
  c = from;
  while (c !== to && guard++ < 200) {
    // pick the neighbour that lowers the remaining distance, among reachable successors
    let best = -1, bd = back[c], bm = '';
    const x = c % r.w, y = (c - x) / r.w;
    for (const mv of moves) {
      const tx = x + mv.dx, ty = y + mv.dy; if (tx < 0 || ty < 0 || tx >= r.w || ty >= r.h) continue;
      const k = ty * r.w + tx;
      if (back[k] + mv.f <= back[c] + 0.01 && back[k] < bd && (nav as any).maskFree && mv.masks.some(m => (nav as any).maskFree(x, y, mv, m))) { bd = back[k]; best = k; bm = `(${mv.dx},${mv.dy})`; }
    }
    if (best < 0) {
      // falls / drops are not atlas moves: look straight down
      for (let yy = y + 1; yy < r.h; yy++) for (const dx of [-1, 0, 1]) { const k = yy * r.w + x + dx; if (nav.stand[k] && back[k] < bd) { bd = back[k]; best = k; bm = `fall(${dx},${yy - y})`; } }
    }
    if (best < 0) { path.push('?'); break; }
    path.push(`${x},${y}${bm}`); c = best;
  }
  console.log('nav path:', path.join(' -> '));
}
const res = travel(r, env, from, to, mask, +(process.argv[7] ?? 3000000), true);
console.log('real:', res.ok, res.states, res.capped, res.frames);
