// Colour and the rules it follows everywhere:
//   hot red / magenta  = it hurts (spikes, rifts, enemy shots, beams, sweeps)
//   red-orange eye     = an enemy
//   cool white / cyan  = you and what you fire, and ability shrines
//   gold               = loot; green = health
//   everything else (terrain, backdrop, decoration) stays dark and muted so those four always read first.
export interface Skin {
  key: string;
  sky0: string; sky1: string; // backdrop gradient, top and bottom
  far: string; mid: string; // backdrop silhouettes
  rock: string; rockDark: string; rockDeep: string; seam: string; // terrain, by depth from open air
  rim: string; rimLight: string; // lit edges of terrain
  accent: string; // small growths and details on terrain
  mote: string; // drifting particles
  foeA: string; foeB: string; foeLine: string; // enemy bodies: main, shade, outline
  plank: string; plankDark: string;
  glow: string; // window / lamp colour in the backdrop
  pattern: number; // 0 stones, 1 blocks, 2 facets, 3 strata, 4 bricks, 5 plates
}

export const SKINS: Skin[] = [
  { key: 'moss', sky0: '#0b1512', sky1: '#16291f', far: '#11241b', mid: '#183124', rock: '#2f4038', rockDark: '#232f2a', rockDeep: '#1a2420', seam: '#1b2622',
    rim: '#6aa856', rimLight: '#a9dc7c', accent: '#86c966', mote: '#d6f0a8', foeA: '#8a68a6', foeB: '#573f6c', foeLine: '#1d1426', plank: '#8a6a44', plankDark: '#59432b', glow: '#c9f08a', pattern: 0 },
  { key: 'sky', sky0: '#121a3a', sky1: '#5a4a80', far: '#27325e', mid: '#36407a', rock: '#3c4466', rockDark: '#2c3250', rockDeep: '#222741', seam: '#252a44',
    rim: '#dfe2f4', rimLight: '#ffffff', accent: '#ffd9a0', mote: '#fff3d0', foeA: '#c4714c', foeB: '#7c4230', foeLine: '#2a130c', plank: '#c9b79a', plankDark: '#857862', glow: '#ffe2b0', pattern: 1 },
  { key: 'umbra', sky0: '#07050f', sky1: '#120e26', far: '#17122e', mid: '#211a40', rock: '#322a58', rockDark: '#251f44', rockDeep: '#1a1532', seam: '#1c1736',
    rim: '#5c4ca6', rimLight: '#9d8dff', accent: '#7d6eff', mote: '#8f80ff', foeA: '#3f7d7c', foeB: '#234849', foeLine: '#081414', plank: '#4a4370', plankDark: '#2c2847', glow: '#8f80ff', pattern: 2 },
  { key: 'gale', sky0: '#2b2633', sky1: '#86695a', far: '#6a5449', mid: '#523f38', rock: '#3f3331', rockDark: '#302726', rockDeep: '#261f1e', seam: '#282020',
    rim: '#dcae6c', rimLight: '#ffe2a4', accent: '#f0c880', mote: '#ffe8b8', foeA: '#417092', foeB: '#284960', foeLine: '#0c1a24', plank: '#a8825a', plankDark: '#6e5438', glow: '#ffd08a', pattern: 3 },
  { key: 'sunken', sky0: '#03121a', sky1: '#0b2c36', far: '#0a2731', mid: '#0f3542', rock: '#214854', rockDark: '#17353f', rockDeep: '#122a32', seam: '#143038',
    rim: '#5cbcae', rimLight: '#a4f2e2', accent: '#7fe0d0', mote: '#b8fff2', foeA: '#a680c8', foeB: '#6c4f8a', foeLine: '#1c1028', plank: '#6f8a7c', plankDark: '#43574d', glow: '#8ff0e0', pattern: 4 },
  { key: 'forge', sky0: '#120907', sky1: '#2c130c', far: '#23100a', mid: '#331911', rock: '#403735', rockDark: '#2e2726', rockDeep: '#241e1d', seam: '#262020',
    rim: '#ad9d8c', rimLight: '#e4d6c6', accent: '#ffb84a', mote: '#ffb468', foeA: '#5e9070', foeB: '#375743', foeLine: '#0e1a13', plank: '#7c7672', plankDark: '#4a4644', glow: '#ff9a4a', pattern: 5 },
];

export const C = {
  haz: '#ff3b4f', hazHot: '#ffd9cf', hazDark: '#8a1626', rift: '#ff2fa8', riftDark: '#5a0f4a',
  eshot: '#ff6a3a', eshotCore: '#fff2d8', eye: '#ff5a36', eyeHot: '#fff0c0',
  you: '#f4f0e6', youShade: '#b9b3a6', scarf: '#3fe0ff', scarfDark: '#1f8fb0', shot: '#7af0ff', shotCore: '#ffffff',
  gold: '#ffd24a', goldDark: '#a8791c', ability: '#4af0ff', health: '#6aff8a', healthDark: '#1f8a42', sigil: '#fff2b0',
  brittle: '#d9c38a', brittleDark: '#9a8452', cracked: '#c8834a', crackedDark: '#7a4a26', soil: '#8a6238', soilDark: '#5c3f22', soilDot: '#b88a54',
  steel: '#9fb0c4', steelDark: '#5a6676', steelLight: '#dbe6f2', slick: '#bfe4f4', slickDark: '#7fa8bc', slickLight: '#ffffff',
  bounce: '#b48cff', bounceDark: '#6f4fc0', bounceDot: '#efe4ff',
  belt: '#34343e', beltEdge: '#5a5a68', chevron: '#ffb84a',
  shut: '#c8ccd6', shutDark: '#6e7480', stripe: '#f0c020', lock: '#ff9a3a', plate: '#ffe14a', plateDark: '#8a7414', ring: '#ffffff',
  water: '#2c7fd0', waterTop: '#9fdcff', mist: '#8ff0e0', updraft: '#bfe8ff', ward: '#c8b4ff', chill: '#8fd8ff', ink: '#0a0a10',
};

/** Deterministic 0..1 hash of two integers and a salt. */
export function h2(x: number, y: number, s = 0): number {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1)) | 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) + (((pb >> 16) & 255) - ((pa >> 16) & 255)) * t);
  const g = Math.round(((pa >> 8) & 255) + (((pb >> 8) & 255) - ((pa >> 8) & 255)) * t);
  const bl = Math.round((pa & 255) + ((pb & 255) - (pa & 255)) * t);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
}
export function rgba(hex: string, a: number): string {
  const p = parseInt(hex.slice(1), 16);
  return `rgba(${(p >> 16) & 255},${(p >> 8) & 255},${p & 255},${a})`;
}

type G = CanvasRenderingContext2D;
/** A soft round glow, drawn additively. Sprites are cached per colour. */
const glowCache = new Map<string, HTMLCanvasElement>();
export function glow(g: G, x: number, y: number, r: number, color: string, alpha = 1): void {
  let c = glowCache.get(color);
  if (!c) {
    c = document.createElement('canvas'); c.width = c.height = 64;
    const q = c.getContext('2d')!;
    const gr = q.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, rgba(color, 0.9)); gr.addColorStop(0.35, rgba(color, 0.35)); gr.addColorStop(1, rgba(color, 0));
    q.fillStyle = gr; q.fillRect(0, 0, 64, 64);
    glowCache.set(color, c);
  }
  const old = g.globalCompositeOperation, oa = g.globalAlpha;
  g.globalCompositeOperation = 'lighter'; g.globalAlpha = oa * alpha;
  g.drawImage(c, x - r, y - r, r * 2, r * 2);
  g.globalCompositeOperation = old; g.globalAlpha = oa;
}

export function rr(g: G, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.min(r, w / 2, h / 2);
  g.beginPath(); g.moveTo(x + k, y); g.lineTo(x + w - k, y); g.quadraticCurveTo(x + w, y, x + w, y + k); g.lineTo(x + w, y + h - k);
  g.quadraticCurveTo(x + w, y + h, x + w - k, y + h); g.lineTo(x + k, y + h); g.quadraticCurveTo(x, y + h, x, y + h - k); g.lineTo(x, y + k); g.quadraticCurveTo(x, y, x + k, y); g.closePath();
}
export function poly(g: G, pts: number[]): void {
  g.beginPath(); g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.closePath();
}
