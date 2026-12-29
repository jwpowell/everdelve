// Terrain drawing. A room's tiles are painted once into screen-sized chunks; only the few tile kinds
// that move (water, belts, rifts, mist, updrafts, locks) are drawn again every frame.
// Obstacle tiles look the same in every biome, so a cracked wall or a brittle floor is learned once.
import { T } from '../core/consts';
import { Skin, C, h2, rgba, poly, rr } from './palette';

type G = CanvasRenderingContext2D;
const terrain = (v: number) => v === T.SOLID || v === T.SLICK;

/** For every tile: 0 if it is not terrain, else how deep it lies from the nearest non-terrain tile (1..4). */
export function roomDepth(t: Uint8Array, w: number, h: number): Uint8Array {
  const d = new Uint8Array(w * h);
  const q: number[] = [];
  for (let i = 0; i < w * h; i++) if (terrain(t[i])) d[i] = 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (d[i] !== 255) continue;
    if ((x > 0 && d[i - 1] === 0) || (x < w - 1 && d[i + 1] === 0) || (y > 0 && d[i - w] === 0) || (y < h - 1 && d[i + w] === 0)
      || (x > 0 && y > 0 && d[i - w - 1] === 0) || (x < w - 1 && y > 0 && d[i - w + 1] === 0) || (x > 0 && y < h - 1 && d[i + w - 1] === 0) || (x < w - 1 && y < h - 1 && d[i + w + 1] === 0)) { d[i] = 1; q.push(i); }
  }
  for (let k = 0; k < q.length; k++) {
    const i = q[k], x = i % w, y = (i / w) | 0, nd = d[i] + 1;
    if (nd > 4) continue;
    if (x > 0 && d[i - 1] === 255) { d[i - 1] = nd; q.push(i - 1); }
    if (x < w - 1 && d[i + 1] === 255) { d[i + 1] = nd; q.push(i + 1); }
    if (y > 0 && d[i - w] === 255) { d[i - w] = nd; q.push(i - w); }
    if (y < h - 1 && d[i + w] === 255) { d[i + w] = nd; q.push(i + w); }
  }
  for (let i = 0; i < w * h; i++) if (d[i] === 255) d[i] = 4;
  return d;
}

export interface Anim { x: number; y: number; n: number; v: number; } // a horizontal run of `n` animated tiles of kind v starting at tile x,y

/** Paint tiles [tx0, tx0+32) x [ty0, ty0+18) of a room into g (device px, ts per tile). Returns the animated runs found. */
export function drawChunk(g: G, t: Uint8Array, rw: number, rh: number, depth: Uint8Array, tx0: number, ty0: number, skin: Skin, ts: number, seed: number, wind: number): Anim[] {
  const u = ts / 16;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= rw || y >= rh ? T.SOLID : t[y * rw + x]);
  const anims: Anim[] = [];
  const X = (x: number) => Math.round((x - tx0) * ts), Y = (y: number) => Math.round((y - ty0) * ts);
  const W = (x: number) => X(x + 1) - X(x), Hh = (y: number) => Y(y + 1) - Y(y);

  // ---- pass 1: terrain mass ----
  for (let y = ty0 - 1; y <= ty0 + 18; y++) for (let x = tx0 - 1; x <= tx0 + 32; x++) {
    if (x < 0 || y < 0 || x >= rw || y >= rh) continue;
    const v = t[y * rw + x];
    if (!terrain(v)) continue;
    const d = depth[y * rw + x];
    const px = X(x), py = Y(y), w = W(x), h = Hh(y);
    if (v === T.SLICK) {
      // glassy, cannot be gripped: pale, with a slanting shine
      g.fillStyle = C.slickDark; g.fillRect(px, py, w, h);
      g.fillStyle = C.slick; g.fillRect(px + u, py + u, w - 2 * u, h - 2 * u);
      g.fillStyle = rgba(C.slickLight, 0.55);
      poly(g, [px + 3 * u, py + 13 * u, px + 9 * u, py + 3 * u, px + 11 * u, py + 3 * u, px + 5 * u, py + 13 * u]); g.fill();
      continue;
    }
    g.fillStyle = d >= 3 ? skin.rockDeep : d === 2 ? skin.rockDark : skin.rock;
    g.fillRect(px, py, w, h);
    if (d > 2) { // far inside: only an occasional big, faint shape so large masses are not flat black
      const big = h2(x >> 1, y >> 1, seed + 40);
      if (big > 0.86 && (x & 1) === 0 && (y & 1) === 0) { g.fillStyle = rgba(skin.rockDark, 0.3); rr(g, px + 2 * u, py + 3 * u, (18 + big * 8) * u, (12 + big * 10) * u, 4 * u); g.fill(); }
      continue;
    }
    // surface texture, quiet enough to stay background
    const hh = h2(x, y, seed);
    g.fillStyle = skin.seam; g.strokeStyle = skin.seam; g.lineWidth = Math.max(1, u * 0.9);
    switch (skin.pattern) {
      case 0: { // rounded stones
        g.globalAlpha = 0.55;
        const ox = (hh * 5) | 0, oy = (h2(x, y, seed + 1) * 4) | 0;
        rr(g, px + (2 + ox) * u, py + (3 + oy) * u, (7 + hh * 4) * u, (5 + oy) * u, 2.5 * u); g.fill();
        if (hh > 0.5) { rr(g, px + (9 - ox) * u, py + (10 - oy) * u, 5 * u, 4 * u, 2 * u); g.fill(); }
        g.globalAlpha = 1; break;
      }
      case 1: { // big dressed blocks
        if ((y & 1) === 0) g.fillRect(px, py, w, u);
        if (((x + (y >> 1)) & 1) === 0) g.fillRect(px, py, u, h);
        break;
      }
      case 2: { // crystal facets
        g.globalAlpha = 0.7; g.beginPath();
        if (hh > 0.5) { g.moveTo(px, py + h); g.lineTo(px + w, py); } else { g.moveTo(px, py); g.lineTo(px + w, py + h); }
        g.stroke();
        if (hh > 0.8) { g.fillStyle = rgba(skin.rim, 0.12); poly(g, [px, py, px + w, py, px, py + h]); g.fill(); }
        g.globalAlpha = 1; break;
      }
      case 3: { // wind-cut strata
        g.fillRect(px, py + Math.round((3 + hh * 3) * u), w, u);
        g.fillRect(px, py + Math.round((10 + h2(x >> 2, y, seed) * 3) * u), w, u);
        break;
      }
      case 4: { // brick courses
        g.fillRect(px, py, w, u); g.fillRect(px, py + 8 * u, w, u);
        g.fillRect(px + ((x & 1) ? 4 : 12) * u, py, u, 8 * u); g.fillRect(px + ((x & 1) ? 12 : 4) * u, py + 8 * u, u, 8 * u);
        break;
      }
      default: { // riveted plates
        if ((y & 1) === 0) g.fillRect(px, py, w, u);
        if ((x & 1) === 0) g.fillRect(px, py, u, h);
        if ((x & 1) === 0 && (y & 1) === 0) { g.fillStyle = rgba(skin.rim, 0.35); g.fillRect(px + 3 * u, py + 3 * u, 2 * u, 2 * u); }
      }
    }
  }

  // ---- pass 2: lit edges of the terrain ----
  for (let y = ty0 - 1; y <= ty0 + 18; y++) for (let x = tx0 - 1; x <= tx0 + 32; x++) {
    if (x < 0 || y < 0 || x >= rw || y >= rh) continue;
    const v = t[y * rw + x];
    if (v !== T.SOLID) continue;
    const px = X(x), py = Y(y), w = W(x), h = Hh(y);
    // (a belt or a springcap set into the ground covers the rock around it: no lit edge there)
    const bare = (q: number) => !terrain(q) && q !== T.BOUNCE && q !== T.BELT_L && q !== T.BELT_R;
    const up = bare(at(x, y - 1)), dn = bare(at(x, y + 1)), lf = bare(at(x - 1, y)), rt = bare(at(x + 1, y));
    if (lf) { g.fillStyle = rgba(skin.rim, 0.5); g.fillRect(px, py, Math.ceil(1.5 * u), h); }
    if (rt) { g.fillStyle = rgba(skin.rim, 0.5); g.fillRect(px + w - Math.ceil(1.5 * u), py, Math.ceil(1.5 * u), h); }
    if (dn) { g.fillStyle = rgba(skin.rockDeep, 0.9); g.fillRect(px, py + h - Math.ceil(2 * u), w, Math.ceil(2 * u)); g.fillStyle = rgba(skin.rim, 0.28); g.fillRect(px, py + h - Math.ceil(u), w, Math.ceil(u)); }
    if (up && at(x, y - 1) === T.WATER) { g.fillStyle = rgba(skin.rim, 0.45); g.fillRect(px, py, w, Math.ceil(2 * u)); } // under water: only a hint
    else if (up) {
      g.fillStyle = skin.rim; g.fillRect(px, py, w, Math.ceil(3 * u));
      g.fillStyle = skin.rimLight; g.fillRect(px, py, w, Math.ceil(u));
    }
  }

  // ---- pass 3: everything that is not plain terrain ----
  for (let y = ty0 - 1; y <= ty0 + 18; y++) for (let x = tx0 - 1; x <= tx0 + 32; x++) {
    if (x < 0 || y < 0 || x >= rw || y >= rh) continue;
    const v = t[y * rw + x];
    const px = X(x), py = Y(y), w = W(x), h = Hh(y);
    const hh = h2(x, y, seed + 7);
    switch (v) {
      case T.EMPTY: case T.SLICK: break;
      case T.SOLID: {
        // small growths on open tops and undersides
        const open = (q: number) => q === T.EMPTY || q === T.UPDRAFT;
        if (open(at(x, y - 1))) topGrowth(g, skin, px, py, w, u, hh, x, y, seed, wind);
        if (open(at(x, y + 1))) underGrowth(g, skin, px, py + h, w, u, hh, x, y, seed);
        break;
      }
      case T.ONEWAY: {
        g.fillStyle = skin.plankDark; g.fillRect(px, py + 3 * u, w, Math.ceil(2 * u));
        g.fillStyle = skin.plank; g.fillRect(px, py, w, Math.ceil(3.5 * u));
        g.fillStyle = rgba('#ffffff', 0.25); g.fillRect(px, py, w, Math.ceil(u));
        g.fillStyle = skin.plankDark;
        if (at(x - 1, y) !== T.ONEWAY) poly(g, [px, py + 4 * u, px + 5 * u, py + 4 * u, px, py + 9 * u]), g.fill();
        if (at(x + 1, y) !== T.ONEWAY) poly(g, [px + w, py + 4 * u, px + w - 5 * u, py + 4 * u, px + w, py + 9 * u]), g.fill();
        if ((x & 1) === 0) g.fillRect(px + 7 * u, py + u, u, 2 * u);
        break;
      }
      case T.SPIKE: {
        // which way do they point? away from whatever they are fixed to
        const dir = terrain(at(x, y + 1)) || at(x, y + 1) !== T.EMPTY && at(x, y - 1) === T.EMPTY ? 0 : terrain(at(x, y - 1)) ? 1 : terrain(at(x - 1, y)) ? 2 : terrain(at(x + 1, y)) ? 3 : 0;
        g.save(); g.translate(px + w / 2, py + h / 2); g.rotate([0, Math.PI, Math.PI / 2, -Math.PI / 2][dir]); g.translate(-w / 2, -h / 2);
        for (let k = 0; k < 3; k++) {
          const bx = (k * 16 / 3) * u, bw = (16 / 3) * u, tip = (4 + ((h2(x * 3 + k, y, seed) * 3) | 0)) * u;
          g.fillStyle = C.hazDark; poly(g, [bx, h, bx + bw / 2, tip, bx + bw, h]); g.fill();
          g.fillStyle = C.haz; poly(g, [bx + bw * 0.22, h, bx + bw / 2, tip, bx + bw * 0.62, h]); g.fill();
          g.fillStyle = C.hazHot; poly(g, [bx + bw * 0.42, tip + 3.2 * u, bx + bw / 2, tip, bx + bw * 0.58, tip + 3.2 * u]); g.fill();
        }
        g.restore();
        addAnim(anims, x, y, v);
        break;
      }
      case T.BRITTLE: {
        g.fillStyle = C.brittleDark; g.fillRect(px, py, w, h);
        g.fillStyle = C.brittle; g.fillRect(px, py, w, h - Math.ceil(3 * u));
        g.fillStyle = rgba('#ffffff', 0.35); g.fillRect(px, py, w, Math.ceil(u));
        g.strokeStyle = C.brittleDark; g.lineWidth = Math.max(1, 1.2 * u); g.lineJoin = 'round';
        g.beginPath(); g.moveTo(px + (4 + hh * 6) * u, py); g.lineTo(px + (6 + hh * 3) * u, py + 5 * u); g.lineTo(px + (3 + hh * 8) * u, py + 9 * u); g.lineTo(px + (7 + hh * 4) * u, py + 13 * u); g.stroke();
        if (hh > 0.4) { g.beginPath(); g.moveTo(px + (6 + hh * 3) * u, py + 5 * u); g.lineTo(px + 13 * u, py + (6 + hh * 3) * u); g.stroke(); }
        break;
      }
      case T.CRACKED: {
        g.fillStyle = C.crackedDark; g.fillRect(px, py, w, h);
        g.fillStyle = C.cracked; g.fillRect(px + u, py, w - 2 * u, h);
        g.fillStyle = rgba('#ffffff', 0.18); g.fillRect(px + u, py, 2 * u, h);
        g.strokeStyle = '#3a1f0c'; g.lineWidth = Math.max(1, 1.6 * u); g.lineJoin = 'round';
        g.beginPath(); g.moveTo(px + 8 * u, py); g.lineTo(px + (5 + hh * 4) * u, py + 5 * u); g.lineTo(px + (9 + hh * 3) * u, py + 10 * u); g.lineTo(px + 8 * u, py + h); g.stroke();
        g.lineWidth = Math.max(1, u);
        g.beginPath(); g.moveTo(px + (5 + hh * 4) * u, py + 5 * u); g.lineTo(px + 2 * u, py + (7 + hh * 3) * u); g.moveTo(px + (9 + hh * 3) * u, py + 10 * u); g.lineTo(px + 14 * u, py + (8 + hh * 5) * u); g.stroke();
        break;
      }
      case T.SOIL: {
        g.fillStyle = C.soil; g.fillRect(px, py, w, h);
        for (let k = 0; k < 7; k++) {
          const a = h2(x * 7 + k, y, seed + 3), b = h2(x, y * 7 + k, seed + 4);
          g.fillStyle = k % 2 ? C.soilDark : C.soilDot;
          g.fillRect(px + Math.floor(a * 14) * u, py + Math.floor(b * 14) * u, (1 + (k % 3 === 0 ? 1 : 0)) * u, (1 + (k % 2)) * u);
        }
        if (!SOLIDISH(at(x, y - 1))) { g.fillStyle = C.soilDot; for (let k = 0; k < 4; k++) g.fillRect(px + k * 4 * u, py - (k % 2) * u, 3 * u, 2 * u); }
        break;
      }
      case T.GRATE: {
        g.fillStyle = C.steelDark; g.fillRect(px, py, w, Math.ceil(2 * u)); g.fillRect(px, py + h - Math.ceil(2 * u), w, Math.ceil(2 * u));
        for (let k = 0; k < 3; k++) { g.fillStyle = C.steelDark; g.fillRect(px + (1.5 + k * 5.5) * u, py, 2.5 * u, h); g.fillStyle = C.steel; g.fillRect(px + (1.5 + k * 5.5) * u, py, u, h); }
        break;
      }
      case T.BOUNCE: {
        g.fillStyle = C.bounceDark; rr(g, px + u, py + 6 * u, w - 2 * u, h - 6 * u, 2 * u); g.fill();
        g.fillStyle = C.bounce; g.beginPath(); g.ellipse(px + w / 2, py + 7 * u, w / 2, 6.5 * u, 0, Math.PI, 0); g.lineTo(px + w, py + 9 * u); g.lineTo(px, py + 9 * u); g.fill();
        g.fillStyle = C.bounceDot; g.beginPath(); g.arc(px + 4.5 * u, py + 5 * u, 1.6 * u, 0, 7); g.arc(px + 10.5 * u, py + 4 * u, 1.3 * u, 0, 7); g.fill();
        g.fillStyle = rgba('#ffffff', 0.4); g.fillRect(px + 3 * u, py + 1.2 * u, w - 6 * u, Math.ceil(u));
        break;
      }
      case T.BELT_L: case T.BELT_R: {
        g.fillStyle = C.belt; g.fillRect(px, py, w, h);
        g.fillStyle = C.beltEdge; g.fillRect(px, py, w, Math.ceil(2 * u)); g.fillRect(px, py + h - Math.ceil(2 * u), w, Math.ceil(2 * u));
        g.fillStyle = '#15151a'; g.beginPath(); g.arc(px + w / 2, py + h / 2, 3.2 * u, 0, 7); g.fill();
        g.fillStyle = C.beltEdge; g.beginPath(); g.arc(px + w / 2, py + h / 2, 1.3 * u, 0, 7); g.fill();
        addAnim(anims, x, y, v);
        break;
      }
      case T.SHUT: {
        g.fillStyle = C.shutDark; g.fillRect(px, py, w, h);
        g.fillStyle = C.shut; for (let k = 0; k < 4; k++) g.fillRect(px + u, py + (k * 4 + 0.5) * u, w - 2 * u, 3 * u);
        g.fillStyle = C.stripe; g.fillRect(px + 6.5 * u, py + 6.5 * u, 3 * u, 3 * u);
        break;
      }
      case T.LOCK: {
        g.fillStyle = rgba(C.lock, 0.22); g.fillRect(px, py, w, h);
        g.fillStyle = C.lock; for (let k = 0; k < 3; k++) g.fillRect(px + (2 + k * 5) * u, py, 2 * u, h);
        g.fillStyle = '#fff2d8'; for (let k = 0; k < 3; k++) g.fillRect(px + (2.6 + k * 5) * u, py, 0.8 * u, h);
        addAnim(anims, x, y, v);
        break;
      }
      case T.RIFT: {
        const gr = g.createLinearGradient(0, py, 0, py + h);
        gr.addColorStop(0, rgba(C.rift, 0)); gr.addColorStop(0.55, rgba(C.riftDark, 0.85)); gr.addColorStop(1, C.rift);
        g.fillStyle = gr; g.fillRect(px, py, w, h);
        addAnim(anims, x, y, v);
        break;
      }
      default: if (v === T.WATER || v === T.UPDRAFT || v === T.MIST) addAnim(anims, x, y, v);
    }
  }
  return anims;
}

function SOLIDISH(v: number): boolean { return v !== T.EMPTY && v !== T.WATER && v !== T.UPDRAFT && v !== T.MIST && v !== T.RIFT && v !== T.SPIKE && v !== T.ONEWAY; }

function addAnim(a: Anim[], x: number, y: number, v: number): void {
  const l = a[a.length - 1];
  if (l && l.y === y && l.v === v && l.x + l.n === x) l.n++; else a.push({ x, y, n: 1, v });
}

function topGrowth(g: G, skin: Skin, px: number, py: number, w: number, u: number, hh: number, x: number, y: number, seed: number, wind: number): void {
  switch (skin.key) {
    case 'moss': {
      for (let k = 0; k < 4; k++) {
        const a = h2(x * 5 + k, y, seed + 11);
        if (a < 0.25) continue;
        const bx = px + (1 + k * 4 + a * 2) * u, ht = (2 + a * 4) * u;
        g.fillStyle = a > 0.7 ? skin.rimLight : skin.accent;
        poly(g, [bx, py, bx + 1.6 * u, py, bx + (0.8 + (a - 0.5) * 3) * u, py - ht]); g.fill();
      }
      if (hh > 0.93) { g.fillStyle = '#f4f0c8'; g.fillRect(px + 7 * u, py - 6 * u, 2 * u, 2 * u); }
      break;
    }
    case 'sky': {
      g.fillStyle = skin.rimLight;
      g.beginPath(); g.arc(px + 4 * u, py + u, (2.2 + hh * 1.5) * u, Math.PI, 0); g.arc(px + 11 * u, py + u, (2 + (1 - hh) * 1.8) * u, Math.PI, 0); g.fill();
      break;
    }
    case 'umbra': {
      if (hh > 0.84) {
        const ht = (5 + hh * 5) * u, bx = px + (4 + hh * 5) * u;
        g.fillStyle = skin.rim; poly(g, [bx, py, bx + 2 * u, py - ht, bx + 4.5 * u, py]); g.fill();
        g.fillStyle = skin.rimLight; poly(g, [bx + 2 * u, py - ht, bx + 3 * u, py - ht * 0.3, bx + 4.5 * u, py]); g.fill();
      }
      break;
    }
    case 'gale': {
      const lean = (wind > 0 ? 1 : wind < 0 ? -1 : hh > 0.5 ? 1 : -1) * 3 * u;
      g.strokeStyle = skin.accent; g.lineWidth = Math.max(1, u * 0.9); g.globalAlpha = 0.8;
      for (let k = 0; k < 3; k++) { const a = h2(x * 3 + k, y, seed + 12); if (a < 0.45) continue; const bx = px + (2 + k * 5) * u; g.beginPath(); g.moveTo(bx, py); g.lineTo(bx + lean, py - (3 + a * 4) * u); g.stroke(); }
      g.globalAlpha = 1; break;
    }
    case 'sunken': {
      if (hh > 0.62) {
        g.strokeStyle = skin.accent; g.lineWidth = Math.max(1, u * 1.2); g.globalAlpha = 0.75; g.lineCap = 'round';
        const bx = px + (4 + hh * 6) * u, ht = (5 + hh * 6) * u;
        g.beginPath(); g.moveTo(bx, py); g.quadraticCurveTo(bx + 3 * u, py - ht * 0.5, bx - u, py - ht); g.stroke();
        g.globalAlpha = 1;
      }
      if (hh < 0.2) { g.fillStyle = skin.rimLight; g.fillRect(px + 5 * u, py - u, 2 * u, u); g.fillRect(px + 11 * u, py - u, u, u); }
      break;
    }
    default: {
      if (hh > 0.9) { g.fillStyle = skin.rockDeep; g.fillRect(px + 4 * u, py - 2 * u, 8 * u, 2 * u); g.fillStyle = rgba(skin.accent, 0.8); g.fillRect(px + 5 * u, py - u, 6 * u, u); }
      else if (hh < 0.18) { g.fillStyle = skin.rimLight; g.fillRect(px + 7 * u, py + u, 2 * u, 2 * u); }
    }
  }
}

function underGrowth(g: G, skin: Skin, px: number, py: number, w: number, u: number, hh: number, x: number, y: number, seed: number): void {
  const a = h2(x, y, seed + 21);
  switch (skin.key) {
    case 'moss':
      if (a > 0.6) { g.strokeStyle = rgba(skin.accent, 0.6); g.lineWidth = Math.max(1, u); g.beginPath(); g.moveTo(px + (3 + a * 8) * u, py); g.lineTo(px + (3 + a * 8 + (hh - 0.5) * 2) * u, py + (3 + a * 8) * u); g.stroke(); }
      break;
    case 'umbra':
      if (a > 0.72) { const ht = (4 + a * 6) * u, bx = px + (3 + hh * 7) * u; g.fillStyle = rgba(skin.rim, 0.8); poly(g, [bx, py, bx + 2 * u, py + ht, bx + 4 * u, py]); g.fill(); }
      break;
    case 'sky':
      if (a > 0.85) { g.fillStyle = rgba(skin.rim, 0.6); poly(g, [px + 5 * u, py, px + 7 * u, py + 5 * u, px + 9 * u, py]); g.fill(); }
      break;
    case 'sunken':
      if (a > 0.8) { g.fillStyle = rgba(skin.rim, 0.5); g.fillRect(px + 7 * u, py, u, (3 + a * 5) * u); }
      break;
    case 'forge':
      if (a > 0.88) { g.fillStyle = skin.rockDeep; g.fillRect(px + 5 * u, py, 6 * u, 4 * u); g.fillStyle = rgba(skin.rim, 0.5); g.fillRect(px + 5 * u, py + 3 * u, 6 * u, u); }
      break;
    default:
  }
}

/** The moving parts, drawn every frame in world coordinates (16 px tiles). */
export function drawAnims(g: G, anims: Anim[], time: number, phase: number): void {
  for (const a of anims) {
    const x = a.x * 16, y = a.y * 16, w = a.n * 16;
    switch (a.v) {
      case T.WATER: break; // drawn by the renderer as one pass over the actors
      case T.BELT_L: case T.BELT_R: {
        const dir = a.v === T.BELT_R ? 1 : -1, off = ((time * 0.83 * dir) % 8 + 8) % 8;
        g.save(); g.beginPath(); g.rect(x, y, w, 16); g.clip();
        g.strokeStyle = C.chevron; g.lineWidth = 1.4; g.lineJoin = 'miter';
        g.beginPath();
        for (let cx = x - 8 + off; cx < x + w + 8; cx += 8) { g.moveTo(cx - dir * 2, y + 0.5); g.lineTo(cx + dir * 1, y + 2.2); g.lineTo(cx - dir * 2, y + 3.9); }
        g.stroke(); g.restore();
        break;
      }
      case T.LOCK: {
        g.fillStyle = rgba('#fff2d8', 0.12 + 0.1 * Math.sin(time * 0.3 + a.y)); g.fillRect(x, y, w, 16);
        break;
      }
      case T.RIFT: {
        g.fillStyle = rgba('#ffd0f0', 0.75);
        for (let k = 0; k < a.n * 2; k++) {
          const s = h2(a.x * 2 + k, a.y, 5), tt = (time * (0.012 + s * 0.012) + s * 7) % 1;
          g.globalAlpha = (1 - tt) * 0.8; g.fillRect(x + k * 8 + 2 + Math.sin(tt * 6 + k) * 2, y + 14 - tt * 13, 1.5, 2.5);
        }
        g.globalAlpha = 1;
        break;
      }
      case T.MIST: {
        for (let k = 0; k < a.n; k++) {
          const s = h2(a.x + k, a.y, 9);
          g.fillStyle = rgba(C.mist, 0.16 + 0.06 * Math.sin(time * 0.04 + s * 9));
          g.beginPath(); g.ellipse(x + k * 16 + 8 + Math.sin(time * 0.02 + s * 6) * 4, y + 9 + Math.cos(time * 0.03 + s * 5) * 2, 13, 6, 0, 0, 7); g.fill();
        }
        break;
      }
      case T.UPDRAFT: {
        g.strokeStyle = rgba(C.updraft, 0.22); g.lineWidth = 1;
        g.beginPath();
        for (let k = 0; k < a.n; k++) {
          const s = h2(a.x + k, a.y, 13);
          const yy = y + 16 - (((time * (0.5 + s * 0.4)) + s * 16 + phase) % 16);
          g.moveTo(x + k * 16 + 3 + s * 10, yy); g.lineTo(x + k * 16 + 3 + s * 10, yy - 5);
        }
        g.stroke();
        break;
      }
      default:
    }
  }
}
