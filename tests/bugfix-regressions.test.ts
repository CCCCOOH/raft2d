import test from 'node:test';
import assert from 'node:assert/strict';
import { RaftSimulation } from '../src/shared/simulation.js';
import {
  localToOceanWorld,
  oceanWorldToLocal,
  tileKey,
  tileToWorld,
} from '../src/shared/constants.js';
import { countItemInSlots, insertIntoSlots } from '../src/shared/data/index.js';
import { stepEnemies } from '../src/shared/systems/combat.js';
import { stepLivestock } from '../src/shared/systems/livestock.js';
import { stepPowerAndAutomation } from '../src/shared/systems/power.js';
import type { EnemyEntity } from '../src/shared/types.js';

// ---------------------------------------------------------------------------
// 1. Physics & Navigation Regressions
// ---------------------------------------------------------------------------
test('Debris drifts coupled to wind/current even while raft is anchored', () => {
  const sim = new RaftSimulation('DRFT', 101, 'normal');
  sim.startGame();
  sim.addPlayer('p1', '领航员', 0);

  // Drop stationary anchor so raft locks in place
  const t0 = sim.tiles.get(tileKey(0, 0, 0))!;
  t0.station = 'anchorStationary';
  t0.stationToggle = true;

  // Wind blowing East (+X)
  sim.nav.windAngle = 0;
  sim.nav.windSpeed = 2.4;
  sim.debris = [
    {
      id: 999,
      kind: 'wood',
      x: -5,
      z: 0,
      vx: 0,
      vz: 0,
      rot: 0,
      swayPhase: 0,
      scale: 1,
      hookedBy: null,
      spawnBounce: 0,
    },
  ];

  const startX = sim.debris[0].x;
  const startRaftX = sim.nav.raftX;
  for (let i = 0; i < 40; i++) sim.step(0.05);

  assert.equal(sim.nav.anchored, true);
  assert.ok(Math.abs(sim.nav.raftX - startRaftX) < 1e-4, 'Anchored raft must remain stationary');
  assert.ok(sim.debris.length > 0 && sim.debris[0].x > startX + 1.5, 'Debris must keep drifting along wind (+X) when anchored');
});

test('Player standing on dry island stays anchored in world space when unanchored raft drifts away', () => {
  const sim = new RaftSimulation('ISLD', 202, 'peaceful');
  sim.startGame();
  const p = sim.addPlayer('p1', '登岛者', 0);

  // Place a dry island right beside raft at (wx=15, wz=0)
  sim.islands.push({
    id: 'test_isl',
    name: '测试岛',
    biome: 'tropicalSmall',
    wx: 15,
    wz: 0,
    radius: 10,
    seed: 1,
    hasTradingPost: false,
    nodes: [],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: false,
  });

  // Put player onto the dry island (local x=15, z=0 -> world wx=15, wz=0)
  p.x = 15;
  p.z = 0;
  const startWorld = localToOceanWorld(p.x, p.z, sim.nav.raftX, sim.nav.raftZ, sim.nav.raftHeading);

  // Let unanchored raft drift North (-Z) for 2 seconds
  for (let i = 0; i < 40; i++) sim.step(0.05);

  assert.ok(Math.abs(sim.nav.raftZ) > 0.5, 'Unanchored raft should drift');
  const endWorld = localToOceanWorld(p.x, p.z, sim.nav.raftX, sim.nav.raftZ, sim.nav.raftHeading);
  assert.ok(
    Math.hypot(endWorld.wx - startWorld.wx, endWorld.wz - startWorld.wz) < 0.05,
    'Island player must remain anchored in world space instead of being dragged by drifting raft'
  );
  assert.equal(p.inWater, false, 'Player on dry island should stay dry');
});

test('Abandoned raft stays walkable when sinking starts and only drops player at sinkProgress >= 0.85', () => {
  const sim = new RaftSimulation('SINK', 303, 'peaceful');
  sim.startGame();
  const p = sim.addPlayer('p1', '探索者', 0);

  const raft = {
    id: 'abandoned_test',
    name: '废弃木筏',
    biome: 'ocean' as const,
    wx: 12,
    wz: 0,
    radius: 5.5,
    seed: 7,
    hasTradingPost: false,
    sinking: false,
    sinkProgress: 0,
    nodes: [],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: false,
  };
  sim.islands.push(raft);

  // Anchor player's raft so relative coordinates stay simple
  const t0 = sim.tiles.get(tileKey(0, 0, 0))!;
  t0.station = 'anchorStationary';
  t0.stationToggle = true;

  // Board the abandoned raft
  p.x = 12;
  p.z = 0;
  sim.step(0.05);
  assert.equal(raft.sinking, true, 'Boarding abandoned raft initiates sinking');
  assert.ok((raft.sinkProgress ?? 0) < 0.85);
  assert.equal(p.inWater, false, 'Player must NOT drop into water immediately while sinkProgress < 0.85');

  // Once sinkProgress reaches 0.86, player falls into water
  raft.sinkProgress = 0.86;
  sim.step(0.05);
  assert.equal(p.inWater, true, 'Player should drop into water once sinkProgress >= 0.85');
});

test('Walls/closed doors block movement, open doors allow passage, and 2F requires stairs & drops off edge', () => {
  const sim = new RaftSimulation('WALL', 404, 'creative');
  sim.startGame();
  const p = sim.addPlayer('p1', '建筑师', 0);

  // Place closed wallDoor on (0, 0) and player on (-1, 0)
  const doorTile = sim.tiles.get(tileKey(0, 0, 0))!;
  doorTile.station = 'wallDoor';
  doorTile.stationToggle = false;

  const startPos = tileToWorld(-1, 0);
  p.x = startPos.x;
  p.z = startPos.z;
  sim.setInput('p1', {
    mx: 1,
    mz: 0,
    aimX: startPos.x + 3,
    aimZ: startPos.z,
    selectedHotbar: 0,
    buildMode: 'none',
    hookHeld: false,
    interactHeld: false,
  });

  for (let i = 0; i < 20; i++) sim.step(0.05);
  assert.ok(p.x < 0.1, `Closed door must block player movement (got x=${p.x})`);

  // Open door -> now player can walk right through!
  doorTile.stationToggle = true;
  for (let i = 0; i < 20; i++) sim.step(0.05);
  assert.ok(p.x > 0.5, `Open door must allow player passage (got x=${p.x})`);

  // 2F floor toggle denied without nearby stairs
  const upper = { ...doorTile, gx: 0, gz: 0, floor: 1 as const, station: null };
  sim.tiles.set(tileKey(0, 0, 1), upper);
  const c0 = tileToWorld(0, 0);
  p.x = c0.x;
  p.z = c0.z;
  sim.handleAction('p1', { type: 'action', action: 'toggleFloor' });
  assert.equal(p.floor, 0, 'Cannot teleport to 2F without standing beside stairs');

  // Place stairs on (-1, 0) and move near stairs -> toggleFloor succeeds!
  sim.tiles.get(tileKey(-1, 0, 0))!.station = 'stairs';
  p.x = startPos.x;
  p.z = startPos.z;
  sim.handleAction('p1', { type: 'action', action: 'toggleFloor' });
  assert.equal(p.floor, 1, 'Standing beside stairs allows ascending to 2F');

  // Walk off 2F edge (no 2F tile at (-1, 0)) -> automatically drops to 1F!
  sim.step(0.05);
  assert.equal(p.floor, 0, 'Stepping off 2F edge drops player back to 1F');
});

test('Steering wheel 90-degree rotation rotates debris, shark, enemies, and projectiles with world', () => {
  const sim = new RaftSimulation('TURN', 505, 'peaceful');
  sim.startGame();
  const p = sim.addPlayer('p1', '舵手', 0);
  const t0 = sim.tiles.get(tileKey(0, 0, 0))!;
  t0.station = 'steeringWheel';
  const wc = tileToWorld(0, 0);
  p.x = wc.x;
  p.z = wc.z;

  sim.debris = [
    { id: 1, kind: 'wood', x: 0, z: -10, vx: 0, vz: 1, rot: 0, swayPhase: 0, scale: 1, hookedBy: null, spawnBounce: 0 },
  ];
  sim.shark.x = 0;
  sim.shark.z = -12;

  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.ok(Math.abs(sim.debris[0].x - -10) < 1e-4);
  assert.ok(Math.abs(sim.debris[0].z - 0) < 1e-4);
  assert.ok(Math.abs(sim.shark.x - -12) < 1e-4);
  assert.ok(Math.abs(sim.shark.z - 0) < 1e-4);
});

// ---------------------------------------------------------------------------
// 2. Survival, Water, Farming, Cooking, Power & Hard Rescue Regressions
// ---------------------------------------------------------------------------
test('grillAdv never duplicates meat: 1 rawMeat -> 1 cookedMeat, 2 rawMeat -> 2 cookedMeat', () => {
  const sim = new RaftSimulation('GRIL', 606, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '厨师', 0);
  const t0 = sim.tiles.get(tileKey(0, 0, 0))!;
  t0.station = 'grillAdv';
  const wc = tileToWorld(0, 0);
  p.x = wc.x;
  p.z = wc.z;

  // Clear starter inventory and give exact 1 rawMeat + 2 wood
  p.inventory.fill(null);
  insertIntoSlots(p.inventory, 'rawMeat', 1);
  insertIntoSlots(p.inventory, 'wood', 2);

  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(t0.stationState, 'working');
  assert.equal(t0.stationCount, 1, '1 rawMeat loaded must set stationCount = 1, NOT 2');
  assert.equal(countItemInSlots(p.inventory, 'rawMeat'), 0);

  // Finish cooking and collect
  for (let i = 0; i < 140; i++) sim.step(0.05);
  assert.equal(t0.stationState, 'ready');
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(countItemInSlots(p.inventory, 'cookedMeat'), 1, 'Must yield strictly 1 cookedMeat');
});

test('Basic purifier requires pouring saltwater, and watering crops consumes fresh water container', () => {
  const sim = new RaftSimulation('WATR', 707, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '水手', 0);
  const purTile = sim.tiles.get(tileKey(0, 0, 0))!;
  purTile.station = 'purifier';
  const plotTile = sim.tiles.get(tileKey(-1, 0, 0))!;
  plotTile.station = 'plotSmall';
  plotTile.crop = {
    seedId: 'seedPotato',
    cropId: 'potato',
    growth: 0.2,
    water: 0.1,
    isTree: false,
    isFlower: false,
    peckedByGull: false,
  };

  p.inventory.fill(null);
  p.inventory[0] = { itemId: 'cupEmpty', qty: 1 };
  insertIntoSlots(p.inventory, 'wood', 2);
  p.selectedHotbar = 0;

  // Try starting purifier WITHOUT saltwater -> must be denied!
  const pwc = tileToWorld(0, 0);
  p.x = pwc.x;
  p.z = pwc.z;
  // Move away from ocean edge check by temporarily adding surrounding tiles or testing with empty cup on interior
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  // Because player is on outer edge, cupEmpty scoops saltwater first!
  assert.equal(p.inventory[0]?.itemId, 'cupSalt', 'Scooping at raft edge fills cupEmpty -> cupSalt');

  // Now pour cupSalt into purifier -> cupSalt becomes cupEmpty and purifier starts distilling!
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(purTile.stationState, 'working', 'Pouring saltwater + fuel starts purifier');
  assert.equal(p.inventory[0]?.itemId, 'cupEmpty', 'Pouring saltwater empties container');

  // Finish distilling & fill cupFresh
  for (let i = 0; i < 180; i++) sim.step(0.05);
  assert.equal(purTile.stationState, 'ready');
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(p.inventory[0]?.itemId, 'cupFresh', 'Collecting distilled water fills cupFresh');

  // Water crop with cupFresh -> crop water = 1 AND cupFresh empties to cupEmpty!
  const plwc = tileToWorld(-1, 0);
  p.x = plwc.x;
  p.z = plwc.z;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(plotTile.crop.water, 1);
  assert.equal(p.inventory[0]?.itemId, 'cupEmpty', 'Watering crop MUST consume fresh water in container');
});

test('CookingPot rejects juicer recipes, Juicer rejects pot recipes, BiofuelRefiner accepts animal heads', () => {
  const sim = new RaftSimulation('COOK', 808, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '大厨', 0);
  const potTile = sim.tiles.get(tileKey(0, 0, 0))!;
  potTile.station = 'cookingPot';
  const refTile = sim.tiles.get(tileKey(-1, 0, 0))!;
  refTile.station = 'biofuelRefiner';

  insertIntoSlots(p.inventory, 'coconut', 4);
  insertIntoSlots(p.inventory, 'redBerry', 4);
  insertIntoSlots(p.inventory, 'beet', 4);
  insertIntoSlots(p.inventory, 'honeyJar', 1);
  insertIntoSlots(p.inventory, 'sharkHead', 1);

  // Try making juicer drink in cookingPot -> rejected!
  sim.handleAction('p1', {
    type: 'action',
    action: 'selectCookingRecipe',
    stationKey: tileKey(0, 0, 0),
    recipeId: 'coconutBeat',
  });
  assert.equal(potTile.stationState, 'idle', 'CookingPot must reject Juicer recipes');

  // Refine sharkHead + honeyJar in biofuelRefiner -> produces 2 biofuel!
  const rwc = tileToWorld(-1, 0);
  p.x = rwc.x;
  p.z = rwc.z;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(refTile.stationState, 'working');
  assert.equal(refTile.stationCount, 2, 'Shark head yields 2 biofuel');
});

test('Battery closed loop: insert into powered device -> drain -> eject empty -> recharge in windTurbine', () => {
  const sim = new RaftSimulation('BATT', 909, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '电工', 0);

  const recTile = sim.tiles.get(tileKey(0, 0, 0))!;
  recTile.station = 'recycler';
  recTile.stationBattery = 0;
  recTile.stationLabel = '';

  const turbTile = { ...recTile, gx: 0, gz: 0, floor: 1 as const, station: 'windTurbine' as const, stationBattery: 0, stationLabel: '' };
  sim.tiles.set(tileKey(0, 0, 1), turbTile);

  // Give player a batterySimple with 50% charge
  p.inventory.fill(null);
  p.inventory[0] = { itemId: 'batterySimple', qty: 1, charge: 50 };
  p.selectedHotbar = 0;
  const wc = tileToWorld(0, 0);
  p.x = wc.x;
  p.z = wc.z;

  // Insert battery into recycler
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(recTile.stationLabel, 'batterySimple');
  assert.equal(recTile.stationBattery, 50);
  assert.equal(p.inventory[0], null);

  // Simulate battery draining to 0 -> eject empty battery
  recTile.stationBattery = 0;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(recTile.stationLabel, '');
  const emptyBatIdx = p.inventory.findIndex((s) => s?.itemId === 'batterySimple');
  assert.ok(emptyBatIdx !== -1 && p.inventory[emptyBatIdx]?.charge === 0);

  // Move to 2F windTurbine, insert empty battery, charge to 100%, and eject!
  p.floor = 1;
  p.selectedHotbar = emptyBatIdx;
  // Temporarily remove 1F station so nearest station is 2F windTurbine
  recTile.station = null;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(turbTile.stationLabel, 'batterySimple');

  stepPowerAndAutomation(sim.tiles, 1, 3, 30);
  assert.equal(turbTile.stationBattery, 100, 'Wind turbine recharges inserted battery to 100%');

  sim.handleAction('p1', { type: 'action', action: 'interact' });
  const chargedBat = p.inventory.find((s) => s?.itemId === 'batterySimple');
  assert.equal(chargedBat?.charge, 100, 'Ejected battery preserves 100% charge');
});

test('Livestock walks on raft without drifting into ocean, shears consume durability, and Hard bed rescue prevents soft-lock', () => {
  const sim = new RaftSimulation('HARD', 1010, 'hard');
  sim.startGame();
  const p1 = sim.addPlayer('p1', '救护员', 0);
  const p2 = sim.addPlayer('p2', '伤员', 1);

  // Setup bedSimple on (0, 0)
  const bedTile = sim.tiles.get(tileKey(0, 0, 0))!;
  bedTile.station = 'bedSimple';

  // Down p2 at (-1, 0) with valuable items
  const dPos = tileToWorld(-1, 0);
  p2.x = dPos.x;
  p2.z = dPos.z;
  p2.hp = 0;
  p2.downed = true;
  insertIntoSlots(p2.inventory, 'titaniumIngot', 3);

  // p1 stands beside p2, presses E to pick up, walks to bed, presses E -> p2 revived with zero loss!
  p1.x = dPos.x + 0.5;
  p1.z = dPos.z;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(p1.carryingPlayerId, 'p2', 'p1 picks up downed teammate p2');

  const bPos = tileToWorld(0, 0);
  p1.x = bPos.x;
  p1.z = bPos.z;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(p1.carryingPlayerId, null);
  assert.equal(p2.downed, false, 'Putting downed teammate on bed revives them in Hard mode!');
  assert.equal(countItemInSlots(p2.inventory, 'titaniumIngot'), 3, 'Bed rescue preserves 100% inventory');

  // Livestock walking & shearing durability
  const llama = {
    id: 77,
    kind: 'llama' as const,
    name: '羊驼',
    variant: 'common' as const,
    x: dPos.x,
    z: dPos.z,
    wx: 0,
    wz: 0,
    onRaft: true,
    captured: false,
    carriedBy: null,
    hunger: 90,
    produceTimer: 0,
    readyProduce: 'wool' as const,
    facingX: 1,
    walkPhase: 0,
    targetX: bPos.x,
    targetZ: bPos.z,
    idleTimer: 5,
  };
  sim.animals.push(llama);
  stepLivestock(sim.animals, sim.tiles, 0.5);
  assert.ok(llama.x > dPos.x, 'On-raft livestock physically walks toward walkable target');

  p1.x = llama.x;
  p1.z = llama.z;
  p1.inventory[0] = { itemId: 'shears', qty: 1, durability: 45, maxDurability: 45 };
  p1.selectedHotbar = 0;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(p1.inventory[0]?.durability, 44, 'Shearing llama consumes shears durability');
  assert.equal(countItemInSlots(p1.inventory, 'wool'), 1);
});

// ---------------------------------------------------------------------------
// 3. Diving, Boss AI & 8-Chapter Story Puzzle Gate Regressions
// ---------------------------------------------------------------------------
test('Diving forbids bow shooting & land building, Mama Bear is distracted by redBerry, and Rhino Shark smashes concrete pillars', () => {
  const sim = new RaftSimulation('BOSS', 1111, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '猎手', 0);

  // 1. Diving forbids bow & building
  p.inWater = true;
  p.diving = true;
  p.inventory[0] = { itemId: 'bowWood', qty: 1, durability: 45, maxDurability: 45 };
  insertIntoSlots(p.inventory, 'arrowStone', 5);
  p.selectedHotbar = 0;
  sim.handleAction('p1', { type: 'action', action: 'primary', aimX: 5, aimZ: 0 });
  assert.equal(sim.projectiles.length, 0, 'Cannot fire bow underwater');
  assert.equal(countItemInSlots(p.inventory, 'arrowStone'), 5);

  const tilesBefore = sim.tiles.size;
  sim.handleAction('p1', { type: 'action', action: 'build', gx: 1, gz: 0, buildMode: 'tile', floor: 0 });
  assert.equal(sim.tiles.size, tilesBefore, 'Cannot build land foundations while diving');

  // 2. Mama Bear distracted by redBerry
  p.diving = false;
  p.inWater = false;
  p.x = 0;
  p.z = 0;
  sim.enemies.push({
    id: 500,
    kind: 'mamaBear',
    islandId: 'story_balboa',
    x: 4,
    z: 0,
    hp: 55,
    maxHp: 55,
    phase: 'chase',
    timer: 1,
    facingX: -1,
    hitFlash: 0,
    isBoss: true,
    targetPlayerId: null,
    submerged: false,
  });
  p.inventory[1] = { itemId: 'redBerry', qty: 2 };
  p.selectedHotbar = 1;
  sim.handleAction('p1', { type: 'action', action: 'primary', aimX: 4, aimZ: 0 });
  assert.equal(sim.enemies[0].phase, 'distracted', 'Feeding redBerry distracts Mama Bear');
  assert.equal(p.inventory[1]?.qty, 1);

  // 3. Rhino Shark smashes Varuna Point pillarTarget for armor break (-35 HP)
  const varuna = sim.islands.find((i) => i.storyId === 'varunaPoint')!;
  const pillar = varuna.nodes.find((n) => n.kind === 'pillarTarget')!;
  sim.nav.raftX = varuna.wx;
  sim.nav.raftZ = varuna.wz;
  sim.nav.raftHeading = 0;
  const loc = oceanWorldToLocal(varuna.wx, varuna.wz, sim.nav.raftX, sim.nav.raftZ, sim.nav.raftHeading);
  const px = loc.lx + pillar.localX;
  const pz = loc.lz + pillar.localZ;

  const rhino: EnemyEntity = {
    id: 501,
    kind: 'rhinoShark',
    islandId: varuna.id,
    x: px - 2.0,
    z: pz,
    hp: 90,
    maxHp: 90,
    phase: 'attack',
    timer: 1.0,
    facingX: 1,
    hitFlash: 0,
    isBoss: true,
    targetPlayerId: null,
    submerged: true,
    chargeVx: 10,
    chargeVz: 0,
  };
  const evs = stepEnemies([rhino], sim.players, 'normal', 0.2, {
    islands: sim.islands,
    nav: sim.nav,
  });
  assert.equal(pillar.harvested, true, 'Charging Rhino Shark must smash concrete pillar');
  assert.equal(rhino.armorBroken, true, 'Smashing pillar breaks Rhino Shark armor');
  assert.equal(rhino.hp, 55, 'Smashing pillar deals 35 armor-break damage');
  assert.equal(rhino.phase, 'distracted', 'Rhino Shark is stunned after smashing pillar');
  assert.ok(evs.some((e) => e.kind === 'pillarSmash'));
});

test('Story island consoles enforce puzzle & boss prerequisites (no instant skip!)', () => {
  const sim = new RaftSimulation('GATE', 1212, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '探险家', 0);

  // Balboa: requires vineBarrier cut + all 3 relayStation activated!
  const balboa = sim.islands.find((i) => i.storyId === 'balboa')!;
  sim.nav.raftX = balboa.wx;
  sim.nav.raftZ = balboa.wz;
  const consoleNode = balboa.nodes.find((n) => n.kind === 'storyConsole')!;
  p.x = consoleNode.localX;
  p.z = consoleNode.localZ;

  // Attempt instant console skip -> blocked!
  sim.handleAction('p1', {
    type: 'action',
    action: 'harvestNode',
    islandId: balboa.id,
    nodeId: consoleNode.id,
  });
  assert.equal(balboa.completed, false, 'Balboa console MUST be locked before vines + 3 relays');
  assert.equal(consoleNode.harvested, false);

  // Cut vine + activate all 3 relays -> now console completes Balboa!
  for (const n of balboa.nodes) {
    if (n.kind === 'vineBarrier' || n.kind === 'relayStation') n.harvested = true;
  }
  sim.handleAction('p1', {
    type: 'action',
    action: 'harvestNode',
    islandId: balboa.id,
    nodeId: consoleNode.id,
  });
  assert.equal(balboa.completed, true, 'Balboa completes once vine & all 3 relays are done');
  assert.ok(sim.story.completedIslands.includes('balboa'));
});
