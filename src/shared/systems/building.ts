import { MAX_RAFT_RADIUS, tileKey } from '../constants.js';
import { STATION_META } from '../data/index.js';
import type { BuildMode, FloorLevel, StationKind, TileState } from '../types.js';
import {
  isEdgeWallOccupied,
  isWallKind,
  wallEdgeFromRotation,
} from './walls.js';
import type { WallEdge } from '../types.js';

const SUPPORTING_WALL_KINDS: ReadonlyArray<string> = ['wallWood', 'wallWindow', 'wallDoor'];

export function isSupportingWallKind(kind: unknown): boolean {
  return typeof kind === 'string' && SUPPORTING_WALL_KINDS.includes(kind);
}

export function isElevatedSupportStation(station: TileState['station']): boolean {
  return station === 'pillar' || station === 'stairs';
}

export function isAdjacentToRaft(
  tiles: Map<string, TileState>,
  gx: number,
  gz: number,
  floor: FloorLevel = 0
): boolean {
  const dirs: ReadonlyArray<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [dx, dz] of dirs) {
    if (tiles.has(tileKey(gx + dx, gz + dz, floor))) return true;
  }
  return false;
}

/**
 * A 2F tile is only physically valid/walkable while a 1F foundation tile exists
 * directly beneath it. Without the 1F floor beneath, the 2F slab is an orphan
 * over open water and must not be walkable or reachable.
 */
export function hasFoundationBelow(tiles: Map<string, TileState>, gx: number, gz: number): boolean {
  return tiles.has(tileKey(gx, gz, 0));
}

/** Walkability SSOT for the 1F/2F floor system (shared by server + client prediction). */
export function isWalkableFloorTile(
  tiles: Map<string, TileState>,
  gx: number,
  gz: number,
  floor: FloorLevel
): boolean {
  if (!tiles.has(tileKey(gx, gz, floor))) return false;
  if (floor === 1 && !hasFoundationBelow(tiles, gx, gz)) return false;
  return true;
}

/**
 * Direct vertical support on a 1F tile (pillar / stairs / wooden wall / window / door).
 * Adjacency to another 2F slab is NOT structural support: every 2F tile must stand on
 * its own grounded support directly beneath it, so no cantilevered "floating" 2F spans.
 */
export function tileProvidesElevatedSupport(
  tile: TileState | undefined,
  opts?: { ignoreStation?: boolean; ignoreEdge?: WallEdge }
): boolean {
  if (!tile) return false;
  if (!opts?.ignoreStation && isElevatedSupportStation(tile.station)) return true;
  if (Array.isArray(tile.edgeWalls)) {
    for (let e = 0; e < 4 && e < tile.edgeWalls.length; e++) {
      if (opts?.ignoreEdge === e) continue;
      const w = tile.edgeWalls[e];
      if (w && isSupportingWallKind(w.kind)) return true;
    }
  }
  // Legacy single-wall-per-tile fallback (pre edgeWalls saves / tests)
  if (!opts?.ignoreStation && isSupportingWallKind(tile.station)) {
    const edge = wallEdgeFromRotation(tile.stationRotation ?? 0);
    if (opts?.ignoreEdge !== edge) return true;
  }
  return false;
}

export function hasElevatedSupport(
  tiles: Map<string, TileState>,
  gx: number,
  gz: number
): boolean {
  return tileProvidesElevatedSupport(tiles.get(tileKey(gx, gz, 0)));
}

export function validateBuildPlacement(
  tiles: Map<string, TileState>,
  gx: number,
  gz: number,
  mode: BuildMode,
  floor: FloorLevel,
  rotation = 0
): { ok: true; targetFloor: FloorLevel } | { ok: false; reason: string } {
  if (gx < -MAX_RAFT_RADIUS || gx >= MAX_RAFT_RADIUS || gz < -MAX_RAFT_RADIUS || gz >= MAX_RAFT_RADIUS) {
    return { ok: false, reason: '已超出最大 36×36 建造范围' };
  }

  if (mode === 'tile' || mode === 'triangleTile') {
    if (tiles.has(tileKey(gx, gz, 0))) return { ok: false, reason: '此处已有地基' };
    if (!isAdjacentToRaft(tiles, gx, gz, 0)) return { ok: false, reason: '需紧邻现有地基' };
    return { ok: true, targetFloor: 0 };
  }

  if (mode === 'elevatedTile') {
    if (tiles.has(tileKey(gx, gz, 1))) return { ok: false, reason: '此处已有 2F 楼板' };
    if (!hasFoundationBelow(tiles, gx, gz)) return { ok: false, reason: '2F 楼板下方必须有 1F 地基，不可悬空搭建' };
    if (!hasElevatedSupport(tiles, gx, gz)) {
      return { ok: false, reason: '2F 楼板正下方需有立柱/墙体/楼梯支撑，不可悬空搭建' };
    }
    return { ok: true, targetFloor: 1 };
  }

  if (mode === 'armor') {
    const t = tiles.get(tileKey(gx, gz, 0));
    if (!t) return { ok: false, reason: '没有可加固的地基' };
    if (t.armored) return { ok: false, reason: '该地基已镶边加固' };
    return { ok: true, targetFloor: 0 };
  }

  if (mode === 'paint') {
    const t = tiles.get(tileKey(gx, gz, floor)) || tiles.get(tileKey(gx, gz, 0));
    if (!t) return { ok: false, reason: '此处没有可上色的地基' };
    return { ok: true, targetFloor: t.floor };
  }

  if (mode === 'demolish' || mode === 'none') {
    return { ok: true, targetFloor: floor };
  }

  // Station placement
  const meta = STATION_META[mode as StationKind];
  if (!meta) return { ok: false, reason: '未知设施' };

  const targetFloor: FloorLevel = meta.floorReq === 1 ? 1 : floor;
  if (targetFloor === 1 && !hasFoundationBelow(tiles, gx, gz)) {
    return { ok: false, reason: '2F 楼板下方缺少 1F 地基支撑' };
  }
  if (targetFloor === 1 && !hasElevatedSupport(tiles, gx, gz)) {
    return { ok: false, reason: '2F 楼板正下方缺少立柱/墙体/楼梯支撑' };
  }
  const host = tiles.get(tileKey(gx, gz, targetFloor));
  if (!host) {
    return {
      ok: false,
      reason: targetFloor === 1 ? '此设施必须建在 2F 二层楼板上' : '需先建造木筏地基',
    };
  }
  // Walls/fence live on tile edges: up to 4 per tile and may coexist with a center station.
  if (isWallKind(mode)) {
    const edge = wallEdgeFromRotation(rotation);
    if (isEdgeWallOccupied(tiles, gx, gz, targetFloor, edge)) {
      return { ok: false, reason: '该格边已有墙体' };
    }
    return { ok: true, targetFloor };
  }
  if (host.station !== null) {
    return { ok: false, reason: '此处已有设施' };
  }
  if (
    (mode === 'sail' || mode === 'engine' || mode === 'net' || mode === 'netAdv') &&
    targetFloor !== 0
  ) {
    return { ok: false, reason: '航行/收集设施需建在 1F 主甲板' };
  }
  return { ok: true, targetFloor };
}

/** Check if a tile is immune to shark attacks (armored foundation!). */
export function isTileSharkProof(tile: TileState): boolean {
  return tile.armored || tile.floor === 1;
}
