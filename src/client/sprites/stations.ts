import * as THREE from 'three';
import type { StationKind, StationState } from '../../shared/types.js';
import { PALETTE } from '../palette.js';
import { PixelBuffer } from '../pixelArt.js';

export interface StationVisualState {
  phase: StationState;
  frame: 0 | 1;
  toggle: boolean;
  growth?: number; // 0..1 for crop plots
  wet?: boolean; // soil / grass moisture
  isFlower?: boolean;
  isTree?: boolean;
  filled?: boolean; // net / tank / battery indicator
  rotation?: number; // radians (sail direction etc.)
  wallFace?: 0 | 1 | 2 | 3; // 0=front, 1=right side, 2=back, 3=left side
  facing?: 0 | 1 | 2 | 3; // discrete build rotation for directional station sprites
}

export type StationDrawer = (b: PixelBuffer, s: StationVisualState) => void;

/** Sail mast is a static anchor: only the boom+cloth rotates when adjusting sail direction. */
function drawSailMast(b: PixelBuffer): void {
  b.rect(16, 3, 4, 34, PALETTE.woodMid);
  b.line(16, 4, 16, 36, PALETTE.woodHi, 1);
  b.rect(13, 35, 10, 3, PALETTE.woodDark);
}

/** Canonical East-pointing boom + canvas. Continuous orientation is applied in 3D around Z at runtime. */
function drawSailCloth(b: PixelBuffer, s: StationVisualState): void {
  if (!s.toggle) {
    // Furled sail: rolled canvas bundle lashed to the boom with rope wraps
    box(b, 9, 12, 18, 10, PALETTE.paperWhite, PALETTE.paperDim, PALETTE.paperDim);
    b.line(9, 15, 26, 15, PALETTE.ropeMid, 1);
    b.line(9, 18, 26, 18, PALETTE.ropeMid, 1);
    b.rect(16, 12, 2, 10, PALETTE.ropeHi);
    // Small rust-gold pennant showing stored sail direction (canonical East)
    b.polygon([[20, 5], [30, 7], [20, 10]], PALETTE.ropeMid);
    return;
  }

  const bulge = s.frame === 1 ? 2 : 0;
  const x0 = 18;
  const tipX = x0 + 12 + bulge;
  b.polygon(
    [
      [x0, 8],
      [tipX, 12],
      [tipX - 2, 27],
      [x0, 29],
    ],
    PALETTE.paperWhite
  );
  b.line(x0, 14, tipX - 2, 15, PALETTE.paperDim, 1);
  b.line(x0, 21, tipX - 2, 21, PALETTE.paperDim, 1);
  b.line(x0, 9, x0, 28, PALETTE.ropeMid, 1);
  b.line(tipX, 12, tipX - 2, 27, PALETTE.paperDim, 1);
  const ax = 32;
  b.line(ax, 8, ax - 4, 8, PALETTE.ropeHi, 1);
  b.line(ax, 8, ax - 2, 6, PALETTE.ropeHi, 1);
  b.line(ax, 8, ax - 2, 10, PALETTE.ropeHi, 1);
}

function box(b: PixelBuffer, x: number, y: number, w: number, h: number, hi: string, mid: string, dark: string): void {
  b.rect(x, y, w, h, mid);
  b.rect(x, y, w, Math.max(1, Math.floor(h * 0.22)), hi);
  b.rect(x, y + Math.floor(h * 0.72), w, Math.ceil(h * 0.28), dark);
}

function woodPlanks(b: PixelBuffer, x: number, y: number, w: number, h: number, rows = 4): void {
  box(b, x, y, w, h, PALETTE.woodHi, PALETTE.woodMid, PALETTE.woodDark);
  const step = Math.max(2, Math.floor(h / rows));
  for (let py = y + step; py < y + h - 1; py += step) {
    b.line(x, py, x + w - 1, py, PALETTE.inkSoft, 1);
  }
  b.set(x + 2, y + 2, PALETTE.nail);
  b.set(x + w - 3, y + 2, PALETTE.nail);
  b.set(x + 2, y + h - 3, PALETTE.nail);
  b.set(x + w - 3, y + h - 3, PALETTE.nail);
}

function drawPlotStation(b: PixelBuffer, s: StationVisualState, w: number, treePlot = false): void {
  const x0 = Math.floor((36 - w) / 2);
  woodPlanks(b, x0, 24, w, 12, 2);
  const soil = s.wet ? '#3d2c1e' : '#735a42';
  const soilHi = s.wet ? '#523b29' : '#8f7255';
  b.rect(x0 + 2, 22, w - 4, 6, soil);
  b.line(x0 + 3, 23, x0 + w - 4, 23, soilHi, 1);

  if (s.growth !== undefined) {
    const g = s.growth;
    if (g < 0.35) {
      // Sprout stage
      b.line(18, 23, 18, 19, PALETTE.leafDark, 2);
      b.ellipse(16, 18, 2, 1.5, PALETTE.leafLight);
      b.ellipse(20, 18, 2, 1.5, PALETTE.leafHi);
    } else if (g < 0.85) {
      // Mid leafy growth
      if (treePlot) {
        b.rect(16, 14, 4, 10, PALETTE.woodMid);
        b.ellipse(18, 12, 7, 5, PALETTE.leafMid);
        b.ellipse(17, 10, 4, 3, PALETTE.leafLight);
      } else {
        b.ellipse(14, 19, 4, 4, PALETTE.leafMid);
        b.ellipse(22, 19, 4, 4, PALETTE.leafMid);
        b.ellipse(18, 16, 5, 4, PALETTE.leafLight);
      }
    } else {
      // Mature harvestable crop / tree / flower!
      if (treePlot) {
        b.rect(16, 9, 4, 15, PALETTE.woodMid);
        b.ellipse(18, 8, 10, 6, PALETTE.leafMid);
        b.ellipse(16, 6, 6, 4, PALETTE.leafHi);
        b.ellipse(14, 11, 2.2, 2.2, '#cf9546');
        b.ellipse(22, 11, 2.2, 2.2, '#cf9546');
      } else if (s.isFlower) {
        b.line(14, 23, 14, 14, PALETTE.leafMid, 2);
        b.line(22, 23, 22, 13, PALETTE.leafMid, 2);
        b.ellipse(14, 12, 3.5, 3.5, '#c95a50');
        b.ellipse(14, 12, 1.4, 1.4, PALETTE.fireCore);
        b.ellipse(22, 11, 3.5, 3.5, '#d9b54c');
        b.ellipse(22, 11, 1.4, 1.4, '#7a4b21');
      } else {
        b.ellipse(14, 19, 5, 4, PALETTE.leafMid);
        b.ellipse(22, 19, 5, 4, PALETTE.leafMid);
        b.ellipse(18, 16, 6, 4, PALETTE.leafHi);
        b.ellipse(14, 19, 2.8, 2.4, '#c96b4c');
        b.ellipse(22, 18, 2.8, 2.4, '#d4ab4e');
        b.ellipse(18, 15, 2.6, 2.2, '#bf565b');
      }
    }
  }
}

type WallSpriteKind = 'wallWood' | 'wallWindow' | 'wallDoor';

/**
 * Four-direction wall sprite family: 0=front, 1=right side, 2=back, 3=left side.
 * Front carries door/window detail, back shows structural cross-bracing, sides show thick timber profile.
 */
function drawWallFamily(b: PixelBuffer, kind: WallSpriteKind, s: StationVisualState): void {
  const face = s.wallFace ?? 0;
  if (face === 1 || face === 3) {
    // Narrow side profile timber with end-grain cap and shaded edge
    woodPlanks(b, 11, 3, 14, 34, 6);
    const shade = face === 3 ? PALETTE.woodDark : PALETTE.woodMid;
    b.rect(11, 3, 3, 34, shade);
    b.line(25, 4, 25, 36, PALETTE.woodDark, 1);
    b.rect(13, 3, 10, 2, PALETTE.woodHi);
    b.rect(13, 35, 10, 2, PALETTE.woodDark);
    return;
  }

  const isBack = face === 2;
  // Timber base + plank panel
  woodPlanks(b, 4, 3, 28, 34, 5);
  // Outer structural frame posts + top/bottom rails
  b.line(4, 3, 31, 3, PALETTE.woodHi, 2);
  b.line(4, 36, 31, 36, PALETTE.woodDark, 2);
  b.line(4, 3, 4, 36, PALETTE.woodLight, 2);
  b.line(31, 3, 31, 36, PALETTE.woodDark, 2);

  if (isBack) {
    // Back face: exposed diagonal braces + studs (reads clearly as reverse side)
    b.line(7, 7, 28, 33, PALETTE.woodDark, 2);
    b.line(28, 7, 7, 33, PALETTE.woodDark, 2);
    b.line(17, 4, 17, 36, PALETTE.woodMid, 1);
    b.rect(14, 19, 6, 2, PALETTE.ironMid);
    b.set(15, 20, PALETTE.nail);
    b.set(18, 20, PALETTE.nail);
    return;
  }

  if (kind === 'wallWindow') {
    // Window opening + glass panes (light-transmitting pale sky tint)
    b.rect(9, 10, 18, 16, PALETTE.woodDark);
    b.rect(10, 11, 16, 14, PALETTE.oceanCrest);
    b.rect(11, 12, 14, 12, PALETTE.waterLight, 215);
    b.rect(12, 13, 5, 4, PALETTE.waterHi, 150);
    b.line(18, 11, 18, 25, PALETTE.woodDark, 2);
    b.line(10, 18, 26, 18, PALETTE.woodDark, 2);
    b.line(12, 13, 15, 16, PALETTE.paperWhite, 1);
    b.line(21, 21, 24, 24, PALETTE.paperWhite, 1);
    // Sill shadow
    b.line(9, 26, 27, 26, PALETTE.woodHi, 1);
    return;
  }

  if (kind === 'wallDoor') {
    if (s.toggle) {
      // Open doorway with dark interior + door leaf edge hint
      b.rect(9, 9, 18, 27, PALETTE.inkDeep);
      b.rect(10, 10, 4, 26, PALETTE.woodDark);
      b.line(26, 10, 26, 35, PALETTE.woodDark, 1);
      b.rect(9, 9, 18, 2, PALETTE.woodHi);
    } else {
      // Closed door panel with iron hinges, planks and brass knob
      b.rect(8, 8, 20, 29, PALETTE.woodDark);
      woodPlanks(b, 9, 9, 18, 27, 5);
      b.rect(9, 14, 5, 2, PALETTE.ironMid);
      b.rect(9, 28, 5, 2, PALETTE.ironMid);
      b.set(10, 15, PALETTE.ironHi);
      b.set(10, 29, PALETTE.ironHi);
      b.ellipse(23, 24, 2, 2, PALETTE.fireCore);
      b.set(22, 23, PALETTE.fireMid);
    }
    return;
  }

  // Plain wood wall front: vertical studs + center rail
  b.line(12, 5, 12, 35, PALETTE.woodDark, 1);
  b.line(24, 5, 24, 35, PALETTE.woodDark, 1);
  b.rect(5, 19, 26, 2, PALETTE.woodLight);
  b.set(7, 20, PALETTE.nail);
  b.set(28, 20, PALETTE.nail);
}

type FenceFace = 0 | 1 | 2 | 3;

/**
 * Four-direction fence sprite family: front/back show horizontal rails with two posts,
 * left/right show the narrow end-on profile so edge-aligned fences read cleanly.
 */
function drawFenceFamily(b: PixelBuffer, s: StationVisualState): void {
  const face = (s.wallFace ?? s.facing ?? 0) as FenceFace;
  if (face === 1 || face === 3) {
    woodPlanks(b, 13, 6, 10, 31, 4);
    const shade = face === 3 ? PALETTE.woodDark : PALETTE.woodMid;
    b.rect(13, 6, 3, 31, shade);
    b.rect(11, 4, 14, 4, PALETTE.woodLight);
    b.rect(11, 33, 14, 4, PALETTE.woodDark);
    b.rect(15, 17, 6, 5, PALETTE.woodHi);
    return;
  }
  const isBack = face === 2;
  woodPlanks(b, 4, 12, 6, 25, 3);
  woodPlanks(b, 26, 12, 6, 25, 3);
  const railHi = isBack ? PALETTE.woodMid : PALETTE.woodHi;
  const railMid = isBack ? PALETTE.woodDark : PALETTE.woodLight;
  box(b, 3, 18, 30, 4, railHi, railMid, PALETTE.woodDark);
  box(b, 3, 28, 30, 4, railHi, railMid, PALETTE.woodDark);
  if (isBack) {
    b.line(8, 20, 28, 30, PALETTE.woodDark, 1);
    b.set(7, 19, PALETTE.nail);
    b.set(29, 29, PALETTE.nail);
  } else {
    b.set(7, 19, PALETTE.nail);
    b.set(29, 19, PALETTE.nail);
    b.set(7, 29, PALETTE.nail);
    b.set(29, 29, PALETTE.nail);
  }
}

const STAIR_DEEP = '#2b2118';
const STAIR_CAVITY = '#1b140f';
const STAIR_SHADE = '#4d3a28';
const STAIR_RIDGE = '#7b6043';
const STAIR_GLINT = '#c4a77c';

function stairBolt(b: PixelBuffer, x: number, y: number): void {
  b.set(x, y, PALETTE.ironMid);
  b.set(x + 1, y, PALETTE.nail);
  b.set(x, y + 1, PALETTE.nail);
}

/** Front elevation: stairs climb away from camera, showing lit treads, shaded risers and thick side stringers. */
function drawStairsFront(b: PixelBuffer): void {
  // Deck contact base board under the bottom step
  b.rect(5, 35, 25, 2, STAIR_SHADE);
  b.line(5, 35, 29, 35, STAIR_RIDGE, 1);
  b.line(5, 36, 29, 36, STAIR_DEEP, 1);

  // Dark recess behind the steps so every gap reads as real depth
  b.polygon([[6, 36], [12, 5], [23, 5], [29, 36]], STAIR_CAVITY);

  // Stacked wooden steps: bright top tread, shadowed nosing and planked riser.
  for (let i = 5; i >= 0; i--) {
    const xL = 7 + i;
    const xR = 28 - i;
    const w = xR - xL + 1;
    const y = 30 - i * 5;

    // Tread top surface (catches top light)
    b.rect(xL, y, w, 1, i % 2 === 0 ? STAIR_GLINT : PALETTE.woodHi);
    b.rect(xL, y + 1, w, 1, PALETTE.woodLight);
    b.line(xL + 2 + (i % 3), y + 1, Math.min(xR - 2, xL + 5 + (i % 3)), y + 1, PALETTE.woodMid, 1);
    b.set(xL + 1, y + 1, PALETTE.nail);
    b.set(xR - 1, y + 1, PALETTE.nail);

    // Riser face (in shade under the nosing)
    b.rect(xL, y + 2, w, 1, STAIR_SHADE);
    b.rect(xL, y + 3, w, 1, PALETTE.woodMid);
    b.rect(xL, y + 4, w, 1, STAIR_SHADE);
    // Lit left edge / shaded right edge on each riser
    b.line(xL, y + 2, xL, y + 4, STAIR_RIDGE, 1);
    b.line(xR, y + 2, xR, y + 4, STAIR_DEEP, 1);
    // Vertical board joint splitting the riser into two planks
    const seam = xL + 4 + (i % 2) * 3;
    if (seam < xR - 1) b.line(seam, y + 2, seam, y + 4, STAIR_DEEP, 1);
    // Small lit catch on the riser plank
    if (w > 10) b.line(xL + 2, y + 3, xL + 4, y + 3, STAIR_RIDGE, 1);
  }

  // Left stringer beam (lit outer edge, inner shadow along the steps)
  b.polygon([[2, 37], [9, 4], [13, 4], [6, 37]], PALETTE.woodMid);
  b.line(2, 37, 9, 4, STAIR_GLINT, 1);
  b.line(3, 36, 9, 5, PALETTE.woodLight, 1);
  b.line(13, 4, 6, 37, STAIR_DEEP, 1);
  b.line(7, 33, 10, 15, PALETTE.woodLight, 1);
  b.line(9, 25, 11, 13, STAIR_SHADE, 1);
  stairBolt(b, 5, 29);
  stairBolt(b, 8, 14);

  // Right stringer beam (shadow side, slightly darker fill with a soft inner highlight)
  b.polygon([[33, 37], [26, 4], [22, 4], [29, 37]], STAIR_SHADE);
  b.line(33, 37, 26, 4, STAIR_DEEP, 1);
  b.line(32, 36, 26, 5, PALETTE.woodMid, 1);
  b.line(22, 4, 29, 37, PALETTE.woodLight, 1);
  b.line(27, 30, 25, 17, STAIR_RIDGE, 1);
  b.line(30, 22, 28, 12, STAIR_DEEP, 1);
  stairBolt(b, 29, 28);
  stairBolt(b, 26, 13);

  // Short newel caps at the top of each stringer
  b.rect(8, 2, 5, 2, PALETTE.woodHi);
  b.line(8, 3, 12, 3, PALETTE.woodLight, 1);
  b.line(8, 4, 12, 4, STAIR_DEEP, 1);
  b.rect(23, 2, 5, 2, PALETTE.woodLight);
  b.line(23, 3, 27, 3, STAIR_SHADE, 1);
  b.line(23, 4, 27, 4, STAIR_DEEP, 1);
}

/** Rear / underside view: exposed structural frame, dark backed treads, braces and iron bolts. */
function drawStairsBack(b: PixelBuffer): void {
  // Base sill on deck
  b.rect(5, 35, 25, 2, STAIR_SHADE);
  b.line(5, 35, 29, 35, STAIR_RIDGE, 1);
  b.line(5, 36, 29, 36, STAIR_DEEP, 1);

  // Deep shadowed rear body
  b.polygon([[6, 36], [12, 5], [23, 5], [29, 36]], STAIR_CAVITY);

  // Back faces of the treads: dark cavity under each board, shadowed board and end cleats
  for (let i = 5; i >= 0; i--) {
    const xL = 7 + i;
    const xR = 28 - i;
    const w = xR - xL + 1;
    const y = 30 - i * 5;
    b.rect(xL, y, w, 2, '#15100c');
    b.rect(xL, y + 2, w, 1, '#33261a');
    b.rect(xL, y + 3, w, 1, STAIR_SHADE);
    b.rect(xL, y + 4, w, 1, PALETTE.woodMid);
    b.line(xL + 2, y + 3, xR - 2, y + 3, '#2f2318', 1);
    // End cleats holding each tread
    b.rect(xL, y + 1, 3, 2, STAIR_SHADE);
    b.line(xL, y + 1, xL + 2, y + 1, STAIR_RIDGE, 1);
    b.rect(xR - 2, y + 1, 3, 2, STAIR_SHADE);
    b.line(xR - 2, y + 1, xR, y + 1, STAIR_RIDGE, 1);
    b.set(xL + 1, y + 2, PALETTE.nail);
    b.set(xR - 1, y + 2, PALETTE.nail);
  }

  // X-shaped diagonal braces tie the rear frame together (reads as a truss, not shelves)
  b.line(9, 34, 26, 10, STAIR_DEEP, 3);
  b.line(9, 33, 26, 9, STAIR_SHADE, 2);
  b.line(10, 32, 25, 11, STAIR_RIDGE, 1);
  b.line(26, 34, 9, 10, STAIR_DEEP, 3);
  b.line(26, 33, 9, 9, STAIR_SHADE, 2);
  b.line(25, 32, 10, 11, STAIR_RIDGE, 1);
  // Central iron gusset plate where the braces cross
  b.rect(16, 19, 4, 4, STAIR_SHADE);
  b.line(16, 19, 19, 19, STAIR_RIDGE, 1);
  b.line(16, 22, 19, 22, STAIR_DEEP, 1);
  stairBolt(b, 17, 20);
  b.set(18, 21, PALETTE.nail);

  // Top landing back board
  b.rect(13, 3, 10, 2, STAIR_SHADE);
  b.line(13, 3, 22, 3, STAIR_RIDGE, 1);
  b.line(13, 4, 22, 4, STAIR_DEEP, 1);

  // Outer stringers in rear shadow tones
  b.polygon([[2, 37], [9, 4], [13, 4], [6, 37]], STAIR_SHADE);
  b.line(2, 37, 9, 4, PALETTE.woodLight, 1);
  b.line(13, 4, 6, 37, STAIR_DEEP, 1);
  b.line(7, 32, 10, 15, STAIR_RIDGE, 1);
  stairBolt(b, 5, 29);
  stairBolt(b, 8, 14);
  b.polygon([[33, 37], [26, 4], [22, 4], [29, 37]], '#3f3023');
  b.line(33, 37, 26, 4, STAIR_DEEP, 1);
  b.line(22, 4, 29, 37, STAIR_SHADE, 1);
  b.line(27, 29, 25, 16, STAIR_SHADE, 1);
  stairBolt(b, 29, 28);
  stairBolt(b, 26, 13);

  // Rear newel caps
  b.rect(8, 2, 5, 2, PALETTE.woodLight);
  b.line(8, 3, 12, 3, STAIR_SHADE, 1);
  b.rect(23, 2, 5, 2, STAIR_SHADE);
  b.line(23, 3, 27, 3, STAIR_DEEP, 1);
}

/** Right-facing side profile (climb toward +X): open riser treads over a thick diagonal stringer. */
function drawStairsSide(b: PixelBuffer): void {
  // Tall landing post at the high end
  b.rect(29, 4, 4, 32, STAIR_SHADE);
  b.line(29, 4, 29, 35, STAIR_RIDGE, 1);
  b.line(32, 4, 32, 35, STAIR_DEEP, 1);
  b.rect(28, 2, 6, 2, PALETTE.woodHi);
  b.line(28, 3, 33, 3, PALETTE.woodLight, 1);
  b.line(28, 4, 33, 4, STAIR_DEEP, 1);

  // Bottom base beam sitting on the deck
  b.rect(2, 34, 31, 3, PALETTE.woodMid);
  b.line(2, 34, 32, 34, STAIR_GLINT, 1);
  b.line(2, 36, 32, 36, STAIR_DEEP, 1);
  b.set(5, 35, PALETTE.nail);
  b.set(14, 35, PALETTE.ironMid);
  b.set(24, 35, PALETTE.nail);

  // Open recessed truss triangle beneath the diagonal stringer
  b.polygon([[4, 34], [28, 10], [28, 34]], STAIR_CAVITY);
  // Vertical truss studs inside the recess
  b.rect(11, 29, 2, 5, STAIR_SHADE);
  b.line(11, 29, 11, 33, STAIR_RIDGE, 1);
  b.rect(19, 21, 2, 13, STAIR_SHADE);
  b.line(19, 21, 19, 33, STAIR_RIDGE, 1);
  // Warm bounce light at the bottom of the recess
  b.line(6, 33, 26, 33, '#33261a', 1);

  // Thick diagonal stringer beam
  b.polygon([[3, 37], [3, 33], [29, 7], [29, 11]], PALETTE.woodMid);
  b.line(3, 33, 29, 7, STAIR_GLINT, 1);
  b.line(4, 34, 29, 8, PALETTE.woodLight, 1);
  b.line(3, 37, 29, 11, STAIR_DEEP, 1);
  b.line(3, 36, 28, 10, STAIR_SHADE, 1);
  // Grain streaks along the beam
  b.line(7, 34, 12, 29, PALETTE.woodLight, 1);
  b.line(13, 30, 18, 25, STAIR_SHADE, 1);
  b.line(19, 24, 24, 19, PALETTE.woodLight, 1);
  stairBolt(b, 6, 32);
  stairBolt(b, 12, 26);
  stairBolt(b, 18, 20);
  stairBolt(b, 24, 14);
  stairBolt(b, 28, 10);

  // Open wooden treads stepping up the stringer (bright top, dark underside shadow)
  for (let i = 0; i < 6; i++) {
    const x = 2 + i * 5;
    const y = 30 - i * 5;
    b.rect(x, y, 5, 1, STAIR_GLINT);
    b.rect(x, y + 1, 5, 1, PALETTE.woodLight);
    b.rect(x, y + 2, 5, 1, STAIR_SHADE);
    b.line(x + 4, y, x + 4, y + 2, STAIR_DEEP, 1);
    b.set(x + 1, y + 1, PALETTE.nail);
    b.line(x + 2, y + 1, x + 3, y + 1, PALETTE.woodMid, 1);
  }

  // Timber corbel block under the top tread + landing lip
  b.rect(27, 8, 4, 2, STAIR_SHADE);
  b.line(27, 8, 30, 8, STAIR_RIDGE, 1);
  b.set(29, 9, PALETTE.nail);
  b.rect(26, 4, 6, 2, PALETTE.woodMid);
  b.line(26, 4, 31, 4, PALETTE.woodLight, 1);
  b.line(26, 5, 31, 5, STAIR_DEEP, 1);
}

export const STATION_DRAWERS: Record<StationKind, StationDrawer> = {
  // Core Survival (also registered here for 100% SSOT coverage & ghost previews!)
  grill: (b, s) => {
    b.ellipse(18, 33, 11, 5, PALETTE.stoneMid);
    b.line(8, 34, 11, 15, PALETTE.woodDark, 2);
    b.line(28, 34, 25, 15, PALETTE.woodDark, 2);
    b.line(7, 17, 29, 17, PALETTE.woodLight, 2);
    if (s.phase === 'working') {
      const f = s.frame;
      b.polygon([[13, 33], [18, 21 - f * 2], [23, 33]], PALETTE.fireMid);
      b.polygon([[15, 33], [18, 25 - f], [21, 33]], PALETTE.fireCore);
      b.ellipse(18, 17, 5, 3, PALETTE.meatMid);
    } else if (s.phase === 'ready') {
      b.ellipse(18, 17, 5.5, 3.2, PALETTE.cookedLight);
    }
  },
  grillAdv: (b, s) => {
    box(b, 6, 22, 24, 14, PALETTE.ironHi, PALETTE.ironMid, PALETTE.ironDark);
    b.line(5, 18, 31, 18, PALETTE.ironHi, 2);
    b.line(8, 18, 8, 24, PALETTE.ironDark, 2);
    b.line(28, 18, 28, 24, PALETTE.ironDark, 2);
    if (s.phase === 'working') {
      b.rect(10, 26 - s.frame, 16, 6, PALETTE.fireMid);
      b.rect(13, 28, 10, 3, PALETTE.fireCore);
    }
    if (s.phase === 'ready' || s.phase === 'working') {
      const c = s.phase === 'ready' ? PALETTE.cookedLight : PALETTE.meatMid;
      b.ellipse(13, 17, 4, 2.5, c);
      b.ellipse(23, 17, 4, 2.5, c);
    }
  },
  purifier: (b, s) => {
    b.line(8, 35, 18, 8, PALETTE.woodMid, 2);
    b.line(28, 35, 18, 8, PALETTE.woodMid, 2);
    b.polygon([[9, 17], [18, 10], [27, 17], [18, 23]], PALETTE.plasticLight);
    box(b, 12, 27, 12, 8, PALETTE.ironHi, PALETTE.ironMid, PALETTE.ironDark);
    if (s.phase === 'working') {
      b.ellipse(18, 22 + s.frame * 2, 2, 2.5, PALETTE.waterLight);
    } else if (s.phase === 'ready') {
      b.ellipse(18, 27, 5, 2, PALETTE.waterLight);
    }
  },
  purifierAdv: (b, s) => {
    box(b, 6, 22, 24, 14, PALETTE.ironHi, PALETTE.ironMid, PALETTE.ironDark);
    b.ellipse(18, 20, 10, 9, '#78bac7');
    b.ellipse(15, 16, 3, 2, PALETTE.waterHi);
    if (s.phase === 'ready' || s.filled) {
      b.rect(9, 27, 18, 5, PALETTE.waterLight);
    } else if (s.phase === 'working') {
      b.ellipse(18, 22 + s.frame * 2, 2, 2, PALETTE.waterHi);
    }
  },
  researchTable: (b) => {
    woodPlanks(b, 4, 20, 28, 16, 2);
    b.rect(8, 13, 11, 8, '#3d6380');
    b.line(10, 16, 17, 16, PALETTE.paperWhite, 1);
    b.rect(21, 14, 7, 7, PALETTE.paperWhite);
    b.ellipse(24, 17, 2, 2, '#c45447');
  },
  net: (b, s) => {
    woodPlanks(b, 4, 26, 28, 10, 1);
    b.rect(7, 28, 22, 6, PALETTE.oceanMid);
    for (let x = 9; x <= 27; x += 4) b.line(x, 28, x, 34, PALETTE.ropeMid, 1);
    b.line(7, 31, 29, 31, PALETTE.ropeMid, 1);
    if (s.filled || s.phase === 'ready') {
      b.rect(11, 28, 5, 4, PALETTE.woodLight);
      b.ellipse(22, 30, 3, 2.5, PALETTE.plasticLight);
    }
  },
  netAdv: (b, s) => {
    // Back-to-front layered build so water never washes out the metal frame and catch never covers the mesh:
    // 1) Wooden raft deck base
    woodPlanks(b, 3, 27, 30, 11, 2);
    // 2) Recessed dark inner cavity + top inner shadow
    box(b, 4, 16, 28, 13, PALETTE.ironMid, PALETTE.ironDark, PALETTE.inkDeep);
    b.rect(6, 18, 24, 10, PALETTE.oceanDeep);
    b.line(6, 18, 29, 18, PALETTE.inkDeep, 1);
    // 3) Translucent sea water layer inside the cavity
    b.rect(6, 19, 24, 9, PALETTE.oceanMid, 200);
    b.line(7, 20, 25, 20, PALETTE.oceanCrest, 1);
    b.line(12, 22, 28, 22, PALETTE.oceanCrest, 1);
    // 4) Floating catch / debris content between water and mesh
    if (s.filled || s.phase === 'ready') {
      b.rect(9, 21, 7, 5, PALETTE.woodLight);
      b.line(9, 22, 15, 22, PALETTE.woodHi, 1);
      b.ellipse(22, 23, 4, 3, PALETTE.plasticMid);
      b.ellipse(21, 22, 2, 1.5, PALETTE.plasticHi);
      b.ellipse(27, 25, 2.5, 1.8, PALETTE.fishMid);
    }
    // 5) Iron mesh bars + rope cross-lines above contents
    for (let x = 8; x <= 28; x += 4) b.line(x, 19, x, 27, PALETTE.ironMid, 1);
    for (let y = 21; y <= 26; y += 3) b.line(6, y, 29, y, PALETTE.ropeMid, 1);
    b.line(6, 23, 29, 23, PALETTE.ropeHi, 1);
    // 6) Outer riveted metal frame + inner shadow lip (keeps 1px dark ink outline consistency with net)
    b.line(4, 16, 31, 16, PALETTE.ironHi, 2);
    b.line(4, 28, 31, 28, PALETTE.ironDark, 2);
    b.line(4, 16, 4, 28, PALETTE.ironMid, 2);
    b.line(31, 16, 31, 28, PALETTE.ironMid, 2);
    b.line(6, 28, 29, 28, PALETTE.inkSoft, 1);
    b.set(7, 17, PALETTE.ironHi);
    b.set(28, 17, PALETTE.ironHi);
    b.set(7, 27, PALETTE.ironHi);
    b.set(28, 27, PALETTE.ironHi);
    // 7) Load indicator: filled mesh glows softly with water crest ticks
    if (s.filled || s.phase === 'ready') {
      b.line(8, 19, 12, 19, PALETTE.waterHi, 1);
      b.line(20, 19, 24, 19, PALETTE.waterHi, 1);
    }
  },
  smelter: (b, s) => {
    box(b, 8, 16, 20, 20, '#c97659', '#9c523a', '#6b3322');
    box(b, 13, 6, 10, 11, '#b56348', '#85422d', '#5c2a1b');
    b.ellipse(18, 29, 5, 5, s.phase === 'working' ? PALETTE.fireMid : PALETTE.inkSoft);
    if (s.phase === 'working') {
      b.ellipse(18, 30 - s.frame, 3, 3, PALETTE.fireCore);
      b.ellipse(18 + s.frame * 2, 4, 4, 2.5, PALETTE.ash);
    } else if (s.phase === 'ready') {
      b.rect(14, 28, 8, 4, '#dce8f2');
    }
  },
  storageSmall: (b) => {
    woodPlanks(b, 6, 18, 24, 18, 3);
    b.rect(10, 18, 3, 18, PALETTE.ironMid);
    b.rect(23, 18, 3, 18, PALETTE.ironMid);
    b.rect(16, 24, 4, 4, PALETTE.fireCore);
  },
  storageMedium: (b) => {
    woodPlanks(b, 4, 14, 28, 22, 4);
    b.rect(8, 14, 3, 22, PALETTE.ironHi);
    b.rect(25, 14, 3, 22, PALETTE.ironHi);
    b.rect(15, 22, 6, 4, '#e0b84c');
    b.line(4, 21, 31, 21, PALETTE.ink, 1);
  },
  locker: (b) => {
    woodPlanks(b, 5, 4, 26, 33, 5);
    b.rect(17, 5, 2, 31, PALETTE.inkSoft);
    b.rect(13, 18, 2, 5, PALETTE.ironHi);
    b.rect(21, 18, 2, 5, PALETTE.ironHi);
    b.rect(7, 8, 8, 3, PALETTE.woodDark);
    b.rect(21, 8, 8, 3, PALETTE.woodDark);
  },
  sign: (b) => {
    b.rect(16, 20, 4, 17, PALETTE.woodDark);
    woodPlanks(b, 5, 7, 26, 15, 2);
    b.line(9, 12, 26, 12, PALETTE.inkSoft, 1);
    b.line(9, 16, 23, 16, PALETTE.inkSoft, 1);
  },
  lantern: (b, s) => {
    b.rect(16, 28, 4, 9, PALETTE.woodDark);
    b.rect(11, 27, 14, 3, PALETTE.ironMid);
    b.rect(12, 11, 12, 16, '#88bec7');
    const fl = s.frame === 0 ? 1 : 0;
    b.ellipse(18, 19 - fl, 4, 5, PALETTE.fireMid);
    b.ellipse(18, 20 - fl, 2.5, 3, PALETTE.fireCore);
    b.polygon([[10, 11], [18, 5], [26, 11]], PALETTE.ironMid);
  },
  fireplace: (b, s) => {
    box(b, 5, 24, 26, 13, PALETTE.stoneLight, PALETTE.stoneMid, PALETTE.stoneDark);
    b.line(9, 25, 27, 25, PALETTE.woodDark, 3);
    const f = s.frame;
    b.polygon([[10, 26], [18, 11 - f * 2], [26, 26]], PALETTE.fireDark);
    b.polygon([[12, 26], [18, 14 - f], [24, 26]], PALETTE.fireMid);
    b.polygon([[15, 26], [18, 18], [21, 26]], PALETTE.fireCore);
  },
  bedSimple: (b) => {
    woodPlanks(b, 3, 22, 30, 13, 2);
    b.rect(4, 14, 4, 22, PALETTE.woodMid);
    b.rect(28, 18, 4, 18, PALETTE.woodMid);
    box(b, 7, 18, 22, 9, '#b56c63', '#964c44', '#6e342e');
    box(b, 7, 15, 8, 6, '#f2ead8', PALETTE.paperWhite, PALETTE.paperDim);
  },
  hammock: (b) => {
    b.rect(4, 10, 4, 27, PALETTE.woodMid);
    b.rect(28, 10, 4, 27, PALETTE.woodMid);
    b.line(7, 14, 12, 22, PALETTE.ropeMid, 2);
    b.line(29, 14, 24, 22, PALETTE.ropeMid, 2);
    b.polygon([[10, 20], [26, 20], [24, 27], [12, 27]], '#6e945e');
    b.line(12, 23, 24, 23, '#a3c991', 1);
    b.ellipse(12, 20, 3, 2, PALETTE.paperWhite);
  },
  paintMill: (b, s) => {
    woodPlanks(b, 6, 20, 24, 16, 3);
    // Waterwheel paddles spinning when working
    const r = s.phase === 'working' && s.frame === 1;
    b.ellipse(18, 16, 9, 9, PALETTE.woodLight);
    if (r) {
      b.line(11, 9, 25, 23, PALETTE.woodDark, 2);
      b.line(25, 9, 11, 23, PALETTE.woodDark, 2);
    } else {
      b.line(18, 6, 18, 26, PALETTE.woodDark, 2);
      b.line(8, 16, 28, 16, PALETTE.woodDark, 2);
    }
    b.ellipse(18, 16, 4, 4, s.phase === 'ready' ? '#c95a50' : PALETTE.plasticLight);
  },

  // Navigation & Propulsion
  streamer: (b, s) => {
    b.rect(16, 6, 3, 31, PALETTE.woodMid);
    b.rect(13, 34, 9, 3, PALETTE.woodDark);
    const wave = s.frame === 1 ? 2 : 0;
    b.polygon([[19, 8], [32, 10 + wave], [30, 15 + wave], [19, 14]], '#c95a4c');
    b.line(20, 11, 30, 12 + wave, '#e68c7d', 1);
  },
  sail: (b, s) => {
    // Combined identity texture (icons / blueprints / ghost). Runtime world rendering splits this
    // into a fixed mast sprite plus a boom+sail sprite that rotates around the mast center.
    drawSailMast(b);
    drawSailCloth(b, s);
  },
  anchorThrow: (b, s) => {
    if (s.toggle) {
      // Dropped: rope descending into water
      b.rect(14, 26, 8, 6, PALETTE.woodMid);
      b.line(18, 26, 18, 38, PALETTE.ropeMid, 2);
      b.ellipse(18, 36, 7, 2, PALETTE.foamLight);
    } else {
      b.ellipse(18, 27, 9, 7, PALETTE.stoneMid);
      b.ellipse(16, 25, 5, 4, PALETTE.stoneLight);
      b.line(12, 23, 24, 31, PALETTE.ropeMid, 2);
      b.line(24, 23, 12, 31, PALETTE.ropeMid, 2);
      b.line(18, 12, 18, 22, PALETTE.ropeHi, 2);
    }
  },
  anchorStationary: (b, s) => {
    woodPlanks(b, 6, 22, 24, 14, 2);
    b.rect(10, 12, 16, 6, PALETTE.ironMid);
    if (s.toggle) {
      // Dropped chain
      b.line(18, 18, 18, 37, PALETTE.ironDark, 2);
      b.rect(26, 13, 4, 4, PALETTE.danger);
    } else {
      // Raised iron anchor visible
      b.line(18, 16, 18, 32, PALETTE.ironHi, 3);
      b.line(11, 29, 25, 29, PALETTE.ironHi, 3);
      b.line(13, 21, 23, 21, PALETTE.ironMid, 2);
    }
  },
  anchorAdv: (b, s) => {
    box(b, 5, 18, 26, 18, '#a8c2d1', '#6e8494', '#3f4f5c');
    b.rect(11, 10, 14, 8, '#dce8f0');
    b.rect(24, 22, 4, 4, s.toggle ? PALETTE.danger : '#6bd48c');
    if (s.toggle) {
      b.line(18, 18, 18, 37, PALETTE.ironHi, 2);
    } else {
      b.ellipse(18, 27, 5, 5, PALETTE.ironDark);
      b.ellipse(18, 27, 2.5, 2.5, '#9cb6c9');
    }
  },
  steeringWheel: (b) => {
    woodPlanks(b, 12, 22, 12, 15, 2);
    b.ellipse(18, 16, 11, 11, PALETTE.woodDark);
    b.ellipse(18, 16, 9, 9, PALETTE.woodMid);
    b.ellipse(18, 16, 5.5, 5.5, PALETTE.inkSoft);
    b.line(18, 3, 18, 29, PALETTE.woodHi, 2);
    b.line(5, 16, 31, 16, PALETTE.woodHi, 2);
    b.line(9, 7, 27, 25, PALETTE.woodLight, 2);
    b.line(27, 7, 9, 25, PALETTE.woodLight, 2);
    b.ellipse(18, 16, 3, 3, '#d4ab4e');
  },
  engine: (b, s) => {
    // Chimney + smoke when running
    box(b, 9, 7, 7, 13, PALETTE.ironHi, PALETTE.ironMid, PALETTE.ironDark);
    if (s.toggle || s.phase === 'working') {
      const f = s.frame;
      b.ellipse(12 + f * 3, 4 - f, 4, 3, PALETTE.ash);
      b.ellipse(16 + f * 2, 2, 3, 2, PALETTE.paperDim);
    }
    // Engine block + firebox
    box(b, 4, 18, 26, 18, '#8a969e', PALETTE.ironMid, PALETTE.ironDark);
    b.rect(7, 24, 9, 7, s.toggle || s.phase === 'working' ? PALETTE.fireMid : PALETTE.inkSoft);
    if (s.toggle || s.phase === 'working') {
      b.rect(9, 26, 5, 3, PALETTE.fireCore);
    }
    // Rotating brass flywheel
    b.ellipse(25, 27, 6.5, 6.5, '#c49a4c');
    b.ellipse(25, 27, 4, 4, PALETTE.ironDark);
    if (s.frame === 0) {
      b.line(25, 21, 25, 33, '#e8c474', 2);
      b.line(19, 27, 31, 27, '#e8c474', 2);
    } else {
      b.line(21, 23, 29, 31, '#e8c474', 2);
      b.line(29, 23, 21, 31, '#e8c474', 2);
    }
  },
  engineControls: (b) => {
    box(b, 8, 16, 20, 20, '#8a969e', PALETTE.ironMid, PALETTE.ironDark);
    b.line(13, 18, 11, 7, PALETTE.ironHi, 2);
    b.ellipse(11, 7, 3, 2.5, '#c95247');
    b.line(23, 18, 25, 9, PALETTE.ironHi, 2);
    b.ellipse(25, 9, 3, 2.5, '#6ba364');
    b.rect(12, 23, 12, 6, '#28594f');
    b.line(14, 26, 22, 26, '#7fe0a3', 1);
  },

  // 2F Building & Architecture
  wallWood: (b, s) => drawWallFamily(b, 'wallWood', s),
  wallWindow: (b, s) => drawWallFamily(b, 'wallWindow', s),
  wallDoor: (b, s) => drawWallFamily(b, 'wallDoor', s),
  pillar: (b) => {
    woodPlanks(b, 14, 2, 8, 35, 6);
    b.rect(11, 2, 14, 4, PALETTE.woodLight);
    b.rect(11, 33, 14, 4, PALETTE.woodDark);
  },
  stairs: (b, s) => {
    const face = s.facing ?? 0;
    if (face === 1) {
      drawStairsSide(b);
      return;
    }
    if (face === 3) {
      // Left-facing side profile: mirror the right-facing construction so every surface stays detailed.
      const tmp = new PixelBuffer(36, 40);
      drawStairsSide(tmp);
      for (let y = 0; y < 40; y++) {
        for (let x = 0; x < 36; x++) {
          const i = (y * 36 + x) * 4;
          if (tmp.data[i + 3] > 0) {
            b.setRGBA(35 - x, y, tmp.data[i], tmp.data[i + 1], tmp.data[i + 2], tmp.data[i + 3]);
          }
        }
      }
      return;
    }
    if (face === 2) {
      drawStairsBack(b);
      return;
    }
    drawStairsFront(b);
  },
  ziplinePost: (b) => {
    woodPlanks(b, 14, 10, 8, 27, 4);
    box(b, 6, 7, 24, 5, PALETTE.ironHi, PALETTE.ironMid, PALETTE.ironDark);
    b.ellipse(18, 13, 3.5, 3.5, '#d4ab4e');
    b.line(4, 10, 32, 10, PALETTE.ropeHi, 1);
  },
  fence: (b, s) => drawFenceFamily(b, s),

  // Farming, Cooking & Beekeeping
  plotSmall: (b, s) => drawPlotStation(b, s, 22, false),
  plotMedium: (b, s) => drawPlotStation(b, s, 28, false),
  plotLarge: (b, s) => {
    drawPlotStation(b, s, 32, false);
    b.rect(3, 25, 3, 10, PALETTE.ironMid);
    b.rect(30, 25, 3, 10, PALETTE.ironMid);
  },
  plotTree: (b, s) => drawPlotStation(b, s, 28, true),
  plotGrass: (b, s) => {
    woodPlanks(b, 3, 25, 30, 11, 2);
    const col = s.wet ? '#638f47' : '#9c8c54';
    const hi = s.wet ? '#88ba66' : '#baa86c';
    b.rect(5, 22, 26, 6, col);
    for (let x = 7; x <= 28; x += 3) {
      b.line(x, 23, x + (x % 2 === 0 ? -1 : 1), 17, hi, 1);
    }
  },
  scarecrow: (b) => {
    b.rect(16, 12, 4, 25, PALETTE.woodMid);
    b.line(6, 19, 30, 19, PALETTE.woodLight, 3);
    box(b, 12, 18, 12, 11, '#a6483d', '#82332a', '#59201a');
    b.ellipse(18, 11, 5.5, 5.5, '#d4be8a');
    b.polygon([[10, 8], [18, 2], [26, 8]], '#b8944c');
    b.set(16, 11, PALETTE.ink);
    b.set(20, 11, PALETTE.ink);
  },
  birdNest: (b, s) => {
    b.ellipse(18, 30, 13, 6.5, PALETTE.ropeDark);
    b.ellipse(18, 29, 11, 4.5, PALETTE.ropeMid);
    b.ellipse(18, 28, 8, 3, PALETTE.woodDark);
    if (s.filled || s.phase === 'ready') {
      b.ellipse(15, 26, 3, 3.8, PALETTE.paperWhite);
      b.ellipse(21, 26, 3, 3.8, PALETTE.paperWhite);
      b.line(23, 25, 28, 21, PALETTE.paperDim, 2);
    }
  },
  beehive: (b, s) => {
    woodPlanks(b, 8, 13, 20, 23, 4);
    b.polygon([[6, 14], [18, 7], [30, 14]], '#cfa042');
    b.rect(15, 26, 6, 4, PALETTE.ink);
    if (s.phase === 'ready' || s.filled) {
      b.rect(11, 29, 3, 5, '#e8ba4c');
      b.rect(22, 28, 3, 6, '#e8ba4c');
    }
    // Orbiting animated bees!
    const dy = s.frame === 0 ? 0 : 2;
    b.rect(6, 10 + dy, 3, 2, '#f0cf4c');
    b.set(7, 10 + dy, PALETTE.ink);
    b.rect(28, 16 - dy, 3, 2, '#f0cf4c');
    b.set(29, 16 - dy, PALETTE.ink);
  },
  cookingPot: (b, s) => {
    b.ellipse(18, 33, 10, 4, PALETTE.stoneMid);
    box(b, 8, 15, 20, 16, PALETTE.ironHi, PALETTE.ironMid, PALETTE.ironDark);
    b.ellipse(18, 15, 10, 3.5, s.phase === 'ready' ? '#e8b85c' : '#8c5e3c');
    if (s.phase === 'working') {
      b.polygon([[13, 33], [18, 26 - s.frame], [23, 33]], PALETTE.fireMid);
      b.line(14, 11 - s.frame, 14, 6 - s.frame, PALETTE.paperWhite, 1);
      b.line(22, 10 + s.frame, 22, 5 + s.frame, PALETTE.paperWhite, 1);
    }
  },
  juicer: (b, s) => {
    box(b, 9, 22, 18, 14, PALETTE.woodLight, PALETTE.woodMid, PALETTE.woodDark);
    box(b, 11, 10, 14, 13, '#b8e3eb', '#8bc2cf', '#5a8f9c');
    b.rect(13, 14, 10, 8, s.phase === 'ready' ? '#d46b5c' : '#cfa042');
    b.rect(10, 8, 16, 3, PALETTE.ironMid);
  },
  biofuelRefiner: (b, s) => {
    box(b, 5, 16, 14, 20, PALETTE.ironHi, PALETTE.ironMid, PALETTE.ironDark);
    box(b, 19, 12, 12, 24, '#e0c05c', '#c4a641', '#7d6824');
    b.line(13, 12, 23, 12, PALETTE.ironHi, 2);
    if (s.phase === 'working') {
      b.rect(8, 22 + s.frame, 8, 6, PALETTE.fireMid);
    }
  },
  biofuelRefinerAdv: (b, s) => {
    box(b, 4, 14, 15, 22, '#dce8f2', '#8fa4b8', '#4d5c6b');
    box(b, 19, 10, 13, 26, '#f0d068', '#c4a641', '#7d6824');
    b.rect(7, 18, 9, 5, s.phase === 'working' ? '#6bd48c' : '#355c4a');
  },

  // Pipes, Power & Economy
  fuelPipe: (b, s) => {
    const vertical = (s.facing ?? 0) === 1 || (s.facing ?? 0) === 3;
    if (vertical) {
      box(b, 14, 2, 8, 34, '#e0be5a', '#b89444', '#755c24');
      b.rect(12, 15, 12, 8, PALETTE.ironMid);
      b.rect(15, 17, 6, 4, PALETTE.ironHi);
    } else {
      box(b, 2, 25, 32, 8, '#e0be5a', '#b89444', '#755c24');
      b.rect(14, 23, 8, 12, PALETTE.ironMid);
      b.rect(16, 24, 4, 6, PALETTE.ironHi);
    }
  },
  biofuelTank: (b, s) => {
    box(b, 7, 10, 22, 26, '#e0c05c', '#c4a641', '#7d6824');
    b.rect(11, 16, 14, 12, PALETTE.inkSoft);
    if (s.filled) b.rect(12, 18, 12, 9, '#f0cf6e');
    b.rect(14, 7, 8, 4, PALETTE.ironMid);
  },
  waterPipe: (b, s) => {
    const vertical = (s.facing ?? 0) === 1 || (s.facing ?? 0) === 3;
    if (vertical) {
      box(b, 14, 2, 8, 34, PALETTE.waterLight, PALETTE.waterMid, PALETTE.waterDark);
      b.rect(12, 15, 12, 8, PALETTE.ironHi);
      b.rect(15, 17, 6, 4, PALETTE.waterHi);
    } else {
      box(b, 2, 25, 32, 8, PALETTE.waterLight, PALETTE.waterMid, PALETTE.waterDark);
      b.rect(14, 23, 8, 12, PALETTE.ironHi);
      b.rect(16, 24, 4, 6, PALETTE.waterHi);
    }
  },
  waterTank: (b, s) => {
    box(b, 7, 10, 22, 26, PALETTE.waterLight, PALETTE.waterMid, PALETTE.waterDark);
    b.rect(11, 16, 14, 12, PALETTE.oceanDeep);
    if (s.filled) b.rect(12, 18, 12, 9, PALETTE.waterHi);
    b.rect(14, 7, 8, 4, PALETTE.ironHi);
  },
  sprinkler: (b, s) => {
    box(b, 12, 20, 12, 16, PALETTE.ironHi, PALETTE.ironMid, PALETTE.ironDark);
    b.rect(16, 13, 4, 8, PALETTE.ironHi);
    b.line(8, 14, 28, 14, PALETTE.waterLight, 2);
    if (s.phase === 'working') {
      const o = s.frame * 2;
      b.set(6, 11 - o, PALETTE.waterHi);
      b.set(30, 11 + o, PALETTE.waterHi);
      b.set(11, 9 + o, PALETTE.waterLight);
      b.set(25, 9 - o, PALETTE.waterLight);
    }
  },
  batteryCharger: (b, s) => {
    box(b, 6, 14, 24, 22, '#8a969e', PALETTE.ironMid, PALETTE.ironDark);
    b.rect(11, 17, 14, 13, PALETTE.inkSoft);
    if (s.filled || s.phase === 'working' || s.phase === 'ready') {
      b.rect(13, 19, 10, 9, s.phase === 'ready' ? '#7fe0a3' : '#6ea873');
      b.line(18, 20, 16, 24, PALETTE.fireCore, 1);
      b.line(16, 24, 20, 27, PALETTE.fireCore, 1);
    }
  },
  windTurbine: (b, s) => {
    box(b, 15, 13, 6, 24, '#f2ede4', PALETTE.paperWhite, PALETTE.paperDim);
    b.ellipse(18, 13, 3, 3, PALETTE.ironMid);
    if (s.frame === 0) {
      b.line(18, 13, 18, 2, PALETTE.paperWhite, 3);
      b.line(18, 13, 8, 20, PALETTE.paperWhite, 3);
      b.line(18, 13, 28, 20, PALETTE.paperWhite, 3);
    } else {
      b.line(18, 13, 27, 6, PALETTE.paperWhite, 3);
      b.line(18, 13, 8, 8, PALETTE.paperWhite, 3);
      b.line(18, 13, 18, 24, PALETTE.paperWhite, 3);
    }
  },
  recycler: (b, s) => {
    box(b, 5, 12, 26, 24, '#92a38f', '#6b7a68', '#444f42');
    b.rect(9, 15, 18, 10, PALETTE.inkSoft);
    if (s.phase === 'working') {
      b.rect(11, 16 + s.frame * 2, 14, 4, PALETTE.ironHi);
    } else if (s.phase === 'ready') {
      b.rect(12, 17, 12, 7, '#8c867b');
    }
  },
  electricPurifier: (b, s) => {
    box(b, 6, 12, 24, 24, '#c4d8e8', '#7d92a6', '#4a5969');
    b.rect(10, 16, 16, 12, PALETTE.waterMid);
    if (s.phase === 'working' || s.phase === 'ready') {
      b.rect(12, 18, 12, 8, PALETTE.waterHi);
    }
  },
  electricSmelter: (b, s) => {
    box(b, 6, 12, 24, 24, '#c4d8e8', '#7d92a6', '#4a5969');
    b.rect(10, 17, 16, 11, s.phase === 'working' ? PALETTE.fireMid : PALETTE.inkSoft);
    if (s.phase === 'working') b.rect(13, 20, 10, 5, PALETTE.fireCore);
  },
  electricGrill: (b, s) => {
    box(b, 5, 16, 26, 20, '#c4d8e8', '#7d92a6', '#4a5969');
    b.line(7, 16, 29, 16, s.phase === 'working' ? PALETTE.fireMid : PALETTE.ironDark, 2);
    if (s.phase === 'ready' || s.phase === 'working') {
      const c = s.phase === 'ready' ? PALETTE.cookedLight : PALETTE.meatMid;
      b.ellipse(13, 14, 4, 2.2, c);
      b.ellipse(23, 14, 4, 2.2, c);
    }
  },

  // Story Navigation
  receiver: (b, s) => {
    box(b, 5, 13, 26, 23, '#8a969e', PALETTE.ironMid, PALETTE.ironDark);
    b.rect(8, 16, 20, 13, '#173630');
    b.ellipse(18, 22, 6, 5, '#245247');
    // Rotating green radar scanline
    if (s.frame === 0) {
      b.line(18, 22, 23, 18, '#7fe0a3', 1);
    } else {
      b.line(18, 22, 23, 26, '#7fe0a3', 1);
    }
    b.set(14, 20, '#6ebad1');
    b.rect(10, 31, 4, 2, PALETTE.fireCore);
    b.rect(16, 31, 4, 2, '#7fe0a3');
  },
  antenna: (b, s) => {
    b.rect(16, 3, 4, 34, PALETTE.ironHi);
    b.rect(12, 33, 12, 4, PALETTE.ironMid);
    b.line(7, 8, 29, 8, PALETTE.ironHi, 2);
    b.line(10, 14, 26, 14, PALETTE.ironHi, 2);
    b.line(12, 20, 24, 20, PALETTE.ironMid, 2);
    b.ellipse(18, 3, 2, 2, s.frame === 0 ? '#c94c40' : '#f0cf7d');
  },
};

export function renderStationBuffer(kind: StationKind, state: StationVisualState): PixelBuffer {
  const b = new PixelBuffer(36, 40);
  STATION_DRAWERS[kind](b, state);
  b.weather(8, kind.length * 41 + state.frame * 13);
  b.crosshatch(18);
  b.outline(PALETTE.ink, 1);
  return b;
}

const stationTexCache = new Map<string, THREE.CanvasTexture>();

export function getStationTexture(kind: StationKind, state: StationVisualState): THREE.CanvasTexture {
  const gBin =
    state.growth === undefined
      ? 'n'
      : state.growth < 0.35
        ? '0'
        : state.growth < 0.85
          ? '1'
          : '2';
  const faceBin = state.wallFace ?? state.facing ?? 0;
  // Sail orientation is rendered continuously in 3D; only unfold/furl and bulge frame vary its texture.
  const cacheKey =
    kind === 'sail'
      ? `sail|${state.toggle ? 1 : 0}|${state.frame}`
      : `${kind}|${state.phase}|${state.frame}|${state.toggle ? 1 : 0}|${gBin}|${state.wet ? 1 : 0}|${state.isFlower ? 1 : 0}|${state.filled ? 1 : 0}|${faceBin}`;
  const cached = stationTexCache.get(cacheKey);
  if (cached) return cached;
  const tex = renderStationBuffer(kind, state).toTexture();
  stationTexCache.set(cacheKey, tex);
  return tex;
}

export function drawExtraStation(kind: StationKind): THREE.CanvasTexture {
  return getStationTexture(kind, { phase: 'idle', frame: 0, toggle: kind === 'sail' });
}

/**
 * Split sail rendering textures: a static mast (never rotates) and the boom+cloth (rotates 360°).
 * Both share the 36x40 canvas so the texture center (18,20) is the mast rotation pivot.
 */
export function getSailPartTexture(part: 'mast' | 'cloth', state: StationVisualState): THREE.CanvasTexture {
  const cacheKey = `sail_${part}|${state.toggle ? 1 : 0}|${state.frame}`;
  const cached = stationTexCache.get(cacheKey);
  if (cached) return cached;
  const tex = renderSailPartBuffer(part, state).toTexture();
  stationTexCache.set(cacheKey, tex);
  return tex;
}

/** Pure buffer renderer for split sail parts (mast = static anchor, cloth = rotating boom+sail). */
export function renderSailPartBuffer(part: 'mast' | 'cloth', state: StationVisualState): PixelBuffer {
  const b = new PixelBuffer(36, 40);
  if (part === 'mast') {
    drawSailMast(b);
    b.weather(8, 4 * 41);
  } else {
    drawSailCloth(b, state);
    b.weather(8, 4 * 41 + state.frame * 13);
  }
  b.crosshatch(18);
  b.outline(PALETTE.ink, 1);
  return b;
}

export function disposeStationSpriteCache(): void {
  for (const tex of stationTexCache.values()) tex.dispose();
  stationTexCache.clear();
}
