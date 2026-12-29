// The bot fights every arena and boss of each seed, arriving with what a player would hold there.
//   node run.mjs tools/fight.ts N [prefix] [--mods=a,b] [--weapon=k] [--trace=SEED:ROOM]
import { generateWorld } from '../src/gen/worldgen';
import { newRun, enterRoom, setLoadout, stepRun, Run } from '../src/sim/run';
import { grantAbility, HH } from '../src/sim/player';
import { ABILITIES } from '../src/core/consts';
import { fightInput, newFightBot } from '../src/bot/fighter';
import { CHASSIS_NAME, SWEEP } from '../src/sim/foes';
import { WEAPONS, MODS } from '../src/sim/arms';
import { runPool, serve, isMainThread } from './pool';

export function arriveAt(run: Run, roomId: number): void {
  const w = run.world, r = w.rooms[roomId];
  for (const a of w.abilities) if (r.held & (1 << a)) grantAbility(run.player, a, ABILITIES[a].active);
  enterRoom(run, roomId);
  const c = r.doorCells[0];
  const d = r.doors[0];
  run.player.x = d.side === 0 ? 40 : d.side === 1 ? r.w * 16 - 40 : (c % r.w) * 16 + 8; run.player.y = (Math.floor(c / r.w) + 1) * 16 - HH;
  run.player.safeX = run.player.x; run.player.safeY = run.player.y;
  if (r.feature === 'final') run.cores = w.coresNeeded;
}

interface Job { seed: string; weapon: number; mods: number[]; trace: number; }
interface Res { seed: string; room: number; kind: string; tag: string; win: boolean; dead: boolean; frames: number; hurt: number; hp: number; ms: number; left: string[]; }
const SWN = ['over', 'through', 'under', 'above', 'floor'];

function one(job: Job): Res[] {
  const w = generateWorld(job.seed);
  const out: Res[] = [];
  for (const r of w.rooms) {
    if (!r.arena) continue;
    if (job.trace >= 0 && r.id !== job.trace) continue;
    const t0 = Date.now();
    const run = newRun(w);
    setLoadout(run, job.weapon >= 0 ? job.weapon : w.startWeapon, job.mods);
    arriveAt(run, r.id);
    const bot = newFightBot();
    const limit = 60 * 240;
    let last = '';
    while (!run.over && run.fight.state !== 3 && run.frame < limit) {
      const inp = fightInput(run, bot);
      stepRun(run, inp);
      if (job.trace >= 0) {
        for (const e of run.events) if (['hurt', 'lock', 'bossPhase', 'armorBreak', 'sweepWarn', 'cleared', 'bossDie', 'death'].includes(e.k)) console.log(`f${run.frame} ${e.k} a=${e.a} b=${e.b}`);
        if (run.frame % 120 === 0 || bot.last !== last) { last = bot.last; if (run.frame % 30 === 0) { const b = run.foes.find(f => f.boss >= 0); console.log(`f${run.frame} pol=${bot.last} p=${run.player.x.toFixed(0)},${run.player.y.toFixed(0)} hp=${run.player.hp} foes=${run.foes.length} ${b ? `boss hp=${b.hp.toFixed(1)} at ${b.x.toFixed(0)},${b.y.toFixed(0)} ph=${b.phase} armor=${b.armor}` : ''} hz=${run.hz.map(h => h.k).join('')} fight=${run.fight.state} ${run.foes.filter(f => f.boss < 0).map(f => `[${w.bestiary[f.type].name} ${f.x.toFixed(0)},${f.y.toFixed(0)} hp${f.hp.toFixed(1)} face${f.face} up${f.up} w${f.ward}]`).join('')}`); } }
      }
    }
    let tag = r.feature;
    if (r.boss >= 0) { const bd = w.bosses[r.boss]; tag = `${bd.final ? 'final ' : ''}${CHASSIS_NAME[bd.chassis]} ${bd.sweeps.map(s => SWN[s.kind] + ':' + ABILITIES[s.ability].key).join('+') || (bd.armor ? 'armor:' + ABILITIES[bd.ability].key : 'plain:' + ABILITIES[bd.ability].key)}`; }
    out.push({ seed: job.seed, room: r.id, kind: r.feature, tag, win: run.fight.state === 3 || run.over === 2 || run.winT > 0, dead: run.over === 1, frames: run.frame, hurt: run.stats.hurt, hp: run.player.hp, ms: Date.now() - t0, left: run.foes.filter(f => f.hp > 0).map(f => w.bestiary[f.type].boss >= 0 ? 'boss' : w.bestiary[f.type].name) });
  }
  void SWEEP;
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const flags = new Map(args.filter(a => a.startsWith('--')).map(a => { const [k, v] = a.slice(2).split('='); return [k, v ?? '']; }));
  const pos = args.filter(a => !a.startsWith('--'));
  const N = +(pos[0] ?? 10), prefix = pos[1] ?? 'F';
  const weapon = flags.has('weapon') ? +flags.get('weapon')! : -1;
  const mods = flags.has('mods') ? flags.get('mods')!.split(',').filter(s => s).map(Number) : [];
  if (flags.has('trace')) { const [seed, room] = flags.get('trace')!.split(':'); const r = one({ seed, weapon, mods, trace: +room }); console.log(JSON.stringify(r)); return; }
  const t0 = Date.now();
  const res = (await runPool<Job, Res[]>(Array.from({ length: N }, (_, i) => ({ seed: prefix + i, weapon, mods, trace: -1 })))).flat();
  console.log(`${res.length} fights over ${N} seeds in ${((Date.now() - t0) / 1000).toFixed(0)} s  weapon=${weapon < 0 ? 'seed' : WEAPONS[weapon].name} mods=[${mods.map(m => MODS[m].name)}]`);
  const groups = new Map<string, Res[]>();
  const full = flags.has('full');
  for (const r of res) { const k = r.kind === 'arena' ? 'arena' : !full && r.tag.startsWith('final') ? 'final boss' : full ? r.tag : 'boss ' + r.tag.split(' ')[0] + ' ' + r.tag.split(' ')[1].split(':')[0]; (groups.get(k) ?? groups.set(k, []).get(k)!).push(r); }
  const rows = [...groups].sort((a, b) => a[0].localeCompare(b[0]));
  for (const [k, g] of rows) {
    const wins = g.filter(r => r.win), dead = g.filter(r => r.dead).length;
    const avg = (f: (r: Res) => number, a: Res[]) => (a.length ? a.reduce((s, r) => s + f(r), 0) / a.length : 0);
    const secs = wins.map(r => r.frames / 60).sort((a, b) => a - b);
    const ex = g.filter(r => !r.win).slice(0, 3).map(r => r.seed + ':' + r.room).join(' ');
    console.log(`${k.padEnd(24)} n=${String(g.length).padStart(3)} win ${String(wins.length).padStart(3)} dead ${String(dead).padStart(3)} timeout ${String(g.length - wins.length - dead).padStart(3)}  ${avg(r => r.frames / 60, wins).toFixed(0).padStart(3)} s (${secs.length ? secs[0].toFixed(0) + '-' + secs[secs.length - 1].toFixed(0) : ''})  hurt ${avg(r => r.hurt, wins).toFixed(1)}  ${ex ? 'e.g. ' + ex : ''}`);
  }
  const leftTally = new Map<string, number>();
  for (const r of res) if (!r.win && !r.dead) for (const n of new Set(r.left)) leftTally.set(n, (leftTally.get(n) ?? 0) + 1);
  if (leftTally.size) console.log('left standing at timeouts: ' + [...leftTally].sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} x${c}`).join(', '));
  const wins = res.filter(r => r.win).length;
  console.log(`total: ${wins}/${res.length} won, ${(res.reduce((s, r) => s + r.ms, 0) / 1000 / res.length).toFixed(1)} s cpu per fight`);
}
if (isMainThread) main(); else serve(one);
