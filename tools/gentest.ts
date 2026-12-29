// Shake-out harness for the layout and interior stages.
import { RNG, hashStr } from '../src/core/rng';
import { planWorld, GenFail, Plan } from '../src/gen/layout';
import { buildRoom, debugLast } from '../src/gen/interior';
import { ABILITIES } from '../src/core/consts';
import { BIOMES } from '../src/gen/biomes';

const N = +(process.argv[2] ?? 50);
const show = process.argv[3];
const reasons = new Map<string, number>();
const bump = (k: string) => reasons.set(k, (reasons.get(k) ?? 0) + 1);
let okPlans = 0, okRooms = 0, totalRooms = 0, tPlan = 0, tRooms = 0;
const CH = '.#%=^bcsSGg~<>ULM?';
function mapAscii(p: Plan): string {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const r of p.rooms) { x0 = Math.min(x0, r.cx); y0 = Math.min(y0, r.cy); x1 = Math.max(x1, r.cx + r.cw); y1 = Math.max(y1, r.cy + r.ch); }
  const W = (x1 - x0) * 4 + 1, H = (y1 - y0) * 2 + 1;
  const g: string[][] = Array.from({ length: H }, () => Array(W).fill(' '));
  for (const r of p.rooms) {
    const ax = (r.cx - x0) * 4, ay = (r.cy - y0) * 2, bx = ax + r.cw * 4, by = ay + r.ch * 2;
    for (let x = ax; x <= bx; x++) { g[ay][x] = '-'; g[by][x] = '-'; }
    for (let y = ay; y <= by; y++) { g[y][ax] = '|'; g[y][bx] = '|'; }
    const label = r.role === 'shrine' ? 'A' + r.zone : r.role === 'threshold' ? 'T' + r.zone : r.role === 'boss' ? 'B' + r.zone : r.role === 'final' ? 'FF' : r.role === 'start' ? 'S' : r.role === 'cache' ? '$' : r.role === 'entry' ? 'E' + r.zone : r.gate ? 'g' + r.zone : String(r.zone);
    for (let i = 0; i < label.length; i++) g[ay + 1][ax + 1 + i] = label[i];
  }
  for (const r of p.rooms) for (const d of r.doors) {
    const ax = (r.cx - x0) * 4, ay = (r.cy - y0) * 2;
    const c = d.kind === 1 ? (d.plateHere ? 'o' : 'x') : ' ';
    if (d.side === 0) g[ay + d.cell * 2 + 1][ax] = c;
    else if (d.side === 1) g[ay + d.cell * 2 + 1][ax + r.cw * 4] = c;
    else if (d.side === 2) g[ay][ax + d.cell * 4 + 2] = c;
    else g[ay + r.ch * 2][ax + d.cell * 4 + 2] = c;
  }
  return g.map(r => r.join('')).join('\n');
}
const TCH: Record<number, string> = { 0: ' ', 1: '#', 2: '%', 3: '=', 4: '^', 5: 'b', 6: 'c', 7: 's', 8: 'G', 9: 'o', 10: '<', 11: '>', 12: 'X', 13: '~', 14: ':', 15: 'L', 16: 'm', 17: 'v' };
for (let i = 0; i < N; i++) {
  const seed = show ?? 'seed' + i;
  const rng = new RNG(hashStr(seed));
  let plan: Plan | null = null;
  const t0 = performance.now();
  try { plan = planWorld(rng.fork('plan')); okPlans++; } catch (e) { if (!(e instanceof GenFail)) { console.log('seed', seed); throw e; } bump('plan: ' + e.message); }
  tPlan += performance.now() - t0;
  if (!plan) continue;
  const t1 = performance.now();
  let allOk = true;
  const built = [];
  const dbg = new Map<number, any>();
  for (const r of plan.rooms) {
    totalRooms++;
    try { built.push(buildRoom(r, rng.fork('room' + r.id))); okRooms++; } catch (e) { if (!(e instanceof GenFail)) { console.log('seed', seed, 'room', r.id); throw e; } allOk = false; built.push(null); dbg.set(r.id, { ...debugLast, msg: (e as Error).message }); bump('room: ' + e.message.replace(/room \d+ /, '').replace(/\dx\d/, '') + ' @' + seed + '#' + r.id); }
  }
  tRooms += performance.now() - t1;
  if (show) {
    console.log(`abilities: ${plan.abilities.map(a => ABILITIES[a].name).join(', ')}  biomes: ${plan.biomes.map(b => BIOMES[b].name).join(', ')}  style ${plan.style}  rooms ${plan.rooms.length}`);
    console.log(mapAscii(plan));
    const which = process.argv[4] === 'bad' ? built.map((b, i) => (b ? -1 : i)).filter(i => i >= 0).slice(0, 4) : process.argv[4] ? process.argv[4].split(',').map(Number) : [];
    for (const id of which) {
      const r = plan.rooms[id], b = built[id];
      console.log(`room ${id} ${r.role} zone ${r.zone} ${r.cw}x${r.ch} gate=${r.gate ? r.gate.spec.fam + '(' + r.gate.spec.p + ')' + r.gate.spec.variant + ' ' + r.gate.purpose + ' dir' + r.gate.dirX : '-'} doors=${r.doors.map(d => 'LRUD'[d.side] + d.pos + (d.kind ? '!' : '') + 'a' + d.area).join(' ')}`);
      if (!b) { const d = dbg.get(id); console.log('FAILED: ' + d.msg + ' / ' + d.why + ' cells ' + d.cells.map((c: number) => (c % d.w) + ',' + Math.floor(c / d.w)).join(' ')); if (d.t) for (let y = 0; y < d.t.length / d.w; y++) { let s = ''; for (let x = 0; x < d.w; x++) s += d.cells.includes(y * d.w + x) ? '@' : TCH[d.t[y * d.w + x]] ?? '?'; console.log(s); } }
      if (b) for (let y = 0; y < r.ch * 18; y++) { let s = ''; for (let x = 0; x < r.cw * 32; x++) s += TCH[b.t[y * r.cw * 32 + x]] ?? '?'; console.log(s); }
    }
    break;
  }
}
console.log(`plans ok ${okPlans}/${N}, rooms ok ${okRooms}/${totalRooms}; plan ${(tPlan / N).toFixed(1)} ms, rooms ${(tRooms / Math.max(1, okPlans)).toFixed(1)} ms per world`);
for (const [k, v] of [...reasons].sort((a, b) => b[1] - a[1])) console.log(String(v).padStart(5), k);
