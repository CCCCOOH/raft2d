import * as THREE from 'three';
import type { EnemyKind, LivestockKind } from '../../shared/types.js';
import type { DamageVisualStage } from '../../shared/systems/healthVisual.js';
import { PALETTE } from '../palette.js';
import { PixelBuffer } from '../pixelArt.js';

export interface LivestockVisualVariant {
  rare: boolean;
  sheared: boolean;
  frame: 0 | 1;
}

export type LivestockDrawer = (b: PixelBuffer, v: LivestockVisualVariant) => void;
export type EnemyDrawer = (b: PixelBuffer, frame: 0 | 1, special: boolean) => void;

export const LIVESTOCK_DRAWERS: Record<LivestockKind, LivestockDrawer> = {
  llama: (b, v) => {
    const coat = v.rare ? '#8ea8bd' : '#e6decb';
    const shade = v.rare ? '#647d91' : '#c2b69e';
    const legShift = v.frame === 0 ? 0 : 2;
    // Legs
    b.rect(10 + legShift, 24, 3, 7, shade);
    b.rect(19 - legShift, 24, 3, 7, shade);
    // Fluffy wool vs slim sheared silhouette
    if (v.sheared) {
      b.ellipse(15, 21, 7, 4.2, shade);
      b.ellipse(15, 20, 6, 3, coat);
    } else {
      b.ellipse(15, 20, 9.5, 6.5, shade);
      b.ellipse(14, 18, 8.5, 5.5, coat);
      b.ellipse(11, 17, 3.5, 3, '#f2ece0');
      b.ellipse(18, 17, 3.5, 3, '#f2ece0');
    }
    // Long graceful neck & head + ears
    b.rect(20, 8, 5, 13, coat);
    b.ellipse(23, 9, 4.5, 3.2, coat);
    b.line(21, 4, 21, 7, shade, 2);
    b.line(24, 4, 24, 7, coat, 2);
    b.set(25, 8, PALETTE.ink);
    b.rect(26, 10, 2, 1, '#a67b6e');
  },
  goat: (b, v) => {
    const coat = v.rare ? '#6e584a' : '#cfc6b6';
    const shade = v.rare ? '#4a3a30' : '#a39988';
    const legShift = v.frame === 0 ? 0 : 2;
    b.rect(10 + legShift, 24, 3, 7, PALETTE.inkSoft);
    b.rect(20 - legShift, 24, 3, 7, PALETTE.inkSoft);
    b.ellipse(16, 20, 8.5, 5.8, shade);
    b.ellipse(15, 19, 7.5, 4.8, coat);
    // Head + curved horns + chin beard
    b.ellipse(24, 14, 4.5, 3.8, coat);
    b.line(22, 10, 19, 6, '#7a7266', 2);
    b.line(25, 10, 23, 6, '#968d7f', 2);
    b.line(25, 18, 25, 22, shade, 2);
    b.set(26, 13, PALETTE.ink);
  },
  clucker: (b, v) => {
    const coat = v.rare ? '#c9804c' : '#ebe4d8';
    const shade = v.rare ? '#96582c' : '#c4baaa';
    const legShift = v.frame === 0 ? 0 : 1;
    // Orange feet
    b.line(14 + legShift, 25, 14 + legShift, 30, '#d48a38', 2);
    b.line(19 - legShift, 25, 19 - legShift, 30, '#d48a38', 2);
    // Tail feathers
    b.polygon([[6, 20], [10, 14], [12, 22]], shade);
    // Plump body & wing
    b.ellipse(16, 21, 7, 5.8, shade);
    b.ellipse(16, 20, 6, 4.8, coat);
    b.ellipse(15, 21, 3.5, 2.5, shade);
    // Head, red comb & beak
    b.ellipse(22, 15, 3.8, 3.5, coat);
    b.rect(20, 10, 4, 3, '#c94c40');
    b.polygon([[25, 14], [29, 15.5], [25, 17]], '#e09a38');
    b.set(23, 14, PALETTE.ink);
  },
};

export const ENEMY_DRAWERS: Record<EnemyKind, EnemyDrawer> = {
  shark: (b, frame) => {
    b.polygon([[3, 21], [9, 15], [9, 26]], PALETTE.sharkDark);
    b.ellipse(19, 20, 12, 6, PALETTE.sharkMid);
    b.ellipse(19, 23, 9, 2.5, PALETTE.sharkBelly);
    b.polygon([[15, 15], [19, 7], [23, 15]], PALETTE.sharkDark);
    b.rect(25, 18, 2, 2, PALETTE.ink);
    if (frame === 1) b.line(25, 22, 30, 22, PALETTE.sharkTooth, 2);
  },
  puffer: (b, frame, inflated) => {
    const r = inflated ? 13 : 8;
    const body = inflated ? '#cfa642' : '#b5a86b';
    const belly = inflated ? '#f0df8a' : '#e0d6b8';
    b.ellipse(18, 20, r, r - 1, body);
    b.ellipse(18, 23, r * 0.72, r * 0.45, belly);
    // Spikes all around (bigger when inflated/detonating!)
    const sp = inflated ? 4 : 2;
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2 + frame * 0.2;
      const sx = 18 + Math.cos(ang) * r;
      const sy = 20 + Math.sin(ang) * (r - 1);
      b.line(sx, sy, sx + Math.cos(ang) * sp, sy + Math.sin(ang) * sp, inflated ? '#a3d149' : '#6e653a', 2);
    }
    b.ellipse(22, 17, 2.5, 2.5, PALETTE.paperWhite);
    b.set(23, 17, PALETTE.ink);
  },
  anglerfish: (b, frame) => {
    // Abyssal body + fangs + glowing bioluminescent lantern lure!
    b.polygon([[4, 21], [10, 15], [10, 27]], '#263a4a');
    b.ellipse(18, 21, 10, 8, '#385266');
    b.ellipse(20, 24, 7, 4, '#243542');
    // Glowing fishing stalk & lantern bulb
    b.line(21, 13, 27, 8, '#5c7a8f', 2);
    b.line(27, 8, 30, 13 + frame, '#5c7a8f', 1);
    b.ellipse(30, 14 + frame, 3, 3, '#f0e68c');
    b.set(30, 14 + frame, '#ffffff');
    // Jagged teeth & eye
    b.line(23, 24, 28, 24, PALETTE.paperWhite, 2);
    b.ellipse(22, 18, 2, 2, '#9ee6f0');
  },
  rhinoShark: (b, frame, armorBroken) => {
    // Massive heavy-armored mega shark with giant nose horn!
    b.polygon([[2, 21], [9, 12], [9, 30]], '#344047');
    b.ellipse(18, 21, 13, 9, '#4c5b63');
    b.ellipse(18, 25, 10, 3.5, '#9ea8ad');
    // Armored plating
    b.rect(10, 13, 14, 5, '#6e7e87');
    b.polygon([[15, 13], [19, 5], [24, 13]], '#3b4850');
    // Giant Rhino Horn!
    b.polygon([[27, 17], [35, 12 - frame], [31, 22]], '#d9cfb6');
    // Glowing cracked armor weakpoint when pillars smashed!
    if (armorBroken) {
      b.line(14, 14, 18, 22, '#f0784c', 2);
      b.line(18, 22, 22, 15, '#f0cf6e', 2);
    }
    b.rect(24, 18, 3, 2, PALETTE.danger);
  },
  seagull: (b, frame) => {
    // 2-frame soaring/flapping sea gull
    b.ellipse(18, 20, 7, 4, PALETTE.paperWhite);
    b.ellipse(24, 17, 3.5, 3, PALETTE.paperWhite);
    b.polygon([[27, 16], [32, 17.5], [27, 19]], '#e09a38');
    if (frame === 0) {
      b.polygon([[10, 18], [18, 8], [23, 18]], '#cfd6db');
      b.line(10, 18, 18, 8, PALETTE.inkSoft, 2);
    } else {
      b.polygon([[9, 20], [18, 29], [23, 20]], '#cfd6db');
      b.line(9, 20, 18, 29, PALETTE.inkSoft, 2);
    }
    b.set(25, 16, PALETTE.ink);
  },
  screecher: (b, frame) => {
    // Huge dark raptor clutching a boulder!
    const wy = frame === 0 ? 7 : 22;
    b.polygon([[3, wy], [16, 15], [33, wy], [24, 21], [12, 21]], '#4a3d38');
    b.ellipse(18, 16, 6, 5, '#66544c');
    b.polygon([[23, 14], [28, 16], [23, 18]], '#cfa64c');
    b.set(21, 14, PALETTE.fireCore);
    // Clutched stone boulder underneath talons
    b.ellipse(18, 28, 6.5, 5.5, PALETTE.stoneMid);
    b.ellipse(16, 26, 3.5, 3, PALETTE.stoneLight);
  },
  warthog: (b, frame) => {
    const ls = frame * 2;
    b.rect(10 + ls, 26, 3, 7, '#3d3028');
    b.rect(22 - ls, 26, 3, 7, '#3d3028');
    b.ellipse(17, 21, 10, 7, '#634d40');
    b.ellipse(16, 19, 8, 5, '#7a6050');
    // Spiky crest mane
    b.line(10, 14, 23, 13, '#382a22', 3);
    // Snout & curved tusks
    b.ellipse(26, 21, 4, 3.5, '#7a6050');
    b.line(27, 22, 31, 17, PALETTE.paperWhite, 2);
    b.set(24, 18, PALETTE.fireCore);
  },
  mudhog: (b, frame) => {
    const ls = frame * 2;
    b.rect(10 + ls, 26, 3, 7, '#2e2720');
    b.rect(22 - ls, 26, 3, 7, '#2e2720');
    b.ellipse(17, 21, 11, 7.5, '#4d4134');
    b.ellipse(15, 19, 7, 4.5, '#6e5e4b');
    b.line(9, 13, 24, 12, '#3d5934', 3);
    b.ellipse(27, 21, 4.5, 3.5, '#594c3d');
    b.line(28, 22, 33, 16, PALETTE.paperWhite, 2);
    b.set(25, 18, '#e07a52');
  },
  lurker: (b, frame) => {
    // Hunched chitinous/mechanical stalker with glowing green eyes!
    const ls = frame * 2;
    b.line(12, 24, 8 + ls, 33, '#364042', 2);
    b.line(24, 24, 28 - ls, 33, '#364042', 2);
    b.ellipse(18, 20, 9, 6.5, '#4a5457');
    b.ellipse(17, 17, 7, 4, '#626f73');
    b.ellipse(25, 19, 4.5, 4, '#3c4547');
    // Glowing green eyes
    b.rect(25, 17, 2, 2, '#6be888');
    b.rect(28, 17, 2, 2, '#6be888');
  },
  bear: (b, frame) => {
    const ls = frame * 2;
    b.rect(10 + ls, 26, 4, 8, '#4a3528');
    b.rect(22 - ls, 26, 4, 8, '#4a3528');
    b.ellipse(17, 20, 11, 8.5, '#614636');
    b.ellipse(16, 18, 8.5, 6, '#7a5945');
    b.ellipse(25, 16, 5.5, 5, '#614636');
    b.ellipse(22, 11, 2.5, 2.5, '#4a3528');
    b.ellipse(27, 11, 2.5, 2.5, '#4a3528');
    b.ellipse(28, 18, 2.5, 2, '#9c7b63');
    b.set(26, 15, PALETTE.ink);
  },
  mamaBear: (b, frame, distracted) => {
    const ls = frame * 2;
    b.rect(8 + ls, 26, 5, 8, '#3b281e');
    b.rect(23 - ls, 26, 5, 8, '#3b281e');
    b.ellipse(17, 19, 13, 10, '#52382a');
    b.ellipse(16, 16, 10, 7, '#6e4c3a');
    b.ellipse(26, 15, 6.5, 5.5, '#52382a');
    b.ellipse(23, 9, 3, 3, '#3b281e');
    b.ellipse(29, 9, 3, 3, '#3b281e');
    // Battle scar across snout
    b.line(24, 13, 28, 17, '#c4766b', 1);
    if (distracted) {
      // Eating red berries peacefully!
      b.ellipse(30, 21, 2.5, 2.5, '#c9424b');
      b.ellipse(32, 23, 2.5, 2.5, '#a6323a');
    } else {
      b.set(27, 14, PALETTE.danger);
    }
  },
  butlerBot: (b, frame) => {
    // Monowheel + steel torso + serving tray + sparking electric arm!
    b.ellipse(18, 32, 5, 5, PALETTE.ironDark);
    b.ellipse(18, 32, 2.5, 2.5, PALETTE.ironHi);
    b.rect(12, 13, 12, 16, '#8c9ba6');
    b.rect(13, 14, 10, 4, '#b8c8d4');
    // Glowing red visor eye
    b.rect(14, 15, 8, 3, PALETTE.ink);
    b.rect(16 + frame * 2, 16, 3, 1, '#e0584a');
    // Serving tray left + electric taser right
    b.line(6, 21, 13, 21, PALETTE.ironHi, 2);
    b.line(24, 20, 31, 18, PALETTE.ironHi, 2);
    if (frame === 1) {
      b.line(30, 15, 33, 21, '#82d4f0', 2);
    }
  },
  polarBear: (b, frame) => {
    const ls = frame * 2;
    b.rect(10 + ls, 26, 4, 8, '#b5c2cc');
    b.rect(22 - ls, 26, 4, 8, '#b5c2cc');
    b.ellipse(17, 20, 11.5, 8.5, '#cfd9e0');
    b.ellipse(16, 18, 9, 6.5, '#eef3f7');
    b.ellipse(26, 16, 5.5, 4.8, '#eef3f7');
    b.ellipse(23, 11, 2.5, 2.5, '#cfd9e0');
    b.ellipse(27, 11, 2.5, 2.5, '#cfd9e0');
    b.set(27, 15, PALETTE.ink);
    b.rect(29, 17, 2, 2, PALETTE.ink);
  },
  hyena: (b, frame) => {
    const ls = frame * 2;
    b.rect(10 + ls, 25, 3, 8, '#5c4e3c');
    b.rect(22 - ls, 25, 3, 8, '#5c4e3c');
    b.polygon([[9, 25], [14, 16], [24, 14], [26, 24]], '#7a6850');
    // Spotted coat
    b.set(14, 20, '#3d3326');
    b.set(19, 19, '#3d3326');
    b.set(17, 23, '#3d3326');
    b.ellipse(26, 15, 4.5, 4, '#7a6850');
    b.polygon([[23, 11], [25, 7], [27, 11]], '#5c4e3c');
    b.set(28, 14, PALETTE.fireCore);
  },
  alphaHyena: (b, frame) => {
    const ls = frame * 2;
    b.rect(8 + ls, 25, 4, 9, '#3d3226');
    b.rect(23 - ls, 25, 4, 9, '#3d3226');
    b.polygon([[7, 26], [13, 13], [26, 11], [28, 25]], '#5e4c38');
    // Dark shaggy alpha mane
    b.line(12, 13, 25, 10, '#2e251c', 4);
    b.ellipse(28, 14, 5.5, 4.5, '#5e4c38');
    b.polygon([[25, 9], [27, 4], [30, 9]], '#3d3226');
    b.rect(29, 13, 2, 2, PALETTE.danger);
    b.line(29, 17, 33, 17, PALETTE.paperWhite, 2);
  },
  olof: (b, frame) => {
    // Villain Olof in yellow oilskin raincoat, goggles & bomb satchel!
    const ls = frame * 2;
    b.rect(13 + ls, 26, 4, 8, PALETTE.inkSoft);
    b.rect(19 - ls, 26, 4, 8, PALETTE.inkSoft);
    b.polygon([[10, 27], [13, 14], [23, 14], [26, 27]], '#c99b38');
    b.rect(15, 15, 6, 11, '#a37a24');
    // Hooded head & glowing red goggles
    b.ellipse(18, 11, 5.5, 5.5, '#b88c2e');
    b.rect(14, 10, 8, 3, PALETTE.ironDark);
    b.rect(15, 10, 2, 2, PALETTE.danger);
    b.rect(19, 10, 2, 2, PALETTE.danger);
    // Bomb held in hand
    b.ellipse(28, 19 - frame, 3, 3, PALETTE.ironDark);
    b.set(29, 15 - frame, PALETTE.fireCore);
  },
};

export function renderLivestockBuffer(kind: LivestockKind, v: LivestockVisualVariant): PixelBuffer {
  const b = new PixelBuffer(34, 34);
  LIVESTOCK_DRAWERS[kind](b, v);
  b.weather(7, kind.length * 19 + (v.rare ? 7 : 0));
  b.crosshatch(16);
  b.outline(PALETTE.ink, 1);
  return b;
}

function applyEnemyWounds(b: PixelBuffer, stage: DamageVisualStage): void {
  if (stage < 1) return;
  // Claw / spear gash across the torso
  b.line(13, 16, 20, 24, PALETTE.meatDark, 2);
  b.line(14, 17, 19, 23, PALETTE.meatLight, 1);
  if (stage >= 2) {
    // Second deep wound, exposed red flesh and blood drips
    b.line(22, 15, 26, 22, PALETTE.meatDark, 2);
    b.line(23, 16, 25, 20, PALETTE.danger, 1);
    b.line(17, 25, 17, 29, PALETTE.meatMid, 1);
    b.set(15, 14, PALETTE.paperDim);
    b.set(24, 24, PALETTE.meatLight);
  }
}

export function renderEnemyBuffer(
  kind: EnemyKind,
  frame: 0 | 1 = 0,
  special = false,
  damageStage: DamageVisualStage = 0
): PixelBuffer {
  const b = new PixelBuffer(36, 36);
  ENEMY_DRAWERS[kind](b, frame, special);
  b.weather(8, kind.length * 31 + frame * 11);
  b.crosshatch(16);
  applyEnemyWounds(b, damageStage);
  b.outline(PALETTE.ink, 1);
  return b;
}

const livestockTexCache = new Map<string, THREE.CanvasTexture>();
const enemyTexCache = new Map<string, THREE.CanvasTexture>();

export function getLivestockTexture(kind: LivestockKind, v: LivestockVisualVariant): THREE.CanvasTexture {
  const k = `${kind}|${v.rare ? 1 : 0}|${v.sheared ? 1 : 0}|${v.frame}`;
  const cached = livestockTexCache.get(k);
  if (cached) return cached;
  const tex = renderLivestockBuffer(kind, v).toTexture();
  livestockTexCache.set(k, tex);
  return tex;
}

export function getEnemyTexture(
  kind: EnemyKind,
  frame: 0 | 1 = 0,
  special = false,
  damageStage: DamageVisualStage = 0,
  flash = false
): THREE.CanvasTexture {
  const k = `${kind}|${frame}|${special ? 1 : 0}|${damageStage}|${flash ? 1 : 0}`;
  const cached = enemyTexCache.get(k);
  if (cached) return cached;
  const buf = renderEnemyBuffer(kind, frame, special, damageStage);
  const tex = (flash ? buf.makeFlashCopy() : buf).toTexture();
  enemyTexCache.set(k, tex);
  return tex;
}

export function drawAnimalSprite(kind: LivestockKind, rare = false): THREE.CanvasTexture {
  return getLivestockTexture(kind, { rare, sheared: false, frame: 0 });
}

export function drawEnemySprite(kind: EnemyKind): THREE.CanvasTexture {
  return getEnemyTexture(kind, 0, false);
}

export function disposeCreatureSpriteCache(): void {
  for (const t of livestockTexCache.values()) t.dispose();
  livestockTexCache.clear();
  for (const t of enemyTexCache.values()) t.dispose();
  enemyTexCache.clear();
}
