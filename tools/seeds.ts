// one line per seed: what the run draws, for choosing seeds to try.  node run.mjs tools/seeds.ts SEED...
import { generateWorld } from '../src/gen/worldgen';
import { ABILITIES } from '../src/core/consts';
import { BIOMES } from '../src/gen/biomes';
import { CHASSIS_NAME } from '../src/sim/foes';
import { WEAPONS } from '../src/sim/arms';
for (const seed of process.argv.slice(2)) {
  const w = generateWorld(seed);
  console.log([
    w.seed.padEnd(12),
    w.abilities.map(a => ABILITIES[a].key).join('>').padEnd(40),
    w.biomes.map(b => BIOMES[b].key).join(',').padEnd(26),
    w.style.padEnd(30),
    WEAPONS[w.startWeapon].name.padEnd(8),
    w.bosses.map(b => CHASSIS_NAME[b.chassis].slice(0, 4)).join(','),
    `zones ${w.zoneBiome.map(b => BIOMES[b].key.slice(0, 3)).join('>')}`, `${w.rooms.length} rooms`, `${Math.round(w.routeSecs)} s`,
  ].join(' | '));
}
