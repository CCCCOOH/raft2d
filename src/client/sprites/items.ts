import * as THREE from 'three';
import type { ItemId } from '../../shared/types.js';
import { PALETTE } from '../palette.js';
import { PixelBuffer } from '../pixelArt.js';

export type ItemDrawer = (b: PixelBuffer) => void;

// Shared small helpers for crisp Don't Starve paper-cutout iconography on 20x20 grid
function drawFlowerIcon(b: PixelBuffer, petal: string, petalShade: string, center: string): void {
  b.line(10, 11, 10, 18, PALETTE.leafDark, 2);
  b.line(10, 15, 7, 13, PALETTE.leafMid, 1);
  b.line(10, 16, 13, 14, PALETTE.leafLight, 1);
  b.ellipse(10, 6, 3, 2.5, petal);
  b.ellipse(6, 9, 2.8, 2.5, petalShade);
  b.ellipse(14, 9, 2.8, 2.5, petal);
  b.ellipse(8, 12, 2.5, 2.5, petalShade);
  b.ellipse(12, 12, 2.5, 2.5, petal);
  b.ellipse(10, 9, 2.2, 2.2, center);
  b.set(9, 8, PALETTE.paperWhite);
}

function drawPaintBucketIcon(b: PixelBuffer, paint: string, paintDark: string): void {
  b.line(6, 7, 10, 3, PALETTE.ironHi, 1);
  b.line(14, 7, 10, 3, PALETTE.ironHi, 1);
  b.rect(5, 7, 10, 10, PALETTE.ironMid);
  b.rect(5, 7, 2, 10, PALETTE.ironHi);
  b.rect(13, 7, 2, 10, PALETTE.ironDark);
  b.ellipse(10, 7, 5, 2, paint);
  b.rect(6, 8, 8, 4, paint);
  b.rect(7, 11, 2, 4, paint);
  b.rect(11, 11, 2, 3, paintDark);
  b.set(8, 7, PALETTE.paperWhite);
}

function drawSeedPacketIcon(b: PixelBuffer, accent: string, seedCol: string): void {
  b.rect(5, 4, 10, 13, PALETTE.paperDim);
  b.rect(6, 5, 8, 11, PALETTE.paperWhite);
  b.rect(5, 4, 10, 3, accent);
  b.ellipse(10, 11, 3, 3.2, accent);
  b.ellipse(9, 11, 1.3, 1.6, seedCol);
  b.set(11, 10, PALETTE.paperWhite);
  b.line(6, 15, 13, 15, PALETTE.woodMid, 1);
}

function drawFishIcon(b: PixelBuffer, body: string, belly: string, fin: string, stripe?: string): void {
  b.polygon([[3, 10], [6, 6], [6, 14]], fin);
  b.ellipse(11, 10, 6.2, 4, body);
  b.ellipse(11, 12, 4.5, 1.8, belly);
  b.polygon([[9, 6], [12, 4], [13, 7]], fin);
  if (stripe) {
    b.line(9, 7, 9, 12, stripe, 1);
    b.line(12, 7, 12, 12, stripe, 1);
  }
  b.set(15, 9, PALETTE.ink);
  b.set(14, 8, PALETTE.paperWhite);
}

function drawHeadTrophyIcon(b: PixelBuffer, main: string, dark: string, accent: string, horns = false): void {
  b.ellipse(10, 10, 6, 5.5, main);
  b.ellipse(10, 12, 4.5, 3, dark);
  if (horns) {
    b.line(5, 6, 3, 3, accent, 2);
    b.line(15, 6, 17, 3, accent, 2);
  } else {
    b.polygon([[7, 5], [10, 2], [13, 5]], accent);
  }
  b.rect(7, 9, 2, 2, PALETTE.ink);
  b.rect(11, 9, 2, 2, PALETTE.ink);
  b.set(7, 9, PALETTE.fireCore);
  b.set(11, 9, PALETTE.fireCore);
  b.line(8, 14, 12, 14, PALETTE.paperWhite, 1);
}

function drawDishBowlIcon(b: PixelBuffer, soup: string, topping: string): void {
  b.ellipse(10, 13, 7, 4, '#8c5c44');
  b.rect(5, 11, 10, 4, '#a66e52');
  b.ellipse(10, 10, 6.5, 3, soup);
  b.ellipse(8, 10, 2, 1.4, topping);
  b.ellipse(12, 9.5, 1.8, 1.4, PALETTE.paperWhite);
  b.line(8, 5, 8, 7, PALETTE.paperWhite, 1);
  b.line(12, 4, 12, 6, PALETTE.paperWhite, 1);
}

function drawSmoothieCupIcon(b: PixelBuffer, liquid: string, hi: string, garnish: string): void {
  b.line(12, 3, 10, 8, PALETTE.paperWhite, 1);
  b.polygon([[6, 7], [14, 7], [13, 17], [7, 17]], liquid);
  b.rect(7, 8, 2, 8, hi);
  b.ellipse(10, 7, 4.2, 1.5, PALETTE.paperWhite);
  b.ellipse(13, 6, 2, 2, garnish);
}

function drawContainerIcon(
  b: PixelBuffer,
  shape: 'cup' | 'bottle' | 'canteen' | 'bucket',
  body: string,
  fill: string | null
): void {
  if (shape === 'cup') {
    b.polygon([[5, 6], [15, 6], [13, 17], [7, 17]], body);
    b.line(15, 9, 17, 11, body, 1);
    b.line(17, 11, 14, 14, body, 1);
    if (fill) {
      b.ellipse(10, 7, 4.5, 1.5, fill);
      b.set(8, 7, PALETTE.waterHi);
    } else {
      b.ellipse(10, 7, 4.2, 1.4, PALETTE.inkSoft);
    }
  } else if (shape === 'bottle') {
    b.rect(8, 3, 4, 3, PALETTE.capRust);
    b.rect(7, 6, 6, 2, body);
    b.rect(6, 8, 8, 9, body);
    if (fill) b.rect(7, 10, 6, 6, fill);
    b.rect(7, 9, 1, 6, PALETTE.paperWhite);
  } else if (shape === 'canteen') {
    b.rect(8, 3, 4, 2, PALETTE.woodMid);
    b.ellipse(10, 12, 6, 5.5, body);
    b.line(5, 10, 15, 14, PALETTE.ropeMid, 1);
    if (fill) {
      b.ellipse(10, 12, 3.2, 3, fill);
      b.set(9, 11, PALETTE.waterHi);
    }
  } else {
    b.line(5, 7, 10, 3, PALETTE.ironHi, 1);
    b.line(15, 7, 10, 3, PALETTE.ironHi, 1);
    b.polygon([[5, 7], [15, 7], [14, 17], [6, 17]], body);
    b.line(6, 12, 14, 12, PALETTE.ironMid, 1);
    if (fill) b.ellipse(10, 7, 4.8, 1.6, fill);
  }
}

function drawHookIcon(b: PixelBuffer, head: string, hi: string): void {
  b.ellipse(10, 4, 2.2, 2.2, PALETTE.ropeMid);
  b.line(10, 6, 10, 15, head, 2);
  b.line(10, 15, 5, 12, head, 2);
  b.line(5, 12, 6, 8, hi, 2);
  b.line(10, 15, 15, 12, head, 2);
  b.line(15, 12, 14, 8, hi, 2);
}

function drawAxeIcon(b: PixelBuffer, blade: string, edge: string): void {
  b.line(4, 16, 14, 6, PALETTE.woodMid, 2);
  b.line(5, 15, 13, 7, PALETTE.woodHi, 1);
  b.polygon([[10, 4], [17, 5], [16, 12], [11, 9]], blade);
  b.line(16, 5, 16, 11, edge, 1);
  b.rect(11, 7, 2, 2, PALETTE.ropeMid);
}

function drawSpearIcon(b: PixelBuffer, tip: string, edge: string): void {
  b.line(3, 17, 13, 7, PALETTE.woodMid, 2);
  b.line(4, 16, 12, 8, PALETTE.woodHi, 1);
  b.polygon([[11, 6], [18, 2], [14, 9]], tip);
  b.line(13, 5, 17, 3, edge, 1);
  b.rect(10, 8, 2, 2, PALETTE.ropeMid);
}

function drawBowIcon(b: PixelBuffer, limb: string, hi: string): void {
  b.line(6, 4, 6, 16, PALETTE.ropeHi, 1);
  b.line(6, 4, 12, 6, limb, 2);
  b.line(12, 6, 14, 10, hi, 2);
  b.line(14, 10, 12, 14, limb, 2);
  b.line(12, 14, 6, 16, limb, 2);
  b.line(5, 10, 15, 10, PALETTE.woodLight, 1);
}

function drawArrowIcon(b: PixelBuffer, tip: string, fletch: string): void {
  b.line(4, 16, 14, 6, PALETTE.woodMid, 1);
  b.polygon([[12, 5], [17, 3], [15, 8]], tip);
  b.line(3, 14, 6, 14, fletch, 1);
  b.line(6, 17, 6, 14, fletch, 1);
}

function drawOreIcon(b: PixelBuffer, rock: string, vein: string, shine: string): void {
  b.polygon([[5, 14], [4, 9], [8, 5], [14, 6], [16, 11], [13, 16], [7, 16]], rock);
  b.rect(7, 8, 3, 2, vein);
  b.rect(11, 10, 3, 3, vein);
  b.rect(8, 12, 2, 2, vein);
  b.set(8, 8, shine);
  b.set(12, 10, shine);
}

function drawIngotIcon(b: PixelBuffer, top: string, side: string, hi: string): void {
  b.polygon([[4, 11], [9, 6], [16, 8], [11, 13]], top);
  b.polygon([[4, 11], [11, 13], [11, 16], [4, 14]], side);
  b.polygon([[11, 13], [16, 8], [16, 11], [11, 16]], PALETTE.ironDark);
  b.line(6, 10, 10, 7, hi, 1);
}

function drawBaitIcon(b: PixelBuffer, body: string, stripe: string): void {
  b.line(10, 3, 10, 6, PALETTE.ironHi, 1);
  b.ellipse(10, 10, 4.5, 3, body);
  b.line(8, 8, 8, 12, stripe, 1);
  b.line(12, 8, 12, 12, stripe, 1);
  b.line(10, 13, 8, 16, PALETTE.ironHi, 1);
  b.line(10, 13, 12, 16, PALETTE.ironHi, 1);
}

/**
 * Exhaustive 100% coverage registry: every single ItemId in ITEMS has its own
 * dedicated Don't Starve paper-cutout pixel-art drawer. Zero generic fallbacks!
 */
export const ITEM_DRAWERS: Record<ItemId, ItemDrawer> = {
  // T0 Materials
  wood: (b) => {
    b.polygon([[3, 13], [14, 5], [17, 8], [6, 16]], PALETTE.woodMid);
    b.line(5, 13, 14, 7, PALETTE.woodHi, 1);
    b.line(6, 15, 15, 8, PALETTE.woodDark, 1);
    b.set(13, 8, PALETTE.nail);
    b.set(7, 13, PALETTE.nail);
  },
  plastic: (b) => {
    b.rect(8, 3, 4, 2, PALETTE.capRust);
    b.rect(7, 5, 6, 3, PALETTE.plasticMid);
    b.rect(6, 8, 8, 8, PALETTE.plasticLight);
    b.rect(7, 9, 2, 6, PALETTE.plasticHi);
    b.line(6, 12, 13, 12, PALETTE.plasticDark, 1);
  },
  leaf: (b) => {
    b.line(4, 16, 15, 5, PALETTE.leafDark, 2);
    b.polygon([[5, 14], [4, 8], [10, 6], [15, 5], [13, 12], [8, 15]], PALETTE.leafMid);
    b.line(6, 13, 14, 6, PALETTE.leafHi, 1);
    b.line(8, 10, 6, 7, PALETTE.leafLight, 1);
    b.line(11, 8, 13, 11, PALETTE.leafLight, 1);
  },
  rope: (b) => {
    b.ellipse(10, 10, 6, 5, PALETTE.ropeDark);
    b.ellipse(10, 10, 5, 4, PALETTE.ropeMid);
    b.ellipse(10, 10, 2.2, 1.8, PALETTE.inkSoft);
    b.line(6, 8, 9, 7, PALETTE.ropeHi, 1);
    b.line(12, 12, 15, 15, PALETTE.ropeMid, 2);
  },

  // T1/T2 Materials
  scrap: (b) => {
    b.polygon([[4, 13], [6, 5], [15, 6], [14, 14], [8, 16]], PALETTE.ironMid);
    b.line(6, 7, 13, 8, PALETTE.ironHi, 1);
    b.rect(9, 10, 3, 2, PALETTE.capRust);
    b.set(6, 12, PALETTE.ironDark);
    b.set(13, 12, PALETTE.ironDark);
  },
  nail: (b) => {
    b.line(6, 5, 14, 5, PALETTE.ironHi, 2);
    b.line(10, 6, 10, 16, PALETTE.ironMid, 2);
    b.line(9, 6, 9, 14, PALETTE.ironHi, 1);
    b.set(10, 17, PALETTE.ironDark);
  },
  stone: (b) => {
    b.polygon([[4, 14], [5, 8], [10, 5], [15, 8], [16, 14], [10, 16]], PALETTE.stoneMid);
    b.polygon([[6, 9], [10, 6], [13, 9], [9, 11]], PALETTE.stoneLight);
    b.line(6, 14, 14, 14, PALETTE.stoneDark, 1);
  },
  sand: (b) => {
    b.polygon([[3, 15], [7, 8], [12, 7], [17, 15]], '#bfa878');
    b.polygon([[6, 14], [10, 8], [14, 14]], '#d6c396');
    b.set(8, 12, '#8c754d');
    b.set(12, 11, '#8c754d');
    b.set(10, 13, PALETTE.paperWhite);
  },
  clay: (b) => {
    b.ellipse(10, 11, 6, 4.5, '#9c6852');
    b.ellipse(9, 9.5, 4, 2.6, '#bf866c');
    b.ellipse(12, 12.5, 3, 2, '#7d4f3c');
  },
  brick: (b) => {
    b.polygon([[3, 10], [8, 6], [17, 8], [12, 12]], '#c97659');
    b.polygon([[3, 10], [12, 12], [12, 16], [3, 14]], '#9c523a');
    b.polygon([[12, 12], [17, 8], [17, 12], [12, 16]], '#753927');
    b.set(8, 8, '#e39a7d');
  },
  metalOre: (b) => drawOreIcon(b, PALETTE.stoneMid, '#7a94a6', PALETTE.paperWhite),
  copperOre: (b) => drawOreIcon(b, PALETTE.stoneMid, '#c97c4b', '#edb285'),
  titaniumOre: (b) => drawOreIcon(b, '#5c6670', '#a8c2d6', '#eef6fc'),
  metalIngot: (b) => drawIngotIcon(b, '#cfd6db', '#8c969e', '#ffffff'),
  copperIngot: (b) => drawIngotIcon(b, '#e09a68', '#a8653b', '#f5caa8'),
  titaniumIngot: (b) => drawIngotIcon(b, '#dce8f2', '#8fa4b8', '#ffffff'),
  glass: (b) => {
    b.polygon([[5, 4], [15, 4], [15, 16], [5, 16]], '#88bec7');
    b.rect(6, 5, 8, 10, '#a8dbe3');
    b.line(7, 7, 11, 11, PALETTE.paperWhite, 1);
    b.line(9, 6, 13, 10, PALETTE.paperWhite, 1);
  },
  circuit: (b) => {
    b.rect(4, 5, 12, 10, '#4c7a4c');
    b.rect(5, 6, 10, 8, '#669c66');
    b.rect(8, 8, 4, 4, PALETTE.ironDark);
    b.line(5, 7, 8, 7, '#d4ab4e', 1);
    b.line(12, 12, 15, 12, '#d4ab4e', 1);
    b.set(6, 12, '#d4ab4e');
    b.set(13, 7, '#d4ab4e');
  },
  bolt: (b) => {
    b.rect(6, 4, 8, 4, PALETTE.ironHi);
    b.rect(8, 8, 4, 9, PALETTE.ironMid);
    b.line(8, 10, 11, 10, PALETTE.ironDark, 1);
    b.line(8, 13, 11, 13, PALETTE.ironDark, 1);
    b.line(8, 15, 11, 15, PALETTE.ironDark, 1);
  },
  hinge: (b) => {
    b.rect(4, 5, 5, 10, PALETTE.ironMid);
    b.rect(11, 5, 5, 10, PALETTE.ironMid);
    b.rect(9, 4, 2, 12, PALETTE.ironHi);
    b.set(6, 7, PALETTE.ink);
    b.set(6, 12, PALETTE.ink);
    b.set(13, 7, PALETTE.ink);
    b.set(13, 12, PALETTE.ink);
  },
  seaweed: (b) => {
    b.line(7, 17, 6, 5, '#3b6138', 2);
    b.line(10, 17, 11, 4, '#568550', 2);
    b.line(13, 17, 14, 7, '#43703f', 2);
    b.set(10, 7, '#79ad72');
    b.set(7, 10, '#689962');
  },
  vineGoo: (b) => {
    b.ellipse(10, 12, 5.5, 4.5, '#598a47');
    b.ellipse(10, 9, 3.5, 3, '#7cb364');
    b.set(8, 8, PALETTE.paperWhite);
    b.set(13, 14, '#436934');
  },
  explosiveGoo: (b) => {
    b.ellipse(10, 12, 5.5, 4.5, '#96a638');
    b.ellipse(9, 9, 3.5, 3, '#c4d457');
    b.set(8, 8, PALETTE.fireCore);
    b.set(12, 11, PALETTE.fireMid);
  },
  explosivePowder: (b) => {
    b.polygon([[3, 15], [7, 8], [13, 8], [17, 15]], '#b8a040');
    b.polygon([[6, 14], [10, 7], [14, 14]], '#dec85d');
    b.set(10, 5, PALETTE.fireMid);
    b.set(12, 6, PALETTE.fireCore);
  },
  wool: (b) => {
    b.ellipse(7, 11, 3.5, 3.5, PALETTE.paperDim);
    b.ellipse(13, 11, 3.5, 3.5, PALETTE.paperDim);
    b.ellipse(10, 8, 4, 3.5, PALETTE.paperWhite);
    b.ellipse(10, 12, 4, 3, PALETTE.paperWhite);
  },
  feather: (b) => {
    b.line(4, 16, 15, 5, PALETTE.paperDim, 1);
    b.polygon([[7, 13], [8, 7], [15, 4], [13, 11]], PALETTE.paperWhite);
    b.line(8, 12, 14, 6, PALETTE.paperDim, 1);
  },
  leather: (b) => {
    b.polygon([[5, 5], [15, 5], [14, 10], [16, 15], [10, 14], [4, 15], [6, 10]], '#8c6244');
    b.rect(7, 7, 6, 6, '#a67655');
    b.line(6, 13, 13, 13, '#61412b', 1);
  },
  pearl: (b) => {
    b.ellipse(10, 10, 5.5, 5.5, '#d6cfc4');
    b.ellipse(9, 9, 4, 4, '#f2ede4');
    b.rect(7, 7, 2, 2, '#ffffff');
  },
  trashCube: (b) => {
    b.rect(4, 5, 12, 11, '#6e6960');
    b.rect(5, 6, 10, 3, '#8c867b');
    b.rect(6, 9, 3, 2, PALETTE.plasticMid);
    b.rect(11, 10, 3, 3, PALETTE.woodMid);
    b.rect(7, 13, 3, 2, PALETTE.leafMid);
  },
  tradeCoin: (b) => {
    b.ellipse(10, 10, 6, 6, '#b38934');
    b.ellipse(10, 10, 4.5, 4.5, '#e0ba58');
    b.rect(9, 7, 2, 6, '#b38934');
    b.set(8, 7, PALETTE.paperWhite);
  },
  vendingToken: (b) => {
    b.ellipse(10, 10, 5.8, 5.8, '#a6652c');
    b.ellipse(10, 10, 4.2, 4.2, '#d4904c');
    b.rect(8, 8, 4, 4, '#8c4e1c');
    b.set(9, 9, PALETTE.fireCore);
  },
  biofuel: (b) => {
    b.rect(6, 5, 8, 12, '#c4a641');
    b.rect(8, 3, 4, 2, PALETTE.ironMid);
    b.rect(7, 9, 6, 4, '#7d6824');
    b.ellipse(10, 11, 1.5, 2, PALETTE.fireCore);
  },
  honeycomb: (b) => {
    b.ellipse(10, 10, 6, 5.5, '#cfa042');
    b.rect(7, 8, 2, 2, '#8c631c');
    b.rect(11, 8, 2, 2, '#8c631c');
    b.rect(9, 11, 2, 2, '#8c631c');
    b.set(8, 7, PALETTE.fireCore);
  },
  honeyJar: (b) => {
    b.rect(7, 3, 6, 2, PALETTE.woodMid);
    b.rect(6, 5, 8, 11, '#a8dbe3');
    b.rect(7, 7, 6, 8, '#e0a938');
    b.rect(7, 7, 2, 6, '#f2ca6b');
  },
  dirt: (b) => {
    b.polygon([[3, 15], [6, 9], [13, 8], [17, 15]], '#5e4934');
    b.polygon([[6, 14], [10, 9], [14, 14]], '#7a5f44');
    b.set(9, 12, PALETTE.stoneLight);
    b.set(12, 13, '#3d2e20');
  },
  ductTape: (b) => {
    b.ellipse(10, 10, 6, 5.5, '#8f9aa3');
    b.ellipse(10, 10, 3, 2.8, PALETTE.woodDark);
    b.ellipse(10, 10, 1.8, 1.6, PALETTE.inkSoft);
    b.line(6, 7, 11, 6, '#c4cfd6', 1);
  },
  mechanicalPart: (b) => {
    b.ellipse(10, 10, 5.5, 5.5, '#9c8c6e');
    b.rect(9, 3, 2, 14, '#9c8c6e');
    b.rect(3, 9, 14, 2, '#9c8c6e');
    b.ellipse(10, 10, 2.5, 2.5, PALETTE.ironDark);
    b.set(8, 7, PALETTE.paperWhite);
  },

  // Flowers & Paints
  flowerRed: (b) => drawFlowerIcon(b, '#c45a50', '#963b33', PALETTE.fireCore),
  flowerYellow: (b) => drawFlowerIcon(b, '#d9b54c', '#ab892c', '#7a4b21'),
  flowerBlue: (b) => drawFlowerIcon(b, '#5e8ab5', '#3e6287', PALETTE.fireCore),
  flowerWhite: (b) => drawFlowerIcon(b, '#ebe4d8', '#c2b9aa', '#cfa042'),
  flowerBlack: (b) => drawFlowerIcon(b, '#47423e', '#2b2826', '#9e8a6b'),
  paintRed: (b) => drawPaintBucketIcon(b, '#b55046', '#7d3029'),
  paintYellow: (b) => drawPaintBucketIcon(b, '#cfa648', '#967326'),
  paintBlue: (b) => drawPaintBucketIcon(b, '#527a9c', '#35536e'),
  paintWhite: (b) => drawPaintBucketIcon(b, '#e3dcd0', '#b5ad9e'),
  paintBlack: (b) => drawPaintBucketIcon(b, '#3d3835', '#211e1c'),
  paintGreen: (b) => drawPaintBucketIcon(b, '#658552', '#425934'),
  paintGold: (b) => drawPaintBucketIcon(b, '#d6ad52', '#997528'),

  // Seeds (14)
  seedPotato: (b) => drawSeedPacketIcon(b, '#b59d6c', '#7a633d'),
  seedBeet: (b) => drawSeedPacketIcon(b, '#9c5262', '#662b38'),
  seedWatermelon: (b) => drawSeedPacketIcon(b, '#5c7849', '#2b2826'),
  seedPineapple: (b) => drawSeedPacketIcon(b, '#bfa154', '#5c7849'),
  seedStrawberry: (b) => drawSeedPacketIcon(b, '#b85a5e', '#f0cf7d'),
  seedBanana: (b) => drawSeedPacketIcon(b, '#cfb853', '#8c7624'),
  seedPalm: (b) => drawSeedPacketIcon(b, '#785a3a', '#4a3520'),
  seedMango: (b) => drawSeedPacketIcon(b, '#cf9546', '#8f5d22'),
  seedPine: (b) => drawSeedPacketIcon(b, '#466945', '#6b533b'),
  seedFlowerRed: (b) => drawSeedPacketIcon(b, '#b5564d', '#f0cf7d'),
  seedFlowerYellow: (b) => drawSeedPacketIcon(b, '#c9a64c', '#7a4b21'),
  seedFlowerBlue: (b) => drawSeedPacketIcon(b, '#587da1', '#f0cf7d'),
  seedFlowerWhite: (b) => drawSeedPacketIcon(b, '#c9c0b0', '#cfa042'),
  seedFlowerBlack: (b) => drawSeedPacketIcon(b, '#4a4440', '#9e8a6b'),

  // Produce & Raw Food
  potato: (b) => {
    b.ellipse(10, 11, 5.5, 4.2, '#b89866');
    b.ellipse(9, 10, 3.5, 2.5, '#d1b380');
    b.set(8, 11, '#7a5f38');
    b.set(12, 10, '#7a5f38');
    b.set(11, 13, '#7a5f38');
  },
  beet: (b) => {
    b.line(10, 3, 8, 7, PALETTE.leafMid, 1);
    b.line(10, 3, 12, 7, PALETTE.leafLight, 1);
    b.ellipse(10, 11, 4.8, 4.5, '#9c4c5d');
    b.polygon([[7, 13], [13, 13], [10, 17]], '#7a3544');
    b.set(8, 10, '#c46c7e');
  },
  watermelon: (b) => {
    b.ellipse(10, 11, 6.2, 5.5, '#4c733d');
    b.line(7, 6, 7, 16, '#2e4a24', 1);
    b.line(10, 6, 10, 16, '#6e995b', 1);
    b.line(13, 6, 13, 16, '#2e4a24', 1);
  },
  pineapple: (b) => {
    b.line(10, 3, 7, 7, PALETTE.leafLight, 1);
    b.line(10, 3, 10, 7, PALETTE.leafMid, 2);
    b.line(10, 3, 13, 7, PALETTE.leafLight, 1);
    b.ellipse(10, 12, 4.5, 5, '#cfab4e');
    b.line(7, 10, 13, 14, '#8f6b24', 1);
    b.line(13, 10, 7, 14, '#8f6b24', 1);
  },
  strawberry: (b) => {
    b.rect(8, 5, 4, 2, PALETTE.leafLight);
    b.polygon([[6, 7], [14, 7], [10, 16]], '#bf565b');
    b.set(8, 9, PALETTE.fireCore);
    b.set(11, 10, PALETTE.fireCore);
    b.set(10, 13, PALETTE.fireCore);
  },
  banana: (b) => {
    b.line(5, 13, 9, 15, '#cfb853', 3);
    b.line(9, 15, 14, 11, '#e0cb6c', 3);
    b.line(14, 11, 15, 6, '#cfb853', 2);
    b.set(15, 5, PALETTE.woodDark);
    b.set(4, 13, PALETTE.woodDark);
  },
  coconut: (b) => {
    b.ellipse(10, 10, 5.5, 5.5, '#7d6246');
    b.ellipse(10, 10, 3.8, 3.8, '#e8e2d5');
    b.ellipse(10, 10, 2.2, 2.2, '#b8d4d9');
  },
  mango: (b) => {
    b.ellipse(10, 11, 4.5, 5.5, '#cf9546');
    b.ellipse(11, 9, 3, 3.2, '#d46b46');
    b.line(10, 4, 12, 6, PALETTE.leafMid, 1);
  },
  redBerry: (b) => {
    b.line(10, 4, 7, 9, PALETTE.leafDark, 1);
    b.line(10, 4, 13, 9, PALETTE.leafDark, 1);
    b.ellipse(7, 12, 3, 3, '#a63e45');
    b.ellipse(13, 12, 3, 3, '#b84950');
    b.ellipse(10, 14, 3, 3, '#943238');
    b.set(6, 11, PALETTE.paperWhite);
    b.set(12, 11, PALETTE.paperWhite);
  },
  mushroom: (b) => {
    b.rect(8, 10, 4, 6, PALETTE.paperDim);
    b.ellipse(10, 9, 6, 3.8, '#a3896e');
    b.set(8, 8, PALETTE.paperWhite);
    b.set(12, 9, PALETTE.paperWhite);
  },
  turmeric: (b) => {
    b.line(5, 13, 14, 9, '#cc9c3b', 3);
    b.line(9, 11, 13, 14, '#b58428', 2);
    b.set(8, 10, '#edd074');
  },
  chili: (b) => {
    b.line(13, 5, 15, 3, PALETTE.leafMid, 1);
    b.line(5, 14, 10, 13, '#b84238', 3);
    b.line(10, 13, 14, 7, '#d45246', 3);
    b.set(11, 10, '#f08b7d');
  },
  egg: (b) => {
    b.ellipse(10, 11, 4.5, 5.5, '#e0d6c2');
    b.ellipse(9, 9, 2, 2.8, '#f5f0e4');
  },
  milk: (b) => {
    b.rect(7, 4, 6, 3, PALETTE.paperDim);
    b.rect(6, 7, 8, 9, '#f0ece1');
    b.rect(6, 11, 8, 3, '#6b94b0');
    b.rect(7, 8, 1, 7, '#ffffff');
  },
  rawMeat: (b) => {
    b.ellipse(9, 10, 5.5, 4.5, PALETTE.meatMid);
    b.ellipse(8, 9, 3.2, 2.2, PALETTE.meatLight);
    b.ellipse(9, 10, 1.5, 1.5, PALETTE.paperWhite);
    b.line(13, 13, 16, 16, PALETTE.paperWhite, 2);
  },
  cookedMeat: (b) => {
    b.ellipse(9, 10, 5.5, 4.5, PALETTE.cookedMid);
    b.ellipse(8, 9, 3.2, 2.2, PALETTE.cookedLight);
    b.line(6, 9, 12, 8, PALETTE.inkSoft, 1);
    b.line(6, 12, 12, 11, PALETTE.inkSoft, 1);
    b.line(13, 13, 16, 16, PALETTE.paperWhite, 2);
  },
  rawFish: (b) => drawFishIcon(b, '#6b8896', '#b8b6a3', '#49616e'),
  cookedFish: (b) => drawFishIcon(b, '#c99b5d', '#e6c893', '#8c6232', PALETTE.inkSoft),
  rawDrumstick: (b) => {
    b.line(11, 12, 16, 16, PALETTE.paperWhite, 2);
    b.ellipse(8, 9, 4.5, 3.8, '#c47b6e');
    b.ellipse(7, 8, 2.5, 2, '#dba094');
  },
  cookedDrumstick: (b) => {
    b.line(11, 12, 16, 16, PALETTE.paperWhite, 2);
    b.ellipse(8, 9, 4.5, 3.8, '#b8763e');
    b.ellipse(7, 8, 2.5, 2, '#d99a5d');
  },
  rawPomfret: (b) => drawFishIcon(b, '#8ba1a8', '#d4dce0', '#5c727a'),
  rawTilapia: (b) => drawFishIcon(b, '#63826e', '#b5c4b8', '#425c4b'),
  rawMackerel: (b) => drawFishIcon(b, '#4f738a', '#c4d2db', '#345063', '#2b404f'),
  rawSalmon: (b) => drawFishIcon(b, '#bf796a', '#e3b2a6', '#8c4c3f'),
  rawCatfish: (b) => {
    drawFishIcon(b, '#6b6f63', '#a8ab9e', '#4a4d44');
    b.line(16, 11, 18, 12, PALETTE.inkSoft, 1);
    b.line(16, 10, 18, 9, PALETTE.inkSoft, 1);
  },
  rawPuffer: (b) => {
    b.ellipse(10, 10, 5, 4.8, '#b5a86b');
    b.ellipse(10, 12, 3.5, 2.2, PALETTE.paperWhite);
    b.set(5, 7, '#6e653a');
    b.set(15, 7, '#6e653a');
    b.set(10, 4, '#6e653a');
    b.set(13, 9, PALETTE.ink);
  },
  rareFishT1: (b) => drawFishIcon(b, '#5ba6b3', '#b8e3eb', '#3b7a85', '#9ee6f0'),
  rareFishT2: (b) => drawFishIcon(b, '#4d9c6e', '#a8dec0', '#2d6e48', '#8ce3b1'),
  rareFishT3: (b) => drawFishIcon(b, '#d4a644', '#f5e19d', '#9e701e', '#fff0b3'),
  sharkHead: (b) => drawHeadTrophyIcon(b, PALETTE.sharkMid, PALETTE.sharkDark, PALETTE.sharkLight, false),
  boarHead: (b) => drawHeadTrophyIcon(b, '#6b5344', '#47362b', PALETTE.paperWhite, true),
  pufferHead: (b) => drawHeadTrophyIcon(b, '#9e9158', '#6e6338', '#d4c67d', true),
  bearHead: (b) => drawHeadTrophyIcon(b, '#5c4638', '#3d2d23', '#7a5e4c', false),
  hyenaHead: (b) => drawHeadTrophyIcon(b, '#786853', '#524636', '#a39076', false),

  // Dishes & Drinks
  clayBowl: (b) => {
    b.ellipse(10, 12, 6.5, 4, '#9c7158');
    b.ellipse(10, 10, 5.5, 2.2, '#6e4c39');
    b.line(6, 14, 14, 14, '#7a533e', 1);
  },
  vegetableSoup: (b) => drawDishBowlIcon(b, '#8ca65b', '#c96b4c'),
  sharkDinner: (b) => drawDishBowlIcon(b, '#b8764b', PALETTE.cookedHi),
  salmonSalad: (b) => drawDishBowlIcon(b, '#79a15a', '#d98878'),
  coconutChicken: (b) => drawDishBowlIcon(b, '#d9cca3', '#b8763e'),
  headBroth: (b) => drawDishBowlIcon(b, '#8f4c40', PALETTE.paperWhite),
  simpleSmoothie: (b) => drawSmoothieCupIcon(b, '#c9888c', '#e6b5b8', '#cfab4e'),
  coconutBeat: (b) => drawSmoothieCupIcon(b, '#e3dcd0', '#ffffff', '#9c4c5d'),
  strawberrySmoothie: (b) => drawSmoothieCupIcon(b, '#bd5e6b', '#de8a96', '#a63e45'),
  redBerryDrink: (b) => drawSmoothieCupIcon(b, '#9e3e4d', '#c96574', PALETTE.leafLight),
  mangoSmoothie: (b) => drawSmoothieCupIcon(b, '#d49d46', '#edd082', '#d46b46'),

  // Water Containers
  cupEmpty: (b) => drawContainerIcon(b, 'cup', '#a89279', null),
  cupSalt: (b) => drawContainerIcon(b, 'cup', '#a89279', '#386375'),
  cupFresh: (b) => drawContainerIcon(b, 'cup', '#a89279', '#8cd4e6'),
  bottleEmpty: (b) => drawContainerIcon(b, 'bottle', '#7eb2bd', null),
  bottleSalt: (b) => drawContainerIcon(b, 'bottle', '#7eb2bd', '#335c6e'),
  bottleFresh: (b) => drawContainerIcon(b, 'bottle', '#7eb2bd', '#96ddf0'),
  canteenEmpty: (b) => drawContainerIcon(b, 'canteen', '#8c9487', null),
  canteenSalt: (b) => drawContainerIcon(b, 'canteen', '#8c9487', '#355f6e'),
  canteenFresh: (b) => drawContainerIcon(b, 'canteen', '#8c9487', '#9ee2f2'),
  bucketEmpty: (b) => drawContainerIcon(b, 'bucket', '#8c7a64', null),
  bucketMilk: (b) => drawContainerIcon(b, 'bucket', '#8c7a64', '#f2ede4'),

  // Fishing, Bait & Utility
  fishingRodWood: (b) => {
    b.line(4, 16, 14, 4, PALETTE.woodMid, 2);
    b.line(14, 4, 15, 13, PALETTE.paperWhite, 1);
    b.ellipse(15, 14, 1.8, 1.8, '#c95247');
  },
  fishingRodMetal: (b) => {
    b.line(4, 16, 14, 4, '#b5c4cc', 2);
    b.rect(5, 12, 3, 3, PALETTE.ironMid);
    b.line(14, 4, 15, 13, PALETTE.paperWhite, 1);
    b.ellipse(15, 14, 1.8, 1.8, '#e0a938');
  },
  baitBasic: (b) => drawBaitIcon(b, '#8a9c61', '#5c6e3b'),
  baitAdvanced: (b) => drawBaitIcon(b, '#bfa658', '#856d2a'),
  baitRareT1: (b) => drawBaitIcon(b, '#6ba3ad', '#b8e8f0'),
  baitRareT2: (b) => drawBaitIcon(b, '#5e9c78', '#a8ebc4'),
  baitRareT3: (b) => drawBaitIcon(b, '#cfa64c', '#fff0a8'),
  sharkBait: (b) => {
    b.ellipse(10, 11, 5.5, 4, '#b85a50');
    b.line(6, 9, 14, 13, PALETTE.ropeMid, 2);
    b.line(14, 9, 6, 13, PALETTE.ropeMid, 2);
    b.ellipse(10, 5, 2, 2, PALETTE.ropeHi);
  },
  nameTag: (b) => {
    b.polygon([[4, 8], [13, 6], [16, 10], [13, 14], [4, 12]], '#dfd2b8');
    b.set(13, 10, PALETTE.ink);
    b.line(6, 10, 11, 10, PALETTE.inkSoft, 1);
  },
  paintBrush: (b) => {
    b.line(4, 16, 11, 9, PALETTE.woodMid, 2);
    b.rect(10, 7, 3, 3, PALETTE.ironHi);
    b.polygon([[12, 6], [16, 4], [16, 9], [13, 9]], '#c45a4c');
  },
  firework: (b) => {
    b.line(9, 12, 9, 17, PALETTE.woodMid, 1);
    b.rect(7, 6, 5, 7, '#c95247');
    b.line(7, 8, 12, 11, PALETTE.paperWhite, 1);
    b.polygon([[6, 6], [9.5, 2], [13, 6]], '#e0b84c');
  },
  healingSalve: (b) => {
    b.rect(6, 7, 8, 9, '#a89279');
    b.rect(7, 5, 6, 2, PALETTE.woodDark);
    b.rect(9, 9, 2, 5, '#66a85c');
    b.rect(7, 11, 6, 1, '#66a85c');
  },
  goodSalve: (b) => {
    b.rect(6, 7, 8, 9, '#7db89c');
    b.rect(7, 5, 6, 2, '#d4ab4e');
    b.rect(9, 9, 2, 5, PALETTE.paperWhite);
    b.rect(7, 11, 6, 1, PALETTE.paperWhite);
  },
  simpleBomb: (b) => {
    b.ellipse(10, 12, 5, 5, PALETTE.ironDark);
    b.rect(8, 6, 4, 2, PALETTE.ironMid);
    b.line(10, 6, 13, 3, PALETTE.ropeMid, 1);
    b.ellipse(14, 3, 1.8, 1.8, PALETTE.fireCore);
    b.set(8, 10, PALETTE.ironHi);
  },
  keycard: (b) => {
    b.rect(4, 6, 12, 8, '#6e9eb5');
    b.rect(4, 8, 12, 2, PALETTE.inkSoft);
    b.rect(6, 11, 3, 2, PALETTE.fireCore);
  },
  boltCutter: (b) => {
    b.line(5, 16, 10, 9, '#a34a40', 2);
    b.line(15, 16, 10, 9, '#a34a40', 2);
    b.line(8, 9, 7, 4, PALETTE.ironHi, 2);
    b.line(12, 9, 13, 4, PALETTE.ironHi, 2);
  },
  ziplineTool: (b) => {
    b.ellipse(10, 6, 3.2, 3.2, '#8ea3b0');
    b.ellipse(10, 6, 1.4, 1.4, PALETTE.ironDark);
    b.line(10, 9, 10, 14, PALETTE.ironMid, 2);
    b.line(6, 14, 14, 14, PALETTE.woodMid, 2);
  },
  torch: (b) => {
    b.line(8, 17, 11, 9, PALETTE.woodMid, 2);
    b.ellipse(11, 7, 3, 3.5, PALETTE.fireMid);
    b.ellipse(11, 6.5, 1.8, 2.2, PALETTE.fireCore);
  },
  netCanister: (b) => {
    b.rect(6, 5, 8, 11, '#b8b099');
    b.rect(6, 5, 8, 2, PALETTE.ironMid);
    b.line(7, 8, 13, 14, PALETTE.ropeDark, 1);
    b.line(13, 8, 7, 14, PALETTE.ropeDark, 1);
  },

  // Tools & Weapons
  hookPlastic: (b) => drawHookIcon(b, PALETTE.plasticMid, PALETTE.plasticHi),
  hookScrap: (b) => drawHookIcon(b, PALETTE.ironMid, '#c4d4dc'),
  hookTitanium: (b) => drawHookIcon(b, '#9cb6c9', '#eef6fc'),
  axeStone: (b) => drawAxeIcon(b, PALETTE.stoneMid, PALETTE.stoneLight),
  axeMetal: (b) => drawAxeIcon(b, '#9ba8b0', '#e3ecf2'),
  axeTitanium: (b) => drawAxeIcon(b, '#b5cad9', '#ffffff'),
  spearWood: (b) => drawSpearIcon(b, PALETTE.woodLight, PALETTE.woodHi),
  spearMetal: (b) => drawSpearIcon(b, '#a8b8c4', '#eef6fc'),
  spearTitanium: (b) => drawSpearIcon(b, '#c4d8e8', '#ffffff'),
  machete: (b) => {
    b.line(4, 16, 8, 12, PALETTE.woodDark, 2);
    b.polygon([[7, 11], [15, 3], [17, 6], [10, 13]], '#a8b5bd');
    b.line(9, 10, 15, 4, '#eef6fc', 1);
  },
  paddle: (b) => {
    b.line(4, 16, 13, 7, PALETTE.woodMid, 2);
    b.polygon([[10, 6], [15, 3], [17, 6], [13, 10]], PALETTE.woodLight);
    b.line(12, 6, 15, 4, PALETTE.woodHi, 1);
  },
  bowWood: (b) => drawBowIcon(b, PALETTE.woodMid, PALETTE.woodHi),
  bowTitanium: (b) => drawBowIcon(b, '#9cb4c4', '#e8f2fa'),
  arrowStone: (b) => drawArrowIcon(b, PALETTE.stoneMid, PALETTE.paperWhite),
  arrowMetal: (b) => drawArrowIcon(b, '#bcc7cf', '#c95247'),
  arrowTitanium: (b) => drawArrowIcon(b, '#dce8f0', '#6ebad1'),
  shovel: (b) => {
    b.line(5, 15, 12, 8, PALETTE.woodMid, 2);
    b.line(4, 14, 6, 16, PALETTE.woodDark, 2);
    b.polygon([[11, 7], [16, 4], [16, 9], [12, 10]], PALETTE.ironHi);
  },
  shears: (b) => {
    b.ellipse(6, 14, 2.2, 2.2, PALETTE.ironDark);
    b.ellipse(14, 14, 2.2, 2.2, PALETTE.ironDark);
    b.line(7, 12, 13, 4, PALETTE.ironHi, 2);
    b.line(13, 12, 7, 4, '#cfd9e0', 2);
  },
  sweepNet: (b) => {
    b.line(4, 16, 10, 10, PALETTE.woodMid, 2);
    b.ellipse(13, 7, 4, 3.2, '#c4ba99');
    b.ellipse(13, 7, 2.5, 2, '#e6deca');
  },
  netLauncher: (b) => {
    b.rect(4, 9, 11, 4, PALETTE.woodMid);
    b.rect(7, 7, 9, 3, PALETTE.ironMid);
    b.rect(5, 12, 3, 4, PALETTE.woodDark);
    b.rect(14, 6, 2, 5, PALETTE.ironHi);
  },
  metalDetector: (b) => {
    b.line(6, 5, 12, 13, PALETTE.ironMid, 2);
    b.rect(4, 4, 4, 3, '#6ea873');
    b.ellipse(13, 15, 4, 2, '#7ea89e');
    b.set(6, 5, PALETTE.fireCore);
  },

  // Power
  batterySimple: (b) => {
    b.rect(7, 4, 6, 2, PALETTE.ironHi);
    b.rect(6, 6, 8, 11, '#5d9162');
    b.rect(7, 8, 6, 4, '#88c48e');
    b.line(9, 10, 11, 10, PALETTE.fireCore, 1);
    b.line(10, 9, 10, 11, PALETTE.fireCore, 1);
  },
  batteryAdv: (b) => {
    b.rect(7, 4, 6, 2, '#dce8f0');
    b.rect(6, 6, 8, 11, '#4c82ad');
    b.rect(7, 8, 6, 5, '#82bce8');
    b.line(10, 8, 9, 11, PALETTE.fireCore, 1);
    b.line(9, 11, 11, 13, PALETTE.fireCore, 1);
  },

  // Armor & Equipment
  hatCaptain: (b) => {
    b.rect(4, 12, 12, 2, PALETTE.inkSoft);
    b.polygon([[4, 12], [6, 6], [14, 6], [16, 12]], '#3a4b57');
    b.rect(9, 8, 2, 2, PALETTE.fireCore);
    b.line(5, 11, 15, 11, '#d4ab4e', 1);
  },
  headlamp: (b) => {
    b.ellipse(10, 11, 6, 3.5, PALETTE.ironDark);
    b.rect(8, 7, 4, 4, PALETTE.ironMid);
    b.ellipse(10, 9, 2, 2, '#f0e290');
  },
  headlampAdv: (b) => {
    b.ellipse(10, 11, 6, 3.5, '#596b78');
    b.rect(7, 6, 6, 5, '#a8b8c4');
    b.ellipse(10, 8.5, 2.5, 2.5, '#fff5b3');
  },
  helmetLeather: (b) => {
    b.ellipse(10, 10, 6, 5.5, '#8f6244');
    b.rect(4, 11, 12, 4, '#6e4830');
    b.line(7, 6, 13, 6, '#b58462', 1);
  },
  chestLeather: (b) => {
    b.rect(5, 5, 10, 11, '#82573c');
    b.rect(3, 6, 3, 5, '#6e4830');
    b.rect(14, 6, 3, 5, '#6e4830');
    b.rect(8, 5, 4, 2, PALETTE.inkSoft);
    b.line(5, 11, 15, 11, '#c4a641', 1);
  },
  greavesLeather: (b) => {
    b.rect(5, 5, 10, 4, '#82573c');
    b.rect(5, 9, 4, 7, '#734b32');
    b.rect(11, 9, 4, 7, '#734b32');
    b.line(5, 6, 15, 6, '#c4a641', 1);
  },
  backpackSmall: (b) => {
    b.rect(5, 5, 10, 11, '#9c835c');
    b.rect(6, 6, 8, 4, '#b89e74');
    b.rect(7, 11, 6, 4, '#7d6746');
    b.rect(9, 10, 2, 2, PALETTE.fireCore);
  },
  backpackLarge: (b) => {
    b.rect(4, 4, 12, 13, '#8fa3b0');
    b.rect(5, 5, 10, 4, '#b5cad6');
    b.rect(6, 10, 8, 5, '#6c7e8a');
    b.rect(9, 9, 2, 2, '#f0cf6e');
  },
  flippers: (b) => {
    b.polygon([[3, 15], [5, 7], [9, 7], [8, 16]], '#4f7f8c');
    b.polygon([[11, 16], [11, 7], [15, 7], [17, 15]], '#5e96a6');
    b.line(6, 11, 6, 15, '#8ec2cf', 1);
    b.line(14, 11, 14, 15, '#8ec2cf', 1);
  },
  oxygenBottle: (b) => {
    b.rect(8, 3, 4, 2, PALETTE.ironMid);
    b.rect(6, 5, 4, 11, '#6ca0b8');
    b.rect(10, 5, 4, 11, '#58899e');
    b.rect(6, 9, 8, 2, PALETTE.fireCore);
  },

  // Story Collectibles & Safes
  recipeCard: (b) => {
    b.rect(4, 5, 12, 10, '#dfd2b8');
    b.rect(5, 6, 10, 8, '#f2ead8');
    b.line(6, 8, 13, 8, '#a6483d', 1);
    b.line(6, 10, 12, 10, PALETTE.inkSoft, 1);
    b.line(6, 12, 11, 12, PALETTE.inkSoft, 1);
  },
  antennaBlueprint: (b) => {
    b.rect(4, 5, 12, 10, '#3d6380');
    b.rect(5, 6, 10, 8, '#5382a6');
    b.line(10, 7, 10, 13, PALETTE.paperWhite, 1);
    b.line(7, 9, 13, 9, PALETTE.paperWhite, 1);
    b.line(8, 11, 12, 11, PALETTE.paperWhite, 1);
  },
  treasureSafe: (b) => {
    b.rect(4, 5, 12, 11, '#586066');
    b.rect(5, 6, 10, 9, '#727c85');
    b.ellipse(11, 10, 2.5, 2.5, '#d4ab4e');
    b.rect(6, 8, 1, 5, PALETTE.ironDark);
  },
};

export function renderItemIconBuffer(itemId: ItemId): PixelBuffer {
  const b = new PixelBuffer(20, 20);
  const drawer = ITEM_DRAWERS[itemId];
  drawer(b);
  b.weather(7, itemId.length * 37 + itemId.charCodeAt(0));
  b.outline(PALETTE.ink, 1);
  return b;
}

const itemIconCache = new Map<ItemId, HTMLCanvasElement>();

export function getItemIconCanvas(itemId: ItemId): HTMLCanvasElement {
  const cached = itemIconCache.get(itemId);
  if (cached) return cached;
  const cv = renderItemIconBuffer(itemId).toCanvas(2);
  itemIconCache.set(itemId, cv);
  return cv;
}

const toolTexCache = new Map<ItemId, THREE.CanvasTexture>();

export const HANDHELD_TOOL_ITEMS = new Set<ItemId>([
  'hookPlastic',
  'hookScrap',
  'hookTitanium',
  'spearWood',
  'spearMetal',
  'spearTitanium',
  'axeStone',
  'axeMetal',
  'axeTitanium',
  'machete',
  'bowWood',
  'bowTitanium',
  'fishingRodWood',
  'fishingRodMetal',
  'paddle',
  'torch',
  'metalDetector',
  'netLauncher',
  'shovel',
  'shears',
  'sweepNet',
  'paintBrush',
]);

export function getHandheldToolTexture(itemId: ItemId): THREE.CanvasTexture | null {
  if (!HANDHELD_TOOL_ITEMS.has(itemId)) return null;
  const cached = toolTexCache.get(itemId);
  if (cached) return cached;
  const tex = renderItemIconBuffer(itemId).toTexture();
  toolTexCache.set(itemId, tex);
  return tex;
}

export function disposeItemSpriteCache(): void {
  for (const tex of toolTexCache.values()) tex.dispose();
  toolTexCache.clear();
}
