export * from './gameConfig.js';
export * from './rooms.js';

export const TILE_SIZE = 2.0;
export const MAX_PLAYERS = 4;
export const TICK_RATE = 20;
export const DT_FIXED = 1 / TICK_RATE;

export const STARTER_TILES: ReadonlyArray<[number, number]> = [
  [-1, -1],
  [0, -1],
  [-1, 0],
  [0, 0],
];

/** Expanded 36x36 raft build grid (gx, gz in [-18..17]) */
export const MAX_RAFT_RADIUS = 18;
export const MAX_RAFT_GRID_SIZE = MAX_RAFT_RADIUS * 2; // 36

export const TILE_MAX_HP = 100;
export const TILE_ARMOR_BONUS_HP = 150;
export const PLAYER_SPEED_RAFT = 4.6;
export const PLAYER_SPEED_WATER = 2.6;
export const PLAYER_SPEED_FLIPPERS = 3.85;
export const PLAYER_SPEED_DIVING = 3.1;
export const PLAYER_RADIUS = 0.42;

export const HOOK_SWIM_PICKUP_RADIUS = 1.15;
export const RAFT_EDGE_PICKUP_RADIUS = 1.18;
/** Unified E-key pickup radius for floating/grounded debris and dropped items. */
export const DEBRIS_PICKUP_RADIUS = 1.65;
export const SPEAR_ARC_HALF_WIDTH = 1.6;
export const REVIVE_TIME = 2.2;
export const REVIVE_RADIUS = 2.1;

export const ENGINE_TILES_PER_UNIT = 100;
export const ANTENNA_MIN_SPACING_TILES = 4.0;
export const ANTENNA_MIN_FLOOR = 1; // Must be built on 2F elevated floor
export const RECEIVER_MIN_ANTENNAS = 3;
export const DAY_LENGTH_SECONDS = 360; // 6 minutes per full in-game day

export const CHARACTER_NAMES = [
  '领航员',
  '捞网手',
  '造船匠',
  '守望者',
  '塔拉 (Tala)',
  '强尼 (Johnny)',
  '伊莱恩 (Elaine)',
  '翔吾 (Shogo)',
] as const;

export const CHARACTER_COLORS = [
  '#c49a4c', // ochre mustard
  '#b85447', // dusty brick
  '#6a915e', // weathered sage
  '#5d82a3', // slate indigo
  '#8c628a', // muted plum (Tala)
  '#9e7348', // timber copper (Johnny)
  '#5a8f88', // coastal teal (Elaine)
  '#6c788a', // arctic slate (Shogo)
] as const;

export function tileKey(gx: number, gz: number, floor: 0 | 1 = 0): string {
  return floor === 0 ? `${gx},${gz}` : `${gx},${gz}@${floor}`;
}

export function parseTileKey(key: string): { gx: number; gz: number; floor: 0 | 1 } {
  const [coord, fl] = key.split('@');
  const [gx, gz] = coord.split(',').map(Number);
  return { gx: gx || 0, gz: gz || 0, floor: fl === '1' ? 1 : 0 };
}

/** Supply crates reuse the storage container UI with a node-scoped chest key. */
export const CRATE_CHEST_KEY_PREFIX = 'crate:';

export function crateChestKey(islandId: string, nodeId: number): string {
  return `${CRATE_CHEST_KEY_PREFIX}${islandId}:${nodeId}`;
}

export function isCrateChestKey(key: string): boolean {
  return key.startsWith(CRATE_CHEST_KEY_PREFIX);
}

export function parseCrateChestKey(key: string): { islandId: string; nodeId: number } | null {
  if (!isCrateChestKey(key)) return null;
  const rest = key.slice(CRATE_CHEST_KEY_PREFIX.length);
  const sep = rest.lastIndexOf(':');
  if (sep <= 0) return null;
  const islandId = rest.slice(0, sep);
  const nodeId = Number(rest.slice(sep + 1));
  if (!islandId || !Number.isFinite(nodeId)) return null;
  return { islandId, nodeId };
}

export function tileToWorld(gx: number, gz: number): { x: number; z: number } {
  return {
    x: (gx + 0.5) * TILE_SIZE,
    z: (gz + 0.5) * TILE_SIZE,
  };
}

export function worldToTile(x: number, z: number): { gx: number; gz: number } {
  return {
    gx: Math.floor(x / TILE_SIZE),
    gz: Math.floor(z / TILE_SIZE),
  };
}

/** Transform raft-local coordinates into absolute ocean world coordinates. */
export function localToOceanWorld(
  lx: number,
  lz: number,
  raftX: number,
  raftZ: number,
  raftHeading: number
): { wx: number; wz: number } {
  const cos = Math.cos(raftHeading);
  const sin = Math.sin(raftHeading);
  return {
    wx: raftX + lx * cos - lz * sin,
    wz: raftZ + lx * sin + lz * cos,
  };
}

/** Transform absolute ocean world coordinates into raft-local coordinates. */
export function oceanWorldToLocal(
  wx: number,
  wz: number,
  raftX: number,
  raftZ: number,
  raftHeading: number
): { lx: number; lz: number } {
  const dx = wx - raftX;
  const dz = wz - raftZ;
  const cos = Math.cos(-raftHeading);
  const sin = Math.sin(-raftHeading);
  return {
    lx: dx * cos - dz * sin,
    lz: dx * sin + dz * cos,
  };
}

/**
 * Exact shared wave function mirrored inside GLSL oceanShader.ts.
 * Keep coefficients strictly in sync!
 */
export function sampleWaveHeight(x: number, z: number, t: number, ampScale = 1): number {
  const w1 = Math.sin(x * 0.28 + z * 0.14 + t * 1.15) * 0.18;
  const w2 = Math.sin(z * 0.42 - x * 0.18 + t * 0.88) * 0.12;
  const w3 = Math.cos((x + z) * 0.19 - t * 0.62) * 0.08;
  return (w1 + w2 + w3) * ampScale;
}

export function sampleWaveSlope(
  x: number,
  z: number,
  t: number,
  ampScale = 1
): { dx: number; dz: number } {
  const eps = 0.25;
  const hx =
    sampleWaveHeight(x + eps, z, t, ampScale) - sampleWaveHeight(x - eps, z, t, ampScale);
  const hz =
    sampleWaveHeight(x, z + eps, t, ampScale) - sampleWaveHeight(x, z - eps, t, ampScale);
  return { dx: hx / (2 * eps), dz: hz / (2 * eps) };
}
