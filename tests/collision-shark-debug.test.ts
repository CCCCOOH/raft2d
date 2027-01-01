import test from 'node:test';
import assert from 'node:assert/strict';
import { RaftSimulation } from '../src/shared/simulation.js';
import {
  ISLAND_COLLISION_CONFIG,
  SHARK_CONFIG,
  localToOceanWorld,
  tileKey,
  tileToWorld,
} from '../src/shared/constants.js';
import { getIslandCollider } from '../src/shared/systems/collision.js';
import { countItemInSlots } from '../src/shared/data/index.js';

// ---------------------------------------------------------------------------
// 1. Authoritative Island Collision (Raft & Debris Never Clip Through Islands)
// ---------------------------------------------------------------------------
test('Raft collides with island core, slides tangentially on angled impact, and locks velocity when anchored', () => {
  const sim = new RaftSimulation('COL1', 123, 'peaceful');
  sim.startGame();
  sim.addPlayer('p1', '领航员', 0);

  // Place a solid island directly ahead (North, slightly offset in X for tangential slide)
  const isl = {
    id: 'col_isl',
    name: '碰撞测试岛',
    biome: 'tropicalLarge' as const,
    wx: 3,
    wz: -18,
    radius: 10,
    seed: 42,
    hasTradingPost: false,
    nodes: [],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: false,
  };
  sim.islands = [isl];
  const col = getIslandCollider(isl);

  // Sail strongly North (-Z) straight toward island
  sim.nav.raftX = 0;
  sim.nav.raftZ = 0;
  sim.nav.windAngle = -Math.PI / 2;
  sim.nav.windSpeed = 4.5;
  sim.nav.raftVx = 0;
  sim.nav.raftVz = -4.5;

  for (let i = 0; i < 160; i++) {
    sim.step(0.05);
    // Verify EVERY 1F foundation tile stays strictly outside the island's solid land core!
    for (const t of sim.tiles.values()) {
      if (t.floor !== 0) continue;
      const wc = tileToWorld(t.gx, t.gz);
      const wp = localToOceanWorld(wc.x, wc.z, sim.nav.raftX, sim.nav.raftZ, sim.nav.raftHeading);
      const dist = Math.hypot(wp.wx - col.wx, wp.wz - col.wz);
      assert.ok(
        dist >= col.coreRadius + ISLAND_COLLISION_CONFIG.TILE_COLLISION_RADIUS - 0.05,
        `Raft tile penetrated island core at step ${i}: dist=${dist.toFixed(2)}, min=${(col.coreRadius + ISLAND_COLLISION_CONFIG.TILE_COLLISION_RADIUS).toFixed(2)}`
      );
    }
  }

  // Tangential slide should have deflected raft sideways (-X) past the offset island
  assert.ok(sim.nav.raftX < -1.0, `Expected tangential slide in -X, got raftX=${sim.nav.raftX}`);

  // Now drop anchor right beside island -> velocity must hard-lock to 0 (zero shoreline jitter)
  const anchorTile = sim.tiles.get(tileKey(0, 0, 0))!;
  anchorTile.station = 'anchorStationary';
  anchorTile.stationToggle = true;
  sim.nav.raftX = col.wx;
  sim.nav.raftZ = col.wz + col.coreRadius + 3.0;
  sim.nav.raftVx = 0;
  sim.nav.raftVz = -3.0;

  sim.step(0.05);
  const lockedX = sim.nav.raftX;
  const lockedZ = sim.nav.raftZ;
  assert.equal(sim.nav.raftSpeed, 0, 'Anchored raft speed must be hard-locked to 0');
  for (let i = 0; i < 20; i++) sim.step(0.05);
  assert.ok(
    Math.hypot(sim.nav.raftX - lockedX, sim.nav.raftZ - lockedZ) < 1e-6,
    'Anchored raft near shore must not jitter'
  );
});

test('Debris deflects around island boundary or recycles when stranded, never clipping through island core', () => {
  const sim = new RaftSimulation('DEB1', 456, 'peaceful');
  sim.startGame();
  sim.addPlayer('p1', '捞网手', 0);

  // Anchor raft so coordinates stay clean
  const t0 = sim.tiles.get(tileKey(0, 0, 0))!;
  t0.station = 'anchorStationary';
  t0.stationToggle = true;
  sim.nav.raftX = 0;
  sim.nav.raftZ = 0;
  sim.nav.windAngle = Math.PI / 2; // flow +Z (South)
  sim.nav.windSpeed = 2.6;

  const isl = {
    id: 'deb_isl',
    name: '漂浮物挡板岛',
    biome: 'tropicalSmall' as const,
    wx: 0,
    wz: -12,
    radius: 6,
    seed: 9,
    hasTradingPost: false,
    nodes: [],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: false,
  };
  sim.islands = [isl];
  const col = getIslandCollider(isl);

  // Spawn debris directly upstream of the island moving +Z straight into it
  sim.debris = [
    {
      id: 700,
      kind: 'wood',
      x: 0.4,
      z: -21,
      vx: 0,
      vz: 2.2,
      rot: 0,
      swayPhase: 0,
      scale: 1,
      hookedBy: null,
      spawnBounce: 0,
    },
    {
      id: 701,
      kind: 'plastic',
      x: -0.5,
      z: -21,
      vx: 0,
      vz: 2.2,
      rot: 0,
      swayPhase: 1,
      scale: 1,
      hookedBy: null,
      spawnBounce: 0,
    },
  ];

  for (let i = 0; i < 200; i++) {
    sim.step(0.05);
    for (const d of sim.debris) {
      const wp = localToOceanWorld(d.x, d.z, sim.nav.raftX, sim.nav.raftZ, sim.nav.raftHeading);
      const dist = Math.hypot(wp.wx - col.wx, wp.wz - col.wz);
      assert.ok(
        dist >= col.coreRadius + ISLAND_COLLISION_CONFIG.DEBRIS_RADIUS - 0.05,
        `Debris ${d.id} clipped into island at step ${i}: dist=${dist.toFixed(2)}`
      );
    }
  }
});

// ---------------------------------------------------------------------------
// 2. Raft-like Shark Explicit State Machine & Continuous Chew / Chase-Off
// ---------------------------------------------------------------------------
test('Shark executes PATROL -> APPROACH -> TELEGRAPH -> continuous BITE (20 dmg x 5 = 100 HP) -> RETREAT -> COOLDOWN', () => {
  const sim = new RaftSimulation('SHRK', 789, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '守望者', 0);
  const deck = tileToWorld(0, 0);
  p.x = deck.x;
  p.z = deck.z;
  sim.islands = []; // Open ocean so anchored/island rate doesn't skew timing

  // Trigger immediate attack cycle
  sim.shark.phase = 'patrol';
  sim.shark.biteCooldown = 0;
  sim.shark.phaseTimer = 0;

  const seenPhases = new Set<string>();
  const initialTotalHp = Array.from(sim.tiles.values()).reduce((s, t) => s + t.hp, 0);
  const initialTileCount = sim.tiles.size;
  let biteEvents = 0;

  // Step until the shark finishes chewing through the unarmored tile, retreats, and enters cooldown
  let enteredCooldown = false;
  for (let i = 0; i < 600; i++) {
    sim.step(0.05);
    for (const ev of sim.buildDelta().events ?? []) {
      if (ev.kind === 'bite' && ev.text === '鲨鱼啃咬!') biteEvents += 1;
    }
    const curPhase: string = sim.shark.phase;
    seenPhases.add(curPhase);
    if (curPhase === 'cooldown') {
      enteredCooldown = true;
      break;
    }
  }

  assert.ok(seenPhases.has('approach'), 'Shark must transition through approach');
  assert.ok(seenPhases.has('telegraph'), 'Shark must transition through telegraph windup');
  assert.ok(seenPhases.has('bite'), 'Shark must transition through bite');
  assert.ok(seenPhases.has('retreat'), 'Shark must transition through retreat');
  assert.equal(enteredCooldown, true, 'Shark must enter cooldown after destroying tile');

  // Exact Raft rule: continuous chewing (5 bites x 20 dmg = 100 HP) destroys unarmored tile if uninterrupted
  assert.equal(biteEvents, 5, `Expected 5 chew bites to break 100HP foundation, got ${biteEvents}`);
  assert.equal(sim.tiles.size, initialTileCount - 1, 'Uninterrupted shark chew must destroy the targeted edge tile');
  assert.equal(sim.shark.targetTileKey, null, 'Target tile key clears after tile breaks');

  const afterTotalHp = Array.from(sim.tiles.values()).reduce((s, t) => s + t.hp, 0);
  assert.equal(
    initialTotalHp - afterTotalHp,
    100,
    'Destroying one 100 HP tile removes exactly 100 HP from total raft HP'
  );

  // Verify Normal Raft attack cooldown is ~5 minutes (280-320s)
  assert.ok(
    sim.shark.biteCooldown >= SHARK_CONFIG.BITE_COOLDOWN_MIN - 2 &&
      sim.shark.biteCooldown <= SHARK_CONFIG.BITE_COOLDOWN_MAX,
    `Expected cooldown in [${SHARK_CONFIG.BITE_COOLDOWN_MIN}, ${SHARK_CONFIG.BITE_COOLDOWN_MAX}], got ${sim.shark.biteCooldown}`
  );

  // Stepping another 20 seconds (well under ~300s cooldown) must NOT cause another bite!
  for (let i = 0; i < 400; i++) sim.step(0.05);
  const hpAfter20s = Array.from(sim.tiles.values()).reduce((s, t) => s + t.hp, 0);
  assert.equal(hpAfter20s, afterTotalHp, 'Shark must NOT bite again during ~5min Raft cooldown');
});

test('Spear hits during TELEGRAPH interrupt shark (Raft 15 dmg threshold), trigger RETREAT, and consume full cooldown', () => {
  const sim = new RaftSimulation('INTP', 321, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '矛手', 0);
  const t0 = sim.tiles.get(tileKey(0, 0, 0))!;
  const wc = tileToWorld(0, 0);
  p.x = wc.x;
  p.z = wc.z;
  p.inventory[0] = { itemId: 'spearMetal', qty: 1, durability: 40, maxDurability: 40 };
  p.selectedHotbar = 0;

  // Put shark in telegraph right next to player
  sim.shark.phase = 'telegraph';
  sim.shark.targetTileKey = tileKey(0, 0, 0);
  sim.shark.x = wc.x + 1.8;
  sim.shark.z = wc.z;
  sim.shark.windupProgress = 0.4;
  sim.shark.staggerHits = 0;

  // Metal spear (10 dmg): 1 hit is not enough (10 < 15), 2 hits (20 >= 15) chases Bruce off!
  sim.handleAction('p1', { type: 'action', action: 'primary', aimX: sim.shark.x, aimZ: sim.shark.z });
  assert.notEqual(sim.shark.phase, 'retreat', 'Single metal spear hit (10 dmg) should not yet hit 15 dmg threshold');
  p.spearCooldown = 0;
  sim.handleAction('p1', { type: 'action', action: 'primary', aimX: sim.shark.x, aimZ: sim.shark.z });

  assert.equal(sim.shark.phase, 'retreat', '2 metal spear hits (20 dmg) must chase Bruce off immediately');
  assert.equal(t0.hp, t0.maxHp, 'Chased-off telegraph must deal 0 damage to raft');
  assert.ok(
    sim.shark.biteCooldown >= SHARK_CONFIG.BITE_COOLDOWN_MIN,
    'Chasing shark off must consume full Normal (~5min) cooldown'
  );
});

test('Shark aggro is suppressed when all players are ashore exploring an island', () => {
  const sim = new RaftSimulation('AGGR', 654, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '探险家', 0);
  const isl = {
    id: 'safe_isl',
    name: '安全岛',
    biome: 'tropicalSmall' as const,
    wx: 25,
    wz: 0,
    radius: 10,
    seed: 1,
    hasTradingPost: false,
    nodes: [],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: false,
  };
  sim.islands = [isl];
  p.x = 25;
  p.z = 0;

  sim.shark.phase = 'patrol';
  sim.shark.biteCooldown = 5;
  sim.step(0.05);
  assert.equal(sim.shark.aggroSuppressed, true, 'Shark raft aggro must be suppressed when all players are ashore');
  assert.equal(sim.shark.biteCooldown, 5, 'Cooldown pauses while all players are ashore');
});

// ---------------------------------------------------------------------------
// 3. Delta Snapshot Bandwidth Optimization & Debug Modifier Tests
// ---------------------------------------------------------------------------
test('Dirty-gated buildDelta() omits unchanged heavy static state for huge bandwidth savings', () => {
  const sim = new RaftSimulation('DLTA', 999, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '测试员', 0);
  // Keep random initial debris outside E-pickup radius so inventory truly stays unchanged for 1 tick
  sim.debris = sim.debris.filter((d) => Math.hypot(d.x - p.x, d.z - p.z) > 3.0);

  const fullBytes = Buffer.byteLength(JSON.stringify(sim.snapshot()), 'utf8');
  // First delta warms signatures
  sim.buildDelta();
  sim.step(0.05);
  const steadyDelta = sim.buildDelta();
  const deltaBytes = Buffer.byteLength(JSON.stringify(steadyDelta), 'utf8');

  assert.equal(steadyDelta.islands, undefined, 'Unchanged islands must be omitted in steady delta');
  assert.equal(steadyDelta.tiles, undefined, 'Unchanged tiles must be omitted in steady delta');
  assert.equal(steadyDelta.players[0].inventory, undefined, 'Unchanged inventory must be omitted in steady delta');
  assert.ok(
    deltaBytes < fullBytes * 0.45,
    `Steady delta (${deltaBytes}B) should be <45% of full snapshot (${fullBytes}B)`
  );
});

test('Debug modifier warps near island at N meters, aligns current, and supports anchor/godMode/starterMats', () => {
  const sim = new RaftSimulation('DBG1', 111, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '开发者', 0);

  const res = sim.handleDebugCommand('p1', {
    kind: 'warpNearIsland',
    distance: 35,
    islandType: 'tropicalLarge',
    autoAnchor: false,
    resetShark: true,
  });
  assert.equal(res.ok, true);
  assert.equal(sim.nav.anchored, false);
  assert.equal(sim.shark.phase, 'cooldown');
  assert.ok(sim.shark.biteCooldown >= SHARK_CONFIG.BITE_COOLDOWN_MIN);

  const dbgIsl = sim.islands.find((i) => i.id.startsWith('dbg_isl_'));
  assert.ok(dbgIsl, 'Debug island should be spawned ahead of raft');
  assert.ok(dbgIsl.wz < sim.nav.raftZ, 'Debug island should lie directly ahead (-Z) of raft');

  // Toggle anchor & god mode & give starter mats
  sim.handleDebugCommand('p1', { kind: 'toggleAnchor' });
  assert.equal(sim.nav.anchored, true);

  sim.handleDebugCommand('p1', { kind: 'toggleGodMode' });
  sim.handleDebugCommand('p1', { kind: 'toggleLockVitals' });
  p.hp = 10;
  p.hunger = 10;
  p.thirst = 10;
  sim.step(0.05);
  assert.equal(p.hp, p.maxHp, 'godMode locks HP to max');
  assert.equal(p.hunger, 100, 'lockVitals locks hunger to 100');
  assert.equal(p.thirst, 100, 'lockVitals locks thirst to 100');

  const woodBefore = countItemInSlots(p.inventory, 'wood');
  sim.handleDebugCommand('p1', { kind: 'giveStarterMats' });
  assert.ok(countItemInSlots(p.inventory, 'wood') >= woodBefore + 20);
  assert.ok(countItemInSlots(p.inventory, 'spearMetal') >= 1);
});
