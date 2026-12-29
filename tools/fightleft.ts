// Arena fights the bot does not finish: what is left standing, and where.  node run.mjs tools/fightleft.ts N [prefix] [show]
import { generateWorld } from '../src/gen/worldgen';
import { newRun, setLoadout, stepRun } from '../src/sim/run';
import { fightInput, newFightBot } from '../src/bot/fighter';
import { enterRoom, Run } from '../src/sim/run';
import { grantAbility, HH } from '../src/sim/player';
import { ABILITIES } from '../src/core/consts';
// (as in tools/fight.ts: arrive holding what a player would hold there)
function arriveAt(run: Run, roomId: number): void {
  const w = run.world, r = w.rooms[roomId];
  for (const a of w.abilities) if (r.held & (1 << a)) grantAbility(run.player, a, ABILITIES[a].active);
  enterRoom(run, roomId);
  const c = r.doorCells[0];
  const d = r.doors[0];
  run.player.x = d.side === 0 ? 40 : d.side === 1 ? r.w * 16 - 40 : (c % r.w) * 16 + 8; run.player.y = (Math.floor(c / r.w) + 1) * 16 - HH;
  run.player.safeX = run.player.x; run.player.safeY = run.player.y;
}
import { runPool, serve, isMainThread } from './pool';

interface Left { seed: string; room: number; left: string[]; map: string[]; }
function one(job: { seed: string }): Left[] {
  const w = generateWorld(job.seed);
  const out: Left[] = [];
  for (const r of w.rooms) {
    if (r.feature !== 'arena') continue;
    const run = newRun(w);
    setLoadout(run, w.startWeapon, []);
    arriveAt(run, r.id);
    const bot = newFightBot();
    while (!run.over && run.fight.state !== 3 && run.frame < 60 * 240) stepRun(run, fightInput(run, bot));
    if (run.fight.state === 3 || run.over) continue;
    const TCH: Record<number, string> = { 0: ' ', 1: '#', 3: '=', 4: '^', 9: 'o', 10: '<', 11: '>', 12: 'X', 13: '~' };
    const g: string[][] = [];
    for (let y = 0; y < r.h; y++) { g.push([]); for (let x = 0; x < r.w; x++) g[y].push(TCH[r.t[y * r.w + x]] ?? '?'); }
    const left: string[] = [];
    for (const f of run.foes) if (f.hp > 0) { left.push(`${w.bestiary[f.type]?.name ?? '?'} hp ${f.hp.toFixed(1)} at ${Math.round(f.x)},${Math.round(f.y)}`); const gy = Math.floor(f.y / 16), gx = Math.floor(f.x / 16); if (g[gy]?.[gx]) g[gy][gx] = 'E'; }
    { const gy = Math.floor(run.player.y / 16), gx = Math.floor(run.player.x / 16); if (g[gy]?.[gx]) g[gy][gx] = 'P'; }
    out.push({ seed: job.seed, room: r.id, left, map: g.map(row => row.join('')) });
  }
  return out;
}
async function main() {
  const N = +(process.argv[2] ?? 100), prefix = process.argv[3] ?? 'F', show = +(process.argv[4] ?? 4);
  const res = (await runPool<{ seed: string }, Left[]>(Array.from({ length: N }, (_, i) => ({ seed: prefix + i })))).flat();
  console.log(`${res.length} unfinished arena fights over ${N} seeds`);
  for (const r of res) console.log(`${r.seed} room ${r.room}: ${r.left.join('; ')}`);
  for (const r of res.slice(0, show)) { console.log(`${r.seed} room ${r.room}`); for (const row of r.map) console.log(row); }
}
if (isMainThread) main(); else serve(one);
