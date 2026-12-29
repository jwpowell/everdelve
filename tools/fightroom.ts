// What every fight room must have (checked for each seed by tools/verify.ts).
import { WorldDef, RoomDef } from '../src/gen/types';
import { waveSize } from '../src/gen/populate';
import { AB, T, SOLID_T } from '../src/core/consts';
import { HH, TETHER_R } from '../src/sim/player';
import { SWEEP } from '../src/sim/foes';
import { wallHolds } from '../src/sim/combat';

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
      // rings in open air, within reach of someone standing under them, and one a few steps from every part of the floor
      const xs: number[] = [];
      for (let i = 0; i < r.anchors.length; i += 2) {
        const ax = r.anchors[i], x = Math.floor(ax / 16); let y = Math.floor((r.anchors[i + 1] + 1) / 16);
        if (!open(x, y)) continue;
        while (y < r.h - 1 && open(x, y)) y++;
        if (y * 16 - HH - r.anchors[i + 1] < TETHER_R - 12) xs.push(ax);
      }
      for (let x = 3; x < r.w - 3; x++) if (!xs.some(ax => Math.abs(ax - x * 16 - 8) <= 128)) { out.push('floor shock with no ring near part of the floor'); break; }
    } else if (sd.ability === AB.WALLKICK || sd.ability === AB.CLAWS) {
      if (!wallHolds(r, -1) && !wallHolds(r, 1)) out.push('floor shock without a wall to hold on to');
    }
  }
  return out;
}
