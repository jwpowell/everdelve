// Quick statistics over many generated worlds (single thread).
import { generateWorld, setGenLog } from '../src/gen/worldgen';
import { ABILITIES } from '../src/core/consts';
const N = +(process.argv[2] ?? 50);
const why = new Map<string, number>();
setGenLog(m => { const k = (m.startsWith('backtrack') ? m.replace(/: \d+ s/, '').replace(/\d+ s/, '') : m.startsWith('no feature') ? m.replace(/room \d+/, 'room') : m.replace(/\d+/g, 'N')).slice(0, 110); why.set(k, (why.get(k) ?? 0) + 1); if (m.startsWith('backtrack')) bts.push(+m.match(/: (\d+) s/)![1]); });
const bts: number[] = [];
let att = 0, ms = 0, rooms = 0, route = 0, maxBt = 0, sumBt = 0, nBt = 0, maxMs = 0;
const styles = new Map<string, number>();
const abil = new Array(ABILITIES.length).fill(0);
const routeHist: number[] = [];
for (let i = 0; i < N; i++) {
  let w; try { w = generateWorld('S' + i); } catch (e) { console.log((e as Error).message); continue; }
  att += w.attempt; ms += w.genMs; maxMs = Math.max(maxMs, w.genMs); rooms += w.rooms.length; route += w.routeSecs;
  routeHist.push(w.routeSecs);
  for (const b of w.backtrack) { maxBt = Math.max(maxBt, b); sumBt += b; nBt++; }
  styles.set(w.style, (styles.get(w.style) ?? 0) + 1);
  for (const a of w.abilities) abil[a]++;
}
routeHist.sort((a, b) => a - b);
console.log(`${N} worlds: ${(att / N).toFixed(2)} discarded attempts each, ${(ms / N).toFixed(0)} ms avg (max ${maxMs}), ${(rooms / N).toFixed(1)} rooms, route walk ${(route / N).toFixed(0)} s (min ${routeHist[0]}, median ${routeHist[N >> 1]}, max ${routeHist[N - 1]}), backtrack avg ${(sumBt / nBt).toFixed(1)} s max ${maxBt} s`);
console.log('abilities:', abil.map((n, i) => ABILITIES[i].key + ' ' + n).join(', '));
console.log('styles:', [...styles].sort((a, b) => b[1] - a[1]).map(s => s[0] + ' ' + s[1]).join(', '));
for (const [k, v] of [...why].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(String(v).padStart(5), k);

bts.sort((a, b) => a - b); console.log('failed backtracks (s):', bts.length, 'median', bts[bts.length >> 1], 'p90', bts[Math.floor(bts.length * 0.9)]);
