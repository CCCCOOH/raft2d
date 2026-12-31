import test from 'node:test';
import assert from 'node:assert/strict';
import { DT_FIXED, oceanWorldToLocal, localToOceanWorld, tileKey, tileToWorld } from '../src/shared/constants.js';
import { RaftSimulation } from '../src/shared/simulation.js';
import { getIslandCollider } from '../src/shared/systems/collision.js';
import { stepEnemies, isLandEnemyKind } from '../src/shared/systems/combat.js';
import { stepLivestock } from '../src/shared/systems/livestock.js';
import type { AnimalEntity, EnemyEntity } from '../src/shared/types.js';

function makeLandEnemy(kind: EnemyEntity['kind'], islandId: string, wx: number, wz: number): EnemyEntity {
  return {
    id: 9001,
    kind,
    islandId,
    x: 0,
    z: 0,
    wx,
    wz,
    hp: 34,
    maxHp: 34,
    phase: 'patrol',
    timer: 1,
    facingX: 1,
    hitFlash: 0,
    isBoss: false,
    targetPlayerId: null,
    submerged: false,
  };
}

test('Land animals stay anchored to their island, ignore raft/water players, and never walk onto ocean', () => {
  const sim = new RaftSimulation('LAND', 4242, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '船长', 0);
  const island = sim.islands.find((isl) => isl.biome !== 'ocean' && getIslandCollider(isl).active)!;
  assert.ok(island, 'need an active island');
  const col = getIslandCollider(island);

  // Spawn a polar bear near the island center; player stays on the raft at local (0,0)
  const bear = makeLandEnemy('polarBear', island.id, island.wx + 1, island.wz);
  const loc0 = oceanWorldToLocal(bear.wx!, bear.wz!, sim.nav.raftX, sim.nav.raftZ, sim.nav.raftHeading);
  bear.x = loc0.lx;
  bear.z = loc0.lz;
  p.inWater = false;
  p.onIslandId = null;
  p.x = 0;
  p.z = 0;

  for (let i = 0; i < 120; i++) {
    stepEnemies([bear], sim.players, 'normal', DT_FIXED, {
      islands: sim.islands,
      nav: sim.nav,
    });
  }
  assert.equal(bear.phase, 'patrol', 'land enemy must not aggro a player standing on the raft');
  assert.ok(
    Math.hypot(bear.wx! - island.wx, bear.wz! - island.wz) <= col.coreRadius - 0.7 + 1e-6,
    'land enemy stays inside island dry-land core'
  );
  const localOnRaft = oceanWorldToLocal(bear.wx!, bear.wz!, sim.nav.raftX, sim.nav.raftZ, sim.nav.raftHeading);
  assert.ok(Math.hypot(localOnRaft.lx - bear.x, localOnRaft.lz - bear.z) < 1e-6, 'local pos synced from world');

  // Sail the raft far away while chasing: enemy must remain on its island, NOT ride the raft / walk on water
  const wxBefore = bear.wx!;
  const wzBefore = bear.wz!;
  sim.nav.raftX += 180;
  sim.nav.raftZ += 40;
  for (let i = 0; i < 60; i++) {
    stepEnemies([bear], sim.players, 'normal', DT_FIXED, {
      islands: sim.islands,
      nav: sim.nav,
    });
  }
  assert.ok(Math.abs(bear.wx! - wxBefore) < 0.01 && Math.abs(bear.wz! - wzBefore) < 0.01, 'world pos does not follow raft');
  assert.ok(Math.hypot(bear.x, bear.z) > 150, 'enemy is far away in raft-local coords after sailing off');
  assert.ok(
    Math.hypot(bear.wx! - island.wx, bear.wz! - island.wz) <= col.coreRadius - 0.7 + 1e-6,
    'still on island dry land'
  );

  // Reset raft near island, place player on island dry land near shore: bear aggroes but is clamped to shore
  sim.nav.raftX = 0;
  sim.nav.raftZ = 0;
  sim.nav.raftHeading = 0;
  const shoreR = col.coreRadius * 0.92;
  const playerW = { wx: island.wx + shoreR, wz: island.wz };
  p.onIslandId = island.id;
  p.inWater = false;
  p.floor = 0;
  const ploc = oceanWorldToLocal(playerW.wx, playerW.wz, sim.nav.raftX, sim.nav.raftZ, sim.nav.raftHeading);
  p.x = ploc.lx;
  p.z = ploc.lz;
  const bearLoc = oceanWorldToLocal(island.wx, island.wz, sim.nav.raftX, sim.nav.raftZ, sim.nav.raftHeading);
  bear.x = bearLoc.lx;
  bear.z = bearLoc.lz;
  bear.wx = island.wx;
  bear.wz = island.wz;
  bear.phase = 'patrol';
  bear.timer = 0;

  for (let i = 0; i < 200; i++) {
    stepEnemies([bear], sim.players, 'normal', DT_FIXED, {
      islands: sim.islands,
      nav: sim.nav,
    });
  }
  assert.ok(
    Math.hypot(bear.wx! - island.wx, bear.wz! - island.wz) <= col.coreRadius - 0.7 + 1e-6,
    'chasing player near shore never pushes land enemy into the water'
  );

  // Player enters water right next to island: enemy loses aggro and never attacks
  p.inWater = true;
  p.onIslandId = null;
  p.hp = 100;
  for (let i = 0; i < 120; i++) {
    stepEnemies([bear], sim.players, 'normal', DT_FIXED, {
      islands: sim.islands,
      nav: sim.nav,
    });
  }
  assert.equal(bear.phase, 'patrol', 'water player is not a valid land-enemy target');
  assert.equal(p.hp, 100, 'swimming/raft player takes no land-enemy damage');
  assert.ok(isLandEnemyKind('warthog') && !isLandEnemyKind('shark') && !isLandEnemyKind('seagull'));
});

test('Livestock cannot be dropped into water and re-anchors to deck tiles when a tile is removed', () => {
  const sim = new RaftSimulation('LIVE', 9292, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '牧场主', 0);
  const start = tileToWorld(0, 0);

  const llama: AnimalEntity = {
    id: 501,
    kind: 'llama',
    name: '羊驼',
    variant: 'common',
    x: start.x,
    z: start.z,
    wx: 0,
    wz: 0,
    onRaft: false,
    captured: true,
    carriedBy: 'p1',
    hunger: 80,
    produceTimer: 0,
    readyProduce: null,
    facingX: 1,
    walkPhase: 0,
    targetX: start.x,
    targetZ: start.z,
    idleTimer: 2,
  };
  sim.animals.push(llama);
  p.carryingAnimalId = llama.id;
  p.inWater = true;
  p.x = 0;
  p.z = 0;

  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(p.carryingAnimalId, llama.id, 'cannot drop livestock while swimming in ocean');
  assert.equal(llama.carriedBy, 'p1');
  assert.equal(llama.onRaft, false);

  // Return to deck and drop: animal stands on raft
  p.inWater = false;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(p.carryingAnimalId, null);
  assert.equal(llama.onRaft, true);
  assert.equal(llama.carriedBy, null);

  // Simulate the deck tile under the llama being demolished while it is at a raft edge tile
  const edge = tileToWorld(1, 0);
  // Ensure a connected neighbor tile exists, and a standalone tile far away is NOT used as teleport target
  sim.tiles.set(tileKey(1, 0, 0), {
    ...sim.tiles.get(tileKey(0, 0, 0))!,
    gx: 1,
    gz: 0,
    station: null,
  });
  llama.x = edge.x;
  llama.z = edge.z;
  llama.targetX = edge.x;
  llama.targetZ = edge.z;
  sim.tiles.delete(tileKey(1, 0, 0));
  stepLivestock(sim.animals, sim.tiles, 0.05);
  const gg = tileToWorld(0, 0);
  assert.ok(
    Math.hypot(llama.x - gg.x, llama.z - gg.z) < 1.2,
    'orphaned livestock snaps back onto connected raft deck instead of standing on water'
  );
});
