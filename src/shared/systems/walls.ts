import { TILE_SIZE, tileKey, tileToWorld } from '../constants.js';
import type { EdgeWallState, FloorLevel, TileState, WallEdge, WallKind } from '../types.js';
import { buildRotationQuarter } from './blueprints.js';

export const WALL_KINDS: ReadonlyArray<WallKind> = ['wallWood', 'wallWindow', 'wallDoor', 'fence'];

const WALL_KIND_SET = new Set<string>(WALL_KINDS);

export function isWallKind(kind: unknown): kind is WallKind {
  return typeof kind === 'string' && WALL_KIND_SET.has(kind);
}

/** Edge normals indexed by quarter-turn: 0=+Z, 1=+X, 2=-Z, 3=-X (matches render yaw). */
export const WALL_EDGE_NORMALS: ReadonlyArray<{ nx: number; nz: number }> = [
  { nx: 0, nz: 1 },
  { nx: 1, nz: 0 },
  { nx: 0, nz: -1 },
  { nx: -1, nz: 0 },
];

/** Edge tangents (perpendicular to normals) along the tile boundary. */
export const WALL_EDGE_TANGENTS: ReadonlyArray<{ tx: number; tz: number }> = [
  { tx: 1, tz: 0 },
  { tx: 0, tz: -1 },
  { tx: -1, tz: 0 },
  { tx: 0, tz: 1 },
];

export function wallEdgeFromRotation(rotation: number): WallEdge {
  return buildRotationQuarter(Number.isFinite(rotation) ? rotation : 0);
}

export function wallRotationFromEdge(edge: WallEdge): number {
  return edge * (Math.PI / 2);
}

function ensureSlots(tile: TileState): Array<EdgeWallState | null> {
  if (!Array.isArray(tile.edgeWalls) || tile.edgeWalls.length !== 4) {
    const next: Array<EdgeWallState | null> = [null, null, null, null];
    if (Array.isArray(tile.edgeWalls)) {
      for (let i = 0; i < 4 && i < tile.edgeWalls.length; i++) {
        const w = tile.edgeWalls[i];
        if (w && isWallKind(w.kind)) next[i] = w;
      }
    }
    tile.edgeWalls = next;
  }
  return tile.edgeWalls;
}

/** Migrate legacy single-wall-per-tile station data into the 4-edge wall array. */
export function migrateLegacyWall(tile: TileState): void {
  const slots = ensureSlots(tile);
  if (!isWallKind(tile.station)) return;
  const edge = wallEdgeFromRotation(tile.stationRotation);
  if (!slots[edge]) {
    slots[edge] = { kind: tile.station, toggle: Boolean(tile.stationToggle) };
  }
  tile.station = null;
  tile.stationState = 'idle';
  tile.stationToggle = false;
}

/** Clone & sanitize edge-wall data (used by save/load without aliasing mutable objects). */
export function cloneEdgeWalls(tile: TileState): Array<EdgeWallState | null> {
  const slots: Array<EdgeWallState | null> = [null, null, null, null];
  if (Array.isArray(tile.edgeWalls)) {
    for (let i = 0; i < 4 && i < tile.edgeWalls.length; i++) {
      const w = tile.edgeWalls[i];
      if (w && isWallKind(w.kind)) slots[i] = { kind: w.kind, toggle: Boolean(w.toggle) };
    }
  }
  if (isWallKind(tile.station)) {
    const edge = wallEdgeFromRotation(tile.stationRotation);
    if (!slots[edge]) slots[edge] = { kind: tile.station, toggle: Boolean(tile.stationToggle) };
  }
  return slots;
}

/** Read a wall on a specific edge, with transparent legacy fallback for old tests/saves. */
export function getEdgeWall(tile: TileState | undefined, edge: WallEdge): EdgeWallState | null {
  if (!tile) return null;
  const slot = Array.isArray(tile.edgeWalls) ? tile.edgeWalls[edge] : null;
  if (slot && isWallKind(slot.kind)) return slot;
  if (isWallKind(tile.station) && wallEdgeFromRotation(tile.stationRotation) === edge) {
    return { kind: tile.station, toggle: Boolean(tile.stationToggle) };
  }
  return null;
}

export interface EdgeWallEntry {
  edge: WallEdge;
  wall: EdgeWallState;
}

/** All walls present on a tile (up to 4, one per edge). */
export function getEdgeWallEntries(tile: TileState): EdgeWallEntry[] {
  const out: EdgeWallEntry[] = [];
  const seen = new Set<number>();
  if (Array.isArray(tile.edgeWalls)) {
    for (let e = 0; e < 4 && e < tile.edgeWalls.length; e++) {
      const w = tile.edgeWalls[e];
      if (w && isWallKind(w.kind)) {
        out.push({ edge: e as WallEdge, wall: w });
        seen.add(e);
      }
    }
  }
  if (isWallKind(tile.station)) {
    const e = wallEdgeFromRotation(tile.stationRotation);
    if (!seen.has(e)) {
      out.push({ edge: e, wall: { kind: tile.station, toggle: Boolean(tile.stationToggle) } });
    }
  }
  return out;
}

/** Add a wall on a tile edge; returns false if that edge (or the shared neighbor edge) is occupied. */
export function addEdgeWall(tile: TileState, edge: WallEdge, kind: WallKind): boolean {
  migrateLegacyWall(tile);
  const slots = ensureSlots(tile);
  if (slots[edge]) return false;
  slots[edge] = { kind, toggle: false };
  return true;
}

/** Remove wall on a tile edge; returns the removed wall or null. */
export function removeEdgeWall(tile: TileState, edge: WallEdge): EdgeWallState | null {
  migrateLegacyWall(tile);
  const slots = ensureSlots(tile);
  const removed = slots[edge];
  slots[edge] = null;
  return removed;
}

/** True when a wall edge is occupied, including via the physically shared neighbor edge. */
export function isEdgeWallOccupied(
  tiles: Map<string, TileState>,
  gx: number,
  gz: number,
  floor: FloorLevel,
  edge: WallEdge
): boolean {
  const tile = tiles.get(tileKey(gx, gz, floor));
  if (getEdgeWall(tile, edge)) return true;
  const { nx, nz } = WALL_EDGE_NORMALS[edge];
  const neighbor = tiles.get(tileKey(gx + nx, gz + nz, floor));
  const opposite = ((edge + 2) % 4) as WallEdge;
  return Boolean(getEdgeWall(neighbor, opposite));
}

/** True if any blocking wall edge exists on the tile (doors only block when closed). */
export function tileHasBlockingWall(tile: TileState): boolean {
  const entries = getEdgeWallEntries(tile);
  for (let i = 0; i < entries.length; i++) {
    const w = entries[i].wall;
    if (w.kind === 'wallDoor' && w.toggle) continue;
    return true;
  }
  return false;
}

/** Center point of a wall segment in raft-local coordinates. */
export function getWallSegmentCenter(
  gx: number,
  gz: number,
  edge: WallEdge
): { cx: number; cz: number } {
  const wc = tileToWorld(gx, gz);
  const { nx, nz } = WALL_EDGE_NORMALS[edge];
  const half = TILE_SIZE * 0.5;
  return { cx: wc.x + nx * half, cz: wc.z + nz * half };
}

/** Shortest distance from a point to a wall segment (axis-aligned tile edge of full tile width). */
export function distanceToWallSegment(
  gx: number,
  gz: number,
  edge: WallEdge,
  x: number,
  z: number
): number {
  const { cx, cz } = getWallSegmentCenter(gx, gz, edge);
  const { nx, nz } = WALL_EDGE_NORMALS[edge];
  const { tx, tz } = WALL_EDGE_TANGENTS[edge];
  const half = TILE_SIZE * 0.5;
  let u = (x - cx) * tx + (z - cz) * tz;
  if (u < -half) u = -half;
  else if (u > half) u = half;
  const px = cx + tx * u;
  const pz = cz + tz * u;
  return Math.hypot(x - px, z - pz);
}

/** Nearest edge index for a point inside/near a tile (dominant offset axis). */
export function nearestTileEdge(gx: number, gz: number, x: number, z: number): WallEdge {
  const wc = tileToWorld(gx, gz);
  const dx = x - wc.x;
  const dz = z - wc.z;
  if (Math.abs(dx) > Math.abs(dz)) return dx >= 0 ? 1 : 3;
  return dz >= 0 ? 0 : 2;
}

/** Nearest existing wall edge on a tile to a world/local point (used for demolish targeting). */
export function findWallEdgeNearPoint(tile: TileState, x: number, z: number): WallEdge | null {
  const entries = getEdgeWallEntries(tile);
  if (entries.length === 0) return null;
  let bestEdge: WallEdge = entries[0].edge;
  let bestDist = Infinity;
  for (let i = 0; i < entries.length; i++) {
    const d = distanceToWallSegment(tile.gx, tile.gz, entries[i].edge, x, z);
    if (d < bestDist) {
      bestDist = d;
      bestEdge = entries[i].edge;
    }
  }
  return bestEdge;
}
