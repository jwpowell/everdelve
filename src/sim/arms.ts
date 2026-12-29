// Weapons and modifiers. Every weapon is a recipe for the same kind of projectile, and every
// modifier is a general operation on projectiles, so any weapon takes any modifier and the
// combinations do what both halves say (a beam that splits, a mine that homes, a grenade
// that passes through walls).

export const SF = {
  STICK: 1, // sticks to the first surface and waits
  RETURN: 2, // comes back to the thrower
  FUSE: 4, // goes off when its time runs out
  PROX: 8, // goes off when an enemy comes near
  MELEE: 16, // a thrust: not stopped by anything it hits
  BEAM: 32, // traced to its end at once
  LOB: 64, // thrown upward
} as const;

export interface WeaponDef {
  key: string; name: string; desc: string;
  cd: number; dmg: number; speed: number; life: number; r: number;
  n: number; spread: number; grav: number; blast: number; pierce: number; homing: number;
  kind: number; flags: number; kick: number;
}

export const WEAPONS: WeaponDef[] = [
  { key: 'needle', name: 'Needle', desc: 'Quick, straight bolts.', cd: 11, dmg: 2, speed: 5.4, life: 46, r: 2.5, n: 1, spread: 0, grav: 0, blast: 0, pierce: 0, homing: 0, kind: 0, flags: 0, kick: 0.5 },
  { key: 'fanfare', name: 'Fanfare', desc: 'A short-range spray of five pellets.', cd: 30, dmg: 1.3, speed: 5.6, life: 17, r: 2, n: 5, spread: 0.5, grav: 0, blast: 0, pierce: 0, homing: 0, kind: 1, flags: 0, kick: 1.6 },
  { key: 'lumen', name: 'Lumen', desc: 'A steady beam for as long as you hold fire.', cd: 3, dmg: 0.5, speed: 8, life: 19, r: 2, n: 1, spread: 0, grav: 0, blast: 0, pierce: 0, homing: 0, kind: 2, flags: SF.BEAM, kick: 0.12 },
  { key: 'clod', name: 'Clod', desc: 'Lobbed charges that burst on impact.', cd: 36, dmg: 5, speed: 4.3, life: 110, r: 4, n: 1, spread: 0, grav: 0.17, blast: 26, pierce: 0, homing: 0, kind: 3, flags: SF.LOB | SF.FUSE, kick: 1.2 },
  { key: 'pike', name: 'Pike', desc: 'A hard thrust at arm\'s length. Goes through everything it reaches.', cd: 19, dmg: 5, speed: 4.6, life: 7, r: 6, n: 1, spread: 0, grav: 0, blast: 0, pierce: 99, homing: 0, kind: 4, flags: SF.MELEE, kick: 0 },
  { key: 'wisp', name: 'Wisp', desc: 'Slow sparks that hunt for a target.', cd: 26, dmg: 3.5, speed: 2.7, life: 150, r: 3, n: 1, spread: 0, grav: 0, blast: 0, pierce: 0, homing: 0.085, kind: 5, flags: 0, kick: 0.3 },
  { key: 'burr', name: 'Burr', desc: 'Sticky charges that wait for something to come close.', cd: 34, dmg: 7, speed: 3.2, life: 600, r: 3.5, n: 1, spread: 0, grav: 0.15, blast: 30, pierce: 0, homing: 0, kind: 6, flags: SF.STICK | SF.PROX | SF.FUSE | SF.LOB, kick: 0.4 },
  { key: 'saw', name: 'Saw', desc: 'A spinning disc that cuts on the way out and on the way back.', cd: 40, dmg: 2.6, speed: 4.6, life: 78, r: 5, n: 1, spread: 0, grav: 0, blast: 0, pierce: 99, homing: 0, kind: 7, flags: SF.RETURN, kick: 0.6 },
];

export interface ModDef { key: string; name: string; desc: string; }
export const MOD = { SPLIT: 0, PIERCE: 1, PHASE: 2, RICOCHET: 3, TWIN: 4, BURST: 5, HEAVY: 6, RAPID: 7, HOMING: 8, CHILL: 9, VOLATILE: 10, RECOIL: 11, PLUMB: 12, ECHO: 13 } as const;
export const MODS: ModDef[] = [
  { key: 'split', name: 'Splinter', desc: 'Shots break in two where they end.' },
  { key: 'pierce', name: 'Awl', desc: 'Shots carry on through what they hit.' },
  { key: 'phase', name: 'Ghost', desc: 'Shots pass through walls.' },
  { key: 'ricochet', name: 'Rebound', desc: 'Shots bounce off walls.' },
  { key: 'twin', name: 'Twin', desc: 'Two shots side by side.' },
  { key: 'burst', name: 'Triplet', desc: 'Three shots for each pull, then a longer wait.' },
  { key: 'heavy', name: 'Anvil', desc: 'Bigger, slower, harder hits that shove.' },
  { key: 'rapid', name: 'Hasty', desc: 'Faster, lighter shots.' },
  { key: 'homing', name: 'Lodestone', desc: 'Shots bend toward targets.' },
  { key: 'chill', name: 'Rime', desc: 'What you hit slows down.' },
  { key: 'volatile', name: 'Volatile', desc: 'Shots burst where they land.' },
  { key: 'recoil', name: 'Kickback', desc: 'Hits harder and shoves you the other way.' },
  { key: 'plumb', name: 'Plumb', desc: 'Shots fall in an arc and hit harder.' },
  { key: 'echo', name: 'Echo', desc: 'Every shot fires again a moment later.' },
];
export const MAX_MODS = 3;

/** A weapon with its modifiers applied. */
export interface Gun {
  weapon: number; mods: number;
  cd: number; dmg: number; speed: number; life: number; r: number;
  n: number; spread: number; grav: number; blast: number; pierce: number; homing: number;
  bounce: number; phase: number; split: number; chill: number; twin: number; burst: number; echo: number;
  recoil: number; kb: number; kind: number; flags: number; blastDmg: number;
}

export function buildGun(weapon: number, modList: number[]): Gun {
  const w = WEAPONS[weapon];
  let mods = 0;
  for (const m of modList) mods |= 1 << m;
  const has = (m: number) => (mods & (1 << m)) !== 0;
  const g: Gun = {
    weapon, mods, cd: w.cd, dmg: w.dmg, speed: w.speed, life: w.life, r: w.r, n: w.n, spread: w.spread, grav: w.grav, blast: w.blast,
    pierce: w.pierce, homing: w.homing, bounce: 0, phase: 0, split: 0, chill: 0, twin: 0, burst: 0, echo: 0, recoil: w.kick * 0.15, kb: 0.4,
    kind: w.kind, flags: w.flags, blastDmg: 1,
  };
  const beam = (w.flags & SF.BEAM) !== 0;
  if (has(MOD.SPLIT)) { g.split = 2; g.dmg *= 0.9; }
  if (has(MOD.PIERCE)) { g.pierce += 2; g.dmg *= 0.88; }
  if (has(MOD.PHASE)) { g.phase = 1; g.dmg *= 0.75; g.life *= 0.85; }
  if (has(MOD.RICOCHET)) { g.bounce = 3; g.life *= 1.25; }
  if (has(MOD.TWIN)) { g.twin = 1; g.dmg *= 0.62; }
  if (has(MOD.BURST)) { g.burst = 2; g.cd *= beam ? 1 : 2.2; if (beam) g.dmg *= 1.3; }
  if (has(MOD.HEAVY)) { g.dmg *= 1.9; g.speed *= 0.72; g.r *= 1.5; g.cd *= 1.5; g.kb = 2.2; g.blast *= 1.25; }
  if (has(MOD.RAPID)) { g.cd *= 0.6; g.dmg *= 0.72; }
  if (has(MOD.HOMING)) { g.homing = Math.max(g.homing * 1.6, 0.055); g.speed *= 0.86; }
  if (has(MOD.CHILL)) { g.chill = 110; g.dmg *= 0.92; }
  if (has(MOD.VOLATILE)) { if (g.blast > 0) { g.blast *= 1.35; } else { g.blast = 15; g.blastDmg = 0.55; } g.cd *= 1.15; }
  if (has(MOD.RECOIL)) { g.recoil = Math.max(0.55, w.kick) * (beam ? 0.5 : 1.25); g.dmg *= 1.25; }
  if (has(MOD.PLUMB)) { g.grav += 0.11; g.dmg *= 1.4; if (!(g.flags & SF.MELEE)) g.life *= 1.3; }
  if (has(MOD.ECHO)) { g.echo = 1; g.dmg *= 0.78; }
  g.cd = Math.max(beam ? 2 : 4, Math.round(g.cd));
  g.life = Math.round(g.life);
  return g;
}

/** Rough sustained damage per second against one target in the open (used for balance reports). */
export function gunDps(g: Gun): number {
  let perPull = g.dmg * g.n * (1 + g.twin) * (1 + g.burst) * (1 + g.echo * 0.5);
  if (g.blast > 0 && g.blastDmg < 1) perPull *= 1 + g.blastDmg * 0.5;
  if (g.flags & SF.RETURN) perPull *= 1.6;
  return (perPull * 60) / g.cd;
}
