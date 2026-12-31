import {
  TILE_SIZE,
  localToOceanWorld,
  oceanWorldToLocal,
  tileKey,
  tileToWorld,
} from '../constants.js';
import type {
  IslandEntity,
  NavigationState,
  TileState,
} from '../types.js';
import { getIslandCollider } from './collision.js';

/** Safety clearance from 1F raft foundation outer edges so shark body/fin never clips hull. */
export const SHARK_RAFT_MARGIN = 0.72;

/** Safety clearance from active island land/shoreline outer edge. */
export const SHARK_ISLAND_MARGIN = 1.25;

/** Distance from attacked tile edge center to shark exterior Attack Anchor. */
export const SHARK_ATTACK_ANCHOR_OFFSET = SHARK_RAFT_MARGIN + 0.08; // 0.80m outside edge => 1.80m from tile center

/** Hard separation epsilon after pushing shark outside a No-Swim Zone. */
const PUSH_EPS = 0.04;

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

interface RaftTileBox {
  cx: number;
  cz: number;
  half: number;
}

function getBaseTileBoxes(tiles: Iterable<TileState>): RaftTileBox[] {
  const half = TILE_SIZE * 0.5;
  const boxes: RaftTileBox[] = [];
  for (const t of tiles) {
    if (t.floor !== 0) continue;
    const wc = tileToWorld(t.gx, t.gz);
    boxes.push({ cx: wc.x, cz: wc.z, half });
  }
  return boxes;
}

function islandSolidRadiusForShark(isl: IslandEntity, margin = SHARK_ISLAND_MARGIN): {
  active: boolean;
  wx: number;
  wz: number;
  solidR: number;
  coreR: number;
} {
  const col = getIslandCollider(isl);
  if (!col.active) {
    return { active: false, wx: col.wx, wz: col.wz, solidR: 0, coreR: 0 };
  }
  const baseR = Math.max(col.coreRadius, col.visualRadius);
  return {
    active: true,
    wx: col.wx,
    wz: col.wz,
    solidR: baseR + margin,
    coreR: col.coreRadius,
  };
}

/**
 * Signed distance & outward normal from a raft-local point to a single square tile AABB.
 * Handles points both outside AND strictly inside the tile cleanly.
 */
function signedDistToTileBox(
  px: number,
  pz: number,
  cx: number,
  cz: number,
  half: number
): { dist: number; nx: number; nz: number } {
  const dx = px - cx;
  const dz = pz - cz;
  const clampedX = Math.max(-half, Math.min(dx, half));
  const clampedZ = Math.max(-half, Math.min(dz, half));
  const rx = dx - clampedX;
  const rz = dz - clampedZ;
  const outsideLen = Math.hypot(rx, rz);

  if (outsideLen > 1e-6) {
    return { dist: outsideLen, nx: rx / outsideLen, nz: rz / outsideLen };
  }

  // Strictly inside tile box: push toward nearest box face
  const distX = half - Math.abs(dx);
  const distZ = half - Math.abs(dz);
  if (distX <= distZ) {
    return { dist: -distX, nx: dx >= 0 ? 1 : -1, nz: 0 };
  }
  return { dist: -distZ, nx: 0, nz: dz >= 0 ? 1 : -1 };
}

/**
 * Compute deepest violation against ALL 1F raft foundation tiles (expanded by `raftMargin`)
 * and ALL active island land/shoal zones (expanded by `islandMargin`).
 */
export function evaluateSharkNoSwim(
  x: number,
  z: number,
  tiles: Iterable<TileState>,
  islands: ReadonlyArray<IslandEntity>,
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
  raftMargin = SHARK_RAFT_MARGIN,
  islandMargin = SHARK_ISLAND_MARGIN
): { insideRaft: boolean; insideIsland: boolean; minRaftEdgeDist: number; minIslandCoreDist: number; worst: SharkObstacleHit | null } {
  const boxes = getBaseTileBoxes(tiles);
  let insideRaft = false;
  let insideIsland = false;
  let minRaftEdgeDist = Infinity;
  let minIslandCoreDist = Infinity;
  let worst: SharkObstacleHit | null = null;

  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const sd = signedDistToTileBox(x, z, b.cx, b.cz, b.half);
    if (sd.dist < minRaftEdgeDist) minRaftEdgeDist = sd.dist;
    if (sd.dist < 0) insideRaft = true;
    const pen = raftMargin - sd.dist;
    if (pen > 0 && (!worst || pen > worst.penetration)) {
      worst = {
        kind: 'raft',
        penetration: pen,
        nx: sd.nx,
        nz: sd.nz,
        distToEdge: sd.dist,
      };
    }
  }

  const wp = localToOceanWorld(x, z, nav.raftX, nav.raftZ, nav.raftHeading);
  for (let i = 0; i < islands.length; i++) {
    const ic = islandSolidRadiusForShark(islands[i], islandMargin);
    if (!ic.active) continue;
    const dxw = wp.wx - ic.wx;
    const dzw = wp.wz - ic.wz;
    const d = Math.hypot(dxw, dzw);
    const coreDist = d - ic.coreR;
    if (coreDist < minIslandCoreDist) minIslandCoreDist = coreDist;
    if (coreDist < 0) insideIsland = true;

    const pen = ic.solidR - d;
    if (pen > 0 && (!worst || pen > worst.penetration)) {
      const iloc = oceanWorldToLocal(ic.wx, ic.wz, nav.raftX, nav.raftZ, nav.raftHeading);
      const ldx = x - iloc.lx;
      const ldz = z - iloc.lz;
      const ld = Math.hypot(ldx, ldz);
      const nx = ld > 1e-5 ? ldx / ld : 1;
      const nz = ld > 1e-5 ? ldz / ld : 0;
      worst = {
        kind: 'island',
        penetration: pen,
        nx,
        nz,
        distToEdge: coreDist,
      };
    }
  }

  return { insideRaft, insideIsland, minRaftEdgeDist, minIslandCoreDist, worst };
}

/**
 * Exact boolean check whether a shark position is clear of ALL No-Swim Zones.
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
  const half = TILE_SIZE * 0.5;
  for (const t of tiles) {
    if (t.floor !== 0) continue;
    const wc = tileToWorld(t.gx, t.gz);
    const sd = signedDistToTileBox(x, z, wc.x, wc.z, half);
    if (sd.dist < raftMargin) return false;
  }
  const wp = localToOceanWorld(x, z, nav.raftX, nav.raftZ, nav.raftHeading);
  for (let i = 0; i < islands.length; i++) {
    const ic = islandSolidRadiusForShark(islands[i], islandMargin);
    if (!ic.active) continue;
    const dx = wp.wx - ic.wx;
    const dz = wp.wz - ic.wz;
    if (dx * dx + dz * dz < ic.solidR * ic.solidR) return false;
  }
  return true;
}

/**
 * Hard spiral/radial escape search used only when iterative normal push-out is pinched
 * between a raft hull and an adjacent island shore. Guarantees shark exits to valid open water.
 */
function findNearestValidSharkPoint(
  startX: number,
  startZ: number,
  tiles: Iterable<TileState>,
  islands: ReadonlyArray<IslandEntity>,
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
  raftMargin: number,
  islandMargin: number
): { x: number; z: number } | null {
  const tileList = Array.isArray(tiles) ? tiles : Array.from(tiles);
  const dirs = 20;
  for (let r = 0.6; r <= 18.0; r += 0.65) {
    for (let i = 0; i < dirs; i++) {
      const ang = (i / dirs) * Math.PI * 2;
      const cx = startX + Math.cos(ang) * r;
      const cz = startZ + Math.sin(ang) * r;
      if (isSharkPointClear(cx, cz, tileList, islands, nav, raftMargin, islandMargin)) {
        return { x: cx, z: cz };
      }
    }
  }
  return null;
}

/**
 * Unified server & client hard constraint solver:
 * Iteratively pushes the shark outside every 1F raft foundation (with safety margin)
 * AND every active island core/shoreline boundary. If pinched in a tight channel between
 * raft and island, falls back to nearest valid open-water point (or raw zero-margin fallback).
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
  const tileList = Array.isArray(tiles) ? tiles : Array.from(tiles);
  let px = x;
  let pz = z;
  let pushed = false;
  let hitRaft = false;
  let hitIsland = false;
  let accNx = 0;
  let accNz = 0;

  for (let iter = 0; iter < 5; iter++) {
    const ev = evaluateSharkNoSwim(px, pz, tileList, islands, nav, raftMargin, islandMargin);
    if (!ev.worst) break;

    pushed = true;
    if (ev.worst.kind === 'raft') hitRaft = true;
    else hitIsland = true;

    const push = ev.worst.penetration + PUSH_EPS;
    px += ev.worst.nx * push;
    pz += ev.worst.nz * push;
    accNx += ev.worst.nx;
    accNz += ev.worst.nz;
  }

  // Fallback if pinched between raft hull and adjacent island shore:
  // First try full safety margin, then strict zero-margin open-water fallback.
  if (!isSharkPointClear(px, pz, tileList, islands, nav, raftMargin, islandMargin)) {
    const safe =
      findNearestValidSharkPoint(px, pz, tileList, islands, nav, raftMargin, islandMargin) ??
      findNearestValidSharkPoint(px, pz, tileList, islands, nav, 0.25, 0.35);
    if (safe) {
      const dx = safe.x - x;
      const dz = safe.z - z;
      const dl = Math.hypot(dx, dz) || 1;
      accNx = dx / dl;
      accNz = dz / dl;
      px = safe.x;
      pz = safe.z;
      pushed = true;
    }
  }

  const nLen = Math.hypot(accNx, accNz);
  return {
    x: px,
    z: pz,
    pushed,
    hitRaft,
    hitIsland,
    normalX: nLen > 1e-5 ? accNx / nLen : 0,
    normalZ: nLen > 1e-5 ? accNz / nLen : 0,
  };
}

/**
 * Sample along segment from (x0,z0) to (x1,z1) to verify no intermediate point enters a No-Swim Zone.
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
  const tileList = Array.isArray(tiles) ? tiles : Array.from(tiles);
  const dist = Math.hypot(x1 - x0, z1 - z0);
  const steps = Math.max(2, Math.ceil(dist / 0.55));
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    if (!isSharkPointClear(x0 + (x1 - x0) * u, z0 + (z1 - z0) * u, tileList, islands, nav, raftMargin, islandMargin)) {
      return false;
    }
  }
  return true;
}

/**
 * Compute the best exterior Attack Anchor for an exposed raft edge tile.
 * The shark stops strictly OUTSIDE this edge face, never inside the tile interior!
 * Returns null if all exposed sides of the tile are blocked by islands or other tiles.
 */
export function computeSharkAttackAnchor(
  tile: TileState,
  tiles: Map<string, TileState>,
  islands: ReadonlyArray<IslandEntity>,
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
  sharkX: number,
  sharkZ: number
): SharkAttackAnchor | null {
  if (tile.floor !== 0) return null;
  const wc = tileToWorld(tile.gx, tile.gz);
  const dirs: ReadonlyArray<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const anchorOffset = TILE_SIZE * 0.5 + SHARK_ATTACK_ANCHOR_OFFSET;

  let best: SharkAttackAnchor | null = null;
  let bestDist = Infinity;

  for (let i = 0; i < dirs.length; i++) {
    const [dx, dz] = dirs[i];
    if (tiles.has(tileKey(tile.gx + dx, tile.gz + dz, 0))) continue;

    const ax = wc.x + dx * anchorOffset;
    const az = wc.z + dz * anchorOffset;
    if (!isSharkPointClear(ax, az, tiles.values(), islands, nav, SHARK_RAFT_MARGIN * 0.9, SHARK_ISLAND_MARGIN * 0.85)) {
      continue;
    }
    const d = Math.hypot(ax - sharkX, az - sharkZ);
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
 * Obstacle-avoiding steering with tangential slide + multi-angle candidate fan.
 * Keeps shark gliding naturally around raft corners and island edges without straight-line clipping.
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
  /** Angular response damping factor (higher = faster turn). */
  turnRate?: number;
}): {
  x: number;
  z: number;
  angle: number;
  blocked: boolean;
  pushed: boolean;
  hitRaft: boolean;
  hitIsland: boolean;
} {
  const {
    x,
    z,
    angle,
    targetX,
    targetZ,
    speed,
    dt,
    preferDir,
    islands,
    nav,
  } = params;
  const raftMargin = params.raftMargin ?? SHARK_RAFT_MARGIN;
  const islandMargin = params.islandMargin ?? SHARK_ISLAND_MARGIN;
  const tileList = Array.isArray(params.tiles) ? params.tiles : Array.from(params.tiles);

  const gdx = targetX - x;
  const gdz = targetZ - z;
  const gdist = Math.hypot(gdx, gdz);
  const stepLen = Math.min(gdist > 1e-4 ? gdist : speed * dt, speed * dt);

  if (stepLen <= 1e-5) {
    const proj = projectSharkOutOfNoSwimZones(x, z, tileList, islands, nav, raftMargin, islandMargin);
    return {
      x: proj.x,
      z: proj.z,
      angle,
      blocked: false,
      pushed: proj.pushed,
      hitRaft: proj.hitRaft,
      hitIsland: proj.hitIsland,
    };
  }

  const desiredAng = gdist > 1e-4 ? Math.atan2(gdz, gdx) : angle;
  const lookAhead = Math.max(1.85, stepLen * 3.0);

  // If shark somehow started inside a No-Swim Zone, immediately eject before steering!
  const preProj = projectSharkOutOfNoSwimZones(x, z, tileList, islands, nav, raftMargin, islandMargin);
  const baseX = preProj.x;
  const baseZ = preProj.z;

  const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const offsets = [
    0,
    0.42 * preferDir,
    -0.42 * preferDir,
    0.85 * preferDir,
    -0.85 * preferDir,
    1.28 * preferDir,
    -1.28 * preferDir,
    1.72 * preferDir,
    -1.72 * preferDir,
    2.25 * preferDir,
    -2.25 * preferDir,
    Math.PI,
  ];

  let chosenAng = desiredAng;
  let foundClear = false;
  let bestScore = -Infinity;

  for (let i = 0; i < offsets.length; i++) {
    const cand = desiredAng + offsets[i];
    const cx = Math.cos(cand);
    const cz = Math.sin(cand);
    const shortOk = isSharkSegmentClear(
      baseX,
      baseZ,
      baseX + cx * Math.max(stepLen, 0.55),
      baseZ + cz * Math.max(stepLen, 0.55),
      tileList,
      islands,
      nav,
      raftMargin,
      islandMargin
    );
    if (!shortOk) continue;

    const longOk = isSharkSegmentClear(
      baseX,
      baseZ,
      baseX + cx * lookAhead,
      baseZ + cz * lookAhead,
      tileList,
      islands,
      nav,
      raftMargin,
      islandMargin
    );

    const alignGoal = Math.cos(angleDiff(cand, desiredAng)); // -1..1
    const alignPrev = Math.cos(angleDiff(cand, angle)); // hysteresis keeps turning smooth
    const sidePref = Math.sin(angleDiff(cand, desiredAng)) * preferDir >= 0 ? 0.08 : 0;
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
    const ev = evaluateSharkNoSwim(baseX, baseZ, tileList, islands, nav, raftMargin + 1.2, islandMargin + 1.2);
    if (ev.worst) {
      const tx = -ev.worst.nz * preferDir;
      const tz = ev.worst.nx * preferDir;
      chosenAng = Math.atan2(tz, tx);
      nextX = baseX + tx * stepLen * 0.85 + ev.worst.nx * stepLen * 0.4;
      nextZ = baseZ + tz * stepLen * 0.85 + ev.worst.nz * stepLen * 0.4;
    }
  }

  // Final authoritative hard projection guarantees zero penetration!
  const postProj = projectSharkOutOfNoSwimZones(nextX, nextZ, tileList, islands, nav, raftMargin, islandMargin);
  const smoothTurn = Math.min(1, dt * (params.turnRate ?? 8.0));
  const nextAngle = angle + angleDiff(chosenAng, angle) * smoothTurn;

  return {
    x: postProj.x,
    z: postProj.z,
    angle: nextAngle,
    blocked: blocked || postProj.pushed,
    pushed: preProj.pushed || postProj.pushed,
    hitRaft: preProj.hitRaft || postProj.hitRaft,
    hitIsland: preProj.hitIsland || postProj.hitIsland,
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
    const d = Math.hypot(wc.x - cx, wc.z - cz) + TILE_SIZE * 0.72;
    if (d > maxR) maxR = d;
  }
  return { cx, cz, outerR: maxR };
}
