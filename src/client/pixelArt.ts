import * as THREE from 'three';
import { PALETTE } from './palette.js';

function parseHex(hex: string): [number, number, number, number] {
  const h = hex.startsWith('#') ? hex.slice(1) : hex;
  if (h.length === 3) {
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
      255,
    ];
  }
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255;
  return [r, g, b, a];
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : n | 0;
}

function hash2d(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

/**
 * Pure-code pixel buffer with deterministic weathering, crosshatching,
 * thick hand-inked contours, and hit-flash variant generation.
 */
export class PixelBuffer {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }

  clone(): PixelBuffer {
    const out = new PixelBuffer(this.width, this.height);
    out.data.set(this.data);
    return out;
  }

  private idx(x: number, y: number): number {
    return (y * this.width + x) * 4;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  alphaAt(x: number, y: number): number {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (!this.inBounds(xi, yi)) return 0;
    return this.data[this.idx(xi, yi) + 3];
  }

  setRGBA(x: number, y: number, r: number, g: number, b: number, a = 255): void {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (!this.inBounds(xi, yi)) return;
    const i = this.idx(xi, yi);
    if (a >= 255 || this.data[i + 3] === 0) {
      this.data[i] = clampByte(r);
      this.data[i + 1] = clampByte(g);
      this.data[i + 2] = clampByte(b);
      this.data[i + 3] = clampByte(a);
    } else if (a > 0) {
      const sa = a / 255;
      const da = this.data[i + 3] / 255;
      const oa = sa + da * (1 - sa);
      this.data[i] = clampByte((r * sa + this.data[i] * da * (1 - sa)) / oa);
      this.data[i + 1] = clampByte((g * sa + this.data[i + 1] * da * (1 - sa)) / oa);
      this.data[i + 2] = clampByte((b * sa + this.data[i + 2] * da * (1 - sa)) / oa);
      this.data[i + 3] = clampByte(oa * 255);
    }
  }

  set(x: number, y: number, hex: string, alpha?: number): void {
    const [r, g, b, a] = parseHex(hex);
    this.setRGBA(x, y, r, g, b, alpha ?? a);
  }

  clear(x: number, y: number): void {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (!this.inBounds(xi, yi)) return;
    const i = this.idx(xi, yi);
    this.data[i] = 0;
    this.data[i + 1] = 0;
    this.data[i + 2] = 0;
    this.data[i + 3] = 0;
  }

  rect(x: number, y: number, w: number, h: number, hex: string, alpha?: number): void {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = x0 + Math.round(w);
    const y1 = y0 + Math.round(h);
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        this.set(px, py, hex, alpha);
      }
    }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, hex: string, alpha?: number): void {
    const x0 = Math.floor(cx - rx - 1);
    const x1 = Math.ceil(cx + rx + 1);
    const y0 = Math.floor(cy - ry - 1);
    const y1 = Math.ceil(cy + ry + 1);
    for (let py = y0; py <= y1; py++) {
      for (let px = x0; px <= x1; px++) {
        const dx = (px + 0.5 - cx) / rx;
        const dy = (py + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1.0) {
          this.set(px, py, hex, alpha);
        }
      }
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, hex: string, thickness = 1): void {
    let ax = Math.round(x0);
    let ay = Math.round(y0);
    const bx = Math.round(x1);
    const by = Math.round(y1);
    const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
    const half = (thickness - 1) / 2;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = Math.round(ax + (bx - ax) * t);
      const py = Math.round(ay + (by - ay) * t);
      if (thickness <= 1) {
        this.set(px, py, hex);
      } else {
        for (let oy = Math.floor(-half); oy <= Math.ceil(half); oy++) {
          for (let ox = Math.floor(-half); ox <= Math.ceil(half); ox++) {
            if (ox * ox + oy * oy <= (half + 0.45) * (half + 0.45)) {
              this.set(px + ox, py + oy, hex);
            }
          }
        }
      }
    }
  }

  erasePolygon(points: ReadonlyArray<[number, number]>): void {
    if (points.length < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    for (const [px, py] of points) {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      for (let x = Math.floor(minX); x <= Math.ceil(maxX); x++) {
        const sx = x + 0.5;
        const sy = y + 0.5;
        let inside = false;
        for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
          const [xi, yi] = points[i];
          const [xj, yj] = points[j];
          const intersect =
            yi > sy !== yj > sy && sx < ((xj - xi) * (sy - yi)) / (yj - yi + 1e-6) + xi;
          if (intersect) inside = !inside;
        }
        if (inside) this.clear(x, y);
      }
    }
  }

  polygon(points: ReadonlyArray<[number, number]>, hex: string, alpha?: number): void {
    if (points.length < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    for (const [px, py] of points) {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      for (let x = Math.floor(minX); x <= Math.ceil(maxX); x++) {
        const sx = x + 0.5;
        const sy = y + 0.5;
        let inside = false;
        for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
          const [xi, yi] = points[i];
          const [xj, yj] = points[j];
          const intersect =
            yi > sy !== yj > sy && sx < ((xj - xi) * (sy - yi)) / (yj - yi + 1e-6) + xi;
          if (intersect) inside = !inside;
        }
        if (inside) this.set(x, y, hex, alpha);
      }
    }
  }

  matrix(rows: ReadonlyArray<string>, legend: Record<string, string>, ox = 0, oy = 0): void {
    for (let y = 0; y < rows.length; y++) {
      const row = rows[y];
      for (let x = 0; x < row.length; x++) {
        const ch = row[x];
        if (ch === '.' || ch === ' ') continue;
        const hex = legend[ch];
        if (hex) this.set(ox + x, oy + y, hex);
      }
    }
  }

  /**
   * Adds subtle Don't Starve paper grain & hand-tinted speckling on opaque pixels.
   */
  weather(strength = 10, seed = 42): this {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const i = this.idx(x, y);
        if (this.data[i + 3] < 128) continue;
        const n = (hash2d(x, y, seed) - 0.5) * 2 * strength;
        this.data[i] = clampByte(this.data[i] + n);
        this.data[i + 1] = clampByte(this.data[i + 1] + n * 0.96);
        this.data[i + 2] = clampByte(this.data[i + 2] + n * 0.9);
      }
    }
    return this;
  }

  /**
   * Subtle diagonal crosshatch shading on the lower-right face of solid sprites.
   */
  crosshatch(darken = 22): this {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const i = this.idx(x, y);
        if (this.data[i + 3] < 200) continue;
        // Darken pixels close to lower/right edges with a sketch hatch pattern
        const nearRight = this.alphaAt(x + 2, y) < 128 || this.alphaAt(x + 3, y) < 128;
        const nearBottom = this.alphaAt(x, y + 2) < 128 || this.alphaAt(x, y + 3) < 128;
        if ((nearRight || nearBottom) && (x + y) % 3 === 0) {
          this.data[i] = clampByte(this.data[i] - darken);
          this.data[i + 1] = clampByte(this.data[i + 1] - darken);
          this.data[i + 2] = clampByte(this.data[i + 2] - darken);
        }
      }
    }
    return this;
  }

  /**
   * Adds thick charcoal-ink outline around all opaque pixels (Don't Starve cutout look).
   */
  outline(inkHex: string = PALETTE.ink, thickness = 1, rounded = true): this {
    const [ir, ig, ib] = parseHex(inkHex);
    for (let pass = 0; pass < thickness; pass++) {
      const snap = new Uint8ClampedArray(this.data);
      const isOpaque = (px: number, py: number): boolean => {
        if (!this.inBounds(px, py)) return false;
        return snap[(py * this.width + px) * 4 + 3] > 90;
      };
      for (let y = 0; y < this.height; y++) {
        for (let x = 0; x < this.width; x++) {
          const i = this.idx(x, y);
          if (snap[i + 3] > 90) continue;
          let touch =
            isOpaque(x - 1, y) ||
            isOpaque(x + 1, y) ||
            isOpaque(x, y - 1) ||
            isOpaque(x, y + 1);
          if (!touch && rounded) {
            touch =
              isOpaque(x - 1, y - 1) ||
              isOpaque(x + 1, y - 1) ||
              isOpaque(x - 1, y + 1) ||
              isOpaque(x + 1, y + 1);
          }
          if (touch) {
            this.data[i] = ir;
            this.data[i + 1] = ig;
            this.data[i + 2] = ib;
            this.data[i + 3] = 255;
          }
        }
      }
    }
    return this;
  }

  /**
   * Creates a crisp white-parchment hit-flash copy while preserving dark ink border.
   */
  makeFlashCopy(flashHex: string = PALETTE.flashWhite, inkHex: string = PALETTE.ink): PixelBuffer {
    const out = this.clone();
    const [fr, fg, fb] = parseHex(flashHex);
    const [ir, ig, ib] = parseHex(inkHex);
    for (let i = 0; i < out.data.length; i += 4) {
      if (out.data[i + 3] < 90) continue;
      const dr = Math.abs(out.data[i] - ir);
      const dg = Math.abs(out.data[i + 1] - ig);
      const db = Math.abs(out.data[i + 2] - ib);
      if (dr + dg + db < 28) continue; // keep ink outline dark!
      out.data[i] = fr;
      out.data[i + 1] = fg;
      out.data[i + 2] = fb;
      out.data[i + 3] = 255;
    }
    return out;
  }

  toCanvas(scale = 1): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = this.width * scale;
    c.height = this.height * scale;
    const ctx = c.getContext('2d')!;
    if (scale === 1) {
      const img = new ImageData(new Uint8ClampedArray(this.data), this.width, this.height);
      ctx.putImageData(img, 0, 0);
    } else {
      const tmp = document.createElement('canvas');
      tmp.width = this.width;
      tmp.height = this.height;
      const tctx = tmp.getContext('2d')!;
      tctx.putImageData(new ImageData(new Uint8ClampedArray(this.data), this.width, this.height), 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, c.width, c.height);
    }
    return c;
  }

  toTexture(repeat = false): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(this.toCanvas(1));
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    if (repeat) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
    }
    tex.needsUpdate = true;
    return tex;
  }
}
