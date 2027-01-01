import { tileKey, tileToWorld, worldToTile } from '../constants.js';
import { LIVESTOCK } from '../data/index.js';
import { getIslandCollider, hasIslandObstacleClearance } from './collision.js';
import { tileHasBlockingWall } from './walls.js';
import type { AnimalEntity, IslandEntity, LivestockKind, TileState } from '../types.js';

let nextAnimalId = 1;

export function spawnAnimalsForIsland(island: IslandEntity): AnimalEntity[] {
  if (island.biome !== 'tropicalLarge' && island.biome !== 'evergreen') return [];
  const out: AnimalEntity[] = [];
  const kinds: LivestockKind[] = ['llama', 'goat', 'clucker'];
  const count = island.biome === 'tropicalLarge' ? 2 : 3;
  for (let i = 0; i < count; i++) {
    const kind = kinds[(island.seed + i) % kinds.length];
    const angle = (i / count) * Math.PI * 2 + 0.4;
    const dist = island.radius * 0.45;
    const wx = island.wx + Math.cos(angle) * dist;
    const wz = island.wz + Math.sin(angle) * dist;
    out.push({
      id: nextAnimalId++,
      kind,
      name: LIVESTOCK[kind].name,
      variant: (island.seed + i) % 5 === 0 ? 'rare' : 'common',
      x: 0,
      z: 0,
      wx,
      wz,
      onRaft: false,
      captured: false,
      carriedBy: null,
      hunger: 85,
      produceTimer: 0,
      readyProduce: null,
      facingX: 1,
      walkPhase: 0,
      targetX: wx,
      targetZ: wz,
      idleTimer: 2 + i,
    });
  }
  return out;
}

function isAnimalWalkableTile(tiles: Map<string, TileState>, gx: number, gz: number): boolean {
  const t = tiles.get(tileKey(gx, gz, 0));
  if (!t) return false;
  if (tileHasBlockingWall(t)) return false;
  return true;
}

function findHomeIslandForAnimal(
  a: AnimalEntity,
  islands: ReadonlyArray<IslandEntity>
): IslandEntity | null {
  let best: IslandEntity | null = null;
  let bestD = Infinity;
  for (let i = 0; i < islands.length; i++) {
    const isl = islands[i];
    if (isl.biome === 'ocean') continue;
    const col = getIslandCollider(isl);
    if (!col.active) continue;
    const d = Math.hypot(a.wx - col.wx, a.wz - col.wz);
    if (d <= col.coreRadius + 3.5 && d < bestD) {
      bestD = d;
      best = isl;
    }
  }
  return best;
}

export function stepLivestock(
  animals: AnimalEntity[],
  tiles: Map<string, TileState>,
  dt: number,
  islands?: ReadonlyArray<IslandEntity>
): void {
  const grassPlots: TileState[] = [];
  const walkableTiles: TileState[] = [];
  for (const t of tiles.values()) {
    if (t.floor !== 0) continue;
    if (t.station === 'plotGrass' && t.stationWater > 10) {
      grassPlots.push(t);
    }
    if (isAnimalWalkableTile(tiles, t.gx, t.gz)) {
      walkableTiles.push(t);
    }
  }

  for (const a of animals) {
    if (a.carriedBy) continue;

    // Wild livestock on islands gently graze & roam within their home island's dry-land core
    if (!a.onRaft) {
      if (a.captured || !islands || islands.length === 0) continue;
      const home = findHomeIslandForAnimal(a, islands);
      if (!home) continue;
      const col = getIslandCollider(home);
      const maxRoamR = Math.max(1.2, col.coreRadius - 1.25);

      // Keep animal safely inside dry land
      const cdx = a.wx - col.wx;
      const cdz = a.wz - col.wz;
      const cd = Math.hypot(cdx, cdz);
      if (cd > maxRoamR && cd > 1e-4) {
        a.wx = col.wx + (cdx / cd) * maxRoamR;
        a.wz = col.wz + (cdz / cd) * maxRoamR;
      }

      // If targetX/Z hasn't been initialized in world space yet, anchor to current world coords
      if (Math.hypot(a.targetX - col.wx, a.targetZ - col.wz) > col.coreRadius + 2) {
        a.targetX = a.wx;
        a.targetZ = a.wz;
      }

      a.idleTimer -= dt;
      const tdx = a.targetX - a.wx;
      const tdz = a.targetZ - a.wz;
      const td = Math.hypot(tdx, tdz);
      if (a.idleTimer <= 0 || td < 0.25) {
        if (a.idleTimer <= 0) {
          a.idleTimer = 3.2 + Math.random() * 3.8;
          for (let attempt = 0; attempt < 6; attempt++) {
            const ang = Math.random() * Math.PI * 2;
            const rr = (0.18 + Math.random() * 0.62) * maxRoamR;
            const lx = Math.cos(ang) * rr;
            const lz = Math.sin(ang) * rr;
            if (hasIslandObstacleClearance(home, lx, lz, 0.7)) {
              a.targetX = col.wx + lx;
              a.targetZ = col.wz + lz;
              break;
            }
          }
        }
      } else {
        const speed = a.kind === 'clucker' ? 0.92 : 0.66;
        const step = Math.min(td, speed * dt);
        const nwx = a.wx + (tdx / td) * step;
        const nwz = a.wz + (tdz / td) * step;
        if (Math.hypot(nwx - col.wx, nwz - col.wz) <= maxRoamR) {
          a.wx = nwx;
          a.wz = nwz;
          a.facingX = tdx >= 0 ? 1 : -1;
          a.walkPhase += dt * 4.8;
        } else {
          a.targetX = a.wx;
          a.targetZ = a.wz;
          a.idleTimer = 1.2;
        }
      }
      continue;
    }

    const def = LIVESTOCK[a.kind];

    // Land livestock must always stand on a real walkable raft tile.
    // If the tile under an animal was demolished/rotated away, re-anchor it to the nearest tile
    // instead of leaving it stranded "walking on water" at the raft edge.
    let curGrid = worldToTile(a.x, a.z);
    if (!isAnimalWalkableTile(tiles, curGrid.gx, curGrid.gz)) {
      let bestTile: TileState | null = null;
      let bestD = Infinity;
      for (const t of walkableTiles) {
        const wc = tileToWorld(t.gx, t.gz);
        const d = Math.hypot(wc.x - a.x, wc.z - a.z);
        if (d < bestD) {
          bestD = d;
          bestTile = t;
        }
      }
      if (!bestTile) continue; // no deck tiles at all: stay put, never step onto ocean
      const wc = tileToWorld(bestTile.gx, bestTile.gz);
      a.x = wc.x;
      a.z = wc.z;
      a.targetX = a.x;
      a.targetZ = a.z;
      a.idleTimer = 0.5;
      curGrid = { gx: bestTile.gx, gz: bestTile.gz };
    }

    // Drain hunger and graze on wet grass plots
    a.hunger = Math.max(0, a.hunger - def.hungerDrainPerSec * dt);
    if (a.hunger < 65 && grassPlots.length > 0) {
      // Pick closest watered grass plot
      let bestPlot = grassPlots[0];
      let bestDist = Infinity;
      for (const gp of grassPlots) {
        const wc = tileToWorld(gp.gx, gp.gz);
        const d = Math.hypot(wc.x - a.x, wc.z - a.z);
        if (d < bestDist) {
          bestDist = d;
          bestPlot = gp;
        }
      }
      const pwc = tileToWorld(bestPlot.gx, bestPlot.gz);
      if (bestDist <= 2.4) {
        bestPlot.stationWater = Math.max(0, bestPlot.stationWater - 22);
        a.hunger = Math.min(100, a.hunger + 45);
      } else {
        a.targetX = pwc.x;
        a.targetZ = pwc.z;
      }
    }

    // Produce wool / milk / egg when fed
    if (a.hunger > 20 && !a.readyProduce) {
      a.produceTimer += dt;
      if (a.produceTimer >= def.produceSeconds) {
        a.produceTimer = 0;
        a.readyProduce = def.produceItem;
      }
    }

    // Pick new walkable deck target inside enclosure / raft bounds
    a.idleTimer -= dt;
    const distToTarget = Math.hypot(a.targetX - a.x, a.targetZ - a.z);
    if (a.idleTimer <= 0 || distToTarget < 0.18) {
      if (a.idleTimer <= 0 && walkableTiles.length > 0) {
        a.idleTimer = 2.4 + Math.random() * 2.8;
        const cur = worldToTile(a.x, a.z);
        // Only pick targets from the walkable deck region connected to the animal (no hopping water gaps)
        const connected: TileState[] = [];
        const seen = new Set<string>();
        const queue: Array<{ gx: number; gz: number; depth: number }> = [
          { gx: cur.gx, gz: cur.gz, depth: 0 },
        ];
        seen.add(`${cur.gx},${cur.gz}`);
        while (queue.length > 0) {
          const node = queue.shift()!;
          const t = tiles.get(tileKey(node.gx, node.gz, 0));
          if (t && isAnimalWalkableTile(tiles, node.gx, node.gz)) connected.push(t);
          if (node.depth >= 3) continue;
          for (const [ox, oz] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            const ngx = node.gx + ox;
            const ngz = node.gz + oz;
            const k = `${ngx},${ngz}`;
            if (seen.has(k)) continue;
            if (!isAnimalWalkableTile(tiles, ngx, ngz)) continue;
            seen.add(k);
            queue.push({ gx: ngx, gz: ngz, depth: node.depth + 1 });
          }
        }
        const pool = connected.length > 0 ? connected : walkableTiles;
        const chosen = pool[Math.floor(Math.random() * pool.length)];
        const wc = tileToWorld(chosen.gx, chosen.gz);
        a.targetX = wc.x + (Math.random() - 0.5) * 0.7;
        a.targetZ = wc.z + (Math.random() - 0.5) * 0.7;
      }
    }

    // Real locomotion across walkable raft tiles (never drifting into ocean or through fences)
    const dx = a.targetX - a.x;
    const dz = a.targetZ - a.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.15) {
      const speed = a.kind === 'clucker' ? 1.25 : 0.95;
      const step = Math.min(d, speed * dt);
      const nx = a.x + (dx / d) * step;
      const nz = a.z + (dz / d) * step;
      const nextGrid = worldToTile(nx, nz);
      const curOk = isAnimalWalkableTile(tiles, curGrid.gx, curGrid.gz);
      if (curOk && isAnimalWalkableTile(tiles, nextGrid.gx, nextGrid.gz)) {
        a.x = nx;
        a.z = nz;
        a.facingX = dx >= 0 ? 1 : -1;
        a.walkPhase += dt * 6.5;
      } else {
        // Blocked by fence or ocean edge: halt and pick a new target soon
        a.targetX = a.x;
        a.targetZ = a.z;
        a.idleTimer = 0.6;
      }
    }
  }
}
