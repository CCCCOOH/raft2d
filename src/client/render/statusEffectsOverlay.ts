import { evaluatePlayerStatus, type StatusEdgeIntensities } from '../../shared/systems/statusEffects.js';
import type { GameSnapshot, PlayerState } from '../../shared/types.js';

const EPS = 0.004;

interface SmoothedEdges {
  hpLow: number;
  thirstLow: number;
  hungerLow: number;
  oxygenLow: number;
  downed: number;
  hitFlash: number;
}

/** Deterministic pixel bubble seed along the left/right edges for low-oxygen urgency. */
const OXYGEN_BUBBLES: ReadonlyArray<{ side: -1 | 1; inset: number; phase: number; speed: number; size: number }> = [
  { side: -1, inset: 0.024, phase: 0.08, speed: 0.28, size: 5 },
  { side: -1, inset: 0.056, phase: 0.42, speed: 0.21, size: 4 },
  { side: -1, inset: 0.036, phase: 0.74, speed: 0.34, size: 6 },
  { side: -1, inset: 0.072, phase: 0.22, speed: 0.19, size: 3 },
  { side: -1, inset: 0.018, phase: 0.58, speed: 0.26, size: 4 },
  { side: 1, inset: 0.028, phase: 0.16, speed: 0.27, size: 5 },
  { side: 1, inset: 0.062, phase: 0.51, speed: 0.22, size: 4 },
  { side: 1, inset: 0.034, phase: 0.85, speed: 0.33, size: 6 },
  { side: 1, inset: 0.076, phase: 0.31, speed: 0.2, size: 3 },
  { side: 1, inset: 0.02, phase: 0.67, speed: 0.25, size: 4 },
];

/** Pure helper so heartbeat double-beat pulse curve can be unit-tested. */
export function sampleHeartbeatPulse(timeSec: number, severity: number, reducedMotion = false): number {
  if (reducedMotion) return 0.65;
  const freq = 0.95 + Math.max(0, Math.min(1, severity)) * 0.85;
  const phase = (timeSec * freq) % 1;
  const beat1 = Math.exp(-Math.pow((phase - 0.14) / 0.065, 2));
  const beat2 = Math.exp(-Math.pow((phase - 0.31) / 0.08, 2)) * 0.62;
  return 0.42 + (beat1 + beat2) * 0.58;
}

/** Pure helper for exponential smoothing toward target edge intensities. */
export function stepStatusEdges(
  current: SmoothedEdges,
  target: StatusEdgeIntensities,
  dt: number
): SmoothedEdges {
  const safeDt = Math.max(0, Math.min(0.25, dt));
  const riseRate = 1 - Math.exp(-safeDt * 7.5);
  const fallRate = 1 - Math.exp(-safeDt * 4.5);
  const blend = (cur: number, dst: number): number => {
    const k = dst > cur ? riseRate : fallRate;
    const next = cur + (dst - cur) * k;
    return next < EPS && dst === 0 ? 0 : next;
  };
  return {
    hpLow: blend(current.hpLow, target.hpLow),
    thirstLow: blend(current.thirstLow, target.thirstLow),
    hungerLow: blend(current.hungerLow, target.hungerLow),
    oxygenLow: blend(current.oxygenLow, target.oxygenLow),
    downed: blend(current.downed, target.downed),
    // Hit flash stays crisp and immediate with zero lag.
    hitFlash: target.hitFlash > EPS ? target.hitFlash : 0,
  };
}

/**
 * Full-screen procedural peripheral status vignette overlay:
 * - Drawn on a dedicated 2D canvas beneath #ui-root (z-index 10) so HUD stays crisp & clickable
 * - Distinct Don't Starve x Raft visual language for HP, hit flash, thirst, hunger, oxygen & downed
 * - Zero idle redraw cost when all status intensities are 0
 */
export class StatusEffectsOverlay {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private canvasDirty = false;
  private lowSpec = false;
  private reducedMotion = false;
  private motionQuery: MediaQueryList | null = null;
  private smoothed: SmoothedEdges = {
    hpLow: 0,
    thirstLow: 0,
    hungerLow: 0,
    oxygenLow: 0,
    downed: 0,
    hitFlash: 0,
  };

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'status-effects-overlay';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:10;';
    document.body.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    if (typeof window.matchMedia === 'function') {
      this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = this.motionQuery.matches;
      this.motionQuery.addEventListener?.('change', this.onMotionChange);
    }
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  private onMotionChange = (ev: MediaQueryListEvent): void => {
    this.reducedMotion = ev.matches;
  };

  setLowSpec(enabled: boolean): void {
    this.lowSpec = enabled;
    this.resize();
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

    const active = snap.phase === 'playing' && Boolean(me);
    const target: StatusEdgeIntensities = active && me
      ? evaluatePlayerStatus(me, snap.difficulty).edges
      : {
          hpLow: 0,
          hitFlash: 0,
          thirstLow: 0,
          hungerLow: 0,
          oxygenLow: 0,
          downed: 0,
          draining: false,
        };

    if (!active) {
      this.smoothed = { hpLow: 0, thirstLow: 0, hungerLow: 0, oxygenLow: 0, downed: 0, hitFlash: 0 };
    } else {
      this.smoothed = stepStatusEdges(this.smoothed, target, dt);
    }

    const s = this.smoothed;
    const hasAny =
      s.hpLow > EPS ||
      s.thirstLow > EPS ||
      s.hungerLow > EPS ||
      s.oxygenLow > EPS ||
      s.downed > EPS ||
      s.hitFlash > EPS;

    if (!hasAny) {
      if (this.canvasDirty) {
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.canvasDirty = false;
      }
      return;
    }

    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.hypot(cx, cy);
    const px = this.lowSpec ? 2 : 3;
    const t = snap.time || performance.now() / 1000;

    ctx.clearRect(0, 0, w, h);
    this.canvasDirty = true;

    // 1. Hunger: hollow muted burnt-ochre / dark-umber inward shadow + slow growl pulse
    if (s.hungerLow > EPS) {
      const pulse = this.reducedMotion ? 0.72 : 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(t * 2.1));
      const a = Math.min(0.62, s.hungerLow * (0.28 + s.hungerLow * 0.28) * pulse);
      const innerR = maxR * (0.58 - s.hungerLow * 0.14);
      const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, maxR);
      grad.addColorStop(0, 'rgba(92, 58, 22, 0)');
      grad.addColorStop(0.66, `rgba(118, 76, 30, ${(a * 0.42).toFixed(3)})`);
      grad.addColorStop(1, `rgba(62, 36, 14, ${a.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Hand-inked pixel hatch ticks along the left/right edges when hunger is low
      const tickCount = this.lowSpec ? 4 : 7;
      const tickAlpha = Math.min(0.55, s.hungerLow * 0.55);
      ctx.fillStyle = `rgba(42, 26, 12, ${tickAlpha.toFixed(3)})`;
      for (let i = 0; i < tickCount; i++) {
        const y = Math.round(h * (0.16 + (i / Math.max(1, tickCount - 1)) * 0.68));
        const len = Math.round((10 + s.hungerLow * 26 + ((i * 17) % 11)) * (this.lowSpec ? 0.7 : 1));
        ctx.fillRect(0, y, len, px);
        ctx.fillRect(w - len, y + ((i % 2) * px), len, px);
      }
    }

    // 2. Thirst: parched dry salt-amber / ivory-ochre rim haze + cracked pixel notches
    if (s.thirstLow > EPS) {
      const pulse = this.reducedMotion ? 0.76 : 0.68 + 0.32 * (0.5 + 0.5 * Math.sin(t * 2.6 + 1.1));
      const a = Math.min(0.66, s.thirstLow * (0.3 + s.thirstLow * 0.3) * pulse);
      const innerR = maxR * (0.56 - s.thirstLow * 0.14);
      const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, maxR);
      grad.addColorStop(0, 'rgba(214, 190, 134, 0)');
      grad.addColorStop(0.62, `rgba(198, 166, 98, ${(a * 0.38).toFixed(3)})`);
      grad.addColorStop(0.88, `rgba(176, 138, 78, ${(a * 0.74).toFixed(3)})`);
      grad.addColorStop(1, `rgba(218, 200, 152, ${(a * 0.88).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Stepped dry salt-crust / crack corner notches framing top & bottom edges
      const crackAlpha = Math.min(0.62, s.thirstLow * 0.62);
      const reach = Math.round((18 + s.thirstLow * 52) * (this.lowSpec ? 0.65 : 1));
      this.drawParchedCornerCracks(ctx, w, h, reach, px, crackAlpha);
    }

    // 3. Low Oxygen: deep abyssal teal-blue constriction + rising pixel bubbles
    if (s.oxygenLow > EPS) {
      const pulse = this.reducedMotion ? 0.78 : 0.64 + 0.36 * (0.5 + 0.5 * Math.sin(t * (3.2 + s.oxygenLow * 3.0)));
      const a = Math.min(0.78, s.oxygenLow * (0.34 + s.oxygenLow * 0.38) * pulse);
      const innerR = maxR * (0.52 - s.oxygenLow * 0.18);
      const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, maxR);
      grad.addColorStop(0, 'rgba(10, 42, 56, 0)');
      grad.addColorStop(0.6, `rgba(16, 72, 90, ${(a * 0.42).toFixed(3)})`);
      grad.addColorStop(1, `rgba(6, 26, 38, ${a.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Rising procedural pixel bubbles along left & right outer rims
      const count = this.lowSpec ? 6 : OXYGEN_BUBBLES.length;
      for (let i = 0; i < count; i++) {
        const b = OXYGEN_BUBBLES[i];
        const yFrac = 1 - ((t * b.speed + b.phase) % 1);
        const bx = Math.round(b.side < 0 ? w * b.inset : w * (1 - b.inset));
        const by = Math.round(h * (0.08 + yFrac * 0.84));
        const sz = Math.max(2, Math.round(b.size * (this.lowSpec ? 0.75 : 1)));
        const ba = Math.min(0.68, s.oxygenLow * (0.45 + 0.3 * Math.sin(yFrac * Math.PI)));
        ctx.fillStyle = `rgba(154, 224, 238, ${ba.toFixed(3)})`;
        ctx.fillRect(bx, by, sz, sz);
        ctx.fillStyle = `rgba(218, 246, 250, ${(ba * 0.75).toFixed(3)})`;
        ctx.fillRect(bx, by, Math.max(1, Math.floor(sz * 0.5)), Math.max(1, Math.floor(sz * 0.5)));
      }
    }

    // 4. Low HP: crimson radial vignette + double-beat heartbeat + inked danger corners
    if (s.hpLow > EPS) {
      const beat = sampleHeartbeatPulse(t, s.hpLow, this.reducedMotion);
      const a = Math.min(0.76, s.hpLow * (0.34 + s.hpLow * 0.4) * beat);
      const innerR = maxR * (0.54 - s.hpLow * 0.16);
      const grad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, maxR);
      grad.addColorStop(0, 'rgba(180, 36, 28, 0)');
      grad.addColorStop(0.58, `rgba(176, 40, 30, ${(a * 0.36).toFixed(3)})`);
      grad.addColorStop(0.86, `rgba(156, 28, 22, ${(a * 0.76).toFixed(3)})`);
      grad.addColorStop(1, `rgba(92, 14, 12, ${a.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      if (s.hpLow > 0.35) {
        const notchAlpha = Math.min(0.72, (s.hpLow - 0.3) * 0.95 * beat);
        const reach = Math.round((16 + s.hpLow * 42) * (this.lowSpec ? 0.65 : 1));
        this.drawInkDangerCorners(ctx, w, h, reach, px, notchAlpha);
      }
    }

    // 5. Instant Hit Flash: sharp scarlet edge impact burst
    if (s.hitFlash > EPS) {
      const a = Math.min(0.68, s.hitFlash * 0.62);
      const grad = ctx.createRadialGradient(cx, cy, maxR * 0.34, cx, cy, maxR);
      grad.addColorStop(0, 'rgba(220, 60, 48, 0)');
      grad.addColorStop(0.68, `rgba(216, 56, 44, ${(a * 0.48).toFixed(3)})`);
      grad.addColorStop(1, `rgba(184, 30, 22, ${a.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // 6. Downed: desaturated dark charcoal-crimson closing frame
    if (s.downed > EPS) {
      const pulse = this.reducedMotion ? 0.85 : 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(t * 1.4));
      const a = Math.min(0.82, s.downed * 0.76 * pulse);
      const grad = ctx.createRadialGradient(cx, cy, maxR * 0.32, cx, cy, maxR);
      grad.addColorStop(0, 'rgba(26, 12, 12, 0)');
      grad.addColorStop(0.58, `rgba(38, 12, 12, ${(a * 0.45).toFixed(3)})`);
      grad.addColorStop(1, `rgba(18, 6, 6, ${a.toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
  }

  /** Crisp stepped pixel notches in all four corners for critical low-HP warning. */
  private drawInkDangerCorners(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    reach: number,
    px: number,
    alpha: number
  ): void {
    const color = `rgba(168, 30, 22, ${alpha.toFixed(3)})`;
    const ink = `rgba(21, 18, 16, ${(alpha * 0.65).toFixed(3)})`;
    const steps = 4;
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        const ox = sx < 0 ? 0 : w;
        const oy = sy < 0 ? 0 : h;
        for (let i = 0; i < steps; i++) {
          const frac = 1 - i / steps;
          const bw = Math.max(px * 2, Math.round(reach * frac));
          const bh = Math.max(px, Math.round(px * (1.2 + (steps - i) * 0.45)));
          const x = sx < 0 ? ox : ox - bw;
          const y = sy < 0 ? oy + i * bh : oy - (i + 1) * bh;
          ctx.fillStyle = ink;
          ctx.fillRect(x, y, bw, bh);
          ctx.fillStyle = color;
          ctx.fillRect(x + (sx < 0 ? 0 : 1), y + (sy < 0 ? 0 : 1), Math.max(1, bw - 1), Math.max(1, bh - 1));
        }
      }
    }
  }

  /** Crisp stepped salt-dry pixel crack veins from the four corners for low-thirst warning. */
  private drawParchedCornerCracks(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    reach: number,
    px: number,
    alpha: number
  ): void {
    ctx.fillStyle = `rgba(232, 214, 170, ${(alpha * 0.85).toFixed(3)})`;
    const shadow = `rgba(92, 66, 36, ${(alpha * 0.55).toFixed(3)})`;
    const segs = this.lowSpec ? 4 : 6;
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        let x = sx < 0 ? 0 : w - px;
        let y = sy < 0 ? 0 : h - px;
        const step = Math.max(px * 2, Math.round(reach / segs));
        for (let i = 0; i < segs; i++) {
          const dx = -sx * (step + (i % 2 === 0 ? px : 0));
          const dy = -sy * (step - (i % 2 === 1 ? px : 0));
          const lenX = Math.max(px, Math.abs(dx));
          const lenY = Math.max(px, Math.abs(dy));
          const rx = dx < 0 ? x + dx : x;
          const ry = dy < 0 ? y + dy : y;
          // Draw subtle dark shadow under each stepped horizontal/vertical grain segment
          ctx.fillStyle = shadow;
          ctx.fillRect(rx, y + 1, lenX, px);
          ctx.fillRect(x + 1, ry, px, lenY);
          ctx.fillStyle = `rgba(232, 214, 170, ${(alpha * (1 - i / (segs + 1.5))).toFixed(3)})`;
          ctx.fillRect(rx, y, lenX, px);
          ctx.fillRect(x, ry, px, lenY);
          x += dx;
          y += dy;
        }
      }
    }
  }

  dispose(): void {
    window.removeEventListener('resize', this.resize);
    this.motionQuery?.removeEventListener?.('change', this.onMotionChange);
    this.canvas.remove();
  }
}
