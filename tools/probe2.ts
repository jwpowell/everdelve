import { AB, ABILITIES } from '../src/core/consts';
import { crossGate, CLASSES, maskOf } from '../src/gen/gatecheck';
function t(fam: string, p: number, ids: number[], cls = 'N', variant = '', nf = false, dir = 1) {
  const t0 = performance.now();
  const r = crossGate({ fam, p, variant, nf, hatch: false }, CLASSES[cls], maskOf(ids), dir);
  console.log(`${fam}(${p})${variant ? '/' + variant : ''} ${cls} [${ids.map(i => ABILITIES[i].name)}] dir${dir}: ${r.ok ? 'PASS' : 'fail'} states=${r.states}${r.capped ? ' CAPPED' : ''} frames=${r.frames ?? '-'} ${(performance.now() - t0).toFixed(0)}ms`);
}
const others = [AB.PLUNGE, AB.SLIDE, AB.COIL, AB.WALLKICK, AB.CLAWS, AB.SURGE, AB.TETHER, AB.BURROW];
for (const a of others) t('LOWPIT', 6, [a]);
for (const a of others) t('LOWPIT', 7, [a], 'L');
for (const a of [AB.PLUNGE, AB.SLIDE, AB.WALLKICK, AB.CLAWS, AB.BURROW, AB.TETHER]) t('PIT', 10, [a], 'L');
for (const a of others) t('LOWPIT', 8, [a], 'WT');
for (const a of others) t('LOWPIT', 5, [a], 'WH');
for (const c of ['N', 'L', 'WT', 'WH']) for (const p of [8, 11, 19]) t('LEDGE', p, [AB.DRIFT], c, 'updraft');
t('LEDGE', 8, [], 'N', 'updraft'); t('LEDGE', 8, [AB.SKYHOP], 'N', 'updraft');
