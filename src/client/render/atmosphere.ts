import type { GameSnapshot, PlayerState } from '../../shared/types';

/**
 * Paper-cutout 2D atmospheric overlay rendered cleanly over the WebGL canvas:
 * - Skips full-screen clear/redraw completely during clear daytime (zero idle compositor cost!)
 * - Supports low-spec rain density scaling
 */
export class AtmosphereOverlay {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private drops: Array<{ x: number; y: number; len: number; spd: number }> = [];
  private canvasDirty = false;
  private lowSpec = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'atmosphere-overlay';
    this.canvas.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;';
    document.body.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    for (let i = 0; i < 64; i++) {
      this.drops.push({
        x: Math.random(),
        y: Math.random(),
        len: 14 + Math.random() * 14,
        spd: 1.2 + Math.random() * 0.9,
      });
    }
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  setLowSpec(enabled: boolean): void {
    this.lowSpec = enabled;
  }

  private resize = (): void => {
    const scale = this.lowSpec ? 0.65 : 1;
    const w = Math.max(1, Math.round(window.innerWidth * scale));
    const h = Math.max(1, Math.round(window.innerHeight * scale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.canvasDirty = false;
    }
  };

  render(snap: GameSnapshot, me: PlayerState | undefined, dt: number): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const hasDive = Boolean(me?.diving);
    const hasRain = snap.clock.rainIntensity > 0.05;
    const hasFog = snap.clock.fogIntensity > 0.05;

    // Fast path: clear daytime with no weather/dive -> skip full-screen 2D canvas repaint completely!
    if (!hasDive && !hasRain && !hasFog) {
      if (this.canvasDirty) {
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.canvasDirty = false;
      }
      return;
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);
    this.canvasDirty = true;

    // 1. Underwater: depth scatter + pixel-hard caustic stripes (no screen-center dirty radial blob!)
    if (hasDive) {
      const depth = Math.max(0, Math.min(1, 1 - (me?.oxygen ?? 0) / Math.max(1, me?.maxOxygen ?? 100)));
      ctx.fillStyle = `rgba(14, 64, 78, ${(0.22 + depth * 0.16).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      // Horizontal depth bands (hard stepped scatter, no blur)
      const bands = this.lowSpec ? 5 : 8;
      for (let b = 0; b < bands; b++) {
        const u = (b + 1) / bands;
        ctx.fillStyle = `rgba(10, 42, 56, ${(0.06 + u * (0.12 + depth * 0.1)).toFixed(3)})`;
        ctx.fillRect(0, Math.floor(h * (1 - u * 0.55)), w, Math.ceil(h * 0.14));
      }
      // Deterministic caustic stripes drifting with time
      const t = snap.time;
      const stripeW = this.lowSpec ? 14 : 10;
      ctx.save();
      for (let x = -40, i = 0; x < w + 40; x += stripeW, i++) {
        const wave = Math.sin(x * 0.035 + t * 1.15) + Math.sin(x * 0.017 - t * 0.7);
        const alpha = 0.05 + Math.max(0, wave) * 0.075;
        const offset = Math.round(Math.sin(t * 0.9 + i * 0.7) * 10);
        ctx.fillStyle = `rgba(150, 226, 224, ${alpha.toFixed(3)})`;
        ctx.fillRect(x + offset, Math.floor(h * 0.12 + Math.sin(i * 1.3) * 12), 3, Math.floor(h * 0.78));
      }
      ctx.restore();
    }

    // 2. Rain streaks (half count in low-spec mode)
    if (hasRain) {
      const count = this.lowSpec ? 28 : this.drops.length;
      ctx.strokeStyle = `rgba(182, 206, 214, ${(snap.clock.rainIntensity * 0.38).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const d = this.drops[i];
        d.y += d.spd * dt;
        d.x -= 0.12 * dt;
        if (d.y > 1.05) { d.y = -0.05; d.x = Math.random() * 1.1; }
        if (d.x < -0.05) d.x = 1.05;
        const px = d.x * w;
        const py = d.y * h;
        ctx.moveTo(px, py);
        ctx.lineTo(px - 4, py + d.len);
      }
      ctx.stroke();
    }

    // 3. Sea fog: stepped pixel veil bands (no blurred center gradient)
    if (hasFog) {
      const fog = snap.clock.fogIntensity * 0.18;
      ctx.fillStyle = `rgba(182, 198, 202, ${fog.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      const bands = this.lowSpec ? 4 : 7;
      const drift = Math.sin(snap.time * 0.35) * 0.04;
      for (let b = 0; b < bands; b++) {
        const y = Math.floor(((b / bands + drift) % 1) * h);
        ctx.fillStyle = `rgba(206, 216, 214, ${(fog * 0.55).toFixed(3)})`;
        ctx.fillRect(0, y, w, Math.max(2, Math.floor(h * 0.025)));
      }
    }
  }

  dispose(): void {
    window.removeEventListener('resize', this.resize);
    this.canvas.remove();
  }
}
