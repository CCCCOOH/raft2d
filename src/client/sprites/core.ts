import * as THREE from 'three';
import { PALETTE } from '../palette.js';
import { PixelBuffer } from '../pixelArt.js';
import type { ResourceKind } from '../../shared/types.js';
import { getExtendedCharacterSpriteSet } from './characters.js';
import { renderSharkFinBuffer, renderSharkHeadBuffer } from './shark.js';

export interface CharacterSpriteSet {
  idle: [THREE.CanvasTexture, THREE.CanvasTexture];
  walk: [THREE.CanvasTexture, THREE.CanvasTexture];
  woundedIdle: [THREE.CanvasTexture, THREE.CanvasTexture];
  woundedWalk: [THREE.CanvasTexture, THREE.CanvasTexture];
  criticalIdle: [THREE.CanvasTexture, THREE.CanvasTexture];
  criticalWalk: [THREE.CanvasTexture, THREE.CanvasTexture];
  swimIdle: [THREE.CanvasTexture, THREE.CanvasTexture];
  swimMove: [THREE.CanvasTexture, THREE.CanvasTexture];
  woundedSwimIdle: [THREE.CanvasTexture, THREE.CanvasTexture];
  woundedSwimMove: [THREE.CanvasTexture, THREE.CanvasTexture];
  criticalSwimIdle: [THREE.CanvasTexture, THREE.CanvasTexture];
  criticalSwimMove: [THREE.CanvasTexture, THREE.CanvasTexture];
  diveIdle: [THREE.CanvasTexture, THREE.CanvasTexture];
  diveMove: [THREE.CanvasTexture, THREE.CanvasTexture];
  downed: THREE.CanvasTexture;
  flash: THREE.CanvasTexture;
  portraitCanvas: HTMLCanvasElement;
}

export interface SpriteLibrary {
  raftTiles: {
    healthy: THREE.CanvasTexture[];
    damaged: THREE.CanvasTexture[];
    critical: THREE.CanvasTexture[];
  };
  raftTriangles: {
    healthy: THREE.CanvasTexture[];
    damaged: THREE.CanvasTexture[];
    critical: THREE.CanvasTexture[];
  };
  characters: CharacterSpriteSet[];
  debris: Partial<Record<ResourceKind, THREE.CanvasTexture>>;
  cookedMeat: THREE.CanvasTexture;
  stations: {
    grillIdle: THREE.CanvasTexture;
    grillWork: [THREE.CanvasTexture, THREE.CanvasTexture];
    grillReady: THREE.CanvasTexture;
    purifierIdle: THREE.CanvasTexture;
    purifierWork: [THREE.CanvasTexture, THREE.CanvasTexture];
    purifierReady: THREE.CanvasTexture;
    researchTable: THREE.CanvasTexture;
    netIdle: THREE.CanvasTexture;
    netFilled: THREE.CanvasTexture;
    smelterIdle: THREE.CanvasTexture;
    smelterWork: [THREE.CanvasTexture, THREE.CanvasTexture];
    smelterReady: THREE.CanvasTexture;
    storageSmall: THREE.CanvasTexture;
    grillAdvIdle: THREE.CanvasTexture;
    grillAdvWork: [THREE.CanvasTexture, THREE.CanvasTexture];
    grillAdvReady: THREE.CanvasTexture;
    purifierAdvIdle: THREE.CanvasTexture;
    purifierAdvWork: [THREE.CanvasTexture, THREE.CanvasTexture];
    purifierAdvReady: THREE.CanvasTexture;
  };
  shark: {
    fin: [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture];
    finFlash: [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture];
    headOpen: [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture];
    headSnap: [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture];
    headFlash: [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture];
  };
  tools: {
    hook: THREE.CanvasTexture;
    hookScrap: THREE.CanvasTexture;
    spear: THREE.CanvasTexture;
    spearMetal: THREE.CanvasTexture;
  };
  effects: {
    shadow: THREE.CanvasTexture;
    particleInk: THREE.CanvasTexture;
    particleFoam: THREE.CanvasTexture;
    particleWood: THREE.CanvasTexture;
    particleFire: THREE.CanvasTexture;
    particleWater: THREE.CanvasTexture;
    particleMeat: THREE.CanvasTexture;
    particleBubble: THREE.CanvasTexture;
    swimRing: [THREE.CanvasTexture, THREE.CanvasTexture];
    badgeMeat: THREE.CanvasTexture;
    badgeWater: THREE.CanvasTexture;
    badgeAlert: THREE.CanvasTexture;
    badgeIngot: THREE.CanvasTexture;
    badgeNet: THREE.CanvasTexture;
  };
  iconCanvases: Record<IconKind, HTMLCanvasElement>;
}

export type IconKind =
  | 'wood'
  | 'plastic'
  | 'leaf'
  | 'rope'
  | 'scrap'
  | 'nail'
  | 'stone'
  | 'sand'
  | 'clay'
  | 'brick'
  | 'metalOre'
  | 'copperOre'
  | 'metalIngot'
  | 'copperIngot'
  | 'glass'
  | 'circuit'
  | 'rawMeat'
  | 'cookedMeat'
  | 'water'
  | 'heart'
  | 'hunger'
  | 'thirst'
  | 'hook'
  | 'spear'
  | 'tile'
  | 'triangleTile'
  | 'elevatedTile'
  | 'armor'
  | 'grill'
  | 'purifier'
  | 'researchTable'
  | 'net'
  | 'smelter'
  | 'storageSmall'
  | 'grillAdv'
  | 'purifierAdv'
  | 'shark';

function drawRaftTileBuffer(seed: number, dmgLevel: 0 | 1 | 2): PixelBuffer {
  const S = 64;
  const buf = new PixelBuffer(S, S);
  const plankCount = 5;
  const ph = S / plankCount;
  const tones = [PALETTE.woodMid, PALETTE.woodLight, PALETTE.woodMid, PALETTE.woodDark];

  for (let p = 0; p < plankCount; p++) {
    const y0 = Math.round(p * ph);
    const y1 = Math.round((p + 1) * ph);
    const base = tones[(p + seed) % tones.length];
    buf.rect(1, y0 + 1, S - 2, y1 - y0 - 2, base);

    // Subtle longitudinal grain streaks
    for (let g = 0; g < 6; g++) {
      const gy = y0 + 2 + ((p * 7 + g * 3 + seed) % Math.max(2, y1 - y0 - 4));
      const gx = 3 + ((seed * 13 + g * 19 + p * 5) % (S - 18));
      const gw = 8 + ((g * 7 + seed) % 16);
      const col = g % 2 === 0 ? PALETTE.woodDark : PALETTE.woodHi;
      buf.line(gx, gy, Math.min(S - 4, gx + gw), gy, col, 1);
    }

    // Staggered plank butt-joint seam
    const splitX = 16 + ((p * 23 + seed * 11) % 30);
    buf.line(splitX, y0 + 1, splitX, y1 - 1, PALETTE.inkSoft, 1);
    // Nail heads beside seam
    buf.rect(splitX - 3, y0 + 3, 2, 2, PALETTE.nail);
    buf.rect(splitX - 3, y1 - 5, 2, 2, PALETTE.nail);
    buf.rect(splitX + 2, y0 + 3, 2, 2, PALETTE.nail);
    buf.rect(splitX + 2, y1 - 5, 2, 2, PALETTE.nail);

    // Occasional wood knot
    if ((p + seed) % 3 === 0) {
      const kx = 10 + ((seed * 17 + p * 29) % 44);
      const ky = Math.round((y0 + y1) / 2);
      buf.ellipse(kx, ky, 3, 1.8, PALETTE.woodDark);
      buf.set(kx, ky, PALETTE.inkSoft);
    }

    // Dark ink groove between planks
    buf.line(0, y0, S - 1, y0, PALETTE.ink, 1);
  }
  buf.line(0, S - 1, S - 1, S - 1, PALETTE.ink, 1);

  // Outer perimeter ink border & wet side edge
  buf.rect(0, 0, S, 2, PALETTE.ink);
  buf.rect(0, S - 2, S, 2, PALETTE.ink);
  buf.rect(0, 0, 2, S, PALETTE.ink);
  buf.rect(S - 2, 0, 2, S, PALETTE.ink);
  // Subtle damp bevel around edges
  buf.rect(2, S - 5, S - 4, 3, PALETTE.woodWet, 120);

  // Crossed hemp rope lashings on the 4 corners
  const corners: Array<[number, number]> = [
    [6, 6],
    [S - 7, 6],
    [6, S - 7],
    [S - 7, S - 7],
  ];
  for (const [cx, cy] of corners) {
    buf.line(cx - 4, cy - 4, cx + 4, cy + 4, PALETTE.ink, 4);
    buf.line(cx - 4, cy + 4, cx + 4, cy - 4, PALETTE.ink, 4);
    buf.line(cx - 3, cy - 3, cx + 3, cy + 3, PALETTE.ropeMid, 2);
    buf.line(cx - 3, cy + 3, cx + 3, cy - 3, PALETTE.ropeHi, 1);
    buf.line(cx - 3, cy - 3, cx + 3, cy + 3, PALETTE.ropeDark, 1);
  }

  // Shark-bite damage cracks and missing notched teeth holes
  if (dmgLevel >= 1) {
    const biteCount = dmgLevel === 1 ? 2 : 4;
    const notches: Array<[number, number, number]> = [
      [S - 1, 20, 7],
      [S - 1, 44, 6],
      [1, 30, 6],
      [30, 1, 7],
    ];
    for (let i = 0; i < biteCount; i++) {
      const [bx, by, br] = notches[i];
      // jagged dark splinter hole
      buf.ellipse(bx, by, br, br - 1, PALETTE.ink);
      buf.ellipse(bx, by, Math.max(2, br - 2), Math.max(2, br - 3), PALETTE.oceanDeep);
      // crack lines radiating inwards
      const dirX = bx > S / 2 ? -1 : bx < 4 ? 1 : 0;
      const dirY = by > S / 2 ? -1 : by < 4 ? 1 : 0;
      buf.line(bx, by, bx + dirX * 12 + 3, by + dirY * 10 + 4, PALETTE.ink, 1);
      buf.line(bx, by, bx + dirX * 9 - 2, by + dirY * 8 - 4, PALETTE.inkSoft, 1);
    }
    if (dmgLevel === 2) {
      buf.line(18, 12, 46, 52, PALETTE.ink, 2);
      buf.line(20, 48, 44, 18, PALETTE.inkSoft, 1);
    }
  }

  buf.weather(9, seed + 100);
  return buf;
}

function drawRaftTile(seed: number, dmgLevel: 0 | 1 | 2): THREE.CanvasTexture {
  return drawRaftTileBuffer(seed, dmgLevel).toTexture();
}

/**
 * 三角地基专用程序化素材：取方形木纹的左上三角（缺失右下象限），
 * 保留三处角落麻绳捆扎，并沿斜边补画暗色像素描边。
 * 渲染时顶面 UV 按三角几何归一化映射，随 mesh yaw 一起旋转，
 * 保证 0/90/180/270° 四个朝向的木板纹路与描边同步变化。
 */
function drawRaftTriangleTile(seed: number, dmgLevel: 0 | 1 | 2): THREE.CanvasTexture {
  const S = 64;
  const src = drawRaftTileBuffer(seed, dmgLevel);
  const buf = new PixelBuffer(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (x + y > S - 1) continue;
      const i = (y * S + x) * 4;
      buf.data[i] = src.data[i];
      buf.data[i + 1] = src.data[i + 1];
      buf.data[i + 2] = src.data[i + 2];
      buf.data[i + 3] = src.data[i + 3];
    }
  }
  // Thick ink stroke hugging the hypotenuse inside the triangle (the geometry clips UVs
  // to the triangle, so an outer outline would be sampled away).
  buf.line(S - 1, 0, 0, S - 1, PALETTE.ink, 4);
  return buf.toTexture();
}

type SurvivorPose =
  | 'idle0'
  | 'idle1'
  | 'walk0'
  | 'walk1'
  | 'swimIdle0'
  | 'swimIdle1'
  | 'swimMove0'
  | 'swimMove1'
  | 'diveIdle0'
  | 'diveIdle1'
  | 'diveMove0'
  | 'diveMove1'
  | 'downed';

function drawSurvivorHead(
  buf: PixelBuffer,
  charIndex: number,
  hx: number,
  hy: number,
  c: (typeof PALETTE.chars)[number],
  eyeShiftX = 0,
  mouthSmile: 'grim' | 'breath' | 'determined' = 'grim'
): void {
  // Oversized expressive head (classic Don't Starve proportion!)
  buf.ellipse(hx, hy, 9.5, 8.2, PALETTE.skinShade);
  buf.ellipse(hx - 0.5, hy - 0.5, 8.8, 7.6, PALETTE.skin);

  // Hair tuft behind/around head
  if (charIndex === 0) {
    buf.rect(hx - 9, hy - 5, 3, 5, PALETTE.hairDark);
    buf.rect(hx + 6, hy - 5, 3, 5, PALETTE.hairDark);
    // Peaked Captain Sailor Cap
    buf.ellipse(hx, hy - 8, 10.5, 4.5, c.main);
    buf.rect(hx - 8, hy - 8, 16, 3.5, c.accent);
    buf.polygon([[hx - 9, hy - 6], [hx + 11, hy - 5], [hx + 10, hy - 3.5], [hx - 8, hy - 4]], PALETTE.inkSoft);
    buf.rect(hx - 1, hy - 11, 3, 2.5, c.hi);
  } else if (charIndex === 1) {
    buf.rect(hx - 9, hy - 4, 2.5, 4, PALETTE.hairAuburn);
    buf.rect(hx + 6.5, hy - 4, 2.5, 4, PALETTE.hairAuburn);
    // Knit beanie + bobble
    buf.ellipse(hx, hy - 8, 9.5, 5.5, c.main);
    buf.rect(hx - 9.5, hy - 7, 19, 3.5, c.dark);
    buf.line(hx - 5, hy - 12, hx - 5, hy - 5, c.hi, 1);
    buf.line(hx, hy - 13, hx, hy - 5, c.hi, 1);
    buf.line(hx + 5, hy - 12, hx + 5, hy - 5, c.hi, 1);
    buf.ellipse(hx, hy - 13.5, 3, 3, c.accent);
  } else if (charIndex === 2) {
    // Wild spiky Wilson-style hair!
    buf.polygon(
      [
        [hx - 10, hy - 3],
        [hx - 12, hy - 10],
        [hx - 6, hy - 8],
        [hx - 3, hy - 15],
        [hx + 1, hy - 9],
        [hx + 6, hy - 14],
        [hx + 8, hy - 8],
        [hx + 12, hy - 9],
        [hx + 10, hy - 3],
      ],
      PALETTE.hairBrown
    );
  } else {
    // Wide-brimmed oilskin rain hat
    buf.ellipse(hx, hy - 5.5, 13.5, 3.2, c.dark);
    buf.ellipse(hx, hy - 9.2, 7.6, 5.2, c.main);
    buf.rect(hx - 7, hy - 7.5, 14, 2, c.accent);
    buf.line(hx - 5, hy - 12, hx + 1, hy - 12.5, c.hi, 1);
  }

  // Expressive Don't Starve eyes (big white ovals, tiny pupils, slightly quirky offset)
  const eyeY = hy;
  buf.ellipse(hx - 3.2 + eyeShiftX * 0.4, eyeY, 2.5, 3.0, PALETTE.paperWhite);
  buf.ellipse(hx + 3.6 + eyeShiftX * 0.4, eyeY, 2.5, 3.0, PALETTE.paperWhite);
  // Dark rings around eyes for moody hand-inked charm
  buf.line(hx - 5.5 + eyeShiftX * 0.4, eyeY - 2.6, hx - 1 + eyeShiftX * 0.4, eyeY - 2.8, PALETTE.inkSoft, 1);
  buf.line(hx + 1.2 + eyeShiftX * 0.4, eyeY - 2.8, hx + 5.8 + eyeShiftX * 0.4, eyeY - 2.4, PALETTE.inkSoft, 1);
  // Pupils looking slightly forward-right
  buf.rect(hx - 3 + eyeShiftX, eyeY - 0.5, 2, 2.2, PALETTE.ink);
  buf.rect(hx + 3.8 + eyeShiftX, eyeY - 0.5, 2, 2.2, PALETTE.ink);

  // Round spectacles for Shipwright!
  if (charIndex === 2) {
    buf.ellipse(hx - 3.2 + eyeShiftX * 0.4, eyeY, 3.2, 3.5, PALETTE.ink, 0);
    buf.line(hx - 6 + eyeShiftX * 0.4, eyeY - 3, hx - 0.5 + eyeShiftX * 0.4, eyeY - 3, PALETTE.ink, 1);
    buf.line(hx - 6 + eyeShiftX * 0.4, eyeY + 3, hx - 0.5 + eyeShiftX * 0.4, eyeY + 3, PALETTE.ink, 1);
    buf.line(hx - 6.5 + eyeShiftX * 0.4, eyeY - 2, hx - 6.5 + eyeShiftX * 0.4, eyeY + 2, PALETTE.ink, 1);
    buf.line(hx - 0.2 + eyeShiftX * 0.4, eyeY - 2, hx - 0.2 + eyeShiftX * 0.4, eyeY + 2, PALETTE.ink, 1);
    buf.line(hx + 0.5 + eyeShiftX * 0.4, eyeY - 3, hx + 6.5 + eyeShiftX * 0.4, eyeY - 3, PALETTE.ink, 1);
    buf.line(hx + 0.5 + eyeShiftX * 0.4, eyeY + 3, hx + 6.5 + eyeShiftX * 0.4, eyeY + 3, PALETTE.ink, 1);
    buf.line(hx + 0.5 + eyeShiftX * 0.4, eyeY - 2, hx + 0.5 + eyeShiftX * 0.4, eyeY + 2, PALETTE.ink, 1);
    buf.line(hx + 6.8 + eyeShiftX * 0.4, eyeY - 2, hx + 6.8 + eyeShiftX * 0.4, eyeY + 2, PALETTE.ink, 1);
    buf.line(hx - 0.5 + eyeShiftX * 0.4, eyeY, hx + 0.5 + eyeShiftX * 0.4, eyeY, PALETTE.ink, 1);
  }

  if (mouthSmile === 'breath') {
    // Small rounded O-mouth for breathing / treading water
    buf.ellipse(hx + 1.0, hy + 5, 1.4, 1.2, PALETTE.inkSoft);
  } else if (mouthSmile === 'determined') {
    buf.line(hx - 1.0, hy + 5.2, hx + 3.2, hy + 4.4, PALETTE.inkSoft, 1);
  } else {
    buf.line(hx - 1.5, hy + 5, hx + 2.5, hy + 4.8, PALETTE.inkSoft, 1);
  }
}

function drawSurvivorAccent(
  buf: PixelBuffer,
  charIndex: number,
  cx: number,
  torsoTop: number,
  c: (typeof PALETTE.chars)[number],
  clipped: boolean
): void {
  if (charIndex === 0) {
    buf.rect(cx - 2, torsoTop + 2, 1.5, 1.5, PALETTE.paperDim);
    buf.rect(cx + 1, torsoTop + 2, 1.5, 1.5, PALETTE.paperDim);
    if (!clipped) {
      buf.rect(cx - 2, torsoTop + 6, 1.5, 1.5, PALETTE.paperDim);
      buf.rect(cx + 1, torsoTop + 6, 1.5, 1.5, PALETTE.paperDim);
    }
    buf.rect(cx - 5, torsoTop - 1, 10, 3, c.accent);
  } else if (charIndex === 1) {
    buf.rect(cx - 7, torsoTop - 1, 14, 3.5, c.accent);
    buf.polygon(
      [
        [cx + 3, torsoTop + 1],
        [cx + 7, torsoTop + 1],
        [cx + 9, torsoTop + (clipped ? 6 : 8)],
        [cx + 5, torsoTop + (clipped ? 6 : 8)],
      ],
      c.accent
    );
    buf.line(cx - 6, torsoTop + 1, cx + 6, torsoTop + 1, c.dark, 1);
  } else if (charIndex === 2) {
    buf.rect(cx - 5, torsoTop + 2, 10, clipped ? 5 : 9, c.accent);
    buf.line(cx - 4, torsoTop, cx - 4, torsoTop + 3, c.accent, 2);
    buf.line(cx + 4, torsoTop, cx + 4, torsoTop + 3, c.accent, 2);
    if (!clipped) buf.rect(cx - 2, torsoTop + 5, 4, 3, PALETTE.woodLight);
  } else {
    buf.rect(cx - 6, torsoTop + 3, 12, 2, PALETTE.paperDim);
    if (!clipped) {
      buf.rect(cx - 7, torsoTop + 7, 14, 2, PALETTE.paperDim);
      buf.rect(cx - 8, torsoTop + 9, 16, 2, PALETTE.woodDark);
      buf.rect(cx - 1, torsoTop + 9, 3, 2, c.accent);
    }
  }
}

function drawSurfaceWaterlineOverlay(buf: PixelBuffer, cx: number, waterY: number, frame: 0 | 1, moving: boolean): void {
  // Soft foam waterline masking the submerged torso seam so character visibly sits IN the water
  const shift = frame === 0 ? 0 : 1;
  if (moving) {
    buf.ellipse(cx - 2, waterY + 1, 14, 2.3, PALETTE.oceanCrest, 155);
    buf.line(cx - 16, waterY + 1, cx + 11, waterY + 1, PALETTE.waterLight, 2);
    buf.line(cx - 14 + shift, waterY, cx + 9 - shift, waterY, PALETTE.foamLight, 1);
    // Trailing wake droplets behind shoulders
    buf.rect(cx - 17, waterY - 2 + shift, 3, 2, PALETTE.foamLight);
    buf.rect(cx - 14, waterY - 4 + (1 - shift), 2, 2, PALETTE.waterHi);
    buf.rect(cx + 10, waterY - 1 + shift, 2, 1, PALETTE.foamLight);
  } else {
    buf.ellipse(cx, waterY + 1, 13, 2.1, PALETTE.oceanCrest, 145);
    buf.line(cx - 12, waterY + 1, cx + 12, waterY + 1, PALETTE.waterLight, 2);
    buf.line(cx - 10 + shift, waterY, cx + 10 - shift, waterY, PALETTE.foamLight, 1);
    buf.rect(cx - 12 + shift, waterY + 2, 4, 1, PALETTE.foamMid);
    buf.rect(cx + 7 - shift, waterY + 2, 4, 1, PALETTE.foamMid);
  }
}

function drawSurvivorFrame(
  charIndex: number,
  pose: SurvivorPose,
  woundStage: 0 | 1 | 2 = 0
): PixelBuffer {
  const W = 40;
  const H = 48;
  const buf = new PixelBuffer(W, H);
  const c = PALETTE.chars[charIndex % PALETTE.chars.length];
  const cx = 20;

  // --- Surface Swimming & Treading Water Poses (lower body submerged cleanly at waterY = 35) ---
  if (pose === 'swimIdle0' || pose === 'swimIdle1' || pose === 'swimMove0' || pose === 'swimMove1') {
    const isMove = pose === 'swimMove0' || pose === 'swimMove1';
    const frame: 0 | 1 = pose === 'swimIdle1' || pose === 'swimMove1' ? 1 : 0;
    const bob = frame === 1 ? 1 : 0;
    const waterY = 35;
    const hx = isMove ? cx + 2 : cx;
    const hy = (isMove ? 19 : 20) + bob;
    const torsoTop = hy + 8;

    // Back arm drawn behind torso during forward reach / scull
    if (isMove) {
      if (frame === 0) {
        // Back arm pulling behind through the water
        buf.line(hx - 6, torsoTop + 2, hx - 14, waterY - 2, PALETTE.ink, 2);
        buf.ellipse(hx - 14, waterY - 2, 2.2, 1.8, PALETTE.skinShade);
      } else {
        // Back arm reaching high forward into entry splash
        buf.line(hx + 3, torsoTop + 1, hx + 13, hy + 4, PALETTE.ink, 2);
        buf.ellipse(hx + 13, hy + 4, 2.1, 1.9, PALETTE.skin);
      }
    } else {
      // Gentle treading-water arms out to the sides
      const lArmY = frame === 0 ? waterY - 4 : waterY - 1;
      const rArmY = frame === 0 ? waterY - 1 : waterY - 4;
      buf.line(hx - 6, torsoTop + 2, hx - 13, lArmY, PALETTE.ink, 2);
      buf.ellipse(hx - 13, lArmY, 2.0, 1.8, PALETTE.skin);
      buf.line(hx + 6, torsoTop + 2, hx + 13, rArmY, PALETTE.ink, 2);
      buf.ellipse(hx + 13, rArmY, 2.0, 1.8, PALETTE.skin);
    }

    // Upper torso submerged right at waterY (no legs/boots!)
    buf.polygon(
      [
        [hx - (isMove ? 7 : 6), torsoTop],
        [hx + (isMove ? 6 : 6), torsoTop],
        [hx + (isMove ? 5 : 7), waterY],
        [hx - (isMove ? 9 : 7), waterY],
      ],
      c.main
    );
    buf.polygon(
      [
        [hx + 1, torsoTop],
        [hx + 6, torsoTop],
        [hx + (isMove ? 5 : 7), waterY],
        [hx + 1, waterY],
      ],
      c.dark
    );
    buf.line(hx - 4, torsoTop + 2, hx - (isMove ? 6 : 5), waterY - 1, c.hi, 1);
    drawSurvivorAccent(buf, charIndex, hx, torsoTop, c, true);

    // Front head & hair
    drawSurvivorHead(
      buf,
      charIndex,
      hx,
      hy,
      c,
      isMove ? 1.0 : 0.4,
      isMove ? 'determined' : 'breath'
    );

    // Front freestyle stroke arm sweeping across surface!
    if (isMove) {
      if (frame === 0) {
        // Front arm sweeping forward & up over water crest
        buf.line(hx - 1, torsoTop + 2, hx + 9, hy + 1, PALETTE.ink, 2);
        buf.ellipse(hx + 10, hy + 1, 2.2, 2.0, PALETTE.skin);
        // Tiny water entry splash
        buf.rect(hx + 12, hy + 3, 2, 2, PALETTE.foamLight);
        buf.set(hx + 14, hy + 1, PALETTE.waterHi);
      } else {
        // Front arm pulling back down along hip through water
        buf.line(hx - 4, torsoTop + 2, hx - 14, waterY - 4, PALETTE.ink, 2);
        buf.ellipse(hx - 14, waterY - 4, 2.2, 1.9, PALETTE.skin);
        // Splash behind pulled hand
        buf.rect(hx - 16, waterY - 6, 2, 2, PALETTE.foamLight);
        buf.set(hx - 15, waterY - 8, PALETTE.waterHi);
      }
    }

    if (woundStage >= 1) {
      buf.rect(hx - 5, torsoTop + 3, 4, 2, PALETTE.paperDim);
      buf.line(hx + 4, hy + 3, hx + 7, hy + 5, PALETTE.meatDark, 1);
    }
    if (woundStage >= 2) {
      buf.line(hx - 5, hy + 5, hx - 1, hy + 8, PALETTE.meatDark, 2);
      buf.rect(hx - 7, hy + 4, 5, 2, PALETTE.paperDim);
    }

    buf.weather(6, charIndex * 31 + (isMove ? 19 : 11) + frame);
    buf.crosshatch(16);
    buf.outline(PALETTE.ink, 2);
    // Draw soft foam crest AFTER outline so the bottom edge blends smoothly into the sea surface
    drawSurfaceWaterlineOverlay(buf, hx, waterY, frame, isMove);
    return buf;
  }

  // --- Underwater Diving Poses (leaning forward 30-38° streamlined swim with kicking legs & bubbles) ---
  if (pose === 'diveIdle0' || pose === 'diveIdle1' || pose === 'diveMove0' || pose === 'diveMove1') {
    const isMove = pose === 'diveMove0' || pose === 'diveMove1';
    const frame: 0 | 1 = pose === 'diveIdle1' || pose === 'diveMove1' ? 1 : 0;
    const bob = frame === 1 ? 1 : 0;
    const hx = (isMove ? cx + 4 : cx + 2);
    const hy = (isMove ? 16 : 18) + bob;
    const kick = isMove ? (frame === 0 ? 4 : -4) : frame === 0 ? 2 : -2;

    // Back leg kicking behind
    buf.line(hx - 9, hy + 13, hx - (isMove ? 19 : 15), hy + 19 - kick, PALETTE.ink, 2);
    buf.ellipse(hx - (isMove ? 20 : 16), hy + 20 - kick, 2.8, 1.8, PALETTE.inkSoft);

    // Back arm reaching/balancing underwater
    if (isMove) {
      const rx = frame === 0 ? hx + 11 : hx - 8;
      const ry = frame === 0 ? hy + 7 : hy + 14;
      buf.line(hx - 1, hy + 9, rx, ry, PALETTE.ink, 2);
      buf.ellipse(rx, ry, 2.0, 1.8, PALETTE.skinShade);
    } else {
      buf.line(hx + 2, hy + 9, hx + 11, hy + 12 + (frame === 0 ? -1 : 1), PALETTE.ink, 2);
      buf.ellipse(hx + 11, hy + 12 + (frame === 0 ? -1 : 1), 1.9, 1.7, PALETTE.skinShade);
    }

    // Streamlined angled torso
    buf.polygon(
      [
        [hx - 6, hy + 6],
        [hx + 3, hy + 8],
        [hx - 4, hy + 18],
        [hx - 13, hy + 14],
      ],
      c.main
    );
    buf.polygon(
      [
        [hx - 2, hy + 8],
        [hx + 3, hy + 8],
        [hx - 4, hy + 18],
        [hx - 8, hy + 15],
      ],
      c.dark
    );
    buf.line(hx - 5, hy + 8, hx - 10, hy + 14, c.hi, 1);
    buf.rect(hx - 5, hy + 7, 7, 2.5, c.accent);

    // Front leg kicking opposite phase
    buf.line(hx - 6, hy + 15, hx - (isMove ? 17 : 13), hy + 23 + kick * 0.7, PALETTE.ink, 2);
    buf.ellipse(hx - (isMove ? 18 : 14), hy + 24 + kick * 0.7, 2.8, 1.8, PALETTE.inkSoft);

    // Head looking forward-right along swim path
    drawSurvivorHead(buf, charIndex, hx, hy, c, 1.1, isMove ? 'determined' : 'breath');

    // Front stroking arm
    if (isMove) {
      const fx = frame === 0 ? hx - 9 : hx + 12;
      const fy = frame === 0 ? hy + 17 : hy + 5;
      buf.line(hx - 4, hy + 10, fx, fy, PALETTE.ink, 2);
      buf.ellipse(fx, fy, 2.0, 1.9, PALETTE.skin);
    } else {
      buf.line(hx - 5, hy + 10, hx - 13, hy + 15 + (frame === 0 ? 1 : -1), PALETTE.ink, 2);
      buf.ellipse(hx - 13, hy + 15 + (frame === 0 ? 1 : -1), 1.9, 1.7, PALETTE.skin);
    }

    if (woundStage >= 1) {
      buf.line(hx + 3, hy + 3, hx + 6, hy + 5, PALETTE.meatDark, 1);
    }

    buf.weather(6, charIndex * 31 + 29 + frame);
    buf.crosshatch(16);
    buf.outline(PALETTE.ink, 2);

    // Rising underwater pixel bubbles (drawn crisp after outline)
    buf.ellipse(hx + 9, hy - 3 - frame, 1.6, 1.6, PALETTE.waterHi);
    buf.set(hx + 8, hy - 4 - frame, PALETTE.paperWhite);
    if (isMove) {
      buf.ellipse(hx - 12, hy + 6 + frame * 2, 1.3, 1.3, PALETTE.waterLight);
      buf.ellipse(hx - 16, hy + 2 - frame, 1.8, 1.8, PALETTE.waterHi);
      buf.set(hx - 17, hy + 1 - frame, PALETTE.paperWhite);
    } else if (frame === 1) {
      buf.ellipse(hx + 12, hy - 8, 1.2, 1.2, PALETTE.waterLight);
    }
    return buf;
  }

  if (pose === 'downed') {
    // Collapsed sideways Don't Starve cutout with dizzy X-eyes
    // Coat/body lying horizontally
    buf.ellipse(15, 36, 9, 5, c.dark);
    buf.ellipse(15, 35, 8, 4, c.main);
    // Little stick legs
    buf.line(8, 37, 4, 41, PALETTE.ink, 2);
    buf.line(8, 34, 3, 36, PALETTE.ink, 2);
    // Oversized head slumped right
    buf.ellipse(27, 32, 8.5, 7.5, PALETTE.skinShade);
    buf.ellipse(26.5, 31, 8, 7, PALETTE.skin);
    // Hat tilted off
    if (charIndex === 0) {
      buf.polygon([[21, 26], [33, 25], [35, 29], [19, 28]], c.main);
      buf.line(20, 28, 34, 29, c.accent, 2);
    } else if (charIndex === 1) {
      buf.ellipse(28, 25, 7, 4.5, c.main);
      buf.ellipse(34, 22, 2.5, 2.5, c.accent);
    } else if (charIndex === 2) {
      buf.polygon([[20, 28], [24, 21], [29, 24], [33, 20], [34, 29]], PALETTE.hairBrown);
    } else {
      buf.ellipse(27, 25, 11, 3.5, c.dark);
      buf.ellipse(27, 23, 6.5, 4, c.main);
    }
    // Dizzy X eyes
    buf.line(24, 30, 27, 33, PALETTE.ink, 1);
    buf.line(27, 30, 24, 33, PALETTE.ink, 1);
    buf.line(29, 31, 32, 34, PALETTE.ink, 1);
    buf.line(32, 31, 29, 34, PALETTE.ink, 1);
    // Tiny wavy mouth
    buf.line(25, 36, 29, 36, PALETTE.ink, 1);
    buf.crosshatch(16);
    buf.outline(PALETTE.ink, 2);
    return buf;
  }

  const bob = pose === 'idle1' ? 1 : pose === 'walk0' || pose === 'walk1' ? -1 : 0;
  const legSpread = pose === 'walk0' ? 4 : pose === 'walk1' ? -4 : 0;
  const leftFootY = pose === 'walk0' ? 41 : pose === 'walk1' ? 44 : 43;
  const rightFootY = pose === 'walk0' ? 44 : pose === 'walk1' ? 41 : 43;

  // Skinny stick legs (classic Don't Starve proportions!)
  buf.line(cx - 3, 35 + bob, cx - 3 - legSpread, leftFootY, PALETTE.ink, 2);
  buf.line(cx + 3, 35 + bob, cx + 3 + legSpread, rightFootY, PALETTE.ink, 2);
  // Boots
  buf.ellipse(cx - 4 - legSpread, leftFootY + 1, 2.5, 1.5, PALETTE.inkSoft);
  buf.ellipse(cx + 4 + legSpread, rightFootY + 1, 2.5, 1.5, PALETTE.inkSoft);

  // Coat / torso trapezoid
  buf.polygon(
    [
      [cx - 6, 26 + bob],
      [cx + 6, 26 + bob],
      [cx + 8, 37 + bob],
      [cx - 8, 37 + bob],
    ],
    c.main
  );
  // Coat shadow right half & highlight left
  buf.polygon(
    [
      [cx + 1, 26 + bob],
      [cx + 6, 26 + bob],
      [cx + 8, 37 + bob],
      [cx + 2, 37 + bob],
    ],
    c.dark
  );
  buf.line(cx - 4, 28 + bob, cx - 5, 35 + bob, c.hi, 1);

  // Outfit accent details
  drawSurvivorAccent(buf, charIndex, cx, 26 + bob, c, false);

  // Tiny stick arms
  const armWave = pose === 'walk0' ? 2 : pose === 'walk1' ? -2 : 0;
  buf.line(cx - 6, 28 + bob, cx - 10, 33 + bob + armWave, PALETTE.ink, 2);
  buf.line(cx + 6, 28 + bob, cx + 11, 32 + bob - armWave, PALETTE.ink, 2);
  buf.ellipse(cx - 10, 33 + bob + armWave, 1.8, 1.8, PALETTE.skin);
  buf.ellipse(cx + 11, 32 + bob - armWave, 1.8, 1.8, PALETTE.skin);

  // Oversized expressive head & face
  drawSurvivorHead(buf, charIndex, cx, 18 + bob, c, 0, 'grim');

  if (woundStage >= 1) {
    // Field bandage + fresh scratch across the cheek
    buf.rect(cx - 5, 30 + bob, 5, 2, PALETTE.paperDim);
    buf.line(cx - 5, 31 + bob, cx - 1, 31 + bob, PALETTE.woodDark, 1);
    buf.line(cx + 4, 21 + bob, cx + 7, 24 + bob, PALETTE.meatDark, 1);
  }
  if (woundStage >= 2) {
    // Bloodied coat, heavier scratch and forehead dressing
    buf.line(cx - 5, 24 + bob, cx - 1, 27 + bob, PALETTE.meatDark, 2);
    buf.line(cx - 4, 33 + bob, cx - 2, 37 + bob, PALETTE.meatLight, 1);
    buf.rect(cx - 7, 22 + bob, 5, 2, PALETTE.paperDim);
    buf.rect(cx + 1, 33 + bob, 4, 2, PALETTE.meatMid);
  }

  buf.weather(7, charIndex * 31 + (pose === 'idle1' ? 2 : 0));
  buf.crosshatch(18);
  buf.outline(PALETTE.ink, 2);
  return buf;
}

function drawDebrisWood(): PixelBuffer {
  const b = new PixelBuffer(32, 32);
  // Two crossed weathered driftwood planks
  b.polygon([[5, 19], [26, 11], [28, 16], [7, 24]], PALETTE.woodMid);
  b.line(6, 20, 26, 12, PALETTE.woodHi, 1);
  b.line(7, 22, 26, 15, PALETTE.woodDark, 1);
  b.polygon([[6, 10], [27, 20], [25, 25], [4, 15]], PALETTE.woodLight);
  b.line(6, 11, 25, 21, PALETTE.woodHi, 1);
  b.line(5, 14, 24, 24, PALETTE.woodDark, 1);
  b.rect(14, 16, 2, 2, PALETTE.nail);
  b.rect(9, 13, 2, 2, PALETTE.nail);
  b.rect(22, 20, 2, 2, PALETTE.nail);
  b.weather(10, 11);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawDebrisPlastic(): PixelBuffer {
  const b = new PixelBuffer(32, 32);
  // Weathered tilted bottle + small floating milk jug piece
  b.polygon([[7, 22], [18, 9], [24, 15], [13, 27]], PALETTE.plasticMid);
  b.polygon([[8, 22], [18, 10], [20, 12], [10, 24]], PALETTE.plasticLight);
  b.polygon([[18, 9], [21, 6], [26, 11], [23, 14]], PALETTE.plasticLight);
  // Rust-colored cap
  b.polygon([[21, 6], [24, 4], [28, 8], [25, 11]], PALETTE.capRust);
  b.set(23, 6, PALETTE.capHi);
  // Bottle label band
  b.polygon([[11, 18], [15, 13], [20, 18], [16, 23]], PALETTE.paperDim);
  b.line(13, 18, 17, 15, PALETTE.plasticDark, 1);
  // Specular glint
  b.line(10, 20, 14, 15, PALETTE.plasticHi, 1);
  b.weather(8, 23);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawDebrisLeaf(): PixelBuffer {
  const b = new PixelBuffer(32, 32);
  // Curved palm frond with notched leaf segments
  b.polygon(
    [
      [4, 24],
      [9, 16],
      [15, 10],
      [22, 6],
      [28, 9],
      [24, 14],
      [27, 17],
      [20, 19],
      [22, 23],
      [14, 22],
      [10, 25],
    ],
    PALETTE.leafMid
  );
  b.polygon([[8, 18], [15, 10], [22, 6], [24, 11], [15, 16]], PALETTE.leafLight);
  b.line(6, 23, 25, 9, PALETTE.leafHi, 1);
  b.line(12, 17, 13, 12, PALETTE.leafDark, 1);
  b.line(17, 14, 19, 9, PALETTE.leafDark, 1);
  b.line(16, 16, 21, 18, PALETTE.leafDark, 1);
  b.line(12, 19, 16, 22, PALETTE.leafDark, 1);
  b.weather(10, 31);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawBarrel(): PixelBuffer {
  const b = new PixelBuffer(36, 36);
  // Stout oak barrel floating upright/slightly tilted
  b.ellipse(18, 21, 11, 10, PALETTE.woodDark);
  b.rect(7, 13, 22, 15, PALETTE.woodMid);
  b.ellipse(18, 13, 11, 4.5, PALETTE.woodLight);
  b.ellipse(18, 13, 9, 3, PALETTE.woodHi);
  // Vertical stave seams
  for (const sx of [11, 15, 20, 24]) {
    b.line(sx, 14, sx, 28, PALETTE.inkSoft, 1);
  }
  // Iron hoops
  b.rect(6, 16, 24, 3, PALETTE.ironMid);
  b.line(7, 16, 28, 16, PALETTE.ironHi, 1);
  b.rect(6, 24, 24, 3, PALETTE.ironDark);
  b.line(7, 24, 28, 24, PALETTE.ironMid, 1);
  // Little cross nail / badge
  b.rect(17, 19, 3, 4, PALETTE.paperDim);
  b.weather(9, 55);
  b.crosshatch(16);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawRawFish(): PixelBuffer {
  const b = new PixelBuffer(32, 32);
  // Quirky wide-eyed Don't Starve fish
  b.polygon([[23, 16], [29, 9], [28, 23]], PALETTE.fishDark);
  b.ellipse(14, 16, 10, 6.5, PALETTE.fishMid);
  b.ellipse(14, 19, 8.5, 3, PALETTE.fishBelly);
  // Fin on top
  b.polygon([[10, 10], [16, 5], [19, 11]], PALETTE.fishDark);
  // Big goofy eye
  b.ellipse(9, 14, 2.8, 2.8, PALETTE.paperWhite);
  b.rect(8, 13, 2, 2, PALETTE.ink);
  // Gills & scales
  b.line(13, 12, 14, 19, PALETTE.inkSoft, 1);
  b.line(17, 13, 18, 15, PALETTE.fishDark, 1);
  b.line(20, 15, 21, 17, PALETTE.fishDark, 1);
  b.weather(8, 77);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawSharkMeat(): PixelBuffer {
  const b = new PixelBuffer(32, 32);
  // Chunky crimson-coral bone-in steak
  b.ellipse(16, 16, 10, 8, PALETTE.meatDark);
  b.ellipse(15, 15, 9, 7, PALETTE.meatMid);
  b.ellipse(13, 14, 6.5, 4.5, PALETTE.meatLight);
  // Fat marbling & white bone core
  b.line(10, 11, 20, 18, PALETTE.meatFat, 1);
  b.ellipse(16, 16, 3.3, 2.8, PALETTE.paperWhite);
  b.ellipse(16, 16, 1.3, 1.2, PALETTE.meatDark);
  // Lower rind bone nub
  b.line(21, 20, 25, 24, PALETTE.paperWhite, 3);
  b.weather(8, 88);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawCookedMeat(): PixelBuffer {
  const b = new PixelBuffer(32, 32);
  b.ellipse(16, 16, 10, 8, PALETTE.cookedDark);
  b.ellipse(15, 15, 9, 7, PALETTE.cookedMid);
  b.ellipse(14, 13, 6.5, 4, PALETTE.cookedLight);
  // Grill sear marks
  b.line(9, 13, 19, 11, PALETTE.inkSoft, 2);
  b.line(10, 18, 21, 16, PALETTE.inkSoft, 2);
  // Bone handle & warm glaze
  b.line(22, 18, 27, 22, PALETTE.paperWhite, 3);
  b.rect(12, 12, 3, 2, PALETTE.cookedHi);
  b.rect(16, 14, 2, 1, PALETTE.fireCore);
  b.weather(7, 91);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawGrill(state: 'idle' | 'work0' | 'work1' | 'ready'): PixelBuffer {
  const b = new PixelBuffer(44, 48);
  const cx = 22;

  // Stone firepit ring
  b.ellipse(cx, 37, 13, 6, PALETTE.ash);
  const stones: Array<[number, number]> = [
    [cx - 12, 37],
    [cx - 7, 40],
    [cx, 41],
    [cx + 7, 40],
    [cx + 12, 37],
    [cx - 8, 34],
    [cx + 8, 34],
  ];
  for (const [sx, sy] of stones) {
    b.ellipse(sx, sy, 4, 3, PALETTE.stoneDark);
    b.ellipse(sx - 0.5, sy - 0.8, 3.2, 2, PALETTE.stoneMid);
    b.set(sx - 1, sy - 1.5, PALETTE.stoneLight);
  }

  // Charred crossed twigs
  b.line(cx - 7, 36, cx + 6, 38, PALETTE.woodDark, 2);
  b.line(cx + 7, 35, cx - 6, 38, PALETTE.woodDark, 2);

  // Flame animation when working or ready embers
  if (state === 'work0' || state === 'work1') {
    const sway = state === 'work0' ? -2 : 2;
    b.polygon([[cx - 7, 37], [cx - 3 + sway, 24], [cx, 30], [cx + 4 - sway, 22], [cx + 7, 37]], PALETTE.fireDark);
    b.polygon([[cx - 5, 37], [cx - 1 + sway, 26], [cx + 3 - sway, 25], [cx + 5, 37]], PALETTE.fireMid);
    b.polygon([[cx - 3, 37], [cx + sway * 0.5, 29], [cx + 3, 37]], PALETTE.fireCore);
  } else if (state === 'ready') {
    b.ellipse(cx, 36, 5, 2.2, PALETTE.fireDark);
    b.ellipse(cx, 36, 3, 1.3, PALETTE.fireMid);
  }

  // Driftwood A-frame spit posts
  b.line(cx - 14, 38, cx - 12, 16, PALETTE.woodMid, 3);
  b.line(cx + 14, 38, cx + 12, 16, PALETTE.woodMid, 3);
  b.line(cx - 13, 37, cx - 11, 17, PALETTE.woodHi, 1);
  b.line(cx + 13, 37, cx + 11, 17, PALETTE.woodHi, 1);
  // Rope lashings at fork tops
  b.rect(cx - 14, 18, 4, 3, PALETTE.ropeMid);
  b.rect(cx + 10, 18, 4, 3, PALETTE.ropeMid);
  // Crossbar spit pole
  b.line(cx - 17, 19, cx + 17, 19, PALETTE.woodDark, 3);
  b.line(cx - 16, 18, cx + 16, 18, PALETTE.woodLight, 1);

  // Meat skewered on spit when cooking or ready
  if (state === 'work0' || state === 'work1') {
    const oy = state === 'work0' ? 0 : 1;
    b.ellipse(cx, 19 + oy, 7.5, 5, PALETTE.meatDark);
    b.ellipse(cx, 18.5 + oy, 6.5, 4, PALETTE.meatMid);
    b.ellipse(cx - 1, 17.5 + oy, 3.5, 2, PALETTE.meatLight);
    b.ellipse(cx + 2, 19 + oy, 2, 1.6, PALETTE.paperWhite);
  } else if (state === 'ready') {
    b.ellipse(cx, 19, 8, 5.5, PALETTE.cookedDark);
    b.ellipse(cx, 18.5, 7, 4.5, PALETTE.cookedMid);
    b.ellipse(cx - 1, 17, 4.5, 2.5, PALETTE.cookedLight);
    b.line(cx - 5, 17, cx + 4, 16, PALETTE.inkSoft, 1);
    b.line(cx - 4, 20, cx + 5, 19, PALETTE.inkSoft, 1);
    b.rect(cx - 2, 16, 2, 1, PALETTE.fireCore);
  }

  b.weather(7, 120);
  b.crosshatch(16);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawPurifier(state: 'idle' | 'work0' | 'work1' | 'ready'): PixelBuffer {
  const b = new PixelBuffer(44, 48);
  const cx = 22;

  // Driftwood tripod stand
  b.line(cx - 14, 41, cx - 2, 8, PALETTE.woodDark, 3);
  b.line(cx + 14, 41, cx + 2, 8, PALETTE.woodDark, 3);
  b.line(cx, 10, cx, 39, PALETTE.woodMid, 2);
  b.line(cx - 13, 40, cx - 2, 9, PALETTE.woodLight, 1);
  b.line(cx + 13, 40, cx + 2, 9, PALETTE.woodLight, 1);
  // Top rope knot
  b.ellipse(cx, 10, 3.5, 2.5, PALETTE.ropeMid);

  // Stretched sagging plastic sheet collector funnel
  b.polygon(
    [
      [cx - 13, 18],
      [cx, 12],
      [cx + 13, 18],
      [cx + 6, 23],
      [cx, 27],
      [cx - 6, 23],
    ],
    PALETTE.plasticDark
  );
  b.polygon(
    [
      [cx - 11, 18],
      [cx, 13],
      [cx + 11, 18],
      [cx + 4, 22],
      [cx, 25],
      [cx - 4, 22],
    ],
    PALETTE.plasticLight
  );
  // Glint highlight lines on plastic sheet
  b.line(cx - 7, 17, cx - 1, 15, PALETTE.plasticHi, 1);
  b.line(cx + 2, 16, cx + 7, 18, PALETTE.waterHi, 1);

  // Bucket sitting below funnel
  b.rect(cx - 7, 31, 14, 10, PALETTE.ironDark);
  b.rect(cx - 6, 32, 12, 8, PALETTE.ironMid);
  b.ellipse(cx, 31, 7, 2.5, PALETTE.ironDark);
  if (state === 'ready') {
    b.ellipse(cx, 31, 5.8, 2.0, PALETTE.waterMid);
    b.ellipse(cx - 1, 30.5, 4, 1.2, PALETTE.waterLight);
    b.set(cx - 2, 30, PALETTE.waterHi);
    b.set(cx + 2, 31, PALETTE.waterHi);
  } else if (state === 'work0' || state === 'work1') {
    b.ellipse(cx, 31, 5.5, 1.8, PALETTE.waterDark);
    const dropY = state === 'work0' ? 27.5 : 29.8;
    b.ellipse(cx, dropY, 1.5, 2.1, PALETTE.waterHi);
  } else {
    b.ellipse(cx, 31, 5.5, 1.8, PALETTE.ironDark);
  }
  // Bucket hoop
  b.line(cx - 7, 36, cx + 7, 36, PALETTE.ironHi, 1);

  b.weather(7, 145);
  b.crosshatch(14);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawCrate(): PixelBuffer {
  const b = new PixelBuffer(36, 36);
  // Weathered wooden salvage crate with diagonal bracing & iron corner brackets
  b.rect(6, 9, 24, 21, PALETTE.woodDark);
  b.rect(7, 10, 22, 19, PALETTE.woodMid);
  // Lid bevel
  b.polygon([[5, 11], [10, 6], [26, 6], [31, 11]], PALETTE.woodLight);
  b.line(9, 7, 26, 7, PALETTE.woodHi, 1);
  // Horizontal plank seams & diagonal brace
  b.line(7, 16, 29, 16, PALETTE.inkSoft, 1);
  b.line(7, 23, 29, 23, PALETTE.inkSoft, 1);
  b.line(8, 28, 28, 12, PALETTE.woodLight, 3);
  b.line(9, 27, 27, 13, PALETTE.woodHi, 1);
  // Iron corner straps & brass lock plate
  b.rect(6, 9, 4, 4, PALETTE.ironMid);
  b.rect(26, 9, 4, 4, PALETTE.ironMid);
  b.rect(6, 26, 4, 4, PALETTE.ironDark);
  b.rect(26, 26, 4, 4, PALETTE.ironDark);
  b.rect(16, 17, 4, 5, PALETTE.fireCore);
  b.rect(17, 19, 2, 2, PALETTE.ink);
  b.weather(8, 66);
  b.crosshatch(16);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawResearchTable(): PixelBuffer {
  const b = new PixelBuffer(46, 48);
  // Sturdy wooden legs
  b.rect(7, 26, 4, 17, PALETTE.woodDark);
  b.rect(35, 26, 4, 17, PALETTE.woodDark);
  b.rect(11, 28, 24, 3, PALETTE.woodMid);
  // Table top perspective slab
  b.polygon([[3, 23], [10, 14], [36, 14], [43, 23]], PALETTE.woodLight);
  b.rect(3, 23, 40, 5, PALETTE.woodMid);
  b.line(4, 23, 42, 23, PALETTE.woodHi, 1);
  // Pinned parchment blueprint sheet
  b.polygon([[10, 21], [15, 15], [31, 15], [28, 22]], PALETTE.paperWhite);
  b.line(14, 17, 25, 17, '#4f6d8a', 1);
  b.line(13, 19, 23, 19, '#4f6d8a', 1);
  b.rect(24, 18, 3, 2, '#a6483d');
  // Brass telescope / compass & inkwell
  b.rect(32, 13, 4, 6, PALETTE.ironDark);
  b.rect(33, 12, 2, 2, PALETTE.paperWhite);
  b.line(6, 14, 12, 19, PALETTE.fireCore, 2);
  // Small shelf hanging below with rolled scrolls
  b.rect(13, 31, 20, 4, PALETTE.woodDark);
  b.ellipse(17, 30, 3, 2, PALETTE.paperDim);
  b.ellipse(23, 30, 3, 2, PALETTE.paperWhite);
  b.ellipse(29, 30, 3, 2, PALETTE.ropeMid);
  b.weather(6, 301);
  b.crosshatch(14);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawCollectionNet(filled: boolean): PixelBuffer {
  const b = new PixelBuffer(56, 56);
  // Stretched rope frame lying flat on deck
  b.rect(6, 10, 44, 36, PALETTE.woodDark);
  b.rect(8, 12, 40, 32, PALETTE.oceanMid, 160);
  // Woven hemp diamond mesh grid
  for (let i = -32; i <= 48; i += 7) {
    b.line(8, 12 + i, 48, 12 + i - 22, PALETTE.ropeMid, 1);
    b.line(8, 12 + i - 10, 48, 12 + i + 12, PALETTE.ropeDark, 1);
  }
  // Wooden corner posts
  for (const [px, py] of [[6, 10], [46, 10], [6, 42], [46, 42]] as Array<[number, number]>) {
    b.rect(px, py, 4, 4, PALETTE.woodLight);
    b.rect(px + 1, py + 1, 2, 2, PALETTE.ropeHi);
  }
  // Caught drifting loot silhouettes inside net
  if (filled) {
    b.polygon([[13, 26], [27, 20], [29, 24], [15, 30]], PALETTE.woodLight);
    b.polygon([[28, 30], [36, 22], [41, 27], [33, 35]], PALETTE.plasticLight);
    b.ellipse(20, 35, 5, 3, PALETTE.leafLight);
    b.rect(36, 16, 6, 5, PALETTE.capRust);
  }
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawSmelter(state: 'idle' | 'work0' | 'work1' | 'ready'): PixelBuffer {
  const b = new PixelBuffer(48, 52);
  const cx = 24;
  // Base stone platform
  b.ellipse(cx, 42, 16, 6, PALETTE.stoneDark);
  b.ellipse(cx, 40, 15, 5, PALETTE.stoneMid);
  // Terracotta brick dome chimney body
  b.polygon(
    [
      [10, 41],
      [11, 25],
      [17, 15],
      [19, 6],
      [29, 6],
      [31, 15],
      [37, 25],
      [38, 41],
    ],
    '#8c4b3a'
  );
  // Brick courses & highlight left side
  b.polygon([[11, 40], [12, 25], [18, 15], [20, 7], [24, 7], [23, 40]], '#b0644d');
  for (let y = 18; y <= 36; y += 6) {
    b.line(12, y, 36, y, '#4a261e', 1);
  }
  // Iron chimney collar
  b.rect(17, 6, 14, 4, PALETTE.ironDark);
  b.line(18, 6, 30, 6, PALETTE.ironHi, 1);

  // Firebox mouth opening
  b.ellipse(cx, 35, 7.5, 6.5, PALETTE.ink);
  if (state === 'work0' || state === 'work1') {
    const s = state === 'work0' ? -1 : 1;
    b.ellipse(cx, 36, 6, 5, PALETTE.fireDark);
    b.polygon([[cx - 4, 39], [cx - 1 + s, 29], [cx + 2 - s, 32], [cx + 5, 39]], PALETTE.fireMid);
    b.ellipse(cx, 37, 3, 2.5, PALETTE.fireCore);
    // Warm smoke puff from chimney
    b.ellipse(cx + s * 2, 3, 5, 3, PALETTE.stoneLight, 180);
  } else if (state === 'ready') {
    b.ellipse(cx, 36, 5.5, 4.5, PALETTE.ash);
    // Gleaming hot finished ingot sitting right in front!
    b.polygon([[cx - 7, 43], [cx - 4, 39], [cx + 5, 39], [cx + 8, 43]], PALETTE.ironHi);
    b.line(cx - 4, 40, cx + 4, 40, PALETTE.paperWhite, 1);
  } else {
    b.ellipse(cx, 36, 5.5, 4.5, PALETTE.ash);
  }
  b.weather(7, 319);
  b.crosshatch(16);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawStorageSmall(): PixelBuffer {
  const b = new PixelBuffer(44, 42);
  // Stout latched sea chest
  b.rect(7, 17, 30, 19, PALETTE.woodDark);
  b.rect(8, 18, 28, 17, PALETTE.woodMid);
  // Arched lid
  b.polygon([[6, 18], [9, 10], [35, 10], [38, 18]], PALETTE.woodLight);
  b.line(9, 11, 35, 11, PALETTE.woodHi, 2);
  // Iron reinforcement bands
  b.rect(12, 10, 4, 26, PALETTE.ironMid);
  b.rect(28, 10, 4, 26, PALETTE.ironMid);
  b.line(12, 10, 12, 36, PALETTE.ironHi, 1);
  b.line(28, 10, 28, 36, PALETTE.ironHi, 1);
  // Brass latch lock
  b.rect(19, 17, 6, 7, PALETTE.fireCore);
  b.rect(21, 20, 2, 2, PALETTE.ink);
  b.weather(6, 333);
  b.crosshatch(15);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawGrillAdv(state: 'idle' | 'work0' | 'work1' | 'ready'): PixelBuffer {
  const b = new PixelBuffer(48, 50);
  const cx = 24;
  // Iron brazier cauldron base
  b.line(10, 42, 14, 30, PALETTE.ironDark, 3);
  b.line(38, 42, 34, 30, PALETTE.ironDark, 3);
  b.ellipse(cx, 35, 14, 6.5, PALETTE.ironDark);
  b.rect(10, 28, 28, 8, PALETTE.ironMid);
  b.ellipse(cx, 28, 14, 4.5, PALETTE.ash);
  if (state === 'work0' || state === 'work1') {
    const s = state === 'work0' ? -2 : 2;
    b.polygon([[cx - 9, 29], [cx - 4 + s, 18], [cx, 23], [cx + 5 - s, 17], [cx + 9, 29]], PALETTE.fireMid);
    b.ellipse(cx, 27, 6, 3, PALETTE.fireCore);
  } else if (state === 'ready') {
    b.ellipse(cx, 28, 8, 2.5, PALETTE.fireDark);
  }
  // Iron grate frame & twin spit posts
  b.rect(8, 14, 3, 18, PALETTE.ironDark);
  b.rect(37, 14, 3, 18, PALETTE.ironDark);
  b.line(7, 17, 41, 17, PALETTE.ironHi, 3);
  if (state === 'work0' || state === 'work1' || state === 'ready') {
    const col = state === 'ready' ? PALETTE.cookedMid : PALETTE.meatMid;
    const hi = state === 'ready' ? PALETTE.cookedHi : PALETTE.meatLight;
    b.ellipse(cx - 7, 17, 6, 4.5, col);
    b.ellipse(cx - 7, 15.5, 4, 2, hi);
    b.ellipse(cx + 7, 17, 6, 4.5, col);
    b.ellipse(cx + 7, 15.5, 4, 2, hi);
  }
  b.weather(6, 355);
  b.crosshatch(16);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawPurifierAdv(state: 'idle' | 'work0' | 'work1' | 'ready'): PixelBuffer {
  const b = new PixelBuffer(46, 50);
  const cx = 23;
  // Iron base tank
  b.rect(9, 27, 28, 15, PALETTE.ironDark);
  b.rect(10, 28, 26, 13, PALETTE.ironMid);
  b.ellipse(cx, 28, 13, 3, PALETTE.ironHi);
  // Glass solar dome condenser
  b.ellipse(cx, 21, 11, 10, '#629ca8', 210);
  b.ellipse(cx - 3, 17, 5, 4, PALETTE.waterHi, 220);
  if (state === 'ready') {
    b.rect(12, 31, 22, 8, PALETTE.waterMid);
    b.line(12, 31, 34, 31, PALETTE.waterHi, 2);
  } else if (state === 'work0' || state === 'work1') {
    b.rect(12, 34, 22, 5, PALETTE.waterDark);
    const dy = state === 'work0' ? 23 : 27;
    b.ellipse(cx, dy, 2, 2.5, PALETTE.waterHi);
  }
  // Brass side valve spigot
  b.rect(36, 33, 5, 4, PALETTE.fireCore);
  b.weather(6, 377);
  b.crosshatch(14);
  b.outline(PALETTE.ink, 2);
  return b;
}

function drawHookTool(isScrap = false): THREE.CanvasTexture {
  const b = new PixelBuffer(28, 28);
  b.ellipse(14, 5, 3, 3, PALETTE.ropeMid);
  b.ellipse(14, 5, 1.4, 1.4, PALETTE.ink, 0);
  const body = isScrap ? '#9cb2ba' : PALETTE.ironMid;
  const hi = isScrap ? '#e0eef2' : PALETTE.ironHi;
  const dk = isScrap ? '#4f6269' : PALETTE.ironDark;
  b.line(14, 8, 14, 22, body, isScrap ? 4 : 3);
  b.line(14, 22, 5, 16, dk, isScrap ? 4 : 3);
  b.line(5, 16, 6, 10, hi, 2);
  b.line(14, 22, 23, 16, dk, isScrap ? 4 : 3);
  b.line(23, 16, 22, 10, hi, 2);
  b.line(14, 8, 14, 21, hi, 1);
  if (isScrap) b.rect(12, 11, 4, 3, PALETTE.fireCore);
  b.outline(PALETTE.ink, 2);
  return b.toTexture();
}

function drawSpearTool(isMetal = false): THREE.CanvasTexture {
  const b = new PixelBuffer(42, 16);
  const shaft = isMetal ? '#594a3f' : PALETTE.woodMid;
  b.line(3, 8, 28, 8, shaft, 3);
  b.line(4, 7, 27, 7, isMetal ? '#7a685b' : PALETTE.woodHi, 1);
  b.rect(24, 6, 4, 5, isMetal ? PALETTE.fireCore : PALETTE.ropeMid);
  if (isMetal) {
    b.polygon([[27, 3], [40, 8], [27, 13]], '#d8e3e8');
    b.polygon([[29, 8], [40, 8], [27, 13]], '#7e939e');
  } else {
    b.polygon([[28, 4], [38, 8], [28, 12]], PALETTE.ironHi);
    b.polygon([[29, 8], [38, 8], [28, 12]], PALETTE.ironMid);
  }
  b.polygon([[23, 9], [19, 13], [21, 10], [17, 12]], isMetal ? '#4f6d8a' : PALETTE.chars[1].main);
  b.outline(PALETTE.ink, 1);
  return b.toTexture();
}

function drawSoftDisc(hex: string, size = 32, alphaMax = 200): THREE.CanvasTexture {
  const b = new PixelBuffer(size, size);
  const half = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - half) / half;
      const dy = (y + 0.5 - half) / half;
      const d = Math.hypot(dx, dy);
      if (d <= 0.96) {
        const a = Math.round(alphaMax * (1 - d * d));
        b.set(x, y, hex, a);
      }
    }
  }
  return b.toTexture();
}

function drawPixelSquare(hex: string, outlineHex?: string): THREE.CanvasTexture {
  const b = new PixelBuffer(10, 10);
  b.rect(2, 2, 6, 6, hex);
  if (outlineHex) b.outline(outlineHex, 1);
  return b.toTexture();
}

function drawBubbleParticle(): THREE.CanvasTexture {
  const b = new PixelBuffer(12, 12);
  b.ellipse(6, 6, 3.6, 3.6, PALETTE.waterLight, 190);
  b.ellipse(6, 6, 2.5, 2.5, PALETTE.oceanCrest, 110);
  b.rect(4, 4, 2, 2, PALETTE.paperWhite);
  b.outline(PALETTE.waterDark, 1);
  return b.toTexture();
}

function drawSwimRing(phase: 0 | 1): THREE.CanvasTexture {
  const W = 48;
  const H = 32;
  const b = new PixelBuffer(W, H);
  const cx = 24;
  const cy = 16;
  // Soft hand-inked oval foam ring matching shark wake aesthetic
  const rxOuter = phase === 0 ? 18.5 : 20.5;
  const ryOuter = phase === 0 ? 10.5 : 11.8;
  const rxInner = rxOuter - 3.2;
  const ryInner = ryOuter - 2.3;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const ang = Math.atan2(dy, dx);
      // Slight storybook hand-drawn break gaps & wave wobble
      const wob = Math.sin(ang * 3 + phase * 2.1) * 0.08 + Math.cos(ang * 5 - phase * 1.4) * 0.05;
      const dOut = Math.hypot(dx / rxOuter, dy / ryOuter) + wob;
      const dIn = Math.hypot(dx / rxInner, dy / ryInner) + wob;
      if (dOut <= 1.0 && dIn >= 1.0) {
        const gap = Math.sin(ang * 2.0 + phase * 1.6);
        if (gap < -0.78) continue;
        const core = dOut <= 0.94 && dIn >= 1.08;
        const hex = core ? PALETTE.foamLight : PALETTE.foamMid;
        const alpha = core ? 210 : 125;
        b.set(x, y, hex, alpha);
      }
    }
  }
  // Tiny inner waterline sparkle arcs hugging torso
  if (phase === 0) {
    b.line(cx - 10, cy + 4, cx - 5, cy + 5, PALETTE.waterHi, 1);
    b.line(cx + 5, cy - 5, cx + 10, cy - 4, PALETTE.waterHi, 1);
  } else {
    b.line(cx - 11, cy - 4, cx - 6, cy - 5, PALETTE.waterHi, 1);
    b.line(cx + 6, cy + 5, cx + 11, cy + 4, PALETTE.waterHi, 1);
  }
  return b.toTexture();
}

function drawBadge(kind: 'meat' | 'water' | 'alert' | 'ingot' | 'net'): THREE.CanvasTexture {
  const b = new PixelBuffer(24, 24);
  if (kind === 'alert') {
    b.ellipse(12, 12, 9.5, 9.5, PALETTE.danger);
    b.rect(10.5, 5, 3, 9, PALETTE.paperWhite);
    b.rect(10.5, 16, 3, 3, PALETTE.paperWhite);
    b.outline(PALETTE.ink, 2);
  } else if (kind === 'water') {
    b.ellipse(12, 12, 9.5, 9.5, PALETTE.paperWhite);
    b.polygon([[12, 5], [17, 13], [12, 19], [7, 13]], PALETTE.waterMid);
    b.ellipse(12, 14, 4.5, 4, PALETTE.waterMid);
    b.set(10, 12, PALETTE.waterHi);
    b.outline(PALETTE.ink, 2);
  } else if (kind === 'ingot') {
    b.ellipse(12, 12, 9.5, 9.5, PALETTE.paperWhite);
    b.polygon([[6, 15], [9, 9], [15, 9], [18, 15]], '#8e9ea6');
    b.polygon([[8, 12], [10, 9], [14, 9], [16, 12]], '#e0ebed');
    b.outline(PALETTE.ink, 2);
  } else if (kind === 'net') {
    b.ellipse(12, 12, 9.5, 9.5, '#e8cb74');
    b.line(7, 9, 17, 15, PALETTE.woodDark, 2);
    b.line(7, 15, 17, 9, PALETTE.woodDark, 2);
    b.outline(PALETTE.ink, 2);
  } else {
    b.ellipse(12, 12, 9.5, 9.5, PALETTE.paperWhite);
    b.ellipse(11, 12, 5.5, 4, PALETTE.cookedMid);
    b.line(15, 13, 18, 16, PALETTE.paperDim, 2);
    b.line(8, 11, 14, 10, PALETTE.cookedHi, 1);
    b.outline(PALETTE.ink, 2);
  }
  return b.toTexture();
}

function drawUiIcon(kind: IconKind): HTMLCanvasElement {
  const b = new PixelBuffer(24, 24);
  switch (kind) {
    case 'wood':
      b.polygon([[3, 14], [19, 8], [21, 12], [5, 18]], PALETTE.woodMid);
      b.polygon([[4, 7], [20, 14], [18, 18], [2, 11]], PALETTE.woodLight);
      b.line(5, 8, 18, 15, PALETTE.woodHi, 1);
      break;
    case 'plastic':
      b.polygon([[5, 17], [14, 7], [19, 12], [10, 21]], PALETTE.plasticMid);
      b.polygon([[6, 17], [14, 8], [16, 10], [8, 19]], PALETTE.plasticLight);
      b.polygon([[15, 6], [18, 4], [21, 7], [18, 9]], PALETTE.capRust);
      break;
    case 'leaf':
      b.polygon([[4, 19], [8, 11], [14, 5], [20, 7], [17, 13], [19, 16], [11, 17]], PALETTE.leafMid);
      b.line(6, 18, 18, 7, PALETTE.leafHi, 1);
      break;
    case 'rope':
      b.ellipse(12, 12, 7, 5, PALETTE.ropeMid);
      b.ellipse(12, 12, 3.5, 2, PALETTE.ink, 0);
      b.line(8, 10, 16, 14, PALETTE.ropeHi, 1);
      break;
    case 'scrap':
      b.polygon([[4, 16], [9, 6], [19, 9], [16, 19]], '#6f777d');
      b.line(8, 9, 16, 12, '#adb6bc', 2);
      b.rect(10, 13, 4, 3, PALETTE.capRust);
      break;
    case 'nail':
      b.rect(9, 5, 6, 3, '#c8d0d6');
      b.rect(11, 8, 2, 12, '#8b949b');
      break;
    case 'stone':
      b.polygon([[5, 16], [8, 7], [16, 6], [20, 14], [15, 19]], PALETTE.stoneMid);
      b.polygon([[8, 9], [15, 8], [16, 12], [9, 13]], PALETTE.stoneLight);
      break;
    case 'sand':
      b.polygon([[4, 18], [12, 8], [20, 18]], '#c4ae7d');
      b.polygon([[7, 16], [12, 10], [15, 16]], '#decaa0');
      break;
    case 'clay':
      b.ellipse(12, 13, 7, 5.5, '#9e684f');
      b.ellipse(10, 11, 4, 2.5, '#bf886d');
      break;
    case 'brick':
      b.rect(4, 8, 16, 9, '#b05b45');
      b.line(5, 9, 18, 9, '#d17c64', 2);
      break;
    case 'metalOre':
      b.polygon([[5, 16], [9, 6], [18, 8], [19, 16], [12, 19]], '#5e6b78');
      b.rect(9, 9, 4, 3, '#c8d6e0');
      b.rect(14, 13, 3, 3, '#9fb1bf');
      break;
    case 'copperOre':
      b.polygon([[5, 16], [9, 6], [18, 8], [19, 16], [12, 19]], '#61564f');
      b.rect(9, 9, 4, 3, '#d48653');
      b.rect(14, 13, 3, 3, '#e39e6d');
      break;
    case 'metalIngot':
      b.polygon([[4, 16], [8, 8], [16, 8], [20, 16]], '#7c8c96');
      b.polygon([[7, 12], [9, 8], [15, 8], [17, 12]], '#dbe6eb');
      break;
    case 'copperIngot':
      b.polygon([[4, 16], [8, 8], [16, 8], [20, 16]], '#ad6539');
      b.polygon([[7, 12], [9, 8], [15, 8], [17, 12]], '#e6a06e');
      break;
    case 'glass':
      b.polygon([[6, 5], [18, 5], [18, 19], [6, 19]], '#7cbcc7');
      b.line(8, 17, 16, 7, '#d8f2f5', 2);
      break;
    case 'circuit':
      b.rect(4, 6, 16, 12, '#4a7a4f');
      b.line(6, 10, 14, 10, '#e6cf73', 1);
      b.rect(12, 8, 5, 5, '#2b2e30');
      break;
    case 'researchTable':
      b.rect(4, 10, 16, 4, PALETTE.woodLight);
      b.rect(5, 14, 2, 6, PALETTE.woodDark);
      b.rect(17, 14, 2, 6, PALETTE.woodDark);
      b.rect(7, 7, 8, 4, PALETTE.paperWhite);
      b.rect(16, 6, 3, 4, PALETTE.ironMid);
      break;
    case 'net':
      b.rect(4, 6, 16, 12, PALETTE.oceanMid);
      b.line(4, 6, 20, 18, PALETTE.ropeHi, 1);
      b.line(4, 12, 16, 6, PALETTE.ropeMid, 1);
      b.line(8, 18, 20, 12, PALETTE.ropeMid, 1);
      b.line(20, 6, 4, 18, PALETTE.ropeHi, 1);
      break;
    case 'smelter':
      b.polygon([[5, 19], [7, 10], [10, 4], [14, 4], [17, 10], [19, 19]], '#9c5240');
      b.ellipse(12, 16, 4, 3, PALETTE.fireMid);
      b.ellipse(12, 17, 2, 1.5, PALETTE.fireCore);
      break;
    case 'storageSmall':
      b.rect(4, 8, 16, 11, PALETTE.woodMid);
      b.rect(7, 8, 2, 11, PALETTE.ironMid);
      b.rect(15, 8, 2, 11, PALETTE.ironMid);
      b.rect(10, 12, 4, 3, PALETTE.fireCore);
      break;
    case 'grillAdv':
      b.rect(5, 13, 14, 5, PALETTE.ironMid);
      b.line(4, 9, 20, 9, PALETTE.ironHi, 2);
      b.ellipse(9, 9, 3, 2, PALETTE.cookedLight);
      b.ellipse(15, 9, 3, 2, PALETTE.cookedLight);
      break;
    case 'purifierAdv':
      b.rect(5, 12, 14, 7, PALETTE.ironMid);
      b.ellipse(12, 10, 6, 5, '#78bac7');
      b.set(10, 8, PALETTE.waterHi);
      break;
    case 'rawMeat':
      b.ellipse(11, 12, 7, 5.5, PALETTE.meatMid);
      b.ellipse(10, 11, 4.5, 3, PALETTE.meatLight);
      b.ellipse(11, 12, 2, 2, PALETTE.paperWhite);
      b.line(16, 15, 20, 19, PALETTE.paperWhite, 2);
      break;
    case 'cookedMeat':
      b.ellipse(11, 12, 7, 5.5, PALETTE.cookedMid);
      b.ellipse(10, 11, 4.5, 3, PALETTE.cookedLight);
      b.line(7, 11, 15, 9, PALETTE.inkSoft, 1);
      b.line(8, 14, 15, 12, PALETTE.inkSoft, 1);
      b.line(16, 15, 20, 19, PALETTE.paperWhite, 2);
      break;
    case 'water':
    case 'thirst':
      b.polygon([[12, 3], [19, 13], [12, 21], [5, 13]], PALETTE.waterMid);
      b.ellipse(12, 14.5, 6.2, 5.5, PALETTE.waterMid);
      b.ellipse(10, 13.5, 2.2, 3.2, PALETTE.waterLight);
      b.set(10, 11, PALETTE.waterHi);
      break;
    case 'heart':
      b.ellipse(8.5, 9.5, 4.5, 4.2, PALETTE.danger);
      b.ellipse(15.5, 9.5, 4.5, 4.2, PALETTE.danger);
      b.polygon([[4.5, 11], [19.5, 11], [12, 20]], PALETTE.danger);
      b.rect(7, 8, 2, 2, PALETTE.meatLight);
      break;
    case 'hunger':
      b.line(14, 13, 20, 19, PALETTE.paperWhite, 3);
      b.ellipse(10, 10, 6.2, 5.2, PALETTE.cookedLight);
      b.ellipse(9, 9, 4, 3, PALETTE.cookedHi);
      break;
    case 'hook':
      b.ellipse(12, 5, 2.5, 2.5, PALETTE.ropeMid);
      b.line(12, 7, 12, 18, PALETTE.ironHi, 2);
      b.line(12, 18, 6, 14, PALETTE.ironDark, 2);
      b.line(6, 14, 7, 10, PALETTE.ironHi, 2);
      b.line(12, 18, 18, 14, PALETTE.ironDark, 2);
      b.line(18, 14, 17, 10, PALETTE.ironHi, 2);
      break;
    case 'spear':
      b.line(4, 20, 16, 8, PALETTE.woodMid, 3);
      b.line(5, 19, 15, 9, PALETTE.woodHi, 1);
      b.polygon([[13, 7], [21, 3], [17, 11]], PALETTE.ironHi);
      b.rect(12, 9, 3, 3, PALETTE.ropeMid);
      break;
    case 'tile':
      b.rect(4, 5, 16, 14, PALETTE.woodMid);
      b.line(4, 9, 20, 9, PALETTE.inkSoft, 1);
      b.line(4, 14, 20, 14, PALETTE.inkSoft, 1);
      b.line(4, 5, 20, 19, PALETTE.ropeMid, 1);
      b.rect(4, 5, 3, 3, PALETTE.ropeHi);
      b.rect(17, 16, 3, 3, PALETTE.ropeHi);
      break;
    case 'triangleTile':
      b.polygon([[4, 20], [4, 7], [20, 20]], PALETTE.woodMid);
      b.line(6, 18, 6, 10, PALETTE.inkSoft, 1);
      b.line(10, 18, 10, 14, PALETTE.inkSoft, 1);
      b.line(6, 13, 15, 13, PALETTE.inkSoft, 1);
      b.line(4, 7, 20, 20, PALETTE.ropeMid, 1);
      b.rect(3, 18, 3, 3, PALETTE.ropeHi);
      break;
    case 'elevatedTile':
      b.rect(4, 6, 16, 5, PALETTE.woodLight);
      b.line(4, 9, 20, 9, PALETTE.woodMid, 1);
      b.line(8, 6, 8, 11, PALETTE.inkSoft, 1);
      b.line(16, 6, 16, 11, PALETTE.inkSoft, 1);
      b.rect(5, 12, 2, 8, PALETTE.woodDark);
      b.rect(17, 12,2, 8, PALETTE.woodDark);
      b.rect(9, 13, 6, 5, PALETTE.woodMid);
      b.line(9, 16, 15, 16, PALETTE.inkSoft, 1);
      break;
    case 'armor':
      b.rect(4, 5, 16, 14, PALETTE.woodMid);
      b.line(4, 9, 20, 9, PALETTE.inkSoft, 1);
      b.line(4, 14, 20, 14, PALETTE.inkSoft, 1);
      b.line(4, 5, 20, 5, PALETTE.ironHi, 2);
      b.line(20, 5, 20, 19, PALETTE.ironMid, 2);
      b.line(20, 19, 4, 19, PALETTE.ironDark, 2);
      b.line(4, 19, 4, 5, PALETTE.ironHi, 2);
      b.set(5, 6, PALETTE.ironHi);
      b.set(19, 6, PALETTE.ironHi);
      b.set(5, 18, PALETTE.ironMid);
      b.set(19, 18, PALETTE.ironMid);
      break;
    case 'grill':
      b.ellipse(12, 18, 7, 3, PALETTE.stoneMid);
      b.polygon([[9, 17], [12, 10], [15, 17]], PALETTE.fireMid);
      b.polygon([[10.5, 17], [12, 13], [13.5, 17]], PALETTE.fireCore);
      b.line(5, 19, 7, 7, PALETTE.woodDark, 2);
      b.line(19, 19, 17, 7, PALETTE.woodDark, 2);
      b.line(4, 9, 20, 9, PALETTE.woodLight, 2);
      break;
    case 'purifier':
      b.line(5, 20, 12, 4, PALETTE.woodDark, 2);
      b.line(19, 20, 12, 4, PALETTE.woodDark, 2);
      b.polygon([[6, 10], [12, 6], [18, 10], [12, 14]], PALETTE.plasticLight);
      b.rect(9, 16, 6, 5, PALETTE.ironMid);
      b.ellipse(12, 16, 3, 1.3, PALETTE.waterLight);
      break;
    case 'shark':
      b.polygon([[4, 19], [9, 11], [15, 4], [17, 11], [20, 19]], PALETTE.sharkMid);
      b.line(6, 18, 15, 5, PALETTE.sharkLight, 1);
      b.line(4, 19, 20, 19, PALETTE.foamLight, 2);
      break;
  }
  b.outline(PALETTE.ink, 1);
  return b.toCanvas(2);
}

const uiIconCache = new Map<IconKind, HTMLCanvasElement>();
export function getUiIconCanvas(kind: IconKind): HTMLCanvasElement {
  let cv = uiIconCache.get(kind);
  if (!cv) {
    cv = drawUiIcon(kind);
    uiIconCache.set(kind, cv);
  }
  return cv;
}

export function buildSpriteLibrary(): SpriteLibrary {
  const raftHealthy = [0, 1, 2, 3].map((s) => drawRaftTile(s * 7 + 3, 0));
  const raftDamaged = [0, 1].map((s) => drawRaftTile(s * 11 + 5, 1));
  const raftCritical = [0, 1].map((s) => drawRaftTile(s * 13 + 9, 2));
  const raftTriHealthy = [0, 1, 2, 3].map((s) => drawRaftTriangleTile(s * 7 + 3, 0));
  const raftTriDamaged = [0, 1].map((s) => drawRaftTriangleTile(s * 11 + 5, 1));
  const raftTriCritical = [0, 1].map((s) => drawRaftTriangleTile(s * 13 + 9, 2));

  const characters: CharacterSpriteSet[] = [0, 1, 2, 3].map((i) => {
    const i0 = drawSurvivorFrame(i, 'idle0');
    const i1 = drawSurvivorFrame(i, 'idle1');
    const w0 = drawSurvivorFrame(i, 'walk0');
    const w1 = drawSurvivorFrame(i, 'walk1');
    const wi0 = drawSurvivorFrame(i, 'idle0', 1);
    const wi1 = drawSurvivorFrame(i, 'idle1', 1);
    const ww0 = drawSurvivorFrame(i, 'walk0', 1);
    const ww1 = drawSurvivorFrame(i, 'walk1', 1);
    const ci0 = drawSurvivorFrame(i, 'idle0', 2);
    const ci1 = drawSurvivorFrame(i, 'idle1', 2);
    const cw0 = drawSurvivorFrame(i, 'walk0', 2);
    const cw1 = drawSurvivorFrame(i, 'walk1', 2);
    const si0 = drawSurvivorFrame(i, 'swimIdle0');
    const si1 = drawSurvivorFrame(i, 'swimIdle1');
    const sm0 = drawSurvivorFrame(i, 'swimMove0');
    const sm1 = drawSurvivorFrame(i, 'swimMove1');
    const wsi0 = drawSurvivorFrame(i, 'swimIdle0', 1);
    const wsi1 = drawSurvivorFrame(i, 'swimIdle1', 1);
    const wsm0 = drawSurvivorFrame(i, 'swimMove0', 1);
    const wsm1 = drawSurvivorFrame(i, 'swimMove1', 1);
    const csi0 = drawSurvivorFrame(i, 'swimIdle0', 2);
    const csi1 = drawSurvivorFrame(i, 'swimIdle1', 2);
    const csm0 = drawSurvivorFrame(i, 'swimMove0', 2);
    const csm1 = drawSurvivorFrame(i, 'swimMove1', 2);
    const di0 = drawSurvivorFrame(i, 'diveIdle0');
    const di1 = drawSurvivorFrame(i, 'diveIdle1');
    const dm0 = drawSurvivorFrame(i, 'diveMove0');
    const dm1 = drawSurvivorFrame(i, 'diveMove1');
    const dn = drawSurvivorFrame(i, 'downed');
    const fl = i0.makeFlashCopy();
    return {
      idle: [i0.toTexture(), i1.toTexture()],
      walk: [w0.toTexture(), w1.toTexture()],
      woundedIdle: [wi0.toTexture(), wi1.toTexture()],
      woundedWalk: [ww0.toTexture(), ww1.toTexture()],
      criticalIdle: [ci0.toTexture(), ci1.toTexture()],
      criticalWalk: [cw0.toTexture(), cw1.toTexture()],
      swimIdle: [si0.toTexture(), si1.toTexture()],
      swimMove: [sm0.toTexture(), sm1.toTexture()],
      woundedSwimIdle: [wsi0.toTexture(), wsi1.toTexture()],
      woundedSwimMove: [wsm0.toTexture(), wsm1.toTexture()],
      criticalSwimIdle: [csi0.toTexture(), csi1.toTexture()],
      criticalSwimMove: [csm0.toTexture(), csm1.toTexture()],
      diveIdle: [di0.toTexture(), di1.toTexture()],
      diveMove: [dm0.toTexture(), dm1.toTexture()],
      downed: dn.toTexture(),
      flash: fl.toTexture(),
      portraitCanvas: i0.toCanvas(2),
    };
  });
  for (let i = 4; i < 8; i++) {
    characters.push(getExtendedCharacterSpriteSet(i));
  }

  const sharkStages = [0, 1, 2] as const;
  const finBufs = sharkStages.map((stage) => renderSharkFinBuffer(stage));
  const headOpenBufs = sharkStages.map((stage) => renderSharkHeadBuffer(false, stage));
  const headSnapBufs = sharkStages.map((stage) => renderSharkHeadBuffer(true, stage));

  const icons: IconKind[] = [
    'wood',
    'plastic',
    'leaf',
    'rope',
    'scrap',
    'nail',
    'stone',
    'sand',
    'clay',
    'brick',
    'metalOre',
    'copperOre',
    'metalIngot',
    'copperIngot',
    'glass',
    'circuit',
    'rawMeat',
    'cookedMeat',
    'water',
    'heart',
    'hunger',
    'thirst',
    'hook',
    'spear',
    'tile',
    'triangleTile',
    'elevatedTile',
    'armor',
    'grill',
    'purifier',
    'researchTable',
    'net',
    'smelter',
    'storageSmall',
    'grillAdv',
    'purifierAdv',
    'shark',
  ];
  const iconCanvases = {} as Record<IconKind, HTMLCanvasElement>;
  for (const k of icons) {
    iconCanvases[k] = drawUiIcon(k);
  }

  return {
    raftTiles: {
      healthy: raftHealthy,
      damaged: raftDamaged,
      critical: raftCritical,
    },
    raftTriangles: {
      healthy: raftTriHealthy,
      damaged: raftTriDamaged,
      critical: raftTriCritical,
    },
    characters,
    debris: {
      wood: drawDebrisWood().toTexture(),
      plastic: drawDebrisPlastic().toTexture(),
      leaf: drawDebrisLeaf().toTexture(),
      barrel: drawBarrel().toTexture(),
      crate: drawCrate().toTexture(),
      rawFish: drawRawFish().toTexture(),
      sharkMeat: drawSharkMeat().toTexture(),
    },
    cookedMeat: drawCookedMeat().toTexture(),
    stations: {
      grillIdle: drawGrill('idle').toTexture(),
      grillWork: [drawGrill('work0').toTexture(), drawGrill('work1').toTexture()],
      grillReady: drawGrill('ready').toTexture(),
      purifierIdle: drawPurifier('idle').toTexture(),
      purifierWork: [drawPurifier('work0').toTexture(), drawPurifier('work1').toTexture()],
      purifierReady: drawPurifier('ready').toTexture(),
      researchTable: drawResearchTable().toTexture(),
      netIdle: drawCollectionNet(false).toTexture(),
      netFilled: drawCollectionNet(true).toTexture(),
      smelterIdle: drawSmelter('idle').toTexture(),
      smelterWork: [drawSmelter('work0').toTexture(), drawSmelter('work1').toTexture()],
      smelterReady: drawSmelter('ready').toTexture(),
      storageSmall: drawStorageSmall().toTexture(),
      grillAdvIdle: drawGrillAdv('idle').toTexture(),
      grillAdvWork: [drawGrillAdv('work0').toTexture(), drawGrillAdv('work1').toTexture()],
      grillAdvReady: drawGrillAdv('ready').toTexture(),
      purifierAdvIdle: drawPurifierAdv('idle').toTexture(),
      purifierAdvWork: [drawPurifierAdv('work0').toTexture(), drawPurifierAdv('work1').toTexture()],
      purifierAdvReady: drawPurifierAdv('ready').toTexture(),
    },
    shark: {
      fin: finBufs.map((b) => b.toTexture()) as [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture],
      finFlash: finBufs.map((b) => b.makeFlashCopy().toTexture()) as [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture],
      headOpen: headOpenBufs.map((b) => b.toTexture()) as [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture],
      headSnap: headSnapBufs.map((b) => b.toTexture()) as [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture],
      headFlash: headOpenBufs.map((b) => b.makeFlashCopy('#f0dfd1', PALETTE.ink).toTexture()) as [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture],
    },
    tools: {
      hook: drawHookTool(false),
      hookScrap: drawHookTool(true),
      spear: drawSpearTool(false),
      spearMetal: drawSpearTool(true),
    },
    effects: {
      shadow: drawSoftDisc(PALETTE.inkDeep, 32, 165),
      particleInk: drawPixelSquare(PALETTE.ink),
      particleFoam: drawPixelSquare(PALETTE.foamLight, PALETTE.inkSoft),
      particleWood: drawPixelSquare(PALETTE.woodLight, PALETTE.ink),
      particleFire: drawPixelSquare(PALETTE.fireMid, PALETTE.fireDark),
      particleWater: drawPixelSquare(PALETTE.waterLight, PALETTE.waterDark),
      particleMeat: drawPixelSquare(PALETTE.meatLight, PALETTE.meatDark),
      particleBubble: drawBubbleParticle(),
      swimRing: [drawSwimRing(0), drawSwimRing(1)],
      badgeMeat: drawBadge('meat'),
      badgeWater: drawBadge('water'),
      badgeAlert: drawBadge('alert'),
      badgeIngot: drawBadge('ingot'),
      badgeNet: drawBadge('net'),
    },
    iconCanvases,
  };
}
