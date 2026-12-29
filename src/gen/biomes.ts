// Biomes: each changes a physical rule as well as the look, the enemies and the music.
export interface BiomeDef {
  id: number; key: string; name: string; rule: string;
  cls: string; // physics class: N normal, L low gravity, W wind
  dark: boolean;
}
export const BIOMES: BiomeDef[] = [
  { id: 0, key: 'moss', name: 'Mossgrave', rule: 'Springcaps fling you upward', cls: 'N', dark: false },
  { id: 1, key: 'sky', name: 'Skyvault', rule: 'Gravity is weak', cls: 'L', dark: false },
  { id: 2, key: 'umbra', name: 'Umbral Deep', rule: 'Darkness: you see only what is lit', cls: 'N', dark: true },
  { id: 3, key: 'gale', name: 'Gale Reach', rule: 'Wind pushes you in the air, less as you walk', cls: 'W', dark: false },
  { id: 4, key: 'sunken', name: 'Sunken Archive', rule: 'Flooded halls: swim and float', cls: 'N', dark: false },
  { id: 5, key: 'forge', name: 'Cinder Foundry', rule: 'Moving belts drag you along', cls: 'N', dark: false },
];

/**
 * What a light marks (LightDef.c). Every room of every biome carries lights; in a dark biome the renderer
 * shows only what lies inside a light or near the player, elsewhere it may use them as glows. The index
 * says what the light is for; the renderer chooses the tint (per biome if it likes).
 *   0 DOOR     a doorway
 *   1 WAY      a lamp along the way between doors, and from doors to an obstacle
 *   2 GATE     an obstacle: both of its mouths, and lamps through its inside
 *   3 PICKUP   something to collect
 *   4 PLATE    a pressure plate (shutter or hatch)
 *   5 HAZARD   spikes outside an obstacle
 *   6 FEATURE  the room's own spot: start, shrine, cache, arena centre
 */
export const LIGHT = { DOOR: 0, WAY: 1, GATE: 2, PICKUP: 3, PLATE: 4, HAZARD: 5, FEATURE: 6 } as const;
/** How far the player's own glow reaches in a dark room, px (the renderer's radius; the lamps are spaced for it). */
export const PLAYER_GLOW = 56;
