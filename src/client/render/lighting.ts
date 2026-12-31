import { STATION_META, tileToWorld } from '../../shared/constants.js';
import type { GameSnapshot, PlayerState, WorldClockState } from '../../shared/types.js';

export const LIGHT_CAPACITY_NORMAL = 16;
export const LIGHT_CAPACITY_HIGH = 32;
export const LIGHT_CAPACITY_LOW_SPEC = 8;
export const LIGHT_MAX_INTENSITY = 1.35;
export const LIGHTMAP_SCALE_NORMAL = 0.25;
export const LIGHTMAP_SCALE_LOW_SPEC = 0.16;

export interface AmbientSample {
  /** Multiply-blend RGB [0..255]. */
  r: number;
  g: number;
  b: number;
  /** 0 = full neutral daylight, 1 = deep night darkness. */
  darkness: number;
  /** Warm dawn/dusk tint strength 0..1. */
  warmth: number;
  /** Deterministic rain lightning flash 0..1. */
  lightning: number;
}

export interface LightSource {
  id: string;
  kind: 'station' | 'player' | 'transient';
  x: number;
  z: number;
  /** Approximate vertical render height used for screen projection. */
  y: number;
  radius: number;
  intensity: number;
  /** Warm light color: [r,g,b] 0..255. */
  color: [number, number, number];
  seed: number;
  flicker: number;
}

export interface LightCollectOptions {
  capacity?: number;
  lowSpec?: boolean;
  highSpec?: boolean;
  focusX?: number;
  focusZ?: number;
}

export interface ProjectedLight {
  id: string;
  sx: number;
  sy: number;
  radiusPx: number;
  intensity: number;
  color: [number, number, number];
  flicker: number;
  seed: number;
  intensityBoost?: number;
}

export interface ScreenPoint {
  sx: number;
  sy: number;
  visible: boolean;
}

const TOD_KEYS: ReadonlyArray<{
  t: number;
  r: number;
  g: number;
  b: number;
  darkness: number;
  warmth: number;
}> = [
  { t: 0.0, r: 32, g: 48, b: 82, darkness: 0.78, warmth: 0 },
  { t: 0.18, r: 32, g: 48, b: 82, darkness: 0.78, warmth: 0 },
  { t: 0.26, r: 152, g: 118, b: 104, darkness: 0.34, warmth: 0.65 },
  { t: 0.34, r: 255, g: 252, b: 244, darkness: 0, warmth: 0 },
  { t: 0.68, r: 255, g: 246, b: 230, darkness: 0, warmth: 0.12 },
  { t: 0.76, r: 196, g: 132, b: 92, darkness: 0.28, warmth: 0.8 },
  { t: 0.86, r: 42, g: 56, b: 88, darkness: 0.7, warmth: 0 },
  { t: 1.0, r: 32, g: 48, b: 82, darkness: 0.78, warmth: 0 },
];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Deterministic flame breathing / wick flicker noise (seed + time, never frame-random). */
export function deterministicFlicker(seed: number, time: number): number {
  const n =
    Math.sin(time * 3.7 + seed * 1.13) * 0.5 +
    Math.sin(time * 7.1 + seed * 2.37) * 0.3 +
    Math.sin(time * 1.9 + seed * 0.71) * 0.2;
  return clamp(1 + n * 0.075, 0.86, 1.12);
}

/** Deterministic sheet-lightning pulse for stormy nights (never random per frame). */
export function sampleLightning(clock: Pick<WorldClockState, 'rainIntensity' | 'timeOfDay'>, time: number): number {
  if (clock.rainIntensity < 0.55) return 0;
  const phase = time * 0.23;
  const cell = Math.floor(phase);
  const f = phase - cell;
  const hash = Math.abs(Math.sin(cell * 12.9898) * 43758.5453) % 1;
  if (hash < 0.62) return 0;
  // Short double-flick pulse inside a narrow window of each deterministic strike cell
  const pulse = Math.exp(-Math.pow((f - 0.16) * 32, 2)) + Math.exp(-Math.pow((f - 0.24) * 42, 2)) * 0.6;
  return clamp(pulse * clock.rainIntensity, 0, 1);
}

/** Four-key day/night color grading with smooth interpolation and weather attenuation. */
export function sampleAmbient(clock: WorldClockState, time = 0): AmbientSample {
  const tod = ((clock.timeOfDay % 1) + 1) % 1;
  let a = TOD_KEYS[0];
  let b = TOD_KEYS[TOD_KEYS.length - 1];
  for (let i = 0; i < TOD_KEYS.length - 1; i++) {
    if (tod >= TOD_KEYS[i].t && tod <= TOD_KEYS[i + 1].t) {
      a = TOD_KEYS[i];
      b = TOD_KEYS[i + 1];
      break;
    }
  }
  const span = Math.max(0.0001, b.t - a.t);
  const f = clamp((tod - a.t) / span, 0, 1);
  let r = lerp(a.r, b.r, f);
  let g = lerp(a.g, b.g, f);
  let bl = lerp(a.b, b.b, f);
  let darkness = lerp(a.darkness, b.darkness, f);
  const warmth = lerp(a.warmth, b.warmth, f);
  const rainDim = clamp(clock.rainIntensity, 0, 1) * 0.12;
  const fogDim = clamp(clock.fogIntensity, 0, 1) * 0.1;
  const dim = 1 - rainDim - fogDim;
  r *= dim;
  g *= dim;
  bl *= dim;
  darkness = clamp(darkness + rainDim * 0.4 + fogDim * 0.35, 0, 0.88);
  const lightning = sampleLightning(clock, time);
  if (lightning > 0) {
    const flash = lightning * 0.85;
    r = lerp(r, 196, flash);
    g = lerp(g, 214, flash);
    bl = lerp(bl, 246, flash);
    darkness = Math.max(0, darkness - flash * 0.5);
  }
  return {
    r: Math.round(clamp(r, 0, 255)),
    g: Math.round(clamp(g, 0, 255)),
    b: Math.round(clamp(bl, 0, 255)),
    darkness,
    warmth,
    lightning,
  };
}

export function resolveLightCapacity(opts?: Pick<LightCollectOptions, 'capacity' | 'lowSpec' | 'highSpec'>): number {
  if (opts?.capacity !== undefined) {
    return Math.max(1, Math.min(LIGHT_CAPACITY_HIGH, Math.floor(opts.capacity)));
  }
  if (opts?.lowSpec) return LIGHT_CAPACITY_LOW_SPEC;
  if (opts?.highSpec) return LIGHT_CAPACITY_HIGH;
  return LIGHT_CAPACITY_NORMAL;
}

/**
 * Collect all active light sources from SSOT metadata (STATION_META[*].isLight / lightRadius),
 * player torch/headlamp, and transient firework projectiles. Sources are sorted nearest-first
 * to the focus and truncated to the pool capacity.
 */
export function collectLightSources(
  snapshot: GameSnapshot,
  me: PlayerState | undefined,
  opts?: LightCollectOptions
): LightSource[] {
  const capacity = resolveLightCapacity(opts);
  const fx = opts?.focusX ?? me?.x ?? 0;
  const fz = opts?.focusZ ?? me?.z ?? 0;
  const sources: LightSource[] = [];

  for (let i = 0; i < snapshot.tiles.length; i++) {
    const t = snapshot.tiles[i];
    if (!t.station) continue;
    const meta = STATION_META[t.station];
    if (!meta?.isLight) continue;
    const radius = Math.max(2.5, Number(meta.lightRadius) || 7);
    const wc = tileToWorld(t.gx, t.gz);
    sources.push({
      id: `st_${t.gx}_${t.gz}_${t.floor}`,
      kind: 'station',
      x: wc.x,
      z: wc.z,
      y: t.floor === 1 ? 3.05 : 1.15,
      radius,
      intensity: clamp(0.85 + radius * 0.014, 0, LIGHT_MAX_INTENSITY),
      color: [255, 206, 132],
      seed: t.seed * 0.37 + t.gx * 1.7 + t.gz * 2.3,
      flicker: 0.055,
    });
  }

  if (me) {
    const held = me.inventory[me.selectedHotbar];
    if (held?.itemId === 'torch') {
      sources.push({
        id: 'player_torch',
        kind: 'player',
        x: me.x,
        z: me.z,
        y: me.floor === 1 ? 3.05 : 1.35,
        radius: 6.5,
        intensity: 1.08,
        color: [255, 184, 104],
        seed: 11.3,
        flicker: 0.085,
      });
    }
    const head = me.equipment.head?.itemId;
    if (head === 'headlamp' || head === 'headlampAdv') {
      const adv = head === 'headlampAdv';
      sources.push({
        id: 'player_headlamp',
        kind: 'player',
        x: me.x + Math.cos(me.aimAngle) * 0.8,
        z: me.z + Math.sin(me.aimAngle) * 0.8,
        y: me.floor === 1 ? 3.25 : 1.55,
        radius: adv ? 11 : 7,
        intensity: adv ? 1.2 : 0.92,
        color: [255, 232, 172],
        seed: 23.7,
        flicker: adv ? 0.025 : 0.04,
      });
    }
  }

  for (let i = 0; i < snapshot.projectiles.length; i++) {
    const pr = snapshot.projectiles[i];
    if (pr.kind !== 'firework') continue;
    sources.push({
      id: `proj_${pr.id}`,
      kind: 'transient',
      x: pr.x,
      z: pr.z,
      y: Math.max(0.8, pr.y),
      radius: 10,
      intensity: LIGHT_MAX_INTENSITY,
      color: [255, 214, 150],
      seed: pr.id * 0.91,
      flicker: 0.12,
    });
  }

  const distSq = (s: LightSource): number => {
    const dx = s.x - fx;
    const dz = s.z - fz;
    return dx * dx + dz * dz;
  };
  sources.sort((a, b) => distSq(a) - distSq(b));
  return sources.slice(0, capacity).map((s) => ({
    ...s,
    intensity: clamp(s.intensity, 0, LIGHT_MAX_INTENSITY),
  }));
}

/** Project collected lights to low-resolution screen coordinates for rasterization. */
export function projectLights(
  sources: ReadonlyArray<LightSource>,
  project: (x: number, y: number, z: number) => ScreenPoint,
  screenWidth: number,
  screenHeight: number,
  lowResScale: number,
  time: number
): ProjectedLight[] {
  const out: ProjectedLight[] = [];
  for (let i = 0; i < sources.length; i++) {
    const s = sources[i];
    const c = project(s.x, s.y, s.z);
    if (!c.visible) continue;
    const edge = project(s.x + s.radius, s.y, s.z);
    const edgeZ = project(s.x, s.y, s.z + s.radius);
    let radiusPx = 0;
    if (edge.visible) radiusPx = Math.max(radiusPx, Math.hypot(edge.sx - c.sx, edge.sy - c.sy));
    if (edgeZ.visible) radiusPx = Math.max(radiusPx, Math.hypot(edgeZ.sx - c.sx, edgeZ.sy - c.sy));
    if (!Number.isFinite(radiusPx) || radiusPx < 4) radiusPx = Math.min(screenWidth, screenHeight) * 0.14;
    radiusPx = Math.min(Math.max(radiusPx, 18), Math.max(screenWidth, screenHeight) * 0.9);
    // Skip lights fully off-screen
    if (
      c.sx + radiusPx < 0 ||
      c.sx - radiusPx > screenWidth ||
      c.sy + radiusPx < 0 ||
      c.sy - radiusPx > screenHeight
    ) {
      continue;
    }
    const flick = deterministicFlicker(s.seed, time) * (1 - s.flicker + s.flicker * deterministicFlicker(s.seed + 3.1, time));
    out.push({
      id: s.id,
      sx: c.sx * lowResScale,
      sy: c.sy * lowResScale,
      radiusPx: radiusPx * lowResScale,
      intensity: clamp(s.intensity * flick, 0, LIGHT_MAX_INTENSITY),
      color: s.color,
      flicker: s.flicker,
      seed: s.seed,
    });
  }
  return out;
}

/**
 * Low-resolution pixel lightmap overlay:
 * - ~1/4 resolution internal canvases (1/6 in lowSpec) with imageSmoothingEnabled=false
 * - multiply canvas darkens the scene with time-of-day ambient color
 * - screen canvas adds warm radial light pools at actual world-projected positions
 * - daytime with zero lights takes a zero-cost hidden fast path
 */
export class LightingSystem {
  private multiplyCanvas: HTMLCanvasElement;
  private multiplyCtx: CanvasRenderingContext2D | null;
  private glowCanvas: HTMLCanvasElement;
  private glowCtx: CanvasRenderingContext2D | null;
  private lowSpec = false;
  private highSpec = false;
  private visible = false;
  private lastScale = -1;
  private lastTod = -1;
  private lastAmbientKey = '';

  constructor() {
    this.multiplyCanvas = document.createElement('canvas');
    this.multiplyCanvas.id = 'lighting-multiply';
    this.multiplyCanvas.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:3;' +
      'mix-blend-mode:multiply;image-rendering:pixelated;display:none;';
    this.glowCanvas = document.createElement('canvas');
    this.glowCanvas.id = 'lighting-glow';
    this.glowCanvas.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:4;' +
      'mix-blend-mode:screen;image-rendering:pixelated;display:none;';
    document.body.append(this.multiplyCanvas, this.glowCanvas);
    this.multiplyCtx = this.multiplyCanvas.getContext('2d');
    this.glowCtx = this.glowCanvas.getContext('2d');
    if (this.multiplyCtx) this.multiplyCtx.imageSmoothingEnabled = false;
    if (this.glowCtx) this.glowCtx.imageSmoothingEnabled = false;
    try {
      const cores = navigator.hardwareConcurrency ?? 4;
      this.highSpec = cores >= 8;
    } catch {
      this.highSpec = false;
    }
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  setLowSpec(enabled: boolean): void {
    this.lowSpec = enabled;
    this.resize();
  }

  private resize = (): void => {
    const scale = this.lowSpec ? LIGHTMAP_SCALE_LOW_SPEC : LIGHTMAP_SCALE_NORMAL;
    this.lastScale = scale;
    const w = Math.max(1, Math.round(window.innerWidth * scale));
    const h = Math.max(1, Math.round(window.innerHeight * scale));
    for (const c of [this.multiplyCanvas, this.glowCanvas]) {
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
    }
    if (this.multiplyCtx) this.multiplyCtx.imageSmoothingEnabled = false;
    if (this.glowCtx) this.glowCtx.imageSmoothingEnabled = false;
  };

  private setVisible(v: boolean): void {
    if (this.visible === v) return;
    this.visible = v;
    this.multiplyCanvas.style.display = v ? 'block' : 'none';
    this.glowCanvas.style.display = v ? 'block' : 'none';
  }

  render(
    snap: GameSnapshot,
    me: PlayerState | undefined,
    project: (x: number, y: number, z: number) => ScreenPoint,
    visible: boolean
  ): void {
    const mctx = this.multiplyCtx;
    const gctx = this.glowCtx;
    if (!mctx || !gctx || !visible) {
      this.setVisible(false);
      return;
    }
    const ambient = sampleAmbient(snap.clock, snap.time);
    const lights = collectLightSources(snap, me, {
      lowSpec: this.lowSpec,
      highSpec: !this.lowSpec && this.highSpec,
      focusX: me?.x ?? 0,
      focusZ: me?.z ?? 0,
    });
    const hasDarkness = ambient.darkness > 0.02;
    if (!hasDarkness && lights.length === 0 && ambient.lightning < 0.01) {
      // Zero-cost daytime fast path: no fullscreen redraw, hide lightmap layers completely.
      if (this.visible) {
        this.setVisible(false);
        this.lastAmbientKey = '';
        this.lastTod = -1;
      }
      return;
    }
    this.setVisible(true);

    const w = this.multiplyCanvas.width;
    const h = this.multiplyCanvas.height;
    const scale = this.lowSpec ? LIGHTMAP_SCALE_LOW_SPEC : LIGHTMAP_SCALE_NORMAL;
    // Clamp projected coordinates to CSS window size; all lights are in local screen space.
    const sw = window.innerWidth;
    const sh = window.innerHeight;

    // 1) Multiply ambient pass (compress full-screen clear/repaint only when ambient actually changes or lights exist)
    const ambientKey = `${ambient.r},${ambient.g},${ambient.b},${ambient.lightning > 0.01 ? 'L' : ''}`;
    mctx.globalCompositeOperation = 'source-over';
    mctx.clearRect(0, 0, w, h);
    mctx.fillStyle = `rgb(${ambient.r},${ambient.g},${ambient.b})`;
    mctx.fillRect(0, 0, w, h);

    // 2) Glow pass (warm screen-blend pools)
    gctx.globalCompositeOperation = 'source-over';
    gctx.clearRect(0, 0, w, h);

    const projected = projectLights(lights, project, sw, sh, scale, snap.time);
    for (let i = 0; i < projected.length; i++) {
      const l = projected[i];
      const [r, g, b] = l.color;
      const alpha = Math.min(1, 0.72 * l.intensity);
      // Brighten ambient multiply canvas toward warm light color at source center
      const grad = mctx.createRadialGradient(l.sx, l.sy, 0, l.sx, l.sy, l.radiusPx);
      grad.addColorStop(0, `rgba(${Math.min(255, r + 30)},${Math.min(255, g + 24)},${Math.min(255, b + 18)},${alpha.toFixed(3)})`);
      grad.addColorStop(0.42, `rgba(${r},${g},${b},${(alpha * 0.55).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      mctx.globalCompositeOperation = 'source-over';
      mctx.fillStyle = grad;
      mctx.beginPath();
      mctx.arc(l.sx, l.sy, l.radiusPx, 0, Math.PI * 2);
      mctx.fill();

      // Screen-blend warm halo layer
      const ga = Math.min(0.62, 0.46 * l.intensity);
      const glow = gctx.createRadialGradient(l.sx, l.sy, 0, l.sx, l.sy, l.radiusPx * 0.85);
      glow.addColorStop(0, `rgba(${r},${g},${b},${ga.toFixed(3)})`);
      glow.addColorStop(0.5, `rgba(${Math.round(r * 0.85)},${Math.round(g * 0.72)},${Math.round(b * 0.5)},${(ga * 0.42).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      gctx.fillStyle = glow;
      gctx.beginPath();
      gctx.arc(l.sx, l.sy, l.radiusPx * 0.85, 0, Math.PI * 2);
      gctx.fill();
    }

    this.lastAmbientKey = ambientKey;
    this.lastTod = snap.clock.timeOfDay;
  }

  dispose(): void {
    window.removeEventListener('resize', this.resize);
    this.multiplyCanvas.remove();
    this.glowCanvas.remove();
  }
}
