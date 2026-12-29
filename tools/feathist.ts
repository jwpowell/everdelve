// Which rooms lack their biome's feature? By role and size, for the three biomes whose feature is built from tiles.
import { generateWorld } from '../src/gen/worldgen';
import { T } from '../src/core/consts';
const N = +(process.argv[2] ?? 40);
const FEAT: number[][] = [[T.BOUNCE], [], [], [], [T.WATER], [T.BELT_L, T.BELT_R]];
const tab = new Map<string, [number, number]>();
const ex: string[] = [];
for (let i = 0; i < N; i++) {
  const w = generateWorld('S' + i);
  for (const r of w.rooms) {
    if (!FEAT[r.biome].length || r.gate) continue;
    const has = r.t.some(v => FEAT[r.biome].includes(v));
    const hasD = r.doors.some(d => d.side === 3), hasU = r.doors.some(d => d.side === 2);
    const k = `${r.biome} ${(r.role === 'boss' || r.role === 'arena' || r.role === 'final' ? 'fight' : 'other').padEnd(6)} ${r.cw}x${r.ch} ${hasD ? 'D' : '-'}${hasU ? 'U' : '-'}`;
    const e = tab.get(k) ?? [0, 0]; e[0]++; if (has) e[1]++; tab.set(k, e);
    if (!has && ex.length < 12 && r.role !== 'boss' && r.role !== 'arena') ex.push(`S${i} ${r.id}`);
  }
}
for (const [k, [n, h]] of [...tab].sort((a, b) => a[0] < b[0] ? -1 : 1)) console.log(k, String(n).padStart(5), String(Math.round(100 * h / n)).padStart(4) + '%');
console.log(ex.join(', '));
