// The world as a graph of rooms and obstacle sides, searched in every order a player could go in.
// Kept apart from the generator's own checks on purpose, so that the two do not share a mistake.
// (Tools import this file, not each other: a tool that is imported registers its worker handler too.)
import { WorldDef, GateInst } from '../src/gen/types';

const maskOf = (as: number[]): number => as.reduce((m, a) => m | (1 << a), 0);

/** Rooms joined by doors, from one side of a room's obstacle; a shutter only from the side its plate is on. */
const doorsFrom = (w: WorldDef, room: number, area: number): number[] => w.rooms[room].doors.filter(d => d.area === area && (d.kind !== 1 || d.plateHere)).map(d => d.to * 2 + w.rooms[d.to].doors[d.toDoor].area);

/**
 * Every place (room id * 2 + side of its obstacle) the player can come to stand in without ever crossing
 * the obstacles in `shut`: abilities are picked up on the way, an obstacle is crossed once all it needs is
 * held, going back is always free, and a shutter opens only from the side its plate is on.
 */
export function reachAnyOrder(w: WorldDef, shut: Set<number>, needs: (g: GateInst) => number = g => maskOf(g.req)): Set<number> {
  let have = 0;
  for (;;) {
    const seen = new Set<number>(), todo: number[] = [];
    let got = have;
    const put = (room: number, area: number) => { const k = room * 2 + area; if (!seen.has(k)) { seen.add(k); todo.push(k); } };
    put(w.startRoom, 0);
    while (todo.length) {
      const k = todo.pop()!, r = w.rooms[k >> 1], area = k & 1;
      if (area === 0) for (const p of r.pickups) if (p.kind === 'ability') got |= 1 << p.id; // (it stands at the near mouth)
      if (r.gate && (area === 1 || (!shut.has(r.gate.id) && (needs(r.gate) & ~have) === 0))) put(r.id, 1 - area);
      for (const to of doorsFrom(w, r.id, area)) put(to >> 1, to & 1);
    }
    if (got === have) return seen;
    have = got;
  }
}

export interface LobeHold {
  introHeld: boolean; // no room past the introduction can be entered without crossing it
  tests: number; // tests (combined ones included) in the lobe
  testsHeld: number; // of which cannot be got round on the way to the lobe's sigil
  /**
   * The combined test (the lobe's ability together with an earlier one, in one obstacle) nothing leads round:
   * 'lobe' = before the lobe's sigil, 'exit' = at its way out, before the next shrine or the last boss, '' = none.
   */
  combined: '' | 'lobe' | 'exit';
  combinedGates: GateInst[];
}
/** What the player cannot get round in lobe k (1..5), in any order of play. */
export function lobeHold(w: WorldDef, k: number): LobeHold {
  const intro = w.gates.find(g => g.zone === k && g.purpose === 'intro')!;
  const tests = w.gates.filter(g => g.zone === k && (g.purpose === 'test' || g.purpose === 'combo'));
  const sigil = w.rooms.find(r => r.zone === k && r.arena)!;
  const past = reachAnyOrder(w, new Set([intro.id]));
  const introHeld = w.rooms.every(r => r.zone !== k || r.pre || r.role === 'cache' || r.role === 'spur' || !(r.id === intro.room ? past.has(r.id * 2 + 1) : past.has(r.id * 2) || past.has(r.id * 2 + 1)));
  // a combined test: needs the lobe's own ability and one found before it, and stands on every way to `target`
  const own = w.abilities[k - 1], earlier = w.abilities.slice(0, k - 1);
  const combines = (g: GateInst) => g.req.length === 2 && g.req.includes(own) && g.req.some(a => earlier.includes(a));
  const unavoidable = (g: GateInst, target: number) => !reachAnyOrder(w, new Set([g.id])).has(target * 2);
  const inside = tests.filter(g => combines(g) && unavoidable(g, sigil.id));
  const next = k < 5 ? w.rooms.find(r => r.zone === k + 1 && r.feature === 'shrine')!.id : w.finalRoom;
  const exit = w.gates.filter(g => g.zone === k + 1 && g.purpose === 'threshold' && combines(g) && unavoidable(g, next));
  return { introHeld, tests: tests.length, testsHeld: tests.filter(g => unavoidable(g, sigil.id)).length, combined: inside.length ? 'lobe' : exit.length ? 'exit' : '', combinedGates: inside.length ? inside : exit };
}

/**
 * Can the player ever be stuck? Two facts settle it for every state there is, sequence breaks included:
 *  1. from every place in the world the start can be reached with no ability at all;
 *  2. from the start, with no ability, everything can be done in order, crossing each obstacle only with everything
 *     its physics proof was run with (`held`, not just the abilities it is there for).
 * More abilities never close a way, so whatever a player holds, wherever he is, he can walk back and finish.
 * (Places inside an obstacle, such as the seam of a chained one, are the physics' business: see verify.ts.)
 */
export function strands(w: WorldDef): string[] {
  const out: string[] = [];
  const into = new Map<number, number[]>();
  const edge = (from: number, to: number) => { const l = into.get(to) ?? []; l.push(from); into.set(to, l); };
  const places: number[] = [];
  for (const r of w.rooms) for (const area of r.gate ? [0, 1] : [0]) {
    places.push(r.id * 2 + area);
    if (area === 1) edge(r.id * 2 + 1, r.id * 2);
    for (const to of doorsFrom(w, r.id, area)) edge(r.id * 2 + area, to);
  }
  const home = new Set([w.startRoom * 2]), todo = [w.startRoom * 2];
  while (todo.length) for (const from of into.get(todo.pop()!) ?? []) if (!home.has(from)) { home.add(from); todo.push(from); }
  for (const p of places) if (!home.has(p)) out.push(`room ${p >> 1}: no way back to the start without abilities`);
  const all = reachAnyOrder(w, new Set(), g => g.held);
  for (const p of places) if (!all.has(p)) out.push(`room ${p >> 1}: cannot be reached in order with what its obstacles were proven with`);
  return out;
}
