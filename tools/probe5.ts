// Isolated obstacle probe: guided search against exhaustive flood, for a family, size and ability list.
//   node run.mjs tools/probe5.ts FAM p CLS ab,ab,... [nf] [variant]
import { buildStamp, stampEnds } from '../src/gen/gates';
import { CLASSES, crossGate, stampEnv, playerWith } from '../src/gen/gatecheck';
import { search } from '../src/bot/search';
import { ABILITIES, AB, IN } from '../src/core/consts';
import { stepPlayer, slotBit, RAM_V } from '../src/sim/player';
const [fam, ps, clsK, abs, nfs, variant] = process.argv.slice(2);
const mask = (abs ?? '').split(',').filter(Boolean).reduce((m, k) => m | (1 << ABILITIES.find(a => a.key === k)!.id), 0);
const cls = CLASSES[clsK ?? 'N'];
for (const p of ps.split(',').map(Number)) {
  const spec = { fam, p, variant: variant ?? '', nf: nfs === '1', hatch: false };
  const t0 = Date.now();
  const g = crossGate(spec, cls, mask, 1, 3000000);
  const t1 = Date.now();
  const st = buildStamp(spec), env = stampEnv(st, cls), e = stampEnds(st);
  const starts = [];
  const pl = playerWith(mask, e.nearX, e.nearYpx); pl.face = 1; for (let i = 0; i < 3; i++) stepPlayer(pl, 0, env, null); starts.push(pl);
  if (mask & (1 << AB.RAM)) { const r = playerWith(mask, 8, e.nearYpx); r.face = 1; for (let i = 0; i < 3; i++) stepPlayer(r, 0, env, null); r.ram = 1; r.vx = RAM_V; r.prev = slotBit(r, AB.RAM) | IN.R; starts.push(r); }
  const b = search(env, starts, { goal: e.farRect, needGround: true, flyOk: true, guided: false, maxStates: 30000000 });
  console.log(`${fam}(${p}) ${clsK} [${abs}] guided: ${g.ok} ${g.states}${g.capped ? ' capped' : ''} ${t1 - t0}ms | flood: ${b.ok} ${b.states}${b.capped ? ' capped' : ''} ${Date.now() - t1}ms`);
}
