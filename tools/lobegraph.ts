// The world as a graph of rooms and obstacle sides, searched in every order a player could go in.
// Kept apart from the generator's own checks on purpose, so that the two do not share a mistake.
// (Tools import this file, not each other: a tool that is imported registers its worker handler too.)
import { WorldDef } from '../src/gen/types';

/**
 * Every place (room id * 2 + side of its obstacle) the player can come to stand in without ever crossing
 * the obstacles in `shut`: abilities are picked up on the way, an obstacle is crossed once all it needs is
 * held, going back is always free, and a shutter opens only from the side its plate is on.
 */
export function reachAnyOrder(w: WorldDef, shut: Set<number>): Set<number> {
  let have = 0;
  for (;;) {
    const seen = new Set<number>(), todo: number[] = [];
    let got = have;
    const put = (room: number, area: number) => { const k = room * 2 + area; if (!seen.has(k)) { seen.add(k); todo.push(k); } };
    put(w.startRoom, 0);
    while (todo.length) {
      const k = todo.pop()!, r = w.rooms[k >> 1], area = k & 1;
      if (area === 0) for (const p of r.pickups) if (p.kind === 'ability') got |= 1 << p.id; // (it stands at the near mouth)
      if (r.gate && (area === 1 || (!shut.has(r.gate.id) && r.gate.req.every(a => have & (1 << a))))) put(r.id, 1 - area);
      for (const d of r.doors) if (d.area === area && (d.kind !== 1 || d.plateHere)) put(d.to, w.rooms[d.to].doors[d.toDoor].area);
    }
    if (got === have) return seen;
    have = got;
  }
}

export interface LobeHold {
  introHeld: boolean; // no room past the introduction can be entered without crossing it
  tests: number; // tests (combined ones included) in the lobe
  testsHeld: number; // of which cannot be got round on the way to the lobe's sigil
}
/** What the player cannot get round in lobe k (1..5), in any order of play. */
export function lobeHold(w: WorldDef, k: number): LobeHold {
  const intro = w.gates.find(g => g.zone === k && g.purpose === 'intro')!;
  const tests = w.gates.filter(g => g.zone === k && (g.purpose === 'test' || g.purpose === 'combo'));
  const sigil = w.rooms.find(r => r.zone === k && r.arena)!;
  const past = reachAnyOrder(w, new Set([intro.id]));
  const introHeld = w.rooms.every(r => r.zone !== k || r.pre || r.role === 'cache' || r.role === 'spur' || !(r.id === intro.room ? past.has(r.id * 2 + 1) : past.has(r.id * 2) || past.has(r.id * 2 + 1)));
  return { introHeld, tests: tests.length, testsHeld: tests.filter(g => !reachAnyOrder(w, new Set([g.id])).has(sigil.id * 2)).length };
}
