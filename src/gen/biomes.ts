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
  { id: 3, key: 'gale', name: 'Gale Reach', rule: 'A steady wind carries everything', cls: 'W', dark: false },
  { id: 4, key: 'sunken', name: 'Sunken Archive', rule: 'Flooded halls: swim and float', cls: 'N', dark: false },
  { id: 5, key: 'forge', name: 'Cinder Foundry', rule: 'Moving belts drag you along', cls: 'N', dark: false },
];
