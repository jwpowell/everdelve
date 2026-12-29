// list a seed's arena rooms and bestiary
import { generateWorld } from '../src/gen/worldgen';
import { ABILITIES } from '../src/core/consts';
import { CHASSIS_NAME, ATK_NAME, TRIG_NAME, BODY_NAME } from '../src/sim/foes';
import { WEAPONS, MODS } from '../src/sim/arms';
const w = generateWorld(process.argv[2] ?? 'F0');
console.log('abilities', w.abilities.map(a => ABILITIES[a].key).join(' > '), '| start weapon', WEAPONS[w.startWeapon].name);
for (const f of w.bestiary) if (f.boss < 0) console.log(`  foe ${f.id} tier ${f.tier} ${f.name.padEnd(26)} ${BODY_NAME[f.body]} hp ${f.hp} ${f.atk ? TRIG_NAME[f.trig] : ''}`);
for (const b of w.bosses) console.log(`  boss ${b.id} ${b.name} ${b.title} zone ${b.zone} ${CHASSIS_NAME[b.chassis]} hp ${b.hp} mounts ${b.mounts.map(m => ATK_NAME[m.kind]).join(',')} phases ${b.phases.map(p => p.on.toString(2)).join('>')} sweeps ${b.sweeps.map(s => s.kind + ':' + ABILITIES[s.ability].key).join(',')} armor ${b.armor}`);
let foes = 0;
for (const r of w.rooms) { foes += r.spawns.length; if (r.arena || r.pickups.length) console.log(`  room ${r.id} ${r.role}/${r.feature} ${r.cw}x${r.ch} zone ${r.zone} spawns ${r.spawns.length} pickups ${r.pickups.map(p => p.kind + (p.kind === 'mod' ? ':' + MODS[p.id].name : p.kind === 'weapon' ? ':' + WEAPONS[p.id].name : p.kind === 'ability' ? ':' + ABILITIES[p.id].key : '')).join(', ')}`); }
console.log('rooms', w.rooms.length, 'foes placed', foes);
if (process.argv[3]) {
  const r = w.rooms[+process.argv[3]];
  const TCH: Record<number, string> = { 0: ' ', 1: '#', 2: '%', 3: '=', 4: '^', 5: 'b', 6: 'c', 7: 's', 8: 'G', 9: 'o', 10: '<', 11: '>', 12: 'X', 13: '~', 14: ':', 15: 'L', 16: 'm', 17: 'v' };
  const g: string[][] = [];
  for (let y = 0; y < r.h; y++) { g.push([]); for (let x = 0; x < r.w; x++) g[y].push(TCH[r.t[y * r.w + x]] ?? '?'); }
  for (const s of r.spawns) g[Math.floor(s.y / 16)][Math.floor(s.x / 16)] = String(s.wave);
  for (const p of r.pickups) g[Math.floor(p.y / 16)][Math.floor(p.x / 16)] = '$';
  console.log(`room ${r.id} ${r.role}/${r.feature} ${r.w}x${r.h} doors ${r.doors.map(d => 'LRUD'[d.side] + d.pos).join(' ')} spot ${r.spot.x},${r.spot.y}`);
  for (const row of g) console.log(row.join(''));
}
