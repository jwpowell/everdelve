import { AB } from '../src/core/consts';
import { crossGate, CLASSES, maskOf } from '../src/gen/gatecheck';
function t(fam: string, p: number, ids: number[], cls = 'N', variant = '', nf = false, dir = 1) {
  const t0 = performance.now();
  const r = crossGate({ fam, p, variant, nf, hatch: false }, CLASSES[cls], maskOf(ids), dir);
  console.log(`${fam}(${p})${variant ? '/' + variant : ''} ${cls} [${ids}] dir${dir}: ${r.ok ? 'PASS' : 'fail'} states=${r.states}${r.capped ? ' CAPPED' : ''} frames=${r.frames ?? '-'} ${(performance.now() - t0).toFixed(0)}ms`);
}
for (const p of [3, 4, 5]) t('LEDGE', p, []);
for (const p of [5, 6, 7]) t('LEDGE', p, [AB.SKYHOP]);
for (const p of [6, 7, 8]) t('LEDGE', p, [AB.COIL]);
for (const p of [7, 8, 9]) t('LEDGE', p, [AB.SURGE]);
for (const p of [6, 7, 8]) t('LEDGE', p, [AB.BLINK]);
t('LEDGE', 8, [AB.CLAWS], 'N', 'rough'); t('LEDGE', 8, [AB.WALLKICK], 'N', 'rough'); t('LEDGE', 8, [AB.CLAWS]);
t('LEDGE', 8, [AB.DRIFT], 'N', 'updraft'); t('LEDGE', 8, [AB.TETHER], 'N', 'rings'); t('LEDGE', 8, [AB.BURROW], 'N', 'soil');
t('LEDGE', 8, [AB.INVERT]); t('LEDGE', 8, [AB.INVERT], 'N', '', true);
for (const p of [6, 7, 8, 9]) t('PIT', p, []);
for (const p of [10, 12, 14]) t('PIT', p, [AB.DASH]);
for (const p of [14, 18, 22]) t('PIT', p, [AB.DRIFT]);
t('PIT', 20, [AB.TETHER], 'N', 'rings'); t('PIT', 20, [AB.RAM]); t('PIT', 12, [AB.PLUNGE]);
for (const p of [2, 3, 4]) t('LOWPIT', p, []);
for (const p of [5, 6, 7, 8]) t('LOWPIT', p, [AB.DASH]);
t('SPIKERUN', 12, [AB.PLUNGE]); t('SPIKERUN', 12, [AB.INVERT]); t('SPIKERUN', 12, []);
t('SHAFT', 10, [AB.WALLKICK]); t('SHAFT', 10, [AB.CLAWS]); t('SHAFT', 10, [AB.SKYHOP]);
t('WALLTOP', 8, [AB.INVERT]); t('WALLTOP', 8, [AB.SKYHOP]);
t('TUNNEL', 0, [AB.SLIDE]); t('TUNNEL', 0, []); t('TUNNEL', 0, [AB.SLIDE], 'N', '', false, -1);
t('CRACKED', 0, [AB.RAM]); t('CRACKED', 0, []); t('GRATE', 0, [AB.BLINK]); t('GRATE', 0, []);
t('SOILWALL', 0, [AB.BURROW]); t('SOILWALL', 0, []); t('BRITTLE', 0, [AB.PLUNGE]); t('BRITTLE', 0, []);
t('LEDGE', 5, [], 'N', '', false, -1); t('PIT', 10, [], 'L'); t('PIT', 10, [], 'WT'); t('PIT', 6, [], 'WH');
