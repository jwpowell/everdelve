// A fingerprint of everything a run depends on, down to the last bit of every number, and a readable list of the
// same values to name what differs. Used on both sides of tools/fullrun.ts: here in Node, and inside the page.

export interface StateHash {
  /** the state a step reads and writes (not `world` and `room`, which no step changes, nor `events`, which are its output) */
  run(run: unknown): number;
  /** the generated world the run is played in (all but how long it took to make) */
  world(world: unknown): number;
  /** every value under the same rules, as "path" -> "value (its 64 bits)" */
  list(run: unknown): Record<string, string>;
  /** the same for a world, with each tile map as one entry */
  listWorld(world: unknown): Record<string, string>;
}

/** The page gets this function as text (`makeStateHash.toString()`), so it may use nothing from outside itself. */
export function makeStateHash(): StateHash {
  const f = new Float64Array(1), u = new Uint32Array(f.buffer);
  let h = 0, out: Record<string, string> | null = null, skip: string[] = [], brief = false;
  const eat = (n: number) => { h = Math.imul(h ^ n, 16777619); h ^= h >>> 15; };
  const num = (v: number, path: string) => {
    f[0] = v === v ? v : NaN;
    if (v !== v) { u[0] = 0; u[1] = 0x7ff80000; } // (one NaN is as good as another)
    eat(u[0]); eat(u[1]);
    if (out) out[path] = `${v} (${u[1].toString(16).padStart(8, '0')}${u[0].toString(16).padStart(8, '0')})`;
  };
  const walk = (v: unknown, path: string, depth: number): void => {
    if (typeof v === 'number') num(v, path);
    else if (typeof v === 'boolean') num(v ? 1 : 0, path);
    else if (typeof v === 'string') { eat(v.length); for (let i = 0; i < v.length; i++) eat(v.charCodeAt(i)); if (out) out[path] = v; }
    else if (v === null || v === undefined) { eat(7); if (out) out[path] = String(v); }
    else if (typeof v === 'object') {
      if (depth > 12) throw new Error('state too deep at ' + path);
      if (ArrayBuffer.isView(v) || Array.isArray(v)) {
        const a = v as ArrayLike<unknown>;
        eat(a.length); if (out) out[path + '.length'] = String(a.length);
        if (out && brief && ArrayBuffer.isView(v)) { let q = 1; for (let i = 0; i < a.length; i++) q = Math.imul(q ^ (a[i] as number), 16777619); out[path] = 'tiles ' + (q >>> 0).toString(16); }
        else if (v instanceof Uint8Array && !out) for (let i = 0; i < v.length; i++) eat(v[i]);
        else for (let i = 0; i < a.length; i++) walk(a[i], out ? `${path}[${i}]` : '', depth + 1);
      } else if (v instanceof Map || v instanceof Set) walk([...v], path, depth); // in their own order: that is state too
      else for (const k of Object.keys(v)) {
        if (skip.includes(k)) continue;
        for (let i = 0; i < k.length; i++) eat(k.charCodeAt(i));
        walk((v as Record<string, unknown>)[k], out ? (path ? path + '.' : '') + k : '', depth + 1);
      }
    }
  };
  const RUN = ['world', 'room', 'events'], WORLD = ['genMs'];
  return {
    run: r => { h = 1; out = null; skip = RUN; walk(r, '', 0); return h >>> 0; },
    world: w => { h = 1; out = null; skip = WORLD; walk(w, '', 0); return h >>> 0; },
    list: r => { h = 1; brief = false; const o = out = {}; skip = RUN; walk(r, '', 0); out = null; return o; },
    listWorld: w => { h = 1; brief = true; const o = out = {}; skip = WORLD; walk(w, '', 0); out = null; return o; },
  };
}

/** What two lists disagree about, in the order of the first. */
export function listDiff(a: Record<string, string>, b: Record<string, string>): string[] {
  const keys = [...Object.keys(a), ...Object.keys(b).filter(k => !(k in a))];
  return keys.filter(k => a[k] !== b[k]).map(k => `${k}: ${a[k] ?? '-'} | ${b[k] ?? '-'}`);
}
