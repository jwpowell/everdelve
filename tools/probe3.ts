import { generateWorld } from '../src/gen/worldgen';
import { roomEnv, standIn, cellRect, mouthCells, blocked } from '../src/bot/roomcheck';
import { search } from '../src/bot/search';
import { clonePlayer, stepPlayer } from '../src/sim/player';
import { ABILITIES, IN } from '../src/core/consts';
import { crossGate, CLASSES } from '../src/gen/gatecheck';
const w = generateWorld(process.argv[2] ?? 'Q4');
const r = w.rooms[+(process.argv[3] ?? 53)];
const g = r.gate!;
const drop = process.argv[4] ? +process.argv[4] : g.req[0];
const mask = g.held & ~(1 << drop);
console.log(`room ${r.id} ${r.cls} wind ${r.wind} gate ${g.spec.fam}(${g.spec.p})${g.spec.variant} nf=${g.spec.nf} cls=${g.cls} mirrored=${g.mirrored} held=[${ABILITIES.filter(a => g.held & (1 << a.id)).map(a => a.key)}] without ${ABILITIES[drop].key}`);
const env = roomEnv(r);
const { near, far } = mouthCells(r, g);
const st = g.stamp;
const bounds = { x0: Math.max(-12, (g.ox - 8) * 16), x1: Math.min(r.w * 16 + 12, (g.ox + st.w + 8) * 16), y0: Math.max(-12, (g.oy - 2) * 16), y1: Math.min(r.h * 16 + 12, (g.oy + st.h + 2) * 16) };
const start = standIn(r, env, near, mask);
const res = blocked(r, env, g, near, far, mask, +(process.argv[5] ?? 20000000), true);
void bounds; void search; void cellRect;
console.log('in situ:', res.ok, res.states, res.capped, res.frames);
const iso = crossGate(g.spec, CLASSES[g.cls], mask, 1, 4000000);
console.log('isolated:', iso.ok, iso.states, iso.capped);
if (res.ok && res.path) {
  const p = clonePlayer(start);
  const TCH: Record<number, string> = { 0: ' ', 1: '#', 2: '%', 3: '=', 4: '^', 5: 'b', 6: 'c', 7: 's', 8: 'G', 12: 'X', 14: ':', 16: 'm', 17: 'v' };
  const trail = new Map<number, string>();
  let last = -1, line = '';
  const nm = (i: number) => (i & IN.L ? 'L' : '') + (i & IN.R ? 'R' : '') + (i & IN.U ? 'U' : '') + (i & IN.D ? 'D' : '') + (i & IN.JUMP ? 'J' : '') + (i & IN.A1 ? '1' : '') + (i & IN.A2 ? '2' : '') + (i & IN.A3 ? '3' : '');
  let n = 0, fi = 0;
  for (const inp of res.path) {
    stepPlayer(p, inp, env, null);
    if (process.env.FR) { const [fa, fb] = process.env.FR.split('-').map(Number); if (fi >= fa && fi <= fb) console.log(`      #${fi} ${nm(inp).padEnd(4)} x=${p.x.toFixed(2)} y=${p.y.toFixed(2)} vx=${(p.vx * 60).toFixed(0)} vy=${(p.vy * 60).toFixed(0)} gr=${p.ground} coy=${p.coy} jbuf=${p.jbuf} glide=${p.glide} slideT=${p.slideT} crouch=${p.crouch} surgeOk=${p.surgeOk} surgeT=${p.surgeT} wall=${p.wall} cling=${p.cling} airj=${p.airj} tile=${Math.floor(p.x / 16)},${Math.floor(p.y / 16)}`); }
    trail.set(Math.floor(p.y / 16) * r.w + Math.floor(p.x / 16), p.grav < 0 ? 'i' : p.glide ? 'g' : p.dashT > 0 ? 'd' : '*');
    if (inp !== last) { line += ` ${nm(last)}x${n}`; last = inp; n = 0; console.log(`   f${fi} ${nm(inp).padEnd(4)} x=${p.x.toFixed(1)} y=${p.y.toFixed(1)} vx=${(p.vx*60).toFixed(0)} vy=${(p.vy*60).toFixed(0)} gr=${p.ground} blinkOk=${p.blinkOk} cd=${p.blinkCd} ram=${p.ram} slide=${p.slideT} crouch=${p.crouch}`); } n++; fi++;
  }
  console.log(line + ` ${nm(last)}x${n}`);
  console.log('slots', p.s0, p.s1, p.s2, 'end', p.x.toFixed(0), p.y.toFixed(0), 'grav', p.grav, 'ground', p.ground);
  for (let y = Math.max(0, g.oy - 3); y < Math.min(r.h, g.oy + st.h + 3); y++) { let s = ''; for (let x = Math.max(0, g.ox - 9); x < Math.min(r.w, g.ox + st.w + 9); x++) s += trail.get(y * r.w + x) ?? TCH[r.t[y * r.w + x]] ?? '?'; console.log(s); }
}
