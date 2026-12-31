/**
 * Procedural Canvas 2D visual generators for account / lobby chrome.
 * All pixels are drawn programmatically so no external image asset is required.
 */

export type ProceduralSurface = HTMLCanvasElement | OffscreenCanvas;
export type Procedural2DContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const PROCEDURAL_PALETTE = {
  ink: '#120f0c',
  inkSoft: '#2a221b',
  woodDark: '#5c3a20',
  woodMid: '#8a5a34',
  woodLight: '#b98250',
  woodHighlight: '#dfb680',
  rope: '#d8c193',
  seaDeep: '#16303f',
  seaMid: '#234b60',
  seaFoam: '#7fb4c4',
  ember: '#d97a3a',
  cloth: '#c9b18a',
  parchment: '#e8d8b4',
} as const;

export function createProceduralSurface(width: number, height: number): {
  canvas: ProceduralSurface;
  ctx: Procedural2DContext;
} {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d') as Procedural2DContext | null;
    if (!ctx) throw new Error('PROCEDURAL_CANVAS_CONTEXT_UNAVAILABLE');
    return { canvas, ctx };
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('PROCEDURAL_CANVAS_CONTEXT_UNAVAILABLE');
  return { canvas, ctx };
}

export function createProceduralCanvasElement(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

export function mulberry32(seed: number): () => number {
  let t = (seed >>> 0) || 1;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function px(ctx: Procedural2DContext, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}

/** Dark planked wood panel texture aligned with the game's pixel outline style. */
export function drawWoodPanelTexture(
  ctx: Procedural2DContext,
  width: number,
  height: number,
  seed = 20260401
): void {
  const rand = mulberry32(seed);
  const step = 4;
  px(ctx, 0, 0, width, height, PROCEDURAL_PALETTE.woodDark);
  const plankHeight = 16;
  for (let y = 0; y < height; y += plankHeight) {
    px(ctx, 0, y, width, 1, PROCEDURAL_PALETTE.ink);
    px(ctx, 0, y + plankHeight - 1, width, 1, PROCEDURAL_PALETTE.ink);
    for (let x = 0; x < width; x += step) {
      const roll = rand();
      const tone =
        roll > 0.82
          ? PROCEDURAL_PALETTE.woodLight
          : roll > 0.48
            ? PROCEDURAL_PALETTE.woodMid
            : PROCEDURAL_PALETTE.woodDark;
      px(ctx, x, y + 2, step, plankHeight - 4, tone);
      if (roll > 0.94) {
        px(ctx, x, y + 5, step, 2, PROCEDURAL_PALETTE.woodHighlight);
      }
    }
    const seamX = Math.abs(Math.floor(rand() * width));
    for (let i = 0; i < width; i += step) {
      if ((i + seamX) % (width + 1) === 0) {
        px(ctx, i, y + 2, 1, plankHeight - 4, PROCEDURAL_PALETTE.ink);
      }
    }
  }
  const vignette = ctx.createLinearGradient(0, 0, 0, height);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0.18)');
  vignette.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.32)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
}

export function createWoodPanelTextureCanvas(
  width: number,
  height: number,
  seed = 20260401
): HTMLCanvasElement {
  const canvas = createProceduralCanvasElement(width, height);
  const ctx = canvas.getContext('2d');
  if (ctx) drawWoodPanelTexture(ctx, width, height, seed);
  return canvas;
}

/** Pixel-styled sea / horizon backdrop for the account gate. */
export function drawSeaBackdrop(
  ctx: Procedural2DContext,
  width: number,
  height: number,
  seed = 77031
): void {
  const rand = mulberry32(seed);
  const horizon = Math.floor(height * 0.46);
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#1b2b3a');
  sky.addColorStop(0.65, '#355062');
  sky.addColorStop(1, '#7d8b7c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, horizon);
  px(ctx, 0, horizon, width, height - horizon, PROCEDURAL_PALETTE.seaDeep);
  const band = Math.max(2, Math.round(height / 54));
  for (let y = horizon; y < height; y += band) {
    const depth = (y - horizon) / Math.max(1, height - horizon);
    for (let x = 0; x < width; x += band * 3) {
      if (rand() > 0.72 - depth * 0.18) {
        px(
          ctx,
          x,
          y,
          band * (1 + Math.floor(rand() * 3)),
          band,
          depth < 0.35 ? PROCEDURAL_PALETTE.seaMid : PROCEDURAL_PALETTE.woodDark
        );
      }
    }
  }
  const foam = Math.max(2, Math.round(band / 2));
  for (let x = 0; x < width; x += foam * 4) {
    if (rand() > 0.55) px(ctx, x, horizon + 1, foam * 2, foam, PROCEDURAL_PALETTE.seaFoam);
  }
}

/** Inline emblem drawn on a canvas: raft silhhouette over a compass ring. */
export function drawAccountEmblem(
  ctx: Procedural2DContext,
  size: number,
  seed = 0
): void {
  const s = Math.max(16, Math.round(size));
  const unit = s / 16;
  px(ctx, 0, 0, s, s, PROCEDURAL_PALETTE.inkSoft);
  for (let i = 0; i < s; i++) {
    px(ctx, i, 1, 1, 1, PROCEDURAL_PALETTE.woodLight);
    px(ctx, i, s - 2, 1, 1, PROCEDURAL_PALETTE.woodLight);
    px(ctx, 1, i, 1, 1, PROCEDURAL_PALETTE.woodLight);
    px(ctx, s - 2, i, 1, 1, PROCEDURAL_PALETTE.woodLight);
  }
  // Compass ring
  const c = s / 2;
  const r = s * 0.34;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    px(ctx, c + Math.cos(a) * r - unit * 0.4, c + Math.sin(a) * r - unit * 0.4, unit * 0.8, unit * 0.8, PROCEDURAL_PALETTE.rope);
  }
  // Wooden raft logs
  const logW = unit * 5;
  const logH = unit * 1.4;
  for (let i = 0; i < 3; i++) {
    const lx = c - logW / 2;
    const ly = c - logH * 1.5 + i * (logH + unit * 0.4);
    px(ctx, lx, ly, logW, logH, i % 2 === 0 ? PROCEDURAL_PALETTE.woodMid : PROCEDURAL_PALETTE.woodLight);
    px(ctx, lx, ly, logW, 1, PROCEDURAL_PALETTE.ink);
    px(ctx, lx, ly + logH - 1, logW, 1, PROCEDURAL_PALETTE.ink);
  }
  // Mast + sail
  px(ctx, c - unit * 0.3, c - unit * 4.4, unit * 0.7, unit * 4.6, PROCEDURAL_PALETTE.ink);
  const sailX = c + unit * 0.5;
  const sailY = c - unit * 4.2;
  for (let row = 0; row < 8; row++) {
    const rowWidth = Math.max(1, unit * (2.6 - row * 0.3));
    px(
      ctx,
      sailX,
      sailY + row * unit * 0.42,
      rowWidth,
      unit * 0.42,
      row % 2 === 0 ? PROCEDURAL_PALETTE.cloth : PROCEDURAL_PALETTE.parchment
    );
  }
  // Deterministic accent pixels driven by seed
  const rand = mulberry32(seed + 17);
  for (let i = 0; i < 12; i++) {
    const x = Math.floor(rand() * (s - 4)) + 2;
    const y = Math.floor(rand() * (s - 4)) + 2;
    px(ctx, x, y, 1, 1, i % 3 === 0 ? PROCEDURAL_PALETTE.seaFoam : PROCEDURAL_PALETTE.woodHighlight);
  }
}

export function createAccountEmblemCanvas(size = 72, seed = 0): HTMLCanvasElement {
  const canvas = createProceduralCanvasElement(size, size);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    drawAccountEmblem(ctx, size, seed);
  }
  return canvas;
}

/** Tiny pixel avatar used in the account gate profile chip. */
export function createProceduralAvatarCanvas(charIndex: number, size = 36): HTMLCanvasElement {
  const canvas = createProceduralCanvasElement(size, size);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = false;
  const u = Math.max(1, Math.floor(size / 12));
  const palette = [
    { hair: '#3b2a1c', skin: '#e0b58b', shirt: '#8b3f36' },
    { hair: '#1e1a16', skin: '#d6a173', shirt: '#3f5d7a' },
    { hair: '#6b4a24', skin: '#efc9a4', shirt: '#4a6b3f' },
    { hair: '#2c2c34', skin: '#c98f62', shirt: '#7a5a8a' },
  ];
  const p = palette[Math.abs(Math.floor(charIndex)) % palette.length]!;
  px(ctx, 0, 0, size, size, PROCEDURAL_PALETTE.ink);
  px(ctx, u, u, size - 2 * u, size - 2 * u, PROCEDURAL_PALETTE.seaMid);
  px(ctx, u * 3, u * 2, u * 6, u * 3, p.hair);
  px(ctx, u * 4, u * 4, u * 4, u * 4, p.skin);
  px(ctx, u * 4, u * 8, u * 4, u * 2, p.shirt);
  px(ctx, u * 4, u * 5, u, u, PROCEDURAL_PALETTE.ink);
  px(ctx, u * 7, u * 5, u, u, PROCEDURAL_PALETTE.ink);
  return canvas;
}
