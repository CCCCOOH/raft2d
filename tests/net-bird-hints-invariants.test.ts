import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DT_FIXED,
  localToOceanWorld,
  oceanWorldToLocal,
  tileKey,
} from '../src/shared/constants.js';
import { RaftSimulation } from '../src/shared/simulation.js';
import {
  BIRD_PERCH_MIN_CLEARANCE,
  BIRD_STUCK_WINDOW_SEC,
} from '../src/shared/systems/birds.js';
import {
  PX_PER_METER,
  findSafeIslandPerchPoint,
  getIslandSolidObstacles,
  hasIslandObstacleClearance,
  resolvePlayerMovementShared,
  resolvePlayerMovementWorldShared,
} from '../src/shared/systems/collision.js';
import { StateInvariantChecker } from '../src/shared/diagnostics/invariants.js';
import { LocalPlayerPredictor, HARD_SNAP_ERR_PX, IGNORE_ERR_PX } from '../src/client/prediction.js';
import { NetTelemetryRecorder } from '../src/client/telemetry.js';

test('Prediction convergence thresholds: <2px ignored, 2..48px smooth damped, >48px hard snapped', () => {
  const sim = new RaftSimulation('CONV', 8101, 'peaceful');
  sim.startGame();
  const p = sim.addPlayer('p1', '领航员', 0);
  p.x = 0;
  p.z = 0;
  sim.step(DT_FIXED);

  const telemetry = new NetTelemetryRecorder(true);
  const predictor = new LocalPlayerPredictor(telemetry);

  // Initialize predictor at (0, 0)
  const snap0 = structuredClone(sim.snapshot());
  predictor.stepAndReconcile(
    snap0,
    snap0.players[0],
    { mx: 0, mz: 0, aimX: 2, aimZ: 0, hookHeld: false, diveHeld: false, blocked: false },
    1 / 60,
    100
  );

  // 1. Sub-2px error (1.2px = 0.025m): MUST be ignored (0 pullbacks)
  const snapTiny = structuredClone(sim.snapshot());
  snapTiny.tick += 1;
  snapTiny.players[0].x = (IGNORE_ERR_PX * 0.6) / PX_PER_METER;
  predictor.stepAndReconcile(
    snapTiny,
    snapTiny.players[0],
    { mx: 0, mz: 0, aimX: 2, aimZ: 0, hookHeld: false, diveHeld: false, blocked: false },
    1 / 60,
    150
  );
  assert.equal(telemetry.getReport().pullbackCount, 0, 'Errors < 2px must be ignored');

  // 2. Medium error (24px = 0.50m, inside 2..48px): MUST use smooth damping (NOT hard snap!)
  const snapMed = structuredClone(sim.snapshot());
  snapMed.tick += 2;
  snapMed.players[0].x = 24 / PX_PER_METER;
  const predMed = predictor.stepAndReconcile(
    snapMed,
    snapMed.players[0],
    { mx: 0, mz: 0, aimX: 2, aimZ: 0, hookHeld: false, diveHeld: false, blocked: false },
    1 / 60,
    200
  );
  const repMed = telemetry.getReport();
  assert.equal(repMed.smoothCorrectionCount, 1, '2..48px error must trigger smooth correction');
  assert.equal(repMed.hardPullbackCount, 0, '2..48px error must NOT trigger hard snap');
  assert.ok(
    predMed.x < 24 / PX_PER_METER - 0.1,
    `Smooth damping must not hard-jump immediately to server x (got ${predMed.x.toFixed(3)})`
  );

  // 3. Large error (>48px delta from 24px -> 88px = 64px delta): MUST hard snap immediately
  const snapBig = structuredClone(sim.snapshot());
  snapBig.tick += 3;
  const bigX = (24 + HARD_SNAP_ERR_PX + 16) / PX_PER_METER;
  snapBig.players[0].x = bigX;
  const predBig = predictor.stepAndReconcile(
    snapBig,
    snapBig.players[0],
    { mx: 0, mz: 0, aimX: 2, aimZ: 0, hookHeld: false, diveHeld: false, blocked: false },
    1 / 60,
    250
  );
  const repBig = telemetry.getReport();
  assert.equal(repBig.hardPullbackCount, 1, '>48px error must trigger hard snap');
  assert.ok(
    Math.abs(predBig.x - bigX) < 0.01,
    'Hard snap must land directly on authoritative coordinate'
  );
});

test('Island coordinate binding: ashore player stays world-locked & slides identically around radar tower base', () => {
  const sim = new RaftSimulation('ISLC', 8102, 'peaceful');
  sim.startGame();
  const radioTower = sim.islands.find((i) => i.storyId === 'radioTower')!;
  assert.ok(radioTower, 'radioTower story island must exist');

  // Place raft adjacent to radioTower, unanchored and drifting strongly
  sim.nav.raftX = radioTower.wx;
  sim.nav.raftZ = radioTower.wz + radioTower.radius + 6;
  sim.nav.raftHeading = 0;
  sim.nav.anchored = false;
  sim.nav.raftVx = 2.6;
  sim.nav.raftVz = -1.8;

  const p = sim.addPlayer('p1', '登岛者', 0);
  // Start player on dry land south of the radar tower base
  const obstacles = getIslandSolidObstacles(radioTower);
  const towerObs = obstacles.find((o) => o.kind === 'landmark')!;
  assert.ok(towerObs, 'Radio tower must expose a solid landmark collider');

  const startWx = radioTower.wx + towerObs.localX;
  const startWz = radioTower.wz + towerObs.localZ + towerObs.radius + 1.2;
  const startLoc = oceanWorldToLocal(startWx, startWz, sim.nav.raftX, sim.nav.raftZ, sim.nav.raftHeading);
  p.x = startLoc.lx;
  p.z = startLoc.lz;
  p.worldX = startWx;
  p.worldZ = startWz;
  p.onIslandId = radioTower.id;
  p.inWater = false;

  const telemetry = new NetTelemetryRecorder(true);
  const predictor = new LocalPlayerPredictor(telemetry);

  // Step 1: Initialize predictor ashore
  sim.step(DT_FIXED);
  const initSnap = structuredClone(sim.snapshot());
  const p0 = predictor.stepAndReconcile(
    initSnap,
    initSnap.players[0],
    { mx: 0, mz: 0, aimX: 0, aimZ: -5, hookHeld: false, diveHeld: false, blocked: false },
    DT_FIXED,
    50
  );
  assert.equal(p0.coordSpace, 'island', 'Player ashore must bind to island coordinate space');

  // Step 2: Stand still for 2.0s while unanchored raft drifts far away -> world coords stay rock solid!
  const anchorWx = p0.worldX;
  const anchorWz = p0.worldZ;
  for (let i = 0; i < 40; i++) {
    sim.step(DT_FIXED);
    const snap = structuredClone(sim.snapshot());
    const pred = predictor.stepAndReconcile(
      snap,
      snap.players[0],
      { mx: 0, mz: 0, aimX: 0, aimZ: -5, hookHeld: false, diveHeld: false, blocked: false },
      DT_FIXED,
      100 + i * 50
    );
    assert.ok(
      Math.hypot(pred.worldX - anchorWx, pred.worldZ - anchorWz) < 0.02,
      'World coordinates must not drift when raft sails away'
    );
  }
  assert.equal(telemetry.getReport().pullbackCount, 0, 'Standing on island while raft drifts must cause 0 pullbacks');

  // Step 3: Walk diagonally into radar tower base -> server & client shared solver match and slide outside radius
  const getTile = (gx: number, gz: number, fl: 0 | 1) => sim.tiles.get(tileKey(gx, gz, fl));
  let wx = startWx + 0.35;
  let wz = startWz;
  for (let i = 0; i < 20; i++) {
    const r = resolvePlayerMovementWorldShared({
      wx,
      wz,
      mx: -0.2,
      mz: -1,
      raftHeading: 0,
      dt: DT_FIXED,
      nav: sim.nav,
      islands: sim.islands,
      getTile,
    });
    wx = r.wx;
    wz = r.wz;
    const distToTower = Math.hypot(wx - (radioTower.wx + towerObs.localX), wz - (radioTower.wz + towerObs.localZ));
    assert.ok(distToTower >= towerObs.radius + 0.41, 'Player must never penetrate radar tower base');
  }
  // Verify resolvePlayerMovementShared produces the exact same obstacle separation
  const locProbe = oceanWorldToLocal(
    radioTower.wx + towerObs.localX + 0.2,
    radioTower.wz + towerObs.localZ + 0.2,
    sim.nav.raftX,
    sim.nav.raftZ,
    sim.nav.raftHeading
  );
  const sharedRes = resolvePlayerMovementShared({
    x: locProbe.lx,
    z: locProbe.lz,
    floor: 0,
    diving: false,
    mx: -1,
    mz: -1,
    equipment: p.equipment,
    dt: DT_FIXED,
    nav: sim.nav,
    islands: sim.islands,
    getTile,
  });
  const sharedW = localToOceanWorld(sharedRes.x, sharedRes.z, sim.nav.raftX, sim.nav.raftZ, sim.nav.raftHeading);
  assert.ok(
    Math.hypot(sharedW.wx - (radioTower.wx + towerObs.localX), sharedW.wz - (radioTower.wz + towerObs.localZ)) >=
      towerObs.radius + 0.41,
    'Shared raft-local solver must enforce identical radar tower base boundary'
  );
});

test('Seagull AI: radioTower gull cruises cleanly, validates perch minClearance, and escapes stuck state in 1.5s', () => {
  const sim = new RaftSimulation('GULL', 8103, 'normal');
  sim.startGame();
  const radioTower = sim.islands.find((i) => i.storyId === 'radioTower')!;
  assert.ok(radioTower);

  // Move raft near radioTower with ZERO crops on raft so radioTower seagull spawns!
  sim.nav.raftX = radioTower.wx;
  sim.nav.raftZ = radioTower.wz + radioTower.radius + 4;
  sim.nav.anchored = true;
  sim.addPlayer('p1', '观测员', 0);

  sim.step(DT_FIXED);
  const gull = sim.enemies.find((e) => e.kind === 'seagull' && e.islandId === radioTower.id)!;
  assert.ok(gull, 'radioTower must spawn a seagull');

  // 1. Validate safe perch finder respects minClearance from all solid obstacles
  const perch = findSafeIslandPerchPoint(radioTower, BIRD_PERCH_MIN_CLEARANCE, 0.4);
  assert.ok(perch, 'Should find a clear perch spot on radioTower');
  assert.equal(
    hasIslandObstacleClearance(radioTower, perch.localX, perch.localZ, BIRD_PERCH_MIN_CLEARANCE),
    true
  );

  // 2. Run for 6s with ZERO crops on raft -> seagull must actively fly/cruise (NOT freeze near radar tower!)
  const startWx = gull.wx!;
  const startWz = gull.wz!;
  const checker = new StateInvariantChecker();
  for (let i = 0; i < 120; i++) {
    sim.step(DT_FIXED);
    checker.checkBirds(sim.enemies, sim.islands, sim.nav, DT_FIXED, i * 50);
  }
  const traveled = Math.hypot((gull.wx ?? 0) - startWx, (gull.wz ?? 0) - startWz);
  assert.ok(traveled > 3.0, `radioTower gull must actively cruise even without raft crops (moved ${traveled.toFixed(2)}m)`);
  assert.equal(checker.birdStuckAlerts, 0, 'No bird stuck alerts during normal radioTower cruise');
  assert.equal(checker.birdObstacleOverlaps, 0, 'No bird obstacle overlaps');

  // 3. Adversarial Stuck Timer test: trap seagull next to radar tower base with stagnant target
  const towerObs = getIslandSolidObstacles(radioTower).find((o) => o.kind === 'landmark')!;
  const trapWx = radioTower.wx + towerObs.localX + 0.5;
  const trapWz = radioTower.wz + towerObs.localZ + 0.5;
  gull.wx = trapWx;
  gull.wz = trapWz;
  gull.birdState = 'flyAway';
  // Force stagnant target right on top of current position so displacement stays < 4px for 1.5s
  gull.targetX = trapWx + 0.01;
  gull.targetZ = trapWz + 0.01;
  gull.stuckTimer = 0;
  gull.stuckAnchorX = trapWx;
  gull.stuckAnchorZ = trapWz;
  const prevRec = gull.stuckRecoveries ?? 0;

  // Step 1.6s -> Stuck Timer (1.5s) MUST fire, discard stagnant target, set open-sea flyAway target!
  const steps = Math.ceil((BIRD_STUCK_WINDOW_SEC + 0.15) / DT_FIXED);
  for (let i = 0; i < steps; i++) {
    // Keep holding stagnant target until recovery fires
    if ((gull.stuckRecoveries ?? 0) === prevRec) {
      gull.wx = trapWx;
      gull.wz = trapWz;
      gull.targetX = trapWx + 0.01;
      gull.targetZ = trapWz + 0.01;
    }
    sim.step(DT_FIXED);
  }

  assert.ok((gull.stuckRecoveries ?? 0) > prevRec, 'Stuck timer must trigger recovery after 1.5s < 4px displacement');
  assert.equal(gull.birdState, 'flyAway', 'Recovered gull must switch to flyAway toward open sea');
  const targetDistFromIsland = Math.hypot(
    (gull.targetX ?? radioTower.wx) - radioTower.wx,
    (gull.targetZ ?? radioTower.wz) - radioTower.wz
  );
  assert.ok(
    targetDistFromIsland > radioTower.radius + 4,
    `Recovery target must point outside island toward open ocean (dist=${targetDistFromIsland.toFixed(1)}m)`
  );
});

test('Transient hint invariants catch lingering dive hints and pass when cleared on terrain switch / 1.5s TTL', () => {
  const checker = new StateInvariantChecker();

  // Normal lifecycle: hint shown on island, cleared immediately on island -> shallow switch
  checker.checkTransientHints('island', false, [
    { id: 'h1', text: '走到木筏或岸边入水后再按 Shift 下潜', ageMs: 200, maxLifeMs: 1500, kind: 'overhead' },
  ], 200);
  checker.checkTransientHints('shallow', true, [], 400);
  checker.checkTransientHints('island', false, [], 800);
  assert.equal(checker.hintViolations, 0, 'Cleared hints on terrain switch must produce 0 violations');

  // Violation case: stale red hint lingering after leaving water
  checker.checkTransientHints('shallow', true, [], 1000);
  checker.checkTransientHints('island', false, [
    { id: 'h2', text: '请先跳入海中再下潜', ageMs: 1900, maxLifeMs: 1500, kind: 'overhead' },
  ], 1200);
  assert.ok(checker.hintViolations >= 1, 'Invariant checker must catch lingering/obsolete dive hints');
});
