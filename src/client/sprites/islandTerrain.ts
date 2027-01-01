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
  | 'shipwreckHull'
  | 'campsiteTent'
  | 'outpostTower'
  | 'glacierArch'
  | 'ancientRuins'
  | StoryIslandId;

export type IslandDecorKind =
  | 'boulder'
  | 'mossRock'
  | 'iceFloe'
  | 'fernTuft'
  | 'beachGrass'
  | 'dockPier'
  | 'coralDecor'
  | 'driftLog'
  | 'snowDrift'
  | 'pineShrub';

interface BiomeTerrainPalette {
  wetEdge: string;
  beach: string;
  beachHi: string;
  beachShade: string;
  grass: string;
  grassShade: string;
  grassHi: string;
  path: string;
  pathShade: string;
  rock: string;
  rockHi: string;
  rockShade: string;
  cliffTop: string;
  cliffSide: string;
  cliffDark: string;
  reefOuter: string;
  reefMid: string;
  reefInner: string;
  coralAccent: string;
  coralAccent2: string;
}

const BIOME_PALETTES: Record<BiomeId, BiomeTerrainPalette> = {
  ocean: {
    wetEdge: '#2f2821',
    beach: '#594531',
    beachHi: '#785e43',
    beachShade: '#423325',
    grass: '#685139',
    grassShade: '#54402c',
    grassHi: '#8a6f50',
    path: '#5e4934',
    pathShade: '#423325',
    rock: '#45484c',
    rockHi: '#6b7075',
    rockShade: '#2b2d30',
    cliffTop: '#685139',
    cliffSide: '#3a2d21',
    cliffDark: '#231b14',
    reefOuter: '#18363d',
    reefMid: '#214852',
    reefInner: '#2c5c66',
    coralAccent: '#695637',
    coralAccent2: '#4d6b5e',
  },
  tropicalSmall: {
    wetEdge: '#876f46',
    beach: '#cfb884',
    beachHi: '#e3cf9f',
    beachShade: '#ab925e',
    grass: '#607d44',
    grassShade: '#465e30',
    grassHi: '#809e5b',
    path: '#baa06c',
    pathShade: '#967e4f',
    rock: '#736e63',
    rockHi: '#948e80',
    rockShade: '#4d4a42',
    cliffTop: '#7c9658',
    cliffSide: '#6e5c45',
    cliffDark: '#473a2b',
    reefOuter: '#1b474f',
    reefMid: '#28646b',
    reefInner: '#3f8a87',
    coralAccent: '#a86f5c',
    coralAccent2: '#c49b5c',
  },
  tropicalLarge: {
    wetEdge: '#7d6741',
    beach: '#c7b07c',
    beachHi: '#dbc695',
    beachShade: '#a38b5a',
    grass: '#55733e',
    grassShade: '#3d572a',
    grassHi: '#749452',
    path: '#ad9461',
    pathShade: '#8a7247',
    rock: '#6e6a61',
    rockHi: '#8f8a7f',
    rockShade: '#47453f',
    cliffTop: '#6e8a4e',
    cliffSide: '#63533f',
    cliffDark: '#3f3427',
    reefOuter: '#18434a',
    reefMid: '#255f66',
    reefInner: '#3b8280',
    coralAccent: '#b06c58',
    coralAccent2: '#7a9e68',
  },
  evergreen: {
    wetEdge: '#473f33',
    beach: '#756855',
    beachHi: '#8f806b',
    beachShade: '#594e3f',
    grass: '#4a613b',
    grassShade: '#354729',
    grassHi: '#637f50',
    path: '#6b5c47',
    pathShade: '#4f4334',
    rock: '#605f5a',
    rockHi: '#807e77',
    rockShade: '#3d3c39',
    cliffTop: '#567044',
    cliffSide: '#4b473f',
    cliffDark: '#2e2c27',
    reefOuter: '#173a42',
    reefMid: '#235059',
    reefInner: '#336b73',
    coralAccent: '#567360',
    coralAccent2: '#85785c',
  },
  arctic: {
    wetEdge: '#4b5d6b',
    beach: '#8c9fa9',
    beachHi: '#b0c3cc',
    beachShade: '#697c8a',
    grass: '#c4d2da',
    grassShade: '#98aebd',
    grassHi: '#e3edf2',
    path: '#a2b5c2',
    pathShade: '#7a8f9e',
    rock: '#596a78',
    rockHi: '#7b8f9e',
    rockShade: '#384552',
    cliffTop: '#d7e4ec',
    cliffSide: '#557387',
    cliffDark: '#334857',
    reefOuter: '#163442',
    reefMid: '#244d61',
    reefInner: '#3f738a',
    coralAccent: '#86aec4',
    coralAccent2: '#c5dce8',
  },
  story: {
    wetEdge: '#5e5548',
    beach: '#998d75',
    beachHi: '#b5a88f',
    beachShade: '#7a6f5b',
    grass: '#5b694c',
    grassShade: '#434f37',
    grassHi: '#778763',
    path: '#8a806c',
    pathShade: '#696152',
    rock: '#6c6b66',
    rockHi: '#8c8b84',
    rockShade: '#474642',
    cliffTop: '#6e7a5c',
    cliffSide: '#524e47',
    cliffDark: '#33302c',
    reefOuter: '#183d47',
    reefMid: '#265561',
    reefInner: '#38707a',
    coralAccent: '#75826e',
    coralAccent2: '#9c8c68',
  },
};

function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function wrapAngleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Deterministic organic polar coastline radius in [0.76, 0.95] for a given angle and variant seed.
 * Features multi-harmonic headlands plus a sculpted sandy cove indent so islands feel organic,
 * never like geometric concentric ovals.
 */
export function sampleCoastRadius(angle: number, seed: number): number {
  const p1 = (seed % 31) * 0.23;
  const p2 = ((seed >> 3) % 29) * 0.27;
  const p3 = ((seed >> 6) % 23) * 0.31;
  const p4 = ((seed >> 2) % 19) * 0.37;
  const coveAngle = ((seed * 1.37) % (Math.PI * 2)) - Math.PI;
  const coveDelta = wrapAngleDiff(angle, coveAngle);
  const coveIndent = Math.exp(-coveDelta * coveDelta * 4.2) * 0.085;
  const headlandAngle = wrapAngleDiff(coveAngle + Math.PI * 0.82, 0);
  const headDelta = wrapAngleDiff(angle, headlandAngle);
  const headlandBulge = Math.exp(-headDelta * headDelta * 5.0) * 0.045;

  const lobe =
    Math.sin(angle * 2 + p1) * 0.048 +
    Math.cos(angle * 3 + p2) * 0.036 +
    Math.sin(angle * 5 + p3) * 0.022 +
    Math.cos(angle * 7 + p4) * 0.011 +
    headlandBulge -
    coveIndent;
  return Math.max(0.76, Math.min(0.95, 0.885 + lobe));
}

/**
 * Deterministic organic polar radius for the raised 2.5D cliff terrace plateau in [0.72, 0.94].
 * Includes a slight southern approach notch for the walkable stone/dirt trail ramp.
 */
export function sampleTerraceRadius(angle: number, seed: number): number {
  const p1 = ((seed + 7) % 29) * 0.25;
  const p2 = ((seed + 13) % 23) * 0.33;
  const p3 = ((seed + 19) % 17) * 0.41;
  const rampDelta = wrapAngleDiff(angle, Math.PI * 0.5);
  const rampNotch = Math.exp(-rampDelta * rampDelta * 7.5) * 0.06;
  const lobe =
    Math.sin(angle * 2 + p1) * 0.052 +
    Math.cos(angle * 3 + p2) * 0.038 +
    Math.sin(angle * 5 + p3) * 0.019 -
    rampNotch;
  return Math.max(0.72, Math.min(0.94, 0.855 + lobe));
}

/**
 * Pure-code 256x256 Don't Starve pixel-art island top terrain:
 * - Organic scalloped coves & rocky headlands with crisp #151210 dark ink contour
 * - Asymmetric south-east shoreline drop shadow + glistening wet tide fringe
 * - Rippled beach sand / shingle / frozen slate with shells, tidepools & pebbles
 * - Sunlit top-left / crosshatched south-east biome ground (grass, moss, snowdrifts, dirt paths)
 * - Soft baked terrace overhang shadow & central crag rock strata
 */
export function renderIslandTerrainBuffer(biome: BiomeId, variantSeed: number): PixelBuffer {
  const size = 256;
  const b = new PixelBuffer(size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const pal = BIOME_PALETTES[biome];

  if (biome === 'ocean') {
    // Abandoned sinking raft: weathered crooked driftwood planks, wet moss stains, rope lashings & nails
    const half = 92;
    const plankH = 22;
    for (let row = 0; row < 8; row++) {
      const y0 = Math.round(cy - half + row * plankH + 4);
      const trimL = Math.round((hash2(row, 1, variantSeed) - 0.5) * 28);
      const trimR = Math.round((hash2(row, 2, variantSeed) - 0.5) * 28);
      const x0 = Math.round(cx - half + 12 + Math.max(0, trimL));
      const x1 = Math.round(cx + half - 12 - Math.max(0, trimR));
      const col = row % 2 === 0 ? PALETTE.woodMid : PALETTE.woodLight;
      const shade = row % 2 === 0 ? PALETTE.woodDark : PALETTE.woodMid;
      b.rect(x0, y0, x1 - x0, plankH - 3, col);
      b.rect(x0, y0 + plankH - 7, x1 - x0, 4, shade);
      b.rect(x0, y0, x1 - x0, 2, PALETTE.woodHi);
      for (let gx = x0 + 14; gx < x1 - 14; gx += 26) {
        b.line(gx, y0 + 6, gx + 14, y0 + 6, shade, 1);
        b.line(gx + 5, y0 + 11, gx + 18, y0 + 11, PALETTE.woodWet, 1);
      }
      // Barnacle/moss blotches on damp edges
      if (hash2(row, 9, variantSeed) > 0.45) {
        b.ellipse(x0 + 16, y0 + 9, 7, 3.5, '#3b5239');
      }
      b.rect(x0 + 8, y0 + 6, 3, 3, PALETTE.nail);
      b.rect(x1 - 11, y0 + 6, 3, 3, PALETTE.nail);
      b.line(x0, y0 + plankH - 3, x1, y0 + plankH - 3, PALETTE.ink, 2);
    }
    b.rect(cx - 64, cy - 84, 11, 168, PALETTE.woodDark);
    b.rect(cx + 52, cy - 84, 11, 168, PALETTE.woodDark);
    for (const rx of [cx - 64, cx + 52]) {
      for (let ry = cy - 72; ry <= cy + 72; ry += 42) {
        b.rect(rx - 2, ry, 15, 7, PALETTE.ropeMid);
        b.line(rx - 2, ry, rx + 13, ry, PALETTE.ropeHi, 2);
        b.line(rx - 2, ry + 7, rx + 13, ry + 7, PALETTE.ink, 1);
      }
    }
    b.weather(10, variantSeed + 19);
    b.outline(PALETTE.ink, 2);
    return b;
  }

  const maxR = size * 0.48;
  const isArctic = biome === 'arctic';
  const isEvergreen = biome === 'evergreen';
  const hasTerraceShadow = biome !== 'tropicalSmall';

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const dx = (px + 0.5 - cx) / maxR;
      const dy = (py + 0.5 - cy) / maxR;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const coastR = sampleCoastRadius(ang, variantSeed);

      if (dist > coastR + 0.075) continue;

      // Cast drop shadow onto water biased south-east (2.5D sunlight from north-west)
      if (dist > coastR) {
        const sunDot = dx * 0.68 + dy * 0.73;
        const shadowBand = sunDot > -0.1 ? 0.068 : 0.026;
        if (dist <= coastR + shadowBand) {
          const fade = 1 - (dist - coastR) / shadowBand;
          const alpha = Math.round((sunDot > 0.1 ? 160 : 95) * (0.45 + 0.55 * fade));
          b.set(px, py, PALETTE.inkDeep, alpha);
        }
        continue;
      }

      const norm = dist / coastR;
      const nBlock = hash2(px >> 2, py >> 2, variantSeed + 7);
      const nMid = hash2(px >> 1, py >> 1, variantSeed + 17);
      const nFine = hash2(px, py, variantSeed + 29);
      const innerWarp =
        Math.sin(ang * 3 + variantSeed * 0.19) * 0.055 +
        Math.cos(ang * 4 - variantSeed * 0.13) * 0.038 +
        Math.sin(ang * 6 + variantSeed * 0.09) * 0.018;

      // Crisp dark hand-inked coastal contour
      if (norm > 0.968) {
        b.set(px, py, PALETTE.ink);
        continue;
      }

      // Wet sand / dark tide line with damp pebble dither
      const wetEdgeLim = 0.905 + innerWarp * 0.3;
      if (norm > wetEdgeLim) {
        let col = pal.wetEdge;
        if (nFine > 0.84) col = pal.beachShade;
        else if (nFine < 0.08) col = PALETTE.inkSoft;
        b.set(px, py, col);
        continue;
      }

      // Sandy beach / shingle shore / frozen coastal shelf
      const grassEdge = (biome === 'tropicalSmall' ? 0.67 : 0.75) + innerWarp;
      if (norm > grassEdge) {
        const sunSlope = dx * 0.62 + dy * 0.78;
        const ripple = Math.sin(norm * 58 + ang * 2 + variantSeed) * 0.5 + 0.5;
        let col = sunSlope > 0.28 ? pal.beachShade : sunSlope < -0.22 && ripple > 0.65 ? pal.beachHi : pal.beach;
        if (ripple > 0.84 && nMid > 0.55) col = pal.beachHi;
        else if (ripple < 0.16 && nMid > 0.5) col = pal.beachShade;
        // Occasional small coastal tidepool pocket
        if (norm > grassEdge + 0.06 && norm < wetEdgeLim - 0.04 && nBlock > 0.94 && !isArctic) {
          col = pal.reefInner;
        } else if (nFine > 0.955) {
          col = PALETTE.paperDim; // tiny sea shell / quartz pebble
        } else if (nFine < 0.04) {
          col = pal.wetEdge;
        }
        b.set(px, py, col);
        continue;
      }

      // Organic grass/snow bank rim with hand-inked grass-over-sand border
      if (norm > grassEdge - 0.026) {
        const bank = (px + py) % 2 === 0 || nMid > 0.48;
        b.set(px, py, bank ? pal.grassShade : pal.beachShade);
        continue;
      }

      // Worn natural footpath curving south-east from plateau ramp toward beach
      const pathDelta = wrapAngleDiff(ang, Math.PI * 0.5 + Math.sin(norm * 5 + variantSeed) * 0.18);
      const onPath = Math.abs(pathDelta) < 0.13 && norm > 0.34 && norm < grassEdge - 0.01;
      if (onPath && (Math.abs(pathDelta) < 0.085 || nMid > 0.42)) {
        b.set(px, py, nFine > 0.68 ? pal.pathShade : pal.path);
        continue;
      }

      // Central rocky outcrop / frozen glacier core
      const rockEdge = (biome === 'story' ? 0.37 : 0.28) + innerWarp * 0.55;
      if (norm < rockEdge) {
        const isRim = norm > rockEdge - 0.036;
        const sunSlope = dx * 0.68 + dy * 0.73;
        if (isRim && (px + py) % 2 === 0) {
          b.set(px, py, PALETTE.inkSoft);
        } else {
          let col = sunSlope > 0.08 ? pal.rockShade : sunSlope < -0.14 ? pal.rockHi : pal.rock;
          if (isArctic && Math.abs(Math.sin((dx - dy) * 26 + variantSeed)) > 0.96) {
            col = pal.cliffSide; // ice fissure line
          }
          b.set(px, py, col);
        }
        continue;
      }

      // Lush inner terrain with Don't Starve directional relief, snowdrifts & crosshatch shading
      const sunSlope = dx * 0.65 + dy * 0.76;
      const contourWave = Math.sin(dx * 11 - dy * 9 + variantSeed) * 0.5 + 0.5;
      let col = pal.grass;
      if (sunSlope > 0.24) {
        col = pal.grassShade;
      } else if (sunSlope < -0.18 && (nBlock > 0.42 || contourWave > 0.62)) {
        col = pal.grassHi;
      } else if (nBlock > 0.72) {
        col = pal.grassHi;
      } else if (nBlock < 0.2) {
        col = pal.grassShade;
      }

      // Biome-specific micro-features
      if (isArctic) {
        // Wind-swept snowdrift ridges & subtle blue ice shadows
        if (contourWave > 0.78 && sunSlope < 0.35) col = pal.grassHi;
        else if (contourWave < 0.2) col = pal.grassShade;
      } else if (isEvergreen) {
        // Damp pine-needle & mossy patches
        if (nBlock < 0.14 && nMid > 0.45) col = pal.pathShade;
      }

      // Baked overhang shadow cast south-east by the raised terrace plateau
      if (hasTerraceShadow) {
        const tdx = dx - 0.045;
        const tdy = dy - 0.045;
        const tDist = Math.hypot(tdx, tdy);
        const tAng = Math.atan2(tdy, tdx);
        const tLim = sampleTerraceRadius(tAng, variantSeed) * 0.55;
        if (tDist < tLim && tDist > tLim - 0.12 && sunSlope > -0.1) {
          col = (px + py) % 2 === 0 ? pal.cliffDark : pal.grassShade;
        }
      }

      // Subtle Don't Starve diagonal crosshatch on shaded slopes
      if (sunSlope > 0.3 && (px + py) % 5 === 0 && nFine > 0.4) {
        col = pal.cliffDark;
      }
      b.set(px, py, col);
    }
  }

  // Hand-crafted surface detail pass: grass tufts / snow crests / beach pebbles / rock cracks
  const tuftCount = isArctic ? 42 : 68;
  for (let i = 0; i < tuftCount; i++) {
    const a = hash2(i, 11, variantSeed) * Math.PI * 2;
    const r = (0.31 + hash2(i, 17, variantSeed) * 0.36) * maxR;
    const tx = Math.round(cx + Math.cos(a) * r);
    const ty = Math.round(cy + Math.sin(a) * r);
    if (b.alphaAt(tx, ty) > 200) {
      if (isArctic) {
        // Crisp curved snowdrift ridge line
        b.line(tx - 3, ty, tx + 3, ty - 1, pal.grassHi, 1);
        b.line(tx - 2, ty + 1, tx + 2, ty, pal.grassShade, 1);
      } else {
        // 3-blade hand-inked grass tuft
        b.set(tx, ty, pal.grassHi);
        b.set(tx - 1, ty - 1, pal.grassHi);
        b.set(tx + 2, ty - 1, pal.grassHi);
        b.set(tx, ty + 1, pal.grassShade);
        b.set(tx + 1, ty + 1, PALETTE.inkSoft);
      }
    }
  }
  // Beach pebbles, shells & driftwood flecks
  for (let i = 0; i < 42; i++) {
    const a = hash2(i, 29, variantSeed) * Math.PI * 2;
    const r = (0.71 + hash2(i, 31, variantSeed) * 0.14) * maxR;
    const sx = Math.round(cx + Math.cos(a) * r);
    const sy = Math.round(cy + Math.sin(a) * r);
    if (b.alphaAt(sx, sy) > 200) {
      const col = i % 3 === 0 ? pal.rockHi : i % 3 === 1 ? pal.wetEdge : PALETTE.paperDim;
      b.rect(sx, sy, 2, 2, col);
      b.set(sx + 1, sy + 1, PALETTE.inkSoft);
    }
  }

  b.weather(7, variantSeed + 41);
  return b;
}

/**
 * 192x192 2.5D Raised Inner Cliff Terrace cap:
 * - Organic asymmetric plateau contour matching sculpted 3D terrace cliff skirt
 * - Stratified rocky crown rim with sunlit NW highlight & deep SE overhang
 * - Clear south-facing stone/dirt stepped ramp leading smoothly up from lower terrain
 * - Subtle summit rock shelf for landmark seating
 */
export function renderIslandTerraceBuffer(biome: BiomeId, variantSeed: number): PixelBuffer {
  const size = 192;
  const b = new PixelBuffer(size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.45;
  const pal = BIOME_PALETTES[biome];
  const isArctic = biome === 'arctic';

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const dx = (px + 0.5 - cx) / maxR;
      const dy = (py + 0.5 - cy) / maxR;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const edge = sampleTerraceRadius(ang, variantSeed);
      if (dist > edge) continue;

      const norm = dist / edge;
      const nBlock = hash2(px >> 2, py >> 2, variantSeed + 71);
      const nFine = hash2(px, py, variantSeed + 83);
      const sunSlope = dx * 0.65 + dy * 0.76;

      // Walkable southern ramp/trail notch
      const rampDelta = Math.abs(wrapAngleDiff(ang, Math.PI * 0.5));
      const onRamp = rampDelta < 0.22 && norm > 0.62;
      if (onRamp) {
        if (norm > 0.945) {
          b.set(px, py, PALETTE.inkSoft);
        } else {
          // Stepped earthen / stone ramp treads
          const tread = Math.floor(norm * 22) % 2 === 0;
          b.set(px, py, tread ? pal.path : pal.pathShade);
        }
        continue;
      }

      // Thick hand-drawn #151210 dark ink cliff edge
      if (norm > 0.942) {
        b.set(px, py, PALETTE.ink);
        continue;
      }

      // Rocky cliff rim crown with vertical crag cracks
      if (norm > 0.805) {
        const crack = Math.abs(Math.sin(ang * 14 + variantSeed)) > 0.94;
        if (crack) {
          b.set(px, py, PALETTE.inkSoft);
        } else {
          let col = sunSlope > 0.12 ? pal.rockShade : sunSlope < -0.18 ? pal.rockHi : pal.rock;
          if (norm < 0.845 && (px + py) % 2 === 0) col = pal.grassShade;
          b.set(px, py, col);
        }
        continue;
      }

      // Inner rocky summit knoll near north-center where landmark sits
      const sDist = Math.hypot(dx, dy + 0.18);
      if (sDist < 0.28) {
        const sRim = sDist > 0.245;
        b.set(px, py, sRim ? PALETTE.inkSoft : sunSlope > 0.05 ? pal.rockShade : pal.rockHi);
        continue;
      }

      // Highland meadow / snow plateau
      let col = sunSlope > 0.25 ? pal.grassShade : sunSlope < -0.15 || nBlock > 0.65 ? pal.grassHi : pal.grass;
      if (isArctic && Math.sin(dx * 14 - dy * 10 + variantSeed) > 0.55) col = pal.grassHi;
      if (sunSlope > 0.34 && (px + py) % 4 === 0 && nFine > 0.45) col = pal.cliffDark;
      b.set(px, py, col);
    }
  }

  // Highland grass tufts & rim pebbles
  for (let i = 0; i < 32; i++) {
    const a = hash2(i, 41, variantSeed) * Math.PI * 2;
    const r = (0.28 + hash2(i, 43, variantSeed) * 0.44) * maxR;
    const tx = Math.round(cx + Math.cos(a) * r);
    const ty = Math.round(cy + Math.sin(a) * r);
    if (b.alphaAt(tx, ty) > 200) {
      b.set(tx, ty, pal.grassHi);
      b.set(tx + 1, ty - 1, pal.grassHi);
      b.set(tx, ty + 1, pal.grassShade);
    }
  }

  b.weather(7, variantSeed + 53);
  return b;
}

/**
 * 128x32 horizontally tileable stratified 3D cliff wall pixel texture per biome.
 * Replaces flat solid-color cylinders with geological strata, overhang lip, cracks & damp waterline!
 */
export function renderIslandCliffWallBuffer(biome: BiomeId, variantSeed: number): PixelBuffer {
  const w = 128;
  const h = 32;
  const b = new PixelBuffer(w, h);
  const pal = BIOME_PALETTES[biome];
  const isArctic = biome === 'arctic';

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const n = hash2(px >> 1, py >> 1, variantSeed + 101);
      const nFine = hash2(px, py, variantSeed + 131);
      const strataWave = Math.sin((px / w) * Math.PI * 6 + variantSeed) * 1.8;
      const sy = py + strataWave;

      // Top dark ink contour + overhanging turf/snow cornice
      if (py <= 1) {
        b.set(px, py, PALETTE.ink);
        continue;
      }
      const overhang = 3 + Math.round(Math.sin((px / w) * Math.PI * 10 + variantSeed) * 1.4);
      if (py <= overhang) {
        b.set(px, py, py === overhang ? PALETTE.inkSoft : pal.cliffTop);
        continue;
      }

      // Dark damp tidal base near waterline
      if (py >= h - 4) {
        b.set(px, py, py >= h - 2 ? PALETTE.ink : pal.cliffDark);
        continue;
      }

      // Stratified cliff face bands
      let col = pal.cliffSide;
      if (sy < 11) col = n > 0.45 ? pal.rock : pal.cliffSide;
      else if (sy < 18) col = n > 0.65 ? pal.rockHi : pal.cliffSide;
      else if (sy < 24) col = n > 0.35 ? pal.cliffDark : pal.cliffSide;
      else col = pal.cliffDark;

      // Arctic faceted glacier crystal bands
      if (isArctic && ((px + py * 2) % 16 < 3)) {
        col = pal.rockHi;
      }

      // Vertical rock fissures & Don't Starve crosshatching
      const fissure = ((px + Math.round(Math.sin(py * 0.4) * 2) + variantSeed * 7) % 19) === 0;
      if (fissure && py > overhang + 1 && py < h - 5) {
        col = PALETTE.inkSoft;
      } else if ((px + py) % 6 === 0 && py > 13 && nFine > 0.5) {
        col = pal.cliffDark;
      }

      b.set(px, py, col);
    }
  }
  b.weather(6, variantSeed + 109);
  return b;
}

/**
 * 256x256 Animated dual-layer organic shoreline surf/wave foam ring (2 frames).
 * Matches ocean shader & shark wake foam palette (#a9bab3 / #77918e).
 */
export function renderIslandFoamBuffer(variantSeed: number, frame: 0 | 1): PixelBuffer {
  const size = 256;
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
      const waveOffset = Math.sin(ang * 9 + frame * Math.PI + variantSeed) * 0.028;
      const innerR = coastR - 0.02;
      const outerR = coastR + (frame === 0 ? 0.145 : 0.185) + waveOffset;
      if (dist < innerR || dist > outerR) continue;

      const t = (dist - innerR) / Math.max(0.01, outerR - innerR);
      const n = hash2(px >> 1, py >> 1, variantSeed + frame * 37);
      const nFine = hash2(px, py, variantSeed + frame * 59);
      // Inner crisp surf collar
      if (t < 0.28) {
        if (n > 0.15) b.set(px, py, '#c6d6cf', 225);
      } else if (t < 0.52) {
        if (n > 0.36) b.set(px, py, PALETTE.foamLight, 180);
      } else if (t < 0.78) {
        // Secondary lacy breaking ripple band
        if (n > 0.58 && nFine > 0.35) b.set(px, py, PALETTE.foamMid, 145);
      } else if (n > 0.74) {
        b.set(px, py, PALETTE.foamLight, 105);
      }
    }
  }
  return b;
}

/**
 * 256x256 Submerged bathymetric shallow-water shoal / turquoise lagoon / coral reef shelf.
 * On Arctic islands, renders submerged cyan glacier shelf & scattered floating sea-ice plates.
 */
export function renderIslandReefBuffer(biome: BiomeId, variantSeed: number): PixelBuffer {
  const size = 256;
  const b = new PixelBuffer(size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.48;
  const pal = BIOME_PALETTES[biome];
  const isArctic = biome === 'arctic';

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const dx = (px + 0.5 - cx) / maxR;
      const dy = (py + 0.5 - cy) / maxR;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const lim =
        0.89 +
        Math.sin(ang * 3 + variantSeed * 0.7) * 0.068 +
        Math.cos(ang * 5 - variantSeed * 0.4) * 0.036;
      if (dist > lim) continue;
      const t = dist / lim;
      const nBlock = hash2(px >> 2, py >> 2, variantSeed + 91);
      const nMid = hash2(px >> 1, py >> 1, variantSeed + 97);

      if (t > 0.87 && nMid < 0.42) continue;

      let col = t < 0.48 ? pal.reefInner : t < 0.74 ? pal.reefMid : pal.reefOuter;
      let alpha =
        t < 0.55
          ? 215
          : t < 0.78
            ? 175
            : Math.round((1 - (t - 0.78) / 0.22) * 155);

      // Dappled submerged sandbars, coral clusters, kelp shadows & arctic ice shelf
      if (t > 0.38 && t < 0.82) {
        if (nBlock > 0.9) {
          col = pal.coralAccent;
          alpha = Math.min(220, alpha + 25);
        } else if (nBlock > 0.84 && nMid > 0.55) {
          col = pal.coralAccent2;
          alpha = Math.min(210, alpha + 15);
        } else if (nBlock < 0.06 && !isArctic) {
          col = PALETTE.oceanDeep; // dark kelp patch silhouette
          alpha = Math.min(200, alpha + 10);
        } else if (isArctic && nBlock > 0.78 && t > 0.55) {
          col = '#b8d3e0'; // floating brash ice streaks
          alpha = 185;
        }
      }

      b.set(px, py, col, alpha);
    }
  }

  // Paint a few distinct submerged coral ring heads / arctic ice floes on the shelf
  const patchCount = isArctic ? 14 : 18;
  for (let i = 0; i < patchCount; i++) {
    const a = hash2(i, 61, variantSeed) * Math.PI * 2;
    const r = (0.56 + hash2(i, 67, variantSeed) * 0.24) * maxR;
    const px = Math.round(cx + Math.cos(a) * r);
    const py = Math.round(cy + Math.sin(a) * r);
    if (isArctic) {
      b.ellipse(px, py, 5 + (i % 4), 3 + (i % 3), '#bdd6e3');
      b.ellipse(px - 1, py - 1, 3 + (i % 3), 2, '#e2f0f7');
    } else {
      const col = i % 2 === 0 ? pal.coralAccent : pal.coralAccent2;
      b.ellipse(px, py, 3.5 + (i % 3), 2.5 + (i % 2), col);
    }
  }
  return b;
}

/**
 * Pure-code 48x56 2.5D pixel-art landmarks (Trading Post kiosk, Shipwreck Hull, Campsite Tent,
 * 8 Story monuments, natural cairns/totems/glaciers).
 */
export function renderIslandLandmarkBuffer(kind: IslandLandmarkKind, frame: 0 | 1 = 0): PixelBuffer {
  const b = new PixelBuffer(48, 56);

  switch (kind) {
    case 'tradingPost': {
      // Driftwood Trading Post stall with striped ochre/brick awning, crates & glowing warm lantern!
      b.rect(6, 35, 36, 17, PALETTE.woodMid);
      b.rect(7, 36, 34, 3, PALETTE.woodHi);
      b.line(7, 43, 41, 43, PALETTE.woodDark, 2);
      b.line(7, 48, 41, 48, PALETTE.woodDark, 1);
      // Support posts & cross-braces
      b.rect(7, 15, 4, 37, PALETTE.woodDark);
      b.rect(37, 15, 4, 37, PALETTE.woodDark);
      b.line(11, 20, 15, 16, PALETTE.woodDark, 2);
      b.line(37, 20, 33, 16, PALETTE.woodDark, 2);
      // Striped canvas awning roof with scalloped front edge
      b.polygon([[2, 18], [7, 7], [41, 7], [46, 18]], '#a6483d');
      for (let sx = 9; sx <= 37; sx += 8) {
        b.rect(sx, 8, 4, 10, '#d9b262');
      }
      b.line(3, 18, 45, 18, PALETTE.ink, 2);
      // Hanging warm glowing lantern
      b.line(24, 18, 24, 21, PALETTE.ironDark, 1);
      b.ellipse(24, 24, 4.2, 4.2, frame === 0 ? '#f0cf7d' : '#ffebb0');
      b.ellipse(24, 24, 2.2, 2.5, '#fff8dc');
      // Counter goods & golden coin sign
      b.rect(13, 29, 8, 7, PALETTE.woodLight);
      b.rect(26, 30, 9, 6, PALETTE.plasticMid);
      b.rect(18, 39, 12, 8, '#d4ab4e');
      b.rect(21, 41, 6, 4, PALETTE.inkSoft);
      b.set(23, 42, '#f0cf7d');
      break;
    }
    case 'shipwreckHull': {
      // Dramatic beached weathered wooden galleon/trawler bow with broken ribs & crimson pennant
      b.polygon([[4, 48], [9, 28], [39, 24], [44, 46], [34, 52], [10, 52]], PALETTE.woodDark);
      b.polygon([[8, 46], [12, 30], [36, 27], [40, 44]], PALETTE.woodMid);
      b.line(10, 36, 38, 33, PALETTE.woodDark, 2);
      b.line(9, 42, 40, 39, PALETTE.woodDark, 2);
      // Exposed broken hull ribs sticking up
      b.line(14, 29, 12, 16, PALETTE.woodLight, 3);
      b.line(22, 28, 21, 14, PALETTE.woodMid, 3);
      b.line(31, 27, 34, 15, PALETTE.woodLight, 3);
      // Snapped bowsprit & tattered flag
      b.line(26, 26, 39, 8, PALETTE.woodDark, 3);
      b.polygon([[37, 9], [46, 12 + frame], [38, 16]], '#a6483d');
      // Porthole & barnacles
      b.ellipse(19, 39, 3.2, 3.2, '#243c47');
      b.ellipse(29, 38, 3.2, 3.2, '#243c47');
      b.ellipse(12, 48, 4, 2.5, '#466142');
      break;
    }
    case 'campsiteTent': {
      // Weathered A-frame survivor canvas tent with wooden ridgepole & supplies
      b.polygon([[6, 48], [22, 16], [42, 48]], '#bfa980');
      b.polygon([[6, 48], [22, 16], [24, 48]], '#d6c49e');
      b.polygon([[15, 48], [22, 26], [29, 48]], '#2e261f');
      b.line(22, 14, 22, 48, PALETTE.woodDark, 2);
      b.line(6, 48, 42, 48, PALETTE.woodDark, 2);
      b.rect(31, 41, 8, 7, PALETTE.woodMid);
      b.ellipse(13, 45, 3, 2.5, frame === 0 ? PALETTE.fireCore : '#ffe49e');
      break;
    }
    case 'outpostTower': {
      // Weathered timber coastal watchtower with lookout platform, cross-bracing & signal lantern
      b.rect(11, 24, 4, 28, PALETTE.woodDark);
      b.rect(33, 24, 4, 28, PALETTE.woodDark);
      b.line(13, 28, 35, 49, PALETTE.woodMid, 2);
      b.line(35, 28, 13, 49, PALETTE.woodMid, 2);
      b.rect(8, 22, 32, 5, PALETTE.woodLight);
      b.rect(10, 13, 28, 10, PALETTE.woodMid);
      b.rect(14, 16, 20, 5, '#24363d');
      b.polygon([[6, 14], [24, 4], [42, 14]], '#7a4b38');
      b.line(36, 14, 36, 21, PALETTE.ironDark, 1);
      b.ellipse(36, 22, 3.2, 3.2, frame === 0 ? '#f0cf7d' : '#fff3c4');
      break;
    }
    case 'glacierArch': {
      // Sculpted arctic glacier ice arch with polar research antenna & glowing beacon
      b.polygon([[5, 52], [10, 18], [22, 9], [37, 17], [43, 52]], '#6d97ad');
      b.polygon([[8, 52], [12, 20], [23, 12], [35, 19], [39, 52]], '#a6cce0');
      b.polygon([[12, 20], [23, 12], [29, 17], [17, 25]], '#e6f5fc');
      b.polygon([[15, 52], [17, 30], [24, 24], [31, 30], [33, 52]], '#263f4f');
      b.polygon([[18, 52], [19, 34], [24, 29], [29, 34], [30, 52]], '#152530');
      b.line(35, 18, 37, 5, PALETTE.ironMid, 2);
      b.ellipse(37, 5, 3, 3, frame === 0 ? '#7fe0d8' : '#e3fffb');
      break;
    }
    case 'ancientRuins': {
      // Weathered stone colonnade, mossy lintel & glowing carved runestone
      b.rect(7, 46, 34, 6, PALETTE.stoneDark);
      b.rect(10, 20, 7, 26, PALETTE.stoneMid);
      b.rect(31, 24, 7, 22, PALETTE.stoneDark);
      b.rect(11, 20, 2, 26, PALETTE.stoneLight);
      b.polygon([[7, 21], [10, 14], [32, 16], [30, 22]], PALETTE.stoneLight);
      b.ellipse(14, 15, 6, 3, '#486b38');
      b.ellipse(27, 17, 5, 2.5, '#5e8249');
      b.polygon([[19, 46], [21, 27], [27, 27], [29, 46]], PALETTE.stoneMid);
      b.ellipse(24, 34, 2.4, 3.2, frame === 0 ? '#6ec4b8' : '#b8f2e8');
      break;
    }
    case 'abandonedMast': {
      b.rect(21, 10, 5, 42, PALETTE.woodMid);
      b.rect(22, 10, 2, 42, PALETTE.woodHi);
      b.line(10, 20, 38, 18, PALETTE.woodDark, 3);
      const sway = frame === 0 ? 0 : 2;
      b.polygon([[12, 20], [36, 19], [33 + sway, 37], [24 + sway, 32], [15 + sway, 39]], PALETTE.paperDim);
      b.line(15, 25, 30, 25, PALETTE.woodDark, 1);
      break;
    }
    case 'tropicalCairn': {
      // Stacked basalt coastal cairn, driftwood cross-spar & fluttering cloth flag
      b.ellipse(24, 47, 15, 7, PALETTE.stoneDark);
      b.ellipse(24, 40, 12, 6, PALETTE.stoneMid);
      b.ellipse(24, 33, 8.5, 5, PALETTE.stoneLight);
      b.ellipse(24, 26, 5.5, 3.8, PALETTE.stoneMid);
      b.line(11, 48, 16, 26, PALETTE.woodLight, 2);
      b.line(35, 46, 39, 20, PALETTE.woodMid, 2);
      b.polygon([[39, 20], [46, 23 + frame], [39, 27]], '#c45a50');
      break;
    }
    case 'evergreenTotem': {
      // Moss-draped stone archway & ranger lantern post
      b.rect(11, 22, 7, 30, PALETTE.stoneMid);
      b.rect(30, 22, 7, 30, PALETTE.stoneDark);
      b.rect(8, 15, 32, 8, PALETTE.stoneLight);
      b.ellipse(15, 16, 6, 3.5, '#466936');
      b.ellipse(32, 17, 7, 3.5, '#5d8049');
      b.rect(21, 30, 6, 22, PALETTE.woodMid);
      b.ellipse(24, 28, 4.2, 4.2, frame === 0 ? PALETTE.fireCore : '#ffebb0');
      break;
    }
    case 'arcticSpire': {
      // Multi-faceted crystalline glacier spires with icy highlights
      b.polygon([[9, 52], [18, 16], [26, 52]], '#6d97ad');
      b.polygon([[19, 52], [29, 6], [40, 52]], '#9fc5d9');
      b.polygon([[25, 52], [29, 10], [35, 52]], '#e3f2fa');
      b.polygon([[5, 52], [12, 28], [20, 52]], '#52788c');
      b.line(29, 10, 25, 46, '#ffffff', 1);
      break;
    }
    case 'radioTower': {
      b.line(12, 52, 22, 10, PALETTE.ironMid, 3);
      b.line(36, 52, 26, 10, PALETTE.ironMid, 3);
      for (let y = 18; y <= 46; y += 9) {
        const half = Math.round(4 + ((y - 10) / 42) * 10);
        b.line(24 - half, y, 24 + half, y, PALETTE.ironHi, 2);
      }
      b.rect(14, 24, 20, 8, '#3f5961');
      b.rect(22, 4, 4, 9, PALETTE.ironHi);
      b.ellipse(24, 5, 3.5, 3.5, frame === 0 ? '#e05a4c' : '#f0cf7d');
      break;
    }
    case 'vasagatan': {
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
      b.rect(10, 32, 28, 20, '#6e6456');
      b.rect(13, 20, 22, 14, '#4f6d8a');
      b.ellipse(24, 17, 10, 8, PALETTE.ironHi);
      b.line(24, 6, 24, 13, PALETTE.ironMid, 2);
      b.ellipse(24, 6, 2.8, 2.8, frame === 0 ? '#7fe0a3' : '#f0cf7d');
      break;
    }
    case 'tangaroa': {
      b.rect(6, 38, 36, 14, '#7a858c');
      b.ellipse(24, 36, 17, 18, '#5a8f96');
      b.ellipse(22, 32, 12, 13, '#7db8bf');
      b.line(12, 36, 36, 36, PALETTE.ironMid, 2);
      b.line(24, 18, 24, 38, PALETTE.ironMid, 2);
      b.rect(16, 40, 16, 10, '#364d3b');
      break;
    }
    case 'varunaPoint': {
      b.rect(14, 16, 8, 36, '#c49a38');
      b.line(15, 20, 21, 28, PALETTE.inkSoft, 2);
      b.line(15, 32, 21, 40, PALETTE.inkSoft, 2);
      b.line(12, 18, 42, 10, '#d9b148', 4);
      b.line(38, 12, 38, 30 + frame * 2, PALETTE.ironDark, 2);
      b.rect(35, 30 + frame * 2, 6, 5, PALETTE.ironMid);
      break;
    }
    case 'temperance': {
      b.rect(8, 32, 32, 20, '#8e9ea8');
      b.ellipse(24, 28, 15, 13, '#c4d2db');
      b.line(24, 24, 39, 13, PALETTE.ironMid, 4);
      b.rect(17, 38, 14, 14, '#364652');
      b.ellipse(24, 17, 7, 3, '#eef6fc');
      break;
    }
    case 'utopia': {
      b.rect(10, 32, 28, 20, '#cfc4a8');
      b.rect(14, 20, 20, 14, '#dbd2ba');
      b.polygon([[8, 32], [24, 22], [40, 32]], '#4d7346');
      b.polygon([[13, 20], [24, 5], [35, 20]], '#5e8a55');
      b.ellipse(24, 6, 3.4, 3.4, frame === 0 ? '#f0cf7d' : '#fff0b8');
      b.rect(20, 39, 8, 13, '#54402c');
      break;
    }
  }

  b.weather(7, kind.length * 37 + frame * 13);
  b.crosshatch(18);
  b.outline(PALETTE.ink, 1);
  return b;
}

/**
 * Pure-code 32x32 ambient island scenery props (boulders, ice floes, coastal pier, ferns, coral).
 */
export function renderIslandDecorBuffer(kind: IslandDecorKind): PixelBuffer {
  const b = new PixelBuffer(32, 32);
  switch (kind) {
    case 'boulder': {
      b.polygon([[4, 27], [7, 15], [16, 11], [25, 15], [28, 27]], PALETTE.stoneMid);
      b.polygon([[15, 27], [24, 16], [28, 27]], PALETTE.stoneDark);
      b.polygon([[8, 17], [16, 12], [21, 16], [13, 20]], PALETTE.stoneLight);
      b.line(13, 18, 17, 25, PALETTE.inkSoft, 1);
      break;
    }
    case 'mossRock': {
      b.polygon([[4, 27], [6, 15], [15, 10], [25, 14], [28, 27]], PALETTE.stoneMid);
      b.polygon([[14, 27], [25, 15], [28, 27]], PALETTE.stoneDark);
      b.ellipse(15, 13, 8, 4, '#4c6e3b');
      b.ellipse(13, 12, 5, 2.5, '#688c52');
      break;
    }
    case 'iceFloe': {
      b.polygon([[3, 25], [7, 16], [22, 14], [29, 22], [25, 28], [8, 28]], '#8cb4c9');
      b.polygon([[6, 22], [9, 16], [21, 15], [26, 21], [15, 24]], '#d6ebf5');
      b.line(10, 19, 20, 19, '#ffffff', 1);
      break;
    }
    case 'fernTuft': {
      b.line(16, 28, 7, 17, PALETTE.leafDark, 2);
      b.line(16, 28, 25, 17, PALETTE.leafDark, 2);
      b.line(16, 28, 11, 12, PALETTE.leafMid, 2);
      b.line(16, 28, 21, 12, PALETTE.leafMid, 2);
      b.line(16, 28, 16, 10, PALETTE.leafLight, 2);
      break;
    }
    case 'beachGrass': {
      b.line(10, 28, 7, 14, '#7d9450', 2);
      b.line(15, 28, 14, 10, '#96ad63', 2);
      b.line(20, 28, 24, 13, '#7d9450', 2);
      b.line(17, 28, 19, 15, '#b0c276', 1);
      break;
    }
    case 'dockPier': {
      // Flat/top-down weathered wooden jetty deck + 4 corner pilings
      b.rect(4, 3, 24, 26, PALETTE.woodMid);
      for (let y = 5; y < 28; y += 5) {
        b.rect(5, y, 22, 3, y % 10 === 0 ? PALETTE.woodLight : PALETTE.woodMid);
        b.line(4, y + 3, 28, y + 3, PALETTE.inkSoft, 1);
      }
      for (const [px, py] of [[4, 4], [25, 4], [4, 25], [25, 25]] as const) {
        b.rect(px, py, 3, 3, PALETTE.woodDark);
        b.set(px + 1, py + 1, PALETTE.ropeHi);
      }
      break;
    }
    case 'coralDecor': {
      b.line(16, 28, 10, 15, '#b36b59', 3);
      b.line(16, 28, 22, 14, '#c97e68', 3);
      b.line(16, 28, 16, 10, '#d9957a', 3);
      b.ellipse(10, 14, 2.5, 2.5, '#e0a58b');
      b.ellipse(16, 10, 2.5, 2.5, '#e0a58b');
      b.ellipse(22, 13, 2.5, 2.5, '#e0a58b');
      break;
    }
    case 'driftLog': {
      b.line(4, 24, 27, 17, PALETTE.woodDark, 6);
      b.line(5, 22, 26, 16, PALETTE.woodMid, 4);
      b.line(6, 21, 24, 15, PALETTE.woodLight, 1);
      b.ellipse(27, 17, 2.5, 3.2, PALETTE.woodHi);
      b.ellipse(11, 23, 3.5, 2, '#4b6b3a');
      break;
    }
    case 'snowDrift': {
      b.polygon([[3, 27], [9, 17], [19, 14], [29, 21], [29, 27]], '#9ab3c2');
      b.polygon([[5, 25], [10, 17], [19, 15], [26, 20], [18, 24]], '#dcebf2');
      b.line(11, 18, 19, 16, '#ffffff', 1);
      break;
    }
    case 'pineShrub': {
      b.ellipse(16, 24, 10, 5.5, '#253d28');
      b.ellipse(14, 21, 8, 5, '#355739');
      b.ellipse(12, 19, 5, 3, '#4c7550');
      b.ellipse(20, 22, 5.5, 3.5, '#3d6141');
      break;
    }
  }
  b.weather(7, kind.length * 43);
  b.outline(PALETTE.ink, 1);
  return b;
}

/**
 * 128x128 Tier-3 Summit Rock/Glacier Ridge cap seated beneath central landmarks on large/story islands.
 */
export function renderIslandSummitBuffer(biome: BiomeId, variantSeed: number): PixelBuffer {
  const size = 128;
  const b = new PixelBuffer(size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;
  const maxR = size * 0.44;
  const pal = BIOME_PALETTES[biome];
  const isArctic = biome === 'arctic';

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const dx = (px + 0.5 - cx) / maxR;
      const dy = (py + 0.5 - cy) / maxR;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const lim = sampleTerraceRadius(ang + 0.7, variantSeed + 19);
      if (dist > lim) continue;
      const norm = dist / lim;
      const sunSlope = dx * 0.65 + dy * 0.76;
      const nBlock = hash2(px >> 2, py >> 2, variantSeed + 157);

      if (norm > 0.91) {
        b.set(px, py, PALETTE.ink);
        continue;
      }
      if (norm > 0.72) {
        let col = sunSlope > 0.1 ? pal.rockShade : sunSlope < -0.15 ? pal.rockHi : pal.rock;
        if (isArctic && nBlock > 0.65) col = '#dcecf5';
        b.set(px, py, col);
        continue;
      }
      let col = isArctic
        ? sunSlope > 0.18
          ? pal.grassShade
          : '#e8f3fa'
        : sunSlope > 0.2
          ? pal.rockShade
          : sunSlope < -0.14 || nBlock > 0.62
            ? pal.cliffTop
            : pal.grass;
      if (sunSlope > 0.3 && (px + py) % 4 === 0) col = pal.cliffDark;
      b.set(px, py, col);
    }
  }
  b.weather(6, variantSeed + 163);
  return b;
}

/**
 * Build a custom sculpted 3D organic cliff skirt BufferGeometry matching a polar radius profile
 * (sampleCoastRadius or sampleTerraceRadius) vertex-for-vertex, UV-mapped for stratified cliff walls!
 */
export function createSculptedCliffGeometry(
  radiusFn: (angle: number, seed: number) => number,
  variantSeed: number,
  topY: number,
  bottomY: number,
  topScale: number,
  bottomScale: number,
  segments = 48,
  uvRepeatU = 4
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const ang = t * Math.PI * 2;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const r = radiusFn(ang, variantSeed);
    const rTop = r * topScale;
    const rBot = r * bottomScale;
    const u = t * uvRepeatU;

    // Top ring vertex (2 * i)
    positions.push(c * rTop, topY, s * rTop);
    uvs.push(u, 1);

    // Bottom ring vertex (2 * i + 1)
    positions.push(c * rBot, bottomY, s * rBot);
    uvs.push(u, 0);
  }

  for (let i = 0; i < segments; i++) {
    const t0 = i * 2;
    const b0 = i * 2 + 1;
    const t1 = (i + 1) * 2;
    const b1 = (i + 1) * 2 + 1;
    // Outward CCW winding in Y-up space where angle runs from +X toward +Z
    indices.push(t0, t1, b0);
    indices.push(t1, b1, b0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const islandTerrainCache = new Map<string, THREE.CanvasTexture>();
const islandTerraceCache = new Map<string, THREE.CanvasTexture>();
const islandSummitCache = new Map<string, THREE.CanvasTexture>();
const islandCliffWallCache = new Map<string, THREE.CanvasTexture>();
const islandFoamCache = new Map<string, THREE.CanvasTexture>();
const islandReefCache = new Map<string, THREE.CanvasTexture>();
const islandLandmarkCache = new Map<string, THREE.CanvasTexture>();
const islandDecorCache = new Map<string, THREE.CanvasTexture>();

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

export function getIslandSummitTexture(biome: BiomeId, seed: number): THREE.CanvasTexture {
  const variant = Math.abs(seed) % 8;
  const k = `${biome}_${variant}`;
  let tex = islandSummitCache.get(k);
  if (!tex) {
    tex = renderIslandSummitBuffer(biome, variant + 1).toTexture();
    islandSummitCache.set(k, tex);
  }
  return tex;
}

export function getIslandCliffWallTexture(biome: BiomeId, seed: number): THREE.CanvasTexture {
  const variant = Math.abs(seed) % 4;
  const k = `${biome}_${variant}`;
  let tex = islandCliffWallCache.get(k);
  if (!tex) {
    tex = renderIslandCliffWallBuffer(biome, variant + 1).toTexture();
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(1, 1);
    islandCliffWallCache.set(k, tex);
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

export function getIslandDecorTexture(kind: IslandDecorKind): THREE.CanvasTexture {
  let tex = islandDecorCache.get(kind);
  if (!tex) {
    tex = renderIslandDecorBuffer(kind).toTexture();
    islandDecorCache.set(kind, tex);
  }
  return tex;
}

export function disposeIslandTerrainCache(): void {
  for (const t of islandTerrainCache.values()) t.dispose();
  for (const t of islandTerraceCache.values()) t.dispose();
  for (const t of islandSummitCache.values()) t.dispose();
  for (const t of islandCliffWallCache.values()) t.dispose();
  for (const t of islandFoamCache.values()) t.dispose();
  for (const t of islandReefCache.values()) t.dispose();
  for (const t of islandLandmarkCache.values()) t.dispose();
  for (const t of islandDecorCache.values()) t.dispose();
  islandTerrainCache.clear();
  islandTerraceCache.clear();
  islandSummitCache.clear();
  islandCliffWallCache.clear();
  islandFoamCache.clear();
  islandReefCache.clear();
  islandLandmarkCache.clear();
  islandDecorCache.clear();
}
