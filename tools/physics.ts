// Quick numeric sanity check of the player controller.
import { T, IN, AB, ABILITIES } from '../src/core/consts';
import { Env, newPlayer, stepPlayer, grantAbility, Player } from '../src/sim/player';

function flat(w = 120, h = 40, grav = 1, wind = 0): Env {
  const t = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) { t[(h - 1) * w + x] = T.SOLID; t[x] = T.SOLID; }
  for (let y = 0; y < h; y++) { t[y * w] = T.SOLID; t[y * w + w - 1] = T.SOLID; }
  return { w, h, t, grav, wind, anchors: [] };
}
function settle(p: Player, env: Env) { for (let i = 0; i < 30; i++) stepPlayer(p, 0, env, null); }
function run(env: Env, abil: number[], script: (f: number, p: Player) => number, frames = 400) {
  const p = newPlayer(20 * 16, (env.h - 1) * 16 - 10);
  for (const a of abil) grantAbility(p, a, ABILITIES[a].active);
  settle(p, env);
  const x0 = p.x, y0 = p.y;
  let minY = p.y, maxX = p.x, air = 0, left = false;
  for (let f = 0; f < frames; f++) {
    stepPlayer(p, script(f, p), env, null);
    if (!p.ground) { left = true; air++; }
    minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x);
    if (left && p.ground && f > 5) break;
  }
  return { h: (y0 - minY) / 16, d: (p.x - x0) / 16, air };
}
const env = flat();
const lo = flat(120, 40, 0.55);
console.log('jump tap      ', run(env, [], f => (f < 2 ? IN.JUMP : 0)));
console.log('jump full     ', run(env, [], f => IN.JUMP));
console.log('jump full R   ', run(env, [], f => IN.JUMP | IN.R));
console.log('jump runup R  ', run(env, [], f => (f < 20 ? IN.R : IN.JUMP | IN.R)));
console.log('lowgrav full R', run(lo, [], f => IN.JUMP | IN.R));
console.log('skyhop        ', run(env, [AB.SKYHOP], (f, p) => (p.vy >= 0 && f > 5 && f % 2 ? 0 : IN.JUMP) | IN.R));
console.log('coil          ', run(env, [AB.COIL], f => (f < 30 ? IN.D : IN.D | IN.JUMP)));
console.log('surge         ', run(env, [AB.SURGE], (f, p) => (f < 22 ? IN.JUMP : IN.A1)));
console.log('dash          ', run(env, [AB.DASH], (f, p) => IN.R | IN.JUMP | (f > 20 ? IN.A1 : 0)));
console.log('ram jump      ', run(env, [AB.RAM], (f, p) => IN.R | IN.A1 | (f > 50 ? IN.JUMP : 0)));
console.log('drift         ', run(env, [AB.DRIFT], (f, p) => IN.R | (f < 24 || f > 26 ? IN.JUMP : 0), 900));
console.log('blink up      ', run(env, [AB.BLINK], (f, p) => (f < 22 ? IN.JUMP : IN.U | IN.A1)));
