import {
  PLAYER_RADIUS,
  PLAYER_SPEED_DIVING,
  PLAYER_SPEED_RAFT,
  PLAYER_SPEED_WATER,
  TILE_SIZE,
  localToOceanWorld,
  oceanWorldToLocal,
  tileToWorld,
  worldToTile,
} from '../constants.js';
import { ISLAND_COLLISION_CONFIG, STATION_META, getPlayerSwimBonus } from '../gameConfig.js';
import { distanceToWallSegment, getEdgeWallEntries } from './walls.js';
import type {
  DebrisItem,
  FloorLevel,
  IslandEntity,
  NavigationState,
  PlayerEquipment,
  StationKind,
  SurfaceZone,
  TileState,
  WorldNode,
} from '../types.js';

/** Reference screen-space scale at default zoom (used for px <-> meter convergence & stuck thresholds). */
export const PX_PER_METER = 48;

/** Maximum allowed dt per single client input packet (seconds) to prevent speed hacks while permitting normal jitter. */
export const MAX_CLIENT_INPUT_DT = 0.08;

/** Maximum accumulated input dt simulated per 50ms server tick (allows draining 2-3 jitter-bunched packets cleanly). */
export const MAX_TICK_INPUT_DT_BUDGET = 0.16;

export interface IslandSolidObstacle {
  localX: number;
  localZ: number;
  radius: number;
  kind: 'landmark' | 'tradingPost' | 'stoneRing' | 'tree' | 'vineBarrier' | 'pillarTarget' | 'stone';
}

export interface IslandCollider {
  island: IslandEntity;
  wx: number;
  wz: number;
  visualRadius: number;
  coreRadius: number;
  shoalRadius: number;
  groundTopY: number;
  active: boolean;
}

/**
 * Deterministic Trading Post kiosk offset on an island (relative to island center).
 * Placed away from (0,0) so it NEVER blocks story consoles or central island loot!
 */
export function getTradingPostOffset(island: Pick<IslandEntity, 'radius' | 'seed' | 'storyId'>): {
  localX: number;
  localZ: number;
} {
  if (island.storyId) {
    return {
      localX: Math.round(island.radius * 0.44 * 10) / 10,
      localZ: Math.round(-island.radius * 0.32 * 10) / 10,
    };
  }
  // Place scenic coastal trading stall & wooden pier near the lower beach cove (clear of raised terrace)
  const ang = ((island.seed % 360) * Math.PI) / 180;
  const dist = Math.max(3.6, island.radius * 0.62);
  return {
    localX: Math.round(Math.cos(ang) * dist * 10) / 10,
    localZ: Math.round(Math.sin(ang) * dist * 10) / 10,
  };
}

/**
 * Authoritative single-source-of-truth collider for an island:
 * - visualRadius: matches the rendered island mesh radius (1.0 * radius)
 * - coreRadius: walkable dry land & solid collision core (LAND_CORE_SCALE * radius)
 * - shoalRadius: outer shallow-water drag & debris deflection zone
 * - groundTopY: top surface height of the island mesh (used so players stand ON top, never sinking in!)
 * Sunk abandoned rafts (sinkProgress >= 0.85) no longer block or support movement.
 */
export function getIslandCollider(island: IslandEntity): IslandCollider {
  const sink = island.sinkProgress ?? 0;
  const active = sink < 0.85;
  const visualRadius = Math.max(2.2, island.radius);
  const coreRadius = Math.max(2.2, island.radius * ISLAND_COLLISION_CONFIG.LAND_CORE_SCALE);
  const shoalRadius = Math.max(visualRadius, coreRadius) + ISLAND_COLLISION_CONFIG.SHOAL_BUFFER;
  const groundTopY = ISLAND_COLLISION_CONFIG.ISLAND_GROUND_TOP_Y - sink * 0.95;
  return {
    island,
    wx: island.wx,
    wz: island.wz,
    visualRadius,
    coreRadius,
    shoalRadius,
    groundTopY,
    active,
  };
}

/**
 * Find the active dry island collider under a raft-local (lx, lz) point.
 * Single source of truth used by server simulation, client prediction, and renderer!
 */
export function getDryIslandAtLocal(
  lx: number,
  lz: number,
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
  islands: ReadonlyArray<IslandEntity>
): IslandCollider | null {
  const wp = localToOceanWorld(lx, lz, nav.raftX, nav.raftZ, nav.raftHeading);
  for (let i = 0; i < islands.length; i++) {
    const col = getIslandCollider(islands[i]);
    if (!col.active) continue;
    const dx = wp.wx - col.wx;
    const dz = wp.wz - col.wz;
    if (dx * dx + dz * dz < col.coreRadius * col.coreRadius) {
      return col;
    }
  }
  return null;
}

/**
 * Compute broadphase bounding radius of the raft from 1F foundations.
 */
export function computeRaftBoundingRadius(tiles: Iterable<TileState>): number {
  let maxR = TILE_SIZE * 1.4;
  for (const t of tiles) {
    if (t.floor !== 0) continue;
    const wc = tileToWorld(t.gx, t.gz);
    const d = Math.hypot(wc.x, wc.z) + ISLAND_COLLISION_CONFIG.TILE_COLLISION_RADIUS;
    if (d > maxR) maxR = d;
  }
  return maxR;
}

/**
 * Check whether an absolute ocean world point lies inside any active island's land core.
 */
export function isPointInsideIslandCore(
  wx: number,
  wz: number,
  islands: ReadonlyArray<IslandEntity>,
  extraMargin = 0
): IslandEntity | null {
  for (let i = 0; i < islands.length; i++) {
    const col = getIslandCollider(islands[i]);
    if (!col.active) continue;
    const lim = col.coreRadius + extraMargin;
    const dx = wx - col.wx;
    const dz = wz - col.wz;
    if (dx * dx + dz * dz < lim * lim) {
      return col.island;
    }
  }
  return null;
}

/**
 * Check whether placing a 1F foundation tile at (gx, gz) would overlap an active island's solid hull boundary.
 */
export function wouldTileOverlapIsland(
  gx: number,
  gz: number,
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
  islands: ReadonlyArray<IslandEntity>
): boolean {
  const wc = tileToWorld(gx, gz);
  const half = TILE_SIZE * 0.5;
  for (let i = 0; i < islands.length; i++) {
    const col = getIslandCollider(islands[i]);
    if (!col.active) continue;
    const iloc = oceanWorldToLocal(col.wx, col.wz, nav.raftX, nav.raftZ, nav.raftHeading);
    const cx = Math.max(wc.x - half, Math.min(iloc.lx, wc.x + half));
    const cz = Math.max(wc.z - half, Math.min(iloc.lz, wc.z + half));
    const aabbDist = Math.hypot(iloc.lx - cx, iloc.lz - cz);
    if (aabbDist < col.visualRadius + 0.06) return true;
    const centerDist = Math.hypot(iloc.lx - wc.x, iloc.lz - wc.z);
    if (centerDist < col.coreRadius + ISLAND_COLLISION_CONFIG.TILE_COLLISION_RADIUS) return true;
  }
  return false;
}

export interface RaftCollisionResult {
  collided: boolean;
  inShoal: boolean;
  nearestIslandClearance: number;
}

/**
 * Server-authoritative raft vs. island collision solver:
 * - Broadphase bounding circle filter against each active island
 * - Exact raft-local AABB (square foundation hull) + center-radius check against island boundary
 *   (transforms island center ONCE per island instead of per tile!)
 * - Normal push-out + tangential slide preserving partial current/steering flow
 * - Hard velocity lock when anchored or gently docked against shore (zero jitter!)
 */
export function resolveRaftIslandCollisions(
  nav: NavigationState,
  tiles: Map<string, TileState>,
  islands: ReadonlyArray<IslandEntity>,
  dt: number
): RaftCollisionResult {
  const baseTiles: Array<{ lx: number; lz: number }> = [];
  let raftOuterR = TILE_SIZE * 1.4;
  for (const t of tiles.values()) {
    if (t.floor !== 0) continue;
    const wc = tileToWorld(t.gx, t.gz);
    baseTiles.push({ lx: wc.x, lz: wc.z });
    const d = Math.hypot(wc.x, wc.z) + ISLAND_COLLISION_CONFIG.TILE_COLLISION_RADIUS;
    if (d > raftOuterR) raftOuterR = d;
  }

  let collided = false;
  let inShoal = false;
  let nearestIslandClearance = Infinity;

  // Gather candidate islands via broadphase first
  const candidates: IslandCollider[] = [];
  for (let i = 0; i < islands.length; i++) {
    const col = getIslandCollider(islands[i]);
    if (!col.active) continue;
    const distCenter = Math.hypot(nav.raftX - col.wx, nav.raftZ - col.wz);
    const roughClearance = distCenter - raftOuterR - col.visualRadius;
    if (roughClearance < nearestIslandClearance) {
      nearestIslandClearance = roughClearance;
    }
    if (distCenter <= raftOuterR + col.shoalRadius + 2.5) {
      candidates.push(col);
    }
  }

  if (candidates.length === 0) {
    return { collided: false, inShoal: false, nearestIslandClearance };
  }

  const halfTile = TILE_SIZE * 0.5;
  const cosH = Math.cos(nav.raftHeading);
  const sinH = Math.sin(nav.raftHeading);

  // Up to 2 projection passes in case the raft touches two nearby islands
  let dampedVelocity = false;
  for (let pass = 0; pass < 2; pass++) {
    let passCollided = false;

    for (let ci = 0; ci < candidates.length; ci++) {
      const col = candidates[ci];
      const iloc = oceanWorldToLocal(col.wx, col.wz, nav.raftX, nav.raftZ, nav.raftHeading);
      const centerSolidLimit = col.coreRadius + ISLAND_COLLISION_CONFIG.TILE_COLLISION_RADIUS;
      const aabbSolidLimit = col.coreRadius + 0.08;
      const shoalLimit = col.shoalRadius + ISLAND_COLLISION_CONFIG.TILE_COLLISION_RADIUS;

      let maxPen = 0;
      let bestNxLocal = 0;
      let bestNzLocal = 0;
      let minTileClearance = Infinity;

      for (let i = 0; i < baseTiles.length; i++) {
        const bt = baseTiles[i];
        // 1. Exact circle vs square-tile AABB check (prevents tile corners clipping island land!)
        const closestX = Math.max(bt.lx - halfTile, Math.min(iloc.lx, bt.lx + halfTile));
        const closestZ = Math.max(bt.lz - halfTile, Math.min(iloc.lz, bt.lz + halfTile));
        const adx = closestX - iloc.lx;
        const adz = closestZ - iloc.lz;
        const aabbDist = Math.hypot(adx, adz);
        const aabbPen = aabbSolidLimit - aabbDist;

        // 2. Center-to-center circle check (strictly enforces coreRadius + TILE_COLLISION_RADIUS)
        const cdx = bt.lx - iloc.lx;
        const cdz = bt.lz - iloc.lz;
        const centerDist = Math.hypot(cdx, cdz);
        const centerPen = centerSolidLimit - centerDist;

        const tileClearance = Math.min(aabbDist - aabbSolidLimit, centerDist - centerSolidLimit);
        if (tileClearance < minTileClearance) minTileClearance = tileClearance;
        if (centerDist < shoalLimit) inShoal = true;

        const pen = Math.max(aabbPen, centerPen);
        if (pen > maxPen) {
          maxPen = pen;
          if (centerDist > 1e-4) {
            bestNxLocal = cdx / centerDist;
            bestNzLocal = cdz / centerDist;
          } else if (aabbDist > 1e-4) {
            bestNxLocal = adx / aabbDist;
            bestNzLocal = adz / aabbDist;
          } else {
            const rdx = -iloc.lx;
            const rdz = -iloc.lz;
            const rd = Math.hypot(rdx, rdz);
            bestNxLocal = rd > 1e-4 ? rdx / rd : 0;
            bestNzLocal = rd > 1e-4 ? rdz / rd : -1;
          }
        }
      }

      if (minTileClearance < nearestIslandClearance) {
        nearestIslandClearance = minTileClearance;
      }

      if (maxPen > 0) {
        collided = true;
        passCollided = true;

        // Convert raft-local outward normal to ocean-world normal
        const bestNx = bestNxLocal * cosH - bestNzLocal * sinH;
        const bestNz = bestNxLocal * sinH + bestNzLocal * cosH;

        // 1. Authoritative normal push-out
        const push = maxPen + ISLAND_COLLISION_CONFIG.PUSH_OUT_EPS;
        nav.raftX += bestNx * push;
        nav.raftZ += bestNz * push;

        // 2. Velocity response: lock completely if anchored; otherwise strip inward normal & slide tangentially
        if (nav.anchored) {
          nav.raftVx = 0;
          nav.raftVz = 0;
          nav.raftSpeed = 0;
        } else {
          const vn = nav.raftVx * bestNx + nav.raftVz * bestNz;
          if (vn < 0) {
            const tvx = nav.raftVx - vn * bestNx;
            const tvz = nav.raftVz - vn * bestNz;
            // Time-step invariant tangential slide damping (prevents brick-wall sticking on angled shores)
            const keep = dampedVelocity
              ? 1.0
              : Math.pow(ISLAND_COLLISION_CONFIG.TANGENTIAL_SLIDE_KEEP, Math.max(0.2, dt * 4.5));
            dampedVelocity = true;
            nav.raftVx = tvx * keep;
            nav.raftVz = tvz * keep;
          }
          nav.raftSpeed = Math.hypot(nav.raftVx, nav.raftVz);
          if (nav.raftSpeed < ISLAND_COLLISION_CONFIG.DOCKED_SPEED_LOCK * 0.5) {
            nav.raftVx = 0;
            nav.raftVz = 0;
            nav.raftSpeed = 0;
          }
        }
      }
    }

    if (!passCollided) break;
  }

  // Smooth shoal drag when gliding near shore without colliding
  if (inShoal && !nav.anchored) {
    const drag = Math.exp(-ISLAND_COLLISION_CONFIG.SHOAL_DRAG_RATE * dt);
    nav.raftVx *= drag;
    nav.raftVz *= drag;
    nav.raftSpeed = Math.hypot(nav.raftVx, nav.raftVz);
  }

  return { collided, inShoal, nearestIslandClearance };
}

/** Solid obstacle collision radius for non-harvested island props. */
export function getWorldNodeColliderRadius(kind: WorldNode['kind']): number {
  switch (kind) {
    case 'vineBarrier':
      return 0.95;
    case 'pillarTarget':
      return 0.88;
    case 'caveEntrance':
      return 0.86;
    case 'campfire':
      return 0.56;
    case 'palm':
    case 'mango':
    case 'pine':
    case 'bananaTree':
      return 0.42;
    case 'stone':
      return 0.52;
    default:
      return 0;
  }
}

/**
 * Single source of truth for ALL solid ground obstacles on an island (in island-local coordinates):
 * - Radar tower / story monument / natural stone cairn base (matches WorldRenderExtension landmark position)
 * - Trading Post kiosk base (matches getTradingPostOffset)
 * - Non-harvested above-ground solid props (trees, vine barriers, stone pillars)
 * Shared identically by server movement, client prediction, and bird perch clearance checks!
 */
export function getIslandSolidObstacles(island: IslandEntity): IslandSolidObstacle[] {
  const out: IslandSolidObstacle[] = [];
  const col = getIslandCollider(island);
  if (!col.active) return out;

  // 1. Landmark / Radar Tower base / Cairn / Totem (matches WorldRenderExtension lmOffsetZ)
  if (island.biome !== 'ocean') {
    const lmOffsetZ = island.storyId ? -island.radius * 0.24 : -island.radius * 0.12;
    const lmRadius = island.storyId === 'radioTower' ? 1.15 : island.storyId ? 1.1 : 0.88;
    out.push({
      localX: 0,
      localZ: lmOffsetZ,
      radius: lmRadius,
      kind: island.storyId ? 'landmark' : 'stoneRing',
    });
  }

  // 2. Trading Post kiosk base (kept clear of storyConsole at (0, -2))
  if (island.hasTradingPost) {
    const tp = getTradingPostOffset(island);
    out.push({
      localX: tp.localX,
      localZ: tp.localZ,
      radius: 0.82,
      kind: 'tradingPost',
    });
  }

  // 3. Above-ground solid WorldNodes (trees, vine barriers, above-ground stone/pillars)
  for (let i = 0; i < island.nodes.length; i++) {
    const node = island.nodes[i];
    if (node.harvested || node.submerged) continue;
    const r = getWorldNodeColliderRadius(node.kind);
    if (r <= 0) continue;
    const kind: IslandSolidObstacle['kind'] =
      node.kind === 'vineBarrier'
        ? 'vineBarrier'
        : node.kind === 'pillarTarget'
          ? 'pillarTarget'
          : node.kind === 'stone'
            ? 'stone'
            : 'tree';
    out.push({
      localX: node.localX,
      localZ: node.localZ,
      radius: r,
      kind,
    });
  }

  return out;
}

/**
 * Validate whether an island-local point has at least `minClearance` margin from all solid ground obstacles
 * AND sits safely inside the walkable island land core.
 */
export function hasIslandObstacleClearance(
  island: IslandEntity,
  localX: number,
  localZ: number,
  minClearance = 1.15
): boolean {
  const col = getIslandCollider(island);
  if (!col.active) return false;
  const maxR = Math.max(1.2, col.coreRadius - Math.max(0.7, minClearance * 0.6));
  if (localX * localX + localZ * localZ > maxR * maxR) return false;

  const obstacles = getIslandSolidObstacles(island);
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    const sep = ob.radius + minClearance;
    const dx = localX - ob.localX;
    const dz = localZ - ob.localZ;
    if (dx * dx + dz * dz < sep * sep) return false;
  }
  return true;
}

/**
 * Deterministically select a valid landing/perching point on an island that respects `minClearance`
 * against all landmarks, stone rings, radar tower base, trading post, and trees.
 * Returns null if no clear landing spot exists (caller should keep bird cruising).
 */
export function findSafeIslandPerchPoint(
  island: IslandEntity,
  minClearance = 1.15,
  preferAngle = 0
): { localX: number; localZ: number; wx: number; wz: number } | null {
  const col = getIslandCollider(island);
  if (!col.active) return null;
  const radii = [col.coreRadius * 0.62, col.coreRadius * 0.45, col.coreRadius * 0.76, col.coreRadius * 0.28];
  const steps = 16;
  for (let ri = 0; ri < radii.length; ri++) {
    const r = radii[ri];
    for (let si = 0; si < steps; si++) {
      const ang = preferAngle + (si / steps) * Math.PI * 2;
      const lx = Math.cos(ang) * r;
      const lz = Math.sin(ang) * r;
      if (hasIslandObstacleClearance(island, lx, lz, minClearance)) {
        return {
          localX: lx,
          localZ: lz,
          wx: island.wx + lx,
          wz: island.wz + lz,
        };
      }
    }
  }
  return null;
}

/** Legacy single-wall-per-tile station check (new walls live in TileState.edgeWalls). */
export function isBlockingStationTile(tile: TileState | undefined): boolean {
  if (!tile || !tile.station) return false;
  if (tile.station === 'wallWood' || tile.station === 'wallWindow' || tile.station === 'fence') {
    return true;
  }
  if (tile.station === 'wallDoor' && !tile.stationToggle) {
    return true;
  }
  return false;
}

/**
 * Visual body clearance from a wall plane.
 * Walls are thin tile-edge segments (1.84m wide, 0.12m thick), so collision uses a capsule around the
 * exact edge segment instead of blocking the whole 2m tile square — matching the rendered wall plane.
 */
export const WALL_BLOCK_MARGIN = 0.58;

/** Default circle solid radius for non-walkable stations without an explicit colliderRadius. */
export const STATION_SOLID_RADIUS = 0;

/**
 * Authoritative SSOT solid collision radius for a station center collider (meters).
 * Returns 0 for walkable stations and edge walls (walls use WALL_BLOCK_MARGIN capsule checks).
 */
export function getStationColliderRadius(kind: StationKind): number {
  const meta = STATION_META[kind];
  if (!meta || meta.walkable || meta.isWall) return 0;
  if (typeof meta.colliderRadius === 'number') {
    return Math.max(0, meta.colliderRadius);
  }
  return STATION_SOLID_RADIUS;
}

/** Maximum penetration depth (0 = clean) of the player body circle into nearby blocking wall edges. */
function wallPenetrationDepth(
  x: number,
  z: number,
  floor: FloorLevel,
  _curGx: number,
  _curGz: number,
  getTile: (gx: number, gz: number, floor: FloorLevel) => TileState | undefined
): number {
  const { gx: cgx, gz: cgz } = worldToTile(x, z);
  let maxPen = 0;
  for (let gx = cgx - 1; gx <= cgx + 1; gx++) {
    for (let gz = cgz - 1; gz <= cgz + 1; gz++) {
      const tile = getTile(gx, gz, floor);
      if (!tile) continue;
      const entries = getEdgeWallEntries(tile);
      for (let i = 0; i < entries.length; i++) {
        const w = entries[i].wall;
        if (w.kind === 'wallDoor' && w.toggle) continue;
        const d = distanceToWallSegment(gx, gz, entries[i].edge, x, z);
        const pen = WALL_BLOCK_MARGIN - d;
        if (pen > maxPen) maxPen = pen;
      }
    }
  }
  return maxPen;
}

/**
 * True when the player body circle overlaps a blocking wall/door/fence edge (with visual body clearance).
 * Shared by server authority and client prediction; walls on all nearby tiles are checked so the
 * character sprite never clips into wall planes or closed doors.
 */
export function isPositionBlockedByWallShared(
  x: number,
  z: number,
  floor: FloorLevel,
  curGx: number,
  curGz: number,
  getTile: (gx: number, gz: number, floor: FloorLevel) => TileState | undefined
): boolean {
  return wallPenetrationDepth(x, z, floor, curGx, curGz, getTile) > 0.0001;
}

/**
 * Resolve solid non-walkable station colliders (chests, smelters, tanks, turbines...)
 * as world-space circles centered on their host tile using per-station SSOT radii from
 * STATION_META, so players slide smoothly around bulky structures while walking freely
 * over/through simple facilities (grill, purifier, fireplace, sail, plots, lantern, etc.).
 */
function resolveSolidStationCollisions(
  x: number,
  z: number,
  floor: FloorLevel,
  getTile: (gx: number, gz: number, floor: FloorLevel) => TileState | undefined
): { x: number; z: number } {
  const wallPenAt = (px: number, pz: number): number => {
    const { gx, gz } = worldToTile(px, pz);
    return wallPenetrationDepth(px, pz, floor, gx, gz, getTile);
  };
  let currentWallPen = wallPenAt(x, z);
  const { gx: cgx, gz: cgz } = worldToTile(x, z);
  for (let gx = cgx - 1; gx <= cgx + 1; gx++) {
    for (let gz = cgz - 1; gz <= cgz + 1; gz++) {
      const t = getTile(gx, gz, floor);
      if (!t || !t.station) continue;
      if (isBlockingStationTile(t)) continue;
      const stationRadius = getStationColliderRadius(t.station);
      if (stationRadius <= 0) continue;
      const minSep = stationRadius + PLAYER_RADIUS;
      const c = tileToWorld(gx, gz);
      let dx = x - c.x;
      let dz = z - c.z;
      let d2 = dx * dx + dz * dz;
      if (d2 >= minSep * minSep) continue;
      if (d2 < 1e-6) {
        dx = 0;
        dz = 1;
        d2 = 1;
      }
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const nz = dz / d;
      const px = c.x + nx * (minSep + 0.005);
      const pz = c.z + nz * (minSep + 0.005);
      // Never let station push-out eject the player across a wall (e.g. pillar/wall squeeze
      // near the raft edge): reject any push that increases wall penetration.
      const pushedPen = wallPenAt(px, pz);
      if (pushedPen > currentWallPen + 0.0001) continue;
      x = px;
      z = pz;
      currentWallPen = pushedPen;
    }
  }
  return { x, z };
}

export interface PlayerMoveStepInput {
  x: number;
  z: number;
  floor: FloorLevel;
  diving: boolean;
  mx: number;
  mz: number;
  diveHeld?: boolean;
  equipment: PlayerEquipment;
  dt: number;
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>;
  islands: ReadonlyArray<IslandEntity>;
  getTile: (gx: number, gz: number, floor: FloorLevel) => TileState | undefined;
}

export interface PlayerMoveStepResult {
  x: number;
  z: number;
  vx: number;
  vz: number;
  floor: FloorLevel;
  inWater: boolean;
  diving: boolean;
  surface: SurfaceZone;
  moved: boolean;
  onIsland: IslandCollider | null;
}

/**
 * Shared deterministic player movement & collision solver executed identically
 * by both the authoritative server (RaftSimulation) and client-side prediction!
 * Guarantees:
 * - Walls / fences / closed doors slide cleanly
 * - Diving players NEVER clip inside an island's solid underwater rock core
 * - Land players slide smoothly around tree trunks / vine barriers / pillars
 * - Leaving 2F deck edge drops cleanly to 1F / water
 * - Mutual-exclusion 4-zone surface state machine (deck / island / shallow / deep)
 * - Entering/exiting island shore and raft deck stays jitter-free
 */
export function resolvePlayerMovementShared(inp: PlayerMoveStepInput): PlayerMoveStepResult {
  let x = inp.x;
  let z = inp.z;
  let floor = inp.floor;
  let diving = inp.diving;

  // Walkability SSOT: a 2F tile is only standable while its supporting 1F foundation exists.
  const tileAt = (px: number, pz: number, fl: FloorLevel) => {
    const { gx, gz } = worldToTile(px, pz);
    const tile = inp.getTile(gx, gz, fl);
    if (!tile) return undefined;
    if (fl === 1 && !inp.getTile(gx, gz, 0)) return undefined;
    return tile;
  };
  // A 2F slab missing its 1F foundation below is an invalid orphan: never allow stepping onto it.
  const isOrphanUpperAt = (px: number, pz: number): boolean => {
    const { gx, gz } = worldToTile(px, pz);
    return Boolean(inp.getTile(gx, gz, 1)) && !inp.getTile(gx, gz, 0);
  };

  if (floor === 1 && !tileAt(x, z, 1)) {
    floor = 0;
  }

  let curTile = tileAt(x, z, floor);
  let onIsland = !curTile && floor === 0 ? getDryIslandAtLocal(x, z, inp.nav, inp.islands) : null;
  // Mutual exclusion: deck & dry island never allow diving; diving players stay underwater
  // and are pushed outside island core below so they never flicker between deep & island.
  let inWater = !curTile && (!onIsland || diving);
  if (!inWater) {
    diving = false;
  }

  let mx = inp.mx;
  let mz = inp.mz;
  let vx = 0;
  let vz = 0;
  let moved = false;

  const mlen = Math.hypot(mx, mz);
  if (mlen > 0.01) {
    moved = true;
    mx /= mlen;
    mz /= mlen;
    const speedBase = inWater
      ? (diving ? PLAYER_SPEED_DIVING : PLAYER_SPEED_WATER) * (1 + getPlayerSwimBonus(inp.equipment))
      : PLAYER_SPEED_RAFT;
    const curCoords = worldToTile(x, z);
    const nextX = Math.max(-260, Math.min(260, x + mx * speedBase * inp.dt));
    const nextZ = Math.max(-260, Math.min(260, z + mz * speedBase * inp.dt));

    // Allow escaping if already touching/overlapping a blocking tile (e.g. legacy save, teleported by boat rotate),
    // otherwise strictly reject moves that increase penetration so walls slide cleanly with zero clipping.
    const penBefore = wallPenetrationDepth(x, z, floor, curCoords.gx, curCoords.gz, inp.getTile);
    const penX = wallPenetrationDepth(nextX, z, floor, curCoords.gx, curCoords.gz, inp.getTile);
    const blockedUpperX = floor === 1 && isOrphanUpperAt(nextX, z);
    const canStepX =
      !blockedUpperX &&
      (penX <= 0.0001 || (penBefore > 0.0001 ? penX <= penBefore + 0.0001 : penX < penBefore - 0.0001));
    if (canStepX) {
      x = nextX;
      vx = mx * speedBase;
    }
    const penNow = wallPenetrationDepth(x, z, floor, curCoords.gx, curCoords.gz, inp.getTile);
    const penZ = wallPenetrationDepth(x, nextZ, floor, curCoords.gx, curCoords.gz, inp.getTile);
    const blockedUpperZ = floor === 1 && isOrphanUpperAt(x, nextZ);
    const canStepZ =
      !blockedUpperZ &&
      (penZ <= 0.0001 || (penNow > 0.0001 ? penZ <= penNow + 0.0001 : penZ < penNow - 0.0001));
    if (canStepZ) {
      z = nextZ;
      vz = mz * speedBase;
    }
    if (moved) {
      const resolved = resolveSolidStationCollisions(x, z, floor, inp.getTile);
      x = resolved.x;
      z = resolved.z;
    }
  }

  // Enforce island underwater exclusion (when diving) and island solid prop collision (when ashore)
  for (let i = 0; i < inp.islands.length; i++) {
    const isl = inp.islands[i];
    const col = getIslandCollider(isl);
    if (!col.active) continue;
    const iloc = oceanWorldToLocal(col.wx, col.wz, inp.nav.raftX, inp.nav.raftZ, inp.nav.raftHeading);
    const dx = x - iloc.lx;
    const dz = z - iloc.lz;
    const roughLim = col.shoalRadius + 2.0;
    if (dx * dx + dz * dz > roughLim * roughLim) continue;

    const dist = Math.hypot(dx, dz);

    // 1. Diving players cannot swim inside solid island land mass — smoothly push outward around shore
    if (diving) {
      const diveLim = col.coreRadius + PLAYER_RADIUS;
      if (dist < diveLim) {
        const nx = dist > 1e-4 ? dx / dist : 1;
        const nz = dist > 1e-4 ? dz / dist : 0;
        x = iloc.lx + nx * (diveLim + 0.02);
        z = iloc.lz + nz * (diveLim + 0.02);
        const vn = vx * nx + vz * nz;
        if (vn < 0) {
          vx -= vn * nx;
          vz -= vn * nz;
        }
      }
      continue;
    }

    // 2. Unified solid island obstacles (radar tower base, landmarks, stone rings, trading post, vine barriers, trees)
    if (moved && dist < col.coreRadius + 3.0) {
      const obstacles = getIslandSolidObstacles(isl);
      let curWallPen = (() => {
        const cc = worldToTile(x, z);
        return wallPenetrationDepth(x, z, floor, cc.gx, cc.gz, inp.getTile);
      })();
      for (let oi = 0; oi < obstacles.length; oi++) {
        const ob = obstacles[oi];
        const ox = iloc.lx + ob.localX;
        const oz = iloc.lz + ob.localZ;
        const ndx = x - ox;
        const ndz = z - oz;
        const minSep = ob.radius + PLAYER_RADIUS;
        const d2 = ndx * ndx + ndz * ndz;
        if (d2 < minSep * minSep && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const nx = ndx / d;
          const nz = ndz / d;
          const px = ox + nx * minSep;
          const pz = oz + nz * minSep;
          const cc = worldToTile(px, pz);
          const pushedPen = wallPenetrationDepth(px, pz, floor, cc.gx, cc.gz, inp.getTile);
          if (pushedPen > curWallPen + 0.0001) continue;
          x = px;
          z = pz;
          curWallPen = pushedPen;
          const vn = vx * nx + vz * nz;
          if (vn < 0) {
            vx -= vn * nx;
            vz -= vn * nz;
          }
        }
      }
    }
  }

  // Re-evaluate final deck / island / shallow / deep surface state after collision projection
  if (floor === 1 && !tileAt(x, z, 1)) {
    floor = 0;
  }
  curTile = tileAt(x, z, floor);
  onIsland = !curTile && floor === 0 && !diving ? getDryIslandAtLocal(x, z, inp.nav, inp.islands) : null;
  inWater = !curTile && !onIsland;
  if (!inWater) {
    diving = false;
  }

  const surface: SurfaceZone = curTile
    ? 'deck'
    : onIsland
      ? 'island'
      : diving
        ? 'deep'
        : 'shallow';

  return { x, z, vx, vz, floor, inWater, diving, surface, moved, onIsland };
}

export interface IslandWorldMoveInput {
  wx: number;
  wz: number;
  mx: number;
  mz: number;
  raftHeading: number;
  dt: number;
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>;
  islands: ReadonlyArray<IslandEntity>;
  getTile: (gx: number, gz: number, floor: FloorLevel) => TileState | undefined;
}

export interface IslandWorldMoveResult {
  wx: number;
  wz: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  floor: FloorLevel;
  inWater: boolean;
  diving: boolean;
  surface: SurfaceZone;
  moved: boolean;
  onIsland: IslandCollider | null;
}

/**
 * Pure world/island-coordinate movement & obstacle collision solver for players ashore.
 * Completely independent of raftX/raftZ/raftVx/raftVz so drifting unanchored rafts NEVER
 * inject velocity or trigger rubberband pullbacks while exploring an island!
 */
export function resolvePlayerMovementWorldShared(inp: IslandWorldMoveInput): IslandWorldMoveResult {
  let wx = inp.wx;
  let wz = inp.wz;
  let vx = 0;
  let vz = 0;
  let moved = false;

  let mx = inp.mx;
  let mz = inp.mz;
  const mlen = Math.hypot(mx, mz);
  if (mlen > 0.01 && inp.dt > 0) {
    moved = true;
    mx /= mlen;
    mz /= mlen;
    const speedBase = PLAYER_SPEED_RAFT;
    const cosH = Math.cos(inp.raftHeading);
    const sinH = Math.sin(inp.raftHeading);
    const wmx = mx * cosH - mz * sinH;
    const wmz = mx * sinH + mz * cosH;
    wx += wmx * speedBase * inp.dt;
    wz += wmz * speedBase * inp.dt;
    vx = mx * speedBase;
    vz = mz * speedBase;
  }

  // Collide against ALL solid obstacles on nearby islands in stationary world space
  if (moved) {
    for (let i = 0; i < inp.islands.length; i++) {
      const isl = inp.islands[i];
      const col = getIslandCollider(isl);
      if (!col.active) continue;
      const dx = wx - col.wx;
      const dz = wz - col.wz;
      const roughLim = col.coreRadius + 3.0;
      if (dx * dx + dz * dz > roughLim * roughLim) continue;

      const obstacles = getIslandSolidObstacles(isl);
      for (let oi = 0; oi < obstacles.length; oi++) {
        const ob = obstacles[oi];
        const ox = col.wx + ob.localX;
        const oz = col.wz + ob.localZ;
        const ndx = wx - ox;
        const ndz = wz - oz;
        const minSep = ob.radius + PLAYER_RADIUS;
        const d2 = ndx * ndx + ndz * ndz;
        if (d2 < minSep * minSep && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const nx = ndx / d;
          const nz = ndz / d;
          wx = ox + nx * minSep;
          wz = oz + nz * minSep;
        }
      }
    }
  }

  // Project back to raft-local only for tile/render view
  const loc = oceanWorldToLocal(wx, wz, inp.nav.raftX, inp.nav.raftZ, inp.nav.raftHeading);
  const { gx, gz } = worldToTile(loc.lx, loc.lz);
  const curTile = inp.getTile(gx, gz, 0);

  let onIsland: IslandCollider | null = null;
  if (!curTile) {
    for (let i = 0; i < inp.islands.length; i++) {
      const col = getIslandCollider(inp.islands[i]);
      if (!col.active) continue;
      const dx = wx - col.wx;
      const dz = wz - col.wz;
      if (dx * dx + dz * dz < col.coreRadius * col.coreRadius) {
        onIsland = col;
        break;
      }
    }
  }

  const inWater = !curTile && !onIsland;
  const surface: SurfaceZone = curTile ? 'deck' : onIsland ? 'island' : 'shallow';

  return {
    wx,
    wz,
    x: loc.lx,
    z: loc.lz,
    vx,
    vz,
    floor: 0,
    inWater,
    diving: false,
    surface,
    moved,
    onIsland,
  };
}

/**
 * Filter active islands close enough to interact with debris or sharks (broadphase).
 */
export function collectNearbyIslandColliders(
  nav: NavigationState,
  islands: ReadonlyArray<IslandEntity>,
  maxRange = 75
): IslandCollider[] {
  const out: IslandCollider[] = [];
  for (let i = 0; i < islands.length; i++) {
    const col = getIslandCollider(islands[i]);
    if (!col.active) continue;
    const dx = col.wx - nav.raftX;
    const dz = col.wz - nav.raftZ;
    const lim = maxRange + col.shoalRadius;
    if (dx * dx + dz * dz <= lim * lim) {
      out.push(col);
    }
  }
  return out;
}

/**
 * Resolve debris vs. island boundary interaction:
 * - Deflects around shoal margin along ocean current tangent
 * - Strictly ejects any debris penetrating visual or solid land core (never passes through islands!)
 * - Returns 'recycle' if debris remains stranded head-on on a beach past timeout
 */
export function resolveDebrisIslandCollision(
  d: DebrisItem,
  nav: NavigationState,
  nearbyColliders: ReadonlyArray<IslandCollider>,
  flowLocal: { fx: number; fz: number },
  dt: number
): 'ok' | 'recycle' {
  if (nearbyColliders.length === 0) {
    if (d.strandedTime) d.strandedTime = 0;
    return 'ok';
  }

  const wpos = localToOceanWorld(d.x, d.z, nav.raftX, nav.raftZ, nav.raftHeading);
  const cosH = Math.cos(nav.raftHeading);
  const sinH = Math.sin(nav.raftHeading);
  const flowWx = flowLocal.fx * cosH - flowLocal.fz * sinH;
  const flowWz = flowLocal.fx * sinH + flowLocal.fz * cosH;

  let touchedSolid = false;

  for (let i = 0; i < nearbyColliders.length; i++) {
    const col = nearbyColliders[i];
    const dx = wpos.wx - col.wx;
    const dz = wpos.wz - col.wz;
    const dist = Math.hypot(dx, dz);
    const outerBoundary = Math.max(col.coreRadius, col.visualRadius);
    const solidLimit = outerBoundary + ISLAND_COLLISION_CONFIG.DEBRIS_RADIUS;
    const deflectLimit = outerBoundary + ISLAND_COLLISION_CONFIG.DEBRIS_SHOAL_MARGIN;

    if (dist >= deflectLimit) continue;

    const nx = dist > 1e-4 ? dx / dist : 1;
    const nz = dist > 1e-4 ? dz / dist : 0;

    // Pick tangent direction aligned with current flow (deterministic tie-break by debris id)
    let tx = -nz;
    let tz = nx;
    const dotFlow = tx * flowWx + tz * flowWz;
    if (dotFlow < -0.05 || (Math.abs(dotFlow) <= 0.05 && d.id % 2 === 0)) {
      tx = -tx;
      tz = -tz;
    }

    if (dist < solidLimit) {
      touchedSolid = true;
      // Push strictly outside island visual & solid core
      const outWx = col.wx + nx * (solidLimit + 0.08);
      const outWz = col.wz + nz * (solidLimit + 0.08);
      const loc = oceanWorldToLocal(outWx, outWz, nav.raftX, nav.raftZ, nav.raftHeading);
      d.x = loc.lx;
      d.z = loc.lz;

      // Redirect velocity along shore tangent + gentle outward push
      const outVxW = tx * ISLAND_COLLISION_CONFIG.DEBRIS_DEFLECT_SPEED + nx * 0.45;
      const outVzW = tz * ISLAND_COLLISION_CONFIG.DEBRIS_DEFLECT_SPEED + nz * 0.45;
      const cosNeg = Math.cos(-nav.raftHeading);
      const sinNeg = Math.sin(-nav.raftHeading);
      d.vx = outVxW * cosNeg - outVzW * sinNeg;
      d.vz = outVxW * sinNeg + outVzW * cosNeg;

      // If pinned head-on against windward shore, count strand time for clean recycling
      const inwardFlow = -(flowWx * nx + flowWz * nz);
      if (inwardFlow > 0.25) {
        d.strandedTime = (d.strandedTime ?? 0) + dt;
        if (d.strandedTime >= ISLAND_COLLISION_CONFIG.DEBRIS_STRAND_TIMEOUT) {
          return 'recycle';
        }
      }
    } else {
      // Shoal deflection zone: smoothly steer around island contour
      const proximity = 1 - (dist - solidLimit) / Math.max(0.1, deflectLimit - solidLimit);
      const steerWx = (tx * ISLAND_COLLISION_CONFIG.DEBRIS_DEFLECT_SPEED + nx * 0.55) * proximity;
      const steerWz = (tz * ISLAND_COLLISION_CONFIG.DEBRIS_DEFLECT_SPEED + nz * 0.55) * proximity;
      const cosNeg = Math.cos(-nav.raftHeading);
      const sinNeg = Math.sin(-nav.raftHeading);
      const slx = steerWx * cosNeg - steerWz * sinNeg;
      const slz = steerWx * sinNeg + steerWz * cosNeg;
      d.vx += slx * dt * 3.2;
      d.vz += slz * dt * 3.2;
    }
  }

  if (!touchedSolid && d.strandedTime) {
    d.strandedTime = Math.max(0, d.strandedTime - dt * 0.5);
  }

  return 'ok';
}
