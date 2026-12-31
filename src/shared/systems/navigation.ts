import {
  ENGINE_TILES_PER_UNIT,
  isCrateChestKey,
  tileKey,
} from '../constants.js';
import { WEATHER_CONFIG } from '../data/index.js';
import type {
  AnimalEntity,
  DebrisItem,
  EnemyEntity,
  GhostBlueprint,
  NavigationState,
  PlayerState,
  ProjectileEntity,
  SharkBaitEntity,
  SharkState,
  TileState,
  WeatherKind,
} from '../types.js';

export function createInitialNavState(): NavigationState {
  return {
    raftX: 0,
    raftZ: 0,
    raftHeading: 0,
    raftVx: 0,
    raftVz: 0,
    raftSpeed: 0,
    windAngle: -Math.PI / 2, // Blowing North (-Z)
    windSpeed: 1.8,
    anchored: false,
    anchorType: 'none',
    engineCount: 0,
    engineActiveCount: 0,
    engineLoadRatio: 0,
    engineOverloaded: false,
    engineLocked: false,
    engineDirection: 1,
    foundationCount: 4,
    sailBoost: 0,
    receiverReady: false,
    receiverError: '未建造雷达接收器',
    targetFrequency: '2748', // Radio Tower starter code
    antennaCount: 0,
    antennaValid: false,
  };
}

/**
 * Compute thrust from a single sail given wind direction (radians) and sail facing angle.
 * Perfect downwind (0 deg diff) yields 1.0; crosswind yields ~0.45; headwind yields 0.08 drift.
 */
export function computeSailEfficiency(windAngle: number, sailAngle: number): number {
  const diff = Math.abs(Math.atan2(Math.sin(windAngle - sailAngle), Math.cos(windAngle - sailAngle)));
  const aligned = (Math.cos(diff) + 1) * 0.5; // 1 downwind, 0 upwind
  return Math.max(0.08, aligned * 0.92 + 0.08);
}

/**
 * Official Raft engine capacity rule:
 * Each engine cleanly carries 100 foundations. Fewer engines causes overload slip & slowdown.
 */
export function computeEngineStats(
  tiles: Iterable<TileState>
): {
  foundationCount: number;
  engineCount: number;
  engineActiveCount: number;
  loadRatio: number;
  overloaded: boolean;
  speedFactor: number;
} {
  let foundationCount = 0;
  let engineCount = 0;
  let engineActiveCount = 0;
  for (const t of tiles) {
    if (t.floor === 0) foundationCount += 1;
    if (t.station === 'engine') {
      engineCount += 1;
      if (t.stationToggle && t.stationFuel > 0.5) engineActiveCount += 1;
    }
  }
  if (engineActiveCount === 0) {
    return {
      foundationCount,
      engineCount,
      engineActiveCount: 0,
      loadRatio: engineCount > 0 ? foundationCount / (engineCount * ENGINE_TILES_PER_UNIT) : 0,
      overloaded: engineCount > 0 && foundationCount > engineCount * ENGINE_TILES_PER_UNIT,
      speedFactor: 0,
    };
  }
  const capacity = engineActiveCount * ENGINE_TILES_PER_UNIT;
  const loadRatio = foundationCount / capacity;
  const overloaded = loadRatio > 1.0;
  const speedFactor = overloaded
    ? Math.max(0.28, 1.0 / loadRatio)
    : Math.min(2.2, 1.0 + (engineActiveCount - 1) * 0.38);
  return { foundationCount, engineCount, engineActiveCount, loadRatio, overloaded, speedFactor };
}

/**
 * Step raft world navigation physics using wind, sails, anchors, and engines.
 * Returns distance traveled during this tick.
 */
export function stepNavigation(
  nav: NavigationState,
  tiles: Map<string, TileState>,
  weather: WeatherKind,
  dt: number
): number {
  const weatherCfg = WEATHER_CONFIG[weather];
  let sailVx = 0;
  let sailVz = 0;
  let sailCount = 0;
  let anchorDropped = false;
  let anchorType: NavigationState['anchorType'] = 'none';

  for (const t of tiles.values()) {
    if (t.station === 'sail' && t.stationToggle) {
      sailCount += 1;
      const eff = computeSailEfficiency(nav.windAngle, t.stationRotation);
      const thrust = eff * 1.45 * weatherCfg.windMult;
      sailVx += Math.cos(t.stationRotation) * thrust;
      sailVz += Math.sin(t.stationRotation) * thrust;
    }
    if (
      (t.station === 'anchorThrow' || t.station === 'anchorStationary' || t.station === 'anchorAdv') &&
      t.stationToggle
    ) {
      anchorDropped = true;
      anchorType =
        t.station === 'anchorAdv'
          ? 'adv'
          : t.station === 'anchorStationary'
            ? 'stationary'
            : 'throw';
    }
  }

  const eng = computeEngineStats(tiles.values());
  nav.foundationCount = eng.foundationCount;
  nav.engineCount = eng.engineCount;
  nav.engineActiveCount = eng.engineActiveCount;
  nav.engineLoadRatio = eng.loadRatio;
  nav.engineOverloaded = eng.overloaded;

  // Consume fuel on running engines
  for (const t of tiles.values()) {
    if (t.station === 'engine' && t.stationToggle && !anchorDropped) {
      if (t.stationFuel > 0) {
        t.stationFuel = Math.max(0, t.stationFuel - dt * 1.15);
      }
      if (t.stationFuel <= 0.05) {
        t.stationToggle = false;
        t.stationState = 'idle';
      } else {
        t.stationState = 'working';
      }
    }
  }

  nav.anchored = anchorDropped;
  nav.anchorType = anchorDropped ? anchorType : 'none';

  if (anchorDropped) {
    // Hard-lock drift velocity when anchored so raft never jitters against island shores
    nav.raftVx = 0;
    nav.raftVz = 0;
    nav.raftSpeed = 0;
    nav.sailBoost = 0;
    return 0;
  }

  // Base passive ocean current push along wind direction
  let targetVx = Math.cos(nav.windAngle) * nav.windSpeed * weatherCfg.windMult * 0.55;
  let targetVz = Math.sin(nav.windAngle) * nav.windSpeed * weatherCfg.windMult * 0.55;

  // Sail push (capped smoothly so extra sails help with diminishing returns)
  if (sailCount > 0) {
    const cap = Math.min(2.6, 1 + (sailCount - 1) * 0.45);
    const scale = cap / sailCount;
    targetVx += sailVx * scale;
    targetVz += sailVz * scale;
    nav.sailBoost = Math.hypot(sailVx * scale, sailVz * scale);
  } else {
    nav.sailBoost = 0;
  }

  // Engine thrust overrides headwind smoothly along raft heading
  if (eng.engineActiveCount > 0 && nav.engineDirection !== 0) {
    const forwardX = Math.sin(nav.raftHeading);
    const forwardZ = -Math.cos(nav.raftHeading);
    const engineSpeed = 4.6 * eng.speedFactor * nav.engineDirection;
    targetVx = forwardX * engineSpeed + targetVx * 0.2;
    targetVz = forwardZ * engineSpeed + targetVz * 0.2;
  }

  // Smooth inertia interpolation
  const blend = 1 - Math.exp(-dt * 1.8);
  nav.raftVx += (targetVx - nav.raftVx) * blend;
  nav.raftVz += (targetVz - nav.raftVz) * blend;
  nav.raftSpeed = Math.hypot(nav.raftVx, nav.raftVz);

  const dx = nav.raftVx * dt;
  const dz = nav.raftVz * dt;
  nav.raftX += dx;
  nav.raftZ += dz;
  return Math.hypot(dx, dz);
}

/** Apply manual paddle stroke impulse toward aim direction. */
export function applyPaddleImpulse(nav: NavigationState, dirX: number, dirZ: number): void {
  if (nav.anchored) return;
  const len = Math.hypot(dirX, dirZ) || 1;
  nav.raftVx += (dirX / len) * 2.2;
  nav.raftVz += (dirZ / len) * 2.2;
  nav.raftX += (dirX / len) * 0.45;
  nav.raftZ += (dirZ / len) * 0.45;
  nav.raftSpeed = Math.hypot(nav.raftVx, nav.raftVz);
}

export interface RotateWorldExtras {
  debris?: DebrisItem[];
  sharks?: SharkState[];
  sharkBaits?: SharkBaitEntity[];
  projectiles?: ProjectileEntity[];
  enemies?: EnemyEntity[];
  blueprints?: Map<string, GhostBlueprint>;
  islandPlayerIds?: Set<string>;
}

/**
 * Rotate the entire raft by 90 degrees while synchronously rotating world-space
 * ocean entities (debris, sharks, baits, projectiles, enemies, fishing bobbers)
 * in the opposite direction so they stay consistent with oceanWorldToLocal().
 */
export function rotateRaftGrid90(
  tiles: Map<string, TileState>,
  players: Map<string, PlayerState>,
  animals: AnimalEntity[],
  nav: NavigationState,
  clockwise: boolean,
  worldExtras?: RotateWorldExtras
): void {
  const dir = clockwise ? 1 : -1;
  const nextTiles = new Map<string, TileState>();

  const rotCoord = (gx: number, gz: number): { nx: number; nz: number } => {
    // Rotate around the center between (-1,-1) and (0,0), i.e. (-0.5, -0.5)
    const cx = gx + 0.5;
    const cz = gz + 0.5;
    const rx = clockwise ? -cz : cz;
    const rz = clockwise ? cx : -cx;
    return { nx: Math.round(rx - 0.5), nz: Math.round(rz - 0.5) };
  };

  const mapKey = (oldKey: string | null): string | null => {
    if (!oldKey) return null;
    // Supply crate keys are island-node scoped, not raft tile scoped.
    if (isCrateChestKey(oldKey)) return oldKey;
    const [coord, fl] = oldKey.split('@');
    const [gx, gz] = coord.split(',').map(Number);
    const { nx, nz } = rotCoord(gx, gz);
    return tileKey(nx, nz, fl === '1' ? 1 : 0);
  };

  for (const t of tiles.values()) {
    const { nx, nz } = rotCoord(t.gx, t.gz);
    t.gx = nx;
    t.gz = nz;
    t.stationRotation += dir * (Math.PI / 2);
    if (Array.isArray(t.edgeWalls) && t.edgeWalls.length === 4) {
      const rotated: TileState['edgeWalls'] = [null, null, null, null];
      for (let e = 0; e < 4; e++) {
        const nextEdge = (e - dir + 4) % 4;
        rotated[nextEdge] = t.edgeWalls[e] ?? null;
      }
      t.edgeWalls = rotated;
    }
    t.stationLinkKey = mapKey(t.stationLinkKey);
    nextTiles.set(tileKey(nx, nz, t.floor), t);
  }
  tiles.clear();
  for (const [k, v] of nextTiles.entries()) {
    tiles.set(k, v);
  }

  // Rotate raft-bound positions (+90 deg CW in XZ) vs world-bound positions (-90 deg, matching oceanWorldToLocal)
  const rotRaftPos = (x: number, z: number): { nx: number; nz: number } => ({
    nx: clockwise ? -z : z,
    nz: clockwise ? x : -x,
  });
  const rotWorldPos = (x: number, z: number): { nx: number; nz: number } => ({
    nx: clockwise ? z : -z,
    nz: clockwise ? -x : x,
  });

  const islandPlayers = worldExtras?.islandPlayerIds;
  for (const p of players.values()) {
    const isOnIsland = Boolean(islandPlayers?.has(p.id));
    const { nx, nz } = isOnIsland ? rotWorldPos(p.x, p.z) : rotRaftPos(p.x, p.z);
    p.x = nx;
    p.z = nz;
    if (p.openChestKey) p.openChestKey = mapKey(p.openChestKey);
    if (p.openStationKey) p.openStationKey = mapKey(p.openStationKey);
    if (p.hook.phase !== 'idle') {
      const h = rotRaftPos(p.hook.x, p.hook.z);
      p.hook.x = h.nx;
      p.hook.z = h.nz;
    }
    if (p.fishing.active) {
      const b = rotWorldPos(p.fishing.bobberX, p.fishing.bobberZ);
      p.fishing.bobberX = b.nx;
      p.fishing.bobberZ = b.nz;
    }
  }

  for (const a of animals) {
    if (!a.onRaft) continue;
    const { nx, nz } = rotRaftPos(a.x, a.z);
    a.x = nx;
    a.z = nz;
    const tgt = rotRaftPos(a.targetX, a.targetZ);
    a.targetX = tgt.nx;
    a.targetZ = tgt.nz;
  }

  if (worldExtras?.debris) {
    for (const d of worldExtras.debris) {
      const pos = rotWorldPos(d.x, d.z);
      const vel = rotWorldPos(d.vx, d.vz);
      d.x = pos.nx;
      d.z = pos.nz;
      d.vx = vel.nx;
      d.vz = vel.nz;
      d.rot -= dir * (Math.PI / 2);
    }
  }

  if (worldExtras?.sharks) {
    for (const s of worldExtras.sharks) {
      const pos = rotWorldPos(s.x, s.z);
      s.x = pos.nx;
      s.z = pos.nz;
      s.angle -= dir * (Math.PI / 2);
      s.orbitAngle -= dir * (Math.PI / 2);
      if (s.attackAnchorX !== undefined && s.attackAnchorZ !== undefined) {
        const anchor = rotWorldPos(s.attackAnchorX, s.attackAnchorZ);
        s.attackAnchorX = anchor.nx;
        s.attackAnchorZ = anchor.nz;
      }
      if (s.retreatDirX !== undefined && s.retreatDirZ !== undefined) {
        const rd = rotWorldPos(s.retreatDirX, s.retreatDirZ);
        s.retreatDirX = rd.nx;
        s.retreatDirZ = rd.nz;
      }
      if (s.targetTileKey) s.targetTileKey = mapKey(s.targetTileKey);
    }
  }

  if (worldExtras?.blueprints) {
    for (const bp of worldExtras.blueprints.values()) {
      const { nx, nz } = rotCoord(bp.gridX, bp.gridY);
      bp.gridX = nx;
      bp.gridY = nz;
      bp.rotation = ((bp.rotation + dir * (Math.PI / 2)) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    }
  }

  if (worldExtras?.sharkBaits) {
    for (const b of worldExtras.sharkBaits) {
      const pos = rotWorldPos(b.x, b.z);
      b.x = pos.nx;
      b.z = pos.nz;
    }
  }

  if (worldExtras?.projectiles) {
    for (const pr of worldExtras.projectiles) {
      const pos = rotWorldPos(pr.x, pr.z);
      const vel = rotWorldPos(pr.vx, pr.vz);
      pr.x = pos.nx;
      pr.z = pos.nz;
      pr.vx = vel.nx;
      pr.vz = vel.nz;
    }
  }

  if (worldExtras?.enemies) {
    for (const e of worldExtras.enemies) {
      const pos = rotWorldPos(e.x, e.z);
      e.x = pos.nx;
      e.z = pos.nz;
    }
  }

  nav.raftHeading = (nav.raftHeading + dir * (Math.PI / 2) + Math.PI * 4) % (Math.PI * 2);
}
