// Enemies among springcaps, water and belts: every enemy the generator places in a room with such a tile is run
// for a minute beside a player who cannot be hurt (and once more while being knocked about), and anything that
// (hovering enemies excepted, which hang beside a still player) ends up in a wall, pinned to one spot, or turning on the spot is listed.
//   node run.mjs tools/foefeat.ts [worlds] [prefix] [--as=hop]
import { generateWorld } from '../src/gen/worldgen';
import { T, SOLID_T } from '../src/core/consts';
import { newRun, enterRoom } from '../src/sim/run';
import { stepCombat, damageFoe } from '../src/sim/combat';
import { BIOMES } from '../src/gen/biomes';
import { MOVE, MOVE_NAME, DEF } from '../src/sim/foes';
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const N = +(args[0] ?? 20), prefix = args[1] ?? 'F';
const as = process.argv.find(a => a.startsWith('--as='))?.slice(5); // pretend every ground enemy moves like this: crawl | hop
const FEAT: number[] = [T.BOUNCE, T.WATER, T.BELT_L, T.BELT_R];
interface Row { runs: number; pinned: number; jitter: number; wall: number; wet: number; belt: number; cap: number; beltStill: number; beltStillPx: number; }
const rows = new Map<string, Row>();
const bad: string[] = [];
for (let i = 0; i < N; i++) {
  const w = generateWorld(prefix + i);
  if (as) for (const b of w.bestiary) if (b.boss < 0 && (b.move === MOVE.CRAWL || b.move === MOVE.HOP)) b.move = as === 'hop' ? MOVE.HOP : MOVE.CRAWL;
  for (const r of w.rooms) {
    if (r.arena || !r.spawns.length || !r.t.some(v => FEAT.includes(v))) continue;
    for (const mode of ['calm', 'knocked', 'lured', 'split']) for (let si = 0; si < r.spawns.length; si++) {
      const ft = w.bestiary[r.spawns[si].enemy];
      if (mode === 'split' && ft.def !== DEF.SPLIT) continue;
      const run = newRun(w);
      enterRoom(run, r.id);
      const p = run.player, home = run.foes[si];
      run.foes = [home];
      p.x = home.x + (si % 2 ? 90 : -90); p.y = home.y;
      if (mode === 'lured') { // the player waits in the nearest water, or over the nearest cap or belt
        let best = 1e9;
        r.t.forEach((v, k) => { if (!FEAT.includes(v)) return; const x = (k % r.w) * 16 + 8, y = Math.floor(k / r.w) * 16 + (v === T.WATER ? 8 : -12), d = Math.hypot(x - home.x, y - home.y); if (d < best) { best = d; p.x = x; p.y = y; } });
      }
      if (mode === 'split') damageFoe(run, home, 9999, 1, 0);
      const WIN = 600, F = 3600;
      const st = new Map<number, { x0: number; x1: number; flips: number; face: number; pinned: number; jitter: number; wall: number; wet: number; belt: number; cap: number; still: number; px: number; idle: number }>();
      for (let f = 0; f < F; f++) {
        p.inv = 99; p.hp = p.maxHp;
        const before = new Map(run.foes.map(q => [q.id, q.x]));
        if (mode === 'knocked' && f % 90 === 0) for (const q of run.foes) if (ft.move !== MOVE.ANCHOR) q.vx += ((f / 90) % 3 ? 1 : -1) * 3;
        run.events.length = 0;
        stepCombat(run, 0);
        for (const q of run.foes) {
          let s = st.get(q.id);
          if (!s) st.set(q.id, s = { x0: q.x, x1: q.x, flips: 0, face: q.face, pinned: 0, jitter: 0, wall: 0, wet: 0, belt: 0, cap: 0, still: 0, px: 0, idle: 0 });
          const at = (x: number, y: number) => { const tx = Math.floor(x / 16), ty = Math.floor(y / 16); return tx < 0 || ty < 0 || tx >= r.w || ty >= r.h ? T.SOLID : run.env.t[ty * r.w + tx]; };
          s.x0 = Math.min(s.x0, q.x); s.x1 = Math.max(s.x1, q.x);
          if (q.face !== s.face) { s.flips++; s.face = q.face; }
          if (SOLID_T[at(q.x, q.y)]) s.wall++;
          if (at(q.x, q.y) === T.WATER) s.wet++;
          const under = at(q.x, q.y + q.up * (q.hh + 1));
          if (run.events.some(e => e.k === 'bounce')) s.cap++;
          if (q.ground && (under === T.BELT_L || under === T.BELT_R)) { s.belt++; if (q.m[0].st === 1 || q.m[0].st === 2) { s.still++; s.px += Math.abs(q.x - (before.get(q.id) ?? q.x)); } }
          if (q.m[0].st === 1 || q.m[0].st === 2) s.idle++;
          if (f % WIN === WIN - 1) {
            const roams = ft.move !== MOVE.ANCHOR;
            if (roams && ft.move !== MOVE.FLOAT && s.x1 - s.x0 < 6 && s.idle < WIN * 0.8) s.pinned++;
            if ((ft.move === MOVE.CRAWL || ft.move === MOVE.CEIL) && s.flips > 40) s.jitter++;
            s.x0 = s.x1 = q.x; s.flips = 0; s.idle = 0;
          }
        }
      }
      const key = `${BIOMES[r.biome].key.padEnd(7)} ${MOVE_NAME[ft.move].padEnd(9)} ${mode}`;
      let row = rows.get(key); if (!row) rows.set(key, row = { runs: 0, pinned: 0, jitter: 0, wall: 0, wet: 0, belt: 0, cap: 0, beltStill: 0, beltStillPx: 0 });
      for (const s of st.values()) {
        row.runs++; if (s.pinned) row.pinned++; if (s.jitter) row.jitter++; if (s.wall) row.wall++; if (s.wet) row.wet++; if (s.belt) row.belt++; if (s.cap) row.cap++; row.beltStill += s.still; row.beltStillPx += s.px;
        if (s.pinned || s.jitter || s.wall) bad.push(`${w.seed} room ${r.id} spawn ${si} ${ft.name} ${mode}: pinned ${s.pinned} jitter ${s.jitter} wall ${s.wall} wet ${s.wet} from ${r.spawns[si].x},${r.spawns[si].y} to ${run.foes.map(q => Math.round(q.x) + ',' + Math.round(q.y)).join(' ')}`);
      }
    }
  }
}
console.log('biome   mover     run       foes  pinned  jitter  in wall |  touched water  belt  cap | px/frame carried while standing to attack on a belt');
for (const [k, v] of [...rows].sort()) console.log(`${k.padEnd(27)}${String(v.runs).padStart(5)}${String(v.pinned).padStart(8)}${String(v.jitter).padStart(8)}${String(v.wall).padStart(9)} | ${String(v.wet).padStart(14)}${String(v.belt).padStart(6)}${String(v.cap).padStart(5)} | ${v.beltStill ? (v.beltStillPx / v.beltStill).toFixed(2) + ` over ${v.beltStill} frames` : '-'}`);
for (const b of bad.slice(0, 400)) console.log(b);
console.log(`${bad.length} listed`);
