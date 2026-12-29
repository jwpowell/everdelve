import { generateWorld } from '../src/gen/worldgen';
const w = generateWorld(process.argv[2] ?? 'S0');
console.log(w.seed, w.style, 'attempt', w.attempt, 'rooms', w.rooms.length, 'route', w.routeSecs, 's backtrack', w.backtrack.join(','));
for (const s of w.route) console.log(`  ${s.kind.padEnd(8)} ${s.label.padEnd(16)} room ${s.room} +${s.secs}s via ${s.path.join('>')}`);
for (const r of w.rooms.slice(0, 12)) console.log(`room ${r.id} ${r.role} ${r.cw}x${r.ch} times ${JSON.stringify(r.times.map(a => a.map(v => (v < Infinity ? Math.round(v) : -1))))} toMouth ${r.toMouth.map(v => Math.round(v))} fromMouth ${r.fromMouth.map(v => Math.round(v))}`);
for (const id of [12, 13, 14, 15, 16]) { const r = w.rooms[id]; console.log(`room ${r.id} ${r.role} ${r.cw}x${r.ch} gate ${r.gate ? r.gate.spec.fam + r.gate.spec.p + ' ' + r.gate.stamp.w + 'x' + r.gate.stamp.h : '-'} doors ${r.doors.map(d => 'LRUD'[d.side] + d.pos + 'a' + d.area + '>' + d.to).join(' ')} times ${JSON.stringify(r.times.map(a => a.map(v => (v < Infinity ? Math.round(v) : -1))))} toMouth ${r.toMouth.map(v => Math.round(v))} fromMouth ${r.fromMouth.map(v => Math.round(v))}`); }
