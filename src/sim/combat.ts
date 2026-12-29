// Fighting: the player's shots, enemies built from parts, bosses, and everything they throw.
// Deterministic and browser-free like the rest of the sim.
import { T, SOLID_T, SHOTBLOCK_T, OPAQUE_T, IN, AB } from '../core/consts';
import { Env, Player, HW, HH, CH, tileAt, BELT_V, BOUNCE_LO, WATER_FALL, WATER_GRAV, WATER_SLOW } from './player';
import { Gun, SF } from './arms';
import { FoeType, BossDef, MOVE, ATK, TRIG, DEF, CHASSIS, SWEEP, ARMOR, SweepDef } from './foes';
import type { Run } from './run';
import { hurtPlayer, lockTiles } from './run';

export interface Shot {
  x: number; y: number; vx: number; vy: number; r: number; dmg: number; life: number; t: number;
  kind: number; flags: number; grav: number; bounce: number; pierce: number; phase: number; homing: number;
  blast: number; blastDmg: number; split: number; chill: number; kb: number; stuck: number; gen: number;
  hitA: number; hitB: number; hitT: number;
}
export interface Mount { kind: number; ox: number; oy: number; tx: number; ty: number; on: number; st: number; t: number; cd: number; ax: number; ay: number; show: number; }
export interface Foe {
  id: number; type: number; x: number; y: number; vx: number; vy: number; hw: number; hh: number;
  hp: number; maxHp: number; face: number; up: number; ground: number;
  ms: number; mt: number; m: Mount[];
  awake: number; chill: number; hurt: number; hurtFlag: number; ward: number; wardT: number; open: number;
  spawn: number; arrive: number; /* frames until a wave's enemy is really there: seen, but it neither acts nor hurts */ small: number; hx0: number; hx1: number; homeX: number; homeY: number; hitCd: number;
  boss: number; phase: number; trans: number; armor: number; seq: number; gapT: number; sealed: number; dir: number; tgt: number; stagger: number;
}
/** Things that hurt but are not bullets: beams, sweeping walls, live floors, shock waves, landing markers. */
export interface Haz { k: number; x: number; y: number; x2: number; y2: number; w: number; t: number; warn: number; live: number; vx: number; own: number; a: number; b: number; }
export const HZ = { BEAM: 0, WALL: 1, FLOOR: 2, MARK: 3, WAVE: 4 } as const;
export interface Drop { x: number; y: number; vy: number; kind: number; t: number; }

export interface Fight { state: number; wave: number; t: number; floorY: number; ceilY: number; x0: number; x1: number; saved: number[]; }

const MAX_PS = 140, MAX_ES = 220;

// ---- small helpers ----
export function rnd(run: Run): number {
  let t = (run.rs = (run.rs + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function blockAt(env: Env, x: number, y: number): boolean {
  const tx = Math.floor(x / 16), ty = Math.floor(y / 16);
  if (tx < 0 || ty < 0 || tx >= env.w || ty >= env.h) return true;
  return SHOTBLOCK_T[env.t[ty * env.w + tx]] === 1;
}
function solidAt(env: Env, x: number, y: number): boolean { return SOLID_T[tileAt(env, Math.floor(x / 16), Math.floor(y / 16))] === 1; }
function floorAt(env: Env, x: number, y: number, up: number): boolean {
  const t = tileAt(env, Math.floor(x / 16), Math.floor(y / 16));
  return SOLID_T[t] === 1 || (up > 0 && t === T.ONEWAY);
}
/** Is there anything solid in this box? The edge of the room counts: enemies do not leave through its doors. */
function boxSolid(env: Env, x: number, y: number, hw: number, hh: number): boolean {
  const x0 = Math.floor((x - hw) / 16), x1 = Math.floor((x + hw - 0.01) / 16), y0 = Math.floor((y - hh) / 16), y1 = Math.floor((y + hh - 0.01) / 16);
  if (x0 < 0 || y0 < 0 || x1 >= env.w || y1 >= env.h) return true;
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (SOLID_T[tileAt(env, tx, ty)]) return true;
  return false;
}
export function los(env: Env, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy), n = Math.ceil(d / 8);
  for (let i = 1; i < n; i++) {
    const x = x0 + (dx * i) / n, y = y0 + (dy * i) / n;
    const tx = Math.floor(x / 16), ty = Math.floor(y / 16);
    if (tx < 0 || ty < 0 || tx >= env.w || ty >= env.h) return false;
    if (OPAQUE_T[env.t[ty * env.w + tx]]) return false;
  }
  return true;
}
function rayEnd(env: Env, x: number, y: number, ax: number, ay: number, max: number): number {
  let d = 0;
  while (d < max) { d += 6; if (blockAt(env, x + ax * d, y + ay * d)) return d - 3; }
  return max;
}
const php = (p: Player) => (p.crouch ? CH : HH);

/** What moves the thing whose edge is at (x, y): -1 or 1 on a belt, else 0. */
function beltAt(env: Env, x: number, y: number): number {
  const t = tileAt(env, Math.floor(x / 16), Math.floor(y / 16));
  return t === T.BELT_L ? -1 : t === T.BELT_R ? 1 : 0;
}

// ---- spawning ----
/** The stretch of floor (or ceiling) a walking enemy keeps to: as far as it runs level, 200 px at most, inside the room. */
function setHome(env: Env, f: Foe): void {
  let a = f.x, b = f.x;
  const fy = f.y + f.up * (f.hh + 3);
  while (a > f.x - 200 && a > 16 && floorAt(env, a - 8, fy, f.up) && !solidAt(env, a - 8, f.y)) a -= 8;
  while (b < f.x + 200 && b < env.w * 16 - 16 && floorAt(env, b + 8, fy, f.up) && !solidAt(env, b + 8, f.y)) b += 8;
  f.hx0 = a - 2; f.hx1 = b + 2;
}
export function spawnFoe(run: Run, typeId: number, x: number, y: number, up: number, spawn: number, small = 0): Foe {
  const ft = run.world.bestiary[typeId];
  const sc = small ? 0.65 : 1;
  const f: Foe = {
    id: run.foeId++, type: typeId, x, y, vx: 0, vy: 0, hw: Math.max(4, Math.round(ft.hw * sc)), hh: Math.max(4, Math.round(ft.hh * sc)),
    hp: small ? Math.max(2, Math.round(ft.hp * 0.4)) : ft.hp, maxHp: 0, face: rnd(run) < 0.5 ? -1 : 1, up, ground: 0,
    ms: 0, mt: 30 + Math.floor(rnd(run) * 50), m: [],
    awake: 0, chill: 0, hurt: 0, hurtFlag: 0, ward: 0, wardT: 0, open: 0, spawn, arrive: 0, small, hx0: 0, hx1: 0, homeX: x, homeY: y, hitCd: 0,
    boss: ft.boss, phase: 0, trans: 0, armor: 0, seq: 0, gapT: 90, sealed: 0, dir: 1, tgt: x, stagger: 0,
  };
  f.maxHp = f.hp;
  if (ft.def === DEF.WARD && !small) f.ward = Math.ceil(f.maxHp * 0.35);
  const env = run.env;
  // home range: the stretch of floor it stands on
  if (ft.move === MOVE.CRAWL || ft.move === MOVE.CEIL || ft.move === MOVE.HOP) setHome(env, f);
  else { f.hx0 = x - 160; f.hx1 = x + 160; }
  if (ft.boss >= 0) {
    const bd = run.world.bosses[ft.boss];
    f.hw = bd.hw; f.hh = bd.hh; f.hp = f.maxHp = bd.hp;
    const ph = bd.phases[0];
    for (let i = 0; i < bd.mounts.length; i++) {
      const on = (ph.on >> i) & 1;
      f.m.push({ kind: bd.mounts[i].kind, ox: ph.pos[i * 2], oy: ph.pos[i * 2 + 1], tx: ph.pos[i * 2], ty: ph.pos[i * 2 + 1], on, st: 0, t: 0, cd: 0, ax: 0, ay: 1, show: on });
    }
    f.armor = bd.armor ? 1 : 0;
    f.sealed = bd.final && run.cores < run.world.coresNeeded ? 1 : 0;
    f.face = -1; f.dir = -1;
  } else {
    f.m.push({ kind: ft.atk, ox: 0, oy: 0, tx: 0, ty: 0, on: 1, st: 0, t: 0, cd: 40 + Math.floor(rnd(run) * 60), ax: f.face, ay: 0, show: 1 });
  }
  run.foes.push(f);
  return f;
}

export function enterCombat(run: Run): void {
  const r = run.room;
  run.foes.length = 0; run.ps.length = 0; run.es.length = 0; run.hz.length = 0; run.drops.length = 0; run.beams.length = 0;
  run.burstN = 0; run.echoQ.length = 0;
  const cleared = run.cleared.has(r.id);
  let floorY = r.h * 16 - 32, ceilY = 32;
  if (r.arena) {
    // flat rooms: floor and ceiling from the terrain profile at the middle
    const mid = r.w >> 1;
    floorY = r.ground[mid] * 16; ceilY = r.ceil[mid] * 16;
    if (!(floorY > 0)) floorY = r.h * 16 - 32;
    if (!(ceilY > 0) || ceilY > floorY - 96) ceilY = 16;
  }
  run.fight = { state: r.arena && !cleared ? 1 : 0, wave: 0, t: 0, floorY, ceilY, x0: 24, x1: r.w * 16 - 24, saved: [] };
  if (cleared) return;
  for (let i = 0; i < r.spawns.length; i++) {
    const s = r.spawns[i];
    if (s.wave > 0) continue; // arena waves arrive once the doors lock
    if (run.killed.has(r.id * 64 + i)) continue;
    spawnFoe(run, s.enemy, s.x, s.y, s.up, i);
  }
}

// ---- damage ----
function event(run: Run, k: string, x: number, y: number, a?: number, b?: number): void { run.events.push({ k, x, y, a, b }); }

/** src: 0 shot, 1 blast, 2 body blow from above (Plunge), 3 body blow from the side (Ram), 4 other body blow. dx: direction the blow travels. */
export function damageFoe(run: Run, f: Foe, dmg: number, dx: number, src: number, chill = 0, kb = 0, dy = 0): number {
  const ft = run.world.bestiary[f.type];
  if (f.hp <= 0) return 0;
  if (f.boss >= 0) {
    if (f.sealed || f.trans > 0 || run.fight.state === 1) { event(run, 'tink', f.x, f.y); return 0; }
    if (f.armor) {
      const bd = run.world.bosses[f.boss];
      if ((bd.armor === ARMOR.CAP && src === 2) || (bd.armor === ARMOR.FLANK && src === 3)) {
        f.armor = 0; f.stagger = 150; f.hurt = 12;
        for (const m of f.m) { m.st = 0; m.t = 0; }
        clearHaz(run, f.id);
        event(run, 'armorBreak', f.x, f.y, bd.armor);
        return 1;
      }
      event(run, 'tink', f.x, f.y, 1); return 0;
    }
  } else {
    // a plate stops level shots from the front: go round it, over it, or come in at an angle
    if (ft.def === DEF.PLATE && !f.small && src === 0 && dx !== 0 && Math.sign(dx) === -f.face && Math.abs(dx) > Math.abs(dy) * 1.2) { event(run, 'tink', f.x + f.face * f.hw, f.y); return 0; }
    if (ft.def === DEF.SHELL && !f.small && !f.open && src !== 2) { event(run, 'tink', f.x, f.y); return 0; }
    if (f.ward > 0) {
      f.ward -= dmg; f.wardT = 200; event(run, 'wardHit', f.x, f.y); run.stats.dealt += dmg; f.awake = 1;
      if (f.ward <= 0) { f.ward = 0; event(run, 'wardBreak', f.x, f.y); }
      return 1;
    }
    f.wardT = 200;
  }
  f.hp -= dmg; f.hurt = 8; f.hurtFlag = 1; f.awake = 1;
  run.stats.dealt += dmg;
  if (chill > 0) f.chill = Math.max(f.chill, f.boss >= 0 ? chill >> 1 : chill);
  if (kb > 0 && f.boss < 0 && ft.move !== MOVE.ANCHOR) { f.vx += Math.sign(dx) * kb; if ((ft.move === MOVE.FLOAT || ft.move === MOVE.DART) && !boxSolid(run.env, f.x + Math.sign(dx) * kb, f.y, f.hw, f.hh)) f.x += Math.sign(dx) * kb; } // (never into a wall: it could not get out again, nor be hit there)
  event(run, 'foeHit', f.x, f.y, dmg);
  if (f.hp <= 0) killFoe(run, f);
  return 1;
}

function clearHaz(run: Run, own: number): void {
  for (let i = run.hz.length - 1; i >= 0; i--) if (run.hz[i].own === own) run.hz.splice(i, 1);
}

function killFoe(run: Run, f: Foe): void {
  const ft = run.world.bestiary[f.type];
  f.hp = 0;
  clearHaz(run, f.id);
  run.stats.kills++;
  if (f.spawn >= 0 && !run.ghost) run.killed.add(run.roomId * 64 + f.spawn); // a look-ahead copy shares these sets with the real run: it may read them, never write
  event(run, f.boss >= 0 ? 'bossDie' : 'foeDie', f.x, f.y, f.type, f.hw);
  if (f.boss >= 0) {
    run.es.length = 0; run.hz.length = 0;
    if (run.world.bosses[f.boss].final) run.winT = 200;
    return;
  }
  if (ft.def === DEF.SPLIT && !f.small) {
    for (const s of [-1, 1]) { const c = spawnFoe(run, f.type, boxSolid(run.env, f.x + s * 6, f.y, f.hw * 0.65 + 1, f.hh * 0.65) ? f.x : f.x + s * 6, f.y, f.up, -1, 1); c.vx = s * 1.2; c.vy = -2 * f.up; c.awake = 1; c.hx0 = f.hx0; c.hx1 = f.hx1; c.homeX = f.homeX; c.homeY = f.homeY; }
  }
  const p = run.player;
  if (p.hp < p.maxHp && rnd(run) < (p.hp <= 2 ? 0.3 : 0.1)) run.drops.push({ x: f.x, y: f.y, vy: -2, kind: 0, t: 0 });
}

function blast(run: Run, x: number, y: number, r: number, dmg: number, own: number, chill: number): void {
  event(run, 'blast', x, y, r, own);
  if (own === 0) {
    for (const f of run.foes) {
      if (f.hp <= 0) continue;
      const dx = Math.max(Math.abs(f.x - x) - f.hw, 0), dy = Math.max(Math.abs(f.y - y) - f.hh, 0);
      if (dx * dx + dy * dy <= r * r) damageFoe(run, f, dmg, f.x - x, 1, chill, 1);
    }
  } else {
    const p = run.player;
    const dx = Math.max(Math.abs(p.x - x) - HW, 0), dy = Math.max(Math.abs(p.y - y) - php(p), 0);
    if (dx * dx + dy * dy <= r * r) hurtPlayer(run, 1, x, false);
  }
}

// ---- the player's weapon ----
function mkShot(g: Gun, x: number, y: number, ax: number, ay: number): Shot {
  return {
    x, y, vx: ax * g.speed, vy: ay * g.speed, r: g.r, dmg: g.dmg, life: g.life, t: 0, kind: g.kind, flags: g.flags, grav: g.grav, bounce: g.bounce, pierce: g.pierce,
    phase: g.phase, homing: g.homing, blast: g.blast, blastDmg: g.blastDmg, split: g.split, chill: g.chill, kb: g.kb, stuck: 0, gen: 0, hitA: -1, hitB: -1, hitT: 0,
  };
}

function volley(run: Run, x: number, y: number, ax: number, ay: number, scale: number): void {
  const g = run.gun;
  const lob = (g.flags & SF.LOB) !== 0;
  for (let tw = 0; tw <= g.twin; tw++) {
    const off = g.twin ? (tw === 0 ? -3.5 : 3.5) : 0;
    for (let i = 0; i < g.n; i++) {
      if (run.ps.length >= MAX_PS) return;
      let a = Math.atan2(ay, ax);
      if (g.n > 1) a += (i / (g.n - 1) - 0.5) * g.spread + (rnd(run) - 0.5) * 0.06;
      if (lob && ay === 0) a -= ax * 0.6; // thrown up and forward
      const dx = Math.cos(a), dy = Math.sin(a);
      const s = mkShot(g, x - dy * off, y + dx * off, dx, dy);
      s.dmg *= scale;
      if (g.flags & SF.STICK) { let live = 0; for (const q of run.ps) if (q.flags & SF.STICK) live++; if (live >= 5) { for (const q of run.ps) if (q.flags & SF.STICK) { q.life = 1; break; } } }
      run.ps.push(s);
    }
  }
}

export function aimOf(p: Player, inp: number): [number, number] {
  const l = (inp & IN.L) !== 0, r = (inp & IN.R) !== 0, u = (inp & IN.U) !== 0, d = (inp & IN.D) !== 0;
  let ax = p.face, ay = 0;
  // (never into the surface underfoot: that is the floor, or for an inverted player the ceiling, who aims DOWN into the room from there)
  if (u && !(p.ground && p.grav < 0)) { ay = -1; ax = l ? -1 : r ? 1 : 0; }
  else if (d && !(p.ground && p.grav > 0) && !p.cling) { ay = 1; ax = l ? -1 : r ? 1 : 0; }
  if (ax !== 0 && ay !== 0) { ax *= 0.7071; ay *= 0.7071; }
  return [ax, ay];
}

function traceBeam(run: Run, x: number, y: number, ax: number, ay: number, len: number, dmg: number, tick: boolean, gen: number): void {
  const g = run.gun, env = run.env;
  let vx = ax * g.speed, vy = ay * g.speed, bounce = g.bounce, pierce = g.pierce, lastHit = -1;
  const pts = [x, y];
  let ended = false;
  for (let i = 0; i < len && !ended; i++) {
    if (g.homing > 0) steer(run, x, y, vx, vy, g.homing * 1.6, STEER);
    if (g.homing > 0) { vx = STEER[0]; vy = STEER[1]; }
    vy += g.grav * 2.2;
    let nx = x + vx, ny = y + vy;
    if (!g.phase && blockAt(env, nx, ny)) {
      if (bounce > 0) {
        bounce--;
        const hx = blockAt(env, nx, y), hy = blockAt(env, x, ny);
        if (hx || !hy) vx = -vx; if (hy || !hx) vy = -vy;
        nx = x; ny = y; pts.push(x, y);
      } else { ended = true; }
    } else if (nx < -8 || ny < -8 || nx > env.w * 16 + 8 || ny > env.h * 16 + 8) ended = true;
    if (!ended) { x = nx; y = ny; if (g.homing > 0 || g.grav > 0) pts.push(x, y); }
    for (const f of run.foes) {
      if (f.hp <= 0 || f.id === lastHit) continue;
      if (Math.abs(f.x - x) < f.hw + g.r + 3 && Math.abs(f.y - y) < f.hh + g.r + 3) {
        lastHit = f.id;
        if (tick) damageFoe(run, f, dmg, vx, 0, g.chill, g.kb * 0.2, vy);
        if (pierce > 0) pierce--; else { ended = true; break; }
      }
    }
  }
  pts.push(x, y);
  run.beams.push(pts);
  if (tick && g.blast > 0) blast(run, x, y, g.blast * 0.8, dmg * g.blastDmg * 1.5, 0, g.chill);
  if (g.split > 0 && gen === 0) {
    const a = Math.atan2(vy, vx);
    for (const da of [-0.6, 0.6]) traceBeam(run, x - vx * 0.5, y - vy * 0.5, Math.cos(a + Math.PI + da * 2.2), Math.sin(a + Math.PI + da * 2.2), Math.ceil(len * 0.45), dmg * 0.5, tick, 1);
  }
}

const STEER = [0, 0];
function steer(run: Run, x: number, y: number, vx: number, vy: number, rate: number, out: number[]): void {
  let best: Foe | null = null, bd = 150 * 150;
  for (const f of run.foes) {
    if (f.hp <= 0 || f.sealed) continue;
    const d = (f.x - x) * (f.x - x) + (f.y - y) * (f.y - y);
    if (d < bd) { bd = d; best = f; }
  }
  out[0] = vx; out[1] = vy;
  if (!best) return;
  const sp = Math.hypot(vx, vy);
  if (sp < 0.01) return;
  const want = Math.atan2(best.y - y, best.x - x), cur = Math.atan2(vy, vx);
  let d = want - cur;
  while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
  const a = cur + Math.max(-rate, Math.min(rate, d));
  out[0] = Math.cos(a) * sp; out[1] = Math.sin(a) * sp;
}

export function fireStep(run: Run, inp: number): void {
  const p = run.player, g = run.gun;
  run.beams.length = 0;
  if (p.fireCd > 0) p.fireCd--;
  const can = !p.burrow && p.stun === 0 && p.slam === 0 && !run.over;
  const [ax, ay] = aimOf(p, inp);
  p.aimX = ax; p.aimY = ay;
  const mx = p.x + ax * 7, my = p.y - (p.crouch ? -1 : 2) * p.grav + ay * 8;
  const beam = (g.flags & SF.BEAM) !== 0;
  // delayed repeats
  for (let i = run.echoQ.length - 5; i >= 0; i -= 5) {
    if (--run.echoQ[i] > 0) continue;
    if (beam) traceBeam(run, run.echoQ[i + 1], run.echoQ[i + 2], run.echoQ[i + 3], run.echoQ[i + 4], g.life, g.dmg * 0.5, run.frame % g.cd === 0, 0);
    else { volley(run, run.echoQ[i + 1], run.echoQ[i + 2], run.echoQ[i + 3], run.echoQ[i + 4], 0.5); event(run, 'shoot', run.echoQ[i + 1], run.echoQ[i + 2], g.weapon, 1); }
    run.echoQ.splice(i, 5);
  }
  if (run.burstN > 0 && can && --run.burstT <= 0) {
    run.burstN--; run.burstT = 4;
    volley(run, mx, my, run.burstAx, run.burstAy, 1); event(run, 'shoot', mx, my, g.weapon);
  }
  if (!(inp & IN.FIRE) || !can) return;
  if (beam) {
    const tick = run.frame % g.cd === 0;
    const perp = g.twin ? 3 : 0;
    for (let tw = 0; tw <= g.twin; tw++) {
      const o = g.twin ? (tw ? perp : -perp) : 0;
      traceBeam(run, mx - ay * o, my + ax * o, ax, ay, g.life, g.dmg, tick, 0);
    }
    if (g.echo) run.echoQ.push(16, mx, my, ax, ay);
    if (tick) { event(run, 'beam', mx, my, g.weapon); run.stats.shots++; }
    if (g.recoil > 0.1 && !p.ground) { p.vx -= ax * g.recoil * 0.25; p.vy -= ay * g.recoil * 0.25; }
    return;
  }
  if (p.fireCd > 0 || run.burstN > 0) return;
  p.fireCd = g.cd;
  volley(run, mx, my, ax, ay, 1);
  run.stats.shots++;
  event(run, 'shoot', mx, my, g.weapon);
  if (g.burst) { run.burstN = g.burst; run.burstT = 4; run.burstAx = ax; run.burstAy = ay; }
  if (g.echo) run.echoQ.push(18, mx, my, ax, ay);
  if (g.recoil > 0) {
    if (p.ground) { if (ay === 0) p.vx -= ax * g.recoil * 0.6; }
    else { p.vx -= ax * g.recoil; p.vy -= ay * g.recoil * 1.1; }
  }
}

function endShot(run: Run, s: Shot, own: number): void {
  if (s.blast > 0) blast(run, s.x, s.y, s.blast, own === 0 ? s.dmg * s.blastDmg : 1, own, s.chill);
  else if (own === 0) event(run, 'spark', s.x, s.y, s.kind);
  if (own === 0 && s.split > 0 && s.gen === 0 && run.ps.length < MAX_PS - 2) {
    const a = Math.atan2(s.vy, s.vx) + (s.stuck || (s.vx === 0 && s.vy === 0) ? -Math.PI / 2 : Math.PI);
    const sp = Math.max(2.5, Math.hypot(s.vx, s.vy) * 0.8);
    for (const da of [-0.75, 0.75]) {
      const c: Shot = { ...s, vx: Math.cos(a + da) * sp, vy: Math.sin(a + da) * sp, dmg: s.dmg * 0.5, r: Math.max(1.5, s.r * 0.75), life: Math.max(14, Math.round(run.gun.life * 0.5)), t: 0, gen: 1, split: 0, stuck: 0, hitA: s.hitA, hitB: -1, hitT: 8, blast: s.blast * 0.7, flags: s.flags & ~(SF.STICK | SF.RETURN | SF.MELEE) };
      if (c.flags & SF.PROX) { c.flags &= ~SF.PROX; c.life = 40; }
      run.ps.push(c);
    }
  }
}

function stepPlayerShots(run: Run): void {
  const env = run.env, p = run.player, ps = run.ps;
  for (let i = ps.length - 1; i >= 0; i--) {
    const s = ps[i];
    s.t++; s.life--;
    if (s.hitT > 0 && --s.hitT === 0) { s.hitA = -1; s.hitB = -1; }
    let dead = s.life <= 0;
    if (!dead && s.stuck) {
      if ((s.flags & SF.PROX) && s.t > 20) {
        for (const f of run.foes) if (f.hp > 0 && Math.abs(f.x - s.x) < f.hw + 16 && Math.abs(f.y - s.y) < f.hh + 16) { dead = true; break; }
      }
    } else if (!dead) {
      if (s.homing > 0 && s.t > 4) { steer(run, s.x, s.y, s.vx, s.vy, s.homing, STEER); s.vx = STEER[0]; s.vy = STEER[1]; }
      if (s.flags & SF.RETURN) {
        const out = run.gun.life * 0.42;
        if (s.t > out) {
          const dx = p.x - s.x, dy = p.y - s.y, d = Math.hypot(dx, dy) || 1;
          if (d < 12 && s.t > out + 4) { ps.splice(i, 1); continue; }
          const sp = Math.min(run.gun.speed * 1.2, Math.hypot(s.vx, s.vy) + 0.5);
          s.vx += ((dx / d) * sp - s.vx) * 0.22; s.vy += ((dy / d) * sp - s.vy) * 0.22;
          if (s.t === Math.ceil(out) + 1) { s.hitA = -1; s.hitB = -1; }
          s.life = Math.max(s.life, 2);
          if (s.t > out + 150) { ps.splice(i, 1); continue; }
        } else { s.vx *= 0.975; s.vy *= 0.975; }
      }
      s.vy += s.grav;
      const sp = Math.hypot(s.vx, s.vy), n = Math.max(1, Math.ceil(sp / 4));
      const melee = (s.flags & SF.MELEE) !== 0;
      for (let k = 0; k < n && !dead; k++) {
        const nx = s.x + s.vx / n, ny = s.y + s.vy / n;
        if (!s.phase && !((s.flags & SF.RETURN) && s.t > run.gun.life * 0.42) && blockAt(env, nx, ny)) {
          if (s.flags & SF.STICK && s.bounce <= 0) { s.stuck = 1; s.vx = 0; s.vy = 0; event(run, 'stick', s.x, s.y); break; }
          if (s.bounce > 0) {
            s.bounce--;
            const hx = blockAt(env, nx, s.y), hy = blockAt(env, s.x, ny);
            if (hx || !hy) s.vx = -s.vx * (s.grav > 0 ? 0.7 : 1); if (hy || !hx) s.vy = -s.vy * (s.grav > 0 ? 0.6 : 1);
            s.hitA = -1; s.hitB = -1;
            event(run, 'ping', s.x, s.y);
            break;
          }
          if (melee) { s.vx = 0; s.vy = 0; break; }
          if ((s.flags & SF.LOB) && !(s.flags & SF.STICK) && s.blast > 0) { dead = true; break; }
          dead = true; break;
        }
        s.x = nx; s.y = ny;
        if (s.x < -24 || s.y < -24 || s.x > env.w * 16 + 24 || s.y > env.h * 16 + 24) { ps.splice(i, 1); dead = false; s.life = -999; break; }
        // a charge that passes through walls has nothing to land on: it goes off when it comes close to something
        if (s.phase && s.blast > 0 && s.blastDmg >= 1 && s.t > 6) {
          const near = s.blast * 0.45;
          for (const f of run.foes) if (f.hp > 0 && Math.abs(f.x - s.x) < f.hw + near && Math.abs(f.y - s.y) < f.hh + near) { dead = true; break; }
          if (dead) break;
        }
        for (const f of run.foes) {
          if (f.hp <= 0 || f.id === s.hitA || f.id === s.hitB) continue;
          if (Math.abs(f.x - s.x) < f.hw + s.r && Math.abs(f.y - s.y) < f.hh + s.r) {
            const hit = damageFoe(run, f, s.blast > 0 && s.blastDmg >= 1 ? 0.01 : s.dmg, s.vx, 0, s.chill, s.kb, s.vy);
            s.hitB = s.hitA; s.hitA = f.id; s.hitT = 14;
            if (s.blast > 0) {
              // a shot that bursts and also carries on through what it hits bursts at each thing and keeps going
              if (s.pierce > 0 && hit) { s.pierce--; blast(run, s.x, s.y, s.blast, s.dmg * s.blastDmg, 0, s.chill); continue; }
              dead = true; break;
            }
            if (!hit && !melee) { if (s.bounce > 0) { s.bounce--; s.vx = -s.vx; } else { dead = true; } break; }
            if (s.pierce > 0) s.pierce--; else { dead = true; break; }
          }
        }
      }
      if (s.life === -999) continue;
    }
    if (dead) { ps.splice(i, 1); if (s.life <= 0 && !(s.flags & SF.FUSE) && s.blast > 0 && s.blastDmg >= 1) { /* fizzles */ } endShot(run, s, 0); }
  }
}

function stepEnemyShots(run: Run): void {
  const env = run.env, p = run.player, es = run.es;
  const hh = php(p);
  for (let i = es.length - 1; i >= 0; i--) {
    const s = es[i];
    s.t++; s.life--; s.vy += s.grav;
    let dead = s.life <= 0;
    const sp = Math.hypot(s.vx, s.vy), n = Math.max(1, Math.ceil(sp / 4));
    for (let k = 0; k < n && !dead; k++) {
      s.x += s.vx / n; s.y += s.vy / n;
      if (blockAt(env, s.x, s.y)) { dead = true; break; }
      if (Math.abs(p.x - s.x) < HW + s.r - 1 && Math.abs(p.y - s.y) < hh + s.r - 1) {
        if (s.blast > 0) { dead = true; break; }
        if (hurtPlayer(run, 1, s.x - s.vx, false)) { dead = true; break; }
      }
    }
    if (dead) { es.splice(i, 1); if (s.blast > 0) blast(run, s.x, s.y, s.blast, 1, 1, 0); else event(run, 'espark', s.x, s.y); }
  }
}

function eshot(run: Run, x: number, y: number, vx: number, vy: number, kind: number, grav = 0, blastR = 0): void {
  if (run.es.length >= MAX_ES) return;
  run.es.push({ x, y, vx, vy, r: kind === 3 ? 4 : 3, dmg: 1, life: grav ? 260 : 210, t: 0, kind, flags: 0, grav, bounce: 0, pierce: 0, phase: 0, homing: 0, blast: blastR, blastDmg: 1, split: 0, chill: 0, kb: 0, stuck: 0, gen: 0, hitA: -1, hitB: -1, hitT: 0 });
}

// ---- attacks (shared by enemies and boss mounts) ----
export const WIND = [0, 40, 44, 40, 54, 48, 32, 22], RECO = [0, 60, 80, 90, 90, 100, 56, 64];
/** How long a wave's enemies show themselves before they are really there: time enough to step off the spot from standing. */
export const ARRIVE = 40;
const BELT_GAIN = 0.2; // px/frame of headway a walking enemy keeps against a belt
export const BEAM_LIVE = 36, LUNGE_T = 24;
export const RAIL_H = 100; // height of a hanging boss's rail above the arena floor (px, to the boss's centre)

/** Advance one attack part. `go` = it has been told to attack now. Returns true while it is busy. */
function stepMount(run: Run, f: Foe, m: Mount, mi: number, go: boolean, big: boolean, tier: number): boolean {
  const p = run.player, env = run.env;
  const slow = f.chill > 0 ? 0.6 : 1;
  const mx = f.x + m.ox, my = f.y + m.oy;
  if (m.kind === ATK.NONE) return false;
  if (m.st === 0) {
    if (m.cd > 0) m.cd -= slow;
    if (!go || m.cd > 0) return false;
    m.st = 1; m.t = 0;
    const dx = p.x - mx, dy = p.y - my, d = Math.hypot(dx, dy) || 1;
    m.ax = dx / d; m.ay = dy / d;
    if (m.kind === ATK.LUNGE) { m.ax = Math.sign(dx) || f.face; m.ay = 0; f.face = m.ax; }
    event(run, 'windup', mx, my, m.kind, f.id);
    return true;
  }
  m.t += slow;
  if (m.st === 1) {
    const W = Math.max(20, WIND[m.kind] - tier * 2) * (big ? 1.15 : 1);
    // aim follows for the first part of the wind-up, then commits
    if (m.t < W * 0.55 && m.kind !== ATK.LUNGE && m.kind !== ATK.BEAM) {
      const dx = p.x - mx, dy = p.y - my, d = Math.hypot(dx, dy) || 1;
      m.ax = dx / d; m.ay = dy / d;
    }
    if (m.t < W) return true;
    m.st = 2; m.t = 0;
    const cnt = big ? 1 : 0;
    switch (m.kind) {
      case ATK.CANNON: {
        const v = 2.5 + tier * 0.08;
        eshot(run, mx + m.ax * 8, my + m.ay * 8, m.ax * v, m.ay * v, 0);
        if (big) { const a = Math.atan2(m.ay, m.ax); for (const da of [-0.16, 0.16]) eshot(run, mx, my, Math.cos(a + da) * v * 0.9, Math.sin(a + da) * v * 0.9, 0); }
        break;
      }
      case ATK.FAN: {
        const a = Math.atan2(m.ay, m.ax), k = 3 + cnt * 2, v = 2.15 + tier * 0.06;
        for (let i = 0; i < k; i++) { const b = a + (i / (k - 1) - 0.5) * (big ? 1.0 : 0.7); eshot(run, mx + Math.cos(b) * 8, my + Math.sin(b) * 8, Math.cos(b) * v, Math.sin(b) * v, 1); }
        break;
      }
      case ATK.MORTAR: {
        const k = big ? 3 : 1;
        for (let i = 0; i < k; i++) {
          const tx = p.x + (i - (k - 1) / 2) * 46, ty = p.y + php(p);
          const T_ = 66, g = 0.12;
          eshot(run, mx, my - 6, (tx - mx) / T_, (ty - (my - 6)) / T_ - 0.5 * g * T_, 3, g, 22);
          // show where it will land
          let gy = ty; while (gy < env.h * 16 && !solidAt(env, tx, gy + 2)) gy += 8;
          run.hz.push({ k: HZ.MARK, x: tx, y: Math.min(gy, ty + 8), x2: 0, y2: 0, w: 22, t: 0, warn: T_, live: 0, vx: 0, own: f.id, a: 0, b: 0 });
        }
        break;
      }
      case ATK.BEAM: {
        const a = Math.atan2(m.ay, m.ax);
        const side = Math.sign(Math.cos(a) * (p.y - my) - Math.sin(a) * (p.x - mx)) || 1;
        run.hz.push({ k: HZ.BEAM, x: mx, y: my, x2: mx, y2: my, w: big ? 7 : 5, t: 0, warn: 0, live: BEAM_LIVE + (big ? 30 : 0), vx: 0, own: f.id, a: mi, b: big ? side * 0.006 : 0 });
        break;
      }
      case ATK.RING: {
        const k = big ? 12 : 8, v = 1.75 + tier * 0.05, a0 = rnd(run) * 6.283;
        for (let i = 0; i < k; i++) { const b = a0 + (i / k) * 6.283; eshot(run, mx + Math.cos(b) * 6, my + Math.sin(b) * 6, Math.cos(b) * v, Math.sin(b) * v, 2); }
        break;
      }
      case ATK.DROP: eshot(run, mx, my + f.hh * f.up, f.vx * 0.3, 0.6, 3, 0.13, 18); break;
      case ATK.LUNGE: f.vx = m.ax * 4.4; break;
    }
    event(run, 'attack', mx, my, m.kind, f.id);
    return true;
  }
  if (m.st === 2) {
    const dur = m.kind === ATK.BEAM ? BEAM_LIVE + (big ? 30 : 0) : m.kind === ATK.LUNGE ? LUNGE_T : 6;
    if (m.t < dur) return true;
    m.st = 3; m.t = 0;
    return true;
  }
  // recover
  const R = Math.max(30, RECO[m.kind] - tier * 4);
  if (m.t < (big ? 20 : R * 0.5)) return true;
  m.st = 0; m.t = 0; m.cd = big ? 0 : R * 0.5 + rnd(run) * 30;
  return false;
}

function wantsAttack(run: Run, f: Foe, ft: FoeType, m: Mount): boolean {
  const p = run.player;
  if (!f.awake || p.burrow) return false;
  const dx = p.x - f.x, dy = p.y - f.y, d = Math.hypot(dx, dy);
  if (ft.atk === ATK.DROP) return Math.abs(dx) < 30 && dy * f.up > 10 && dy * f.up < 190;
  if (ft.atk === ATK.LUNGE) return Math.abs(dy) < 26 && Math.abs(dx) < 140 && f.ground === 1 && los(run.env, f.x, f.y, p.x, p.y);
  switch (ft.trig) {
    case TRIG.SIGHT: return d < 200 && los(run.env, f.x + m.ox, f.y + m.oy, p.x, p.y);
    case TRIG.TIMER: return d < 300;
    case TRIG.NEAR: return d < 80;
    default: { if (f.hurtFlag) { f.hurtFlag = 0; return true; } return false; }
  }
}

// ---- enemies ----
function stepFoe(run: Run, f: Foe): void {
  const ft = run.world.bestiary[f.type], env = run.env, p = run.player;
  if (f.hurt > 0) f.hurt--;
  if (f.arrive > 0) { f.arrive--; return; }
  if (f.chill > 0) f.chill--;
  if (f.hitCd > 0) f.hitCd--;
  if (f.wardT > 0 && --f.wardT === 0 && ft.def === DEF.WARD && !f.small && f.ward <= 0) { f.ward = Math.ceil(f.maxHp * 0.35); event(run, 'wardUp', f.x, f.y); }
  const dxp = p.x - f.x, dyp = p.y - f.y;
  if (!f.awake) { if (Math.abs(dxp) < 250 && Math.abs(dyp) < 150) { f.awake = 1; event(run, 'wake', f.x, f.y, f.type); } }
  else if (Math.abs(dxp) > 420 || Math.abs(dyp) > 260) f.awake = 0;
  const m = f.m[0];
  // water does to an enemy what it does to the player: it moves slower in it, and sinks instead of falling
  const wet = tileAt(env, Math.floor(f.x / 16), Math.floor(f.y / 16)) === T.WATER;
  const slow = (f.chill > 0 ? 0.55 : 1) * (wet ? WATER_SLOW : 1);
  const busy = stepMount(run, f, m, 0, wantsAttack(run, f, ft, m), false, ft.tier);
  f.open = m.st !== 0 ? 1 : 0;
  const attacking = m.st === 1 || m.st === 2;
  const lunging = ft.atk === ATK.LUNGE && m.st === 2;
  void busy;
  switch (ft.move) {
    case MOVE.CRAWL: case MOVE.CEIL: {
      const up = f.up;
      const under = floorAt(env, f.x, f.y + up * (f.hh + 1), up);
      if (!under) { f.vy += 0.3 * up * (wet ? WATER_GRAV : 1); if (wet && f.vy * up > WATER_FALL) f.vy = WATER_FALL * up; f.y += f.vy; f.ground = 0; if (floorAt(env, f.x, f.y + up * (f.hh + 1), up) && f.vy * up > 0) { f.y = up > 0 ? Math.floor((f.y + f.hh + 1) / 16) * 16 - f.hh : Math.ceil((f.y - f.hh - 1) / 16) * 16 + f.hh; f.vy = 0; if (f.x < f.hx0 || f.x > f.hx1) setHome(env, f); } } // (fallen somewhere else: it lives there now)
      else { f.vy = 0; f.ground = 1; }
      const belt = f.ground ? beltAt(env, f.x, f.y + up * (f.hh + 1)) : 0;
      const wall = (dir: number, nx: number) => solidAt(env, nx + dir * f.hw, f.y) || solidAt(env, nx + dir * f.hw, f.y + up * (f.hh - 2)) // a wall
        || !floorAt(env, nx + dir * (f.hw - 1), f.y + up * (f.hh + 2), up) // an edge
        || nx < f.hw || nx > env.w * 16 - f.hw; // a doorway
      const out = (dir: number, nx: number) => (dir > 0 ? nx > f.hx1 : nx < f.hx0);
      const perch = f.ground === 1 && [-1, 1].every(d => wall(d, f.x + d * 8) || out(d, f.x + d * 8)); // no room to pace: it stands and watches
      if (perch && ft.def !== DEF.PLATE && !attacking && Math.abs(dxp) > 6) f.face = Math.sign(dxp);
      let v = lunging ? f.vx : perch || (attacking && ft.atk !== ATK.NONE) ? 0 : f.face * ft.speed * slow;
      if (Math.abs(f.vx) > 0.05 && !lunging) { v += f.vx; f.vx *= 0.8; } // knocked back
      // a belt carries it like it carries the player; walking against one it digs in and still gets ahead, slowly
      else if (belt && belt !== f.face && v !== 0 && Math.abs(v) < BELT_V + BELT_GAIN) v = f.face * (BELT_V + BELT_GAIN);
      v += belt * BELT_V;
      if (v !== 0 && f.ground) {
        const dir = Math.sign(v), nx = f.x + v;
        if (wall(dir, nx) || (dir === f.face && out(dir, nx))) {
          if (lunging) { f.vx = 0; m.t = LUNGE_T; event(run, 'thud', f.x, f.y); }
          else if (dir === f.face && !perch) f.face = -f.face;
        } else f.x = nx;
      }
      if (!attacking && f.awake && ft.atk !== ATK.NONE && ft.atk !== ATK.LUNGE && ft.def === DEF.PLATE) { /* plated walkers keep their heading: get behind them */ }
      if (ft.atk === ATK.LUNGE && m.st === 3) f.vx *= 0.8;
      break;
    }
    case MOVE.HOP: {
      // what holds it up: ground, a ledge no higher than its own floor (it drops through higher ones, or it would
      // climb a shaft ledge by ledge and never come down), and a doorway in the floor
      const floor = (x: number, y: number) => floorAt(env, x, y, y > f.homeY ? 1 : -1);
      const lip = (x: number, y: number) => floor(x, y) && !solidAt(env, x, y - 16); // (the side of a wall is not a lip)
      const held = (y: number) => y >= env.h * 16 || floor(f.x, y) || lip(f.x - f.hw + 1, y) || lip(f.x + f.hw - 1, y);
      if (f.ground) {
        f.vx = 0;
        const belt = beltAt(env, f.x, f.y + f.hh + 1);
        if (belt && !boxSolid(env, f.x + belt * BELT_V, f.y, f.hw, f.hh - 1)) f.x += belt * BELT_V;
        if (!attacking) f.mt -= slow;
        if (f.mt <= 0) {
          let dir = f.awake && Math.abs(dxp) < 220 ? Math.sign(dxp) : rnd(run) < 0.5 ? -1 : 1;
          if (f.x < f.hx0 + 20) dir = 1; else if (f.x > f.hx1 - 20) dir = -1;
          f.face = dir || 1; f.vx = f.face * (1.2 + rnd(run) * 0.6); f.vy = -(3.8 + rnd(run) * 0.9); f.ground = 0; f.ms = 0;
          event(run, 'hop', f.x, f.y);
        } else f.ms = f.mt < 14 ? 1 : 0; // squash before the hop
      } else {
        f.vy += 0.26 * (env.grav < 1 ? 0.7 : 1) * (wet ? WATER_GRAV : 1);
        const vmax = wet ? WATER_FALL : 6;
        if (f.vy > vmax) f.vy = vmax;
        const nx = f.x + f.vx * slow;
        if (boxSolid(env, nx, f.y, f.hw, f.hh - 1) || (f.vx < 0 ? nx < f.hx0 - 30 : nx > f.hx1 + 30)) f.vx = -f.vx * 0.4; else f.x = nx;
        const ny = f.y + f.vy;
        if (f.vy > 0 && held(ny + f.hh) && !floor(f.x, f.y + f.hh - 4)) {
          f.y = Math.floor((ny + f.hh) / 16) * 16 - f.hh; f.vy = 0;
          if (tileAt(env, Math.floor(f.x / 16), Math.floor((f.y + f.hh + 1) / 16)) === T.BOUNCE) {
            // a springcap flings it up as it flings the player, back toward its own ground if it had strayed
            f.vy = -BOUNCE_LO; event(run, 'bounce', f.x, f.y + f.hh);
            const back = f.x < f.hx0 ? 1 : f.x > f.hx1 ? -1 : f.face || 1;
            f.face = back; f.vx = back * 1.4;
          } else { f.ground = 1; f.mt = 40 + rnd(run) * 50; event(run, 'thud', f.x, f.y + f.hh); }
        } else if (f.vy < 0 && boxSolid(env, f.x, ny, f.hw - 1, f.hh)) f.vy = 0;
        else {
          f.y = ny;
          // out of a pool: a kick at the surface, as a swimmer gets, so it can reach the bank
          if (wet && f.vy < 0 && tileAt(env, Math.floor(f.x / 16), Math.floor(ny / 16)) !== T.WATER) f.vy = Math.min(f.vy, -4.2);
        }
      }
      if (f.ground && !held(f.y + f.hh + 1)) f.ground = 0;
      break;
    }
    case MOVE.FLOAT: {
      let tx = f.homeX, ty = f.homeY;
      if (f.awake) {
        tx = p.x - Math.sign(dxp || 1) * 72; ty = p.y - 44;
        if (ft.atk === ATK.DROP) { tx = p.x; ty = p.y - 78; }
        tx = Math.max(f.homeX - 170, Math.min(f.homeX + 170, tx)); ty = Math.max(f.homeY - 110, Math.min(f.homeY + 80, ty));
      }
      const hold = attacking && ft.atk !== ATK.DROP ? 0.25 : 1;
      f.vx += Math.max(-0.03, Math.min(0.03, (tx - f.x) * 0.002)); f.vy += Math.max(-0.03, Math.min(0.03, (ty - f.y) * 0.002));
      const mv = 0.75 * ft.speed * slow * hold, sp = Math.hypot(f.vx, f.vy);
      if (sp > mv) { f.vx *= mv / sp; f.vy *= mv / sp; }
      if (boxSolid(env, f.x + f.vx, f.y, f.hw, f.hh)) f.vx = -f.vx * 0.5; else f.x += f.vx;
      if (boxSolid(env, f.x, f.y + f.vy, f.hw, f.hh)) f.vy = -f.vy * 0.5; else f.y += f.vy;
      if (Math.abs(dxp) > 6) f.face = Math.sign(dxp);
      break;
    }
    case MOVE.DART: {
      if (f.ms === 0) {
        f.vx *= 0.9; f.vy *= 0.9;
        if (!attacking) f.mt -= slow;
        if (f.mt <= 0) {
          let tx = f.homeX + (rnd(run) - 0.5) * 120, ty = f.homeY + (rnd(run) - 0.5) * 50;
          if (f.awake && Math.hypot(dxp, dyp) < 190) { tx = p.x; ty = p.y - (ft.atk === ATK.DROP ? 60 : 0); }
          tx = Math.max(f.homeX - 180, Math.min(f.homeX + 180, tx)); ty = Math.max(f.homeY - 110, Math.min(f.homeY + 90, ty));
          const d = Math.hypot(tx - f.x, ty - f.y) || 1;
          f.tgt = Math.atan2(ty - f.y, tx - f.x); f.ms = 1; f.mt = 18; f.face = tx >= f.x ? 1 : -1;
          void d; event(run, 'windup', f.x, f.y, 8, f.id);
        }
      } else if (f.ms === 1) {
        f.vx *= 0.8; f.vy *= 0.8;
        if (--f.mt <= 0) { f.ms = 2; f.mt = 26; f.vx = Math.cos(f.tgt) * 3.1 * slow; f.vy = Math.sin(f.tgt) * 3.1 * slow; event(run, 'dart', f.x, f.y); }
      } else {
        if (--f.mt <= 0) { f.ms = 0; f.mt = 46 + rnd(run) * 40; }
      }
      if (boxSolid(env, f.x + f.vx, f.y, f.hw, f.hh)) { f.vx = -f.vx * 0.3; if (f.ms === 2) f.mt = Math.min(f.mt, 2); } else f.x += f.vx;
      if (boxSolid(env, f.x, f.y + f.vy, f.hw, f.hh)) { f.vy = -f.vy * 0.3; if (f.ms === 2) f.mt = Math.min(f.mt, 2); } else f.y += f.vy;
      break;
    }
    default: // anchored
      if (Math.abs(dxp) > 6 && ft.def !== DEF.PLATE) f.face = Math.sign(dxp);
  }
}

// ---- bosses ----
/**
 * Can someone stay off the floor by this end wall (-1 left, 1 right)? It must be rough rock at the height a jump reaches (a locked
 * door gives no hold), with no one-way ledge near it: coming down on a ledge is standing on something again.
 */
export function wallHolds(env: { w: number; h: number; t: Uint8Array }, side: number): boolean {
  const c = side < 0 ? 1 : env.w - 2, edge = side < 0 ? 0 : env.w - 1, at = (x: number, y: number) => env.t[y * env.w + x];
  let g = env.h - 1;
  while (g > 7 && !(SOLID_T[at(c, g)] && !SOLID_T[at(c, g - 1)] && !SOLID_T[at(c, g - 2)])) g--;
  for (let y = g - 4; y >= g - 5; y--) if (at(edge, y) !== T.SOLID || SOLID_T[at(c, y)]) return false;
  for (let i = 0; i < 4; i++) for (let y = g - 7; y < g; y++) if (at(c - side * i, y) === T.ONEWAY) return false;
  return true;
}
/** How far the player is (px, along the floor) from the nearest thing a floor shock's ability works with. */
export function refugeDist(run: Run, ability: number): number {
  const ft = run.fight, p = run.player, env = run.env;
  if (ability === AB.WALLKICK || ability === AB.CLAWS) {
    const l = wallHolds(env, -1), r = wallHolds(env, 1), any = !l && !r;
    return Math.max(0, Math.min(l || any ? p.x - ft.x0 : 1e9, r || any ? ft.x1 - p.x : 1e9));
  }
  let best = 1e9;
  if (ability === AB.TETHER) { for (let i = 0; i < env.anchors.length; i += 2) best = Math.min(best, Math.abs(env.anchors[i] - p.x)); }
  else if (ability === AB.BURROW) { // (any soil with open air over it: a bed lies in the floor of its own column, or on it)
    for (let i = env.w; i < env.t.length; i++) if (env.t[i] === T.SOIL && !SOLID_T[env.t[i - env.w]]) best = Math.min(best, Math.abs((i % env.w) * 16 + 8 - p.x));
  }
  else return 0;
  return best > 1e8 ? 0 : best;
}
export function startSweep(run: Run, f: Foe, sd: SweepDef, speed: number): number {
  const ft = run.fight, p = run.player;
  if (sd.kind === SWEEP.FLOOR) {
    // the warning is never shorter than the walk to what the ability needs (a wall, a ring, a bed of soil)
    const warn = Math.min(400, Math.max(sd.warn, Math.round(70 + refugeDist(run, sd.ability) / 1.85)));
    run.hz.push({ k: HZ.FLOOR, x: ft.x0, y: ft.floorY, x2: ft.x1, y2: 0, w: 0, t: 0, warn, live: sd.dur, vx: 0, own: f.id, a: sd.ability, b: 0 });
    event(run, 'sweepWarn', (ft.x0 + ft.x1) / 2, ft.floorY, sd.kind, sd.ability);
    return warn + sd.dur + 40;
  }
  // a wall of force crosses the arena, starting from the side the player is not on
  const fromLeft = p.x > (ft.x0 + ft.x1) / 2;
  let top = ft.ceilY, bot = ft.floorY;
  if (sd.kind === SWEEP.OVER) top = ft.floorY - sd.h;
  else if (sd.kind === SWEEP.UNDER) bot = ft.floorY - sd.h;
  else if (sd.kind === SWEEP.ABOVE) top = ft.ceilY + sd.h;
  const v = 2.0 * (0.9 + 0.1 * speed);
  run.hz.push({ k: HZ.WALL, x: fromLeft ? ft.x0 - 8 : ft.x1 + 8, y: top, x2: 0, y2: bot, w: 10, t: 0, warn: sd.warn, live: Math.ceil((ft.x1 - ft.x0 + 16) / v), vx: fromLeft ? v : -v, own: f.id, a: sd.ability, b: sd.kind });
  event(run, 'sweepWarn', fromLeft ? ft.x0 : ft.x1, (top + bot) / 2, sd.kind, sd.ability);
  return sd.warn + Math.ceil((ft.x1 - ft.x0) / v) + 30;
}

function stepBoss(run: Run, f: Foe): void {
  const bd: BossDef = run.world.bosses[f.boss], env = run.env, p = run.player, ft = run.fight;
  if (f.hurt > 0) f.hurt--;
  if (f.chill > 0) f.chill--;
  if (f.hitCd > 0) f.hitCd--;
  if (f.sealed) { if (run.cores >= run.world.coresNeeded) { f.sealed = 0; event(run, 'unseal', f.x, f.y); } return; }
  if (ft.state !== 2) return; // waits for the doors to close
  f.awake = 1;
  const ph = bd.phases[f.phase];
  // mounts ease toward where this phase wants them
  for (const m of f.m) { m.ox += (m.tx - m.ox) * 0.08; m.oy += (m.ty - m.oy) * 0.08; if (m.on && m.show < 1) m.show = Math.min(1, m.show + 0.03); if (!m.on && m.show > 0) m.show = Math.max(0, m.show - 0.05); }
  if (f.trans > 0) {
    f.trans--;
    if (f.trans === 0) { f.gapT = 50; event(run, 'bossPhaseOn', f.x, f.y, f.phase); }
    return;
  }
  if (f.phase < bd.phases.length - 1 && f.hp <= f.maxHp * ph.hpFrac) {
    f.phase++; f.trans = 100;
    const np = bd.phases[f.phase];
    for (let i = 0; i < f.m.length; i++) { const m = f.m[i]; m.on = (np.on >> i) & 1; m.tx = np.pos[i * 2]; m.ty = np.pos[i * 2 + 1]; m.st = 0; m.t = 0; if ((np.grow >> i) & 1) { m.ox = 0; m.oy = 0; m.show = 0; } }
    clearHaz(run, f.id); run.es.length = 0;
    if (bd.armor) f.armor = 1;
    f.stagger = 0;
    event(run, 'bossPhase', f.x, f.y, f.phase, np.shed);
    return;
  }
  if (f.stagger > 0) { f.stagger--; return; }
  const slow = f.chill > 0 ? 0.75 : 1, spd = ph.speed * slow;
  // chassis
  const x0 = ft.x0 + f.hw + 8, x1 = ft.x1 - f.hw - 8;
  switch (bd.chassis) {
    case CHASSIS.HOVER: {
      f.x += f.dir * 0.5 * spd; if (f.x < x0) { f.x = x0; f.dir = 1; } else if (f.x > x1) { f.x = x1; f.dir = -1; }
      const hy = ft.floorY - (bd.final ? 96 : 78) - f.hh * 0.2;
      f.y += (hy + Math.sin(run.frame * 0.035) * 7 - f.y) * 0.05;
      break;
    }
    case CHASSIS.RAIL: {
      // hangs from a rail strung across the arena, low enough to be reached with any weapon
      f.x += f.dir * 0.6 * spd; if (f.x < x0) { f.x = x0; f.dir = 1; } else if (f.x > x1) { f.x = x1; f.dir = -1; }
      f.y += (Math.max(ft.ceilY + f.hh + 2, ft.floorY - RAIL_H) - f.y) * 0.1;
      break;
    }
    case CHASSIS.TREAD: {
      f.y = ft.floorY - f.hh;
      f.x += f.dir * 0.42 * spd; if (f.x < x0) { f.x = x0; f.dir = 1; } else if (f.x > x1) { f.x = x1; f.dir = -1; }
      f.face = f.dir;
      break;
    }
    default: { // stomper
      if (f.ms === 0) { f.y = ft.floorY - f.hh; f.mt -= spd; if (f.mt <= 0) { f.ms = 1; f.mt = 28; event(run, 'windup', f.x, f.y, 9, f.id); } }
      else if (f.ms === 1) { if (--f.mt <= 0) { f.ms = 2; const tx = Math.max(x0, Math.min(x1, p.x)); const T_ = 54; f.vx = (tx - f.x) / T_; f.vy = -0.5 * 0.3 * T_; f.tgt = tx; event(run, 'hop', f.x, f.y); } }
      else {
        f.vy += 0.3; f.x += f.vx; f.y += f.vy;
        if (f.vy > 0 && f.y >= ft.floorY - f.hh) {
          f.y = ft.floorY - f.hh; f.ms = 0; f.mt = 80; f.vx = 0; f.vy = 0;
          for (const d of [-1, 1]) run.hz.push({ k: HZ.WAVE, x: f.x + d * f.hw, y: ft.floorY - 11, x2: 0, y2: ft.floorY, w: 9, t: 0, warn: 0, live: 240, vx: d * 2.3, own: f.id, a: 0, b: 0 });
          event(run, 'slam', f.x, ft.floorY, 1);
        }
      }
    }
  }
  if (Math.abs(p.x - f.x) > 4 && bd.chassis !== CHASSIS.TREAD) f.face = Math.sign(p.x - f.x);
  // the attack director: one thing at a time, with a breather between
  let busy = false;
  for (let i = 0; i < f.m.length; i++) { const m = f.m[i]; if (m.on && m.st !== 0) busy = stepMount(run, f, m, i, false, true, bd.zone) || busy; }
  if (busy) return;
  if (f.gapT > 0) { f.gapT -= slow; return; }
  f.seq++;
  if (bd.sweeps.length && f.seq % 3 === 0) {
    const sd = bd.sweeps[Math.floor(f.seq / 3) % bd.sweeps.length];
    f.gapT = startSweep(run, f, sd, ph.speed);
    return;
  }
  const act: number[] = [];
  for (let i = 0; i < f.m.length; i++) if (f.m[i].on) act.push(i);
  if (!act.length) { f.gapT = 30; return; }
  const mi = act[f.seq % act.length];
  f.m[mi].cd = 0;
  stepMount(run, f, f.m[mi], mi, true, true, bd.zone);
  f.gapT = ph.gap;
  void env;
}

// ---- hazards ----
function segHitsBox(x0: number, y0: number, x1: number, y1: number, w: number, bx: number, by: number, hw: number, hh: number): boolean {
  // distance from box centre to segment, against the box's rough radius
  const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1;
  let t = ((bx - x0) * dx + (by - y0) * dy) / l2; t = Math.max(0, Math.min(1, t));
  const cx = x0 + dx * t, cy = y0 + dy * t;
  return Math.abs(cx - bx) < hw + w * 0.5 && Math.abs(cy - by) < hh + w * 0.5;
}

function stepHaz(run: Run): void {
  const p = run.player, env = run.env, hh = php(p);
  for (let i = run.hz.length - 1; i >= 0; i--) {
    const h = run.hz[i];
    h.t++;
    if (h.k === HZ.MARK) { if (h.t >= h.warn) run.hz.splice(i, 1); continue; }
    if (h.k === HZ.BEAM) {
      const f = run.foes.find(q => q.id === h.own);
      if (!f || f.hp <= 0) { run.hz.splice(i, 1); continue; }
      const m = f.m[h.a];
      if (h.b) { const a = Math.atan2(m.ay, m.ax) + h.b; m.ax = Math.cos(a); m.ay = Math.sin(a); }
      h.x = f.x + m.ox; h.y = f.y + m.oy;
      const d = rayEnd(env, h.x, h.y, m.ax, m.ay, 340);
      h.x2 = h.x + m.ax * d; h.y2 = h.y + m.ay * d;
      if (h.t >= h.live) { run.hz.splice(i, 1); continue; }
      if (segHitsBox(h.x, h.y, h.x2, h.y2, h.w, p.x, p.y, HW - 1, hh - 1)) hurtPlayer(run, 1, h.x, false);
      continue;
    }
    if (h.k === HZ.WALL) {
      if (h.t <= h.warn) continue;
      h.x += h.vx;
      if (h.t > h.warn + h.live) { run.hz.splice(i, 1); continue; }
      if (Math.abs(p.x - h.x) < HW + h.w * 0.5 - 1 && p.y + hh > h.y + 1 && p.y - hh < h.y2 - 1) hurtPlayer(run, 1, h.x - h.vx * 4, false);
      continue;
    }
    if (h.k === HZ.FLOOR) {
      if (h.t <= h.warn) continue;
      if (h.t > h.warn + h.live) { run.hz.splice(i, 1); continue; }
      if (p.ground && p.grav > 0) hurtPlayer(run, 1, p.x - p.face, false);
      continue;
    }
    // shock wave along the floor
    h.x += h.vx;
    if (h.t > h.live || solidAt(env, h.x + Math.sign(h.vx) * 6, h.y)) { run.hz.splice(i, 1); continue; }
    if (Math.abs(p.x - h.x) < HW + h.w * 0.5 && p.y + hh > h.y && p.y - hh < h.y2) hurtPlayer(run, 1, h.x - h.vx * 4, false);
  }
}

// ---- touching enemies ----
function contact(run: Run): void {
  const p = run.player, hh = php(p);
  const emerged = run.events.some(e => e.k === 'emerge');
  for (const f of run.foes) {
    if (f.hp <= 0) continue;
    if (emerged && Math.abs(f.x - p.x) < f.hw + 22 && Math.abs(f.y - p.y) < f.hh + 22) damageFoe(run, f, 4, f.x - p.x, 4, 0, 2);
    if (Math.abs(f.x - p.x) >= f.hw + HW - 1 || Math.abs(f.y - p.y) >= f.hh + hh - 1) continue;
    if (p.burrow) continue;
    if (p.slam === 2 && (p.y - f.y) * p.grav < 0) {
      // Plunge: a blow from above, and a rebound
      damageFoe(run, f, 4, 0, 2, 0, 0);
      p.slam = 0; p.vy = -5.4 * p.grav; p.varj = 0; p.dashOk = 1; p.blinkOk = 1; p.surgeOk = 1; if (p.abil & (1 << AB.SKYHOP)) p.airj = 1;
      p.inv = Math.max(p.inv, 10);
      event(run, 'pogo', p.x, p.y + hh * p.grav);
      continue;
    }
    if (p.ram && Math.abs(p.vx) >= 3.8) {
      if (f.hitCd === 0) { damageFoe(run, f, 3.5, p.vx, 3, 0, 3); f.hitCd = 24; p.vx *= 0.72; event(run, 'ramHit', f.x, f.y); p.inv = Math.max(p.inv, 12); }
      continue;
    }
    if (p.surgeT > 0 && (f.y - p.y) * p.grav < 0) { if (f.hitCd === 0) { damageFoe(run, f, 3, 0, 4, 0, 0); f.hitCd = 20; p.inv = Math.max(p.inv, 10); } continue; }
    if (f.sealed || f.arrive > 0) continue;
    hurtPlayer(run, 1, f.x, false);
  }
}

// ---- arena fights ----
function stepFight(run: Run): void {
  const ft = run.fight, r = run.room, p = run.player;
  if (ft.state === 1) {
    // the doors close once the player is properly inside
    const inside = p.x > 44 && p.x < r.w * 16 - 44 && p.y > 40 && p.y < r.h * 16 - 24 && p.ground === 1;
    const boss = run.foes.find(f => f.boss >= 0);
    if (inside && !(boss && boss.sealed)) {
      ft.state = 2; ft.t = 0; ft.wave = 0;
      lockTiles(run, true);
      event(run, 'lock', p.x, p.y, boss ? 1 : 0);
    }
    return;
  }
  if (ft.state !== 2) return;
  ft.t++;
  let alive = 0;
  for (const f of run.foes) if (f.hp > 0) alive++;
  if (alive > 0) return;
  // next wave, or done
  let next = 0;
  for (const s of r.spawns) if (s.wave > ft.wave) next = next === 0 ? s.wave : Math.min(next, s.wave);
  if (next > 0) {
    if (ft.t < 40) return;
    ft.wave = next; ft.t = 0;
    for (let i = 0; i < r.spawns.length; i++) { const s = r.spawns[i]; if (s.wave === next) { const f = spawnFoe(run, s.enemy, s.x, s.y, s.up, -1); f.awake = 1; f.arrive = ARRIVE; f.m[0].cd = 50 - ARRIVE + rnd(run) * 40; event(run, 'spawn', s.x, s.y, s.enemy); } }
    return;
  }
  ft.state = 3;
  if (!run.ghost) run.cleared.add(r.id);
  lockTiles(run, false);
  event(run, 'cleared', p.x, p.y, r.boss >= 0 ? 1 : 0);
}

function stepDrops(run: Run): void {
  const p = run.player, env = run.env;
  for (let i = run.drops.length - 1; i >= 0; i--) {
    const d = run.drops[i];
    d.t++;
    d.vy = Math.min(3, d.vy + 0.15);
    if (!solidAt(env, d.x, d.y + d.vy + 5) && tileAt(env, Math.floor(d.x / 16), Math.floor((d.y + d.vy + 5) / 16)) !== T.ONEWAY) d.y += d.vy; else d.vy = 0;
    if (Math.abs(p.x - d.x) < 12 && Math.abs(p.y - d.y) < 16) {
      if (p.hp < p.maxHp) { p.hp++; event(run, 'heal', d.x, d.y); run.drops.splice(i, 1); continue; }
    }
    if (d.t > 900) run.drops.splice(i, 1);
  }
}

/** One frame of combat, after the player has moved. */
export function stepCombat(run: Run, inp: number): void {
  fireStep(run, inp);
  for (let i = 0; i < run.foes.length; i++) { const f = run.foes[i]; if (f.hp <= 0) continue; if (f.boss >= 0) stepBoss(run, f); else stepFoe(run, f); }
  stepPlayerShots(run);
  stepEnemyShots(run);
  stepHaz(run);
  contact(run);
  for (let i = run.foes.length - 1; i >= 0; i--) if (run.foes[i].hp <= 0) run.foes.splice(i, 1);
  stepFight(run);
  stepDrops(run);
}
