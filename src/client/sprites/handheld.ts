import * as THREE from 'three';
import type { ItemId } from '../../shared/types.js';
import { PALETTE } from '../palette.js';
import { PixelBuffer } from '../pixelArt.js';

export type HandheldHoldMode =
  | 'thrust'
  | 'upright'
  | 'carry'
  | 'aim'
  | 'rod'
  | 'scan'
  | 'hook';

export interface HandheldToolSpec {
  itemId: ItemId;
  /** Texture frames (2 frames for animated items like torch, 1 for static items). */
  textures: THREE.CanvasTexture[];
  /** Native canvas pixel width. */
  pixelWidth: number;
  /** Native canvas pixel height. */
  pixelHeight: number;
  /** World width in meters relative to character height (~1.86m). */
  width: number;
  /** World height in meters (always proportional to pixelWidth:pixelHeight). */
  height: number;
  /** Normalized grip anchor [0..1] from left edge of texture. */
  pivotX: number;
  /** Normalized grip anchor [0..1] from bottom edge of texture. */
  pivotY: number;
  /** How the tool sits & animates in the character's hand. */
  holdMode: HandheldHoldMode;
  /** Base resting rotation in radians (when facing right). */
  restAngle: number;
  /** If true, tool mirrors horizontally instead of rotating upside-down when facing left. */
  uprightOnFlip: boolean;
  /** Optional subtle glow tint for items like torch. */
  glowColor?: string;
}

interface HandheldBufferDef {
  width: number;
  height: number;
  worldScale: number;
  gripX: number;
  gripY: number;
  holdMode: HandheldHoldMode;
  restAngle: number;
  uprightOnFlip: boolean;
  glowColor?: string;
  draw: (b: PixelBuffer, frame: number) => void;
  frames?: number;
}

const DEFAULT_HAND_COLOR = PALETTE.skin;
const DEFAULT_HAND_SHADE = PALETTE.skinShade;

/**
 * Draw a compact Don't Starve style gripping hand clasp right around the tool handle
 * so the item feels genuinely held instead of floating beside the character.
 */
function drawGripHand(b: PixelBuffer, gx: number, gy: number, horizontal = true): void {
  if (horizontal) {
    // Warm shaded fist with subtle finger creases & crisp knuckle highlight
    b.ellipse(gx, gy + 0.5, 3.0, 2.5, PALETTE.inkSoft);
    b.ellipse(gx, gy + 0.2, 2.5, 2.1, DEFAULT_HAND_SHADE);
    b.ellipse(gx, gy - 0.5, 2.1, 1.5, DEFAULT_HAND_COLOR);
    b.set(gx - 1, gy + 1, PALETTE.inkSoft);
    b.set(gx + 1, gy + 1, PALETTE.inkSoft);
  } else {
    b.ellipse(gx + 0.4, gy, 2.5, 3.0, PALETTE.inkSoft);
    b.ellipse(gx + 0.2, gy, 2.1, 2.5, DEFAULT_HAND_SHADE);
    b.ellipse(gx - 0.4, gy - 0.2, 1.6, 2.0, DEFAULT_HAND_COLOR);
    b.set(gx + 1, gy - 1, PALETTE.inkSoft);
    b.set(gx + 1, gy + 1, PALETTE.inkSoft);
  }
}

function drawWoodShaft(b: PixelBuffer, x0: number, y0: number, x1: number, y1: number, thick = 3, light = false): void {
  b.line(x0, y0, x1, y1, light ? PALETTE.woodMid : PALETTE.woodDark, thick + 1);
  b.line(x0, y0, x1, y1, light ? PALETTE.woodLight : PALETTE.woodMid, thick);
  b.line(x0, y0 - 1, x1, y1 - 1, PALETTE.woodHi, 1);
}

function drawMetalShaft(b: PixelBuffer, x0: number, y0: number, x1: number, y1: number, body: string, hi: string, thick = 3): void {
  b.line(x0, y0, x1, y1, PALETTE.ironDark, thick + 1);
  b.line(x0, y0, x1, y1, body, thick);
  b.line(x0, y0 - 1, x1, y1 - 1, hi, 1);
}

function drawRopeWrap(b: PixelBuffer, x: number, y: number, w: number, h: number): void {
  b.rect(x, y, w, h, PALETTE.ropeDark);
  for (let i = 0; i < w; i += 2) {
    b.line(x + i, y, x + Math.min(w - 1, i + 1), y + h - 1, i % 4 === 0 ? PALETTE.ropeHi : PALETTE.ropeMid, 1);
  }
}

function drawLeatherWrap(b: PixelBuffer, x: number, y: number, w: number, h: number, accent = '#d4ab4e'): void {
  b.rect(x, y, w, h, '#5c3c28');
  b.rect(x + 1, y, Math.max(1, w - 2), h, '#7d5439');
  b.line(x, y, x + w - 1, y, accent, 1);
  b.line(x, y + h - 1, x + w - 1, y + h - 1, accent, 1);
}

function drawHookArt(b: PixelBuffer, tier: 'plastic' | 'scrap' | 'titanium', withHand: boolean): void {
  const cx = Math.round(b.width / 2);
  const body =
    tier === 'titanium' ? '#9cb9cc' : tier === 'scrap' ? '#7b8f99' : PALETTE.plasticMid;
  const hi =
    tier === 'titanium' ? '#f2f9ff' : tier === 'scrap' ? '#d8e6ed' : PALETTE.plasticHi;
  const dark =
    tier === 'titanium' ? '#4f6475' : tier === 'scrap' ? '#3d4c54' : PALETTE.plasticDark;
  const collar = tier === 'titanium' ? '#e3c059' : tier === 'scrap' ? PALETTE.capRust : PALETTE.ropeMid;

  // Rope loop at tail
  b.ellipse(cx, 7, 3.8, 3.4, PALETTE.ropeDark);
  b.ellipse(cx, 7, 2.8, 2.4, PALETTE.ropeMid);
  b.ellipse(cx, 7, 1.3, 1.1, PALETTE.ink, 0);
  b.line(cx - 2, 5, cx + 1, 5, PALETTE.ropeHi, 1);

  // Main shank with collar band
  b.rect(cx - 2, 10, 4, 15, dark);
  b.rect(cx - 1, 10, 2, 14, body);
  b.line(cx - 1, 10, cx - 1, 22, hi, 1);
  b.rect(cx - 3, 11, 6, 3, collar);
  b.line(cx - 2, 11, cx + 2, 11, PALETTE.paperWhite, 1);

  if (tier === 'titanium') {
    b.rect(cx - 3, 18, 6, 2, '#5c758a');
    b.set(cx, 18, '#e3f4ff');
  } else if (tier === 'scrap') {
    b.rect(cx - 2, 17, 4, 2, PALETTE.capRust);
    b.set(cx + 1, 17, PALETTE.capHi);
  }

  // Heavy sweeping left & right grapple prongs
  const thick = tier === 'plastic' ? 3 : 4;
  b.line(cx, 24, cx - 9, 19, dark, thick);
  b.line(cx - 9, 19, cx - 9, 11, body, thick - 1);
  b.polygon([[cx - 12, 14], [cx - 8, 8], [cx - 6, 13]], hi);

  b.line(cx, 24, cx + 9, 19, dark, thick);
  b.line(cx + 9, 19, cx + 9, 11, body, thick - 1);
  b.polygon([[cx + 12, 14], [cx + 8, 8], [cx + 6, 13]], hi);

  // Center crown highlight & reinforcing fluke
  b.line(cx - 8, 19, cx, 23, body, 2);
  b.line(cx + 8, 19, cx, 23, body, 2);
  b.rect(cx - 2, 23, 4, 3, body);
  b.set(cx - 1, 23, hi);
  if (tier === 'titanium') {
    b.line(cx - 1, 22, cx + 1, 28, '#9cb9cc', 2);
    b.polygon([[cx - 2, 26], [cx, 31], [cx + 2, 26]], '#cfe6f5');
    b.line(cx, 26, cx, 30, '#f2f9ff', 1);
  } else if (tier === 'scrap') {
    b.polygon([[cx - 2, 25], [cx, 29], [cx + 2, 25]], '#9cb2ba');
  }

  if (withHand) {
    drawGripHand(b, cx, 11, false);
  }
}

function drawSpearArt(b: PixelBuffer, tier: 'wood' | 'metal' | 'titanium'): void {
  const cy = 11;
  // Butt cap / counterweight
  if (tier === 'titanium') {
    b.polygon([[2, cy - 2], [7, cy - 3], [7, cy + 3], [2, cy + 2]], '#758fa3');
    b.set(4, cy - 1, '#e8f5ff');
  } else if (tier === 'metal') {
    b.rect(3, cy - 2, 4, 4, PALETTE.ironMid);
    b.set(4, cy - 1, PALETTE.ironHi);
  } else {
    b.ellipse(4, cy, 2.2, 2.2, PALETTE.woodDark);
  }

  // Long shaft
  if (tier === 'titanium') {
    drawMetalShaft(b, 6, cy, 34, cy, '#6e8394', '#c5dbe8', 3);
  } else if (tier === 'metal') {
    drawWoodShaft(b, 6, cy, 34, cy, 3, false);
    b.rect(19, cy - 2, 3, 4, PALETTE.ironMid);
  } else {
    drawWoodShaft(b, 5, cy, 34, cy, 3, true);
  }

  // Leather/rope binding near spearhead + small fluttering pennant
  if (tier === 'titanium') {
    drawLeatherWrap(b, 30, cy - 3, 5, 6, '#f0cf7d');
    b.polygon([[30, cy + 2], [23, cy + 8], [26, cy + 3], [21, cy + 6]], '#5da1c2');
    b.line(29, cy + 3, 24, cy + 7, '#a8daf0', 1);
  } else if (tier === 'metal') {
    drawLeatherWrap(b, 30, cy - 3, 4, 6, '#d4ab4e');
    b.polygon([[29, cy + 2], [23, cy + 7], [26, cy + 3], [21, cy + 5]], '#a6483d');
  } else {
    drawRopeWrap(b, 29, cy - 3, 5, 6);
    b.polygon([[29, cy + 2], [24, cy + 7], [27, cy + 3]], PALETTE.chars[0].main);
  }

  // Spearhead blade
  if (tier === 'titanium') {
    b.polygon([[33, cy - 6], [51, cy], [33, cy + 6], [36, cy]], '#dbeefa');
    b.polygon([[36, cy], [51, cy], [33, cy + 6]], '#6b8da6');
    b.line(35, cy - 4, 49, cy, '#ffffff', 1);
    b.line(36, cy, 48, cy, '#99c4e0', 1);
    b.polygon([[34, cy - 6], [31, cy - 7], [34, cy - 3]], '#b5d4e8');
    b.polygon([[34, cy + 6], [31, cy + 7], [34, cy + 3]], '#59748a');
  } else if (tier === 'metal') {
    b.polygon([[33, cy - 5], [48, cy], [33, cy + 5]], '#dce8ed');
    b.polygon([[35, cy], [48, cy], [33, cy + 5]], '#6e8491');
    b.line(35, cy - 3, 46, cy, '#ffffff', 1);
    b.rect(34, cy - 1, 2, 2, PALETTE.ironDark);
  } else {
    b.polygon([[33, cy - 4], [45, cy], [33, cy + 4]], PALETTE.stoneLight);
    b.polygon([[35, cy], [45, cy], [33, cy + 4]], PALETTE.stoneMid);
    b.line(34, cy - 2, 43, cy, PALETTE.paperWhite, 1);
  }

  // Gripping hand
  drawGripHand(b, 19, cy, true);
}

function drawAxeArt(b: PixelBuffer, tier: 'stone' | 'metal' | 'titanium'): void {
  const cx = 14;
  // Curved ergonomic handle running bottom-left to top-right
  drawWoodShaft(b, cx - 2, 34, cx + 1, 8, 3, tier !== 'titanium');
  if (tier === 'titanium') {
    drawMetalShaft(b, cx - 2, 34, cx + 1, 8, '#5f7282', '#abc1d1', 3);
  }
  b.rect(cx - 4, 32, 5, 4, PALETTE.woodDark);
  // Rope/leather lashing
  drawRopeWrap(b, cx - 2, 11, 6, 4);

  if (tier === 'titanium') {
    b.polygon([[cx + 1, 7], [28, 3], [30, 12], [26, 20], [cx + 2, 15]], '#b5d0e0');
    b.polygon([[24, 5], [29, 3], [31, 12], [27, 20], [23, 17]], '#f2faff');
    b.line(cx + 3, 10, 23, 9, '#6e8ea6', 1);
    b.rect(cx, 10, 3, 3, '#d4ab4e');
  } else if (tier === 'metal') {
    b.polygon([[cx + 1, 8], [26, 5], [28, 13], [24, 19], [cx + 2, 15]], '#95a9b5');
    b.polygon([[23, 6], [27, 5], [28, 13], [25, 19], [22, 16]], '#e6f0f5');
    b.rect(cx + 2, 10, 2, 3, PALETTE.ironDark);
  } else {
    b.polygon([[cx, 9], [24, 6], [25, 15], [cx + 1, 16]], PALETTE.stoneMid);
    b.polygon([[20, 7], [25, 6], [26, 15], [21, 15]], PALETTE.stoneLight);
    b.line(23, 7, 24, 14, PALETTE.paperWhite, 1);
    b.line(cx - 1, 10, cx + 8, 14, PALETTE.ropeMid, 2);
  }

  drawGripHand(b, cx - 1, 27, false);
}

function drawBowArt(b: PixelBuffer, tier: 'wood' | 'titanium'): void {
  const limb = tier === 'titanium' ? '#8ea9bd' : PALETTE.woodMid;
  const hi = tier === 'titanium' ? '#eaf6ff' : PALETTE.woodHi;
  const grip = tier === 'titanium' ? '#3d4c59' : '#61412b';

  // Bowstring
  b.line(11, 5, 11, 35, PALETTE.ropeHi, 1);
  // Curved limbs
  b.line(11, 5, 19, 9, limb, 3);
  b.line(19, 9, 23, 18, hi, 3);
  b.line(23, 18, 23, 22, grip, 4);
  b.line(23, 22, 19, 31, limb, 3);
  b.line(19, 31, 11, 35, hi, 3);

  if (tier === 'titanium') {
    b.ellipse(11, 5, 2.2, 2.2, '#e3c059');
    b.ellipse(11, 35, 2.2, 2.2, '#e3c059');
    b.rect(20, 14, 4, 2, '#d4ab4e');
    b.rect(20, 24, 4, 2, '#d4ab4e');
  }

  // Nocked arrow resting across bow
  b.line(9, 20, 28, 20, PALETTE.woodLight, 1);
  b.polygon([[27, 17], [33, 20], [27, 23]], tier === 'titanium' ? '#e8f5ff' : PALETTE.stoneLight);
  b.line(7, 18, 11, 20, tier === 'titanium' ? '#6ebad1' : '#c95247', 1);
  b.line(7, 22, 11, 20, tier === 'titanium' ? '#6ebad1' : '#c95247', 1);

  drawGripHand(b, 22, 20, false);
}

function drawFishingRodArt(b: PixelBuffer, tier: 'wood' | 'metal'): void {
  const shaft = tier === 'metal' ? '#95abbd' : PALETTE.woodMid;
  const hi = tier === 'metal' ? '#e6f2fa' : PALETTE.woodHi;

  // Slanted cork/wood handle & spinning reel
  b.line(5, 31, 41, 6, PALETTE.woodDark, 3);
  b.line(5, 31, 41, 6, shaft, 2);
  b.line(6, 30, 41, 5, hi, 1);
  // Cork butt
  b.line(4, 32, 11, 27, '#a88358', 4);
  // Reel
  b.ellipse(15, 29, 3.6, 3.6, tier === 'metal' ? PALETTE.ironHi : PALETTE.woodLight);
  b.ellipse(15, 29, 1.9, 1.9, '#d4ab4e');
  b.set(14, 28, PALETTE.paperWhite);
  // Eyelets along rod
  b.set(24, 18, PALETTE.ironHi);
  b.set(33, 12, PALETTE.ironHi);
  // Hanging fishing line + painted bobber
  b.line(41, 6, 42, 24, PALETTE.paperWhite, 1);
  b.ellipse(42, 25, 2.5, 2.5, tier === 'metal' ? '#e0a938' : '#c95247');
  b.rect(40, 25, 5, 2, PALETTE.paperWhite);
  b.line(42, 28, 42, 31, PALETTE.ironHi, 1);
  b.line(42, 31, 40, 31, PALETTE.ironHi, 1);

  drawGripHand(b, 10, 27, true);
}

const HANDHELD_DEFS: Partial<Record<ItemId, HandheldBufferDef>> = {
  hookPlastic: {
    width: 32,
    height: 36,
    worldScale: 0.72,
    gripX: 16,
    gripY: 11,
    holdMode: 'hook',
    restAngle: -0.22,
    uprightOnFlip: true,
    draw: (b) => drawHookArt(b, 'plastic', true),
  },
  hookScrap: {
    width: 32,
    height: 36,
    worldScale: 0.76,
    gripX: 16,
    gripY: 11,
    holdMode: 'hook',
    restAngle: -0.22,
    uprightOnFlip: true,
    draw: (b) => drawHookArt(b, 'scrap', true),
  },
  hookTitanium: {
    width: 34,
    height: 38,
    worldScale: 0.80,
    gripX: 17,
    gripY: 11,
    holdMode: 'hook',
    restAngle: -0.22,
    uprightOnFlip: true,
    draw: (b) => drawHookArt(b, 'titanium', true),
  },
  spearWood: {
    width: 52,
    height: 22,
    worldScale: 1.38,
    gripX: 19,
    gripY: 11,
    holdMode: 'thrust',
    restAngle: 0,
    uprightOnFlip: false,
    draw: (b) => drawSpearArt(b, 'wood'),
  },
  spearMetal: {
    width: 54,
    height: 22,
    worldScale: 1.46,
    gripX: 19,
    gripY: 11,
    holdMode: 'thrust',
    restAngle: 0,
    uprightOnFlip: false,
    draw: (b) => drawSpearArt(b, 'metal'),
  },
  spearTitanium: {
    width: 56,
    height: 24,
    worldScale: 1.54,
    gripX: 19,
    gripY: 11,
    holdMode: 'thrust',
    restAngle: 0,
    uprightOnFlip: false,
    draw: (b) => drawSpearArt(b, 'titanium'),
  },
  machete: {
    width: 44,
    height: 24,
    worldScale: 1.12,
    gripX: 11,
    gripY: 14,
    holdMode: 'thrust',
    restAngle: 0.14,
    uprightOnFlip: false,
    draw: (b) => {
      // Curved heavy survival machete
      drawLeatherWrap(b, 4, 12, 10, 5, '#c9b489');
      b.rect(13, 10, 3, 8, '#d4ab4e');
      b.polygon([[15, 11], [35, 5], [40, 9], [36, 15], [15, 16]], '#98aab5');
      b.polygon([[16, 14], [35, 10], [40, 9], [36, 15], [15, 16]], '#e6f0f5');
      b.line(16, 10, 33, 6, '#5c6b75', 1);
      b.set(37, 10, '#ffffff');
      drawGripHand(b, 10, 14, true);
    },
  },
  axeStone: {
    width: 34,
    height: 38,
    worldScale: 0.96,
    gripX: 13,
    gripY: 27,
    holdMode: 'carry',
    restAngle: -0.18,
    uprightOnFlip: true,
    draw: (b) => drawAxeArt(b, 'stone'),
  },
  axeMetal: {
    width: 34,
    height: 38,
    worldScale: 1.00,
    gripX: 13,
    gripY: 27,
    holdMode: 'carry',
    restAngle: -0.18,
    uprightOnFlip: true,
    draw: (b) => drawAxeArt(b, 'metal'),
  },
  axeTitanium: {
    width: 36,
    height: 40,
    worldScale: 1.04,
    gripX: 13,
    gripY: 27,
    holdMode: 'carry',
    restAngle: -0.18,
    uprightOnFlip: true,
    draw: (b) => drawAxeArt(b, 'titanium'),
  },
  bowWood: {
    width: 36,
    height: 40,
    worldScale: 1.02,
    gripX: 22,
    gripY: 20,
    holdMode: 'aim',
    restAngle: 0,
    uprightOnFlip: true,
    draw: (b) => drawBowArt(b, 'wood'),
  },
  bowTitanium: {
    width: 36,
    height: 40,
    worldScale: 1.06,
    gripX: 22,
    gripY: 20,
    holdMode: 'aim',
    restAngle: 0,
    uprightOnFlip: true,
    draw: (b) => drawBowArt(b, 'titanium'),
  },
  fishingRodWood: {
    width: 48,
    height: 38,
    worldScale: 1.24,
    gripX: 10,
    gripY: 27,
    holdMode: 'rod',
    restAngle: 0.05,
    uprightOnFlip: true,
    draw: (b) => drawFishingRodArt(b, 'wood'),
  },
  fishingRodMetal: {
    width: 48,
    height: 38,
    worldScale: 1.28,
    gripX: 10,
    gripY: 27,
    holdMode: 'rod',
    restAngle: 0.05,
    uprightOnFlip: true,
    draw: (b) => drawFishingRodArt(b, 'metal'),
  },
  paddle: {
    width: 46,
    height: 22,
    worldScale: 1.26,
    gripX: 14,
    gripY: 11,
    holdMode: 'carry',
    restAngle: 0.45,
    uprightOnFlip: true,
    draw: (b) => {
      drawWoodShaft(b, 4, 11, 29, 11, 3, true);
      b.rect(3, 8, 3, 6, PALETTE.woodDark);
      drawRopeWrap(b, 26, 9, 4, 5);
      b.polygon([[28, 7], [41, 5], [43, 11], [41, 17], [28, 15]], PALETTE.woodLight);
      b.line(30, 8, 41, 7, PALETTE.woodHi, 1);
      b.line(30, 14, 41, 15, PALETTE.woodDark, 1);
      b.rect(34, 9, 4, 4, '#4f6d8a');
      drawGripHand(b, 14, 11, true);
    },
  },
  torch: {
    width: 26,
    height: 38,
    worldScale: 0.96,
    gripX: 13,
    gripY: 26,
    holdMode: 'upright',
    restAngle: -0.10,
    uprightOnFlip: true,
    glowColor: PALETTE.fireMid,
    frames: 2,
    draw: (b, frame) => {
      // Rough wrapped wooden torch handle
      drawWoodShaft(b, 13, 34, 13, 15, 4, false);
      drawRopeWrap(b, 10, 14, 7, 5);
      // Charred bowl rim
      b.ellipse(13, 14, 4.5, 2.2, PALETTE.ash);
      // Lively flickering 2-frame flame
      const sway = frame === 0 ? -1 : 1;
      b.polygon([[8, 13], [13 + sway, 2], [18, 13]], PALETTE.fireDark);
      b.polygon([[9.5, 13], [13 + sway, 4.5], [16.5, 13]], PALETTE.fireMid);
      b.ellipse(13 + sway * 0.4, 10.5, 2.8, 3.8, PALETTE.fireCore);
      b.ellipse(13, 11.5, 1.4, 2.0, PALETTE.paperWhite);
      drawGripHand(b, 13, 26, false);
    },
  },
  shovel: {
    width: 44,
    height: 22,
    worldScale: 1.18,
    gripX: 14,
    gripY: 11,
    holdMode: 'carry',
    restAngle: 0.55,
    uprightOnFlip: true,
    draw: (b) => {
      // D-handle grip on left
      b.rect(3, 8, 4, 6, PALETTE.woodDark);
      b.rect(4, 9, 2, 4, PALETTE.ink, 0);
      drawWoodShaft(b, 6, 11, 29, 11, 3, true);
      b.rect(28, 9, 4, 4, PALETTE.ironDark);
      // Forged spade scoop
      b.polygon([[30, 5], [40, 7], [43, 11], [40, 15], [30, 17]], PALETTE.ironMid);
      b.polygon([[31, 6], [39, 8], [42, 11], [31, 11]], '#b8cad4');
      b.line(33, 7, 40, 10, '#f0f7fc', 1);
      b.line(32, 14, 39, 13, PALETTE.ironDark, 1);
      drawGripHand(b, 14, 11, true);
    },
  },
  shears: {
    width: 34,
    height: 26,
    worldScale: 0.88,
    gripX: 7,
    gripY: 13,
    holdMode: 'carry',
    restAngle: 0.08,
    uprightOnFlip: true,
    draw: (b) => {
      // Spring-handled iron shears
      b.ellipse(7, 8, 3.0, 2.5, '#a34a40');
      b.ellipse(7, 18, 3.0, 2.5, '#a34a40');
      b.line(9, 10, 29, 16, PALETTE.ironMid, 3);
      b.line(9, 16, 29, 9, '#c7d4db', 3);
      b.line(15, 13, 28, 9, '#f2f8fc', 1);
      b.ellipse(15, 13, 2.0, 2.0, '#d4ab4e');
      drawGripHand(b, 7, 13, true);
    },
  },
  sweepNet: {
    width: 44,
    height: 28,
    worldScale: 1.18,
    gripX: 11,
    gripY: 17,
    holdMode: 'carry',
    restAngle: 0.25,
    uprightOnFlip: true,
    draw: (b) => {
      drawWoodShaft(b, 4, 21, 24, 12, 3, true);
      // Net hoop
      b.ellipse(31, 10, 8.5, 6.5, '#b8ad8d');
      b.ellipse(31, 10, 7.2, 5.2, '#e6deca');
      b.ellipse(31, 10, 5.5, 3.8, PALETTE.paperDim, 140);
      // Cross-mesh pixel lines
      b.line(25, 8, 36, 13, PALETTE.ropeMid, 1);
      b.line(26, 12, 37, 8, PALETTE.ropeMid, 1);
      b.line(31, 4, 31, 16, PALETTE.ropeMid, 1);
      drawGripHand(b, 11, 17, true);
    },
  },
  netLauncher: {
    width: 42,
    height: 26,
    worldScale: 1.08,
    gripX: 12,
    gripY: 18,
    holdMode: 'aim',
    restAngle: 0,
    uprightOnFlip: true,
    draw: (b) => {
      // Wooden rifle stock + heavy canister muzzle
      b.polygon([[3, 13], [16, 13], [14, 22], [9, 22], [11, 17], [3, 18]], PALETTE.woodMid);
      b.line(4, 14, 15, 14, PALETTE.woodHi, 1);
      b.rect(14, 9, 20, 7, PALETTE.ironMid);
      b.rect(14, 9, 20, 2, PALETTE.ironHi);
      b.rect(31, 7, 7, 11, '#b8b099');
      b.line(32, 8, 37, 16, PALETTE.ropeDark, 1);
      b.line(37, 8, 32, 16, PALETTE.ropeDark, 1);
      b.rect(20, 7, 5, 2, '#d4ab4e');
      b.set(22, 12, PALETTE.fireCore);
      drawGripHand(b, 12, 18, true);
    },
  },
  metalDetector: {
    width: 44,
    height: 32,
    worldScale: 1.12,
    gripX: 15,
    gripY: 13,
    holdMode: 'scan',
    restAngle: 0,
    uprightOnFlip: true,
    draw: (b) => {
      // Top gauge box
      b.rect(3, 4, 10, 7, '#5c8f61');
      b.rect(5, 6, 6, 2, PALETTE.fireCore);
      b.set(6, 9, '#a6dba8');
      // Angled shaft down to search coil
      drawMetalShaft(b, 12, 11, 31, 24, '#6e7e87', '#b6c7d1', 3);
      // Circular search coil near ground
      b.ellipse(34, 25, 7.5, 3.8, '#537873');
      b.ellipse(34, 25, 6.2, 2.8, '#80b0a8');
      b.ellipse(34, 25, 3.2, 1.4, PALETTE.inkSoft, 0);
      b.line(29, 24, 38, 24, '#b8e3db', 1);
      drawGripHand(b, 15, 13, false);
    },
  },
  paintBrush: {
    width: 38,
    height: 20,
    worldScale: 0.92,
    gripX: 11,
    gripY: 10,
    holdMode: 'carry',
    restAngle: 0.28,
    uprightOnFlip: true,
    draw: (b) => {
      drawWoodShaft(b, 3, 10, 20, 10, 3, true);
      b.rect(19, 6, 5, 8, PALETTE.ironHi);
      b.line(19, 10, 23, 10, PALETTE.ironDark, 1);
      b.polygon([[24, 5], [34, 4], [36, 10], [34, 16], [24, 15]], '#c4a678');
      b.polygon([[29, 4], [34, 4], [36, 10], [34, 16], [29, 16]], '#c45243');
      b.line(25, 7, 34, 6, '#e88b7d', 1);
      b.line(25, 10, 35, 10, '#8f3328', 1);
      b.line(25, 13, 34, 13, '#7d3026', 1);
      drawGripHand(b, 11, 10, true);
    },
  },
};

const handheldCache = new Map<ItemId, HandheldToolSpec>();
const hookProjectileCache = new Map<ItemId, THREE.CanvasTexture>();

export function getHandheldToolSpec(itemId: ItemId): HandheldToolSpec | null {
  const cached = handheldCache.get(itemId);
  if (cached) return cached;
  const def = HANDHELD_DEFS[itemId];
  if (!def) return null;

  const frameCount = def.frames ?? 1;
  const textures: THREE.CanvasTexture[] = [];
  for (let f = 0; f < frameCount; f++) {
    const b = new PixelBuffer(def.width, def.height);
    def.draw(b, f);
    b.weather(5, itemId.length * 41 + f * 17);
    b.outline(PALETTE.ink, 1);
    textures.push(b.toTexture());
  }

  const maxDim = Math.max(def.width, def.height);
  const spec: HandheldToolSpec = {
    itemId,
    textures,
    pixelWidth: def.width,
    pixelHeight: def.height,
    width: (def.width / maxDim) * def.worldScale,
    height: (def.height / maxDim) * def.worldScale,
    pivotX: def.gripX / def.width,
    // Convert top-down pixel Y to bottom-up Three.js UV/plane Y
    pivotY: 1 - def.gripY / def.height,
    holdMode: def.holdMode,
    restAngle: def.restAngle,
    uprightOnFlip: def.uprightOnFlip,
    glowColor: def.glowColor,
  };
  handheldCache.set(itemId, spec);
  return spec;
}

export function getHookProjectileTexture(itemId: ItemId): THREE.CanvasTexture {
  const key: ItemId =
    itemId === 'hookTitanium' || itemId === 'hookScrap' || itemId === 'hookPlastic'
      ? itemId
      : 'hookPlastic';
  const cached = hookProjectileCache.get(key);
  if (cached) return cached;

  const b = new PixelBuffer(32, 34);
  const tier = key === 'hookTitanium' ? 'titanium' : key === 'hookScrap' ? 'scrap' : 'plastic';
  drawHookArt(b, tier, false);
  b.weather(5, key.length * 29 + 7);
  b.outline(PALETTE.ink, 1);
  const tex = b.toTexture();
  hookProjectileCache.set(key, tex);
  return tex;
}

export function renderHandheldToolPreviewBuffer(itemId: ItemId, frame = 0): PixelBuffer | null {
  const def = HANDHELD_DEFS[itemId];
  if (!def) return null;
  const b = new PixelBuffer(def.width, def.height);
  def.draw(b, frame % (def.frames ?? 1));
  b.weather(5, itemId.length * 41 + frame * 17);
  b.outline(PALETTE.ink, 1);
  return b;
}

export function listHandheldToolIds(): ItemId[] {
  return Object.keys(HANDHELD_DEFS) as ItemId[];
}

export function disposeHandheldSpriteCache(): void {
  for (const spec of handheldCache.values()) {
    for (const tex of spec.textures) tex.dispose();
  }
  handheldCache.clear();
  for (const tex of hookProjectileCache.values()) tex.dispose();
  hookProjectileCache.clear();
}
