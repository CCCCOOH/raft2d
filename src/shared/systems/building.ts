import { MAX_RAFT_RADIUS, tileKey } from '../constants.js';
import { STATION_META } from '../data/index.js';
import type { BuildMode, FloorLevel, StationKind, TileState } from '../types.js';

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

export function hasElevatedSupport(
  tiles: Map<string, TileState>,
  gx: number,
  gz: number
): boolean {
  const below = tiles.get(tileKey(gx, gz, 0));
  if (
    below &&
    (below.station === 'pillar' ||
      below.station === 'wallWood' ||
      below.station === 'wallWindow' ||
      below.station === 'wallDoor' ||
      below.station === 'stairs')
  ) {
    return true;
  }
  return isAdjacentToRaft(tiles, gx, gz, 1);
}

export function validateBuildPlacement(
  tiles: Map<string, TileState>,
  gx: number,
  gz: number,
  mode: BuildMode,
  floor: FloorLevel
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
    if (!hasElevatedSupport(tiles, gx, gz)) return { ok: false, reason: '2F 楼板需立柱/墙体/楼梯或相邻 2F 支撑' };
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
  const host = tiles.get(tileKey(gx, gz, targetFloor));
  if (!host) {
    return {
      ok: false,
      reason: targetFloor === 1 ? '此设施必须建在 2F 二层楼板上' : '需先建造木筏地基',
    };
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
