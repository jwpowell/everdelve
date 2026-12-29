// Player movement. Pure, deterministic, and shared by the game, the generator's
// calibration search and the test bot. Units: pixels and frames (60 Hz).
import { T, SOLID_T, OPAQUE_T, AB, IN } from '../core/consts';

export interface Env {
  w: number; h: number; // in tiles
  t: Uint8Array; // tiles, row-major
  grav: number; // gravity scale: 1 normal, <1 low gravity
  wind: number; // px/s added to airborne target speed (+ = rightward)
  anchors: number[]; // tether rings: x0,y0,x1,y1,...
  fields?: number[]; // grounding fields (px rects x0,y0,x1,y1,...): gravity cannot be flipped inside them
}

export interface PEvent { k: string; x: number; y: number; a?: number; b?: number; }

export interface Player {
  x: number; y: number; vx: number; vy: number; // x,y = centre of hitbox
  face: number; grav: number;
  crouch: number; ground: number; coy: number; jbuf: number; varj: number; prev: number;
  airj: number; dashOk: number; blinkOk: number; surgeOk: number;
  dashT: number; dashDir: number; dashCd: number; blinkCd: number; surgeCd: number; surgeT: number; flipCd: number;
  wall: number; lastKick: number; kickLock: number; cling: number; wallGrace: number; wallGraceDir: number;
  glideArm: number; glide: number;
  slam: number; slamT: number; recover: number;
  slideT: number; coil: number; coilT: number;
  ram: number; stun: number;
  gs: number; gx: number; gy: number; gT: number; gCd: number; gStuck: number;
  burrow: number; bT: number; bdx: number; bdy: number;
  drop: number; water: number; belt: number;
  abil: number; s0: number; s1: number; s2: number;
  hazard: number; landed: number; fallV: number;
  // combat-side state (ignored by movement, carried for cloning)
  hp: number; maxHp: number; inv: number; hurtT: number; dashIF: number;
  safeX: number; safeY: number; safeG: number; safeT: number;
  fireCd: number; aimX: number; aimY: number; heat: number;
}

export const HW = 5, HH = 10, CH = 5;
const F = 1 / 60, FF = F * F;
export const RUN = 132 * F;
const CRAWL = 62 * F;
const GACC = 1900 * FF, GDEC = 2600 * FF, AACC = 1400 * FF, ADEC = 1100 * FF;
export const JUMP_V = 338 * F;
const GUP = 980 * FF, GDOWN = 1300 * FF, MAXFALL = 390 * F, HANG_V = 45 * F;
const JBUF = 7, COYOTE = 7;
const DJ_V = 300 * F;
export const DASH_V = 380 * F, DASH_T = 10, DASH_CD = 26, DASH_IF = 9;
const BLINK_R = 56, BLINK_CD = 28;
const SURGE_V = 440 * F, SURGE_T = 14, SURGE_CD = 24;
export const RAM_V = 300 * F;
const RAM_ACC = 420 * FF, RAM_BREAK = 235 * F, RAM_BONK = 200 * F;
export const TETHER_R = 136;
const TETHER_SPD = 380 * F;
const BURROW_V = 150 * F, EMERGE_V = 300 * F;
const SLAM_V = 540 * F, SLAM_WIND = 5, SLAM_REC = 6, SPIKE_BOUNCE = 335 * F;
const SLIDE_V = 215 * F, SLIDE_T = 24;
export const COIL_T = 24;
const COIL_V = 470 * F;
const KICK_VY = 310 * F, KICK_VX = 175 * F, KICK_LOCK = 9;
const CLIMB = 75 * F, WSLIDE = 70 * F, MANTLE = 205 * F;
const GLIDE_FALL = 55 * F, UPDRAFT_V = 150 * F, UPDRAFT_ACC = 1900 * FF;
export const BOUNCE_LO = 380 * F; const BOUNCE_HI = 475 * F;
/** how fast a belt carries whatever stands on it */
export const BELT_V = 50 * F;
const SWIM_V = 170 * F;
/** in water: how fast anything sinks, and what is left of its weight and of its speed */
export const WATER_FALL = 80 * F, WATER_GRAV = 0.3, WATER_SLOW = 0.8;

const M = (id: number) => 1 << id;
const M_SKYHOP = M(AB.SKYHOP), M_DRIFT = M(AB.DRIFT), M_PLUNGE = M(AB.PLUNGE), M_SLIDE = M(AB.SLIDE), M_COIL = M(AB.COIL),
  M_WALLKICK = M(AB.WALLKICK), M_CLAWS = M(AB.CLAWS), M_DASH = M(AB.DASH), M_BLINK = M(AB.BLINK), M_RAM = M(AB.RAM),
  M_SURGE = M(AB.SURGE), M_TETHER = M(AB.TETHER), M_INVERT = M(AB.INVERT), M_BURROW = M(AB.BURROW);

const GRIP_T = new Uint8Array(24);
for (const t of [T.SOLID, T.BRITTLE, T.CRACKED, T.GRATE]) GRIP_T[t] = 1;

export function newPlayer(x: number, y: number): Player {
  return {
    x, y, vx: 0, vy: 0, face: 1, grav: 1,
    crouch: 0, ground: 0, coy: 0, jbuf: 0, varj: 0, prev: 0,
    airj: 0, dashOk: 1, blinkOk: 1, surgeOk: 1,
    dashT: 0, dashDir: 1, dashCd: 0, blinkCd: 0, surgeCd: 0, surgeT: 0, flipCd: 0,
    wall: 0, lastKick: 0, kickLock: 0, cling: 0, wallGrace: 0, wallGraceDir: 0,
    glideArm: 0, glide: 0,
    slam: 0, slamT: 0, recover: 0,
    slideT: 0, coil: 0, coilT: 0,
    ram: 0, stun: 0,
    gs: 0, gx: 0, gy: 0, gT: 0, gCd: 0, gStuck: 0,
    burrow: 0, bT: 0, bdx: 0, bdy: 0,
    drop: 0, water: 0, belt: 0,
    abil: 0, s0: -1, s1: -1, s2: -1,
    hazard: 0, landed: 0, fallV: 0,
    hp: 6, maxHp: 6, inv: 0, hurtT: 0, dashIF: 0,
    safeX: x, safeY: y, safeG: 1, safeT: 0,
    fireCd: 0, aimX: 1, aimY: 0, heat: 0,
  };
}

export function clonePlayer(p: Player): Player { return { ...p }; }

/** Give an ability and bind it to the next free button if it needs one. */
export function grantAbility(p: Player, id: number, active: boolean): void {
  if (p.abil & M(id)) return;
  p.abil |= M(id);
  if (active) {
    if (p.s0 < 0) p.s0 = id; else if (p.s1 < 0) p.s1 = id; else if (p.s2 < 0) p.s2 = id;
  }
  if (id === AB.SKYHOP) p.airj = 1;
}

export function slotBit(p: Player, id: number): number {
  return p.s0 === id ? IN.A1 : p.s1 === id ? IN.A2 : p.s2 === id ? IN.A3 : 0;
}

export function tileAt(env: Env, tx: number, ty: number): number {
  if (tx < 0) tx = 0; else if (tx >= env.w) tx = env.w - 1;
  if (ty < 0) ty = 0; else if (ty >= env.h) ty = env.h - 1;
  return env.t[ty * env.w + tx];
}

function solidFor(t: number, p: Player): boolean {
  if (!SOLID_T[t]) return false;
  if (t === T.BRITTLE) return p.slam !== 2;
  if (t === T.CRACKED) return !(p.ram && Math.abs(p.vx) >= RAM_BREAK);
  if (t === T.SOIL) return !p.burrow;
  return true;
}

export function boxFree(env: Env, p: Player, x: number, y: number, hh: number): boolean {
  const x0 = Math.floor((x - HW) / 16), x1 = Math.floor((x + HW - 0.001) / 16);
  const y0 = Math.floor((y - hh) / 16), y1 = Math.floor((y + hh - 0.001) / 16);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (solidFor(tileAt(env, tx, ty), p)) return false;
  return true;
}

function touchesTile(env: Env, p: Player, tt: number): boolean {
  const hh = p.crouch ? CH : HH;
  const x0 = Math.floor((p.x - HW) / 16), x1 = Math.floor((p.x + HW - 0.001) / 16);
  const y0 = Math.floor((p.y - hh) / 16), y1 = Math.floor((p.y + hh - 0.001) / 16);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (tileAt(env, tx, ty) === tt) return true;
  return false;
}

/** Move horizontally with collision. Returns -1/1 if a wall stopped us. */
function moveX(p: Player, env: Env, dx: number, pop: boolean): number {
  if (dx === 0) return 0;
  const hh = p.crouch ? CH : HH;
  const nx = p.x + dx;
  const y0 = Math.floor((p.y - hh) / 16), y1 = Math.floor((p.y + hh - 0.001) / 16);
  let tx: number, was: number;
  if (dx > 0) { tx = Math.floor((nx + HW - 0.001) / 16); was = Math.floor((p.x + HW - 0.001) / 16); }
  else { tx = Math.floor((nx - HW) / 16); was = Math.floor((p.x - HW) / 16); }
  if (tx !== was) {
    for (let ty = y0; ty <= y1; ty++) {
      if (solidFor(tileAt(env, tx, ty), p)) {
        // ledge pop: if we only just clip the corner at our feet, step up onto it
        if (pop) {
          const g = p.grav;
          for (let k = 1; k <= 4; k++) {
            if (boxFree(env, p, nx, p.y - g * k, hh)) { p.x = nx; p.y -= g * k; if (p.vy * g > 0) p.vy = 0; return 0; }
          }
        }
        p.x = dx > 0 ? tx * 16 - HW : (tx + 1) * 16 + HW;
        return dx > 0 ? 1 : -1;
      }
    }
  }
  p.x = nx;
  return 0;
}

/** Move vertically with collision. Returns -1/1 (world direction) if blocked. */
function moveY(p: Player, env: Env, dy: number, nudge: boolean): number {
  if (dy === 0) return 0;
  const hh = p.crouch ? CH : HH;
  const ny = p.y + dy;
  const x0 = Math.floor((p.x - HW) / 16), x1 = Math.floor((p.x + HW - 0.001) / 16);
  if (dy > 0) {
    const ty = Math.floor((ny + hh - 0.001) / 16), was = Math.floor((p.y + hh - 0.001) / 16);
    if (ty !== was) {
      for (let tx = x0; tx <= x1; tx++) {
        const t = tileAt(env, tx, ty);
        if (solidFor(t, p) || (t === T.ONEWAY && p.grav > 0 && p.drop === 0 && p.y + hh <= ty * 16 + 0.01)) {
          if (nudge && p.grav < 0 && tryNudge(p, env, ny, hh)) return 0;
          p.y = ty * 16 - hh;
          return 1;
        }
      }
    }
  } else {
    const ty = Math.floor((ny - hh) / 16), was = Math.floor((p.y - hh) / 16);
    if (ty !== was) {
      for (let tx = x0; tx <= x1; tx++) {
        if (solidFor(tileAt(env, tx, ty), p)) {
          if (nudge && p.grav > 0 && tryNudge(p, env, ny, hh)) return 0;
          p.y = (ty + 1) * 16 + hh;
          return -1;
        }
      }
    }
  }
  p.y = ny;
  return 0;
}

/** Corner correction: slip sideways around a corner we only just clipped with our head. */
function tryNudge(p: Player, env: Env, ny: number, hh: number): boolean {
  for (let k = 1; k <= 4; k++) {
    if (boxFree(env, p, p.x + k, ny, hh)) { p.x += k; p.y = ny; return true; }
    if (boxFree(env, p, p.x - k, ny, hh)) { p.x -= k; p.y = ny; return true; }
  }
  return false;
}

function approach(v: number, target: number, step: number): number {
  if (v < target) { v += step; return v > target ? target : v; }
  v -= step; return v < target ? target : v;
}

function refreshAir(p: Player): void {
  p.airj = (p.abil & M_SKYHOP) ? 1 : 0;
  p.dashOk = 1; p.blinkOk = 1; p.surgeOk = 1;
}

function tryStand(p: Player, env: Env): boolean {
  if (!p.crouch) return true;
  const ny = p.y - p.grav * (HH - CH);
  p.crouch = 0;
  if (boxFree(env, p, p.x, ny, HH)) { p.y = ny; return true; }
  p.crouch = 1;
  return false;
}

export function lineOfSight(env: Env, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = x1 - x0, dy = y1 - y0;
  const n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 4);
  for (let i = 1; i < n; i++) {
    const x = x0 + (dx * i) / n, y = y0 + (dy * i) / n;
    if (SOLID_T[tileAt(env, Math.floor(x / 16), Math.floor(y / 16))]) return false;
  }
  return true;
}

function pickAnchor(p: Player, env: Env, dx: number, dy: number): number {
  let best = -1, bestS = -1e9;
  const n = env.anchors.length >> 1;
  for (let i = 0; i < n; i++) {
    const ox = env.anchors[i * 2] - p.x, oy = env.anchors[i * 2 + 1] - p.y;
    const d2 = ox * ox + oy * oy;
    if (d2 > TETHER_R * TETHER_R || d2 < 196) continue;
    const d = Math.sqrt(d2);
    let s: number;
    if (dx !== 0 || dy !== 0) {
      const nn = dx !== 0 && dy !== 0 ? 0.7071 : 1;
      const dot = ((ox * dx + oy * dy) * nn) / d;
      if (dot < 0.3) continue;
      s = dot * 120 - d * 0.25;
    } else {
      if (ox * p.face < -10) continue;
      s = -d - (oy > 0 ? 40 : 0);
    }
    if (s > bestS && lineOfSight(env, p.x, p.y, env.anchors[i * 2], env.anchors[i * 2 + 1])) { bestS = s; best = i; }
  }
  return best;
}

/** 0 none, 1 spikes, 2 harmless mist */
export function inField(p: Player, env: Env): boolean {
  const f = env.fields;
  if (!f) return false;
  for (let i = 0; i < f.length; i += 4) if (p.x + HW > f[i] && p.x - HW < f[i + 2] && p.y + HH > f[i + 1] && p.y - HH < f[i + 3]) return true;
  return false;
}

function hazardTouch(p: Player, env: Env): number {
  let res = 0;
  const hh = (p.crouch ? CH : HH) - 1.5, hw = HW - 1.5;
  const x0 = Math.floor((p.x - hw) / 16), x1 = Math.floor((p.x + hw) / 16);
  const y0 = Math.floor((p.y - hh) / 16), y1 = Math.floor((p.y + hh) / 16);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    if (tx < 0 || ty < 0 || tx >= env.w || ty >= env.h) continue;
    const ht = env.t[ty * env.w + tx];
    if (ht !== T.SPIKE && ht !== T.MIST && ht !== T.RIFT) continue;
    // hazard tiles have a forgiving 3px inset
    const sx0 = tx * 16 + 3, sx1 = tx * 16 + 13, sy0 = ty * 16 + 3, sy1 = ty * 16 + 13;
    if (p.x + hw > sx0 && p.x - hw < sx1 && p.y + hh > sy0 && p.y - hh < sy1) {
      if (ht === T.SPIKE) return 1;
      if (ht === T.RIFT) res = 3; else if (res === 0) res = 2;
    }
  }
  return res;
}

function stepBurrow(p: Player, inp: number, dir: number, env: Env, ev: PEvent[] | null): void {
  let bx = dir, by = ((inp & IN.D) ? 1 : 0) - ((inp & IN.U) ? 1 : 0);
  if (p.bT > 0) { p.bT--; bx = p.bdx; by = p.bdy; }
  else if (bx !== 0 || by !== 0) { p.bdx = bx; p.bdy = by; }
  const n = bx !== 0 && by !== 0 ? 0.7071 : 1;
  p.vx = bx * n * BURROW_V; p.vy = by * n * BURROW_V;
  moveX(p, env, p.vx, false);
  moveY(p, env, p.vy, false);
  if (bx !== 0) p.face = bx;
  if (p.bT === 0 && !touchesTile(env, p, T.SOIL)) {
    p.burrow = 0; refreshAir(p); p.ground = 0; p.coy = 0; p.varj = 0; p.glideArm = 0;
    const nn = p.bdx !== 0 && p.bdy !== 0 ? 0.7071 : 1;
    p.vx = p.bdx * nn * RUN * 1.2;
    p.vy = p.bdy * nn * EMERGE_V;
    if (ev) ev.push({ k: 'emerge', x: p.x, y: p.y });
  }
}

export function stepPlayer(p: Player, inp: number, env: Env, ev: PEvent[] | null): void {
  const prev = p.prev; p.prev = inp;
  const pressed = inp & ~prev;
  let g = p.grav;
  let dir = ((inp & IN.R) ? 1 : 0) - ((inp & IN.L) ? 1 : 0);
  const ud = ((inp & IN.D) ? 1 : 0) - ((inp & IN.U) ? 1 : 0);
  const jumpHeld = (inp & IN.JUMP) !== 0;
  const jumpPressed = (pressed & IN.JUMP) !== 0;
  const ab = p.abil;
  const gs = env.grav, jm = gs < 1 ? 0.85 : 1;

  if (p.dashCd > 0) p.dashCd--;
  if (p.blinkCd > 0) p.blinkCd--;
  if (p.surgeCd > 0) p.surgeCd--;
  if (p.flipCd > 0) p.flipCd--;
  if (p.gCd > 0) p.gCd--;
  if (p.surgeT > 0) p.surgeT--;
  if (p.coilT > 0) p.coilT--;
  if (p.dashIF > 0) p.dashIF--;
  if (p.drop > 0) p.drop--;
  if (p.jbuf > 0) p.jbuf--;
  if (p.wallGrace > 0) p.wallGrace--;
  if (jumpPressed) p.jbuf = JBUF;
  p.hazard = 0; p.landed = 0;

  const ctile = tileAt(env, Math.floor(p.x / 16), Math.floor(p.y / 16));
  p.water = ctile === T.WATER ? 1 : 0;
  const grounded = inField(p, env);
  if (grounded && g < 0) {
    // a grounding field rights us at once
    p.grav = 1; g = 1; p.ground = 0; p.coy = 0; p.flipCd = 20; p.varj = 0; p.glide = 0; p.glideArm = 0;
    if (ev) ev.push({ k: 'unflip', x: p.x, y: p.y });
  }

  if (p.burrow) { stepBurrow(p, inp, dir, env, ev); return; }

  const canCtl = p.stun === 0 && p.recover === 0;
  if (p.stun > 0) p.stun--;
  if (p.recover > 0) p.recover--;
  if (!canCtl) dir = 0;

  // ---- tether pull ----
  if (p.gs) {
    const bit = slotBit(p, AB.TETHER);
    const dx = p.gx - p.x, dy = p.gy - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    p.gT++;
    let end = !(inp & bit) || d < 11 || p.gT > 80;
    const hop = jumpPressed;
    if (hop) end = true;
    if (!end) {
      p.vx = (dx / d) * TETHER_SPD; p.vy = (dy / d) * TETHER_SPD;
      const ox = p.x, oy = p.y;
      moveX(p, env, p.vx, true); moveY(p, env, p.vy, true);
      if (Math.abs(p.x - ox) + Math.abs(p.y - oy) < TETHER_SPD * 0.3) { if (++p.gStuck > 5) end = true; } else p.gStuck = 0;
      if (dx !== 0) p.face = dx > 0 ? 1 : -1;
    }
    if (end) {
      p.gs = 0; p.gCd = 12; p.vx *= 0.8; p.vy *= 0.8; refreshAir(p); p.varj = 0; p.glideArm = 0;
      if (hop) { p.vy = -DJ_V * 0.9 * jm * g; p.jbuf = 0; p.varj = 1; }
      if (ev) ev.push({ k: 'tetherEnd', x: p.x, y: p.y });
    }
    p.ground = 0; p.coy = 0; p.wall = 0;
    { const hz = hazardTouch(p, env); p.hazard = hz === 3 ? 1 : hz; }
    return;
  }

  const feetKey = g > 0 ? (inp & IN.D) !== 0 : (inp & IN.U) !== 0;
  const headKey = g > 0 ? (inp & IN.U) !== 0 : (inp & IN.D) !== 0;

  // ---- crouch / slide ----
  if (ab & M_SLIDE) {
    if (!p.crouch) {
      if (p.ground && feetKey && canCtl && p.dashT === 0 && !p.ram) {
        p.crouch = 1; p.y += g * (HH - CH);
        if (Math.abs(p.vx) > 60 * F) { p.slideT = SLIDE_T; p.face = p.vx > 0 ? 1 : -1; if (ev) ev.push({ k: 'slide', x: p.x, y: p.y }); }
      }
    } else if (p.slideT === 0 && (!feetKey || !p.ground)) {
      tryStand(p, env);
    }
  }

  // ---- ability triggers ----
  let blinkFromGround = 0;
  if ((ab & M_INVERT) && (pressed & slotBit(p, AB.INVERT)) && grounded) { if (ev) ev.push({ k: 'deny', x: p.x, y: p.y }); }
  else if ((ab & M_INVERT) && (pressed & slotBit(p, AB.INVERT)) && (p.ground || p.coy > 0) && p.flipCd === 0 && canCtl && !p.crouch) {
    p.grav = -g; g = p.grav; p.vy = 0; p.ground = 0; p.coy = 0; p.flipCd = 16; p.varj = 0; p.coil = 0; p.ram = 0;
    if (ev) ev.push({ k: 'flip', x: p.x, y: p.y });
  }
  if ((ab & M_DASH) && (pressed & slotBit(p, AB.DASH)) && p.dashCd === 0 && canCtl && (p.ground || p.dashOk) && p.slam === 0) {
    p.dashT = DASH_T; p.dashDir = dir !== 0 ? dir : p.face; p.face = p.dashDir; p.dashCd = DASH_CD; p.dashIF = DASH_IF;
    if (!p.ground) p.dashOk = 0;
    p.vy = 0; p.glide = 0; p.cling = 0; p.kickLock = 0; p.slideT = 0; p.varj = 0;
    if (ev) ev.push({ k: 'dash', x: p.x, y: p.y, a: p.dashDir });
  }
  if ((ab & M_BLINK) && (pressed & slotBit(p, AB.BLINK)) && p.blinkCd === 0 && canCtl && (p.ground || p.blinkOk) && p.slam === 0) {
    let bx = dir; const by = ud;
    if (bx === 0 && by === 0) bx = p.face;
    const n = bx !== 0 && by !== 0 ? 0.7071 : 1;
    const hh = p.crouch ? CH : HH;
    let best = 0;
    for (let d = 2; d <= BLINK_R; d += 2) {
      const cx = p.x + bx * n * d, cy = p.y + by * n * d;
      if (OPAQUE_T[tileAt(env, Math.floor(cx / 16), Math.floor(cy / 16))]) break;
      if (boxFree(env, p, cx, cy, hh)) best = d;
    }
    if (best >= 8) {
      const ox = p.x, oy = p.y;
      p.x += bx * n * best; p.y += by * n * best;
      if (!p.ground) p.blinkOk = 0;
      p.blinkCd = BLINK_CD; p.vy = 0; p.varj = 0; p.dashIF = 6; p.cling = 0; p.dashT = 0; p.kickLock = 0;
      if (by !== 0) p.blinkOk = 0;
      // a blink never carries a grounded state with it: no late jump from mid-air after teleporting off a ledge
      // (this frame's collision pass puts us straight back on the ground if there is floor under the new spot)
      if (p.ground) blinkFromGround = 1;
      p.ground = 0; p.coy = 0;
      if (bx !== 0) p.face = bx;
      if (ev) ev.push({ k: 'blink', x: ox, y: oy, a: p.x, b: p.y });
    }
  }
  if ((ab & M_SURGE) && (pressed & slotBit(p, AB.SURGE)) && p.surgeCd === 0 && canCtl && p.surgeOk && !p.crouch && !p.water) {
    p.surgeOk = 0; p.vy = -SURGE_V * jm * g; p.surgeT = SURGE_T; p.surgeCd = SURGE_CD;
    p.varj = 0; p.slam = 0; p.glide = 0; p.ground = 0; p.coy = 0; p.dashT = 0; p.cling = 0; p.glideArm = 0; p.kickLock = 0;
    if (ev) ev.push({ k: 'surge', x: p.x, y: p.y });
  }
  if (ab & M_RAM) {
    const bit = slotBit(p, AB.RAM);
    if (p.ram) {
      if (!(inp & bit) || !canCtl || p.crouch || dir === -p.face) p.ram = 0;
    } else if ((inp & bit) && p.ground && canCtl && !p.crouch && p.dashT === 0) {
      p.ram = 1; if (dir !== 0) p.face = dir;
      if (ev) ev.push({ k: 'ram', x: p.x, y: p.y });
    }
  }
  if ((ab & M_TETHER) && (pressed & slotBit(p, AB.TETHER)) && p.gCd === 0 && canCtl) {
    const a = pickAnchor(p, env, dir, ud);
    if (a >= 0) {
      tryStand(p, env);
      p.gs = 1; p.gx = env.anchors[a * 2]; p.gy = env.anchors[a * 2 + 1]; p.gT = 0; p.gStuck = 0;
      p.dashT = 0; p.slam = 0; p.glide = 0; p.cling = 0; p.ram = 0; p.slideT = 0; p.kickLock = 0;
      if (ev) ev.push({ k: 'tether', x: p.x, y: p.y, a: p.gx, b: p.gy });
    } else {
      p.gCd = 10;
      if (ev) ev.push({ k: 'tetherMiss', x: p.x, y: p.y, a: dir !== 0 || ud !== 0 ? dir : p.face, b: ud });
    }
  }
  // (DOWN crouches whoever can slide, a moment before this is reached: diving into the soil underfoot works from there too, if there is room to stand)
  if ((ab & M_BURROW) && (pressed & slotBit(p, AB.BURROW)) && canCtl) {
    const cy = p.crouch ? p.y - g * (HH - CH) : p.y;
    let bx = dir, by = ud;
    if (bx === 0 && by === 0) by = g;
    const sx = tileAt(env, Math.floor((p.x + bx * (HW + 4)) / 16), Math.floor(cy / 16));
    const sy = tileAt(env, Math.floor(p.x / 16), Math.floor((cy + by * (HH + 4)) / 16));
    if (((bx !== 0 && sx === T.SOIL) || (by !== 0 && sy === T.SOIL)) && tryStand(p, env)) {
      if (!(bx !== 0 && sx === T.SOIL)) bx = 0;
      if (!(by !== 0 && sy === T.SOIL)) by = 0;
      p.burrow = 1; p.bT = 9; p.bdx = bx; p.bdy = by;
      p.dashT = 0; p.slam = 0; p.glide = 0; p.cling = 0; p.ram = 0; p.ground = 0; p.coy = 0; p.slideT = 0;
      if (ev) ev.push({ k: 'burrow', x: p.x, y: p.y });
      stepBurrow(p, inp, dir, env, ev);
      return;
    }
  }
  if ((ab & M_PLUNGE) && jumpPressed && feetKey && !p.ground && p.coy === 0 && p.slam === 0 && !p.water && canCtl && !p.cling && p.dashT === 0) {
    p.slam = 1; p.slamT = SLAM_WIND; p.jbuf = 0; p.vx = 0; p.vy = 0; p.glide = 0; p.ram = 0; p.varj = 0; p.kickLock = 0;
    if (ev) ev.push({ k: 'slamStart', x: p.x, y: p.y });
  }

  // ---- horizontal ----
  if (p.dashT > 0) {
    p.vx = p.dashDir * DASH_V;
  } else if (p.slam) {
    p.vx = 0;
  } else if (p.kickLock > 0) {
    p.kickLock--;
  } else if (p.slideT > 0) {
    p.slideT--;
    p.vx = p.face * (CRAWL + ((SLIDE_V - CRAWL) * p.slideT) / SLIDE_T);
    // a slide's speed stays on the ground: off an edge it is an ordinary run, so sliding adds nothing to how far a jump or glide carries
    if (!p.ground) { p.slideT = 0; if (Math.abs(p.vx) > RUN) p.vx = p.face * RUN; }
  } else if (p.ram) {
    if (p.ground) p.vx = approach(p.vx, p.face * RAM_V, RAM_ACC);
  } else if (p.cling) {
    p.vx = 0;
  } else {
    let max = p.crouch ? CRAWL : RUN;
    if (p.water) max *= WATER_SLOW;
    if (p.glide) max *= 1.2;
    let target = dir * max;
    if (!p.water) {
      if (!p.ground) target += env.wind * F;
      else if (dir !== 0) target += env.wind * F * 0.4;
    }
    if (dir !== 0 && Math.abs(p.vx) > Math.abs(target) && (p.vx > 0) === (dir > 0)) {
      p.vx = approach(p.vx, target, p.ground ? GDEC * 0.5 : ADEC * 0.45);
    } else {
      p.vx = approach(p.vx, target, p.ground ? (dir !== 0 ? GACC : GDEC) : (dir !== 0 ? AACC : ADEC));
    }
    if (dir !== 0) p.face = dir;
  }

  // ---- jumping ----
  if (p.jbuf > 0 && canCtl && p.slam === 0) {
    if (p.water) {
      const surface = tileAt(env, Math.floor(p.x / 16), Math.floor((p.y - g * 13) / 16)) !== T.WATER;
      p.vy = -(surface ? JUMP_V * 0.95 : SWIM_V) * g; p.jbuf = 0; p.varj = 0; p.glideArm = 0;
      if (ev) ev.push({ k: 'swim', x: p.x, y: p.y });
    } else if (p.ground || p.coy > 0) {
      const coiled = (ab & M_COIL) !== 0 && p.coil >= COIL_T && feetKey;
      const under = tileAt(env, Math.floor(p.x / 16), Math.floor((p.y + g * ((p.crouch ? CH : HH) + 1)) / 16));
      if (feetKey && under === T.ONEWAY && !coiled && g > 0 && p.ground) {
        p.drop = 10; p.jbuf = 0; p.ground = 0; p.coy = 0;
      } else if (tryStand(p, env)) {
        p.vy = -(coiled ? COIL_V : JUMP_V) * jm * g; p.varj = 1; p.ground = 0; p.coy = 0; p.jbuf = 0; p.coil = 0;
        if (p.slideT > 0 && Math.abs(p.vx) > RUN) p.vx = Math.sign(p.vx) * RUN; // (a jump out of a slide leaves at running speed)
        p.dashT = 0; p.slideT = 0; p.glideArm = 0;
        if (coiled) p.coilT = 18;
        if (ev) ev.push({ k: coiled ? 'coilJump' : 'jump', x: p.x, y: p.y });
      }
    } else if ((ab & (M_WALLKICK | M_CLAWS)) && (p.wall !== 0 || p.wallGrace > 0) && ((ab & M_CLAWS) || (p.wall !== 0 ? p.wall : p.wallGraceDir) !== p.lastKick)) {
      const w = p.wall !== 0 ? p.wall : p.wallGraceDir;
      p.vy = -KICK_VY * jm * g; p.vx = -w * KICK_VX; p.kickLock = KICK_LOCK; p.lastKick = w; p.varj = 1; p.jbuf = 0;
      p.cling = 0; p.face = -w; p.glideArm = 0; p.wallGrace = 0; p.dashT = 0; p.wall = 0;
      if (ev) ev.push({ k: 'kick', x: p.x + w * HW, y: p.y });
    } else if ((ab & M_SKYHOP) && p.airj > 0) {
      p.airj--; p.vy = -DJ_V * jm * g; p.varj = 1; p.jbuf = 0; p.glideArm = 1; p.dashT = 0;
      if (ev) ev.push({ k: 'skyhop', x: p.x, y: p.y });
    }
  }
  if (jumpPressed && !p.ground && p.coy === 0 && p.jbuf > 0) p.glideArm = 1; // an unspent press in the air arms the glide
  if (p.varj) {
    if (p.vy * g >= 0) p.varj = 0;
    else if (!jumpHeld) { p.vy *= 0.45; p.varj = 0; }
  }
  if ((ab & M_COIL) && p.ground && feetKey && canCtl && p.slideT === 0 && Math.abs(p.vx) < 25 * F) {
    if (p.coil < COIL_T + 30) p.coil++;
    if (p.coil === COIL_T && ev) ev.push({ k: 'coilReady', x: p.x, y: p.y });
  } else p.coil = 0;

  // ---- vertical ----
  if (p.dashT > 0) {
    p.vy = 0;
  } else if (p.slam === 1) {
    p.vy = 0;
    if (--p.slamT <= 0) p.slam = 2;
  } else if (p.slam === 2) {
    p.vy = SLAM_V * g;
  } else if ((ab & M_CLAWS) && !p.ground && p.wall !== 0 && p.kickLock === 0 && !p.water && (dir === p.wall || p.cling) && dir !== -p.wall && p.vy * g > -2.2) {
    if (!p.cling) { p.cling = 1; refreshAir(p); p.varj = 0; if (ev) ev.push({ k: 'cling', x: p.x, y: p.y }); }
    p.vy = (headKey ? -CLIMB : feetKey ? CLIMB : 0) * g;
    p.vx = 0; p.glide = 0;
  } else {
    if (p.cling) {
      p.cling = 0;
      if (headKey && p.wall === 0 && p.wallGrace > 0 && canCtl) { p.vy = -MANTLE * g; p.vx = p.wallGraceDir * RUN; p.kickLock = 4; }
    }
    let ga = p.vy * g < 0 && jumpHeld && p.varj ? GUP : GDOWN;
    if (jumpHeld && Math.abs(p.vy) < HANG_V) ga *= 0.55;
    ga *= gs;
    if (p.water) ga *= WATER_GRAV;
    p.vy += ga * g;
    let maxFall = MAXFALL;
    p.glide = 0;
    const inUp = ctile === T.UPDRAFT && g > 0;
    if ((ab & M_DRIFT) && jumpHeld && p.glideArm && (p.vy * g > 0 || inUp) && !p.water && !p.ground) { p.glide = 1; maxFall = GLIDE_FALL; }
    if (p.glide && inUp) p.vy = approach(p.vy, -UPDRAFT_V, UPDRAFT_ACC);
    if ((ab & M_WALLKICK) && !(ab & M_CLAWS) && !p.ground && p.wall !== 0 && dir === p.wall && p.wall !== p.lastKick && maxFall > WSLIDE) maxFall = WSLIDE;
    if (p.water) maxFall = WATER_FALL;
    if (p.vy * g > maxFall) {
      const over = p.vy * g - 0.9;
      p.vy = (over > maxFall ? over : maxFall) * g;
    }
  }

  // ---- move ----
  const wasGround = p.ground || blinkFromGround; // (a blink along the floor is not a landing)
  const vxBefore = p.vx;
  const hx = moveX(p, env, p.vx + p.belt * BELT_V, !p.ground || p.dashT > 0);
  if (hx !== 0) {
    if (p.ram && Math.abs(vxBefore) >= RAM_BONK) {
      p.ram = 0; p.vx = -hx * 90 * F; p.vy = -120 * F * g; p.stun = 14; p.ground = 0; p.coy = 0;
      if (ev) ev.push({ k: 'bonk', x: p.x + hx * HW, y: p.y });
    } else p.vx = 0;
    p.dashT = 0;
  }
  p.fallV = p.vy * g;
  let hy: number;
  if (p.vy === 0 && (p.dashT > 0 || p.cling)) {
    // ground probe while moving flat
    hy = moveY(p, env, g * 0.5, false);
    if (hy === 0) p.y -= g * 0.5;
  } else {
    hy = moveY(p, env, p.vy, true);
  }
  if (hy !== 0) {
    if (hy === g) {
      p.ground = 1; p.vy = 0;
    } else { p.vy = 0; p.varj = 0; p.ground = 0; if (p.surgeT > 0) p.surgeT = 0; }
  } else p.ground = 0;

  if (p.ground) {
    const hh = p.crouch ? CH : HH;
    const under = tileAt(env, Math.floor(p.x / 16), Math.floor((p.y + g * (hh + 1)) / 16));
    if (!wasGround) {
      p.landed = 1;
      if (p.slam === 2) { p.recover = SLAM_REC; if (ev) ev.push({ k: 'slamLand', x: p.x, y: p.y + g * hh }); }
      else if (ev) ev.push({ k: 'land', x: p.x, y: p.y + g * hh, a: p.fallV });
    }
    p.slam = 0; p.coy = COYOTE; refreshAir(p); p.lastKick = 0; p.glideArm = 0; p.glide = 0; p.cling = 0; p.kickLock = 0;
    p.belt = under === T.BELT_L ? -1 : under === T.BELT_R ? 1 : 0;
    if (under === T.BOUNCE) {
      p.vy = -(jumpHeld ? BOUNCE_HI : BOUNCE_LO) * jm * g; p.ground = 0; p.coy = 0; p.varj = 0; p.jbuf = 0; p.belt = 0;
      if (ev) ev.push({ k: 'bounce', x: p.x, y: p.y + g * hh });
    }
  } else {
    if (p.coy > 0) p.coy--;
    p.belt = 0;
    if (p.crouch && p.slideT === 0) tryStand(p, env);
  }

  if (p.dashT > 0 && --p.dashT === 0) p.vx = p.dashDir * RUN;

  // ---- wall contact ----
  p.wall = 0;
  if (!p.ground && (ab & (M_WALLKICK | M_CLAWS))) {
    const ty = Math.floor(p.y / 16);
    if (GRIP_T[tileAt(env, Math.floor((p.x + HW + 1.5) / 16), ty)]) p.wall = 1;
    else if (GRIP_T[tileAt(env, Math.floor((p.x - HW - 1.5) / 16), ty)]) p.wall = -1;
    if (p.wall !== 0) {
      p.wallGrace = 6; p.wallGraceDir = p.wall;
      if (p.wall === -p.lastKick) p.lastKick = 0;
    }
  }

  // ---- hazards ----
  const hz = hazardTouch(p, env);
  if (hz === 2) p.hazard = 2;
  else if (hz === 3) p.hazard = 1;
  else if (hz === 1) {
    if (p.slam === 2) {
      p.slam = 0; p.vy = -SPIKE_BOUNCE * jm * g; p.varj = 0; p.glideArm = 0;
      if (ev) ev.push({ k: 'pogo', x: p.x, y: p.y + g * HH });
    } else p.hazard = 1;
  }
}

/** True if the player is in a calm, standing state (used for safe-ground tracking and bot planning). */
export function isSettled(p: Player): boolean {
  return p.ground === 1 && p.dashT === 0 && p.slam === 0 && p.stun === 0 && p.recover === 0 && !p.burrow && !p.gs && !p.ram && p.slideT === 0;
}
