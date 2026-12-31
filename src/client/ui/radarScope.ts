import type { GameSnapshot, RadarBlip } from '../../shared/types';

export interface RadarDrawOptions {
  maxRange?: number;
  showLabels?: boolean;
  compact?: boolean;
}

const DEFAULT_RADAR_RANGE = 320;

/**
 * Pure Canvas 2D Raft-style circular scanning radar scope:
 * - Centered on the raft, strictly aligned to raft heading (UP = raft bow / forward -Z)
 * - Outer compass N/E/S/W ring rotates with `-raftHeading`
 * - Green blips = resource islands / abandoned rafts within radar range
 * - Pulsing blue blip = locked 4-digit story target (clamped to rim with arrow if > range)
 * - Displays CRT offline diagnostics when receiver or 2F antennas are not ready
 */
export function drawRadarScope(
  canvas: HTMLCanvasElement,
  snap: GameSnapshot,
  nowSec: number,
  opts: RadarDrawOptions = {}
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const outerR = Math.min(w, h) * 0.46;
  const maxRange = opts.maxRange ?? DEFAULT_RADAR_RANGE;
  const compact = Boolean(opts.compact);
  const showLabels = opts.showLabels ?? !compact;

  ctx.clearRect(0, 0, w, h);

  // 1. Dark phosphor CRT circular backdrop
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.clip();

  const bgGrad = ctx.createRadialGradient(cx, cy, outerR * 0.08, cx, cy, outerR);
  bgGrad.addColorStop(0, snap.nav.receiverReady ? '#14332a' : '#1e1b18');
  bgGrad.addColorStop(1, snap.nav.receiverReady ? '#091814' : '#12100e');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal CRT scanlines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  for (let y = 0; y < h; y += 3) {
    ctx.fillRect(0, y, w, 1);
  }

  // Concentric range rings (1/3, 2/3, 3/3)
  ctx.strokeStyle = snap.nav.receiverReady
    ? 'rgba(104, 214, 152, 0.24)'
    : 'rgba(194, 140, 108, 0.2)';
  ctx.lineWidth = 1;
  for (const frac of [0.33, 0.66, 0.98]) {
    ctx.beginPath();
    ctx.arc(cx, cy, outerR * frac, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Crosshair axes
  ctx.beginPath();
  ctx.moveTo(cx - outerR, cy);
  ctx.lineTo(cx + outerR, cy);
  ctx.moveTo(cx, cy - outerR);
  ctx.lineTo(cx, cy + outerR);
  ctx.stroke();

  if (!snap.nav.receiverReady) {
    // Offline static & clear diagnostic text
    ctx.fillStyle = 'rgba(224, 139, 108, 0.9)';
    ctx.font = `bold ${compact ? 10 : 12}px monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NO SIGNAL', cx, cy - (compact ? 7 : 10));
    ctx.fillStyle = 'rgba(232, 224, 204, 0.78)';
    ctx.font = `${compact ? 9 : 11}px sans-serif`;
    const msg = snap.nav.receiverError || '未就绪';
    ctx.fillText(msg.slice(0, 18), cx, cy + (compact ? 8 : 12));
    ctx.restore();
    drawBezelAndCompass(ctx, cx, cy, outerR, snap.nav.raftHeading, compact, false);
    return;
  }

  // 2. Rotating phosphor sweep wedge
  const sweepAng = (nowSec * 1.35) % (Math.PI * 2) - Math.PI / 2;
  const trailSteps = 10;
  for (let i = 0; i < trailSteps; i++) {
    const a0 = sweepAng - (i + 1) * 0.055;
    const a1 = sweepAng - i * 0.055;
    const alpha = (1 - i / trailSteps) * 0.14;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, outerR, a0, a1);
    ctx.closePath();
    ctx.fillStyle = `rgba(98, 232, 154, ${alpha.toFixed(3)})`;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(sweepAng) * outerR, cy + Math.sin(sweepAng) * outerR);
  ctx.strokeStyle = 'rgba(132, 252, 182, 0.75)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 3. Wind direction faint needle at center
  const relWind = snap.nav.windAngle - snap.nav.raftHeading;
  const wx = Math.cos(relWind) * (outerR * 0.24);
  const wz = Math.sin(relWind) * (outerR * 0.24);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + wx, cy + wz);
  ctx.strokeStyle = 'rgba(216, 224, 188, 0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // 4. Blips (green = resource islands, cyan = other story islands, blue = locked target frequency)
  const blips: RadarBlip[] = snap.radarBlips;
  const pulse = 0.5 + 0.5 * Math.sin(nowSec * 5.2);
  for (let i = 0; i < blips.length; i++) {
    const b = blips[i];
    const clampedDist = Math.min(b.dist, maxRange);
    const outOfRange = b.dist > maxRange;
    const ratio = (clampedDist / maxRange) * (outerR * 0.88);
    const len = Math.hypot(b.dx, b.dz) || 1;
    // Raft-local: +dx = starboard (right), +dz = stern (down), -dz = bow (up)
    const bx = cx + (b.dx / len) * ratio;
    const by = cy + (b.dz / len) * ratio;

    if (b.isTarget) {
      // Blue pulsing target beacon
      ctx.beginPath();
      ctx.arc(bx, by, (compact ? 4.8 : 6.5) + pulse * 3.0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(92, 206, 255, ${(0.75 - pulse * 0.45).toFixed(2)})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(bx, by, compact ? 3.4 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#5cd0ff';
      ctx.fill();

      // Target reticle brackets
      const br = compact ? 5.5 : 7.5;
      ctx.strokeStyle = '#bceeff';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(bx - br, by - br, br * 2, br * 2);

      if (showLabels) {
        ctx.fillStyle = '#bceeff';
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = bx > cx ? 'right' : 'left';
        ctx.textBaseline = 'bottom';
        const tag = `${b.dist}m${outOfRange ? ' 越界' : ''}`;
        ctx.fillText(tag, bx + (bx > cx ? -9 : 9), by - 4);
      }
    } else if (b.isStory) {
      // Other story island in range (cyan-green diamond)
      ctx.fillStyle = '#62e0cc';
      ctx.beginPath();
      const s = compact ? 3.2 : 4.2;
      ctx.moveTo(bx, by - s);
      ctx.lineTo(bx + s, by);
      ctx.lineTo(bx, by + s);
      ctx.lineTo(bx - s, by);
      ctx.closePath();
      ctx.fill();
    } else {
      // Resource island / abandoned raft (classic Raft green blip)
      ctx.beginPath();
      ctx.arc(bx, by, compact ? 2.6 : 3.4, 0, Math.PI * 2);
      ctx.fillStyle = '#74f08e';
      ctx.fill();
      if (showLabels && b.dist < 220) {
        ctx.fillStyle = 'rgba(155, 240, 174, 0.82)';
        ctx.font = '9px monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${b.dist}m`, bx + 5, by);
      }
    }
  }

  // 5. Center Raft Bow Chevron (always points straight UP = raft forward heading)
  ctx.fillStyle = '#f2e8cf';
  ctx.beginPath();
  const cs = compact ? 4.5 : 5.5;
  ctx.moveTo(cx, cy - cs * 1.25);
  ctx.lineTo(cx + cs * 0.9, cy + cs * 0.85);
  ctx.lineTo(cx, cy + cs * 0.35);
  ctx.lineTo(cx - cs * 0.9, cy + cs * 0.85);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // 6. Ink bezel + heading-aligned compass ring
  drawBezelAndCompass(ctx, cx, cy, outerR, snap.nav.raftHeading, compact, true);
}

function drawBezelAndCompass(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  raftHeading: number,
  compact: boolean,
  ready: boolean
): void {
  // Bezel border
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.strokeStyle = '#151210';
  ctx.lineWidth = compact ? 3 : 4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, outerR - 2, 0, Math.PI * 2);
  ctx.strokeStyle = ready ? 'rgba(116, 224, 160, 0.45)' : 'rgba(176, 128, 96, 0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Cardinal directions rotated by -raftHeading (0 heading = North at top)
  const cardinals: Array<{ lbl: string; ang: number; color: string }> = [
    { lbl: 'N', ang: -Math.PI / 2 - raftHeading, color: '#f0cf7d' },
    { lbl: 'E', ang: -raftHeading, color: '#9eb8a8' },
    { lbl: 'S', ang: Math.PI / 2 - raftHeading, color: '#9eb8a8' },
    { lbl: 'W', ang: Math.PI - raftHeading, color: '#9eb8a8' },
  ];
  const rLbl = outerR - (compact ? 9 : 11);
  ctx.font = `bold ${compact ? 9 : 11}px monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const c of cardinals) {
    const lx = cx + Math.cos(c.ang) * rLbl;
    const ly = cy + Math.sin(c.ang) * rLbl;
    ctx.fillStyle = c.color;
    ctx.fillText(c.lbl, lx, ly);
  }
}

/**
 * Compact HUD Mini-Radar widget anchored at bottom-right.
 * Strictly hidden until the raft has a powered Receiver + valid 2F Antennas (original Raft rule!).
 */
export class RadarHudWidget {
  private wrap: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private freqEl: HTMLSpanElement;
  private distEl: HTMLSpanElement;
  private visible = false;
  private lastDrawAt = 0;
  private lastMeta = '';

  constructor(onClickOpen: () => void) {
    this.wrap = document.createElement('div');
    this.wrap.id = 'raft-mini-radar';
    this.wrap.className = 'ink-box mini-radar-wrap hidden';
    this.wrap.title = '点击打开雷达控制台 / 切换目标频率';
    this.wrap.addEventListener('click', onClickOpen);

    this.canvas = document.createElement('canvas');
    this.canvas.width = 124;
    this.canvas.height = 124;
    this.canvas.className = 'mini-radar-canvas';

    const footer = document.createElement('div');
    footer.className = 'mini-radar-footer';
    this.freqEl = document.createElement('span');
    this.freqEl.className = 'mini-radar-freq';
    this.distEl = document.createElement('span');
    this.distEl.className = 'mini-radar-dist';
    footer.append(this.freqEl, this.distEl);

    this.wrap.append(this.canvas, footer);
    document.body.appendChild(this.wrap);
  }

  update(snap: GameSnapshot | null, inLobby: boolean): void {
    const show = Boolean(snap && !inLobby && snap.phase === 'playing' && snap.nav.receiverReady);
    if (show !== this.visible) {
      this.visible = show;
      this.wrap.classList.toggle('hidden', !show);
    }
    if (!show || !snap) return;

    const now = performance.now();
    if (now - this.lastDrawAt < 65) return; // ~15fps smooth CRT sweep, tiny CPU footprint
    this.lastDrawAt = now;

    drawRadarScope(this.canvas, snap, now / 1000, { compact: true, showLabels: false });

    const target = snap.radarBlips.find((b) => b.isTarget);
    const meta = `${snap.nav.targetFrequency}|${target ? `${target.dist}m` : '--'}`;
    if (meta !== this.lastMeta) {
      this.lastMeta = meta;
      this.freqEl.textContent = `CH ${snap.nav.targetFrequency}`;
      this.distEl.textContent = target ? `目标 ${target.dist}m` : '扫描中';
    }
  }

  dispose(): void {
    this.wrap.remove();
  }
}
