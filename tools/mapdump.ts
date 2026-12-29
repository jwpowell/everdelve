// Debug images: whole-world maps (tile accurate) and contact sheets of many seeds.
//   node run.mjs tools/mapdump.ts world SEED [scale]     -> out/map-SEED.png
//   node run.mjs tools/mapdump.ts sheet N [prefix]       -> out/sheet.png (N worlds side by side, schematic)
//   node run.mjs tools/mapdump.ts room SEED id[,id...]   -> out/room-SEED-id.png (8 px per tile)
import { generateWorld } from '../src/gen/worldgen';
import { WorldDef, RoomDef } from '../src/gen/types';
import { T, ABILITIES } from '../src/core/consts';
import { BIOMES } from '../src/gen/biomes';
import { Img } from './png';

const BIO = [0x2f6b3a, 0x5b7fc0, 0x4b3a78, 0xb08a4a, 0x2a7f8f, 0xa8472c];
const BIO_BG = [0x0e1a12, 0x141c2e, 0x0b0914, 0x221c12, 0x0a1a20, 0x1f100c];
const ZONE = [0xdddddd, 0xe6554d, 0xe69a3c, 0xd8d14a, 0x5ac466, 0x4aa3e6, 0xc26be0];
function tileColor(t: number, biome: number): number {
  switch (t) {
    case T.EMPTY: return BIO_BG[biome];
    case T.SOLID: return BIO[biome];
    case T.SLICK: return 0x8fa0b0;
    case T.ONEWAY: return 0xc9b27a;
    case T.SPIKE: return 0xff4040;
    case T.RIFT: return 0xff2090;
    case T.MIST: return 0x90f0e0;
    case T.BRITTLE: return 0xd9c38a;
    case T.CRACKED: return 0xb07050;
    case T.SOIL: return 0x7a5230;
    case T.GRATE: return 0x70e0ff;
    case T.BOUNCE: return 0xff90e0;
    case T.BELT_L: case T.BELT_R: return 0xf0a020;
    case T.SHUT: return 0xffffff;
    case T.WATER: return 0x2050a0;
    case T.UPDRAFT: return 0x305050;
    default: return 0xff00ff;
  }
}
function bounds(w: WorldDef) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const r of w.rooms) { x0 = Math.min(x0, r.cx); y0 = Math.min(y0, r.cy); x1 = Math.max(x1, r.cx + r.cw); y1 = Math.max(y1, r.cy + r.ch); } return { x0, y0, x1, y1 }; }

function drawWorld(w: WorldDef, s: number): Img {
  const b = bounds(w);
  const img = new Img((b.x1 - b.x0) * 32 * s + 8, (b.y1 - b.y0) * 18 * s + 24, 0x000000);
  const X = (r: RoomDef, tx: number) => 4 + ((r.cx - b.x0) * 32 + tx) * s, Y = (r: RoomDef, ty: number) => 20 + ((r.cy - b.y0) * 18 + ty) * s;
  for (const r of w.rooms) {
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) img.rect(X(r, x), Y(r, y), s, s, tileColor(r.t[y * r.w + x], r.biome));
    img.frame(X(r, 0), Y(r, 0), r.w * s, r.h * s, ZONE[r.zone]);
    for (const p of r.plates) img.rect(X(r, p.x), Y(r, p.y), s, s, 0xffff00);
    for (const p of r.pickups) img.rect(Math.round(4 + ((r.cx - b.x0) * 32 + p.x / 16) * s) - s, Math.round(20 + ((r.cy - b.y0) * 18 + p.y / 16) * s) - s, 2 * s, 2 * s, p.kind === 'ability' ? 0x00ffff : 0xffd700);
    const label = r.feature === 'shrine' ? ABILITIES[r.pickups[0].id].key.slice(0, 5) : r.role === 'threshold' ? 'T' + r.zone : r.feature === 'boss' ? 'BOSS' : r.feature === 'arena' ? 'ARENA' : r.feature === 'final' ? 'FINAL' : r.feature === 'start' ? 'START' : r.feature === 'cache' ? '$' : '';
    if (label) img.text(X(r, 1) + 1, Y(r, 1) + 1, label, 0xffffff, Math.max(1, s >> 1));
    if (r.gate) img.text(X(r, 1) + 1, Y(r, r.h - 4), ABILITIES[r.gate.req[0]].key.slice(0, 3) + (r.gate.req.length > 1 ? '+' + ABILITIES[r.gate.req[1]].key.slice(0, 3) : ''), 0xffff80, Math.max(1, s >> 1));
  }
  // intended route through room centres
  let prev: RoomDef | null = null;
  for (const st of w.route) for (const id of st.path) {
    const r = w.rooms[id];
    if (prev && prev !== r) img.line(X(prev, prev.w / 2), Y(prev, prev.h / 2), X(r, r.w / 2), Y(r, r.h / 2), 0xffffff);
    prev = r;
  }
  img.text(4, 4, `${w.seed}  ${w.style}  ${w.abilities.map(a => ABILITIES[a].key).join(' > ')}  ${w.biomes.map(bi => BIOMES[bi].key).join('/')}  rooms ${w.rooms.length}  walk ${w.routeSecs}s`, 0xffffff, 2);
  return img;
}

function drawSchematic(w: WorldDef, cell: number): Img {
  const b = bounds(w);
  const img = new Img((b.x1 - b.x0) * cell + 4, (b.y1 - b.y0) * cell + 12, 0x000000);
  for (const r of w.rooms) {
    const x = 2 + (r.cx - b.x0) * cell, y = 10 + (r.cy - b.y0) * cell;
    img.rect(x, y, r.cw * cell, r.ch * cell, BIO[r.biome]);
    img.frame(x, y, r.cw * cell, r.ch * cell, 0x000000);
    if (r.feature === 'shrine') img.rect(x + 2, y + 2, cell - 4, cell - 4, 0x00ffff);
    else if (r.feature === 'boss' || r.feature === 'final') img.rect(x + 2, y + 2, cell - 4, cell - 4, 0xff3030);
    else if (r.feature === 'start') img.rect(x + 2, y + 2, cell - 4, cell - 4, 0xffffff);
    else if (r.feature === 'cache') img.rect(x + 3, y + 3, cell - 6, cell - 6, 0xffd700);
    else if (r.gate) img.rect(x + 3, y + 3, 2, 2, 0xffff80);
  }
  // doors: a notch across the wall the two rooms share (white: open; orange: a shutter)
  for (const r of w.rooms) for (const d of r.doors) {
    if (d.to < r.id) continue;
    const x = 2 + (r.cx - b.x0) * cell, y = 10 + (r.cy - b.y0) * cell;
    const col = d.kind === 1 ? 0xff9020 : 0xffffff;
    if (d.side === 0) img.rect(x - 1, y + Math.floor(d.pos / 18) * cell + (cell >> 1) - 1, 2, 2, col);
    else if (d.side === 1) img.rect(x + r.cw * cell - 1, y + Math.floor(d.pos / 18) * cell + (cell >> 1) - 1, 2, 2, col);
    else if (d.side === 2) img.rect(x + Math.floor(d.pos / 32) * cell + (cell >> 1) - 1, y - 1, 2, 2, col);
    else img.rect(x + Math.floor(d.pos / 32) * cell + (cell >> 1) - 1, y + r.ch * cell - 1, 2, 2, col);
  }
  img.text(2, 2, w.seed + ' ' + w.style, 0xffffff, 1);
  return img;
}

const mode = process.argv[2] ?? 'world';
if (mode === 'world') {
  const w = generateWorld(process.argv[3] ?? 'EVERDELVE');
  const s = +(process.argv[4] ?? 3);
  drawWorld(w, s).save(`out/map-${w.seed}.png`);
  console.log(`out/map-${w.seed}.png`, w.style, w.abilities.map(a => ABILITIES[a].key).join('>'), 'rooms', w.rooms.length);
} else if (mode === 'sheet') {
  const n = +(process.argv[3] ?? 10);
  const imgs: Img[] = [];
  for (let i = 0; i < n; i++) imgs.push(drawSchematic(generateWorld((process.argv[4] ?? 'V') + i), 10));
  const cols = 5, cw = Math.max(...imgs.map(i => i.w)) + 8, ch = Math.max(...imgs.map(i => i.h)) + 8;
  const sheet = new Img(cols * cw, Math.ceil(n / cols) * ch, 0x202020);
  imgs.forEach((im, i) => sheet.blit(im, (i % cols) * cw + 4, Math.floor(i / cols) * ch + 4));
  const outName = process.argv[5] ?? 'out/sheet.png';
  sheet.save(outName);
  console.log(outName, sheet.w, sheet.h);
} else if (mode === 'room') {
  const w = generateWorld(process.argv[3] ?? 'EVERDELVE');
  for (const id of (process.argv[4] ?? '0').split(',').map(Number)) {
    const r = w.rooms[id], s = 8;
    const img = new Img(r.w * s, r.h * s);
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) img.rect(x * s, y * s, s, s, tileColor(r.t[y * r.w + x], r.biome));
    for (const p of r.plates) img.rect(p.x * s, p.y * s + s - 2, s, 2, 0xffff00);
    for (const p of r.pickups) img.rect(Math.round((p.x / 16) * s) - 3, Math.round((p.y / 16) * s) - 3, 6, 6, 0x00ffff);
    for (let i = 0; i < r.anchors.length; i += 2) img.rect(Math.round((r.anchors[i] / 16) * s) - 2, Math.round((r.anchors[i + 1] / 16) * s) - 2, 4, 4, 0xffffff);
    img.save(`out/room-${w.seed}-${id}.png`);
    console.log(`out/room-${w.seed}-${id}.png`, r.role, r.gate ? r.gate.spec.fam + '(' + r.gate.spec.p + ')' + r.gate.spec.variant : '');
  }
}
