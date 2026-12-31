import { STATION_META } from '../shared/data/stations.js';
import { tileToWorld } from '../shared/constants.js';
import type { FloorLevel, StationKind } from '../shared/types.js';

/** Server E-interact station range (see RaftSimulation.tryInteract bestD = 2.6). */
export const STATION_INTERACT_RANGE = 2.6;
/** Aim-direction bonus used by the world-space interact badge. */
const AIM_BONUS_WEIGHT = 0.55;

export interface InteractableStationTile {
  gx: number;
  gz: number;
  station: StationKind | null;
  floor?: FloorLevel;
}

/**
 * Pick the station that E should interact with, matching the world prompt badge:
 * nearest non-wall station within range, with a gentle aim-direction bonus.
 * Walls are excluded because they are edge-based and handled separately.
 */
export function pickInteractableStation<T extends InteractableStationTile>(
  tiles: readonly T[],
  x: number,
  z: number,
  aimAngle = 0,
  maxDist = STATION_INTERACT_RANGE,
  floor?: FloorLevel
): T | null {
  const aimDx = Math.cos(aimAngle);
  const aimDz = Math.sin(aimAngle);
  let best: T | null = null;
  let bestScore = Infinity;
  for (const tile of tiles) {
    if (!tile.station) continue;
    if (STATION_META[tile.station]?.isWall) continue;
    if (floor !== undefined && tile.floor !== undefined && tile.floor !== floor && tile.station !== 'stairs') {
      continue;
    }
    const wc = tileToWorld(tile.gx, tile.gz);
    const dx = wc.x - x;
    const dz = wc.z - z;
    const d = Math.hypot(dx, dz);
    if (d > maxDist) continue;
    const align = d > 0.05 ? (dx * aimDx + dz * aimDz) / d : 1;
    const score = d - align * AIM_BONUS_WEIGHT;
    if (score < bestScore) {
      bestScore = score;
      best = tile;
    }
  }
  return best;
}
