// "Not passable with its abilities": compare the in-situ legs with the isolated measurement.
//   node run.mjs tools/probe6.ts SEED ROOM
import { generateWorld } from '../src/gen/worldgen';
import { roomEnv, travel, mouthCells, standIn, cellRect } from '../src/bot/roomcheck';
import { search } from '../src/bot/search';
import { ABILITIES } from '../src/core/consts';
import { crossGate, CLASSES } from '../src/gen/gatecheck';
import { envMax } from '../src/gen/calib';
const w = generateWorld(process.argv[2]);
const r = w.rooms[+process.argv[3]];
const g = r.gate!;
const names = (m: number) => ABILITIES.filter(a => m & (1 << a.id)).map(a => a.key).join(',');
console.log(`room ${r.id} ${r.role} cls ${r.cls} wind ${r.wind} gate ${g.spec.fam}(${g.spec.p})${g.spec.variant}${g.spec.then ? ' then ' + g.spec.then.fam + '(' + g.spec.then.p + ')' + g.spec.then.variant : ''} nf=${g.spec.nf} gcls=${g.cls} mirrored=${g.mirrored} purpose ${g.purpose} req [${names(g.req.reduce((m, a) => m | (1 << a), 0))}] held [${names(g.held)}]`);
console.log(`  table: reach(held) ${envMax(g.cls, g.spec.fam, g.spec.nf, g.held)}  reach(without ${ABILITIES[g.req[0]].key}) ${envMax(g.cls, g.spec.fam, g.spec.nf, g.held & ~(1 << g.req[0]))}`);
const tOpen = r.t.slice();
for (const sh of r.shutters) tOpen[sh.y * r.w + sh.x] = sh.open;
const env = roomEnv(r, tOpen);
const { near, far } = mouthCells(r, g);
for (const [nm, ms] of [['guided w2 3M', 3000000], ['guided w2 12M', 12000000]] as const) {
  const t0 = Date.now();
  const res = travel(r, env, near, far, g.held, ms);
  console.log(`  in situ ${nm}: ${res.ok} ${res.states}${res.capped ? ' capped' : ''} ${Date.now() - t0}ms`);
  if (res.ok) break;
}
for (const wgt of [1.3, 3]) {
  const t0 = Date.now();
  const res = search(env, [standIn(r, env, near, g.held)], { goal: cellRect(r, far), needGround: true, guided: true, weight: wgt, maxStates: 12000000 });
  console.log(`  in situ guided w${wgt}: ${res.ok} ${res.states}${res.capped ? ' capped' : ''} ${Date.now() - t0}ms`);
}
{
  const t0 = Date.now();
  const res = search(env, [standIn(r, env, near, g.held)], { goal: cellRect(r, far), needGround: true, guided: false, maxStates: 30000000 });
  console.log(`  in situ flood: ${res.ok} ${res.states}${res.capped ? ' capped' : ''} ${Date.now() - t0}ms`);
}
const iso = crossGate(g.spec, CLASSES[g.cls], g.held, 1, 6000000);
console.log(`  isolated guided: ${iso.ok} ${iso.states}${iso.capped ? ' capped' : ''}`);
