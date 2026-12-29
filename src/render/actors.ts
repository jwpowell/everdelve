// Everything that moves. Enemies and bosses are drawn from the same parts they are built from, and each
// part looks the same wherever it appears: a barrel is always a gun, a lens is always a beam, a dome is
// always a shell that must open first, a pale slab is always armour, and the red-orange eye is always alive.
import { Run } from '../sim/run';
import { Player, HH, CH, COIL_T } from '../sim/player';
import { Foe, Mount, Shot, Haz, HZ, WIND, ARRIVE } from '../sim/combat';
import { FoeType, BossDef, BODY, MOVE, ATK, TRIG, DEF, CHASSIS, ARMOR, SWEEP } from '../sim/foes';
import { PickupDef } from '../gen/types';
import { SF } from '../sim/arms';
import { AB, T, SOLID_T } from '../core/consts';
import { Skin, C, rgba, glow, rr, poly, mixHex } from './palette';

type G = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

// ------------------------------------------------------------------ player
export interface Scarf { x: number[]; y: number[]; }
export function newScarf(): Scarf { return { x: [0, 0, 0, 0], y: [0, 0, 0, 0] }; }
export function stepScarf(sc: Scarf, p: Player, snap: boolean): void {
  const hh = p.crouch ? CH : HH;
  const ax = p.x - p.face * 3, ay = p.y - (hh - 6) * p.grav;
  if (snap) { for (let i = 0; i < 4; i++) { sc.x[i] = ax - p.face * i * 3; sc.y[i] = ay; } return; }
  sc.x[0] = ax; sc.y[0] = ay;
  for (let i = 1; i < 4; i++) {
    // each knot trails the one before it, sagging a little and blown back by speed
    const tx = sc.x[i - 1] - p.face * 2.2 - p.vx * 0.7, ty = sc.y[i - 1] + 1.4 * p.grav - p.vy * 0.6 + Math.sin(p.x * 0.11 + i * 1.3) * 0.5;
    sc.x[i] += (tx - sc.x[i]) * 0.36; sc.y[i] += (ty - sc.y[i]) * 0.36;
    const dx = sc.x[i] - sc.x[i - 1], dy = sc.y[i] - sc.y[i - 1], d = Math.hypot(dx, dy);
    if (d > 4.2) { sc.x[i] = sc.x[i - 1] + (dx / d) * 4.2; sc.y[i] = sc.y[i - 1] + (dy / d) * 4.2; }
  }
}

export function drawPlayer(g: G, p: Player, x: number, y: number, sc: Scarf, frame: number, steadyBlink: boolean): void {
  if (p.burrow) { // under the soil: only a moving hump
    g.fillStyle = C.soilDot; g.beginPath(); g.ellipse(x, y, 7, 4.5, 0, 0, TAU); g.fill();
    g.fillStyle = C.soil; g.beginPath(); g.ellipse(x, y, 4.5, 2.6, 0, 0, TAU); g.fill();
    return;
  }
  const hh = p.crouch ? CH : HH, f = p.face;
  if (p.gs > 0) { // tether line
    g.strokeStyle = C.scarf; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y - 3 * p.grav); g.lineTo(p.gx, p.gy); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 0.6; g.stroke();
  }
  let alpha = 1;
  if (p.inv > 0) alpha = steadyBlink ? 0.6 : (frame >> 2) & 1 ? 0.35 : 1;
  g.save();
  g.globalAlpha = alpha;
  // scarf (or, when gliding, the same cloth spread as a canopy)
  if (p.glide) {
    g.fillStyle = C.scarf; g.beginPath();
    const cy = y - (hh + 3) * p.grav;
    g.moveTo(x - 11, cy + 3 * p.grav); g.quadraticCurveTo(x, cy - 6 * p.grav, x + 11, cy + 3 * p.grav); g.quadraticCurveTo(x, cy - 1.5 * p.grav, x - 11, cy + 3 * p.grav); g.fill();
    g.strokeStyle = C.scarfDark; g.lineWidth = 0.6; g.beginPath(); g.moveTo(x - 10, cy + 3 * p.grav); g.lineTo(x - 3, y - (hh - 5) * p.grav); g.moveTo(x + 10, cy + 3 * p.grav); g.lineTo(x + 3, y - (hh - 5) * p.grav); g.stroke();
  } else {
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (let i = 1; i < 4; i++) { g.strokeStyle = i === 3 ? C.scarfDark : C.scarf; g.lineWidth = 3 - i * 0.6; g.beginPath(); g.moveTo(sc.x[i - 1], sc.y[i - 1]); g.lineTo(sc.x[i], sc.y[i]); g.stroke(); }
  }
  g.translate(x, y);
  if (p.grav < 0) g.scale(1, -1);
  // squash and stretch
  let sx = 1, sy = 1, lean = 0;
  if (p.dashT > 0) { sx = 1.35; sy = 0.78; }
  else if (p.slam) { sx = 0.82; sy = 1.18; }
  else if (p.slideT > 0) { sx = 1.25; sy = 0.9; }
  else if (!p.ground && !p.cling) { const v = Math.max(-1, Math.min(1, (p.vy * p.grav) / 5)); sx = 1 - Math.abs(v) * 0.1; sy = 1 + Math.abs(v) * 0.12; }
  if (p.ram) lean = f * Math.min(0.3, Math.abs(p.vx) * 0.07);
  else if (p.ground && Math.abs(p.vx) > 0.5) lean = f * 0.08;
  g.transform(1, 0, lean, 1, 0, 0); g.scale(sx, sy);
  // legs
  const run = p.ground && Math.abs(p.vx) > 0.4 && !p.crouch;
  const lp = run ? Math.sin(frame * 0.55) : 0;
  g.fillStyle = C.youShade;
  if (!p.crouch) { g.fillRect(-3.4, hh - 3.5 - Math.max(0, lp) * 2, 2.6, 3.5); g.fillRect(0.8, hh - 3.5 - Math.max(0, -lp) * 2, 2.6, 3.5); }
  // body
  g.fillStyle = C.you; rr(g, -4.6, -hh + 0.5, 9.2, hh * 2 - (p.crouch ? 0.5 : 3), 3); g.fill();
  g.fillStyle = C.youShade; rr(g, -4.6, hh - (p.crouch ? 4.5 : 8.5), 9.2, 4.5, 2); g.fill();
  g.fillStyle = C.you; g.fillRect(-4.6, hh - (p.crouch ? 5.5 : 9.5), 9.2, 2);
  // visor
  g.fillStyle = C.ink; rr(g, f > 0 ? -1.6 : -4.6, -hh + 3.2, 6.2, 3.4, 1.4); g.fill();
  g.fillStyle = C.scarf; g.fillRect(f > 0 ? 2 : -3.6, -hh + 4.1, 1.6, 1.6);
  // neck band
  g.fillStyle = C.scarf; g.fillRect(-4.6, -hh + 7.4, 9.2, 1.8);
  g.restore();
  // extras drawn unflipped
  if (p.ram && Math.abs(p.vx) > 2.2) { // the prow that does the smashing
    const k = Math.min(1, (Math.abs(p.vx) - 2.2) / 2.6);
    g.globalAlpha = 0.45 + 0.5 * k; g.strokeStyle = '#ffffff'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(x + f * 4, y - 10); g.quadraticCurveTo(x + f * (9 + k * 4), y, x + f * 4, y + 10); g.stroke();
    g.strokeStyle = C.scarf; g.lineWidth = 0.9; g.beginPath(); g.moveTo(x + f * 2, y - 11); g.quadraticCurveTo(x + f * (6 + k * 4), y, x + f * 2, y + 11); g.stroke();
    g.globalAlpha = 1;
  }
  if (p.coil > 0 && p.ground) { // the leap winding up
    const k = Math.min(1, p.coil / COIL_T);
    g.strokeStyle = k >= 1 ? '#ffffff' : C.scarf; g.lineWidth = k >= 1 ? 1.6 : 1; g.globalAlpha = k >= 1 ? 0.6 + 0.4 * Math.sin(frame * 0.6) : 0.7;
    g.beginPath(); g.arc(x, y + hh * p.grav, 9 - k * 2, Math.PI * (p.grav > 0 ? 1 : 0), Math.PI * (p.grav > 0 ? 1 : 0) + Math.PI * k, false); g.stroke();
    g.globalAlpha = 1;
  }
  if (p.slam) { g.fillStyle = rgba(C.scarf, 0.5); poly(g, [x - 4, y - hh * p.grav, x + 4, y - hh * p.grav, x, y - (hh + 16) * p.grav]); g.fill(); }
}

// ------------------------------------------------------------------ enemy parts
function bodyPath(g: G, body: number, hw: number, hh: number, f: number): void {
  switch (body) {
    case BODY.ORB: g.beginPath(); g.ellipse(0, 0, hw, hh, 0, 0, TAU); break;
    case BODY.WEDGE: poly(g, [-f * hw, -hh, f * hw * 0.25, -hh, f * hw, hh * 0.15, f * hw * 0.3, hh, -f * hw, hh]); break;
    case BODY.SLAB: rr(g, -hw, -hh, hw * 2, hh * 2, 2.5); break;
    case BODY.SPIRE: poly(g, [-hw, hh, -hw * 0.5, -hh, hw * 0.5, -hh, hw, hh]); break;
    default: rr(g, -hw, -hh, hw * 2, hh * 2, 3.5);
  }
}

/** One attack part at the origin, aimed along (ax, ay). `k` = size, `heat` 0..1 = how far the wind-up has got. */
function attackPart(g: G, kind: number, ax: number, ay: number, k: number, heat: number, reach: number, f: number, up: number): void {
  const hot = (c: string) => (heat > 0 ? mixHex(c, C.eshotCore, Math.min(1, heat) * 0.85) : c);
  const ang = Math.atan2(ay, ax);
  switch (kind) {
    case ATK.CANNON: {
      g.save(); g.rotate(ang);
      g.fillStyle = hot(C.steelDark); g.fillRect(0, -2.2 * k, reach + 5 * k, 4.4 * k);
      g.fillStyle = hot(C.steel); g.fillRect(0, -2.2 * k, reach + 5 * k, 1.4 * k);
      g.fillStyle = hot(C.steelLight); g.fillRect(reach + 3.4 * k, -2.9 * k, 2.2 * k, 5.8 * k);
      g.restore(); break;
    }
    case ATK.FAN: {
      for (const da of [-0.42, 0, 0.42]) {
        g.save(); g.rotate(ang + da);
        g.fillStyle = hot(C.steelDark); g.fillRect(0, -1.5 * k, reach + 3 * k, 3 * k);
        g.fillStyle = hot(C.steel); g.fillRect(0, -1.5 * k, reach + 3 * k, k);
        g.restore();
      }
      break;
    }
    case ATK.MORTAR: {
      g.fillStyle = hot(C.steelDark); poly(g, [-3.2 * k, 0, -4.6 * k, -(reach * 0.6 + 6 * k) * up, 4.6 * k, -(reach * 0.6 + 6 * k) * up, 3.2 * k, 0]); g.fill();
      g.fillStyle = hot(C.steelLight); g.fillRect(-5.2 * k, -(reach * 0.6 + 6 * k) * up - (up > 0 ? 0 : 1.8 * k), 10.4 * k, 1.8 * k);
      break;
    }
    case ATK.BEAM: {
      g.save(); g.rotate(ang); g.translate(reach * 0.75, 0);
      g.fillStyle = C.steelDark; g.fillRect(-2 * k, -4.4 * k, 3 * k, 8.8 * k);
      g.fillStyle = hot('#7a2030'); g.beginPath(); g.arc(1.5 * k, 0, 3.6 * k, 0, TAU); g.fill();
      g.fillStyle = hot('#ff8a9a'); g.beginPath(); g.arc(2.2 * k, -0.8 * k, 1.7 * k, 0, TAU); g.fill();
      g.restore(); break;
    }
    case ATK.RING: {
      g.fillStyle = hot(C.steelLight);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + 0.39; const c = Math.cos(a), s = Math.sin(a), r0 = reach - k, r1 = reach + 4.2 * k; poly(g, [c * r0 - s * 1.7 * k, s * r0 + c * 1.7 * k, c * r1, s * r1, c * r0 + s * 1.7 * k, s * r0 - c * 1.7 * k]); g.fill(); }
      break;
    }
    case ATK.LUNGE: {
      g.fillStyle = hot('#efe6d2'); poly(g, [f * (reach - 2), -3.6 * k, f * (reach + 7.5 * k), 0.4 * k, f * (reach - 2), 3.6 * k]); g.fill();
      g.fillStyle = hot('#b9ae96'); poly(g, [f * (reach - 2), 0.6 * k, f * (reach + 7.5 * k), 0.4 * k, f * (reach - 2), 3.6 * k]); g.fill();
      break;
    }
    case ATK.DROP: {
      g.fillStyle = C.steelDark; rr(g, -4.4 * k, (reach - 2) * up - (up > 0 ? 0 : 4 * k), 8.8 * k, 4 * k, 1.5); g.fill();
      g.fillStyle = hot('#2a2a32'); g.beginPath(); g.arc(0, (reach + 2.2 * k) * up, 2.8 * k, 0, TAU); g.fill();
      g.fillStyle = C.haz; g.fillRect(-0.8 * k, (reach + 2.2 * k) * up - 0.8 * k, 1.6 * k, 1.6 * k);
      break;
    }
    default:
  }
}

function eye(g: G, x: number, y: number, r: number, lx: number, ly: number, open: number, heat: number): void {
  if (open <= 0.05) { g.strokeStyle = C.eye; g.lineWidth = Math.max(0.8, r * 0.4); g.globalAlpha *= 0.7; g.beginPath(); g.moveTo(x - r, y); g.lineTo(x + r, y); g.stroke(); g.globalAlpha /= 0.7; return; }
  g.fillStyle = C.ink; g.beginPath(); g.ellipse(x, y, r + 1, (r + 1) * open, 0, 0, TAU); g.fill();
  g.fillStyle = heat > 0 ? mixHex(C.eye, C.eyeHot, Math.min(1, heat)) : C.eye; g.beginPath(); g.ellipse(x, y, r, r * open, 0, 0, TAU); g.fill();
  g.fillStyle = C.eyeHot; g.beginPath(); g.arc(x + lx * r * 0.45, y + ly * r * 0.45 * open, r * 0.42, 0, TAU); g.fill();
}

export function windHeat(m: Mount, tier: number, big: boolean): number {
  if (m.st === 1) return Math.min(1, m.t / (Math.max(20, WIND[m.kind] - tier * 2) * (big ? 1.15 : 1)));
  if (m.st === 2) return 1;
  return 0;
}

export type Ray = (x: number, y: number, ax: number, ay: number, max: number) => number;
const noRay: Ray = (_x, _y, _ax, _ay, max) => max;

export function drawFoe(g: G, f: Foe, ft: FoeType, skin: Skin, px: number, py: number, time: number, ray: Ray = noRay): void {
  const sm = f.small ? 0.72 : 1;
  const hw = f.hw, hh = f.hh, face = f.face || 1, up = f.up || 1;
  const m = f.m[0];
  const heat = m ? windHeat(m, ft.tier, false) : 0;
  const dxp = px - f.x, dyp = py - f.y, dp = Math.hypot(dxp, dyp) || 1;
  const bob = ft.move === MOVE.FLOAT ? Math.sin(time * 0.07 + f.id) * 1.4 : 0;
  g.save();
  g.translate(f.x, f.y + bob);
  if (!f.awake) g.globalAlpha = 0.72;
  if (f.arrive > 0) { // on its way in: a ring closes on the spot and the body firms up inside it
    const k = 1 - f.arrive / ARRIVE;
    g.strokeStyle = C.eye; g.lineWidth = 1 + k; g.globalAlpha = 0.35 + 0.65 * k;
    g.beginPath(); g.arc(0, 0, Math.max(hw, hh) + 3 + 16 * (1 - k), 0, TAU); g.stroke();
    g.globalAlpha = 0.12 + 0.5 * k;
  }
  // ---- how it moves (behind the body) ----
  switch (ft.move) {
    case MOVE.ANCHOR: {
      g.fillStyle = C.steelDark; poly(g, [-hw - 3, hh * up, -hw + 1, (hh - 5) * up, hw - 1, (hh - 5) * up, hw + 3, hh * up]); g.fill();
      g.fillStyle = C.steel; g.fillRect(-hw - 3, up > 0 ? hh - 1.6 : -hh, hw * 2 + 6, 1.6);
      break;
    }
    case MOVE.CRAWL: {
      g.fillStyle = skin.foeLine;
      for (let i = 0; i < 4; i++) { const ph = Math.sin(time * 0.3 * (f.vx ? 1 : 0.2) + i * 1.6 + f.id); g.fillRect(-hw + 1.5 + i * ((hw * 2 - 5) / 3), hh - 1.5 - Math.max(0, ph) * 1.6, 2.2, 3); }
      break;
    }
    case MOVE.HOP: {
      const squat = f.ms === 1 ? 2.2 : f.ground ? 0 : -2;
      g.strokeStyle = skin.foeLine; g.lineWidth = 1.8; g.lineJoin = 'round';
      for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(sx * hw * 0.45, hh - 3); g.lineTo(sx * (hw * 0.45 + 3), hh - 0.5 + squat * 0.3); g.lineTo(sx * hw * 0.5, hh + 2 - squat); g.lineTo(sx * (hw * 0.5 + 3.5), hh + 2 - squat); g.stroke(); }
      break;
    }
    case MOVE.FLOAT: {
      g.fillStyle = C.steelDark; g.fillRect(-0.8, -hh - 3, 1.6, 3.5);
      g.fillStyle = rgba(C.steelLight, 0.85); g.beginPath(); g.ellipse(0, -hh - 3, hw * 0.95 * Math.abs(Math.cos(time * 0.4 + f.id)) + 2, 1.2, 0, 0, TAU); g.fill();
      g.fillStyle = skin.foeB; poly(g, [-hw * 0.5, hh - 1, 0, hh + 3.5, hw * 0.5, hh - 1]); g.fill();
      break;
    }
    case MOVE.DART: {
      g.fillStyle = skin.foeB; g.strokeStyle = skin.foeLine; g.lineWidth = 0.8;
      for (const sy of [-1, 1]) { poly(g, [-face * hw * 0.2, sy * hh * 0.4, -face * (hw + 6), sy * (hh + 4.5), -face * hw * 0.9, sy * hh * 0.1]); g.fill(); g.stroke(); }
      if (f.ms === 2) { g.fillStyle = rgba(C.eshot, 0.7); poly(g, [-face * hw, -2.4, -face * (hw + 9 + Math.sin(time) * 2), 0, -face * hw, 2.4]); g.fill(); }
      break;
    }
    case MOVE.CEIL: {
      g.strokeStyle = C.steel; g.lineWidth = 1.8;
      for (const sx of [-1, 1]) { g.beginPath(); g.moveTo(sx * hw * 0.55, -hh * up * 0.6); g.lineTo(sx * hw * 0.55, -(hh + 0.5) * up); g.lineTo(sx * (hw * 0.55 + 2.8), -(hh + 0.5) * up); g.stroke(); }
      break;
    }
    default:
  }
  g.scale(sm, sm);
  // ---- attack parts that sit behind or around the body ----
  if (m && (ft.atk === ATK.RING)) attackPart(g, ATK.RING, 1, 0, 1, heat, Math.max(hw, hh) + 1.5, face, up);
  if (m && (ft.atk === ATK.CANNON || ft.atk === ATK.FAN)) {
    const ax = m.st ? m.ax : (f.awake ? dxp / dp : face), ay = m.st ? m.ay : (f.awake ? dyp / dp : 0);
    attackPart(g, ft.atk, ax, ay, 1, heat, Math.min(hw, hh) * 0.9, face, up);
  }
  if (m && ft.atk === ATK.MORTAR) { g.save(); g.translate(0, -hh * 0.7 * up); attackPart(g, ATK.MORTAR, 0, -up, 1, heat, 0, face, up); g.restore(); }
  if (m && ft.atk === ATK.DROP) attackPart(g, ATK.DROP, 0, 1, 1, heat, hh, face, up);
  if (m && ft.atk === ATK.LUNGE) attackPart(g, ATK.LUNGE, face, 0, 1, heat, hw, m.st === 2 ? Math.sign(m.ax) || face : face, up);
  // ---- body ----
  const shellOpen = ft.def === DEF.SHELL && !f.small ? (f.open ? 1 : 0) : 1;
  bodyPath(g, ft.body, hw, hh, face);
  g.fillStyle = skin.foeA; g.fill();
  g.save(); g.clip();
  g.fillStyle = skin.foeB; g.fillRect(-hw - 1, hh * 0.25, hw * 2 + 2, hh);
  g.fillStyle = rgba('#ffffff', 0.16); g.fillRect(-hw - 1, -hh - 1, hw * 2 + 2, hh * 0.45);
  if (ft.def === DEF.SPLIT && !f.small) { g.fillStyle = skin.foeLine; g.fillRect(-0.9, -hh, 1.8, hh * 2); }
  g.restore();
  bodyPath(g, ft.body, hw, hh, face); g.strokeStyle = skin.foeLine; g.lineWidth = 1.3; g.stroke();
  // ---- beam lens sits on the front of the body ----
  if (m && ft.atk === ATK.BEAM) { const ax = m.st ? m.ax : (f.awake ? dxp / dp : face), ay = m.st ? m.ay : (f.awake ? dyp / dp : 0); attackPart(g, ATK.BEAM, ax, ay, 1, heat, Math.min(hw, hh), face, up); }
  // ---- how it notices you: the eye ----
  const lookX = f.awake ? dxp / dp : 0, lookY = f.awake ? dyp / dp : 0;
  const er = Math.max(2.1, Math.min(hw, hh) * 0.34);
  const ex = ft.atk === ATK.BEAM ? -face * hw * 0.25 : face * hw * 0.22, ey = -hh * 0.22 * up;
  if (ft.def === DEF.SPLIT && !f.small) { eye(g, -hw * 0.45, ey, er * 0.8, lookX, lookY, f.awake ? 1 : 0, heat); eye(g, hw * 0.45, ey, er * 0.8, lookX, lookY, f.awake ? 1 : 0, heat); }
  else if (ft.trig === TRIG.TIMER) { // a lamp that keeps time instead of an eye that watches
    const on = f.awake && (heat > 0 || ((time + f.id * 13) % 40) < 14);
    g.fillStyle = C.ink; g.fillRect(ex - er - 1, ey - er * 0.7 - 1, er * 2 + 2, er * 1.4 + 2);
    g.fillStyle = on ? (heat > 0 ? C.eyeHot : C.eye) : '#5a2418'; g.fillRect(ex - er, ey - er * 0.7, er * 2, er * 1.4);
  } else if (ft.trig === TRIG.HURT) eye(g, ex, ey, er, lookX, lookY, f.awake ? (f.hurt > 0 || heat > 0 ? 1 : 0.35) : 0, heat);
  else eye(g, ex, ey, er, lookX, lookY, f.awake ? 1 : 0, heat);
  if (ft.trig === TRIG.NEAR) { // feelers: it only minds what comes close
    g.strokeStyle = skin.foeLine; g.lineWidth = 0.9; g.fillStyle = C.eye;
    for (const s of [-1, 1]) { const tx = face * (hw * 0.2) + s * 4, ty = -(hh + 5 + Math.sin(time * 0.15 + s) * 1) * up; g.beginPath(); g.moveTo(face * hw * 0.2 + s * 1.5, -hh * up * 0.9); g.quadraticCurveTo(tx - s, ty * 0.8, tx, ty); g.stroke(); g.fillRect(tx - 0.9, ty - 0.9, 1.8, 1.8); }
  }
  // ---- what protects it ----
  if (ft.def === DEF.PLATE && !f.small) {
    g.fillStyle = C.steelDark; g.fillRect(face * (hw + 0.5) - (face > 0 ? 0 : 3.4), -hh - 1, 3.4, hh * 2 + 2);
    g.fillStyle = C.steelLight; g.fillRect(face * (hw + 0.5) + (face > 0 ? 2.2 : -3.4), -hh - 1, 1.2, hh * 2 + 2);
    g.fillStyle = C.steel; g.fillRect(face * (hw - 2), -1, 3 * face, 2);
  }
  if (ft.def === DEF.SHELL && !f.small) {
    const R = Math.max(hw, hh) + 2.5, off = shellOpen * (R * 0.75);
    for (const s of [-1, 1]) {
      g.save(); g.translate(s * off, -shellOpen * 1.5); g.rotate(s * shellOpen * 0.5);
      g.beginPath(); g.moveTo(0, -R); g.arc(0, 0, R, -Math.PI / 2, Math.PI / 2, s < 0); g.closePath();
      g.fillStyle = C.steelDark; g.fill(); g.strokeStyle = C.ink; g.lineWidth = 1; g.stroke();
      g.strokeStyle = C.steel; g.lineWidth = 1.2; g.beginPath(); g.arc(0, 0, R - 2.2, s < 0 ? Math.PI * 0.62 : -Math.PI * 0.38, s < 0 ? Math.PI * 1.38 : Math.PI * 0.38); g.stroke();
      g.restore();
    }
  }
  // ---- states ----
  if (f.hurt > 0) { bodyPath(g, ft.body, hw, hh, face); g.fillStyle = rgba('#ffffff', Math.min(0.85, f.hurt * 0.2)); g.fill(); }
  if (f.chill > 0) { bodyPath(g, ft.body, hw, hh, face); g.fillStyle = rgba(C.chill, 0.4); g.fill(); }
  g.restore();
  if (ft.def === DEF.WARD && !f.small) {
    const R = Math.max(hw, hh) + 6;
    if (f.ward > 0) {
      g.fillStyle = rgba(C.ward, 0.13); g.strokeStyle = rgba(C.ward, 0.85); g.lineWidth = 1.3;
      g.beginPath(); g.arc(f.x, f.y + bob, R + Math.sin(time * 0.1 + f.id) * 0.6, 0, TAU); g.fill(); g.stroke();
      g.strokeStyle = rgba('#ffffff', 0.5); g.lineWidth = 0.8; g.beginPath(); g.arc(f.x, f.y + bob, R - 2, -2.2, -1.2); g.stroke();
    } else { g.strokeStyle = rgba(C.ward, 0.3); g.lineWidth = 0.8; g.setLineDash([2, 4]); g.beginPath(); g.arc(f.x, f.y + bob, R, time * 0.02, time * 0.02 + TAU); g.stroke(); g.setLineDash([]); }
  }
  // ---- the telegraph: a charge ring closing on the part that is about to fire, and the line a shot will take ----
  if (m && m.st === 1 && heat > 0) {
    const big = Math.max(hw, hh);
    g.strokeStyle = rgba(C.eshot, 0.35 + heat * 0.6); g.lineWidth = 1.2;
    g.beginPath(); g.arc(f.x, f.y + bob, big + 3 + (1 - heat) * 12, 0, TAU); g.stroke();
    if (ft.atk === ATK.CANNON || ft.atk === ATK.BEAM || ft.atk === ATK.LUNGE) {
      const len = ray(f.x, f.y, m.ax, m.ay, ft.atk === ATK.LUNGE ? 90 : 300);
      g.strokeStyle = rgba(C.haz, 0.25 + heat * 0.5); g.lineWidth = ft.atk === ATK.BEAM ? 1 + heat * 2 : 0.9; g.setLineDash(ft.atk === ATK.BEAM ? [] : [3, 4]);
      g.beginPath(); g.moveTo(f.x + m.ax * big, f.y + m.ay * big); g.lineTo(f.x + m.ax * len, f.y + m.ay * len); g.stroke(); g.setLineDash([]);
    }
    glow(g, f.x, f.y + bob, big + 8, C.eshot, heat * 0.5);
  }
  if (m && m.st === 2) glow(g, f.x + m.ax * hw, f.y + m.ay * hh, 14, C.eshotCore, 0.8);
}

// ------------------------------------------------------------------ bosses
export function drawBoss(g: G, f: Foe, bd: BossDef, skin: Skin, run: Run, time: number, ray: Ray = noRay): void {
  const p = run.player, hw = f.hw, hh = f.hh;
  const dxp = p.x - f.x, dyp = p.y - f.y, dp = Math.hypot(dxp, dyp) || 1;
  const bob = bd.chassis === CHASSIS.HOVER ? Math.sin(time * 0.05) * 1.6 : 0;
  const cy = f.y + bob;
  const tier = bd.zone;
  g.save();
  if (f.sealed) g.globalAlpha = 0.55;
  // ---- chassis: what carries it ----
  switch (bd.chassis) {
    case CHASSIS.HOVER: {
      g.fillStyle = C.steelDark; poly(g, [f.x - hw * 0.55, cy + hh - 1, f.x + hw * 0.55, cy + hh - 1, f.x + hw * 0.3, cy + hh + 6, f.x - hw * 0.3, cy + hh + 6]); g.fill();
      glow(g, f.x, cy + hh + 9, 12 + Math.sin(time * 0.5) * 2, C.shotCore, 0.35);
      g.fillStyle = rgba('#d8f4ff', 0.7); poly(g, [f.x - hw * 0.24, cy + hh + 6, f.x + hw * 0.24, cy + hh + 6, f.x, cy + hh + 12 + Math.sin(time * 0.7) * 2.5]); g.fill();
      break;
    }
    case CHASSIS.TREAD: {
      g.fillStyle = '#15151b'; rr(g, f.x - hw - 3, cy + hh - 7, hw * 2 + 6, 7.5, 3.5); g.fill();
      g.fillStyle = C.steelDark; const off = (f.x * 0.9) % 6;
      for (let x = -hw - 2 + ((off % 6) + 6) % 6; x < hw + 1; x += 6) g.fillRect(f.x + x, cy + hh - 1.8, 3, 1.8);
      g.fillStyle = C.steel; for (const sx of [-0.7, 0, 0.7]) { g.beginPath(); g.arc(f.x + sx * hw, cy + hh - 3.4, 2.1, 0, TAU); g.fill(); }
      break;
    }
    case CHASSIS.STOMP: {
      const sq = f.ms === 1 ? 3 : f.ms === 2 ? -3 : 0;
      g.fillStyle = C.steelDark;
      for (const sx of [-1, 1]) { rr(g, f.x + sx * hw * 0.62 - 4, cy + hh - 10 + sq, 8, 10 - sq, 2); g.fill(); }
      g.fillStyle = C.steel; for (const sx of [-1, 1]) g.fillRect(f.x + sx * hw * 0.62 - 5.5, cy + hh - 2.2, 11, 2.2);
      break;
    }
    default: { // hanging from a rail
      const top = run.fight.ceilY || cy - 60;
      g.fillStyle = C.steelDark; g.fillRect(f.x - 2.5, top, 5, cy - hh - top + 2);
      g.fillStyle = C.steel; g.fillRect(f.x - 2.5, top, 1.5, cy - hh - top + 2);
      rr(g, f.x - 9, top, 18, 6, 2); g.fillStyle = C.steelDark; g.fill();
      g.fillStyle = C.steelLight; g.fillRect(f.x - 7, top + 1.2, 3, 2); g.fillRect(f.x + 4, top + 1.2, 3, 2);
    }
  }
  // ---- mounts that sit behind the hull ----
  for (const m of f.m) {
    if (m.show <= 0.02) continue;
    g.save(); g.translate(f.x + m.ox, cy + m.oy); g.scale(m.show, m.show);
    const heat = windHeat(m, tier, true);
    g.fillStyle = C.ink; g.beginPath(); g.arc(0, 0, 7, 0, TAU); g.fill();
    g.fillStyle = m.on ? C.steel : C.steelDark; g.beginPath(); g.arc(0, 0, 5.6, 0, TAU); g.fill();
    const idle = m.st === 0;
    const ax = idle ? dxp / dp : m.ax, ay = idle ? dyp / dp : m.ay;
    if (m.kind === ATK.RING) attackPart(g, ATK.RING, 1, 0, 1.25, heat, 6.5, 1, 1);
    else if (m.kind === ATK.MORTAR) attackPart(g, ATK.MORTAR, 0, -1, 1.45, heat, 0, 1, 1);
    else attackPart(g, m.kind, ax, ay, 1.5, heat, 3.5, 1, 1);
    g.restore();
  }
  // ---- hull ----
  g.translate(f.x, cy);
  // three hull shapes, all filling the box that can be hit; the last guardian wears horns
  const shape = bd.final ? 0 : (bd.id + (run.world.seedN >>> 4)) % 3;
  const hull = () => {
    if (shape === 1) poly(g, [-hw, -hh, hw, -hh, hw, -hh * 0.05, hw * 0.6, hh, -hw * 0.6, hh, -hw, -hh * 0.05]);
    else if (shape === 2) { g.beginPath(); g.moveTo(-hw, hh); g.lineTo(-hw, -hh * 0.2); g.bezierCurveTo(-hw, -hh * 1.05, -hw * 0.5, -hh, 0, -hh); g.bezierCurveTo(hw * 0.5, -hh, hw, -hh * 1.05, hw, -hh * 0.2); g.lineTo(hw, hh); g.closePath(); }
    else poly(g, [-hw, -hh * 0.45, -hw * 0.62, -hh, hw * 0.62, -hh, hw, -hh * 0.45, hw, hh * 0.5, hw * 0.7, hh, -hw * 0.7, hh, -hw, hh * 0.5]);
  };
  if (bd.final) { g.fillStyle = C.steelDark; for (const sx of [-1, 1]) { poly(g, [sx * hw * 0.62, -hh, sx * (hw + 5), -hh - 9, sx * hw, -hh * 0.45]); g.fill(); } g.fillStyle = C.steelLight; for (const sx of [-1, 1]) { poly(g, [sx * (hw + 5), -hh - 9, sx * (hw + 1.5), -hh - 3.5, sx * (hw + 3.2), -hh - 3]); g.fill(); } }
  hull(); g.fillStyle = skin.foeA; g.fill();
  g.save(); g.clip();
  g.fillStyle = skin.foeB; g.fillRect(-hw, hh * 0.2, hw * 2, hh);
  g.fillStyle = rgba('#ffffff', 0.14); g.fillRect(-hw, -hh, hw * 2, hh * 0.5);
  g.fillStyle = rgba(skin.foeLine, 0.6); g.fillRect(-hw, hh * 0.2 - 0.8, hw * 2, 1.6); g.fillRect(-hw * 0.5 - 0.7, -hh, 1.4, hh * 2); g.fillRect(hw * 0.5 - 0.7, -hh, 1.4, hh * 2);
  g.restore();
  hull(); g.strokeStyle = skin.foeLine; g.lineWidth = 1.8; g.stroke();
  // the eye
  const busy = f.m.some(m => m.st === 1) ? 0.6 : 0;
  eye(g, 0, -hh * 0.18, Math.min(hw, hh) * 0.36, dxp / dp, dyp / dp, f.sealed ? 0 : f.trans > 0 ? 0.4 : 1, busy);
  // phase lamps along the brow: one goes out with each phase lost
  for (let i = 0; i < bd.phases.length; i++) { g.fillStyle = i >= f.phase ? C.eye : '#3a1810'; g.fillRect(-((bd.phases.length - 1) * 2.5) + i * 5 - 1.2, -hh + 2.2, 2.4, 2.4); }
  // ---- armour: looks like the tiles the same ability breaks ----
  if (f.armor && bd.armor === ARMOR.CAP) {
    g.fillStyle = C.brittleDark; rr(g, -hw - 3, -hh - 8, hw * 2 + 6, 9, 2); g.fill();
    g.fillStyle = C.brittle; rr(g, -hw - 3, -hh - 8, hw * 2 + 6, 6, 2); g.fill();
    g.strokeStyle = C.brittleDark; g.lineWidth = 1; g.beginPath();
    for (let k = -2; k <= 2; k++) { g.moveTo(k * hw * 0.42, -hh - 8); g.lineTo(k * hw * 0.42 + 2, -hh - 5); g.lineTo(k * hw * 0.42 - 1.5, -hh - 1.5); }
    g.stroke();
  }
  if (f.armor && bd.armor === ARMOR.FLANK) {
    for (const s of [-1, 1]) {
      g.fillStyle = C.crackedDark; rr(g, s > 0 ? hw - 1 : -hw - 6, -hh + 1, 7, hh * 2 - 2, 2); g.fill();
      g.fillStyle = C.cracked; rr(g, s > 0 ? hw : -hw - 5, -hh + 1, 5, hh * 2 - 2, 2); g.fill();
      g.strokeStyle = '#3a1f0c'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(s * (hw + 2.5), -hh + 1); g.lineTo(s * (hw + 1), -2); g.lineTo(s * (hw + 4), 3); g.lineTo(s * (hw + 2.5), hh - 1); g.stroke();
    }
  }
  if (f.hurt > 0) { hull(); g.fillStyle = rgba('#ffffff', Math.min(0.7, f.hurt * 0.16)); g.fill(); }
  if (f.chill > 0) { hull(); g.fillStyle = rgba(C.chill, 0.35); g.fill(); }
  if (f.trans > 0) { hull(); g.strokeStyle = rgba('#ffffff', 0.5 + 0.5 * Math.sin(time * 0.6)); g.lineWidth = 2.4; g.stroke(); }
  g.restore();
  if (f.sealed) { // five sockets: one lights for every sigil carried
    const n = run.world.coresNeeded;
    for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + ((i - (n - 1) / 2) * 0.5); const x = f.x + Math.cos(a) * (hw + 16), y = cy + Math.sin(a) * (hh + 16); g.fillStyle = C.ink; g.beginPath(); g.arc(x, y, 4, 0, TAU); g.fill(); g.fillStyle = i < run.cores ? C.sigil : '#4a4630'; g.beginPath(); g.arc(x, y, 2.8, 0, TAU); g.fill(); if (i < run.cores) glow(g, x, y, 9, C.sigil, 0.6); }
    g.strokeStyle = rgba(C.steelLight, 0.5); g.lineWidth = 1; g.setLineDash([3, 3]); g.beginPath(); g.ellipse(f.x, cy, hw + 9, hh + 9, 0, 0, TAU); g.stroke(); g.setLineDash([]);
  }
  // mount telegraphs on top of everything
  for (const m of f.m) {
    if (m.st !== 1 || m.show < 0.5) continue;
    const heat = windHeat(m, tier, true), mx = f.x + m.ox, my = cy + m.oy;
    g.strokeStyle = rgba(C.eshot, 0.4 + heat * 0.6); g.lineWidth = 1.5; g.beginPath(); g.arc(mx, my, 9 + (1 - heat) * 16, 0, TAU); g.stroke();
    if (m.kind === ATK.CANNON || m.kind === ATK.BEAM) { g.strokeStyle = rgba(C.haz, 0.25 + heat * 0.55); g.lineWidth = m.kind === ATK.BEAM ? 1 + heat * 3 : 1; g.setLineDash(m.kind === ATK.BEAM ? [] : [3, 4]); const len = ray(mx, my, m.ax, m.ay, 360); g.beginPath(); g.moveTo(mx + m.ax * 8, my + m.ay * 8); g.lineTo(mx + m.ax * len, my + m.ay * len); g.stroke(); g.setLineDash([]); }
    glow(g, mx, my, 16, C.eshot, heat * 0.6);
  }
}

// ------------------------------------------------------------------ shots
export function drawPlayerShots(g: G, ps: Shot[], time: number, a: number): void {
  for (const s of ps) {
    const x = s.x - s.vx * (1 - a), y = s.y - s.vy * (1 - a);
    const col = s.chill ? C.chill : C.shot;
    g.globalAlpha = s.phase ? 0.6 : 1;
    const sp = Math.hypot(s.vx, s.vy) || 1, ux = s.vx / sp, uy = s.vy / sp;
    switch (s.kind) {
      case 1: g.fillStyle = col; g.fillRect(x - 1.5, y - 1.5, 3, 3); g.fillStyle = C.shotCore; g.fillRect(x - 0.7, y - 0.7, 1.4, 1.4); break;
      case 3: {
        g.fillStyle = '#2a4a5a'; g.beginPath(); g.arc(x, y, s.r, 0, TAU); g.fill();
        g.fillStyle = col; g.beginPath(); g.arc(x, y, s.r - 1.2, 0, TAU); g.fill();
        g.fillStyle = C.shotCore; g.fillRect(x + Math.cos(time * 0.4) * 2 - 0.8, y + Math.sin(time * 0.4) * 2 - 0.8, 1.6, 1.6);
        break;
      }
      case 4: {
        g.fillStyle = C.shotCore; poly(g, [x - ux * 12 - uy * 2.6, y - uy * 12 + ux * 2.6, x + ux * 6, y + uy * 6, x - ux * 12 + uy * 2.6, y - uy * 12 - ux * 2.6]); g.fill();
        g.strokeStyle = rgba(col, 0.8); g.lineWidth = 1; g.beginPath(); g.arc(x - ux * 2, y - uy * 2, 8, Math.atan2(uy, ux) - 0.9, Math.atan2(uy, ux) + 0.9); g.stroke();
        break;
      }
      case 5: {
        for (let k = 3; k >= 1; k--) { g.fillStyle = rgba(col, 0.18 * (4 - k)); g.beginPath(); g.arc(x - s.vx * k * 1.6 + Math.sin(time * 0.3 + k) * 1.2, y - s.vy * k * 1.6, 3.4 - k * 0.6, 0, TAU); g.fill(); }
        g.fillStyle = C.shotCore; g.beginPath(); g.arc(x, y, 2.2, 0, TAU); g.fill();
        break;
      }
      case 6: {
        const r0 = s.r + (s.stuck ? Math.sin(time * 0.35) * 0.8 : 0);
        g.fillStyle = col; g.beginPath(); for (let k = 0; k < 12; k++) { const an = (k / 12) * TAU + (s.stuck ? 0 : time * 0.2), rr2 = k % 2 ? r0 * 0.55 : r0 + 1.2; g.lineTo(x + Math.cos(an) * rr2, y + Math.sin(an) * rr2); } g.closePath(); g.fill();
        g.fillStyle = C.shotCore; g.fillRect(x - 1, y - 1, 2, 2);
        if (s.stuck) { g.strokeStyle = rgba(col, 0.25); g.lineWidth = 0.8; g.beginPath(); g.arc(x, y, 22 + Math.sin(time * 0.2) * 2, 0, TAU); g.stroke(); }
        break;
      }
      case 7: {
        g.fillStyle = col; g.beginPath(); for (let k = 0; k < 16; k++) { const an = (k / 16) * TAU + time * 0.6, rr2 = k % 2 ? s.r - 1.6 : s.r + 0.6; g.lineTo(x + Math.cos(an) * rr2, y + Math.sin(an) * rr2); } g.closePath(); g.fill();
        g.fillStyle = '#1c3a48'; g.beginPath(); g.arc(x, y, 1.7, 0, TAU); g.fill();
        break;
      }
      default: {
        if (s.flags & SF.BEAM) break;
        g.strokeStyle = col; g.lineWidth = 2.4; g.lineCap = 'round'; g.beginPath(); g.moveTo(x - ux * 5, y - uy * 5); g.lineTo(x, y); g.stroke();
        g.strokeStyle = C.shotCore; g.lineWidth = 1; g.beginPath(); g.moveTo(x - ux * 3, y - uy * 3); g.lineTo(x, y); g.stroke();
      }
    }
  }
  g.globalAlpha = 1; g.lineCap = 'butt';
}

export function drawBeams(g: G, beams: number[][]): void {
  for (const b of beams) {
    if (b.length < 4) continue;
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = rgba(C.shot, 0.45); g.lineWidth = 4; g.beginPath(); g.moveTo(b[0], b[1]); for (let i = 2; i < b.length; i += 2) g.lineTo(b[i], b[i + 1]); g.stroke();
    g.strokeStyle = C.shotCore; g.lineWidth = 1.4; g.stroke();
    glow(g, b[b.length - 2], b[b.length - 1], 9, C.shot, 0.8);
  }
  g.lineCap = 'butt';
}

export function drawEnemyShots(g: G, es: Shot[], time: number, a: number): void {
  for (const s of es) {
    const x = s.x - s.vx * (1 - a), y = s.y - s.vy * (1 - a);
    if (s.kind === 3) { // a falling charge
      g.fillStyle = '#1b1014'; g.beginPath(); g.arc(x, y, s.r + 0.6, 0, TAU); g.fill();
      g.fillStyle = C.hazDark; g.beginPath(); g.arc(x, y, s.r - 0.8, 0, TAU); g.fill();
      g.fillStyle = (time >> 2) & 1 ? C.eshotCore : C.haz; g.fillRect(x - 1.1, y - 1.1, 2.2, 2.2);
      continue;
    }
    glow(g, x, y, 8, C.eshot, 0.55);
    g.fillStyle = C.eshot;
    if (s.kind === 2) poly(g, [x, y - s.r - 0.6, x + s.r + 0.6, y, x, y + s.r + 0.6, x - s.r - 0.6, y]); else { g.beginPath(); g.arc(x, y, s.r, 0, TAU); }
    g.fill();
    g.fillStyle = C.eshotCore; g.beginPath(); g.arc(x, y, s.r * 0.48, 0, TAU); g.fill();
  }
}

// ------------------------------------------------------------------ hazards that are not bullets
export function drawHaz(g: G, h: Haz, run: Run, time: number): void {
  const ft = run.fight;
  switch (h.k) {
    case HZ.MARK: { // where a lobbed charge will land
      const k = Math.min(1, h.t / Math.max(1, h.warn));
      g.strokeStyle = rgba(C.haz, 0.35 + 0.5 * k); g.lineWidth = 1.2;
      g.beginPath(); g.ellipse(h.x, h.y, h.w * (1.25 - 0.25 * k), 3.2, 0, 0, TAU); g.stroke();
      g.fillStyle = rgba(C.haz, 0.1 + 0.2 * k); g.beginPath(); g.ellipse(h.x, h.y, h.w * k, 2.6, 0, 0, TAU); g.fill();
      break;
    }
    case HZ.BEAM: {
      const fl = 0.75 + 0.25 * Math.sin(time * 1.3);
      g.lineCap = 'round';
      g.strokeStyle = rgba(C.haz, 0.5); g.lineWidth = h.w + 4; g.beginPath(); g.moveTo(h.x, h.y); g.lineTo(h.x2, h.y2); g.stroke();
      g.strokeStyle = C.haz; g.lineWidth = h.w * fl; g.stroke();
      g.strokeStyle = C.hazHot; g.lineWidth = h.w * 0.4; g.stroke();
      g.lineCap = 'butt';
      glow(g, h.x2, h.y2, 12, C.haz, 0.9);
      break;
    }
    case HZ.WALL: {
      const live = h.t > h.warn, top = h.y, bot = h.y2;
      if (!live) { // the whole lane it will sweep, the side it comes from, and the way through
        const k = h.t / Math.max(1, h.warn), dir = Math.sign(h.vx) || 1;
        const blink = 0.5 + 0.5 * Math.sin(h.t * (0.2 + k * 0.5));
        g.fillStyle = rgba(C.haz, 0.07 + 0.09 * blink); g.fillRect(ft.x0, top, ft.x1 - ft.x0, bot - top);
        g.strokeStyle = rgba(C.haz, 0.5 + 0.4 * blink); g.lineWidth = 1; g.setLineDash([4, 3]); g.strokeRect(ft.x0 + 0.5, top + 0.5, ft.x1 - ft.x0 - 1, bot - top - 1); g.setLineDash([]);
        g.fillStyle = rgba(C.haz, 0.5 + 0.5 * blink);
        for (let i = 0; i < 4; i++) { const ax = (dir > 0 ? ft.x0 : ft.x1) + dir * (14 + i * 22 + ((h.t * 1.5) % 22)), ay = (top + bot) / 2; poly(g, [ax, ay - 5, ax + dir * 6, ay, ax, ay + 5]); g.fill(); }
        g.fillStyle = C.haz; g.fillRect(h.x - 2, top, 4, bot - top);
      } else {
        const gr = g.createLinearGradient(h.x - h.vx * 9, 0, h.x, 0);
        gr.addColorStop(0, rgba(C.haz, 0)); gr.addColorStop(1, rgba(C.haz, 0.5));
        g.fillStyle = gr; g.fillRect(Math.min(h.x - h.vx * 9, h.x), top, Math.abs(h.vx * 9), bot - top);
        g.fillStyle = C.haz; g.fillRect(h.x - h.w / 2, top, h.w, bot - top);
        g.fillStyle = C.hazHot; g.fillRect(h.x - h.w * 0.18, top, h.w * 0.36, bot - top);
        glow(g, h.x, (top + bot) / 2, 26, C.haz, 0.5);
      }
      break;
    }
    case HZ.FLOOR: { // every surface that can be stood on goes live, so every one of them is marked
      const live = h.t > h.warn, env = run.env, t = env.t, W = env.w;
      const k = live ? 1 : h.t / Math.max(1, h.warn), blink = 0.5 + 0.5 * Math.sin(h.t * (0.18 + k * 0.6));
      const c0 = Math.max(0, Math.floor(h.x / 16)), c1 = Math.min(W - 1, Math.floor((h.x2 - 1) / 16));
      const footing = (v: number) => SOLID_T[v] === 1 || v === T.ONEWAY;
      for (let ty = 1; ty < env.h; ty++) {
        for (let tx = c0; tx <= c1; tx++) {
          const v = t[ty * W + tx];
          if (!footing(v) || SOLID_T[t[(ty - 1) * W + tx]] === 1) continue;
          let e = tx;
          while (e + 1 <= c1 && footing(t[ty * W + e + 1]) && SOLID_T[t[(ty - 1) * W + e + 1]] !== 1) e++;
          const x0 = tx * 16, x1 = (e + 1) * 16, y = ty * 16;
          if (!live) {
            g.fillStyle = rgba(C.haz, 0.25 + 0.5 * blink); g.fillRect(x0, y - 2.5, x1 - x0, 2.5);
            g.fillStyle = rgba(C.haz, 0.5 + 0.5 * blink);
            for (let x = x0 + 8; x < x1 - 2; x += 32) { poly(g, [x - 4, y - 5 - k * 3, x + 4, y - 5 - k * 3, x, y - 11 - k * 5]); g.fill(); }
            g.fillStyle = rgba(C.hazHot, 0.9); g.fillRect(x0, y - 1, (x1 - x0) * k, 1); // fills as the moment comes
          } else {
            g.fillStyle = C.haz; g.fillRect(x0, y - 4, x1 - x0, 4);
            g.strokeStyle = C.hazHot; g.lineWidth = 1; g.beginPath();
            for (let x = x0; x <= x1; x += 6) g.lineTo(x, y - 3 - ((Math.sin(x * 12.9898 + time * 3.1) * 43758.5453) % 1 + 1) % 1 * 9);
            g.stroke();
          }
          tx = e;
        }
      }
      if (live) glow(g, (h.x + h.x2) / 2, h.y, Math.min(120, (h.x2 - h.x) / 2), C.haz, 0.25);
      break;
    }
    default: { // shock wave running along the floor
      const d = Math.sign(h.vx) || 1;
      g.fillStyle = C.haz; poly(g, [h.x - d * 9, h.y2, h.x - d * 2, h.y - 2, h.x + d * 3, h.y + 1, h.x + d * 5, h.y2]); g.fill();
      g.fillStyle = C.hazHot; poly(g, [h.x - d * 3, h.y2, h.x - d * 1, h.y + 2, h.x + d * 2, h.y + 4, h.x + d * 3, h.y2]); g.fill();
      glow(g, h.x, h.y2 - 4, 12, C.haz, 0.6);
    }
  }
}
void SWEEP; void AB;

// ------------------------------------------------------------------ things to pick up
export function drawPickup(g: G, kind: string, id: number, x: number, y: number, time: number, near: boolean): void {
  const bob = Math.sin(time * 0.06 + x * 0.1) * 1.6, cy = y - 1 + bob;
  const col = kind === 'ability' ? C.ability : kind === 'maxhp' || kind === 'heal' ? C.health : kind === 'core' ? C.sigil : C.gold;
  // a column of light so it is seen from across the room
  const gr = g.createLinearGradient(0, y - 46, 0, y + 10);
  gr.addColorStop(0, rgba(col, 0)); gr.addColorStop(1, rgba(col, kind === 'ability' || kind === 'core' ? 0.22 : 0.13));
  g.fillStyle = gr; g.fillRect(x - 5, y - 46, 10, 56);
  glow(g, x, cy, near ? 20 : 15, col, 0.55);
  if (kind === 'weapon' || kind === 'mod') { g.fillStyle = C.steelDark; poly(g, [x - 7, y + 10, x - 5, y + 6.5, x + 5, y + 6.5, x + 7, y + 10]); g.fill(); g.fillStyle = C.steel; g.fillRect(x - 5, y + 6.5, 10, 1.2); }
  switch (kind) {
    case 'ability': {
      g.strokeStyle = col; g.lineWidth = 1.2; g.beginPath(); g.ellipse(x, cy, 8, 3, time * 0.04, 0, TAU); g.stroke();
      g.beginPath(); g.ellipse(x, cy, 8, 3, -time * 0.04 + 1.6, 0, TAU); g.stroke();
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x, cy, 3.6, 0, TAU); g.fill();
      g.fillStyle = col; g.beginPath(); g.arc(x, cy, 2.2, 0, TAU); g.fill();
      break;
    }
    case 'weapon': {
      g.fillStyle = C.goldDark; g.beginPath(); for (let k = 0; k < 6; k++) g.lineTo(x + Math.cos(k * 1.0472 + 0.5236) * 6.4, cy + Math.sin(k * 1.0472 + 0.5236) * 6.4); g.closePath(); g.fill();
      g.fillStyle = col; g.beginPath(); for (let k = 0; k < 6; k++) g.lineTo(x + Math.cos(k * 1.0472 + 0.5236) * 5, cy + Math.sin(k * 1.0472 + 0.5236) * 5); g.closePath(); g.fill();
      weaponGlyph(g, id, x, cy, '#3a2a08');
      break;
    }
    case 'mod': {
      g.fillStyle = C.goldDark; poly(g, [x, cy - 6.5, x + 5.5, cy, x, cy + 6.5, x - 5.5, cy]); g.fill();
      g.fillStyle = col; poly(g, [x, cy - 5, x + 4.1, cy, x, cy + 5, x - 4.1, cy]); g.fill();
      g.fillStyle = '#fff7d8'; poly(g, [x, cy - 5, x + 1.6, cy - 1, x - 2.4, cy]); g.fill();
      break;
    }
    case 'core': {
      const r = 6.5, a0 = time * 0.03;
      g.fillStyle = col; g.beginPath(); for (let k = 0; k < 8; k++) { const an = a0 + k * 0.7854, rr2 = k % 2 ? r * 0.38 : r; g.lineTo(x + Math.cos(an) * rr2, cy + Math.sin(an) * rr2); } g.closePath(); g.fill();
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x, cy, 1.8, 0, TAU); g.fill();
      break;
    }
    default: heart(g, x, cy, kind === 'maxhp' ? 5.4 : 3.6, col, kind === 'maxhp');
  }
}

export function heart(g: G, x: number, y: number, r: number, col: string, plus: boolean): void {
  g.fillStyle = col; g.beginPath();
  g.moveTo(x, y + r); g.bezierCurveTo(x - r * 1.6, y - r * 0.1, x - r * 0.9, y - r * 1.25, x, y - r * 0.35); g.bezierCurveTo(x + r * 0.9, y - r * 1.25, x + r * 1.6, y - r * 0.1, x, y + r); g.fill();
  if (plus) { g.fillStyle = '#ffffff'; g.fillRect(x - 0.7, y - r * 0.55, 1.4, r * 0.95); g.fillRect(x - r * 0.48, y - 0.75 - r * 0.07, r * 0.96, 1.4); }
}

/** A tiny mark for each weapon, used on pedestals. */
export function weaponGlyph(g: G, id: number, x: number, y: number, col: string): void {
  g.fillStyle = col; g.strokeStyle = col; g.lineWidth = 1.1;
  switch (id) {
    case 0: g.fillRect(x - 3, y - 0.6, 6, 1.2); break;
    case 1: for (const d of [-2, 0, 2]) g.fillRect(x + 1 - Math.abs(d) * 0.5, y + d - 0.6, 1.3, 1.2); g.fillRect(x - 3, y - 0.6, 2, 1.2); break;
    case 2: g.fillRect(x - 3.2, y - 1.2, 6.4, 0.8); g.fillRect(x - 3.2, y + 0.4, 6.4, 0.8); break;
    case 3: g.beginPath(); g.arc(x, y + 0.4, 2.3, 0, TAU); g.fill(); g.fillRect(x + 0.8, y - 3.2, 1, 1.4); break;
    case 4: poly(g, [x - 3.4, y + 0.9, x + 1, y - 0.9, x + 3.6, y, x + 1, y + 0.9]); g.fill(); break;
    case 5: g.beginPath(); g.arc(x, y, 2.4, 0.6, 5.2); g.stroke(); g.fillRect(x - 0.6, y - 0.6, 1.2, 1.2); break;
    case 6: for (let k = 0; k < 4; k++) { g.save(); g.translate(x, y); g.rotate(k * 0.785); g.fillRect(-3, -0.5, 6, 1); g.restore(); } break;
    default: g.beginPath(); g.arc(x, y, 2.8, 0, TAU); g.stroke(); g.fillRect(x - 0.7, y - 0.7, 1.4, 1.4);
  }
}

export function pickupNow(run: Run, pk: PickupDef): { kind: string; id: number } { return { kind: pk.kind, id: run.swapped.get(pk.gid) ?? pk.id }; }
