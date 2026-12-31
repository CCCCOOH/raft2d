import {
  localToOceanWorld,
  oceanWorldToLocal,
  sampleWaveHeight,
  TILE_SIZE,
  tileKey,
  tileToWorld,
  worldToTile,
} from '../../shared/constants.js';
import { getIslandCollider } from '../../shared/systems/collision.js';
import type { FloorLevel, GameSnapshot, NavigationState, TileState } from '../../shared/types.js';

export type GroundKind = 'deck1f' | 'deck2f' | 'island' | 'terrace' | 'water' | 'underwater';

export interface GroundSample {
  /** Physical surface height in render scene coordinates (raft-local X/Z). */
  y: number;
  kind: GroundKind;
  /** 0 = open water, 1 = solid dry ground; smoothed near shorelines for shadows/transitions. */
  shore: number;
  islandId?: string;
}

export interface GroundSampleOptions {
  floor?: FloorLevel;
  nav?: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>;
  underwater?: boolean;
}

const TERRACE_TOP_Y = 0.80;
const ISLAND_TOP_Y = 0.45;
const DECK_TOP_Y = 0.16;
const UPPER_DECK_TOP_Y = 2.25 + 0.11;
const UNDERWATER_OFFSET = -0.55;

function findTileAt(
  tiles: readonly TileState[],
  gx: number,
  gz: number,
  floor: FloorLevel
): TileState | undefined {
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    if (t.floor === floor && t.gx === gx && t.gz === gz) return t;
  }
  return undefined;
}

/**
 * Single source of truth for "where is the ground here?" in render coordinates:
 * 2F elevated deck -> 1F foundation deck -> island top / raised terrace -> sea surface / underwater bed.
 * Coordinates are the renderer's raft-local scene X/Z (same space used by tiles, players, animals, debris).
 */
export function sampleGroundInfo(
  snapshot: GameSnapshot,
  worldX: number,
  worldZ: number,
  time: number,
  opts?: GroundSampleOptions
): GroundSample {
  const wave = sampleWaveHeight(worldX, worldZ, time);
  const { gx, gz } = worldToTile(worldX, worldZ);
  const nav = opts?.nav ?? snapshot.nav;
  const requestedFloor = opts?.floor ?? 0;

  const upper = findTileAt(snapshot.tiles, gx, gz, 1);
  const lower = findTileAt(snapshot.tiles, gx, gz, 0);
  if (requestedFloor === 1 && upper) {
    return { y: wave + UPPER_DECK_TOP_Y, kind: 'deck2f', shore: 1 };
  }
  if (requestedFloor === 0) {
    if (lower) return { y: wave + DECK_TOP_Y, kind: 'deck1f', shore: 1 };
    if (upper && !opts?.floor) return { y: wave + UPPER_DECK_TOP_Y, kind: 'deck2f', shore: 1 };
  } else if (!upper && lower) {
    return { y: wave + DECK_TOP_Y, kind: 'deck1f', shore: 1 };
  }

  // Islands live in absolute ocean-world coordinates; convert the render point once.
  const wp = localToOceanWorld(worldX, worldZ, nav.raftX, nav.raftZ, nav.raftHeading);
  let bestIsland: GroundSample | null = null;
  let bestShore = 0;
  let nearestIslandId: string | undefined;

  for (let i = 0; i < snapshot.islands.length; i++) {
    const isl = snapshot.islands[i];
    const col = getIslandCollider(isl);
    if (!col.active) continue;
    const dx = wp.wx - col.wx;
    const dz = wp.wz - col.wz;
    const dist = Math.hypot(dx, dz);
    const sink = isl.sinkProgress ?? 0;
    const landR = Math.max(2.2, isl.radius * 0.96);
    // Smooth shoreline band straddles the core radius so shadows/ground don't pop at the waterline.
    const shoreLimit = col.coreRadius + 0.9;
    if (dist < shoreLimit) {
      const shore = dist <= col.coreRadius ? 1 : Math.max(0, 1 - (dist - col.coreRadius) / 0.9);
      if (shore > bestShore) {
        bestShore = shore;
        nearestIslandId = isl.id;
      }
      if (dist <= col.coreRadius) {
        const hasTerrace = isl.biome !== 'ocean' && isl.radius >= 12.5;
        const terraceR = landR * 0.56;
        const tdx = dx;
        const tdz = dz + 0.08; // terraceTop offset localZ = -0.08
        const onTerrace = hasTerrace && tdx * tdx + tdz * tdz <= terraceR * terraceR;
        const surfaceY = onTerrace
          ? TERRACE_TOP_Y - sink * 0.95
          : ISLAND_TOP_Y - sink * 0.95;
        // Only prefer nearest island (first inside core is deterministic enough; keep the smallest dist)
        if (!bestIsland || (bestIsland.kind === 'island' && onTerrace)) {
          bestIsland = {
            y: surfaceY,
            kind: onTerrace ? 'terrace' : 'island',
            shore: 1,
            islandId: isl.id,
          };
        }
      }
    }
  }

  if (bestIsland) return bestIsland;

  if (opts?.underwater) {
    return {
      y: wave + UNDERWATER_OFFSET,
      kind: 'underwater',
      shore: bestShore,
      islandId: nearestIslandId,
    };
  }
  return { y: wave, kind: 'water', shore: bestShore, islandId: nearestIslandId };
}

export function sampleGroundY(
  snapshot: GameSnapshot,
  worldX: number,
  worldZ: number,
  time: number,
  opts?: GroundSampleOptions
): number {
  return sampleGroundInfo(snapshot, worldX, worldZ, time, opts).y;
}

/** Frame-rate independent exponential height blend to avoid step pops across deck/island/shore edges. */
export function smoothGroundY(currentY: number, targetY: number, dt: number, rate = 14): number {
  if (!Number.isFinite(currentY)) return targetY;
  const blend = 1 - Math.exp(-Math.max(0, dt) * rate);
  const next = currentY + (targetY - currentY) * blend;
  return Math.abs(targetY - next) < 0.002 ? targetY : next;
}

/** Utility for debris/dropped items rendered from server raft-local X/Z to test if a tile exists. */
export function hasTileAtLocal(
  snapshot: GameSnapshot,
  worldX: number,
  worldZ: number,
  floor: FloorLevel
): boolean {
  const { gx, gz } = worldToTile(worldX, worldZ);
  return Boolean(findTileAt(snapshot.tiles, gx, gz, floor));
}

export function localToIslandWorld(
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
  x: number,
  z: number
): { wx: number; wz: number } {
  return localToOceanWorld(x, z, nav.raftX, nav.raftZ, nav.raftHeading);
}

export function islandWorldToLocal(
  nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
  wx: number,
  wz: number
): { x: number; z: number } {
  const loc = oceanWorldToLocal(wx, wz, nav.raftX, nav.raftZ, nav.raftHeading);
  return { x: loc.lx, z: loc.lz };
}

export const GROUND_TILE_SIZE = TILE_SIZE;
export const GROUND_TILE_KEY = tileKey;
export const GROUND_TILE_WORLD = tileToWorld;
