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

    const tod = snap.clock.timeOfDay;
    let nightAlpha = 0;
    if (tod < 0.2 || tod > 0.85) nightAlpha = 0.42;
    else if (tod < 0.28) nightAlpha = ((0.28 - tod) / 0.08) * 0.42;
    else if (tod > 0.72) nightAlpha = ((tod - 0.72) / 0.13) * 0.42;

    const hasNight = nightAlpha > 0.01;
    const hasDive = Boolean(me?.diving);
    const hasRain = snap.clock.rainIntensity > 0.05;
    const hasFog = snap.clock.fogIntensity > 0.05;

    // Fast path: clear daytime -> skip full-screen 2D canvas repaint completely!
    if (!hasNight && !hasDive && !hasRain && !hasFog) {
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

    // 1. Day/Night gentle dusk/night ink wash
    if (hasNight) {
      ctx.fillStyle = `rgba(14, 22, 32, ${nightAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);

      const hasLight =
        Boolean(me?.equipment.head && (me.equipment.head.itemId === 'headlamp' || me.equipment.head.itemId === 'headlampAdv')) ||
        Boolean(me && me.inventory[me.selectedHotbar]?.itemId === 'torch') ||
        snap.tiles.some((t) => t.station === 'lantern' || t.station === 'fireplace');
      if (hasLight) {
        const g = ctx.createRadialGradient(w * 0.5, h * 0.48, 30, w * 0.5, h * 0.48, Math.min(w, h) * 0.36);
        g.addColorStop(0, 'rgba(240, 200, 120, 0.22)');
        g.addColorStop(1, 'rgba(240, 200, 120, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
    }

    // 2. Underwater diving scattering filter
    if (hasDive) {
      const g = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.65);
      g.addColorStop(0, 'rgba(30, 108, 122, 0.18)');
      g.addColorStop(1, 'rgba(12, 46, 58, 0.48)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    // 3. Rain streaks (half count in low-spec mode)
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

    // 4. Sea fog veil
    if (hasFog) {
      ctx.fillStyle = `rgba(182, 198, 202, ${(snap.clock.fogIntensity * 0.18).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  dispose(): void {
    window.removeEventListener('resize', this.resize);
    this.canvas.remove();
  }
}
