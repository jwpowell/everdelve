// What every fight room must have (checked for each seed by tools/verify.ts).
import { WorldDef, RoomDef } from '../src/gen/types';
import { waveSize } from '../src/gen/populate';
import { AB, T, SOLID_T } from '../src/core/consts';
import { HH, TETHER_R } from '../src/sim/player';
import { SWEEP } from '../src/sim/foes';

/**
 * A fight room must hold a fight: an arena both its waves in full, each enemy in open air inside the room and not on top of
 * another; a boss room its boss, and for a boss whose shock makes the floor live, what its ability needs to get off the floor.
 * (tools/fight.ts and tools/shock.ts prove by play that these fights can be won and these shocks avoided.)
 */
export function fightRoom(w: WorldDef, r: RoomDef): string[] {
  const out: string[] = [], at = (x: number, y: number) => r.t[y * r.w + x], open = (x: number, y: number) => x > 0 && y > 0 && x < r.w - 1 && y < r.h && !SOLID_T[at(x, y)];
  for (const s of r.spawns) {
    const ft = w.bestiary[s.enemy], hw = ft.hw - 0.01, hh = ft.hh - 0.01;
    for (const [x, y] of [[s.x - hw, s.y - hh], [s.x + hw, s.y - hh], [s.x - hw, s.y + hh], [s.x + hw, s.y + hh]]) if (!open(Math.floor(x / 16), Math.floor(y / 16))) { out.push('an enemy arrives inside a wall'); break; }
  }
  if (r.feature === 'arena') {
    for (const wave of [1, 2]) {
      const g = r.spawns.filter(s => s.wave === wave), want = waveSize(r, wave);
      if (g.length < want) out.push(`arena wave ${wave} has ${g.length ? 'fewer enemies than meant' : 'no enemies'}`);
      if (g.some((a, i) => g.some((b, j) => j > i && Math.abs(a.x - b.x) < 24))) out.push('two enemies arrive on one spot');
    }
    return out;
  }
  const bd = w.bosses[r.boss];
  if (!bd || !r.spawns.some(s => w.bestiary[s.enemy].boss === r.boss)) { out.push('boss room without its boss'); return out; }
  for (const sd of bd.sweeps) {
    if (sd.kind !== SWEEP.FLOOR) continue;
    if (sd.ability === AB.BURROW) {
      // a bed: at least four columns of soil side by side with room to stand over them
      let best = 0;
      for (let y = 3; y < r.h - 1; y++) for (let x = 1, n = 0; x < r.w - 1; x++) { n = at(x, y) === T.SOIL && open(x, y - 1) && open(x, y - 2) ? n + 1 : 0; best = Math.max(best, n); }
      if (best < 4) out.push('floor shock without a bed of soil to burrow into');
    } else if (sd.ability === AB.TETHER) {
      // a ring: in open air, in sight of someone standing under it and near enough to hook from there
      let n = 0;
      for (let i = 0; i < r.anchors.length; i += 2) {
        const ax = r.anchors[i], x = Math.floor(ax / 16); let y = Math.floor((r.anchors[i + 1] + 1) / 16);
        if (!open(x, y)) continue;
        while (y < r.h - 1 && open(x, y)) y++;
        if (y * 16 - HH - r.anchors[i + 1] < TETHER_R - 12) n++;
      }
      if (n < 1) out.push('floor shock without a ring within reach of the floor');
    } else if (sd.ability === AB.WALLKICK || sd.ability === AB.CLAWS) {
      // a wall: rough rock at the height a plain jump reaches (a locked side door gives no grip) at one end at least
      const grip = [0, r.w - 1].some(x => { const c = x === 0 ? 1 : r.w - 2; let g = r.h - 1; while (g > 5 && !(SOLID_T[at(c, g)] && open(c, g - 1))) g--; return at(x, g - 4) === T.SOLID && at(x, g - 5) === T.SOLID && open(c, g - 4) && open(c, g - 5); });
      if (!grip) out.push('floor shock without a wall to hold on to');
    }
  }
  return out;
}
