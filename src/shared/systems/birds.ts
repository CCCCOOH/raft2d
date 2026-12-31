import {
  localToOceanWorld,
  oceanWorldToLocal,
  tileToWorld,
} from '../constants.js';
import { ENEMIES } from '../data/index.js';
import { DIFFICULTY_CONFIGS } from '../gameConfig.js';
import type {
  DifficultyId,
  EnemyEntity,
  IslandEntity,
  NavigationState,
  PlayerState,
  TileState,
} from '../types.js';
import {
  PX_PER_METER,
  findSafeIslandPerchPoint,
  getIslandCollider,
  hasIslandObstacleClearance,
} from './collision.js';

/** Minimum horizontal clearance margin (meters) beyond any obstacle collision radius for bird perching. */
export const BIRD_PERCH_MIN_CLEARANCE = 1.15;

/** Continuous seconds in moving/flying state with < 4px displacement before stuck escape triggers. */
export const BIRD_STUCK_WINDOW_SEC = 1.5;

/** 4px in world meters using shared PX_PER_METER calibration. */
export const BIRD_STUCK_MIN_DISP_M = 4 / PX_PER_METER;

export interface BirdStepEvent {
  kind: 'seagullSquawk' | 'birdStuckRecovered';
  x: number;
  z: number;
  text?: string;
  color?: string;
  enemyId?: number;
}

/**
 * Pick an open-ocean escape waypoint outside the nearest (or home) island so a recovering
 * or fleeing bird always flies smoothly away from terrain & obstacles toward open sea.
 */
export function computeOpenSeaEscapeTarget(
  wx: number,
  wz: number,
  islands: ReadonlyArray<IslandEntity>,
  homeIslandId: string | null,
  seedAngle = 0
): { targetWx: number; targetWz: number; dirX: number; dirZ: number } {
  let refIsland: IslandEntity | null = null;
  if (homeIslandId) {
    refIsland = islands.find((i) => i.id === homeIslandId) ?? null;
  }
  if (!refIsland) {
    let bestD = Infinity;
    for (let i = 0; i < islands.length; i++) {
      const isl = islands[i];
      const d = Math.hypot(wx - isl.wx, wz - isl.wz);
      if (d < bestD) {
        bestD = d;
        refIsland = isl;
      }
    }
  }

  if (refIsland) {
    const col = getIslandCollider(refIsland);
    let dx = wx - col.wx;
    let dz = wz - col.wz;
    const len = Math.hypot(dx, dz);
    if (len < 0.5) {
      dx = Math.cos(seedAngle);
      dz = Math.sin(seedAngle);
    } else {
      dx /= len;
      dz /= len;
    }
    const seaDist = col.shoalRadius + 11.0;
    return {
      targetWx: col.wx + dx * seaDist,
      targetWz: col.wz + dz * seaDist,
      dirX: dx,
      dirZ: dz,
    };
  }

  const dx = Math.cos(seedAngle);
  const dz = Math.sin(seedAngle);
  return {
    targetWx: wx + dx * 18,
    targetWz: wz + dz * 18,
    dirX: dx,
    dirZ: dz,
  };
}

/**
 * Update stuck detection timer for any moving/flying bird in ocean-world space.
 * If displacement over 1.5s is < 4px, immediately discards target, switches to flyAway,
 * and steers out toward open ocean beyond the island!
 */
export function updateBirdStuckRecovery(
  e: EnemyEntity,
  islands: ReadonlyArray<IslandEntity>,
  nav: NavigationState,
  dt: number,
  isMovingOrFlying: boolean
): BirdStepEvent | null {
  if (e.wx === undefined || e.wz === undefined) {
    const wp = localToOceanWorld(e.x, e.z, nav.raftX, nav.raftZ, nav.raftHeading);
    e.wx = wp.wx;
    e.wz = wp.wz;
  }

  if (!isMovingOrFlying) {
    e.stuckTimer = 0;
    e.stuckAnchorX = e.wx;
    e.stuckAnchorZ = e.wz;
    return null;
  }

  if (e.stuckAnchorX === undefined || e.stuckAnchorZ === undefined) {
    e.stuckAnchorX = e.wx;
    e.stuckAnchorZ = e.wz;
    e.stuckTimer = 0;
    return null;
  }

  const disp = Math.hypot(e.wx - e.stuckAnchorX, e.wz - e.stuckAnchorZ);
  if (disp >= BIRD_STUCK_MIN_DISP_M) {
    e.stuckTimer = 0;
    e.stuckAnchorX = e.wx;
    e.stuckAnchorZ = e.wz;
    return null;
  }

  e.stuckTimer = (e.stuckTimer ?? 0) + dt;
  if (e.stuckTimer >= BIRD_STUCK_WINDOW_SEC) {
    const esc = computeOpenSeaEscapeTarget(
      e.wx,
      e.wz,
      islands,
      e.islandId,
      (e.orbitAngle ?? e.id * 1.1) + 0.7
    );
    e.birdState = 'flyAway';
    e.phase = 'patrol';
    e.targetX = esc.targetWx;
    e.targetZ = esc.targetWz;
    // Immediately nudge outward so the bird clears any stagnant point on the very same tick
    e.wx += esc.dirX * 0.65;
    e.wz += esc.dirZ * 0.65;
    const loc = oceanWorldToLocal(e.wx, e.wz, nav.raftX, nav.raftZ, nav.raftHeading);
    e.x = loc.lx;
    e.z = loc.lz;
    e.facingX = esc.dirX >= 0 ? 1 : -1;
    e.stuckTimer = 0;
    e.stuckAnchorX = e.wx;
    e.stuckAnchorZ = e.wz;
    e.stuckRecoveries = (e.stuckRecoveries ?? 0) + 1;
    e.perchTimer = 0;
    return {
      kind: 'birdStuckRecovered',
      x: e.x,
      z: e.z,
      enemyId: e.id,
    };
  }

  return null;
}

/**
 * Full Seagull AI step (raft crop raiders + island/radioTower seagulls):
 * - Flying/cruising states are never blocked by low ground obstacles (radar tower base, stone rings, trees)
 * - Perching/landing points strictly validate `minClearance` against all island solid obstacles
 * - Island seagulls actively cruise around their island / open sea and occasionally perch on clear ground
 *   (instead of freezing next to the radio tower when the raft has no crops!)
 * - 1.5s Stuck Timer automatically aborts stagnant targets and flies out toward open ocean
 */
export function stepSeagulls(
  enemies: EnemyEntity[],
  tiles: Map<string, TileState>,
  islands: ReadonlyArray<IslandEntity>,
  players: Map<string, PlayerState>,
  nav: NavigationState,
  difficulty: DifficultyId,
  dt: number
): BirdStepEvent[] {
  const diff = DIFFICULTY_CONFIGS[difficulty];
  const events: BirdStepEvent[] = [];

  // Collect active crop plots & scarecrows on the raft
  const cropTiles: TileState[] = [];
  const scarecrows: TileState[] = [];
  for (const t of tiles.values()) {
    if (t.station === 'scarecrow') scarecrows.push(t);
    if (
      (t.station === 'plotSmall' ||
        t.station === 'plotMedium' ||
        t.station === 'plotLarge' ||
        t.station === 'plotTree') &&
      t.crop
    ) {
      cropTiles.push(t);
    }
  }

  const speed = ENEMIES.seagull.speed;

  for (let i = 0; i < enemies.length; i++) {
    const g = enemies[i];
    if (g.kind !== 'seagull' || g.phase === 'dead') continue;

    // Initialize world coordinates cleanly so island birds stay anchored in ocean space
    if (g.wx === undefined || g.wz === undefined) {
      const wp = localToOceanWorld(g.x, g.z, nav.raftX, nav.raftZ, nav.raftHeading);
      g.wx = wp.wx;
      g.wz = wp.wz;
    }
    if (g.orbitAngle === undefined) {
      g.orbitAngle = (g.id * 1.618) % (Math.PI * 2);
    }
    if (!g.birdState) {
      g.birdState = 'cruise';
    }

    const homeIsland = g.islandId ? islands.find((isl) => isl.id === g.islandId) ?? null : null;

    // 1. Check if a player is very close while perched -> startle into flyAway (authentic Raft feel!)
    let startled = false;
    if (g.birdState === 'perch') {
      for (const p of players.values()) {
        if (p.downed) continue;
        const pwp = localToOceanWorld(p.x, p.z, nav.raftX, nav.raftZ, nav.raftHeading);
        if (Math.hypot(pwp.wx - g.wx, pwp.wz - g.wz) < 4.5) {
          startled = true;
          break;
        }
      }
      // Also abort island perch immediately if current perch violates obstacle minClearance
      // (skip when g.phase === 'attack', i.e. perched on a raft crop plot rather than island land!)
      if (!startled && homeIsland && g.phase !== 'attack') {
        const lx = g.wx - homeIsland.wx;
        const lz = g.wz - homeIsland.wz;
        if (!hasIslandObstacleClearance(homeIsland, lx, lz, BIRD_PERCH_MIN_CLEARANCE)) {
          startled = true;
        }
      }
      if (startled) {
        const esc = computeOpenSeaEscapeTarget(g.wx, g.wz, islands, g.islandId, g.orbitAngle + 0.5);
        g.birdState = 'flyAway';
        g.phase = 'patrol';
        g.targetX = esc.targetWx;
        g.targetZ = esc.targetWz;
        g.perchTimer = 0;
      }
    }

    // 2. Determine raft crop / scarecrow raiding target (only if crops exist and within 45m)
    let targetTile: TileState | null = null;
    let targetIsScarecrow = false;
    if (g.birdState !== 'flyAway' && cropTiles.length > 0 && (diff.hostileEnemies || g.islandId === null)) {
      const distToRaft = Math.hypot(g.wx - nav.raftX, g.wz - nav.raftZ);
      if (distToRaft < 48) {
        const activeScarecrow = scarecrows.find((sc) =>
          cropTiles.some((ct) => Math.hypot(ct.gx - sc.gx, ct.gz - sc.gz) <= 6)
        );
        if (activeScarecrow) {
          targetTile = activeScarecrow;
          targetIsScarecrow = true;
        } else {
          let bestD = Infinity;
          for (const ct of cropTiles) {
            const wc = tileToWorld(ct.gx, ct.gz);
            const wp = localToOceanWorld(wc.x, wc.z, nav.raftX, nav.raftZ, nav.raftHeading);
            const d = Math.hypot(wp.wx - g.wx, wp.wz - g.wz);
            if (d < bestD) {
              bestD = d;
              targetTile = ct;
            }
          }
        }
      }
    }

    let isMovingOrFlying = true;

    // 3. State execution
    if (g.birdState === 'flyAway') {
      if (g.targetX === undefined || g.targetZ === undefined) {
        const esc = computeOpenSeaEscapeTarget(g.wx, g.wz, islands, g.islandId, g.orbitAngle);
        g.targetX = esc.targetWx;
        g.targetZ = esc.targetWz;
      }
      const dx = g.targetX - g.wx;
      const dz = g.targetZ - g.wz;
      const dist = Math.hypot(dx, dz);
      if (dist > 1.4) {
        const flySpeed = speed * 1.15;
        g.wx += (dx / dist) * flySpeed * dt;
        g.wz += (dz / dist) * flySpeed * dt;
        g.facingX = dx >= 0 ? 1 : -1;
        g.phase = 'patrol';
      } else {
        // Reached open sea -> resume smooth cruising
        g.birdState = 'cruise';
        g.targetX = undefined;
        g.targetZ = undefined;
        g.timer = 6.5;
      }
    } else if (targetTile) {
      // Raft crop / scarecrow raid
      const wc = tileToWorld(targetTile.gx, targetTile.gz);
      const twp = localToOceanWorld(wc.x, wc.z, nav.raftX, nav.raftZ, nav.raftHeading);
      const dx = twp.wx - g.wx;
      const dz = twp.wz - g.wz;
      const dist = Math.hypot(dx, dz);
      g.facingX = dx >= 0 ? 1 : -1;

      if (dist > 1.0) {
        g.birdState = 'approach';
        g.phase = 'chase';
        g.wx += (dx / dist) * speed * dt;
        g.wz += (dz / dist) * speed * dt;
      } else {
        // Perched on crop/scarecrow pecking (synced with raft)
        g.birdState = 'perch';
        g.phase = 'attack';
        isMovingOrFlying = false;
        g.wx = twp.wx;
        g.wz = twp.wz;
        g.timer -= dt;
        if (g.timer <= 0) {
          g.timer = 3.2;
          if (targetIsScarecrow) {
            events.push({
              kind: 'seagullSquawk',
              x: wc.x,
              z: wc.z,
              text: '稻草人成功吸引海鸥!',
              color: '#a3d17d',
            });
          } else if (targetTile.crop) {
            targetTile.crop.peckedByGull = true;
            targetTile.crop.growth = Math.max(0, targetTile.crop.growth - 0.35);
            if (targetTile.crop.growth <= 0.02) {
              targetTile.crop = null;
            }
            events.push({
              kind: 'seagullSquawk',
              x: wc.x,
              z: wc.z,
              text: '海鸥正在啄食作物!',
              color: '#e07a68',
            });
          }
        }
      }
    } else if (g.birdState === 'perch') {
      // Resting cleanly at a validated open perch on home island
      isMovingOrFlying = false;
      g.phase = 'patrol';
      g.perchTimer = (g.perchTimer ?? 3.5) - dt;
      if (g.perchTimer <= 0) {
        g.birdState = 'cruise';
        g.targetX = undefined;
        g.targetZ = undefined;
        g.timer = 7.0 + (g.id % 4);
      }
    } else if (g.birdState === 'approach' && g.targetX !== undefined && g.targetZ !== undefined) {
      // Descending toward a validated island perch point (ignores ground obstacles in flight!)
      const dx = g.targetX - g.wx;
      const dz = g.targetZ - g.wz;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.75) {
        g.wx += (dx / dist) * speed * 0.9 * dt;
        g.wz += (dz / dist) * speed * 0.9 * dt;
        g.facingX = dx >= 0 ? 1 : -1;
        g.phase = 'patrol';
      } else {
        // Re-validate minClearance before touching down
        const clear =
          !homeIsland ||
          hasIslandObstacleClearance(
            homeIsland,
            g.targetX - homeIsland.wx,
            g.targetZ - homeIsland.wz,
            BIRD_PERCH_MIN_CLEARANCE
          );
        if (clear) {
          g.wx = g.targetX;
          g.wz = g.targetZ;
          g.birdState = 'perch';
          g.perchTimer = 3.2 + (g.id % 3) * 0.7;
          g.phase = 'patrol';
          isMovingOrFlying = false;
        } else {
          const esc = computeOpenSeaEscapeTarget(g.wx, g.wz, islands, g.islandId, g.orbitAngle);
          g.birdState = 'flyAway';
          g.targetX = esc.targetWx;
          g.targetZ = esc.targetWz;
        }
      }
    } else {
      // Default 'cruise': graceful soaring arc around home island or open sea around raft
      g.birdState = 'cruise';
      g.phase = 'patrol';
      const centerWx = homeIsland ? homeIsland.wx : nav.raftX;
      const centerWz = homeIsland ? homeIsland.wz : nav.raftZ;
      const orbitR = homeIsland ? getIslandCollider(homeIsland).coreRadius + 4.5 : 15.0;
      const angSpeed = (speed * 0.85) / Math.max(6, orbitR);
      g.orbitAngle = (g.orbitAngle + angSpeed * dt) % (Math.PI * 2);

      const desWx = centerWx + Math.cos(g.orbitAngle) * orbitR;
      const desWz = centerWz + Math.sin(g.orbitAngle) * orbitR;
      const dx = desWx - g.wx;
      const dz = desWz - g.wz;
      const dist = Math.hypot(dx, dz) || 1;
      const stepDist = Math.min(dist, speed * 0.92 * dt);
      g.wx += (dx / dist) * stepDist;
      g.wz += (dz / dist) * stepDist;
      g.facingX = dx >= 0 ? 1 : -1;

      // Periodically consider landing on a minClearance-validated island beach spot
      g.timer -= dt;
      if (g.timer <= 0 && homeIsland) {
        g.timer = 8.5 + (g.id % 4) * 1.5;
        const perch = findSafeIslandPerchPoint(homeIsland, BIRD_PERCH_MIN_CLEARANCE, g.orbitAngle);
        if (perch) {
          g.birdState = 'approach';
          g.targetX = perch.wx;
          g.targetZ = perch.wz;
        }
      }
    }

    // Sync raft-local coordinates from world coordinates
    const loc = oceanWorldToLocal(g.wx, g.wz, nav.raftX, nav.raftZ, nav.raftHeading);
    g.x = loc.lx;
    g.z = loc.lz;

    // 4. Stuck Timer (1.5s, < 4px in moving/flying state -> immediate open-sea escape!)
    const stuckEv = updateBirdStuckRecovery(g, islands, nav, dt, isMovingOrFlying);
    if (stuckEv) {
      events.push(stuckEv);
    }
  }

  return events;
}
