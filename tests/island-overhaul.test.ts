import assert from 'node:assert/strict';
import test from 'node:test';
import { DT_FIXED, oceanWorldToLocal } from '../src/shared/constants.js';
import { countItemInSlots } from '../src/shared/gameConfig.js';
import { RaftSimulation } from '../src/shared/simulation.js';
import { getCaveDelveStageLoot, getWorldNodeLoot } from '../src/shared/systems/diving.js';
import { generateProceduralIsland } from '../src/shared/systems/world.js';
import type { BiomeId, IslandEntity } from '../src/shared/types.js';
import { collectLightSources } from '../src/client/render/lighting.js';
import {
  createSculptedCliffGeometry,
  renderIslandCliffWallBuffer,
  renderIslandDecorBuffer,
  renderIslandLandmarkBuffer,
  renderIslandSummitBuffer,
  sampleCoastRadius,
  sampleTerraceRadius,
  type IslandDecorKind,
  type IslandLandmarkKind,
} from '../src/client/sprites/islandTerrain.js';

function countOpaque(data: Uint8ClampedArray): number {
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 128) n++;
  return n;
}

test('Sculpted 3D cliff walls, summit caps, all POI landmarks and decor props render cleanly', () => {
  const biomes: BiomeId[] = ['tropicalSmall', 'tropicalLarge', 'evergreen', 'arctic', 'story'];
  for (const biome of biomes) {
    const wall = renderIslandCliffWallBuffer(biome, 2);
    assert.equal(wall.width, 128);
    assert.equal(wall.height, 32);
    assert.ok(countOpaque(wall.data) > 3500, `Cliff wall for ${biome} must be opaque`);

    const summit = renderIslandSummitBuffer(biome, 2);
    assert.ok(countOpaque(summit.data) > 2200, `Summit cap for ${biome} must be non-empty`);
  }

  const coastGeo = createSculptedCliffGeometry(sampleCoastRadius, 3, 0.45, -0.24, 1.032, 1.095, 48, 5);
  assert.ok(coastGeo.getAttribute('position').count === 98, '48 segments must produce 98 ring vertices');
  assert.ok((coastGeo.getIndex()?.count ?? 0) === 288, '48 quads must produce 288 triangle indices');
  coastGeo.dispose();

  const terGeo = createSculptedCliffGeometry(sampleTerraceRadius, 3, 0.80, 0.43, 0.504, 0.558, 36, 3);
  assert.ok(terGeo.getAttribute('position').count === 74);
  terGeo.dispose();

  const poiLandmarks: IslandLandmarkKind[] = [
    'tradingPost',
    'shipwreckHull',
    'campsiteTent',
    'outpostTower',
    'glacierArch',
    'ancientRuins',
    'tropicalCairn',
    'evergreenTotem',
    'arcticSpire',
    'abandonedMast',
  ];
  for (const lm of poiLandmarks) {
    const f0 = renderIslandLandmarkBuffer(lm, 0);
    const f1 = renderIslandLandmarkBuffer(lm, 1);
    assert.ok(countOpaque(f0.data) > 240, `Landmark ${lm} frame 0 too sparse`);
    assert.ok(countOpaque(f1.data) > 240, `Landmark ${lm} frame 1 too sparse`);
  }

  const decorKinds: IslandDecorKind[] = [
    'boulder',
    'mossRock',
    'iceFloe',
    'fernTuft',
    'beachGrass',
    'dockPier',
    'coralDecor',
    'driftLog',
    'snowDrift',
    'pineShrub',
  ];
  for (const dk of decorKinds) {
    const buf = renderIslandDecorBuffer(dk);
    assert.ok(countOpaque(buf.data) > 80, `Decor sprite ${dk} too sparse`);
  }
});

test('Multi-stage cave delving rewards progressive loot and grants torch/headlamp illumination bonus', () => {
  const sim = new RaftSimulation('CAVE', 8101, 'peaceful');
  sim.startGame();
  const p = sim.addPlayer('p1', '洞穴探险者', 0);

  const isl: IslandEntity = {
    id: 'test_cave_isl',
    name: '极地浮冰岛',
    biome: 'arctic',
    poiKind: 'glacierCave',
    wx: 0,
    wz: 0,
    radius: 15,
    seed: 19,
    hasTradingPost: false,
    nodes: [
      {
        id: 9001,
        kind: 'caveEntrance',
        localX: 2,
        localZ: 0,
        submerged: false,
        hp: 3,
        maxHp: 3,
        harvested: false,
        meta: 'arctic',
      },
    ],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: true,
  };
  sim.islands = [isl];
  sim.nav.raftX = 0;
  sim.nav.raftZ = 0;
  sim.nav.raftHeading = 0;
  p.x = 2;
  p.z = 0;

  // Delve stage 1 without light
  const stage1Unlit = getCaveDelveStageLoot(isl.nodes[0], false);
  const stage1Lit = getCaveDelveStageLoot(isl.nodes[0], true);
  assert.ok(stage1Lit.loot[0][1] > stage1Unlit.loot[0][1], 'Illuminated cave delve must yield extra resources');

  // Equip headlamp and delve all 3 stages
  p.equipment.head = { itemId: 'headlamp', qty: 1 };
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(isl.nodes[0].hp, 2);
  assert.equal(isl.nodes[0].harvested, false);

  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(isl.nodes[0].hp, 1);
  assert.equal(isl.nodes[0].harvested, false);

  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(isl.nodes[0].hp, 0);
  assert.equal(isl.nodes[0].harvested, true);
  assert.ok(countItemInSlots(p.inventory, 'titaniumOre') >= 2, 'Arctic illuminated final cave stage must yield titaniumOre');
  assert.ok(countItemInSlots(p.inventory, 'batterySimple') >= 1, 'Arctic illuminated final cave stage must grant bonus battery');
});

test('Island campfire roasts held meat immediately and enforces 6s warm-up heal cooldown', () => {
  const sim = new RaftSimulation('FIRE', 8102, 'peaceful');
  sim.startGame();
  const p = sim.addPlayer('p1', '露营者', 0);

  const isl: IslandEntity = {
    id: 'test_fire_isl',
    name: '热带大岛',
    biome: 'tropicalLarge',
    poiKind: 'campsite',
    wx: 0,
    wz: 0,
    radius: 16,
    seed: 23,
    hasTradingPost: true,
    nodes: [
      { id: 9101, kind: 'campfire', localX: 1, localZ: 0, submerged: false, hp: 1, maxHp: 1, harvested: false },
    ],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: true,
  };
  sim.islands = [isl];
  sim.nav.raftX = 0;
  sim.nav.raftZ = 0;
  p.x = 1;
  p.z = 0;

  // Roast held raw meat
  p.inventory[0] = { itemId: 'rawMeat', qty: 2 };
  p.selectedHotbar = 0;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(countItemInSlots(p.inventory, 'cookedMeat'), 1, 'Campfire must roast held rawMeat');
  assert.equal(isl.nodes[0].harvested, false, 'Campfire must remain permanent');

  // Rest and warm up when injured (cooldown prevents spam)
  p.selectedHotbar = 4;
  p.inventory[4] = null;
  p.hp = 60;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(p.hp, 72);
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(p.hp, 72, 'Immediate second rest must respect 6s cooldown');

  sim.time += 6.5;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(p.hp, 84, 'Rest after cooldown must heal again');
});

test('Reef hook tiers scale mining speed and clearing a procedural island grants discovery & completion rewards', () => {
  const sim = new RaftSimulation('REEF', 8103, 'peaceful');
  sim.startGame();
  const p = sim.addPlayer('p1', '潜水矿工', 0);

  const titaniumNode = {
    id: 9201,
    kind: 'titaniumNode' as const,
    localX: 1,
    localZ: 0,
    submerged: true,
    hp: 3,
    maxHp: 3,
    harvested: false,
  };
  const plasticDmg = getWorldNodeLoot(titaniumNode, 'hookPlastic').damage;
  const scrapDmg = getWorldNodeLoot(titaniumNode, 'hookScrap').damage;
  const titaniumDmg = getWorldNodeLoot(titaniumNode, 'hookTitanium').damage;
  assert.ok(titaniumDmg > scrapDmg && scrapDmg > plasticDmg, 'Better hook tiers must mine hard reef ores faster');

  const isl: IslandEntity = {
    id: 'test_clear_isl',
    name: '沉船暗礁岛',
    biome: 'tropicalLarge',
    poiKind: 'shipwreck',
    wx: 0,
    wz: 0,
    radius: 15,
    seed: 29,
    hasTradingPost: true,
    nodes: [
      { id: 9202, kind: 'driftwoodPile', localX: 0, localZ: 0, submerged: false, hp: 1, maxHp: 1, harvested: false },
      { id: 9203, kind: 'watermelon', localX: 1, localZ: 0, submerged: false, hp: 1, maxHp: 1, harvested: false },
      { id: 9204, kind: 'pineapple', localX: -1, localZ: 0, submerged: false, hp: 1, maxHp: 1, harvested: false },
      { id: 9205, kind: 'campfire', localX: 4, localZ: 0, submerged: false, hp: 1, maxHp: 1, harvested: false },
    ],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: false,
  };
  sim.islands = [isl];
  sim.nav.raftX = 0;
  sim.nav.raftZ = 0;
  p.x = 0;
  p.z = 0;

  // Step once -> triggers island first-discovery notification!
  sim.step(DT_FIXED);
  assert.equal(isl.visited, true);
  assert.ok(
    sim.snapshot().events.some((e) => e.kind === 'radarPing' && (e.text ?? '').includes('发现 沉船暗礁岛')),
    'First arrival must emit discovery notification'
  );

  // Harvest all 3 non-campfire nodes -> triggers islandCleared reward (+2 tradeCoin, +2 reputation)!
  const coinsBefore = countItemInSlots(p.inventory, 'tradeCoin');
  const repBefore = sim.trading.reputation;
  for (const node of isl.nodes.slice(0, 3)) {
    const loc = oceanWorldToLocal(isl.wx, isl.wz, sim.nav.raftX, sim.nav.raftZ, sim.nav.raftHeading);
    p.x = loc.lx + node.localX;
    p.z = loc.lz + node.localZ;
    sim.handleAction('p1', { type: 'action', action: 'interact' });
  }

  assert.equal(isl.completed, true, 'Harvesting island nodes must mark procedural island completed');
  assert.equal(countItemInSlots(p.inventory, 'tradeCoin'), coinsBefore + 2);
  assert.equal(sim.trading.reputation, repBefore + 2);
  assert.ok(
    sim.snapshot().events.some((e) => e.kind === 'islandCleared'),
    'Completing island exploration must emit islandCleared celebration event'
  );

  // Night lighting system collects island campfire & trading post lantern!
  const snap = sim.snapshot();
  const lights = collectLightSources(snap, snap.players[0], { focusX: 0, focusZ: 0 });
  assert.ok(lights.some((l) => l.id === `isl_tp_${isl.id}`), 'Trading Post kiosk must emit warm lantern light');
  assert.ok(lights.some((l) => l.id === 'isl_fire_9205'), 'Island campfire must emit warm flickering firelight');
});

test('Procedural islands generate varied biomes, caves, campfires, treasures and reef nodes', () => {
  let foundCave = false;
  let foundCampfire = false;
  let foundTreasure = false;
  let foundArctic = false;
  for (let cx = -6; cx <= 6; cx++) {
    for (let cz = -6; cz <= 2; cz++) {
      const isl = generateProceduralIsland(98765, cx, cz);
      if (!isl) continue;
      if (isl.biome === 'arctic') foundArctic = true;
      for (const n of isl.nodes) {
        if (n.kind === 'caveEntrance' && n.maxHp === 3) foundCave = true;
        if (n.kind === 'campfire') foundCampfire = true;
        if (n.kind === 'treasure') foundTreasure = true;
      }
    }
  }
  assert.equal(foundCave, true, 'Large/evergreen/arctic islands must generate multi-stage 3-HP caves');
  assert.equal(foundCampfire, true, 'Islands must generate interactive campfires');
  assert.equal(foundTreasure, true, 'Islands must generate buried treasure mounds');
  assert.equal(foundArctic, true, 'Northern chunks must generate Arctic glacier islands');
});
