import { TILE_SIZE, oceanWorldToLocal, tileToWorld } from '../../shared/constants';
import { getIslandCollider } from '../../shared/systems/collision';
import type { GameSnapshot } from '../../shared/types';
import type { GameRenderer } from '../render';
import type { NetTelemetryReport } from '../telemetry';

/**
 * Pure client-side developer debug overlays:
 * - Tile / world grid
 * - Collision boxes (raft tiles, islands, sharks)
 * - RTT / netcode diagnostics text overlay
 * These never mutate authoritative server state and require no OP permission.
 */
export class DebugOverlay {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private rttEl: HTMLDivElement;
  private gridOn = false;
  private collisionOn = false;
  private rttOn = false;
  private readonly onResize = () => this.resize();

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'raft-debug-overlay-canvas';
    this.canvas.className = 'debug-overlay-canvas hidden';
    this.ctx = this.canvas.getContext('2d')!;
    document.body.appendChild(this.canvas);

    this.rttEl = document.createElement('div');
    this.rttEl.id = 'raft-debug-rtt-overlay';
    this.rttEl.className = 'debug-rtt-overlay hidden';
    document.body.appendChild(this.rttEl);

    window.addEventListener('resize', this.onResize);
    this.resize();
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
    this.canvas.style.width = `${window.innerWidth}px`;
    this.canvas.style.height = `${window.innerHeight}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setGridEnabled(enabled: boolean): void {
    this.gridOn = enabled;
  }

  setCollisionEnabled(enabled: boolean): void {
    this.collisionOn = enabled;
  }

  setRttEnabled(enabled: boolean): void {
    this.rttOn = enabled;
  }

  isGridEnabled(): boolean {
    return this.gridOn;
  }

  isCollisionEnabled(): boolean {
    return this.collisionOn;
  }

  isRttEnabled(): boolean {
    return this.rttOn;
  }

  isAnyEnabled(): boolean {
    return this.gridOn || this.collisionOn || this.rttOn;
  }

  update(
    snap: GameSnapshot | null,
    renderer: GameRenderer,
    pingMs: number | null,
    telemetry?: NetTelemetryReport | null
  ): void {
    if (!this.isAnyEnabled()) {
      if (!this.canvas.classList.contains('hidden')) {
        this.canvas.classList.add('hidden');
        this.ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      }
      this.rttEl.classList.add('hidden');
      return;
    }

    this.canvas.classList.remove('hidden');
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.ctx.clearRect(0, 0, w, h);

    if (snap) {
      if (this.gridOn) this.drawGrid(snap, renderer, w, h);
      if (this.collisionOn) this.drawCollision(snap, renderer);
    }

    if (this.rttOn) {
      this.rttEl.classList.remove('hidden');
      const tel = telemetry;
      this.rttEl.textContent =
        `RTT 调试 · Ping ${pingMs ?? '--'}ms · SeqLag ${tel?.currentSeqLag ?? 0}/${tel?.maxSeqLag ?? 0}\n` +
        `Pullback ${tel?.pullbackCount ?? 0} (硬 ${tel?.hardPullbackCount ?? 0}, 峰 ${tel?.maxPullbackPx ?? 0}px) · 坐标切换 ${tel?.coordSwitchCount ?? 0}\n` +
        `Tick #${snap?.tick ?? '--'} · Day ${snap?.clock.day ?? '--'} · Weather ${snap?.clock.weather ?? '--'}`;
    } else {
      this.rttEl.classList.add('hidden');
    }
  }

  private drawGrid(snap: GameSnapshot, renderer: GameRenderer, w: number, h: number): void {
    const ctx = this.ctx;
    const span = TILE_SIZE * 12;
    const step = TILE_SIZE;
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(126, 224, 178, 0.28)';
    for (let v = -span; v <= span; v += step) {
      const a = renderer.worldToScreen(v, 0.04, -span);
      const b = renderer.worldToScreen(v, 0.04, span);
      if (a.visible && b.visible) {
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
      }
      const c = renderer.worldToScreen(-span, 0.04, v);
      const d = renderer.worldToScreen(span, 0.04, v);
      if (c.visible && d.visible) {
        ctx.beginPath();
        ctx.moveTo(c.sx, c.sy);
        ctx.lineTo(d.sx, d.sy);
        ctx.stroke();
      }
    }
    ctx.restore();
    void snap;
    void w;
    void h;
  }

  private drawCollision(snap: GameSnapshot, renderer: GameRenderer): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineWidth = 1.5;

    // 1. Raft tile collision boxes (1F foundation + 2F elevated)
    const half = TILE_SIZE * 0.5;
    for (const t of snap.tiles) {
      if (t.floor !== 0) continue;
      const wc = tileToWorld(t.gx, t.gz);
      const corners = [
        renderer.worldToScreen(wc.x - half, 0.06, wc.z - half),
        renderer.worldToScreen(wc.x + half, 0.06, wc.z - half),
        renderer.worldToScreen(wc.x + half, 0.06, wc.z + half),
        renderer.worldToScreen(wc.x - half, 0.06, wc.z + half),
      ];
      if (!corners.every((c) => c.visible)) continue;
      ctx.strokeStyle = 'rgba(240, 207, 125, 0.75)';
      ctx.beginPath();
      ctx.moveTo(corners[0].sx, corners[0].sy);
      for (let i = 1; i < corners.length; i++) ctx.lineTo(corners[i].sx, corners[i].sy);
      ctx.closePath();
      ctx.stroke();
    }

    // 2. Island colliders (core walkable land + visual radius) projected into raft-local coords
    for (const isl of snap.islands) {
      const col = getIslandCollider(isl);
      if (!col.active) continue;
      const { lx, lz } = oceanWorldToLocal(
        col.wx,
        col.wz,
        snap.nav.raftX,
        snap.nav.raftZ,
        snap.nav.raftHeading
      );
      this.strokeCircle(renderer, lx, lz, col.coreRadius, 'rgba(239, 111, 98, 0.78)');
      this.strokeCircle(renderer, lx, lz, col.visualRadius, 'rgba(239, 160, 98, 0.42)');
    }

    // 3. Shark bodies
    const sharks = [snap.shark, ...snap.extraSharks];
    for (const s of sharks) {
      if (s.phase === 'dead') continue;
      this.strokeCircle(renderer, s.x, s.z, 0.85, 'rgba(92, 206, 255, 0.9)');
    }

    // 4. Player foot colliders
    for (const p of snap.players) {
      this.strokeCircle(renderer, p.x, p.z, 0.45, 'rgba(126, 224, 178, 0.9)');
    }
    ctx.restore();
  }

  private strokeCircle(
    renderer: GameRenderer,
    cx: number,
    cz: number,
    radius: number,
    color: string
  ): void {
    const ctx = this.ctx;
    const segments = 28;
    ctx.strokeStyle = color;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i <= segments; i++) {
      const ang = (i / segments) * Math.PI * 2;
      const p = renderer.worldToScreen(cx + Math.cos(ang) * radius, 0.08, cz + Math.sin(ang) * radius);
      if (!p.visible) continue;
      if (!started) {
        ctx.moveTo(p.sx, p.sy);
        started = true;
      } else {
        ctx.lineTo(p.sx, p.sy);
      }
    }
    if (started) ctx.stroke();
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.canvas.remove();
    this.rttEl.remove();
  }
}
