import * as THREE from 'three';
import type { ItemId } from '../../shared/types.js';
import { PALETTE } from '../palette.js';
import { PixelBuffer } from '../pixelArt.js';
import type { CharacterSpriteSet } from './core.js';

function drawExtendedSurvivorFrame(
  charIndex: number,
  pose: 'idle0' | 'idle1' | 'walk0' | 'walk1' | 'downed',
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

  // Head
  b.ellipse(17, 13 + bob, 6.2, 6, PALETTE.skin);
  b.ellipse(18, 15 + bob, 5, 3.5, PALETTE.skinShade);

  // Distinct hairstyles for each of the 8 characters!
  const cIdx = charIndex % 8;
  if (cIdx === 4) {
    // Tala: sleek bob + side hairpins
    b.ellipse(17, 9 + bob, 6.8, 4.2, hair);
    b.rect(10, 10 + bob, 3, 8, hair);
    b.rect(21, 10 + bob, 3, 8, hair);
    b.rect(21, 11 + bob, 2, 1, outfit.accent);
  } else if (cIdx === 5) {
    // Johnny: tousled copper hair + headband
    b.ellipse(17, 8 + bob, 7, 4.5, hair);
    b.rect(11, 9 + bob, 12, 2, outfit.accent);
    b.polygon([[13, 5 + bob], [17, 3 + bob], [20, 6 + bob]], hair);
  } else if (cIdx === 6) {
    // Elaine: high ponytail + bangs
    b.ellipse(17, 9 + bob, 6.5, 4, hair);
    b.ellipse(11, 7 + bob, 3, 4.5, hair);
    b.rect(11, 8 + bob, 2, 2, outfit.accent);
  } else if (cIdx === 7) {
    // Shogo: spiky dark arctic hair + scarf collar
    b.polygon([[10, 10 + bob], [13, 4 + bob], [17, 7 + bob], [20, 4 + bob], [24, 10 + bob]], hair);
    b.rect(11, 18 + bob, 12, 4, outfit.accent);
  } else {
    // Classic sailor hair
    b.ellipse(17, 9 + bob, 6.5, 4, hair);
  }

  // Expressive eyes
  b.rect(15, 13 + bob, 2, 2, PALETTE.ink);
  b.rect(20, 13 + bob, 2, 2, PALETTE.ink);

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
  const dn = drawExtendedSurvivorFrame(idx, 'downed');
  const fl = i0.makeFlashCopy();

  const set: CharacterSpriteSet = {
    idle: [i0.toTexture(), i1.toTexture()],
    walk: [w0.toTexture(), w1.toTexture()],
    woundedIdle: [wi0.toTexture(), wi1.toTexture()],
    woundedWalk: [ww0.toTexture(), ww1.toTexture()],
    criticalIdle: [ci0.toTexture(), ci1.toTexture()],
    criticalWalk: [cw0.toTexture(), cw1.toTexture()],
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
    s.downed.dispose();
    s.flash.dispose();
  }
  extraCharCache.clear();
  for (const t of equipOverlayTexCache.values()) t.dispose();
  equipOverlayTexCache.clear();
}
