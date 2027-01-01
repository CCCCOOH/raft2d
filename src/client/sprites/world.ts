import * as THREE from 'three';
import type { WorldNode } from '../../shared/types.js';
import { PALETTE } from '../palette.js';
import { PixelBuffer } from '../pixelArt.js';

export type WorldNodeDrawer = (b: PixelBuffer, frame: 0 | 1) => void;

function drawIslandFlower(b: PixelBuffer, petal: string, shade: string, center: string): void {
  b.line(18, 22, 18, 37, PALETTE.leafDark, 2);
  b.line(18, 31, 13, 27, PALETTE.leafMid, 2);
  b.line(18, 33, 23, 29, PALETTE.leafLight, 2);
  b.ellipse(18, 16, 4, 3.5, petal);
  b.ellipse(13, 20, 4, 3.5, shade);
  b.ellipse(23, 20, 4, 3.5, petal);
  b.ellipse(15, 25, 3.5, 3.5, shade);
  b.ellipse(21, 25, 3.5, 3.5, petal);
  b.ellipse(18, 20, 3, 3, center);
}

function drawSeabedOre(b: PixelBuffer, rock: string, rockDark: string, vein: string, hi: string): void {
  b.polygon([[6, 35], [7, 25], [14, 19], [23, 20], [29, 27], [28, 36]], rock);
  b.polygon([[12, 36], [28, 28], [28, 36]], rockDark);
  b.rect(11, 24, 5, 4, vein);
  b.rect(19, 26, 6, 4, vein);
  b.rect(15, 30, 5, 3, vein);
  b.set(12, 24, hi);
  b.set(20, 26, hi);
}

export const WORLD_NODE_DRAWERS: Record<WorldNode['kind'], WorldNodeDrawer> = {
  palm: (b) => {
    // Segmented curving palm trunk with root flare & layered canopy
    b.ellipse(16, 39, 5, 2.2, PALETTE.woodDark);
    b.line(16, 39, 13, 29, PALETTE.woodMid, 5);
    b.line(13, 29, 17, 17, PALETTE.woodLight, 4);
    b.line(12, 34, 17, 34, PALETTE.woodDark, 1);
    b.line(12, 28, 16, 28, PALETTE.woodDark, 1);
    b.line(14, 23, 18, 23, PALETTE.woodDark, 1);
    b.line(15, 19, 19, 19, PALETTE.woodDark, 1);
    b.ellipse(9, 15, 9, 4, PALETTE.leafDark);
    b.ellipse(26, 15, 9, 4, PALETTE.leafDark);
    b.ellipse(10, 13, 9, 4, PALETTE.leafMid);
    b.ellipse(25, 13, 9, 4, PALETTE.leafMid);
    b.ellipse(18, 10, 11, 4.8, PALETTE.leafLight);
    b.ellipse(17, 8, 7, 2.8, PALETTE.leafHi);
    b.ellipse(15, 18, 2.6, 2.8, '#6e4e32');
    b.ellipse(20, 18, 2.6, 2.8, '#7d5b3b');
    b.set(14, 17, '#a8815b');
    b.set(19, 17, '#a8815b');
  },
  mango: (b) => {
    b.ellipse(18, 39, 5.5, 2.2, PALETTE.woodDark);
    b.rect(15, 22, 6, 17, PALETTE.woodMid);
    b.rect(16, 22, 2, 17, PALETTE.woodLight);
    b.ellipse(18, 17, 14, 10.5, '#335229');
    b.ellipse(16, 14, 11.5, 8, PALETTE.leafMid);
    b.ellipse(14, 11, 7.5, 4.8, PALETTE.leafLight);
    b.ellipse(13, 9, 4.5, 2.6, PALETTE.leafHi);
    b.ellipse(11, 19, 2.6, 3.1, '#cf9546');
    b.ellipse(23, 18, 2.6, 3.1, '#d97a46');
    b.ellipse(18, 21, 2.6, 3.1, '#cf9546');
    b.set(10, 18, '#f0cf7d');
    b.set(22, 17, '#f0b87d');
  },
  pine: (b) => {
    b.ellipse(18, 39, 5, 2, PALETTE.woodDark);
    b.rect(15, 29, 6, 10, PALETTE.woodDark);
    b.rect(16, 29, 2, 10, PALETTE.woodMid);
    b.polygon([[4, 31], [18, 16], [32, 31]], '#243b26');
    b.polygon([[6, 30], [18, 17], [24, 30]], '#314f33');
    b.polygon([[6, 23], [18, 10], [30, 23]], '#2e4a30');
    b.polygon([[8, 22], [18, 11], [23, 22]], '#416643');
    b.polygon([[9, 15], [18, 3], [27, 15]], '#3c5e3e');
    b.polygon([[11, 14], [18, 4], [21, 14]], '#578259');
    b.line(18, 4, 12, 14, '#7ba67c', 1);
    b.line(17, 11, 10, 21, '#68916a', 1);
  },
  bananaTree: (b) => {
    b.line(17, 38, 16, 25, '#596e3c', 5);
    b.line(16, 25, 19, 15, '#6e8749', 4);
    b.ellipse(9, 14, 9, 4, '#4d7a3e');
    b.ellipse(27, 14, 9, 4, '#4d7a3e');
    b.ellipse(18, 9, 11, 4.5, PALETTE.leafLight);
    b.ellipse(18, 7, 6, 2, PALETTE.leafHi);
    // Hanging golden banana bunch
    b.rect(13, 18, 3, 6, '#dbb84b');
    b.rect(17, 19, 3, 6, '#e8ca5e');
    b.rect(21, 18, 3, 5, '#c9a43c');
    b.line(14, 24, 22, 24, '#6e4e24', 1);
  },
  watermelon: (b) => {
    b.ellipse(18, 30, 10, 8, '#4c733d');
    b.line(12, 23, 12, 37, '#2d4724', 2);
    b.line(18, 22, 18, 38, '#6e995b', 2);
    b.line(24, 23, 24, 37, '#2d4724', 2);
    b.line(18, 21, 23, 17, PALETTE.leafLight, 2);
  },
  pineapple: (b) => {
    b.line(18, 13, 12, 21, PALETTE.leafLight, 2);
    b.line(18, 11, 18, 21, PALETTE.leafMid, 3);
    b.line(18, 13, 24, 21, PALETTE.leafLight, 2);
    b.ellipse(18, 29, 7, 8, '#cfab4e');
    b.line(13, 25, 23, 33, '#8f6b24', 1);
    b.line(23, 25, 13, 33, '#8f6b24', 1);
  },
  redBerry: (b) => {
    b.ellipse(18, 29, 12, 9, '#3d5932');
    b.ellipse(16, 26, 9, 6, PALETTE.leafMid);
    b.ellipse(12, 28, 2.5, 2.5, '#b84249');
    b.ellipse(20, 26, 2.5, 2.5, '#c94c54');
    b.ellipse(24, 30, 2.5, 2.5, '#a6383f');
    b.ellipse(16, 32, 2.5, 2.5, '#b84249');
  },
  strawberry: (b) => {
    b.ellipse(18, 31, 11, 7, '#3f6334');
    b.ellipse(15, 28, 8, 5, PALETTE.leafMid);
    b.polygon([[11, 29], [16, 29], [13, 35]], '#cf4a54');
    b.polygon([[19, 27], [25, 27], [22, 34]], '#d9545e');
    b.set(13, 31, '#f2d98c');
    b.set(21, 30, '#f2d98c');
    b.set(23, 31, '#f2d98c');
  },
  mushroom: (b) => {
    b.rect(11, 28, 4, 9, '#d6ccb8');
    b.ellipse(13, 27, 7, 4.5, '#9e473f');
    b.set(10, 26, PALETTE.paperWhite);
    b.set(15, 25, PALETTE.paperWhite);
    b.rect(22, 30, 4, 7, '#cfc4ad');
    b.ellipse(24, 29, 6, 4, '#b5564d');
    b.set(22, 28, PALETTE.paperWhite);
    b.set(26, 28, PALETTE.paperWhite);
  },
  turmeric: (b) => {
    b.line(18, 34, 10, 21, '#4c753d', 2);
    b.line(18, 34, 18, 17, '#64944e', 3);
    b.line(18, 34, 26, 22, '#4c753d', 2);
    b.ellipse(15, 34, 5, 3.2, '#cc9c3b');
    b.ellipse(22, 35, 4.5, 2.8, '#dba944');
    b.set(14, 33, '#f2d479');
  },
  chili: (b) => {
    b.ellipse(18, 29, 10, 8, '#3b5e31');
    b.ellipse(16, 26, 8, 5, PALETTE.leafMid);
    b.line(12, 27, 10, 34, '#cf3e32', 3);
    b.line(19, 25, 21, 33, '#e04a3d', 3);
    b.line(25, 28, 27, 34, '#b83228', 2);
    b.set(19, 24, '#6e964a');
  },
  flowerRed: (b) => drawIslandFlower(b, '#c45a50', '#963b33', PALETTE.fireCore),
  flowerYellow: (b) => drawIslandFlower(b, '#d9b54c', '#ab892c', '#7a4b21'),
  flowerBlue: (b) => drawIslandFlower(b, '#5e8ab5', '#3e6287', PALETTE.fireCore),
  flowerWhite: (b) => drawIslandFlower(b, '#ebe4d8', '#c2b9aa', '#cfa042'),
  flowerBlack: (b) => drawIslandFlower(b, '#47423e', '#2b2826', '#9e8a6b'),
  dirt: (b) => {
    b.polygon([[5, 36], [11, 24], [25, 23], [31, 36]], '#5e4934');
    b.polygon([[10, 35], [18, 24], [26, 35]], '#7a5f44');
    b.rect(14, 29, 3, 2, PALETTE.stoneLight);
    b.rect(21, 31, 2, 2, '#3d2e20');
  },
  treasure: (b, frame) => {
    // Subtle disturbed earth/sand mound with protruding metal corner & gleam pulse
    b.polygon([[6, 37], [12, 28], [24, 28], [30, 37]], '#7a6345');
    b.polygon([[10, 36], [17, 29], [25, 36]], '#997e59');
    b.rect(15, 29, 7, 4, '#b89444');
    b.rect(17, 30, 3, 2, PALETTE.ironMid);
    const s = frame === 0 ? 2 : 4;
    b.line(18 - s, 23, 18 + s, 23, '#f0e2a8', 1);
    b.line(18, 23 - s, 18, 23 + s, '#f0e2a8', 1);
  },
  beeSwarm: (b, frame) => {
    const o = frame === 0 ? 0 : 2;
    const pts: Array<[number, number]> = [
      [11, 18 + o],
      [22, 14 - o],
      [17, 24 - o],
      [25, 23 + o],
      [13, 28 + o],
    ];
    for (const [x, y] of pts) {
      b.ellipse(x, y, 2.5, 1.8, '#e0b838');
      b.set(x, y, PALETTE.ink);
      b.set(x, y - 2, PALETTE.paperWhite);
    }
  },
  crate: (b) => {
    b.rect(8, 19, 20, 18, PALETTE.woodMid);
    b.rect(9, 20, 18, 3, PALETTE.woodHi);
    b.line(9, 20, 27, 36, PALETTE.woodDark, 2);
    b.line(27, 20, 9, 36, PALETTE.woodDark, 2);
    b.rect(15, 26, 6, 4, '#d4ab4e');
  },
  driftwoodPile: (b) => {
    b.line(6, 34, 29, 29, PALETTE.woodDark, 5);
    b.line(9, 27, 31, 35, PALETTE.woodMid, 5);
    b.line(8, 31, 25, 23, PALETTE.woodLight, 4);
    b.rect(16, 27, 5, 3, PALETTE.ropeMid);
    b.line(15, 28, 21, 28, PALETTE.ropeHi, 1);
    b.rect(24, 31, 4, 3, PALETTE.plasticMid);
  },
  campfire: (b, frame) => {
    // Stone ring + crossed charred logs + flickering pixel flame
    b.ellipse(18, 33, 12, 5.5, PALETTE.stoneDark);
    b.ellipse(11, 34, 3.5, 2.5, PALETTE.stoneMid);
    b.ellipse(25, 34, 3.5, 2.5, PALETTE.stoneMid);
    b.ellipse(18, 36, 4, 2.5, PALETTE.stoneLight);
    b.line(11, 32, 25, 29, PALETTE.woodDark, 3);
    b.line(25, 32, 11, 29, PALETTE.woodMid, 3);
    const sway = frame === 0 ? -1 : 1;
    b.polygon([[12, 31], [18 + sway, 13], [24, 31]], '#d45a32');
    b.polygon([[14, 31], [18 - sway, 18], [22, 31]], PALETTE.fireMid);
    b.polygon([[16, 31], [18, 22 + frame], [20, 31]], PALETTE.fireCore);
  },
  caveEntrance: (b, frame) => {
    // Craggy stone arch with shadowed cavern interior, timber prop & glowing crystal glint
    b.polygon([[3, 39], [6, 15], [14, 8], [23, 8], [30, 15], [33, 39]], PALETTE.stoneMid);
    b.polygon([[19, 39], [30, 16], [33, 39]], PALETTE.stoneDark);
    b.polygon([[7, 16], [15, 9], [22, 11], [12, 18]], PALETTE.stoneLight);
    b.polygon([[9, 39], [10, 21], [18, 15], [26, 21], [27, 39]], '#161414');
    b.polygon([[12, 39], [13, 24], [18, 19], [23, 24], [24, 39]], '#0a0909');
    b.rect(10, 21, 3, 18, PALETTE.woodDark);
    b.rect(23, 21, 3, 18, PALETTE.woodDark);
    b.rect(10, 20, 16, 3, PALETTE.woodMid);
    b.ellipse(11, 13, 4, 2.5, '#4b6b3a');
    b.ellipse(25, 14, 3.5, 2.2, '#5a7d46');
    b.ellipse(18, 31, 2.4, 2.4, frame === 0 ? '#7fd4c9' : '#c9f2ed');
  },
  sand: (b) => drawSeabedOre(b, '#ccb88a', '#9e8b61', '#e6d6ae', PALETTE.paperWhite),
  clay: (b) => drawSeabedOre(b, '#b07b63', '#7d523f', '#cfa089', '#ebd0c1'),
  stone: (b) => drawSeabedOre(b, PALETTE.stoneMid, PALETTE.stoneDark, PALETTE.stoneLight, PALETTE.paperWhite),
  scrap: (b) => {
    b.polygon([[7, 34], [9, 22], [26, 23], [28, 34]], PALETTE.ironMid);
    b.rect(13, 25, 9, 5, PALETTE.capRust);
    b.line(10, 24, 24, 24, PALETTE.ironHi, 1);
  },
  metalOre: (b) => drawSeabedOre(b, PALETTE.stoneMid, PALETTE.stoneDark, '#82a0b5', '#eef6fc'),
  copperOre: (b) => drawSeabedOre(b, PALETTE.stoneMid, PALETTE.stoneDark, '#cf8150', '#f5caa8'),
  titaniumNode: (b) => drawSeabedOre(b, '#3e4d59', '#253038', '#8eb6d4', '#eef7ff'),
  seaweed: (b, frame) => {
    const sw = frame === 0 ? -2 : 2;
    b.line(12, 38, 12 + sw, 14, '#365e34', 3);
    b.line(18, 38, 18 - sw, 10, '#4f854b', 3);
    b.line(24, 38, 24 + sw, 16, '#3e6e3b', 3);
    b.line(18 - sw, 14, 18 - sw, 26, '#75ad70', 1);
  },
  giantClam: (b, frame) => {
    // Open fluted purple-slate shell revealing luminous pearl!
    b.ellipse(18, 31, 12, 6, '#5c586b');
    b.ellipse(18, 23 + frame, 11, 5, '#7a758c');
    b.line(12, 20 + frame, 14, 28, '#444052', 1);
    b.line(18, 19 + frame, 18, 28, '#444052', 1);
    b.line(24, 20 + frame, 22, 28, '#444052', 1);
    b.ellipse(18, 28, 4.2, 4.2, '#f2ede4');
    b.set(17, 26, '#ffffff');
  },
  coral: (b, frame) => {
    const sw = frame === 0 ? 0 : 1;
    b.ellipse(18, 35, 10, 4, '#594f47');
    b.line(14, 34, 10 + sw, 18, '#c96b5b', 3);
    b.line(12, 26, 7 + sw, 21, '#db8272', 2);
    b.line(18, 34, 19 - sw, 15, '#d97c66', 3);
    b.line(19, 23, 24 - sw, 18, '#e89884', 2);
    b.line(23, 34, 27 + sw, 22, '#b35749', 3);
  },
  vineBarrier: (b) => {
    b.rect(5, 8, 26, 30, '#364d27');
    b.line(6, 12, 30, 34, '#567a3e', 3);
    b.line(30, 12, 6, 34, '#476932', 3);
    b.line(6, 24, 30, 18, '#6e9652', 2);
    b.ellipse(11, 18, 2, 2, '#9c4c44');
    b.ellipse(25, 28, 2, 2, '#9c4c44');
  },
  storyConsole: (b, frame) => {
    b.rect(6, 10, 24, 28, PALETTE.ironMid);
    b.rect(7, 11, 22, 4, PALETTE.ironHi);
    b.rect(9, 15, 18, 11, '#183d36');
    b.line(11, 21, 15, 18 + frame * 2, '#7fe0a3', 1);
    b.line(15, 18 + frame * 2, 20, 23 - frame * 2, '#7fe0a3', 1);
    b.line(20, 23 - frame * 2, 25, 19, '#7fe0a3', 1);
    b.rect(10, 29, 4, 3, '#c94c40');
    b.rect(16, 29, 4, 3, '#e0b84c');
    b.rect(22, 29, 4, 3, '#6bd48c');
  },
  storyLoot: (b) => {
    b.rect(7, 18, 22, 18, '#4f6d8a');
    b.rect(8, 19, 20, 4, '#7292b0');
    b.rect(14, 25, 8, 5, '#e0b84c');
    b.rect(13, 14, 10, 4, PALETTE.ironHi);
  },
  relayStation: (b, frame) => {
    b.rect(10, 22, 16, 16, PALETTE.ironMid);
    b.rect(16, 5, 4, 18, PALETTE.ironHi);
    b.line(10, 10, 26, 10, PALETTE.ironHi, 2);
    b.ellipse(18, 5, 2.5, 2.5, frame === 0 ? '#7fe0a3' : '#f0cf7d');
    b.rect(13, 26, 10, 6, '#28594f');
  },
  waterPump: (b, frame) => {
    b.rect(9, 14, 18, 23, '#a6483d');
    b.rect(10, 15, 16, 4, '#c96b5f');
    b.rect(14, 22, 8, 8, PALETTE.ironMid);
    b.line(26, 20, 31, 20 + frame * 2, PALETTE.waterLight, 2);
    b.rect(15, 8, 6, 6, '#d4ab4e');
  },
  generator: (b, frame) => {
    b.rect(6, 15, 24, 22, '#5c7868');
    b.rect(8, 17, 12, 10, PALETTE.ironDark);
    b.ellipse(24, 25, 4, 4, '#d4ab4e');
    if (frame === 1) {
      b.line(11, 20, 14, 24, '#f0cf6e', 2);
      b.line(14, 24, 17, 20, '#f0cf6e', 2);
    }
  },
  pillarTarget: (b) => {
    // Cracked underwater concrete pillar with hazard stripes!
    b.rect(9, 6, 18, 32, '#8c8c85');
    b.rect(10, 7, 4, 30, '#aba9a0');
    b.rect(9, 14, 18, 4, '#d4ab4e');
    b.line(12, 14, 15, 17, PALETTE.ink, 2);
    b.line(20, 14, 23, 17, PALETTE.ink, 2);
    // Cracks signaling rhino shark ram weakpoint
    b.line(14, 22, 19, 27, PALETTE.ink, 2);
    b.line(19, 27, 15, 33, PALETTE.ink, 2);
  },
  bridgeGear: (b, frame) => {
    b.rect(8, 20, 20, 17, PALETTE.ironMid);
    b.ellipse(15, 18, 7, 7, '#c49a4c');
    b.ellipse(23, 24, 5.5, 5.5, '#a88038');
    if (frame === 0) {
      b.line(15, 10, 15, 26, '#e8c474', 2);
      b.line(7, 18, 23, 18, '#e8c474', 2);
    } else {
      b.line(10, 13, 20, 23, '#e8c474', 2);
      b.line(20, 13, 10, 23, '#e8c474', 2);
    }
    b.ellipse(15, 18, 2.5, 2.5, PALETTE.ironDark);
  },
};

export function renderWorldNodeBuffer(kind: WorldNode['kind'], frame: 0 | 1 = 0): PixelBuffer {
  const b = new PixelBuffer(36, 42);
  WORLD_NODE_DRAWERS[kind](b, frame);
  b.weather(8, kind.length * 29 + frame * 17);
  b.crosshatch(16);
  b.outline(PALETTE.ink, 1);
  return b;
}

const nodeTexCache = new Map<string, THREE.CanvasTexture>();

export function getWorldNodeTexture(kind: WorldNode['kind'], frame: 0 | 1 = 0): THREE.CanvasTexture {
  const k = `${kind}_${frame}`;
  const cached = nodeTexCache.get(k);
  if (cached) return cached;
  const tex = renderWorldNodeBuffer(kind, frame).toTexture();
  nodeTexCache.set(k, tex);
  return tex;
}

export function drawWorldNodeSprite(kind: WorldNode['kind']): THREE.CanvasTexture {
  return getWorldNodeTexture(kind, 0);
}


// ---------------------------------------------------------------------------
// 2F Elevated Floor Deck Textures (same pixel density / palette / plank pitch
// as 1F raftTiles, with a dark-gold rim bevel for 2F readability)
// ---------------------------------------------------------------------------
const elevatedFloorTexCache = new Map<string, THREE.CanvasTexture>();

export const ELEVATED_FLOOR_VARIANTS = 4;

export function renderElevatedFloorBuffer(seed: number, variant = 0): PixelBuffer {
  const v = ((Math.floor(variant) % ELEVATED_FLOOR_VARIANTS) + ELEVATED_FLOOR_VARIANTS) % ELEVATED_FLOOR_VARIANTS;
  const s = Math.abs(Math.floor(seed)) + v * 17;
  const S = 64;
  const buf = new PixelBuffer(S, S);
  const plankCount = 5;
  const ph = S / plankCount;
  const tones = [PALETTE.woodMid, PALETTE.woodLight, PALETTE.woodMid, PALETTE.woodDark];

  for (let p = 0; p < plankCount; p++) {
    const y0 = Math.round(p * ph);
    const y1 = Math.round((p + 1) * ph);
    const base = tones[(p + s) % tones.length];
    buf.rect(1, y0 + 1, S - 2, y1 - y0 - 2, base);

    // Longitudinal grain streaks (identical density to 1F raft tiles)
    for (let g = 0; g < 6; g++) {
      const gy = y0 + 2 + ((p * 7 + g * 3 + s) % Math.max(2, y1 - y0 - 4));
      const gx = 3 + ((s * 13 + g * 19 + p * 5) % (S - 18));
      const gw = 8 + ((g * 7 + s) % 16);
      const col = g % 2 === 0 ? PALETTE.woodDark : PALETTE.woodHi;
      buf.line(gx, gy, Math.min(S - 4, gx + gw), gy, col, 1);
    }

    // Staggered plank butt-joint seam + nails
    const splitX = 16 + ((p * 23 + s * 11) % 30);
    buf.line(splitX, y0 + 1, splitX, y1 - 1, PALETTE.inkSoft, 1);
    buf.rect(splitX - 3, y0 + 3, 2, 2, PALETTE.nail);
    buf.rect(splitX - 3, y1 - 5, 2, 2, PALETTE.nail);
    buf.rect(splitX + 2, y0 + 3, 2, 2, PALETTE.nail);
    buf.rect(splitX + 2, y1 - 5, 2, 2, PALETTE.nail);

    // Occasional wood knot
    if ((p + s) % 3 === 0) {
      const kx = 10 + ((s * 17 + p * 29) % 44);
      const ky = Math.round((y0 + y1) / 2);
      buf.ellipse(kx, ky, 3, 1.8, PALETTE.woodDark);
      buf.set(kx, ky, PALETTE.inkSoft);
    }

    // Dark ink groove between planks (same pitch)
    buf.line(0, y0, S - 1, y0, PALETTE.ink, 1);
  }
  buf.line(0, S - 1, S - 1, S - 1, PALETTE.ink, 1);

  // Outer ink border + dark-gold 2F trim bevel
  buf.rect(0, 0, S, 2, PALETTE.ink);
  buf.rect(0, S - 2, S, 2, PALETTE.ink);
  buf.rect(0, 0, 2, S, PALETTE.ink);
  buf.rect(S - 2, 0, 2, S, PALETTE.ink);
  buf.rect(3, 3, S - 6, 2, PALETTE.ropeDark);
  buf.rect(3, 3, 2, S - 6, PALETTE.ropeDark);
  buf.rect(3, S - 5, S - 6, 2, PALETTE.ropeMid);
  buf.rect(S - 5, 3, 2, S - 6, PALETTE.ropeMid);
  // Corner brass rivets
  for (const [rx, ry] of [[7, 7], [S - 9, 7], [7, S - 9], [S - 9, S - 9]] as const) {
    buf.rect(rx, ry, 2, 2, PALETTE.ropeHi);
    buf.set(rx + 1, ry + 1, PALETTE.nail);
  }
  // Subtle worn edge darkening matching 1F damp bevel
  buf.rect(3, S - 7, S - 6, 2, PALETTE.woodWet, 90);

  // Variant-specific wear: scuffs / patched nail lines
  if (v === 1) {
    buf.line(12, 18, 22, 28, PALETTE.woodDark, 1);
    buf.line(40, 34, 52, 34, PALETTE.woodHi, 1);
  } else if (v === 2) {
    buf.line(18, 40, 30, 46, PALETTE.woodDark, 1);
    buf.set(46, 16, PALETTE.woodDark);
    buf.set(47, 17, PALETTE.woodDark);
  } else if (v === 3) {
    buf.line(8, 44, 16, 52, PALETTE.woodDark, 1);
    buf.line(44, 10, 52, 18, PALETTE.woodHi, 1);
  }

  return buf;
}

export function getElevatedFloorTexture(
  seed: number,
  variant = 0
): THREE.CanvasTexture {
  const v = ((Math.floor(variant) % ELEVATED_FLOOR_VARIANTS) + ELEVATED_FLOOR_VARIANTS) % ELEVATED_FLOOR_VARIANTS;
  const s = Math.abs(Math.floor(seed)) + v * 17;
  const key = `elev_${s}_${v}`;
  const cached = elevatedFloorTexCache.get(key);
  if (cached) return cached;
  const tex = renderElevatedFloorBuffer(seed, variant).toTexture();
  elevatedFloorTexCache.set(key, tex);
  return tex;
}

export function disposeElevatedFloorCache(): void {
  for (const tex of elevatedFloorTexCache.values()) tex.dispose();
  elevatedFloorTexCache.clear();
}

export function disposeWorldSpriteCache(): void {
  for (const tex of nodeTexCache.values()) tex.dispose();
  nodeTexCache.clear();
  disposeElevatedFloorCache();
}
