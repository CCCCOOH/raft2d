import test from 'node:test';
import assert from 'node:assert/strict';
import { RaftSimulation } from '../src/shared/simulation.js';
import {
  BUILD_SUB_CATEGORIES,
  COSTS,
  CRAFT_RECIPES,
  CRAFT_SUB_CATEGORIES,
  RESEARCH_ITEMS,
  RESEARCH_SUB_CATEGORIES,
  STATION_META,
  TILE_SIZE,
  countItemInSlots,
  tileKey,
  tileToWorld,
} from '../src/shared/constants.js';
import {
  SHARK_RAFT_MARGIN,
  evaluateSharkNoSwim,
  projectSharkOutOfNoSwimZones,
} from '../src/shared/systems/shark.js';
import { StateInvariantChecker } from '../src/shared/diagnostics/invariants.js';
import type { IslandEntity, StationKind } from '../src/shared/types.js';

// ---------------------------------------------------------------------------
// 1. Shark No-Swim Zone Collision, Steering, Attack Anchor & Interpolation
// ---------------------------------------------------------------------------
test('Shark never clips raft hull or adjacent island across patrol/approach/telegraph/bite/retreat cycles', () => {
  const sim = new RaftSimulation('SHK0', 42, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '领航员', 0);
  const deck = tileToWorld(0, 0);
  p.x = deck.x;
  p.z = deck.z;
  p.floor = 0;

  // Build a slightly larger 3x2 raft right next to an island shoreline
  for (const [gx, gz] of [[1, -1], [1, 0]] as const) {
    sim.tiles.set(tileKey(gx, gz, 0), {
      ...sim.tiles.get(tileKey(0, 0, 0))!,
      gx,
      gz,
      station: null,
      hp: 100,
      maxHp: 100,
      armored: false,
      chestSlots: [],
    });
  }

  // Anchor raft tightly beside a tropical island (narrow channel edge case!)
  const anchorTile = sim.tiles.get(tileKey(0, 0, 0))!;
  anchorTile.station = 'anchorStationary';
  anchorTile.stationToggle = true;

  const isl: IslandEntity = {
    id: 'near_isl',
    name: '近海礁岛',
    biome: 'tropicalSmall',
    wx: 0,
    wz: -14.0,
    radius: 8.0,
    seed: 7,
    hasTradingPost: false,
    nodes: [],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: true,
  };
  sim.islands = [isl];
  sim.nav.raftX = 0;
  sim.nav.raftZ = 0;

  const checker = new StateInvariantChecker();
  const seenAttackAnchors: Array<{ x: number; z: number; tileX: number; tileZ: number }> = [];

  // Force 3 attack cycles + continuous patrol/retreat + bait diversion
  for (let cycle = 0; cycle < 3; cycle++) {
    sim.shark.biteCooldown = 0;
    sim.shark.phaseTimer = 0;
    if (cycle === 2) {
      // Throw shark bait on the opposite side of the raft to force cross-raft steering!
      sim.sharkBaits.push({ id: 99, x: 0, z: 10, ttl: 2.5 });
      sim.shark.x = 0;
      sim.shark.z = -4.2;
    }

    for (let i = 0; i < 220; i++) {
      // Keep raft undamaged so full multi-cycle test stays consistent
      for (const t of sim.tiles.values()) t.hp = t.maxHp;
      sim.step(0.05);

      checker.checkSharks([sim.shark], sim.tiles.values(), sim.islands, sim.nav, sim.time * 1000);

      if ((sim.shark.phase === 'telegraph' || sim.shark.phase === 'bite') && sim.shark.targetTileKey) {
        const tgt = sim.tiles.get(sim.shark.targetTileKey);
        if (tgt) {
          const twc = tileToWorld(tgt.gx, tgt.gz);
          seenAttackAnchors.push({ x: sim.shark.x, z: sim.shark.z, tileX: twc.x, tileZ: twc.z });
          const edgeDist = Math.max(
            Math.abs(sim.shark.x - twc.x),
            Math.abs(sim.shark.z - twc.z)
          );
          assert.ok(
            edgeDist >= TILE_SIZE * 0.5 + 0.45,
            `Shark attacked from too close/inside tile! edgeDist=${edgeDist.toFixed(2)}, min=${(TILE_SIZE * 0.5 + 0.45).toFixed(2)}`
          );
        }
      }
    }
  }

  const summary = checker.getSummary();
  assert.equal(summary.sharkRaftClipAlerts, 0, `Expected 0 raft clips, got ${summary.sharkRaftClipAlerts}: ${JSON.stringify(summary.violations)}`);
  assert.equal(summary.sharkIslandClipAlerts, 0, `Expected 0 island clips, got ${summary.sharkIslandClipAlerts}: ${JSON.stringify(summary.violations)}`);
  assert.ok(seenAttackAnchors.length > 0, 'Shark should have executed at least one exterior Attack Anchor telegraph/bite');
});

test('Shark forcibly spawned inside raft hull or island core is immediately ejected on next step', () => {
  const sim = new RaftSimulation('SHK_EJECT', 19, 'normal');
  sim.startGame();
  const isl: IslandEntity = {
    id: 'core_isl',
    name: '岩心岛',
    biome: 'tropicalSmall',
    wx: 25,
    wz: 0,
    radius: 7,
    seed: 11,
    hasTradingPost: false,
    nodes: [],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: false,
  };
  sim.islands = [isl];

  // 1. Inside raft center (0, 0)
  sim.shark.x = 0;
  sim.shark.z = 0;
  sim.step(0.05);
  let ev = evaluateSharkNoSwim(sim.shark.x, sim.shark.z, sim.tiles.values(), sim.islands, sim.nav, 0, 0);
  assert.equal(ev.insideRaft, false, 'Shark spawned inside raft must be ejected immediately');

  // 2. Inside island center (25, 0)
  sim.shark.x = 25;
  sim.shark.z = 0;
  sim.step(0.05);
  ev = evaluateSharkNoSwim(sim.shark.x, sim.shark.z, sim.tiles.values(), sim.islands, sim.nav, 0, 0);
  assert.equal(ev.insideIsland, false, 'Shark spawned inside island must be ejected immediately');

  // 3. Client interpolation chord crossing a raft corner gets clamped safely outside hull
  const clamped = projectSharkOutOfNoSwimZones(0.1, 0.1, sim.tiles.values(), sim.islands, sim.nav, SHARK_RAFT_MARGIN);
  const clampedEv = evaluateSharkNoSwim(clamped.x, clamped.z, sim.tiles.values(), sim.islands, sim.nav, 0, 0);
  assert.equal(clampedEv.insideRaft, false, 'Client interpolated shark point must be pushed outside raft hull');
});

// ---------------------------------------------------------------------------
// 2. Ghost Blueprint System: Place -> Multi-player Contribute -> Complete -> Cancel/Refund & Anti-Dupe
// ---------------------------------------------------------------------------
test('Blueprint flow: insufficient mats place ghost -> multi-player batch contribute -> auto-complete -> atomic cancel refund', () => {
  const sim = new RaftSimulation('BP01', 99, 'normal');
  sim.startGame();
  const p1 = sim.addPlayer('p1', '甲板手', 0);
  const p2 = sim.addPlayer('p2', '木匠', 1);

  // Research 'rope' so 'net' blueprint is unlocked
  sim.researched.add('rope');

  // Clear starter inventories so players start with controlled material counts
  p1.inventory.fill(null);
  p2.inventory.fill(null);
  const hostTile = tileToWorld(0, 0);
  p1.x = hostTile.x;
  p1.z = hostTile.z;
  p2.x = hostTile.x;
  p2.z = hostTile.z;

  // 'net' costs: { wood: 6, plastic: 4, rope: 4, nail: 2 }
  // Give p1 only partial wood (2) and plastic (4)
  p1.inventory[0] = { itemId: 'wood', qty: 2 };
  p1.inventory[1] = { itemId: 'plastic', qty: 4 };

  // 1. Place 'net' even with insufficient materials -> creates Ghost Blueprint without consuming mats!
  sim.handleAction('p1', {
    type: 'action',
    action: 'build',
    gx: 0,
    gz: 0,
    floor: 0,
    buildMode: 'net',
    rotation: Math.PI / 2,
  });

  assert.equal(sim.blueprints.size, 1, 'Insufficient materials on valid cell must place a Ghost Blueprint');
  const bp = Array.from(sim.blueprints.values())[0];
  assert.equal(bp.itemId, 'net');
  assert.equal(bp.gridX, 0);
  assert.equal(bp.gridY, 0);
  assert.equal(bp.status, 'active');
  assert.ok(Math.abs(bp.rotation - Math.PI / 2) < 1e-4, 'Blueprint must preserve rotation');
  assert.equal(countItemInSlots(p1.inventory, 'wood'), 2, 'Placing blueprint must not deduct materials prematurely');

  // Duplicate placement on same slot must be rejected
  sim.handleAction('p2', { type: 'action', action: 'build', gx: 0, gz: 0, floor: 0, buildMode: 'net' });
  assert.equal(sim.blueprints.size, 1, 'Cannot stack two blueprints on the same layer/cell');

  // 2. P1 contributes owned mats (wood 2/6, plastic 4/4)
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(countItemInSlots(p1.inventory, 'wood'), 0);
  assert.equal(countItemInSlots(p1.inventory, 'plastic'), 0);
  assert.equal(bp.contributed.wood, 2);
  assert.equal(bp.contributed.plastic, 4);

  // 3. P2 contributes excess wood (10) -> only remaining 4 taken!
  p2.inventory[0] = { itemId: 'wood', qty: 10 };
  p2.inventory[1] = { itemId: 'rope', qty: 4 };
  sim.handleAction('p2', { type: 'action', action: 'contributeBlueprint', blueprintId: bp.blueprintId, contributeMode: 'all' });
  assert.equal(countItemInSlots(p2.inventory, 'wood'), 6, 'Must NEVER over-deduct beyond remaining requirement');
  assert.equal(countItemInSlots(p2.inventory, 'rope'), 0);
  assert.equal(bp.contributed.wood, 6);
  assert.equal(bp.contributed.rope, 4);

  // 4. Test save/load round-trip preserves active blueprint & contributed progress!
  const exported = sim.exportSave();
  assert.equal(exported.blueprints?.length, 1);
  const simReloaded = new RaftSimulation('BP02', 99, 'normal');
  simReloaded.addPlayer('p1', '甲板手', 0);
  simReloaded.addPlayer('p2', '木匠', 1);
  assert.equal(simReloaded.loadSave(exported), true);
  assert.equal(simReloaded.blueprints.size, 1);
  const reloadedBp = Array.from(simReloaded.blueprints.values())[0];
  assert.equal(reloadedBp.contributed.wood, 6);
  assert.equal(reloadedBp.contributed.plastic, 4);
  assert.equal(reloadedBp.contributed.rope, 4);

  // 5. P2 adds final nail x2 -> auto-converts to REAL 'net' station!
  p2.inventory[2] = { itemId: 'nail', qty: 3 };
  sim.handleAction('p2', { type: 'action', action: 'interact' });
  assert.equal(sim.blueprints.size, 0, 'Completed blueprint must be removed atomically');
  assert.equal(countItemInSlots(p2.inventory, 'nail'), 1, 'Only remaining 2 nails should be consumed');
  assert.equal(sim.tiles.get(tileKey(0, 0, 0))?.station, 'net', 'Completed blueprint must materialize as real station');

  // Double-cancel after completion must NOT refund anything!
  sim.handleAction('p1', { type: 'action', action: 'cancelBlueprint', blueprintId: bp.blueprintId });
  assert.equal(countItemInSlots(p1.inventory, 'wood'), 0, 'Must never refund after blueprint completed');

  // 6. Cancel & atomic anti-duplication refund test
  p1.inventory.fill(null);
  p2.inventory.fill(null);
  p1.inventory[0] = { itemId: 'wood', qty: 3 };
  sim.handleAction('p1', { type: 'action', action: 'placeBlueprint', gx: -1, gz: 0, floor: 0, buildMode: 'purifier' });
  const bp2 = Array.from(sim.blueprints.values())[0];
  sim.handleAction('p1', { type: 'action', action: 'contributeBlueprint', blueprintId: bp2.blueprintId, contributeMode: 'all' });
  assert.equal(countItemInSlots(p1.inventory, 'wood'), 1); // purifier needs wood: 2

  // Attempt concurrent double cancel by p1 & p2
  sim.handleAction('p1', { type: 'action', action: 'cancelBlueprint', blueprintId: bp2.blueprintId });
  sim.handleAction('p2', { type: 'action', action: 'cancelBlueprint', blueprintId: bp2.blueprintId });
  assert.equal(sim.blueprints.size, 0);
  assert.equal(countItemInSlots(p1.inventory, 'wood'), 3, 'Cancelling player receives exact full refund');
  assert.equal(countItemInSlots(p2.inventory, 'wood'), 0, 'Second concurrent cancel must NOT duplicate refund');
});

test('Blueprint placement respects unlock gate & island overlap, and demolish cancels active blueprint for 100% refund', () => {
  const sim = new RaftSimulation('BP03', 55, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '规划师', 0);
  p.inventory.fill(null);
  const wc = tileToWorld(0, 0);
  p.x = wc.x;
  p.z = wc.z;

  // Locked station ('smelter') must NOT allow blueprint placement
  sim.handleAction('p1', { type: 'action', action: 'placeBlueprint', gx: 0, gz: 0, floor: 0, buildMode: 'smelter' });
  assert.equal(sim.blueprints.size, 0, 'Locked station cannot be placed as blueprint');

  // Unlocked station ('grill' costs wood:2, leaf:2) placed with wood:1 contributed, then cancelled via demolish
  p.inventory[0] = { itemId: 'wood', qty: 1 };
  sim.handleAction('p1', { type: 'action', action: 'build', gx: 0, gz: 0, floor: 0, buildMode: 'grill' });
  assert.equal(sim.blueprints.size, 1);
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(countItemInSlots(p.inventory, 'wood'), 0);

  sim.handleAction('p1', { type: 'action', action: 'demolish', gx: 0, gz: 0, floor: 0 });
  assert.equal(sim.blueprints.size, 0);
  assert.equal(countItemInSlots(p.inventory, 'wood'), 1, 'Demolishing a blueprint refunds 100% of contributed mats');
  assert.ok(sim.tiles.has(tileKey(0, 0, 0)), 'Demolishing a station blueprint must NOT delete the underlying tile');

  // Foundation blueprint overlapping an island must be rejected
  sim.islands = [
    {
      id: 'bp_block_isl',
      name: '阻挡岛',
      biome: 'tropicalSmall',
      wx: 3.0,
      wz: 0,
      radius: 4.0,
      seed: 1,
      hasTradingPost: false,
      nodes: [],
      puzzleProgress: 0,
      completed: false,
      bossSpawned: false,
      visited: false,
    },
  ];
  sim.handleAction('p1', { type: 'action', action: 'placeBlueprint', gx: 1, gz: 0, floor: 0, buildMode: 'tile' });
  assert.equal(sim.blueprints.size, 0, 'Foundation blueprint cannot overlap island land');
});

// ---------------------------------------------------------------------------
// 3. Handbook Secondary Category Integrity (Zero Orphans, Zero Empty Buckets)
// ---------------------------------------------------------------------------
test('All craft recipes, stations, and research items map cleanly to non-empty secondary categories', () => {
  const validCraftCats = new Set(CRAFT_SUB_CATEGORIES.map((c) => c.id).filter((id) => id !== 'all'));
  const craftCounts = new Map<string, number>();
  for (const rec of CRAFT_RECIPES) {
    assert.ok(validCraftCats.has(rec.uiCategory), `Craft recipe ${rec.id} has invalid uiCategory "${rec.uiCategory}"`);
    craftCounts.set(rec.uiCategory, (craftCounts.get(rec.uiCategory) ?? 0) + 1);
  }
  for (const c of validCraftCats) {
    assert.ok((craftCounts.get(c) ?? 0) > 0, `Craft category "${c}" must not be empty`);
  }

  const validBuildCats = new Set(BUILD_SUB_CATEGORIES.map((c) => c.id).filter((id) => id !== 'all'));
  const buildCounts = new Map<string, number>();
  for (const [key, meta] of Object.entries(STATION_META) as Array<[StationKind, (typeof STATION_META)[StationKind]]>) {
    assert.ok(validBuildCats.has(meta.uiCategory), `Station ${key} has invalid uiCategory "${meta.uiCategory}"`);
    assert.ok(COSTS[key], `Station ${key} must have a cost entry`);
    buildCounts.set(meta.uiCategory, (buildCounts.get(meta.uiCategory) ?? 0) + 1);
  }
  for (const c of validBuildCats) {
    assert.ok((buildCounts.get(c) ?? 0) > 0, `Build category "${c}" must not be empty`);
  }

  assert.deepEqual(
    RESEARCH_SUB_CATEGORIES.map((c) => c.id),
    ['all', 'available', 'unlocked']
  );
  assert.ok(RESEARCH_ITEMS.length > 0);
  for (const ri of RESEARCH_ITEMS) {
    assert.ok(ri.unlocksText.length > 0, `Research item ${ri.id} missing unlocksText`);
  }
});
