import * as THREE from 'three';
import type { ItemId } from '../../shared/types.js';
import { PALETTE } from '../palette.js';
import { PixelBuffer } from '../pixelArt.js';
import type { CharacterSpriteSet } from './core.js';

type ExtendedPose =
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

function drawExtendedHead(
  b: PixelBuffer,
  charIndex: number,
  hx: number,
  hy: number,
  outfit: (typeof PALETTE.chars)[number],
  eyeShift = 0
): void {
  const hair = outfit.hair;
  b.ellipse(hx, hy, 6.2, 6, PALETTE.skin);
  b.ellipse(hx + 1, hy + 2, 5, 3.5, PALETTE.skinShade);

  const cIdx = charIndex % 8;
  if (cIdx === 4) {
    // Tala: sleek bob + side hairpins
    b.ellipse(hx, hy - 4, 6.8, 4.2, hair);
    b.rect(hx - 7, hy - 3, 3, 8, hair);
    b.rect(hx + 4, hy - 3, 3, 8, hair);
    b.rect(hx + 4, hy - 2, 2, 1, outfit.accent);
  } else if (cIdx === 5) {
    // Johnny: tousled copper hair + headband
    b.ellipse(hx, hy - 5, 7, 4.5, hair);
    b.rect(hx - 6, hy - 4, 12, 2, outfit.accent);
    b.polygon([[hx - 4, hy - 8], [hx, hy - 10], [hx + 3, hy - 7]], hair);
  } else if (cIdx === 6) {
    // Elaine: high ponytail + bangs
    b.ellipse(hx, hy - 4, 6.5, 4, hair);
    b.ellipse(hx - 6, hy - 6, 3, 4.5, hair);
    b.rect(hx - 6, hy - 5, 2, 2, outfit.accent);
  } else if (cIdx === 7) {
    // Shogo: spiky dark arctic hair + scarf collar
    b.polygon([[hx - 7, hy - 3], [hx - 4, hy - 9], [hx, hy - 6], [hx + 3, hy - 9], [hx + 7, hy - 3]], hair);
    b.rect(hx - 6, hy + 5, 12, 4, outfit.accent);
  } else {
    b.ellipse(hx, hy - 4, 6.5, 4, hair);
  }

  // Expressive eyes
  b.rect(hx - 2 + eyeShift, hy, 2, 2, PALETTE.ink);
  b.rect(hx + 3 + eyeShift, hy, 2, 2, PALETTE.ink);
}

function drawExtendedSurvivorFrame(
  charIndex: number,
  pose: ExtendedPose,
  woundStage: 0 | 1 | 2 = 0
): PixelBuffer {
  const b = new PixelBuffer(34, 44);
  const outfit = PALETTE.chars[charIndex % PALETTE.chars.length];
  const hair = outfit.hair;

  if (pose === 'downed') {
    b.ellipse(17, 36, 13, 4.5, outfit.dark);
    b.ellipse(15, 34, 9, 4, outfit.main);
    b.ellipse(24, 33, 4.5, 4.5, PALETTE.skin);
    b.ellipse(24, 31, 4.5, 2.5, hair);
    b.line(22, 33, 24, 35, PALETTE.ink, 1);
    b.line(24, 33, 22, 35, PALETTE.ink, 1);
    b.weather(8, charIndex * 23 + 9);
    b.outline(PALETTE.ink, 1);
    return b;
  }

  if (pose === 'swimIdle0' || pose === 'swimIdle1' || pose === 'swimMove0' || pose === 'swimMove1') {
    const isMove = pose === 'swimMove0' || pose === 'swimMove1';
    const frame: 0 | 1 = pose === 'swimIdle1' || pose === 'swimMove1' ? 1 : 0;
    const bob = frame === 1 ? 1 : 0;
    const waterY = 32;
    const hx = isMove ? 19 : 17;
    const hy = (isMove ? 16 : 17) + bob;

    // Back arm / side sculling arm
    if (isMove) {
      if (frame === 0) {
        b.line(hx - 5, hy + 9, hx - 12, waterY - 2, outfit.dark, 3);
        b.ellipse(hx - 12, waterY - 2, 2, 1.6, PALETTE.skinShade);
      } else {
        b.line(hx + 4, hy + 8, hx + 12, hy + 4, outfit.main, 3);
        b.ellipse(hx + 12, hy + 4, 2, 1.6, PALETTE.skin);
      }
    } else {
      const ly = frame === 0 ? waterY - 3 : waterY - 1;
      const ry = frame === 0 ? waterY - 1 : waterY - 3;
      b.line(hx - 6, hy + 8, hx - 11, ly, outfit.dark, 3);
      b.line(hx + 6, hy + 8, hx + 11, ry, outfit.main, 3);
      b.ellipse(hx - 11, ly, 1.8, 1.5, PALETTE.skin);
      b.ellipse(hx + 11, ry, 1.8, 1.5, PALETTE.skin);
    }

    // Upper chest submerged at waterY (no boots/legs)
    b.polygon(
      [
        [hx - (isMove ? 6 : 6), waterY],
        [hx - (isMove ? 4 : 6), hy + 6],
        [hx + (isMove ? 6 : 6), hy + 6],
        [hx + (isMove ? 5 : 6), waterY],
      ],
      outfit.main
    );
    b.rect(hx - 4, hy + 7, 3, Math.max(2, waterY - hy - 7), outfit.hi);
    b.rect(hx + 2, hy + 7, 3, Math.max(2, waterY - hy - 7), outfit.dark);
    b.rect(hx - 5, hy + 6, 10, 3, outfit.accent);

    drawExtendedHead(b, charIndex, hx, hy, outfit, isMove ? 1 : 0);

    // Front freestyle stroke arm
    if (isMove) {
      if (frame === 0) {
        b.line(hx - 1, hy + 9, hx + 9, hy + 2, outfit.main, 3);
        b.ellipse(hx + 10, hy + 2, 2, 1.8, PALETTE.skin);
        b.rect(hx + 11, hy + 4, 2, 1, PALETTE.foamLight);
      } else {
        b.line(hx - 3, hy + 9, hx - 12, waterY - 4, outfit.dark, 3);
        b.ellipse(hx - 12, waterY - 4, 2, 1.8, PALETTE.skin);
        b.rect(hx - 14, waterY - 5, 2, 2, PALETTE.foamLight);
      }
    }

    if (woundStage >= 1) {
      b.rect(hx - 4, hy + 9, 4, 2, PALETTE.paperDim);
      b.line(hx + 3, hy + 2, hx + 5, hy + 4, PALETTE.meatDark, 1);
    }
    if (woundStage >= 2) {
      b.line(hx - 4, hy + 4, hx - 1, hy + 7, PALETTE.meatDark, 2);
      b.rect(hx - 4, hy + 4, 3, 2, PALETTE.paperDim);
    }

    b.weather(7, charIndex * 41 + (isMove ? 17 : 7) + frame);
    b.crosshatch(16);
    b.outline(PALETTE.ink, 1);
    // Soft foam waterline blend across bottom cut
    b.ellipse(hx, waterY + 1, 11, 1.8, PALETTE.oceanCrest, 150);
    b.line(hx - 11 + frame, waterY, hx + 10 - frame, waterY, PALETTE.foamLight, 1);
    if (isMove) {
      b.rect(hx - 14, waterY - 2 + frame, 2, 2, PALETTE.foamLight);
      b.set(hx - 12, waterY - 3 + (1 - frame), PALETTE.waterHi);
    }
    return b;
  }

  if (pose === 'diveIdle0' || pose === 'diveIdle1' || pose === 'diveMove0' || pose === 'diveMove1') {
    const isMove = pose === 'diveMove0' || pose === 'diveMove1';
    const frame: 0 | 1 = pose === 'diveIdle1' || pose === 'diveMove1' ? 1 : 0;
    const bob = frame === 1 ? 1 : 0;
    const hx = isMove ? 21 : 19;
    const hy = (isMove ? 15 : 16) + bob;
    const kick = isMove ? (frame === 0 ? 3 : -3) : frame === 0 ? 1 : -1;

    // Legs kicking backward
    b.line(hx - 7, hy + 12, hx - (isMove ? 15 : 12), hy + 18 - kick, PALETTE.inkSoft, 3);
    b.line(hx - 4, hy + 13, hx - (isMove ? 13 : 10), hy + 21 + kick, PALETTE.inkSoft, 3);

    // Back arm
    const bx = isMove ? (frame === 0 ? hx + 9 : hx - 6) : hx + 8;
    const by = isMove ? (frame === 0 ? hy + 7 : hy + 13) : hy + 11 + (frame === 0 ? -1 : 1);
    b.line(hx, hy + 8, bx, by, outfit.dark, 3);

    // Slanted streamlined torso
    b.polygon(
      [
        [hx - 5, hy + 5],
        [hx + 3, hy + 7],
        [hx - 3, hy + 16],
        [hx - 10, hy + 12],
      ],
      outfit.main
    );
    b.rect(hx - 4, hy + 6, 6, 3, outfit.accent);

    drawExtendedHead(b, charIndex, hx, hy, outfit, 1);

    // Front arm
    const fx = isMove ? (frame === 0 ? hx - 7 : hx + 10) : hx - 10;
    const fy = isMove ? (frame === 0 ? hy + 14 : hy + 6) : hy + 13 + (frame === 0 ? 1 : -1);
    b.line(hx - 3, hy + 8, fx, fy, outfit.main, 3);

    b.weather(7, charIndex * 41 + 31 + frame);
    b.crosshatch(16);
    b.outline(PALETTE.ink, 1);

    // Crisp rising bubbles
    b.ellipse(hx + 7, hy - 2 - frame, 1.4, 1.4, PALETTE.waterHi);
    if (isMove) {
      b.ellipse(hx - 10, hy + 5 + frame, 1.2, 1.2, PALETTE.waterLight);
      b.ellipse(hx - 14, hy + 2 - frame, 1.5, 1.5, PALETTE.waterHi);
    }
    return b;
  }

  const bob = pose === 'idle1' ? 1 : 0;
  const step = pose === 'walk0' ? -2 : pose === 'walk1' ? 2 : 0;

  // Boots / legs
  b.rect(12 + step, 33 + bob, 4, 8, PALETTE.inkSoft);
  b.rect(18 - step, 33 + bob, 4, 8, PALETTE.inkSoft);

  // Coat / Torso
  b.polygon(
    [
      [10, 34 + bob],
      [11, 19 + bob],
      [23, 19 + bob],
      [24, 34 + bob],
    ],
    outfit.main
  );
  b.rect(11, 20 + bob, 3, 13, outfit.hi);
  b.rect(20, 20 + bob, 3, 13, outfit.dark);
  // Scarf / belt accent
  b.rect(11, 20 + bob, 12, 3, outfit.accent);
  b.rect(11, 29 + bob, 12, 2, PALETTE.woodDark);

  // Arms
  b.rect(7, 21 + bob + (step > 0 ? 1 : 0), 3, 9, outfit.dark);
  b.rect(24, 21 + bob + (step < 0 ? 1 : 0), 3, 9, outfit.main);

  // Head & hairstyle
  drawExtendedHead(b, charIndex, 17, 13 + bob, outfit, 0);

  if (woundStage >= 1) {
    // Field bandage on forearm + cheek scratch
    b.rect(11, 24 + bob, 4, 2, PALETTE.paperDim);
    b.line(11, 25 + bob, 14, 25 + bob, PALETTE.woodDark, 1);
    b.line(20, 15 + bob, 22, 18 + bob, PALETTE.meatDark, 1);
  }
  if (woundStage >= 2) {
    // Bloodied coat & forehead dressing
    b.line(12, 18 + bob, 15, 21 + bob, PALETTE.meatDark, 2);
    b.rect(16, 26 + bob, 5, 2, PALETTE.meatMid);
    b.rect(12, 18 + bob, 4, 2, PALETTE.paperDim);
  }

  b.weather(8, charIndex * 41 + pose.length);
  b.crosshatch(16);
  b.outline(PALETTE.ink, 1);
  return b;
}

const extraCharCache = new Map<number, CharacterSpriteSet>();

export function getExtendedCharacterSpriteSet(charIndex: number): CharacterSpriteSet {
  const idx = ((charIndex % 8) + 8) % 8;
  const cached = extraCharCache.get(idx);
  if (cached) return cached;

  const i0 = drawExtendedSurvivorFrame(idx, 'idle0');
  const i1 = drawExtendedSurvivorFrame(idx, 'idle1');
  const w0 = drawExtendedSurvivorFrame(idx, 'walk0');
  const w1 = drawExtendedSurvivorFrame(idx, 'walk1');
  const wi0 = drawExtendedSurvivorFrame(idx, 'idle0', 1);
  const wi1 = drawExtendedSurvivorFrame(idx, 'idle1', 1);
  const ww0 = drawExtendedSurvivorFrame(idx, 'walk0', 1);
  const ww1 = drawExtendedSurvivorFrame(idx, 'walk1', 1);
  const ci0 = drawExtendedSurvivorFrame(idx, 'idle0', 2);
  const ci1 = drawExtendedSurvivorFrame(idx, 'idle1', 2);
  const cw0 = drawExtendedSurvivorFrame(idx, 'walk0', 2);
  const cw1 = drawExtendedSurvivorFrame(idx, 'walk1', 2);
  const si0 = drawExtendedSurvivorFrame(idx, 'swimIdle0');
  const si1 = drawExtendedSurvivorFrame(idx, 'swimIdle1');
  const sm0 = drawExtendedSurvivorFrame(idx, 'swimMove0');
  const sm1 = drawExtendedSurvivorFrame(idx, 'swimMove1');
  const wsi0 = drawExtendedSurvivorFrame(idx, 'swimIdle0', 1);
  const wsi1 = drawExtendedSurvivorFrame(idx, 'swimIdle1', 1);
  const wsm0 = drawExtendedSurvivorFrame(idx, 'swimMove0', 1);
  const wsm1 = drawExtendedSurvivorFrame(idx, 'swimMove1', 1);
  const csi0 = drawExtendedSurvivorFrame(idx, 'swimIdle0', 2);
  const csi1 = drawExtendedSurvivorFrame(idx, 'swimIdle1', 2);
  const csm0 = drawExtendedSurvivorFrame(idx, 'swimMove0', 2);
  const csm1 = drawExtendedSurvivorFrame(idx, 'swimMove1', 2);
  const di0 = drawExtendedSurvivorFrame(idx, 'diveIdle0');
  const di1 = drawExtendedSurvivorFrame(idx, 'diveIdle1');
  const dm0 = drawExtendedSurvivorFrame(idx, 'diveMove0');
  const dm1 = drawExtendedSurvivorFrame(idx, 'diveMove1');
  const dn = drawExtendedSurvivorFrame(idx, 'downed');
  const fl = i0.makeFlashCopy();

  const set: CharacterSpriteSet = {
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
  extraCharCache.set(idx, set);
  return set;
}

/**
 * Render visible 2.5D wearable equipment overlay aligned to the 34x44 character sprite grid!
 */
export function renderEquipmentOverlayBuffer(itemId: ItemId): PixelBuffer | null {
  const b = new PixelBuffer(34, 44);
  switch (itemId) {
    case 'hatCaptain':
      b.rect(9, 7, 16, 2, PALETTE.inkSoft);
      b.polygon([[10, 7], [12, 2], [22, 2], [24, 7]], '#3a4b57');
      b.rect(16, 4, 2, 2, PALETTE.fireCore);
      b.line(11, 6, 23, 6, '#d4ab4e', 1);
      break;
    case 'headlamp':
      b.rect(10, 8, 14, 2, PALETTE.ironDark);
      b.rect(18, 6, 5, 4, PALETTE.ironMid);
      b.ellipse(21, 8, 2, 2, '#f0e290');
      break;
    case 'headlampAdv':
      b.rect(10, 8, 14, 2, '#596b78');
      b.rect(17, 5, 6, 5, '#a8b8c4');
      b.ellipse(21, 7.5, 2.5, 2.5, '#fff5b3');
      break;
    case 'helmetLeather':
      b.ellipse(17, 8, 7.2, 4.5, '#8f6244');
      b.rect(10, 8, 14, 3, '#6e4830');
      b.line(13, 5, 21, 5, '#b58462', 1);
      break;
    case 'chestLeather':
      b.rect(10, 19, 14, 13, '#82573c');
      b.rect(11, 20, 12, 4, '#9e6d4e');
      b.line(10, 27, 24, 27, '#c4a641', 1);
      b.rect(15, 26, 4, 3, '#d4ab4e');
      break;
    case 'greavesLeather':
      b.rect(11, 32, 5, 7, '#734b32');
      b.rect(18, 32, 5, 7, '#734b32');
      b.line(11, 34, 23, 34, '#c4a641', 1);
      break;
    case 'backpackSmall':
      b.rect(4, 20, 7, 11, '#9c835c');
      b.rect(5, 21, 5, 4, '#b89e74');
      b.rect(6, 26, 3, 2, PALETTE.fireCore);
      break;
    case 'backpackLarge':
      b.rect(2, 17, 9, 15, '#8fa3b0');
      b.rect(3, 18, 7, 5, '#b5cad6');
      b.rect(5, 24, 4, 3, '#f0cf6e');
      break;
    case 'flippers':
      b.polygon([[8, 41], [12, 38], [16, 41]], '#4f7f8c');
      b.polygon([[18, 41], [22, 38], [26, 41]], '#5e96a6');
      break;
    case 'oxygenBottle':
      b.rect(5, 19, 5, 12, '#6ca0b8');
      b.rect(6, 17, 3, 2, PALETTE.ironHi);
      b.rect(5, 24, 5, 2, PALETTE.fireCore);
      break;
    case 'ziplineTool':
      b.ellipse(25, 26, 2.8, 2.8, '#8ea3b0');
      b.rect(24, 28, 2, 4, PALETTE.woodMid);
      break;
    default:
      return null;
  }
  b.outline(PALETTE.ink, 1);
  return b;
}

const equipOverlayTexCache = new Map<ItemId, THREE.CanvasTexture>();

export function getEquipmentOverlayTexture(itemId: ItemId): THREE.CanvasTexture | null {
  const cached = equipOverlayTexCache.get(itemId);
  if (cached) return cached;
  const buf = renderEquipmentOverlayBuffer(itemId);
  if (!buf) return null;
  const tex = buf.toTexture();
  equipOverlayTexCache.set(itemId, tex);
  return tex;
}

export function disposeCharacterSpriteCache(): void {
  for (const s of extraCharCache.values()) {
    s.idle[0].dispose();
    s.idle[1].dispose();
    s.walk[0].dispose();
    s.walk[1].dispose();
    s.woundedIdle[0].dispose();
    s.woundedIdle[1].dispose();
    s.woundedWalk[0].dispose();
    s.woundedWalk[1].dispose();
    s.criticalIdle[0].dispose();
    s.criticalIdle[1].dispose();
    s.criticalWalk[0].dispose();
    s.criticalWalk[1].dispose();
    s.swimIdle[0].dispose();
    s.swimIdle[1].dispose();
    s.swimMove[0].dispose();
    s.swimMove[1].dispose();
    s.woundedSwimIdle[0].dispose();
    s.woundedSwimIdle[1].dispose();
    s.woundedSwimMove[0].dispose();
    s.woundedSwimMove[1].dispose();
    s.criticalSwimIdle[0].dispose();
    s.criticalSwimIdle[1].dispose();
    s.criticalSwimMove[0].dispose();
    s.criticalSwimMove[1].dispose();
    s.diveIdle[0].dispose();
    s.diveIdle[1].dispose();
    s.diveMove[0].dispose();
    s.diveMove[1].dispose();
    s.downed.dispose();
    s.flash.dispose();
  }
  extraCharCache.clear();
  for (const t of equipOverlayTexCache.values()) t.dispose();
  equipOverlayTexCache.clear();
}
