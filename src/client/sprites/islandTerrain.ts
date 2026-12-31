import * as THREE from 'three';
import type { BiomeId, StoryIslandId } from '../../shared/types.js';
import { PALETTE } from '../palette.js';
import { PixelBuffer } from '../pixelArt.js';

export type IslandLandmarkKind =
  | 'tradingPost'
  | 'abandonedMast'
  | 'tropicalCairn'
  | 'evergreenTotem'
  | 'arcticSpire'
  | StoryIslandId;

interface BiomeTerrainPalette {
  wetEdge: string;
  beach: string;
  beachShade: string;
  grass: string;
  grassShade: string;
  grassHi: string;
  rock: string;
  rockShade: string;
  cliffSide: string;
  reefOuter: string;
  reefInner: string;
  coralAccent: string;
}

const BIOME_PALETTES: Record<BiomeId, BiomeTerrainPalette> = {
  ocean: {
    wetEdge: '#2f2821',
    beach: '#594531',
    beachShade: '#423325',
    grass: '#685139',
    grassShade: '#54402c',
    grassHi: '#8a6f50',
    rock: '#45484c',
    rockShade: '#2b2d30',
    cliffSide: '#2f2821',
    reefOuter: '#1c3b42',
    reefInner: '#29525c',
    coralAccent: '#695637',
  },
  tropicalSmall: {
    wetEdge: '#8a734b',
    beach: '#c2ab78',
    beachShade: '#a8905f',
    grass: '#637d47',
    grassShade: '#4c6335',
    grassHi: '#7f995c',
    rock: '#6e6a60',
    rockShade: '#4d4a43',
    cliffSide: '#594a36',
    reefOuter: '#214d54',
    reefInner: '#356e70',
    coralAccent: '#8c6b58',
  },
  tropicalLarge: {
    wetEdge: '#826d47',
    beach: '#baa372',
    beachShade: '#9e8759',
    grass: '#587342',
    grassShade: '#425930',
    grassHi: '#759153',
    rock: '#6b675f',
    rockShade: '#474540',
    cliffSide: '#524433',
    reefOuter: '#1e4950',
    reefInner: '#31696b',
    coralAccent: '#9c6858',
  },
  evergreen: {
    wetEdge: '#4a4236',
    beach: '#706350',
    beachShade: '#594e3f',
    grass: '#4c613e',
    grassShade: '#394a2e',
    grassHi: '#647d52',
    rock: '#5c5b57',
    rockShade: '#3d3c39',
    cliffSide: '#3d3830',
    reefOuter: '#1a3e47',
    reefInner: '#2b5963',
    coralAccent: '#546b5c',
  },
  arctic: {
    wetEdge: '#546470',
    beach: '#8e9ea8',
    beachShade: '#70828f',
    grass: '#bcc9d1',
    grassShade: '#9eb0ba',
    grassHi: '#dce5eb',
    rock: '#566470',
    rockShade: '#3b4752',
    cliffSide: '#3d4d59',
    reefOuter: '#1b3947',
    reefInner: '#2f5669',
    coralAccent: '#789cb0',
  },
  story: {
    wetEdge: '#665d4f',
    beach: '#998d75',
    beachShade: '#7d725e',
    grass: '#5e6b4f',
    grassShade: '#47523b',
    grassHi: '#788565',
    rock: '#696863',
    rockShade: '#474642',
    cliffSide: '#423f3a',
    reefOuter: '#1c424d',
    reefInner: '#2e606b',
    coralAccent: '#737d6b',
  },
};

function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/** Deterministic organic polar coastline radius in [0.83, 0.96] for a given angle and variant seed. */
export function sampleCoastRadius(angle: number, seed: number): number {
  const p1 = (seed % 31) * 0.21;
  const p2 = ((seed >> 3) % 29) * 0.24;
  const p3 = ((seed >> 6) % 23) * 0.29;
  const lobe =
    Math.sin(angle * 2 + p1) * 0.045 +
    Math.cos(angle * 3 + p2) * 0.032 +
    Math.sin(angle * 5 + p3) * 0.018;
  return Math.max(0.81, Math.min(0.95, 0.89 + lobe));
}

/**
 * Pure-code 128x128 Don't Starve pixel-art island top terrain:
 * - Organic scalloped coastline with crisp #151210 dark ink outline
 * - Outer wet-sand / tide fringe + shore drop shadow
 * - Dithered beach sand -> biome grass/snow/moss -> central rocky outcrop
 * - Abandoned raft renders weathered broken driftwood planks, rope lashings & nails
 */
export function renderIslandTerrainBuffer(biome: BiomeId, variantSeed: number): PixelBuffer {
  const size = 128;
  const b = new PixelBuffer(size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const pal = BIOME_PALETTES[biome];

  if (biome === 'ocean') {
    // Abandoned sinking raft: weathered crooked driftwood planks + ropes + dark ink seams
    const half = 46;
    const plankH = 11;
    for (let row = 0; row < 8; row++) {
      const y0 = Math.round(cy - half + row * plankH + 2);
      const trimL = Math.round((hash2(row, 1, variantSeed) - 0.5) * 14);
      const trimR = Math.round((hash2(row, 2, variantSeed) - 0.5) * 14);
      const x0 = Math.round(cx - half + 6 + Math.max(0, trimL));
      const x1 = Math.round(cx + half - 6 - Math.max(0, trimR));
      const col = row % 2 === 0 ? PALETTE.woodMid : PALETTE.woodLight;
      const shade = row % 2 === 0 ? PALETTE.woodDark : PALETTE.woodMid;
      b.rect(x0, y0, x1 - x0, plankH - 2, col);
      b.rect(x0, y0 + plankH - 4, x1 - x0, 2, shade);
      b.rect(x0, y0, x1 - x0, 1, PALETTE.woodHi);
      // Plank grain & nails
      for (let gx = x0 + 8; gx < x1 - 8; gx += 18) {
        b.line(gx, y0 + 3, gx + 7, y0 + 3, shade, 1);
      }
      b.rect(x0 + 4, y0 + 3, 2, 2, PALETTE.nail);
      b.rect(x1 - 6, y0 + 3, 2, 2, PALETTE.nail);
      // Ink seam between planks
      b.line(x0, y0 + plankH - 2, x1, y0 + plankH - 2, PALETTE.ink, 1);
    }
    // Cross-beams & hemp rope lashings
    b.rect(cx - 32, cy - 42, 6, 84, PALETTE.woodDark);
    b.rect(cx + 26, cy - 42, 6, 84, PALETTE.woodDark);
    for (const rx of [cx - 32, cx + 26]) {
      for (let ry = cy - 36; ry <= cy + 36; ry += 22) {
        b.rect(rx - 1, ry, 8, 4, PALETTE.ropeMid);
        b.line(rx - 1, ry, rx + 7, ry, PALETTE.ropeHi, 1);
      }
    }
    b.weather(11, variantSeed + 19);
    b.outline(PALETTE.ink, 2);
    return b;
  }

  const maxR = size * 0.48;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const dx = (px + 0.5 - cx) / maxR;
      const dy = (py + 0.5 - cy) / maxR;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const coastR = sampleCoastRadius(ang, variantSeed);

      if (dist > coastR + 0.065) continue;

      // Subtle shore shadow just outside the land rim (biased south-east for 2.5D depth)
      if (dist > coastR) {
        const sunDot = dx * 0.65 + dy * 0.75;
        const shadowBand = sunDot > -0.15 ? 0.06 : 0.025;
        if (dist <= coastR + shadowBand) {
          b.set(px, py, PALETTE.inkDeep, sunDot > 0.1 ? 145 : 95);
        }
        continue;
      }

      const norm = dist / coastR;
      const n1 = hash2(px >> 1, py >> 1, variantSeed + 7);
      const nFine = hash2(px, py, variantSeed + 23);
      const innerWarp =
        Math.sin(ang * 3 + variantSeed * 0.17) * 0.055 +
        Math.cos(ang * 4 - variantSeed * 0.11) * 0.035;

      // Dark coastal ink rim (2px hand-drawn contour)
      if (norm > 0.955) {
        b.set(px, py, PALETTE.ink);
        continue;
      }

      // Wet sand / dark tide line
      if (norm > 0.875 + innerWarp * 0.35) {
        b.set(px, py, nFine > 0.78 ? pal.beachShade : pal.wetEdge);
        continue;
      }

      // Beach / pebble ring with subtle pixel dithering
      const grassEdge = (biome === 'tropicalSmall' ? 0.66 : 0.74) + innerWarp;
      if (norm > grassEdge) {
        const nearShade = dx + dy > 0.35 && n1 > 0.45;
        let col = nearShade ? pal.beachShade : pal.beach;
        if (nFine > 0.93) col = PALETTE.paperDim; // tiny shell/pebble highlight
        else if (nFine < 0.07) col = pal.wetEdge; // dark beach pebble
        b.set(px, py, col);
        continue;
      }

      // Grass/Meadow/Snow plateau transition with hand-inked border dither
      if (norm > grassEdge - 0.032 && (px + py) % 2 === 0) {
        b.set(px, py, pal.grassShade);
        continue;
      }

      // Central rocky outcrop / crag plateau
      const rockEdge = (biome === 'story' ? 0.38 : 0.29) + innerWarp * 0.6;
      if (norm < rockEdge) {
        const isRim = norm > rockEdge - 0.045;
        const southEast = dx * 0.7 + dy * 0.7 > 0.06;
        if (isRim && (px + py) % 2 === 0) {
          b.set(px, py, PALETTE.inkSoft);
        } else {
          b.set(px, py, southEast ? pal.rockShade : pal.rock);
        }
        continue;
      }

      // Lush inner terrain with Don't Starve grass tufts & diagonal crosshatch shadow
      const isSouthEast = dx * 0.65 + dy * 0.75 > 0.22;
      let col = isSouthEast ? pal.grassShade : pal.grass;
      if (!isSouthEast && n1 > 0.74) col = pal.grassHi;
      if (isSouthEast && (px + py) % 4 === 0 && nFine > 0.35) col = pal.grassShade;
      b.set(px, py, col);
    }
  }

  // Add hand-drawn pixel grass blades, pebbles, and rock cracks for crisp craft
  for (let i = 0; i < 34; i++) {
    const a = hash2(i, 11, variantSeed) * Math.PI * 2;
    const r = (0.34 + hash2(i, 17, variantSeed) * 0.34) * maxR;
    const tx = Math.round(cx + Math.cos(a) * r);
    const ty = Math.round(cy + Math.sin(a) * r);
    if (b.alphaAt(tx, ty) > 200) {
      b.set(tx, ty, pal.grassHi);
      b.set(tx + 1, ty - 1, pal.grassHi);
      b.set(tx - 1, ty + 1, pal.grassShade);
    }
  }
  for (let i = 0; i < 18; i++) {
    const a = hash2(i, 29, variantSeed) * Math.PI * 2;
    const r = (0.72 + hash2(i, 31, variantSeed) * 0.12) * maxR;
    const sx = Math.round(cx + Math.cos(a) * r);
    const sy = Math.round(cy + Math.sin(a) * r);
    if (b.alphaAt(sx, sy) > 200) {
      b.rect(sx, sy, 2, 1, pal.wetEdge);
    }
  }

  b.weather(8, variantSeed + 41);
  return b;
}

/**
 * 2.5D Raised Inner Hill / Cliff Terrace cap (96x96 pixel art with thick #151210 ink rim).
 */
export function renderIslandTerraceBuffer(biome: BiomeId, variantSeed: number): PixelBuffer {
  const size = 96;
  const b = new PixelBuffer(size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.44;
  const pal = BIOME_PALETTES[biome];

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const dx = (px + 0.5 - cx) / maxR;
      const dy = (py + 0.5 - cy) / maxR;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const edge = sampleCoastRadius(ang + 0.7, variantSeed + 13) * 0.96;
      if (dist > edge) continue;
      const norm = dist / edge;
      const n = hash2(px >> 1, py >> 1, variantSeed + 71);
      if (norm > 0.92) {
        b.set(px, py, PALETTE.ink);
      } else if (norm > 0.80) {
        // Rocky cliff crown edge
        b.set(px, py, dx + dy > 0 ? pal.rockShade : pal.rock);
      } else {
        const se = dx + dy > 0.25;
        b.set(px, py, se ? pal.grassShade : n > 0.65 ? pal.grassHi : pal.grass);
      }
    }
  }
  b.weather(7, variantSeed + 53);
  return b;
}

/**
 * Animated organic shoreline surf/wave foam ring (128x128, 2 frames).
 * Matches ocean shader & shark wake foam palette (#a9bab3 / #77918e).
 */
export function renderIslandFoamBuffer(variantSeed: number, frame: 0 | 1): PixelBuffer {
  const size = 128;
  const b = new PixelBuffer(size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.42;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const dx = (px + 0.5 - cx) / maxR;
      const dy = (py + 0.5 - cy) / maxR;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const coastR = sampleCoastRadius(ang, variantSeed);
      const waveOffset = Math.sin(ang * 8 + frame * Math.PI + variantSeed) * 0.03;
      const innerR = coastR - 0.03;
      const outerR = coastR + (frame === 0 ? 0.14 : 0.175) + waveOffset;
      if (dist < innerR || dist > outerR) continue;

      const t = (dist - innerR) / Math.max(0.01, outerR - innerR);
      const n = hash2(px >> 1, py >> 1, variantSeed + frame * 37);
      if (t < 0.38) {
        if (n > 0.16) b.set(px, py, PALETTE.foamLight, 215);
      } else if (t < 0.72) {
        if (n > 0.42) b.set(px, py, PALETTE.foamMid, 160);
      } else if (n > 0.68) {
        b.set(px, py, PALETTE.foamLight, 115);
      }
    }
  }
  return b;
}

/**
 * Submerged shallow-water shoal / coral reef texture (128x128).
 */
export function renderIslandReefBuffer(biome: BiomeId, variantSeed: number): PixelBuffer {
  const size = 128;
  const b = new PixelBuffer(size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.48;
  const pal = BIOME_PALETTES[biome];

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const dx = (px + 0.5 - cx) / maxR;
      const dy = (py + 0.5 - cy) / maxR;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const lim = 0.88 + Math.sin(ang * 3 + variantSeed) * 0.07 + Math.cos(ang * 5 - variantSeed) * 0.04;
      if (dist > lim) continue;
      const t = dist / lim;
      const n = hash2(px >> 1, py >> 1, variantSeed + 91);
      if (t > 0.86 && n < 0.45) continue;
      const col = t < 0.62 ? pal.reefInner : pal.reefOuter;
      const alpha = t < 0.68 ? 195 : Math.round((1 - (t - 0.68) / 0.32) * 165);
      b.set(px, py, col, alpha);
      // Subtle seabed sandbars & coral heads
      if (t > 0.42 && t < 0.82 && n > 0.91) {
        b.set(px, py, pal.coralAccent, 185);
      } else if (t > 0.35 && t < 0.78 && n < 0.04) {
        b.set(px, py, PALETTE.foamMid, 120);
      }
    }
  }
  return b;
}

/**
 * Pure-code 48x56 2.5D pixel-art landmarks (Trading Post kiosk, 8 Story monuments, natural cairns).
 * Thick #151210 ink outline + crosshatch weathering unified with raft stations & shark.
 */
export function renderIslandLandmarkBuffer(kind: IslandLandmarkKind, frame: 0 | 1 = 0): PixelBuffer {
  const b = new PixelBuffer(48, 56);

  switch (kind) {
    case 'tradingPost': {
      // Driftwood Trading Post stall with striped ochre/brick awning & hanging lantern!
      b.rect(7, 34, 34, 18, PALETTE.woodMid);
      b.rect(8, 35, 32, 3, PALETTE.woodHi);
      b.line(8, 43, 40, 43, PALETTE.woodDark, 2);
      // Support posts
      b.rect(8, 16, 4, 36, PALETTE.woodDark);
      b.rect(36, 16, 4, 36, PALETTE.woodDark);
      // Striped canvas awning roof
      b.polygon([[3, 18], [8, 8], [40, 8], [45, 18]], '#a6483d');
      for (let sx = 9; sx <= 37; sx += 8) {
        b.rect(sx, 9, 4, 9, '#d4ab5c');
      }
      b.line(4, 18, 44, 18, PALETTE.ink, 2);
      // Counter crates & coin sign
      b.rect(14, 28, 8, 7, PALETTE.woodLight);
      b.rect(25, 29, 9, 6, PALETTE.plasticMid);
      // Hanging golden lantern + coin emblem
      b.ellipse(24, 23, 3.2, 3.5, frame === 0 ? PALETTE.fireCore : '#ffe49e');
      b.rect(19, 39, 10, 7, '#d4ab4e');
      b.rect(22, 41, 4, 3, PALETTE.inkSoft);
      break;
    }
    case 'abandonedMast': {
      // Snapped mast & tattered pale sailcloth
      b.rect(21, 10, 5, 42, PALETTE.woodMid);
      b.rect(22, 10, 2, 42, PALETTE.woodHi);
      b.line(10, 20, 38, 18, PALETTE.woodDark, 3);
      const sway = frame === 0 ? 0 : 2;
      b.polygon([[12, 20], [36, 19], [33 + sway, 37], [24 + sway, 32], [15 + sway, 39]], PALETTE.paperDim);
      b.line(15, 25, 30, 25, PALETTE.woodDark, 1);
      break;
    }
    case 'tropicalCairn': {
      // Weathered stone cairn & driftwood rib landmark
      b.ellipse(24, 46, 14, 7, PALETTE.stoneDark);
      b.ellipse(24, 39, 11, 6, PALETTE.stoneMid);
      b.ellipse(24, 32, 8, 5, PALETTE.stoneLight);
      b.ellipse(24, 26, 5, 3.5, PALETTE.stoneMid);
      b.line(11, 48, 16, 28, PALETTE.woodLight, 2);
      b.line(35, 46, 39, 24, PALETTE.woodMid, 2);
      b.polygon([[39, 24], [45, 27 + frame], [39, 30]], '#c45a50');
      break;
    }
    case 'evergreenTotem': {
      // Mossy rock arch & pine timber marker
      b.rect(12, 22, 7, 30, PALETTE.stoneMid);
      b.rect(29, 22, 7, 30, PALETTE.stoneDark);
      b.rect(9, 16, 30, 8, PALETTE.stoneLight);
      b.ellipse(15, 17, 5, 3, '#4c6e3b');
      b.ellipse(31, 18, 6, 3, '#5d8049');
      b.rect(21, 30, 6, 22, PALETTE.woodMid);
      b.ellipse(24, 28, 4, 4, PALETTE.fireCore);
      break;
    }
    case 'arcticSpire': {
      // Jagged crystalline glacier spire
      b.polygon([[10, 52], [18, 18], [26, 52]], '#7ba3b8');
      b.polygon([[20, 52], [29, 8], [39, 52]], '#a8cadb');
      b.polygon([[25, 52], [29, 11], [35, 52]], '#dceef5');
      b.polygon([[6, 52], [13, 30], [20, 52]], '#5c8296');
      break;
    }
    case 'radioTower': {
      // Tall rusted steel lattice radio tower with blinking beacon
      b.line(12, 52, 22, 10, PALETTE.ironMid, 3);
      b.line(36, 52, 26, 10, PALETTE.ironMid, 3);
      for (let y = 18; y <= 46; y += 9) {
        const half = Math.round(4 + ((y - 10) / 42) * 10);
        b.line(24 - half, y, 24 + half, y, PALETTE.ironHi, 2);
      }
      b.rect(14, 24, 20, 8, '#3f5961');
      b.rect(22, 4, 4, 9, PALETTE.ironHi);
      b.ellipse(24, 5, 3.2, 3.2, frame === 0 ? '#e05a4c' : '#f0cf7d');
      break;
    }
    case 'vasagatan': {
      // Tilted rusted cruise-ship bridge & funnel
      b.polygon([[6, 48], [10, 26], [38, 22], [43, 48]], '#8f4c3b');
      b.rect(13, 18, 22, 12, PALETTE.paperDim);
      b.rect(16, 21, 5, 4, '#243c47');
      b.rect(24, 21, 6, 4, '#243c47');
      b.rect(28, 7, 7, 13, '#a6483d');
      b.rect(28, 9, 7, 3, PALETTE.inkSoft);
      if (frame === 1) b.ellipse(32, 5, 4, 2.5, '#7a7872');
      break;
    }
    case 'balboa': {
      // Forest Ranger timber watchtower
      b.rect(13, 28, 4, 24, PALETTE.woodDark);
      b.rect(31, 28, 4, 24, PALETTE.woodDark);
      b.line(15, 32, 33, 48, PALETTE.woodMid, 2);
      b.line(33, 32, 15, 48, PALETTE.woodMid, 2);
      b.rect(10, 15, 28, 14, PALETTE.woodLight);
      b.rect(14, 19, 20, 6, '#263830');
      b.polygon([[6, 16], [24, 6], [42, 16]], '#4a633b');
      break;
    }
    case 'caravanTown': {
      // Cobbled sheet-metal radar dome & barrel tower
      b.rect(10, 32, 28, 20, '#6e6456');
      b.rect(13, 20, 22, 14, '#4f6d8a');
      b.ellipse(24, 17, 10, 8, PALETTE.ironHi);
      b.line(24, 6, 24, 13, PALETTE.ironMid, 2);
      b.ellipse(24, 6, 2.5, 2.5, frame === 0 ? '#7fe0a3' : '#f0cf7d');
      break;
    }
    case 'tangaroa': {
      // Cracked glass biodome cupola
      b.rect(6, 38, 36, 14, '#7a858c');
      b.ellipse(24, 36, 17, 18, '#5a8f96');
      b.ellipse(22, 32, 12, 13, '#7db8bf');
      b.line(12, 36, 36, 36, PALETTE.ironMid, 2);
      b.line(24, 18, 24, 38, PALETTE.ironMid, 2);
      b.rect(16, 40, 16, 10, '#364d3b');
      break;
    }
    case 'varunaPoint': {
      // Half-submerged yellow construction crane jib
      b.rect(14, 16, 8, 36, '#c49a38');
      b.line(15, 20, 21, 28, PALETTE.inkSoft, 2);
      b.line(15, 32, 21, 40, PALETTE.inkSoft, 2);
      b.line(12, 18, 42, 10, '#d9b148', 4);
      b.line(38, 12, 38, 30 + frame * 2, PALETTE.ironDark, 2);
      b.rect(35, 30 + frame * 2, 6, 5, PALETTE.ironMid);
      break;
    }
    case 'temperance': {
      // Snow-dusted domed observatory
      b.rect(8, 32, 32, 20, '#8e9ea8');
      b.ellipse(24, 28, 15, 13, '#c4d2db');
      b.line(24, 24, 39, 13, PALETTE.ironMid, 4);
      b.rect(17, 38, 14, 14, '#364652');
      b.ellipse(24, 17, 7, 3, '#eef6fc');
      break;
    }
    case 'utopia': {
      // Sunlit green-roofed stone sanctuary spire
      b.rect(10, 32, 28, 20, '#cfc4a8');
      b.rect(14, 20, 20, 14, '#dbd2ba');
      b.polygon([[8, 32], [24, 22], [40, 32]], '#4d7346');
      b.polygon([[13, 20], [24, 5], [35, 20]], '#5e8a55');
      b.ellipse(24, 6, 3.2, 3.2, frame === 0 ? '#f0cf7d' : '#fff0b8');
      b.rect(20, 39, 8, 13, '#54402c');
      break;
    }
  }

  b.weather(7, kind.length * 37 + frame * 13);
  b.crosshatch(18);
  b.outline(PALETTE.ink, 1);
  return b;
}

const islandTerrainCache = new Map<string, THREE.CanvasTexture>();
const islandTerraceCache = new Map<string, THREE.CanvasTexture>();
const islandFoamCache = new Map<string, THREE.CanvasTexture>();
const islandReefCache = new Map<string, THREE.CanvasTexture>();
const islandLandmarkCache = new Map<string, THREE.CanvasTexture>();

export function getIslandCliffColor(biome: BiomeId): string {
  return BIOME_PALETTES[biome].cliffSide;
}

export function getIslandTerrainTexture(biome: BiomeId, seed: number): THREE.CanvasTexture {
  const variant = Math.abs(seed) % 8;
  const k = `${biome}_${variant}`;
  let tex = islandTerrainCache.get(k);
  if (!tex) {
    tex = renderIslandTerrainBuffer(biome, variant + 1).toTexture();
    islandTerrainCache.set(k, tex);
  }
  return tex;
}

export function getIslandTerraceTexture(biome: BiomeId, seed: number): THREE.CanvasTexture {
  const variant = Math.abs(seed) % 8;
  const k = `${biome}_${variant}`;
  let tex = islandTerraceCache.get(k);
  if (!tex) {
    tex = renderIslandTerraceBuffer(biome, variant + 1).toTexture();
    islandTerraceCache.set(k, tex);
  }
  return tex;
}

export function getIslandFoamTexture(seed: number, frame: 0 | 1): THREE.CanvasTexture {
  const variant = Math.abs(seed) % 8;
  const k = `${variant}_${frame}`;
  let tex = islandFoamCache.get(k);
  if (!tex) {
    tex = renderIslandFoamBuffer(variant + 1, frame).toTexture();
    islandFoamCache.set(k, tex);
  }
  return tex;
}

export function getIslandReefTexture(biome: BiomeId, seed: number): THREE.CanvasTexture {
  const variant = Math.abs(seed) % 4;
  const k = `${biome}_${variant}`;
  let tex = islandReefCache.get(k);
  if (!tex) {
    tex = renderIslandReefBuffer(biome, variant + 1).toTexture();
    islandReefCache.set(k, tex);
  }
  return tex;
}

export function getIslandLandmarkTexture(
  kind: IslandLandmarkKind,
  frame: 0 | 1 = 0
): THREE.CanvasTexture {
  const k = `${kind}_${frame}`;
  let tex = islandLandmarkCache.get(k);
  if (!tex) {
    tex = renderIslandLandmarkBuffer(kind, frame).toTexture();
    islandLandmarkCache.set(k, tex);
  }
  return tex;
}

export function disposeIslandTerrainCache(): void {
  for (const t of islandTerrainCache.values()) t.dispose();
  for (const t of islandTerraceCache.values()) t.dispose();
  for (const t of islandFoamCache.values()) t.dispose();
  for (const t of islandReefCache.values()) t.dispose();
  for (const t of islandLandmarkCache.values()) t.dispose();
  islandTerrainCache.clear();
  islandTerraceCache.clear();
  islandFoamCache.clear();
  islandReefCache.clear();
  islandLandmarkCache.clear();
}
