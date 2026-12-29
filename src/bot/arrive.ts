// Put a run's player into a room the way a player would first get there: holding what they would hold.
import { Run, enterRoom } from '../sim/run';
import { grantAbility, HH } from '../sim/player';
import { ABILITIES } from '../core/consts';

export function arriveAt(run: Run, roomId: number): void {
  const w = run.world, r = w.rooms[roomId];
  for (const a of w.abilities) if (r.held & (1 << a)) grantAbility(run.player, a, ABILITIES[a].active);
  enterRoom(run, roomId);
  const c = r.doorCells[0];
  const d = r.doors[0];
  run.player.x = d.side === 0 ? 40 : d.side === 1 ? r.w * 16 - 40 : (c % r.w) * 16 + 8; run.player.y = (Math.floor(c / r.w) + 1) * 16 - HH;
  run.player.safeX = run.player.x; run.player.safeY = run.player.y;
  if (r.feature === 'final') run.cores = w.coresNeeded;
}
