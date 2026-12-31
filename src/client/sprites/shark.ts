import type { DamageVisualStage } from '../../shared/systems/healthVisual.js';
import { PALETTE } from '../palette.js';
import { PixelBuffer } from '../pixelArt.js';

/**
 * Procedural shark sprites with 3 art-driven damage stages:
 * 0 = healthy, 1 = wounded (notched fin + gashes + blood drops),
 * 2 = critical (ragged torn fin + deep wounds + bloodied foam).
 */
export function renderSharkFinBuffer(stage: DamageVisualStage = 0): PixelBuffer {
  const b = new PixelBuffer(64, 56);
  // Dramatic notched Don't Starve dorsal fin rising out of white foam collar!
  b.polygon(
    [
      [10, 44],
      [18, 34],
      [28, 20],
      [38, 7],
      [41, 12],
      [39, 19],
      [44, 22],
      [41, 29],
      [46, 36],
      [51, 44],
    ],
    PALETTE.sharkDark
  );
  b.polygon(
    [
      [13, 43],
      [22, 30],
      [37, 9],
      [38, 17],
      [36, 30],
      [33, 43],
    ],
    PALETTE.sharkMid
  );
  // Highlight edge & scars
  b.line(16, 40, 36, 10, PALETTE.sharkLight, 2);
  b.line(25, 28, 33, 25, PALETTE.sharkScar, 1);
  b.line(28, 33, 36, 30, PALETTE.sharkScar, 1);
  b.line(21, 35, 27, 34, PALETTE.sharkScar, 1);

  if (stage >= 1) {
    // Bitten notch out of the trailing edge + fresh spear gash
    b.erasePolygon([
      [42, 23],
      [48, 25],
      [41, 28],
    ]);
    b.line(24, 26, 36, 22, PALETTE.meatDark, 2);
    b.line(25, 27, 35, 23, PALETTE.meatLight, 1);
  }
  if (stage >= 2) {
    // Ragged torn tip and a second deep bite chunk
    b.erasePolygon([
      [37, 8],
      [43, 6],
      [44, 16],
      [39, 19],
    ]);
    b.erasePolygon([
      [42, 31],
      [49, 34],
      [44, 38],
    ]);
    b.line(20, 34, 34, 29, PALETTE.meatDark, 2);
    b.line(22, 35, 33, 31, PALETTE.meatLight, 1);
  }

  // Foam collar base splashing around fin
  b.ellipse(30, 45, 22, 4, PALETTE.foamMid);
  b.ellipse(29, 44, 18, 2.5, PALETTE.foamLight);
  b.ellipse(14, 46, 5, 2, PALETTE.foamLight);
  b.ellipse(47, 45, 5, 2, PALETTE.foamLight);
  if (stage >= 1) {
    b.ellipse(37, 44, 5, 1.4, PALETTE.meatMid);
    b.ellipse(35, 44, 2.2, 0.9, PALETTE.meatLight);
  }
  if (stage >= 2) {
    b.ellipse(39, 45, 8, 1.9, PALETTE.meatDark);
    b.ellipse(40, 44, 3.4, 1, PALETTE.danger);
    b.ellipse(28, 46, 3, 1, PALETTE.meatMid);
  }

  b.weather(8, 211);
  b.crosshatch(18);
  b.outline(PALETTE.ink, 2);
  return b;
}

export function renderSharkHeadBuffer(
  snap: boolean,
  stage: DamageVisualStage = 0
): PixelBuffer {
  const b = new PixelBuffer(72, 72);
  const cx = 36;
  const mouthOpen = snap ? 4 : 13;

  // Wide sweeping pectoral fins emerging sideways out of the splash
  b.polygon([[3, 55], [16, 44], [18, 56], [8, 60]], PALETTE.sharkDark);
  b.polygon([[69, 55], [56, 44], [54, 56], [64, 60]], PALETTE.sharkDark);

  // Sharp predatory conical shark head rising from the waves
  b.polygon(
    [
      [14, 62],
      [15, 36],
      [21, 18],
      [36, 4],
      [51, 18],
      [57, 36],
      [58, 62],
    ],
    PALETTE.sharkMid
  );
  // Dark right flank shadow & bright left slate ridge
  b.polygon([[36, 4], [51, 18], [57, 36], [58, 62], [43, 62], [42, 22]], PALETTE.sharkDark);
  b.polygon([[18, 44], [22, 21], [35, 8], [31, 58], [17, 58]], PALETTE.sharkLight);

  // Pale underside belly chin band
  b.polygon([[19, 58], [23, 47], [49, 47], [53, 58]], PALETTE.sharkBelly);

  // Gill slits on cheek
  for (let i = 0; i < 3; i++) {
    b.line(15 + i * 3, 44, 17 + i * 3, 53, PALETTE.ink, 1);
  }
  // Scars
  b.line(23, 18, 31, 21, PALETTE.sharkScar, 1);
  b.line(42, 15, 50, 19, PALETTE.sharkScar, 1);

  // Dark crimson gaping jaw with crisp ink rim (stays outlined even during flash!)
  b.ellipse(cx, 37, 19, mouthOpen + 2, PALETTE.ink);
  b.ellipse(cx, 37, 17, mouthOpen, PALETTE.sharkMawDark);
  b.ellipse(cx, 38, 14, Math.max(2, mouthOpen - 2), PALETTE.sharkMaw);

  // Jagged shark tooth rows
  const teethCount = 6;
  for (let i = 0; i < teethCount; i++) {
    const tx = cx - 14 + i * 5.2;
    b.polygon([[tx, 37 - mouthOpen], [tx + 2.6, 37 - mouthOpen + 7], [tx + 5.2, 37 - mouthOpen]], PALETTE.sharkTooth);
    b.polygon([[tx + 0.8, 37 + mouthOpen], [tx + 3.1, 37 + mouthOpen - 6], [tx + 5.2, 37 + mouthOpen]], PALETTE.sharkTooth);
  }

  // Fierce slit-browed eyes
  b.ellipse(23, 21, 3.4, 3.0, PALETTE.paperWhite);
  b.rect(22.5, 20, 2.2, 2.2, PALETTE.ink);
  b.line(18, 17, 29, 21, PALETTE.ink, 2);

  b.ellipse(49, 21, 3.4, 3.0, PALETTE.paperWhite);
  b.rect(47.5, 20, 2.2, 2.2, PALETTE.ink);
  b.line(54, 17, 43, 21, PALETTE.ink, 2);

  if (stage >= 1) {
    // Fresh spear gash across the snout and a bloody cheek wound
    b.line(44, 26, 55, 33, PALETTE.meatDark, 2);
    b.line(45, 27, 54, 32, PALETTE.meatLight, 1);
    b.line(18, 42, 16, 50, PALETTE.meatDark, 2);
    if (stage >= 2) {
      // Deep forehead wound, second gash and bloodshot eye
      b.line(28, 12, 43, 18, PALETTE.meatDark, 3);
      b.line(29, 13, 42, 18, PALETTE.meatLight, 1);
      b.line(42, 31, 53, 36, PALETTE.meatDark, 2);
      b.line(45, 24, 51, 24, PALETTE.meatLight, 1);
      b.line(21, 46, 23, 55, PALETTE.meatMid, 2);
    }
  }

  // Dramatic splashing foam collar at waterline
  b.ellipse(cx, 62, 31, 5, PALETTE.foamMid);
  b.ellipse(cx - 3, 60, 24, 3, PALETTE.foamLight);
  b.ellipse(9, 57, 5, 3.5, PALETTE.foamLight);
  b.ellipse(63, 56, 5, 3.5, PALETTE.foamLight);
  if (stage >= 1) {
    b.ellipse(51, 61, 6, 1.6, PALETTE.meatMid);
    b.ellipse(53, 60, 2.5, 1, PALETTE.meatLight);
  }
  if (stage >= 2) {
    b.ellipse(49, 61, 10, 2.2, PALETTE.meatDark);
    b.ellipse(52, 60, 4, 1.2, PALETTE.danger);
    b.ellipse(22, 62, 6, 1.5, PALETTE.meatMid);
  }

  b.weather(8, 240);
  b.crosshatch(16);
  b.outline(PALETTE.ink, 2);
  return b;
}
