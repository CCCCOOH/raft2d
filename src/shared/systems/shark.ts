import {
  TILE_SIZE,
  localToOceanWorld,
  oceanWorldToLocal,
  tileKey,
  tileToWorld,
} from '../constants.js';
import { ISLAND_COLLISION_CONFIG } from '../gameConfig.js';
import type {
  IslandEntity,
  NavigationState,
  TileState,
} from '../types.js';

/** Safety clearance from 1F raft foundation outer edges so shark body/fin never clips hull. */
export const SHARK_RAFT_MARGIN = 0.72;

/** Safety clearance from active island land/shoreline outer edge. */
export const SHARK_ISLAND_MARGIN = 1.25;

/** Distance from attacked tile edge center to shark exterior Attack Anchor. */
export const SHARK_ATTACK_ANCHOR_OFFSET = SHARK_RAFT_MARGIN + 0.08; // 0.80m outside edge => 1.80m from tile center

/** Hard separation epsilon after pushing shark outside a No-Swim Zone. */
const PUSH_EPS = 0.04;

/** 2D Euclidean length (faster than variadic Math.hypot and allocation-free in V8). */
function hypot2(dx: number, dz: number): number {
  return Math.sqrt(dx * dx + dz * dz);
}

/** Spatial hash grid cell size for no-swim clear checks (meters). */
const CLEAR_CELL_SIZE = 0.5;
const CLEAR_CELL_HALF_DIAG = CLEAR_CELL_SIZE * 0.70710678 * 0.5;

const STEER_OFFSETS: ReadonlyArray<number> = [
  0, 0.42, -0.42, 0.85, -0.85, 1.28, -1.28, 1.72, -1.72, 2.25, -2.25, Math.PI,
];

export interface SharkObstacleHit {
  kind: 'raft' | 'island';
  penetration: number;
  nx: number; // outward normal (raft-local)
  nz: number;
  distToEdge: number; // signed distance from raw hull/core (<0 means strictly inside)
}

export interface SharkProjectionResult {
  x: number;
  z: number;
  pushed: boolean;
  hitRaft: boolean;
  hitIsland: boolean;
  normalX: number;
  normalZ: number;
}

export interface SharkNoSwimEvaluation {
  insideRaft: boolean;
  insideIsland: boolean;
  minRaftEdgeDist: number;
  minIslandCoreDist: number;
  worst: SharkObstacleHit | null;
}

export interface SharkAttackAnchor {
  tileKey: string;
  tileX: number;
  tileZ: number;
  x: number; // exterior anchor (raft-local)
  z: number;
  nx: number; // outward cardinal normal pointing away from raft tile
  nz: number;
  faceAngle: number; // angle looking from anchor toward tile edge
}

export interface SharkSteerParams {
  x: number;
  z: number;
  angle: number;
  targetX: number;
  targetZ: number;
  speed: number;
  dt: number;
  preferDir: 1 | -1;
  tiles?: Iterable<TileState>;
  islands?: ReadonlyArray<IslandEntity>;
  nav?: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>;
  raftMargin?: number;
  islandMargin?: number;
  /** Angular response damping factor (higher = faster turn). */
  turnRate?: number;
}

export interface SharkSteerResult {
  x: number;
  z: number;
  angle: number;
  blocked: boolean;
  pushed: boolean;
  hitRaft: boolean;
  hitIsland: boolean;
}

interface RaftTileBox {
  cx: number;
  cz: number;
  half: number;
}

interface IslandCircle {
  active: boolean;
  wx: number;
  wz: number;
  baseR: number;
  coreR: number;
}

function tileCoordKey(gx: number, gz: number): number {
  return (gx + 1024) * 4096 + (gz + 1024);
}

function pointCellKey(x: number, z: number): number {
  const cx = Math.floor(x / CLEAR_CELL_SIZE);
  const cz = Math.floor(z / CLEAR_CELL_SIZE);
  return (cx + 4096) * 10000 + (cz + 4096);
}

function signedDistToBox(
  px: number,
  pz: number,
  cx: number,
  cz: number,
  half: number,
  out: { dist: number; nx: number; nz: number }
): void {
  const dx = px - cx;
  const dz = pz - cz;
  const clampedX = Math.max(-half, Math.min(dx, half));
  const clampedZ = Math.max(-half, Math.min(dz, half));
  const rx = dx - clampedX;
  const rz = dz - clampedZ;
  const outsideLen = hypot2(rx, rz);

  if (outsideLen > 1e-6) {
    out.dist = outsideLen;
    out.nx = rx / outsideLen;
    out.nz = rz / outsideLen;
    return;
  }

  // Strictly inside tile box: push toward nearest box face
  const distX = half - Math.abs(dx);
  const distZ = half - Math.abs(dz);
  if (distX <= distZ) {
    out.dist = -distX;
    out.nx = dx >= 0 ? 1 : -1;
    out.nz = 0;
  } else {
    out.dist = -distZ;
    out.nx = 0;
    out.nz = dz >= 0 ? 1 : -1;
  }
}

/**
 * Per-tick reusable shark navigation / No-Swim query cache.
 * - Raft tile boxes & spatial lookup rebuild ONLY when tile structure version changes.
 * - Island collider circles refill a preallocated pool (zero steady-state allocations).
 * - Point clear checks use a 0.5m spatial hash grid with conservative exact fallback.
 */
export class SharkNavCache {
  private tilesRef: ReadonlyArray<TileState> | null = null;
  private ownedTiles: TileState[] = [];
  private lastTilesVersion = Number.NaN;
  private lastTileCount = -1;

  private boxPool: RaftTileBox[] = [];
  private boxCount = 0;
  private tileLookup = new Map<number, RaftTileBox>();

  private islandPool: IslandCircle[] = [];
  private islandCount = 0;
  private islandsRef: ReadonlyArray<IslandEntity> | null = null;

  private nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'> = {
    raftX: 0,
    raftZ: 0,
    raftHeading: 0,
  };

  /** 0.5m spatial hash (fixed typed-array table): 1 = whole cell clear, 0 = whole cell blocked. */
  private static readonly CELL_TABLE_SIZE = 4096;
  private cellKeys = new Int32Array(SharkNavCache.CELL_TABLE_SIZE);
  private cellVals = new Int8Array(SharkNavCache.CELL_TABLE_SIZE);
  private cellStamps = new Int32Array(SharkNavCache.CELL_TABLE_SIZE);
  private cellStamp = 0;

  private sdScratch = { dist: 0, nx: 0, nz: 0 };
  private worstScratch: SharkObstacleHit = {
    kind: 'raft',
    penetration: 0,
    nx: 0,
    nz: 0,
    distToEdge: 0,
  };

  readonly evalOut: SharkNoSwimEvaluation = {
    insideRaft: false,
    insideIsland: false,
    minRaftEdgeDist: Infinity,
    minIslandCoreDist: Infinity,
    worst: null,
  };

  readonly projOut: SharkProjectionResult = {
    x: 0,
    z: 0,
    pushed: false,
    hitRaft: false,
    hitIsland: false,
    normalX: 0,
    normalZ: 0,
  };

  readonly steerOut: SharkSteerResult = {
    x: 0,
    z: 0,
    angle: 0,
    blocked: false,
    pushed: false,
    hitRaft: false,
    hitIsland: false,
  };

  /**
   * Prepare per-tick cache. When `tilesVersion` + `tileCount` are provided and unchanged
   * together with the same tiles array reference, tile boxes are NOT rebuilt at all.
   */
  prepare(
    tiles: Iterable<TileState> | ReadonlyArray<TileState> | Map<string, TileState>,
    islands: ReadonlyArray<IslandEntity>,
    nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
    tilesVersion?: number,
    tileCount?: number
  ): void {
    this.nav = nav;
    this.cellStamp += 1;
    if (this.cellStamp >= 0x7fffffff) {
      this.cellStamps.fill(0);
      this.cellStamp = 1;
    }

    let rebuildTiles = true;
    const tileIterable: Iterable<TileState> | ReadonlyArray<TileState> =
      tiles instanceof Map ? tiles.values() : tiles;
    const isArray = Array.isArray(tileIterable);
    if (isArray) {
      const arr = tileIterable as ReadonlyArray<TileState>;
      if (
        this.tilesRef === arr &&
        tilesVersion !== undefined &&
        tileCount !== undefined &&
        this.lastTilesVersion === tilesVersion &&
        this.lastTileCount === tileCount &&
        this.boxCount > 0
      ) {
        rebuildTiles = false;
      } else {
        this.tilesRef = arr;
        this.lastTilesVersion = tilesVersion ?? Number.NaN;
        this.lastTileCount = tileCount ?? arr.length;
      }
    } else {
      this.ownedTiles.length = 0;
      for (const t of tileIterable) this.ownedTiles.push(t);
      this.tilesRef = this.ownedTiles;
      this.lastTilesVersion = Number.NaN;
      this.lastTileCount = this.ownedTiles.length;
    }

    if (rebuildTiles) {
      this.boxCount = 0;
      this.tileLookup.clear();
      const list = this.tilesRef ?? this.ownedTiles;
      const half = TILE_SIZE * 0.5;
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        if (t.floor !== 0) continue;
        let box = this.boxPool[this.boxCount];
        if (!box) {
          box = { cx: 0, cz: 0, half };
          this.boxPool[this.boxCount] = box;
        }
        box.cx = (t.gx + 0.5) * TILE_SIZE;
        box.cz = (t.gz + 0.5) * TILE_SIZE;
        box.half = half;
        this.tileLookup.set(tileCoordKey(t.gx, t.gz), box);
        this.boxCount += 1;
      }
    }

    // Islands can sink / move between ticks; refill pool every prepare with zero allocations.
    this.islandsRef = islands;
    this.islandCount = 0;
    for (let i = 0; i < islands.length; i++) {
      const isl = islands[i];
      const sink = isl.sinkProgress ?? 0;
      const active = sink < 0.85;
      const visualRadius = Math.max(2.2, isl.radius);
      const coreRadius = Math.max(2.2, isl.radius * ISLAND_COLLISION_CONFIG.LAND_CORE_SCALE);
      let ic = this.islandPool[this.islandCount];
      if (!ic) {
        ic = { active: false, wx: 0, wz: 0, baseR: 0, coreR: 0 };
        this.islandPool[this.islandCount] = ic;
      }
      ic.active = active;
      ic.wx = isl.wx;
      ic.wz = isl.wz;
      ic.baseR = Math.max(coreRadius, visualRadius);
      ic.coreR = coreRadius;
      this.islandCount += 1;
    }
  }

  private getTileBoxNear(gx: number, gz: number): RaftTileBox | undefined {
    return this.tileLookup.get(tileCoordKey(gx, gz));
  }

  /** Evaluate deepest No-Swim violation at a point into the shared `evalOut` (no allocations). */
  evaluate(
    x: number,
    z: number,
    raftMargin = SHARK_RAFT_MARGIN,
    islandMargin = SHARK_ISLAND_MARGIN
  ): SharkNoSwimEvaluation {
    const out = this.evalOut;
    out.insideRaft = false;
    out.insideIsland = false;
    out.minRaftEdgeDist = Infinity;
    out.minIslandCoreDist = Infinity;
    out.worst = null;
    if (this.boxCount === 0 && this.islandCount === 0) return out;

    const sd = this.sdScratch;
    let hasWorst = false;
    const worst = this.worstScratch;

    // Query only the 5x5 neighborhood of tile boxes (exact within reach of any margin).
    const gx0 = Math.floor(x / TILE_SIZE);
    const gz0 = Math.floor(z / TILE_SIZE);
    for (let gx = gx0 - 2; gx <= gx0 + 2; gx++) {
      for (let gz = gz0 - 2; gz <= gz0 + 2; gz++) {
        const b = this.getTileBoxNear(gx, gz);
        if (!b) continue;
        signedDistToBox(x, z, b.cx, b.cz, b.half, sd);
        if (sd.dist < out.minRaftEdgeDist) out.minRaftEdgeDist = sd.dist;
        if (sd.dist < 0) out.insideRaft = true;
        const pen = raftMargin - sd.dist;
        if (pen > 0 && (!hasWorst || pen > worst.penetration)) {
          hasWorst = true;
          worst.kind = 'raft';
          worst.penetration = pen;
          worst.nx = sd.nx;
          worst.nz = sd.nz;
          worst.distToEdge = sd.dist;
        }
      }
    }

    const nav = this.nav;
    const cosH = Math.cos(nav.raftHeading);
    const sinH = Math.sin(nav.raftHeading);
    for (let i = 0; i < this.islandCount; i++) {
      const ic = this.islandPool[i];
      if (!ic.active) continue;
      const dxw = nav.raftX + x * cosH - z * sinH - ic.wx;
      const dzw = nav.raftZ + x * sinH + z * cosH - ic.wz;
      const d = hypot2(dxw, dzw);
      const coreDist = d - ic.coreR;
      if (coreDist < out.minIslandCoreDist) out.minIslandCoreDist = coreDist;
      if (coreDist < 0) out.insideIsland = true;

      const solidR = ic.baseR + islandMargin;
      const pen = solidR - d;
      if (pen > 0 && (!hasWorst || pen > worst.penetration)) {
        hasWorst = true;
        // Island center in raft-local coordinates (inverse transform without allocations)
        const rdx = ic.wx - nav.raftX;
        const rdz = ic.wz - nav.raftZ;
        const ilx = rdx * cosH + rdz * sinH;
        const ilz = -rdx * sinH + rdz * cosH;
        const ldx = x - ilx;
        const ldz = z - ilz;
        const ld = hypot2(ldx, ldz);
        worst.kind = 'island';
        worst.penetration = pen;
        worst.nx = ld > 1e-5 ? ldx / ld : 1;
        worst.nz = ld > 1e-5 ? ldz / ld : 0;
        worst.distToEdge = coreDist;
      }
    }

    if (hasWorst) out.worst = worst;
    return out;
  }

  private isClearExact(x: number, z: number, raftMargin: number, islandMargin: number): boolean {
    const sd = this.sdScratch;
    const gx0 = Math.floor(x / TILE_SIZE);
    const gz0 = Math.floor(z / TILE_SIZE);
    for (let gx = gx0 - 2; gx <= gx0 + 2; gx++) {
      for (let gz = gz0 - 2; gz <= gz0 + 2; gz++) {
        const b = this.getTileBoxNear(gx, gz);
        if (!b) continue;
        signedDistToBox(x, z, b.cx, b.cz, b.half, sd);
        if (sd.dist < raftMargin) return false;
      }
    }
    const nav = this.nav;
    const cosH = Math.cos(nav.raftHeading);
    const sinH = Math.sin(nav.raftHeading);
    for (let i = 0; i < this.islandCount; i++) {
      const ic = this.islandPool[i];
      if (!ic.active) continue;
      const dx = nav.raftX + x * cosH - z * sinH - ic.wx;
      const dz = nav.raftZ + x * sinH + z * cosH - ic.wz;
      const solidR = ic.baseR + islandMargin;
      if (dx * dx + dz * dz < solidR * solidR) return false;
    }
    return true;
  }

  /**
   * Conservative 0.5m cell classify: 1 = whole cell clear, 0 = whole cell blocked, -1 = boundary (exact query).
   */
  private classifyCell(x: number, z: number, raftMargin: number, islandMargin: number): 1 | 0 | -1 {
    const cxCell = Math.floor(x / CLEAR_CELL_SIZE) * CLEAR_CELL_SIZE + CLEAR_CELL_SIZE * 0.5;
    const czCell = Math.floor(z / CLEAR_CELL_SIZE) * CLEAR_CELL_SIZE + CLEAR_CELL_SIZE * 0.5;
    let uncertain = false;
    const sd = this.sdScratch;
    const gx0 = Math.floor(cxCell / TILE_SIZE);
    const gz0 = Math.floor(czCell / TILE_SIZE);
    for (let gx = gx0 - 2; gx <= gx0 + 2; gx++) {
      for (let gz = gz0 - 2; gz <= gz0 + 2; gz++) {
        const b = this.getTileBoxNear(gx, gz);
        if (!b) continue;
        signedDistToBox(cxCell, czCell, b.cx, b.cz, b.half, sd);
        if (sd.dist + CLEAR_CELL_HALF_DIAG <= raftMargin) return 0;
        if (sd.dist - CLEAR_CELL_HALF_DIAG < raftMargin) uncertain = true;
      }
    }
    const nav = this.nav;
    const cosH = Math.cos(nav.raftHeading);
    const sinH = Math.sin(nav.raftHeading);
    for (let i = 0; i < this.islandCount; i++) {
      const ic = this.islandPool[i];
      if (!ic.active) continue;
      const dx = nav.raftX + cxCell * cosH - czCell * sinH - ic.wx;
      const dz = nav.raftZ + cxCell * sinH + czCell * cosH - ic.wz;
      const d = hypot2(dx, dz);
      const solidR = ic.baseR + islandMargin;
      if (d + CLEAR_CELL_HALF_DIAG <= solidR) return 0;
      if (d - CLEAR_CELL_HALF_DIAG < solidR) uncertain = true;
    }
    return uncertain ? -1 : 1;
  }

  private getCell(key: number): number {
    const mask = SharkNavCache.CELL_TABLE_SIZE - 1;
    let slot = ((key ^ (key >>> 12)) * 2654435761) & mask;
    while (this.cellStamps[slot] === this.cellStamp) {
      if (this.cellKeys[slot] === key) return this.cellVals[slot];
      slot = (slot + 1) & mask;
    }
    return -1;
  }

  private setCell(key: number, value: 1 | 0): void {
    const mask = SharkNavCache.CELL_TABLE_SIZE - 1;
    let slot = ((key ^ (key >>> 12)) * 2654435761) & mask;
    while (this.cellStamps[slot] === this.cellStamp) {
      if (this.cellKeys[slot] === key) {
        this.cellVals[slot] = value;
        return;
      }
      slot = (slot + 1) & mask;
    }
    this.cellStamps[slot] = this.cellStamp;
    this.cellKeys[slot] = key;
    this.cellVals[slot] = value;
  }

  /** Allocation-free raft deck lookup using the cached 1F tile lookup table. */
  hasFoundationAt(x: number, z: number): boolean {
    const gx = Math.floor(x / TILE_SIZE);
    const gz = Math.floor(z / TILE_SIZE);
    return this.tileLookup.has(tileCoordKey(gx, gz));
  }

  /** Exact boolean clear check accelerated by the 0.5m spatial hash for default margins. */
  isClear(
    x: number,
    z: number,
    raftMargin = SHARK_RAFT_MARGIN,
    islandMargin = SHARK_ISLAND_MARGIN
  ): boolean {
    if (raftMargin === SHARK_RAFT_MARGIN && islandMargin === SHARK_ISLAND_MARGIN) {
      const key = pointCellKey(x, z);
      const cached = this.getCell(key);
      if (cached !== -1) return cached === 1;
      const cls = this.classifyCell(x, z, raftMargin, islandMargin);
      if (cls === 1 || cls === 0) {
        this.setCell(key, cls);
        return cls === 1;
      }
    }
    return this.isClearExact(x, z, raftMargin, islandMargin);
  }

  /**
   * Project point out of all No-Swim zones. Writes into `out` (defaults to shared `projOut`).
   * Zero allocations unless a rare pinched-channel spiral fallback is required.
   */
  project(
    x: number,
    z: number,
    raftMargin = SHARK_RAFT_MARGIN,
    islandMargin = SHARK_ISLAND_MARGIN,
    out: SharkProjectionResult = this.projOut
  ): SharkProjectionResult {
    let px = x;
    let pz = z;
    let pushed = false;
    let hitRaft = false;
    let hitIsland = false;
    let accNx = 0;
    let accNz = 0;

    for (let iter = 0; iter < 5; iter++) {
      const ev = this.evaluate(px, pz, raftMargin, islandMargin);
      if (!ev.worst) break;
      const worst = ev.worst;
      pushed = true;
      if (worst.kind === 'raft') hitRaft = true;
      else hitIsland = true;
      const push = worst.penetration + PUSH_EPS;
      px += worst.nx * push;
      pz += worst.nz * push;
      accNx += worst.nx;
      accNz += worst.nz;
    }

    if (!this.isClear(px, pz, raftMargin, islandMargin)) {
      const safe = this.findNearestValidPoint(
        px,
        pz,
        raftMargin,
        islandMargin,
        this.safePointScratch
      ) ?? this.findNearestValidPoint(px, pz, 0.25, 0.35, this.safePointScratch);
      if (safe) {
        const dx = safe.x - x;
        const dz = safe.z - z;
        const dl = hypot2(dx, dz) || 1;
        accNx = dx / dl;
        accNz = dz / dl;
        px = safe.x;
        pz = safe.z;
        pushed = true;
      }
    }

    const nLen = hypot2(accNx, accNz);
    out.x = px;
    out.z = pz;
    out.pushed = pushed;
    out.hitRaft = hitRaft;
    out.hitIsland = hitIsland;
    out.normalX = nLen > 1e-5 ? accNx / nLen : 0;
    out.normalZ = nLen > 1e-5 ? accNz / nLen : 0;
    return out;
  }

  private safePointScratch = { x: 0, z: 0 };

  private findNearestValidPoint(
    startX: number,
    startZ: number,
    raftMargin: number,
    islandMargin: number,
    out: { x: number; z: number }
  ): { x: number; z: number } | null {
    const dirs = 20;
    for (let r = 0.6; r <= 18.0; r += 0.65) {
      for (let i = 0; i < dirs; i++) {
        const ang = (i / dirs) * Math.PI * 2;
        const cx = startX + Math.cos(ang) * r;
        const cz = startZ + Math.sin(ang) * r;
        if (this.isClear(cx, cz, raftMargin, islandMargin)) {
          out.x = cx;
          out.z = cz;
          return out;
        }
      }
    }
    return null;
  }

  isSegmentClear(
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    raftMargin = SHARK_RAFT_MARGIN,
    islandMargin = SHARK_ISLAND_MARGIN
  ): boolean {
    const dist = hypot2(x1 - x0, z1 - z0);
    const steps = Math.max(2, Math.ceil(dist / 0.55));
    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      if (!this.isClear(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u, raftMargin, islandMargin)) {
        return false;
      }
    }
    return true;
  }

  /**
   * Compute the best exterior Attack Anchor for an exposed raft edge tile.
   * The shark stops strictly OUTSIDE this edge face, never inside the tile interior.
   */
  computeAttackAnchor(
    tile: TileState,
    tiles: Map<string, TileState>,
    sharkX: number,
    sharkZ: number
  ): SharkAttackAnchor | null {
    if (tile.floor !== 0) return null;
    const wc = tileToWorld(tile.gx, tile.gz);
    const anchorOffset = TILE_SIZE * 0.5 + SHARK_ATTACK_ANCHOR_OFFSET;
    const dirX = [1, -1, 0, 0];
    const dirZ = [0, 0, 1, -1];

    let best: SharkAttackAnchor | null = null;
    let bestDist = Infinity;
    const raftMargin = SHARK_RAFT_MARGIN * 0.9;
    const islandMargin = SHARK_ISLAND_MARGIN * 0.85;

    for (let i = 0; i < 4; i++) {
      const dx = dirX[i];
      const dz = dirZ[i];
      if (tiles.has(tileKey(tile.gx + dx, tile.gz + dz, 0))) continue;

      const ax = wc.x + dx * anchorOffset;
      const az = wc.z + dz * anchorOffset;
      if (!this.isClear(ax, az, raftMargin, islandMargin)) continue;
      const d = hypot2(ax - sharkX, az - sharkZ);
      if (d < bestDist) {
        bestDist = d;
        best = {
          tileKey: tileKey(tile.gx, tile.gz, 0),
          tileX: wc.x,
          tileZ: wc.z,
          x: ax,
          z: az,
          nx: dx,
          nz: dz,
          faceAngle: Math.atan2(-dz, -dx),
        };
      }
    }
    return best;
  }

  /**
   * Obstacle-avoiding steering on a prepared cache (zero steady-state allocations).
   * Writes the result into `steerOut` and returns it.
   */
  steer(params: SharkSteerParams): SharkSteerResult {
    const out = this.steerOut;
    const {
      x,
      z,
      angle,
      targetX,
      targetZ,
      speed,
      dt,
      preferDir,
    } = params;
    const raftMargin = params.raftMargin ?? SHARK_RAFT_MARGIN;
    const islandMargin = params.islandMargin ?? SHARK_ISLAND_MARGIN;

    const gdx = targetX - x;
    const gdz = targetZ - z;
    const gdist = hypot2(gdx, gdz);
    const stepLen = Math.min(gdist > 1e-4 ? gdist : speed * dt, speed * dt);

    if (stepLen <= 1e-5) {
      const proj = this.project(x, z, raftMargin, islandMargin, this.projOut);
      out.x = proj.x;
      out.z = proj.z;
      out.angle = angle;
      out.blocked = false;
      out.pushed = proj.pushed;
      out.hitRaft = proj.hitRaft;
      out.hitIsland = proj.hitIsland;
      return out;
    }

    const desiredAng = gdist > 1e-4 ? Math.atan2(gdz, gdx) : angle;
    const lookAhead = Math.max(1.85, stepLen * 3.0);

    // If shark somehow started inside a No-Swim Zone, immediately eject before steering!
    const preProj = this.project(x, z, raftMargin, islandMargin, this.projOut);
    const baseX = preProj.x;
    const baseZ = preProj.z;

    let chosenAng = desiredAng;
    let foundClear = false;
    let bestScore = -Infinity;

    for (let i = 0; i < STEER_OFFSETS.length; i++) {
      const cand = desiredAng + STEER_OFFSETS[i] * preferDir;
      const cx = Math.cos(cand);
      const cz = Math.sin(cand);
      const shortOk = this.isSegmentClear(
        baseX,
        baseZ,
        baseX + cx * Math.max(stepLen, 0.55),
        baseZ + cz * Math.max(stepLen, 0.55),
        raftMargin,
        islandMargin
      );
      if (!shortOk) continue;

      const longOk = this.isSegmentClear(
        baseX,
        baseZ,
        baseX + cx * lookAhead,
        baseZ + cz * lookAhead,
        raftMargin,
        islandMargin
      );

      const alignGoal = Math.cos(desiredAng - cand);
      const alignPrev = Math.cos(angle - cand);
      const sidePref = Math.sin(cand - desiredAng) * preferDir >= 0 ? 0.08 : 0;
      const score = (longOk ? 2.0 : 0.7) + alignGoal * 1.45 + alignPrev * 0.42 + sidePref;
      if (score > bestScore) {
        bestScore = score;
        chosenAng = cand;
        foundClear = true;
      }
    }

    let nextX = baseX;
    let nextZ = baseZ;
    let blocked = false;
    if (foundClear) {
      nextX = baseX + Math.cos(chosenAng) * stepLen;
      nextZ = baseZ + Math.sin(chosenAng) * stepLen;
    } else {
      blocked = true;
      // Tangential slide escape perpendicular to worst nearby normal
      const ev = this.evaluate(baseX, baseZ, raftMargin + 1.2, islandMargin + 1.2);
      if (ev.worst) {
        const tx = -ev.worst.nz * preferDir;
        const tz = ev.worst.nx * preferDir;
        chosenAng = Math.atan2(tz, tx);
        nextX = baseX + tx * stepLen * 0.85 + ev.worst.nx * stepLen * 0.4;
        nextZ = baseZ + tz * stepLen * 0.85 + ev.worst.nz * stepLen * 0.4;
      }
    }

    // Final authoritative hard projection guarantees zero penetration!
    const postProj = this.project(nextX, nextZ, raftMargin, islandMargin, this.projOut);
    const smoothTurn = Math.min(1, dt * (params.turnRate ?? 8.0));
    let dAng = chosenAng - angle;
    dAng = Math.atan2(Math.sin(dAng), Math.cos(dAng));
    const nextAngle = angle + dAng * smoothTurn;

    out.x = postProj.x;
    out.z = postProj.z;
    out.angle = nextAngle;
    out.blocked = blocked || postProj.pushed;
    out.pushed = preProj.pushed || postProj.pushed;
    out.hitRaft = preProj.hitRaft || postProj.hitRaft;
    out.hitIsland = preProj.hitIsland || postProj.hitIsland;
    return out;
  }
}

/**
 * Compatibility wrapper: exact signed distance & worst violation evaluation.
 */
export function evaluateSharkNoSwim(
  x: number,
  z: number,
  tiles: Iterable<TileState>,
  islands: ReadonlyArray<IslandEntity>,
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
  raftMargin = SHARK_RAFT_MARGIN,
  islandMargin = SHARK_ISLAND_MARGIN
): SharkNoSwimEvaluation {
  const cache = new SharkNavCache();
  cache.prepare(tiles, islands, nav);
  const ev = cache.evaluate(x, z, raftMargin, islandMargin);
  return {
    insideRaft: ev.insideRaft,
    insideIsland: ev.insideIsland,
    minRaftEdgeDist: ev.minRaftEdgeDist,
    minIslandCoreDist: ev.minIslandCoreDist,
    worst: ev.worst ? { ...ev.worst } : null,
  };
}

/**
 * Compatibility wrapper: exact boolean check whether a shark position is clear of ALL No-Swim Zones.
 */
export function isSharkPointClear(
  x: number,
  z: number,
  tiles: Iterable<TileState>,
  islands: ReadonlyArray<IslandEntity>,
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
  raftMargin = SHARK_RAFT_MARGIN,
  islandMargin = SHARK_ISLAND_MARGIN
): boolean {
  const cache = new SharkNavCache();
  cache.prepare(tiles, islands, nav);
  return cache.isClear(x, z, raftMargin, islandMargin);
}

/**
 * Compatibility wrapper: unified server & client hard No-Swim projection solver.
 */
export function projectSharkOutOfNoSwimZones(
  x: number,
  z: number,
  tiles: Iterable<TileState>,
  islands: ReadonlyArray<IslandEntity>,
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
  raftMargin = SHARK_RAFT_MARGIN,
  islandMargin = SHARK_ISLAND_MARGIN
): SharkProjectionResult {
  const cache = new SharkNavCache();
  cache.prepare(tiles, islands, nav);
  const res = cache.project(x, z, raftMargin, islandMargin);
  return {
    x: res.x,
    z: res.z,
    pushed: res.pushed,
    hitRaft: res.hitRaft,
    hitIsland: res.hitIsland,
    normalX: res.normalX,
    normalZ: res.normalZ,
  };
}

/**
 * Compatibility wrapper: sample along a segment to verify no intermediate point enters a No-Swim Zone.
 */
export function isSharkSegmentClear(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  tiles: Iterable<TileState>,
  islands: ReadonlyArray<IslandEntity>,
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
  raftMargin = SHARK_RAFT_MARGIN,
  islandMargin = SHARK_ISLAND_MARGIN
): boolean {
  const cache = new SharkNavCache();
  cache.prepare(tiles, islands, nav);
  return cache.isSegmentClear(x0, z0, x1, z1, raftMargin, islandMargin);
}

/**
 * Compatibility wrapper: compute best exterior attack anchor for an exposed raft edge tile.
 */
export function computeSharkAttackAnchor(
  tile: TileState,
  tiles: Map<string, TileState>,
  islands: ReadonlyArray<IslandEntity>,
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
  sharkX: number,
  sharkZ: number
): SharkAttackAnchor | null {
  const cache = new SharkNavCache();
  cache.prepare(tiles, islands, nav);
  return cache.computeAttackAnchor(tile, tiles, sharkX, sharkZ);
}

/**
 * Compatibility wrapper: obstacle-avoiding steering with tangential slide + multi-angle candidate fan.
 */
export function steerSharkToward(params: {
  x: number;
  z: number;
  angle: number;
  targetX: number;
  targetZ: number;
  speed: number;
  dt: number;
  preferDir: 1 | -1;
  tiles: Iterable<TileState>;
  islands: ReadonlyArray<IslandEntity>;
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>;
  raftMargin?: number;
  islandMargin?: number;
  turnRate?: number;
}): SharkSteerResult {
  const cache = new SharkNavCache();
  cache.prepare(params.tiles, params.islands, params.nav);
  const res = cache.steer(params);
  return {
    x: res.x,
    z: res.z,
    angle: res.angle,
    blocked: res.blocked,
    pushed: res.pushed,
    hitRaft: res.hitRaft,
    hitIsland: res.hitIsland,
  };
}

/**
 * Compute raft bounding center & safe orbit radius from 1F tiles.
 */
export function computeRaftOrbitParams(tiles: Iterable<TileState>): {
  cx: number;
  cz: number;
  outerR: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let count = 0;
  for (const t of tiles) {
    if (t.floor !== 0) continue;
    const wc = tileToWorld(t.gx, t.gz);
    if (wc.x < minX) minX = wc.x;
    if (wc.x > maxX) maxX = wc.x;
    if (wc.z < minZ) minZ = wc.z;
    if (wc.z > maxZ) maxZ = wc.z;
    count++;
  }
  if (count === 0) return { cx: 0, cz: 0, outerR: 4.0 };
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  let maxR = 2.0;
  for (const t of tiles) {
    if (t.floor !== 0) continue;
    const wc = tileToWorld(t.gx, t.gz);
    const d = hypot2(wc.x - cx, wc.z - cz) + TILE_SIZE * 0.72;
    if (d > maxR) maxR = d;
  }
  return { cx, cz, outerR: maxR };
}
