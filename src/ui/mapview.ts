// The map, and the playtester's route overlay.
//
// The map shows only what has been seen: rooms visited, the exits noticed from them, and every
// obstacle met so far, marked by kind and by whether it can be passed with what the player holds
// now. The route overlay shows the whole world and the intended order of everything in it.
import { UI, COL, BIOME_TINT } from './ui';
import { textWidth, fitText } from './font';
import { ICON, GATE_ICON, GATE_NAME, ABILITY_ICON } from './icons';
import type { Screen } from './screen';
import type { Game } from '../game/game';
import type { Nav } from '../game/input';
import { Run } from '../sim/run';
import { RoomDef, DoorDef, GateInst, RouteStep, SIDE } from '../gen/types';
import { gateParts } from '../gen/gates';
import { BIOMES } from '../gen/biomes';
import { clockText } from '../game/notes';

const ZOOMS: [number, number][] = [[9, 5], [14, 8], [21, 12]];

function mix(hex: string, f: number, base = 0x0b0d16): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.round(((n >> s) & 255) * f + ((base >> s) & 255) * (1 - f));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}
const fillCache = new Map<string, string>();
function tint(key: string, f: number): string {
  const k = key + f;
  let c = fillCache.get(k);
  if (!c) { c = mix(BIOME_TINT[key] ?? '#8890a8', f); fillCache.set(k, c); }
  return c;
}

/** Is this step of the intended route behind the player already? */
export function stepDone(run: Run, s: RouteStep): boolean {
  switch (s.kind) {
    case 'start': return true;
    case 'ability': return (run.player.abil & (1 << s.ability)) !== 0;
    case 'gate': return s.gate >= 0 && run.gatePassed[s.gate] === 1;
    case 'boss': case 'arena': return run.cleared.has(s.room);
    case 'final': return run.over === 2;
  }
  return false;
}
export function gateOpenNow(run: Run, g: GateInst): boolean { return g.req.every(a => run.player.abil & (1 << a)); }
export function gateName(g: GateInst): string {
  const a = GATE_NAME[g.spec.fam] ?? g.spec.fam;
  return g.spec.then ? `${a}, then ${(GATE_NAME[g.spec.then.fam] ?? g.spec.then.fam).toLowerCase()}` : a;
}

export class MapScreen implements Screen {
  name: string;
  private zoom = 1;
  private cx = 0; private cy = 0; // centre of the view, in cells
  private held = 0; private peek = true;
  constructor(private game: Game, private route: boolean) {
    this.name = route ? 'route' : 'map';
    const run = game.run!, r = run.room;
    this.cx = r.cx + run.player.x / 512; this.cy = r.cy + run.player.y / 288;
    this.fit();
  }
  /** Start at the closest zoom that shows everything there is to show; if nothing does, stay on the player. */
  private fit(): void {
    const run = this.game.run!, w = run.world;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const r of w.rooms) { if (!this.route && !run.visited[r.id]) continue; x0 = Math.min(x0, r.cx); y0 = Math.min(y0, r.cy); x1 = Math.max(x1, r.cx + r.cw); y1 = Math.max(y1, r.cy + r.ch); }
    const ui = this.game.ui, aw = ui.W - (this.route ? 140 : 118) - 18, ah = ui.H - 48;
    this.zoom = this.route ? 0 : 1;
    for (let z = ZOOMS.length - 1; z >= 0; z--) if ((x1 - x0) * ZOOMS[z][0] <= aw && (y1 - y0) * ZOOMS[z][1] <= ah) { this.zoom = z; this.cx = (x0 + x1) / 2; this.cy = (y0 + y1) / 2; break; }
  }

  update(nav: Nav): void {
    const g = this.game, inp = g.input, key = this.route ? 'route' : 'map';
    // tap = toggle, hold = peek: if the key that opened the map is still down after a moment, letting go closes it
    if (this.peek) { if (inp.held(key)) this.held++; else { if (this.held > 16) { g.pop(); return; } this.peek = false; } }
    if (inp.take(key) || nav.back) { g.audio.ui('back'); g.pop(); return; }
    if (inp.take(this.route ? 'map' : 'route')) { g.replace(new MapScreen(g, !this.route)); return; }
    if (nav.ok) { this.zoom = (this.zoom + 1) % ZOOMS.length; g.audio.ui('move'); }
    const sp = 0.16 * (14 / ZOOMS[this.zoom][0]);
    if (inp.held('left') || inp.keyHeld('ArrowLeft')) this.cx -= sp;
    if (inp.held('right') || inp.keyHeld('ArrowRight')) this.cx += sp;
    if (inp.held('up') || inp.keyHeld('ArrowUp')) this.cy -= sp;
    if (inp.held('down') || inp.keyHeld('ArrowDown')) this.cy += sp;
    const w = g.run!.world;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const r of w.rooms) { if (!this.route && !g.run!.visited[r.id]) continue; x0 = Math.min(x0, r.cx); y0 = Math.min(y0, r.cy); x1 = Math.max(x1, r.cx + r.cw); y1 = Math.max(y1, r.cy + r.ch); }
    this.cx = Math.max(x0, Math.min(x1, this.cx)); this.cy = Math.max(y0, Math.min(y1, this.cy));
  }

  draw(ui: UI): void {
    const g = this.game, run = g.run!, w = run.world, W = ui.W, H = ui.H;
    const [cw, ch] = ZOOMS[this.zoom];
    ui.shade(0.82);
    const sideW = this.route ? 140 : 118;
    const mx = this.route ? sideW + 8 : 6, my = 20, mw = W - sideW - 14, mh = H - my - 18;
    ui.panel(mx, my, mw, mh, COL.line, 'rgba(5,6,11,0.9)');
    ui.text(this.route ? 'ROUTE AND PROGRESSION' : 'MAP', 8, 6, COL.accent);
    const head = `${BIOMES[run.room.biome].name}  \u2022  seed ${w.seed}  \u2022  ${clockText(run.frame)}`;
    ui.text(head, W - 8, 6, COL.dim, { align: 2 });

    // ---- the rooms ----
    const c = ui.g;
    c.save(); c.beginPath(); c.rect(mx + 1, my + 1, mw - 2, mh - 2); c.clip();
    const ox = Math.round(mx + mw / 2 - this.cx * cw), oy = Math.round(my + mh / 2 - this.cy * ch);
    const X = (cellX: number) => ox + Math.round(cellX * cw), Y = (cellY: number) => oy + Math.round(cellY * ch);
    const doorPt = (r: RoomDef, d: DoorDef): [number, number] => {
      if (d.side === SIDE.L) return [X(r.cx), oy + Math.round((r.cy + (d.pos - 1.5) / 18) * ch)];
      if (d.side === SIDE.R) return [X(r.cx + r.cw) - 1, oy + Math.round((r.cy + (d.pos - 1.5) / 18) * ch)];
      if (d.side === SIDE.U) return [ox + Math.round((r.cx + (d.pos + 2) / 32) * cw), Y(r.cy)];
      return [ox + Math.round((r.cx + (d.pos + 2) / 32) * cw), Y(r.cy + r.ch) - 1];
    };
    const seen = (r: RoomDef) => run.visited[r.id] === 1;
    for (const r of w.rooms) {
      const vis = seen(r);
      if (!vis && !this.route) continue;
      const x = X(r.cx), y = Y(r.cy), rw = X(r.cx + r.cw) - x, rh = Y(r.cy + r.ch) - y;
      if (x > mx + mw || y > my + mh || x + rw < mx || y + rh < my) continue;
      const key = BIOMES[r.biome].key;
      if (vis) { ui.rect(x, y, rw, rh, tint(key, 0.34)); ui.frame(x, y, rw, rh, tint(key, 0.85)); }
      else { ui.rect(x, y, rw, rh, tint(key, 0.1)); ui.frame(x, y, rw, rh, tint(key, 0.3)); }
    }
    // doors: a gap where two rooms join; a stub where an exit leads somewhere not yet seen
    for (const r of w.rooms) {
      const vis = seen(r);
      if (!vis && !this.route) continue;
      for (const d of r.doors) {
        const [px, py] = doorPt(r, d);
        const other = w.rooms[d.to], horiz = d.side < 2;
        const shut = d.kind === 1 && !run.shutters.has(d.sid);
        const col = shut ? COL.accent : vis ? '#dfe3f2' : '#4a5068';
        if (horiz) ui.rect(px, py - 1, 1, this.zoom ? 3 : 2, col); else ui.rect(px - 1, py, this.zoom ? 3 : 2, 1, col);
        if (vis && !seen(other) && !this.route) {
          // the way on, unexplored
          const dx = d.side === SIDE.L ? -1 : d.side === SIDE.R ? 1 : 0, dy = d.side === SIDE.U ? -1 : d.side === SIDE.D ? 1 : 0;
          for (let k = 1; k <= 3; k++) if (k !== 2 || ((ui.t >> 4) & 1)) ui.rect(px + dx * k, py + dy * k, 1, 1, shut ? COL.accent : COL.text);
        }
      }
    }
    // ---- the intended route (playtest) ----
    if (this.route) {
      const ctr = (r: RoomDef): [number, number] => [X(r.cx + r.cw / 2), Y(r.cy + r.ch / 2)];
      const line = (x0: number, y0: number, x1: number, y1: number, col: string, dash: number) => {
        const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
        for (let i = 0; i <= n; i++) { if (dash && ((i + dash) >> 1) % 3 === 0) continue; ui.rect(Math.round(x0 + (x1 - x0) * i / (n || 1)), Math.round(y0 + (y1 - y0) * i / (n || 1)), 1, 1, col); }
      };
      const next = w.route.findIndex(s => !stepDone(run, s));
      for (let si = w.route.length - 1; si >= 0; si--) {
        const s = w.route[si];
        const col = si < next || next < 0 ? '#3f7a52' : si === next ? COL.accent : '#59607c';
        const dash = si === next ? 1 + ((ui.t >> 2) % 6) : 0;
        for (let i = 0; i + 1 < s.path.length; i++) {
          const a = w.rooms[s.path[i]], b = w.rooms[s.path[i + 1]];
          const d = a.doors.find(q => q.to === b.id);
          const [ax, ay] = ctr(a), [bx, by] = ctr(b);
          if (d) { const [px, py] = doorPt(a, d); line(ax, ay, px, py, col, dash); line(px, py, bx, by, col, dash); } else line(ax, ay, bx, by, col, dash);
        }
      }
      // step numbers at their rooms, nudged apart where rooms sit close together
      const placed: number[][] = [];
      const TRY = [[0, 0], [0, -10], [0, 10], [13, 0], [-13, 0], [13, -10], [-13, 10], [13, 10], [-13, -10], [0, -20], [0, 20], [26, 0], [-26, 0]];
      w.route.forEach((s, si) => {
        const r = w.rooms[s.room], [cx0, cy0] = ctr(r);
        const done = stepDone(run, s), label = String(si + 1), tw = textWidth(label);
        let x = cx0, y = cy0;
        for (const [dx, dy] of TRY) {
          x = cx0 + dx; y = cy0 + dy;
          const bx = x - (tw >> 1) - 2, by = y - 5;
          if (!placed.some(q => bx < q[0] + q[2] && bx + tw + 4 > q[0] && by < q[1] + 9 && by + 9 > q[1])) break;
        }
        placed.push([x - (tw >> 1) - 2, y - 5, tw + 4]);
        if (x !== cx0 || y !== cy0) line(cx0, cy0, x, y, '#8088a8', 0);
        ui.rect(x - (tw >> 1) - 2, y - 5, tw + 4, 9, done ? '#1d3a28' : si === next ? COL.accent : '#262b40');
        ui.text(label, x - (tw >> 1), y - 4, done ? COL.good : si === next ? COL.ink : COL.text);
      });
    } else {
      // ---- what is in the rooms seen so far ----
      const big = this.zoom > 0;
      const mark = (rows: string[], x: number, y: number, col: string, plate = true) => {
        if (!big) { ui.rect(x - 1, y - 1, 3, 3, col); return; }
        if (plate) ui.rect(x - 3, y - 3, 7, 7, COL.ink, 0.75);
        ui.icon(rows, x - 2, y - 2, col);
      };
      for (const r of w.rooms) {
        if (!seen(r)) continue;
        const sx = ox + Math.round((r.cx + r.spot.x / 512) * cw), sy = oy + Math.round((r.cy + r.spot.y / 288) * ch) - 2;
        if (r.feature === 'start') mark(ICON.mStart, sx, sy, COL.dim);
        else if (r.feature === 'shrine') { const pk = r.pickups.find(p => p.kind === 'ability'); mark(ICON.mShrine, sx, sy, pk && !run.taken.has(pk.gid) ? COL.ability : '#3f6f80'); }
        else if (r.feature === 'boss') mark(ICON.mBoss, sx, sy, run.cleared.has(r.id) ? '#6a4148' : COL.bad);
        else if (r.feature === 'arena') mark(ICON.mArena, sx, sy, run.cleared.has(r.id) ? '#6a4148' : COL.bad);
        else if (r.feature === 'final') mark(ICON.mFinal, sx, sy, COL.sigil);
        else if (r.feature === 'cache') mark(ICON.mCache, sx, sy, r.pickups.some(p => !run.taken.has(p.gid)) ? COL.weapon : '#6d5a3c');
        if (r.gate && run.gateSeen[r.gate.id]) {
          const gt = r.gate;
          const gx = ox + Math.round((r.cx + (gt.ox + gt.stamp.w / 2) / 32) * cw), gy = oy + Math.round((r.cy + (gt.oy + gt.stamp.h / 2) / 18) * ch);
          if (run.gatePassed[gt.id]) mark(ICON.tick, gx, gy, '#4f8f62', false);
          else {
            // one mark for each ability it asks for, in the order they stand in the room: green once that one is held, and all blinking when the way is open
            const parts = gateParts(gt), open = gateOpenNow(run, gt), step = big ? 10 : 4;
            if (gt.mirrored) parts.reverse();
            parts.forEach((pt, i) => {
              const px = gx + Math.round((i - (parts.length - 1) / 2) * step), has = (run.player.abil & (1 << pt.ability)) !== 0;
              if (big) ui.rect(px - 4, gy - 4, 9, 9, has ? COL.good : COL.bad, open ? ((ui.t >> 4) & 1 ? 0.9 : 0.4) : 0.7);
              mark(GATE_ICON[pt.fam] ?? ICON.unknown, px, gy, has ? COL.good : COL.bad);
            });
          }
        }
      }
    }
    // the player
    {
      const r = run.room, px = ox + Math.round((r.cx + run.player.x / 512) * cw), py = oy + Math.round((r.cy + run.player.y / 288) * ch);
      ui.rect(px - 2, py - 2, 5, 5, COL.ink);
      ui.rect(px - 1, py - 1, 3, 3, (ui.t >> 3) & 1 ? '#ffffff' : COL.accent);
    }
    c.restore();

    // ---- side panel ----
    if (this.route) this.drawSteps(ui, run, 6, my, sideW, mh);
    else this.drawLegend(ui, run, W - sideW - 4, my, sideW, mh);

    // ---- foot ----
    const fy = H - 14;
    let x = 8;
    const hint = (label: string, text: string) => { x += ui.keycap(label, x, fy) + 3; x += ui.text(text, x, fy + 1, COL.dim) + 9; };
    hint('\u2190\u2191\u2193\u2192', 'look around');
    hint(g.input.lastDevice === 'pad' ? 'A' : 'Enter', 'zoom');
    hint(g.input.label(this.route ? 'map' : 'route'), this.route ? 'map' : 'route');
    hint(g.input.label(this.route ? 'route' : 'map'), 'close');
  }

  private drawLegend(ui: UI, run: Run, x: number, y: number, w: number, h: number): void {
    ui.panel(x, y, w, h);
    let ly = y + 6;
    const row = (rows: string[] | null, col: string, label: string, plate?: string) => {
      if (ly > y + h - 12) return;
      if (plate) ui.rect(x + 5, ly - 1, 9, 9, plate, 0.7);
      if (rows) ui.icon(rows, x + 7, ly + 1, col); else ui.rect(x + 8, ly + 2, 3, 3, col);
      ui.text(fitText(label, w - 24), x + 19, ly, COL.text); ly += 11;
    };
    const visited = run.visited.reduce((a, b) => a + b, 0);
    ui.text(`${visited} of ${run.world.rooms.length} rooms`, x + 6, ly, COL.dim); ly += 13;
    row(null, '#ffffff', 'You');
    row(ICON.mShrine, COL.ability, 'Shrine');
    row(ICON.mBoss, COL.bad, 'Warden');
    row(ICON.mArena, COL.bad, 'Ambush');
    row(ICON.mCache, COL.weapon, 'Cache');
    row(ICON.mFinal, COL.sigil, 'The Heart');
    row(ICON.mShut, COL.accent, 'Shutter');
    ly += 3;
    // obstacles met so far
    const metAll = run.world.gates.filter(gt => run.gateSeen[gt.id] && !run.gatePassed[gt.id]);
    const open = metAll.filter(gt => gateOpenNow(run, gt)).length;
    ui.text('OBSTACLES SEEN', x + 6, ly, COL.faint); ly += 11;
    if (!metAll.length) { ui.text('None waiting', x + 6, ly, COL.dim); ly += 11; }
    else {
      row(null, COL.bad, `Cannot pass yet: ${metAll.length - open}`, COL.bad);
      row(null, COL.good, `Can pass now: ${open}`, COL.good);
      if (metAll.some(gt => gt.req.length > 1)) { ui.text('Pair: needs both', x + 19, ly, COL.dim); ly += 11; }
      const kinds = new Map<string, { n: number; open: number }>();
      for (const gt of metAll) for (const fam of new Set(gateParts(gt).map(pt => pt.fam))) { const e = kinds.get(fam) ?? { n: 0, open: 0 }; e.n++; if (gateOpenNow(run, gt)) e.open++; kinds.set(fam, e); }
      for (const [fam, e] of kinds) row(GATE_ICON[fam] ?? ICON.unknown, e.open === e.n ? COL.good : COL.bad, `${GATE_NAME[fam] ?? fam}${e.n > 1 ? ' \u00d7' + e.n : ''}`);
    }
  }

  private drawSteps(ui: UI, run: Run, x: number, y: number, w: number, h: number): void {
    ui.panel(x, y, w, h);
    const steps = run.world.route, next = steps.findIndex(s => !stepDone(run, s));
    const rowH = Math.max(9, Math.min(12, Math.floor((h - 10) / steps.length)));
    let ly = y + 5;
    steps.forEach((s, i) => {
      if (ly > y + h - 10) return;
      const done = stepDone(run, s), cur = i === next;
      const col = done ? '#5f9f73' : cur ? COL.accent : COL.text;
      // the chain: a node per step, joined top to bottom
      if (i + 1 < steps.length) ui.rect(x + 9, ly + 6, 1, rowH - 3, done ? '#3f7a52' : COL.line);
      ui.rect(x + 7, ly + 2, 5, 5, done ? '#3f7a52' : cur ? COL.accent : COL.line);
      if (done) ui.rect(x + 8, ly + 3, 3, 3, COL.good); else if (!cur) ui.rect(x + 8, ly + 3, 3, 3, COL.ink);
      const kindCol = s.kind === 'ability' ? COL.ability : s.kind === 'boss' || s.kind === 'arena' ? COL.bad : s.kind === 'final' ? COL.sigil : s.kind === 'gate' ? COL.weapon : COL.dim;
      let label = s.label;
      const isGate = s.kind === 'gate' && s.gate >= 0;
      const parts = isGate ? gateParts(run.world.gates[s.gate]) : [];
      if (isGate) label = (GATE_NAME[parts[0].fam] ?? 'Obstacle') + (parts.some(pt => pt.fam !== parts[0].fam) ? ' +' : ''); // (both names do not fit; the icons say what it takes)
      if (s.kind === 'boss' && run.world.rooms[s.room].boss >= 0) label = `Warden ${run.world.bosses[run.world.rooms[s.room].boss].name}`;
      ui.text(String(i + 1), x + 26, ly, COL.faint, { align: 2 });
      if (s.kind === 'ability') ui.icon(ABILITY_ICON[s.ability], x + 29, ly - 1, done ? '#3f8fa0' : COL.ability);
      else ui.rect(x + 32, ly + 2, 3, 3, done ? COL.faint : kindCol);
      ui.text(fitText(label, w - 46 - 12 * parts.length), x + 41, ly, col);
      // an obstacle on the route is there to be opened by an ability, or by two together: show which, in the order they are used
      parts.forEach((pt, k) => { if (ABILITY_ICON[pt.ability]) ui.icon(ABILITY_ICON[pt.ability], x + w - 14 - 12 * (parts.length - 1 - k), ly - 1, done ? '#3f8fa0' : COL.ability); });
      ly += rowH;
    });
  }
}
