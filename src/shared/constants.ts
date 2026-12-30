export * from './gameConfig.js';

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

export const MAX_RAFT_RADIUS = 7; // gx, gz in [-7..6]

export const TILE_MAX_HP = 100;
export const PLAYER_SPEED_RAFT = 4.6;
export const PLAYER_SPEED_WATER = 2.6;
export const PLAYER_RADIUS = 0.42;

export const HOOK_SWIM_PICKUP_RADIUS = 1.15;
export const RAFT_EDGE_PICKUP_RADIUS = 1.18;
export const SPEAR_ARC_HALF_WIDTH = 1.6;
export const REVIVE_TIME = 2.2;
export const REVIVE_RADIUS = 2.1;

export const CHARACTER_NAMES = [
  '领航员',
  '捞网手',
  '造船匠',
  '守望者',
] as const;

export const CHARACTER_COLORS = [
  '#c49a4c', // ochre mustard
  '#b85447', // dusty brick
  '#6a915e', // weathered sage
  '#5d82a3', // slate indigo
] as const;

export function tileKey(gx: number, gz: number): string {
  return `${gx},${gz}`;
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

/**
 * Exact shared wave function mirrored inside GLSL oceanShader.ts.
 * Keep coefficients strictly in sync!
 */
export function sampleWaveHeight(x: number, z: number, t: number): number {
  const w1 = Math.sin(x * 0.28 + z * 0.14 + t * 1.15) * 0.18;
  const w2 = Math.sin(z * 0.42 - x * 0.18 + t * 0.88) * 0.12;
  const w3 = Math.cos((x + z) * 0.19 - t * 0.62) * 0.08;
  return w1 + w2 + w3;
}

export function sampleWaveSlope(x: number, z: number, t: number): { dx: number; dz: number } {
  const eps = 0.25;
  const hx = sampleWaveHeight(x + eps, z, t) - sampleWaveHeight(x - eps, z, t);
  const hz = sampleWaveHeight(x, z + eps, t) - sampleWaveHeight(x, z - eps, t);
  return { dx: hx / (2 * eps), dz: hz / (2 * eps) };
}
