// Worlds drawn from a limited pool: they generate, and hold nothing from outside it.
import { generateWorld } from '../src/gen/worldgen';
import { STARTER_POOL, FULL_POOL, UNLOCK_ORDER, poolWith, seedFor, parseSeed, encodePool, decodePool, poolEq, poolValid, Pool } from '../src/core/pool';
import { MOVE, ATK, DEF } from '../src/sim/foes';
let bad = 0;
const check = (c: boolean, msg: string) => { if (!c) { bad++; console.log('FAIL', msg); } };
const pools: Pool[] = [STARTER_POOL];
let p = STARTER_POOL;
for (const u of UNLOCK_ORDER) { p = poolWith(p, u.kind, u.id); pools.push(p); }
check(poolEq(p, FULL_POOL), 'unlocking everything gives the full pool');
for (const q of pools) { check(poolValid(q), 'pool valid'); const d = decodePool(encodePool(q)); check(!!d && poolEq(d, q), 'pool code round trip'); }
check(parseSeed('abc').seed === 'ABC' && parseSeed(seedFor('abc', FULL_POOL)).seed === 'ABC', 'full pool seeds have no code');
const N = +(process.argv[2] ?? 40);
let ms = 0, worst = 0;
for (let k = 0; k < pools.length; k += 4) for (let i = 0; i < N; i++) {
  const q = pools[k], seed = seedFor('PT' + i, q);
  const t0 = Date.now(); const w = generateWorld(seed); const dt = Date.now() - t0; ms += dt; worst = Math.max(worst, dt);
  check(w.seed === seed && poolEq(w.pool, q), `${seed}: seed and pool kept`);
  check(w.abilities.every(a => q.ab & (1 << a)), `${seed}: abilities in pool`);
  check((q.wp & (1 << w.startWeapon)) !== 0, `${seed}: start weapon in pool`);
  for (const r of w.rooms) for (const pk of r.pickups) {
    if (pk.kind === 'weapon') check((q.wp & (1 << pk.id)) !== 0, `${seed}: weapon ${pk.id} in pool`);
    if (pk.kind === 'mod') check((q.md & (1 << pk.id)) !== 0, `${seed}: mod ${pk.id} in pool`);
  }
  for (const f of w.bestiary) if (f.boss < 0) {
    if (!(q.parts & 1)) check(f.move !== MOVE.CEIL, `${seed}: no Hanger`);
    if (!(q.parts & 2)) check(f.atk !== ATK.BEAM, `${seed}: no Lancer`);
    if (!(q.parts & 4)) check(f.def !== DEF.WARD, `${seed}: no Warded`);
    if (!(q.parts & 8)) check(f.def !== DEF.SPLIT, `${seed}: no Twinned`);
  }
  check(JSON.stringify(generateWorld(seed).abilities) === JSON.stringify(w.abilities), `${seed}: same seed, same world`);
}
console.log(`pool test: ${bad ? bad + ' FAILED' : 'ok'}; starter seed example ${seedFor('HELLO', STARTER_POOL)}; gen avg ${(ms / (N * Math.ceil(pools.length / 4))).toFixed(0)} ms, worst ${worst} ms`);
