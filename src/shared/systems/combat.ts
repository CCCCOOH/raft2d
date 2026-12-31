import { localToOceanWorld, oceanWorldToLocal } from '../constants.js';
import { ENEMIES } from '../data/index.js';
import { DIFFICULTY_CONFIGS, getPlayerArmorReduction } from '../gameConfig.js';
import { updateBirdStuckRecovery } from './birds.js';
import { getIslandCollider, type IslandCollider } from './collision.js';
import type {
  AnimalEntity,
  DifficultyId,
  EnemyEntity,
  EnemyKind,
  IslandEntity,
  NavigationState,
  PlayerState,
  ProjectileEntity,
} from '../types.js';

/**
 * Land-bound island enemies (SSOT): they are anchored to their home island in ocean-world space,
 * cannot enter shallow/deep water, and can never chase a player onto a raft.
 */
const LAND_ENEMY_KINDS: ReadonlySet<EnemyKind> = new Set<EnemyKind>([
  'warthog',
  'mudhog',
  'lurker',
  'bear',
  'mamaBear',
  'butlerBot',
  'polarBear',
  'hyena',
  'alphaHyena',
  'olof',
]);

export function isLandEnemyKind(kind: EnemyKind): boolean {
  return LAND_ENEMY_KINDS.has(kind);
}

/** Body margin kept inside the island dry-land core so land enemies never stand in surf/water. */
const LAND_ENEMY_SHORE_MARGIN = 0.72;

function resolveLandEnemyHome(
  e: EnemyEntity,
  nav: NavigationState,
  islands: ReadonlyArray<IslandEntity>
): IslandCollider | null {
  if (e.islandId) {
    const byId = islands.find((isl) => isl.id === e.islandId);
    if (byId) {
      const col = getIslandCollider(byId);
      return col.active ? col : null;
    }
  }
  const wx = e.wx ?? localToOceanWorld(e.x, e.z, nav.raftX, nav.raftZ, nav.raftHeading).wx;
  const wz = e.wz ?? localToOceanWorld(e.x, e.z, nav.raftX, nav.raftZ, nav.raftHeading).wz;
  let best: IslandCollider | null = null;
  let bestD = Infinity;
  for (let i = 0; i < islands.length; i++) {
    const col = getIslandCollider(islands[i]);
    if (!col.active) continue;
    const d = Math.hypot(wx - col.wx, wz - col.wz);
    if (d <= col.coreRadius + 8 && d < bestD) {
      bestD = d;
      best = col;
    }
  }
  return best;
}

function clampWorldToIslandCore(
  wx: number,
  wz: number,
  col: IslandCollider
): { wx: number; wz: number } {
  const maxR = Math.max(0.8, col.coreRadius - LAND_ENEMY_SHORE_MARGIN);
  const dx = wx - col.wx;
  const dz = wz - col.wz;
  const d = Math.hypot(dx, dz);
  if (d <= maxR) return { wx, wz };
  if (d < 1e-4) return { wx: col.wx, wz: col.wz };
  return {
    wx: col.wx + (dx / d) * maxR,
    wz: col.wz + (dz / d) * maxR,
  };
}

export function computeMetalDetectorSignal(
  p: PlayerState,
  islands: IslandEntity[],
  nav: NavigationState
): number {
  const held = p.inventory[p.selectedHotbar];
  if (!held || held.itemId !== 'metalDetector') return 0;

  let bestDist = Infinity;
  for (const isl of islands) {
    const { lx, lz } = oceanWorldToLocal(isl.wx, isl.wz, nav.raftX, nav.raftZ, nav.raftHeading);
    for (const node of isl.nodes) {
      if (node.harvested || node.kind !== 'treasure') continue;
      const d = Math.hypot(lx + node.localX - p.x, lz + node.localZ - p.z);
      if (d < bestDist) bestDist = d;
    }
  }
  if (bestDist > 26) return 0;
  if (bestDist > 14) return 0.3; // green slow beep
  if (bestDist > 6) return 0.65; // yellow medium beep
  return 1.0; // red rapid beep!
}

export function stepProjectiles(
  projectiles: ProjectileEntity[],
  enemies: EnemyEntity[],
  animals: AnimalEntity[],
  players: Map<string, PlayerState>,
  difficulty: DifficultyId,
  dt: number
): Array<{ kind: 'enemyHit' | 'enemyKill' | 'animalCapture' | 'playerHurt' | 'fireworkBurst'; x: number; z: number; enemy?: EnemyEntity; text?: string }> {
  const diff = DIFFICULTY_CONFIGS[difficulty];
  const out: Array<{ kind: 'enemyHit' | 'enemyKill' | 'animalCapture' | 'playerHurt' | 'fireworkBurst'; x: number; z: number; enemy?: EnemyEntity; text?: string }> = [];

  for (let i = projectiles.length - 1; i >= 0; i--) {
    const proj = projectiles[i];
    proj.ttl -= dt;
    proj.x += proj.vx * dt;
    proj.y += proj.vy * dt;
    proj.z += proj.vz * dt;
    proj.vy -= 9.5 * dt;

    if (proj.kind === 'firework' && proj.ttl <= 0.05) {
      out.push({ kind: 'fireworkBurst', x: proj.x, z: proj.z, text: '烟花!' });
      projectiles.splice(i, 1);
      continue;
    }

    if (proj.kind === 'netCanister') {
      const hitAnimal = animals.find(
        (a) => a.onRaft === false && !a.captured && Math.hypot(a.x - proj.x, a.z - proj.z) < 1.5
      );
      if (hitAnimal) {
        hitAnimal.captured = true;
        out.push({ kind: 'animalCapture', x: hitAnimal.x, z: hitAnimal.z, text: `网住${hitAnimal.name}!` });
        projectiles.splice(i, 1);
        continue;
      }
    }

    if (proj.kind === 'rock') {
      // Enemy screecher rock hits player
      for (const p of players.values()) {
        if (p.downed) continue;
        if (Math.hypot(p.x - proj.x, p.z - proj.z) < 1.2 && proj.y < 1.5) {
          const dmg = proj.damage * diff.enemyDamageMult * (1 - getPlayerArmorReduction(p.equipment));
          p.hp = Math.max(0, p.hp - dmg);
          p.hitFlash = 0.25;
          out.push({ kind: 'playerHurt', x: p.x, z: p.z });
          projectiles.splice(i, 1);
          break;
        }
      }
      if (proj.ttl <= 0 || proj.y < -0.5) projectiles.splice(i, 1);
      continue;
    }

    // Player arrows hit enemies
    if (proj.kind.startsWith('arrow')) {
      let hit = false;
      for (const e of enemies) {
        if (e.phase === 'dead') continue;
        if (Math.hypot(e.x - proj.x, e.z - proj.z) < (e.isBoss ? 2.2 : 1.3)) {
          const dealt =
            e.kind === 'rhinoShark' && !e.armorBroken
              ? Math.max(1, Math.round(proj.damage * 0.4))
              : proj.damage;
          e.hp -= dealt;
          e.hitFlash = 0.2;
          if (e.hp <= 0) {
            e.hp = 0;
            e.phase = 'dead';
            out.push({ kind: 'enemyKill', x: e.x, z: e.z, enemy: e });
          } else {
            out.push({ kind: 'enemyHit', x: e.x, z: e.z, enemy: e });
          }
          projectiles.splice(i, 1);
          hit = true;
          break;
        }
      }
      if (hit) continue;
    }

    if (proj.ttl <= 0 || proj.y < -1.2) {
      projectiles.splice(i, 1);
    }
  }
  return out;
}

export interface EnemyStepContext {
  projectiles?: ProjectileEntity[];
  nextProjId?: () => number;
  islands?: IslandEntity[];
  nav?: NavigationState;
}

export interface EnemyStepEvent {
  kind: 'pufferExplode' | 'rockDrop' | 'pillarSmash' | 'playerHurt';
  x: number;
  z: number;
  text?: string;
}

export function stepEnemies(
  enemies: EnemyEntity[],
  players: Map<string, PlayerState>,
  difficulty: DifficultyId,
  dt: number,
  ctx?: EnemyStepContext
): EnemyStepEvent[] {
  const diff = DIFFICULTY_CONFIGS[difficulty];
  const events: EnemyStepEvent[] = [];

  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
    if (e.phase === 'dead') {
      e.timer += dt;
      if (e.timer > 1.2) enemies.splice(i, 1);
      continue;
    }
    // Seagulls are driven by crop/scarecrow AI in simulation.ts
    if (e.kind === 'seagull') continue;

    // Land enemies are world-anchored to their home island. Sync their raft-local render position
    // from the authoritative world coords and clamp them inside the island dry-land core every tick,
    // so sailing away leaves them on their island instead of dragging them across the ocean.
    const landHome =
      ctx?.nav && ctx.islands && isLandEnemyKind(e.kind)
        ? resolveLandEnemyHome(e, ctx.nav, ctx.islands)
        : null;
    if (landHome && ctx?.nav) {
      if (e.wx === undefined || e.wz === undefined) {
        const wp = localToOceanWorld(e.x, e.z, ctx.nav.raftX, ctx.nav.raftZ, ctx.nav.raftHeading);
        e.wx = wp.wx;
        e.wz = wp.wz;
      }
      if (!e.islandId) e.islandId = landHome.island.id;
      const clamped = clampWorldToIslandCore(e.wx, e.wz, landHome);
      e.wx = clamped.wx;
      e.wz = clamped.wz;
      const loc = oceanWorldToLocal(e.wx, e.wz, ctx.nav.raftX, ctx.nav.raftZ, ctx.nav.raftHeading);
      e.x = loc.lx;
      e.z = loc.lz;
    }
    const moveLandEnemy = (mx: number, mz: number): void => {
      if (!landHome || !ctx?.nav) {
        e.x += mx;
        e.z += mz;
        return;
      }
      const wp = localToOceanWorld(e.x + mx, e.z + mz, ctx.nav.raftX, ctx.nav.raftZ, ctx.nav.raftHeading);
      const clamped = clampWorldToIslandCore(wp.wx, wp.wz, landHome);
      e.wx = clamped.wx;
      e.wz = clamped.wz;
      const loc = oceanWorldToLocal(e.wx, e.wz, ctx.nav.raftX, ctx.nav.raftZ, ctx.nav.raftHeading);
      e.x = loc.lx;
      e.z = loc.lz;
    };

    // Distracted / Stunned state (Mama Bear eating berries, Boar missed-charge stun, Rhino Shark pillar stun)
    if (e.phase === 'distracted') {
      e.timer -= dt;
      if (e.timer <= 0) {
        e.phase = 'patrol';
        e.timer = 0.5;
      }
      continue;
    }

    if (!diff.hostileEnemies) {
      e.phase = 'patrol';
      continue;
    }

    const def = ENEMIES[e.kind];
    let nearest: PlayerState | null = null;
    let bestD = Infinity;
    for (const p of players.values()) {
      if (p.downed) continue;
      if (e.submerged && !p.inWater) continue;
      if (landHome) {
        // Land animals only aggro players physically standing on their own island dry land.
        // Players swimming, diving, or standing on a docked/distant raft are out of reach.
        if (p.inWater || p.floor !== 0) continue;
        if (p.onIslandId !== landHome.island.id) continue;
      }
      const d = Math.hypot(p.x - e.x, p.z - e.z);
      if (d < bestD) {
        bestD = d;
        nearest = p;
      }
    }

    // 1. Pufferfish: inflates on approach and self-destructs with AoE poison cloud
    if (e.kind === 'puffer') {
      if (e.phase === 'windup') {
        e.timer -= dt;
        if (e.timer <= 0) {
          // Detonate!
          for (const p of players.values()) {
            if (p.downed) continue;
            if (Math.hypot(p.x - e.x, p.z - e.z) <= 3.5) {
              const dmg = def.damage * diff.enemyDamageMult * (1 - getPlayerArmorReduction(p.equipment));
              p.hp = Math.max(0, p.hp - dmg);
              p.hitFlash = 0.35;
              events.push({ kind: 'playerHurt', x: p.x, z: p.z, text: `河豚毒爆 -${Math.round(dmg)}` });
            }
          }
          e.hp = 0;
          e.phase = 'dead';
          e.timer = 0;
          events.push({ kind: 'pufferExplode', x: e.x, z: e.z, text: '河豚自爆毒雾!' });
        }
        continue;
      }
      if (nearest && bestD <= def.aggroRange) {
        const dx = nearest.x - e.x;
        const dz = nearest.z - e.z;
        const len = Math.hypot(dx, dz) || 1;
        e.facingX = dx >= 0 ? 1 : -1;
        if (bestD <= 3.0) {
          e.phase = 'windup';
          e.timer = 1.4;
        } else {
          e.phase = 'chase';
          e.x += (dx / len) * def.speed * dt;
          e.z += (dz / len) * def.speed * dt;
        }
      } else {
        e.phase = 'patrol';
      }
      continue;
    }

    // 2. Screecher: circles overhead & drops boulders with ground warning target (ignores ground obstacles + stuck recovery)
    if (e.kind === 'screecher') {
      if (ctx?.nav && (e.wx === undefined || e.wz === undefined)) {
        const wp = localToOceanWorld(e.x, e.z, ctx.nav.raftX, ctx.nav.raftZ, ctx.nav.raftHeading);
        e.wx = wp.wx;
        e.wz = wp.wz;
      }
      if (nearest && bestD <= def.aggroRange) {
        const dx = nearest.x - e.x;
        const dz = nearest.z - e.z;
        const len = Math.hypot(dx, dz) || 1;
        e.facingX = dx >= 0 ? 1 : -1;

        if (e.phase === 'windup') {
          e.timer -= dt;
          if (e.timer <= 0) {
            const tx = e.targetX ?? nearest.x;
            const tz = e.targetZ ?? nearest.z;
            if (ctx?.projectiles && ctx.nextProjId) {
              ctx.projectiles.push({
                id: ctx.nextProjId(),
                kind: 'rock',
                ownerId: `enemy_${e.id}`,
                x: e.x,
                y: 4.5,
                z: e.z,
                vx: (tx - e.x) * 1.15,
                vy: 1.5,
                vz: (tz - e.z) * 1.15,
                damage: def.damage,
                ttl: 2.2,
              });
            }
            events.push({ kind: 'rockDrop', x: tx, z: tz, text: '巨鸟投石!' });
            e.phase = 'chase';
            e.timer = def.attackCooldown;
          }
          continue;
        }

        // Orbit player at ~7m distance
        const desiredDist = 7.2;
        const radial = (bestD - desiredDist) * 0.45;
        const perpX = -dz / len;
        const perpZ = dx / len;
        e.x += ((dx / len) * radial + perpX * def.speed * 0.8) * dt;
        e.z += ((dz / len) * radial + perpZ * def.speed * 0.8) * dt;
        if (ctx?.nav) {
          const wp = localToOceanWorld(e.x, e.z, ctx.nav.raftX, ctx.nav.raftZ, ctx.nav.raftHeading);
          e.wx = wp.wx;
          e.wz = wp.wz;
        }
        e.birdState = 'approach';
        e.phase = 'chase';
        e.timer -= dt;
        if (e.timer <= 0 && bestD <= def.attackRange) {
          e.phase = 'windup';
          e.targetX = nearest.x;
          e.targetZ = nearest.z;
          e.timer = 0.85;
        }
      } else {
        // Actively soar around home island in world space instead of freezing in place
        e.phase = 'patrol';
        e.birdState = 'cruise';
        if (ctx?.nav && ctx.islands && e.wx !== undefined && e.wz !== undefined) {
          const homeIsl = e.islandId ? ctx.islands.find((isl) => isl.id === e.islandId) : undefined;
          const cwx = homeIsl ? homeIsl.wx : ctx.nav.raftX;
          const cwz = homeIsl ? homeIsl.wz : ctx.nav.raftZ;
          const orbitR = homeIsl ? getIslandCollider(homeIsl).coreRadius + 5.0 : 14.0;
          e.orbitAngle = ((e.orbitAngle ?? e.id * 1.3) + (def.speed * 0.72 / Math.max(6, orbitR)) * dt) % (Math.PI * 2);
          const tx = cwx + Math.cos(e.orbitAngle) * orbitR;
          const tz = cwz + Math.sin(e.orbitAngle) * orbitR;
          const dx = tx - e.wx;
          const dz = tz - e.wz;
          const d = Math.hypot(dx, dz) || 1;
          const step = Math.min(d, def.speed * 0.85 * dt);
          e.wx += (dx / d) * step;
          e.wz += (dz / d) * step;
          e.facingX = dx >= 0 ? 1 : -1;
          const loc = oceanWorldToLocal(e.wx, e.wz, ctx.nav.raftX, ctx.nav.raftZ, ctx.nav.raftHeading);
          e.x = loc.lx;
          e.z = loc.lz;
        }
      }
      if (ctx?.nav && ctx.islands) {
        updateBirdStuckRecovery(e, ctx.islands, ctx.nav, dt, e.phase !== 'windup');
      }
      continue;
    }

    // 3. Warthog / Mudhog: straight-line windup charge + miss stun
    if (e.kind === 'warthog' || e.kind === 'mudhog') {
      if (e.phase === 'windup') {
        e.timer -= dt;
        if (e.timer <= 0) {
          e.phase = 'attack';
          e.timer = 0.65;
        }
        continue;
      }
      if (e.phase === 'attack') {
        moveLandEnemy((e.chargeVx ?? 0) * dt, (e.chargeVz ?? 0) * dt);
        e.timer -= dt;
        let hitPlayer = false;
        for (const p of players.values()) {
          if (p.downed) continue;
          if (landHome && (p.inWater || p.floor !== 0 || p.onIslandId !== landHome.island.id)) continue;
          if (Math.hypot(p.x - e.x, p.z - e.z) <= def.attackRange) {
            const dmg = def.damage * diff.enemyDamageMult * (1 - getPlayerArmorReduction(p.equipment));
            p.hp = Math.max(0, p.hp - dmg);
            p.hitFlash = 0.3;
            events.push({ kind: 'playerHurt', x: p.x, z: p.z, text: `冲锋撞击 -${Math.round(dmg)}` });
            hitPlayer = true;
            break;
          }
        }
        if (hitPlayer || e.timer <= 0) {
          // Brief stun recovery after charge
          e.phase = 'distracted';
          e.timer = hitPlayer ? 0.9 : 1.35;
        }
        continue;
      }
      if (nearest && bestD <= def.aggroRange) {
        const dx = nearest.x - e.x;
        const dz = nearest.z - e.z;
        const len = Math.hypot(dx, dz) || 1;
        e.facingX = dx >= 0 ? 1 : -1;
        if (bestD <= 7.5) {
          e.phase = 'windup';
          e.timer = 0.7;
          e.chargeVx = (dx / len) * def.speed * 2.15;
          e.chargeVz = (dz / len) * def.speed * 2.15;
          e.targetX = nearest.x;
          e.targetZ = nearest.z;
        } else {
          e.phase = 'chase';
          moveLandEnemy((dx / len) * def.speed * dt, (dz / len) * def.speed * dt);
        }
      } else {
        e.phase = 'patrol';
      }
      continue;
    }

    // 4. Rhino Shark Boss (Varuna Point): charges into concrete pillarTarget to smash armor!
    if (e.kind === 'rhinoShark') {
      if (e.phase === 'windup') {
        e.timer -= dt;
        if (e.timer <= 0) {
          e.phase = 'attack';
          e.timer = 1.15;
        }
        continue;
      }
      if (e.phase === 'attack') {
        e.x += (e.chargeVx ?? 0) * dt;
        e.z += (e.chargeVz ?? 0) * dt;
        e.timer -= dt;

        // Check collision with intact pillarTarget nodes on Varuna Point!
        let smashedPillar = false;
        if (ctx?.islands && ctx.nav) {
          const isl = ctx.islands.find((it) => it.id === e.islandId || it.storyId === 'varunaPoint');
          if (isl) {
            const { lx, lz } = oceanWorldToLocal(isl.wx, isl.wz, ctx.nav.raftX, ctx.nav.raftZ, ctx.nav.raftHeading);
            for (const node of isl.nodes) {
              if (node.harvested || node.kind !== 'pillarTarget') continue;
              const px = lx + node.localX;
              const pz = lz + node.localZ;
              if (Math.hypot(e.x - px, e.z - pz) <= 2.9) {
                node.hp = 0;
                node.harvested = true;
                e.armorBroken = true;
                e.hp = Math.max(0, e.hp - 35);
                e.hitFlash = 0.45;
                if (e.hp <= 0) {
                  e.phase = 'dead';
                  e.timer = 0;
                } else {
                  e.phase = 'distracted';
                  e.timer = 4.2;
                }
                events.push({ kind: 'pillarSmash', x: px, z: pz, text: '撞碎混凝土柱！犀牛鲨破防 -35' });
                smashedPillar = true;
                break;
              }
            }
          }
        }
        if (smashedPillar) continue;

        for (const p of players.values()) {
          if (p.downed || !p.inWater) continue;
          if (Math.hypot(p.x - e.x, p.z - e.z) <= def.attackRange) {
            const dmg = def.damage * diff.enemyDamageMult * (1 - getPlayerArmorReduction(p.equipment));
            p.hp = Math.max(0, p.hp - dmg);
            p.hitFlash = 0.35;
            events.push({ kind: 'playerHurt', x: p.x, z: p.z, text: `犀牛鲨冲撞 -${Math.round(dmg)}` });
            e.phase = 'chase';
            e.timer = def.attackCooldown;
            break;
          }
        }
        if (e.timer <= 0 && e.phase === 'attack') {
          e.phase = 'chase';
          e.timer = 1.6;
        }
        continue;
      }

      if (nearest && bestD <= def.aggroRange) {
        const dx = nearest.x - e.x;
        const dz = nearest.z - e.z;
        const len = Math.hypot(dx, dz) || 1;
        e.facingX = dx >= 0 ? 1 : -1;
        e.timer -= dt;
        if (e.timer <= 0 && bestD <= 14) {
          e.phase = 'windup';
          e.timer = 0.85;
          e.chargeVx = (dx / len) * def.speed * 1.95;
          e.chargeVz = (dz / len) * def.speed * 1.95;
          e.targetX = nearest.x;
          e.targetZ = nearest.z;
        } else {
          e.phase = 'chase';
          if (bestD > def.attackRange) {
            e.x += (dx / len) * def.speed * 0.75 * dt;
            e.z += (dz / len) * def.speed * 0.75 * dt;
          }
        }
      } else {
        e.phase = 'patrol';
      }
      continue;
    }

    // 5. Olof Boss (ranged thrower) & standard melee enemies (bear, mamaBear, anglerfish, lurker, butlerBot, polarBear, hyena, alphaHyena)
    if (nearest && bestD <= def.aggroRange) {
      e.phase = 'chase';
      const dx = nearest.x - e.x;
      const dz = nearest.z - e.z;
      const len = Math.hypot(dx, dz) || 1;
      e.facingX = dx >= 0 ? 1 : -1;

      if (e.kind === 'olof') {
        if (bestD < 4.5) {
          moveLandEnemy(-(dx / len) * def.speed * 0.65 * dt, -(dz / len) * def.speed * 0.65 * dt);
        } else if (bestD > def.attackRange) {
          moveLandEnemy((dx / len) * def.speed * dt, (dz / len) * def.speed * dt);
        }
        e.timer -= dt;
        if (e.timer <= 0 && bestD <= def.attackRange && ctx?.projectiles && ctx.nextProjId) {
          e.timer = def.attackCooldown;
          ctx.projectiles.push({
            id: ctx.nextProjId(),
            kind: 'rock',
            ownerId: `enemy_${e.id}`,
            x: e.x,
            y: 1.6,
            z: e.z,
            vx: (dx / len) * 11.5,
            vy: 3.0,
            vz: (dz / len) * 11.5,
            damage: def.damage,
            ttl: 2.0,
          });
          events.push({ kind: 'rockDrop', x: nearest.x, z: nearest.z, text: '奥洛夫投掷炸弹!' });
        }
        continue;
      }

      if (bestD > def.attackRange) {
        moveLandEnemy((dx / len) * def.speed * dt, (dz / len) * def.speed * dt);
      } else {
        e.timer -= dt;
        if (e.timer <= 0) {
          e.timer = def.attackCooldown;
          const armor = getPlayerArmorReduction(nearest.equipment);
          const dmg = def.damage * diff.enemyDamageMult * (1 - armor);
          nearest.hp = Math.max(0, nearest.hp - dmg);
          nearest.hitFlash = 0.25;
          events.push({ kind: 'playerHurt', x: nearest.x, z: nearest.z });
        }
      }
    } else {
      e.phase = 'patrol';
    }
  }
  return events;
}
