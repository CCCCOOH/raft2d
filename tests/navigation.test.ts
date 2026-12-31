import test from 'node:test';
import assert from 'node:assert/strict';
import { RaftSimulation } from '../src/shared/simulation.js';
import {
  applyPaddleImpulse,
  computeEngineStats,
  computeSailEfficiency,
  rotateRaftGrid90,
  stepNavigation,
} from '../src/shared/systems/navigation.js';
import { tileKey } from '../src/shared/constants.js';

test('Sail wind efficiency favors downwind over headwind', () => {
  const down = computeSailEfficiency(-Math.PI / 2, -Math.PI / 2);
  const cross = computeSailEfficiency(-Math.PI / 2, 0);
  const upwind = computeSailEfficiency(-Math.PI / 2, Math.PI / 2);
  assert.equal(down > cross, true);
  assert.equal(cross > upwind, true);
  assert.ok(down > 0.95);
  assert.ok(upwind < 0.15);
});

test('Engine capacity strictly enforces 100 foundations per engine with overload slowdown', () => {
  const sim = new RaftSimulation('ENG1');
  sim.startGame();
  const base = sim.tiles.get(tileKey(0, 0, 0))!;
  base.station = 'engine';
  base.stationToggle = true;
  base.stationFuel = 80;

  const normalStats = computeEngineStats(sim.tiles.values());
  assert.equal(normalStats.engineActiveCount, 1);
  assert.equal(normalStats.overloaded, false);
  assert.ok(normalStats.speedFactor >= 1.0);

  // Add 110 extra foundations to exceed 100-tile capacity
  for (let i = 1; i <= 110; i++) {
    sim.tiles.set(tileKey(i, 0, 0), { ...base, gx: i, gz: 0, station: null });
  }
  const overStats = computeEngineStats(sim.tiles.values());
  assert.equal(overStats.overloaded, true);
  assert.ok(overStats.loadRatio > 1.1);
  assert.ok(overStats.speedFactor < 1.0);

  // Adding a second active engine clears overload and boosts speed!
  const eng2 = sim.tiles.get(tileKey(1, 0, 0))!;
  eng2.station = 'engine';
  eng2.stationToggle = true;
  eng2.stationFuel = 80;
  const dualStats = computeEngineStats(sim.tiles.values());
  assert.equal(dualStats.overloaded, false);
  assert.ok(dualStats.speedFactor > 1.2);
});

test('Anchor locks raft position and paddle pushes raft when unanchored', () => {
  const sim = new RaftSimulation('NAV1');
  const startX = sim.nav.raftX;
  const startZ = sim.nav.raftZ;
  applyPaddleImpulse(sim.nav, 1, 0);
  assert.ok(sim.nav.raftX > startX);

  const t = sim.tiles.get(tileKey(0, 0, 0))!;
  t.station = 'anchorStationary';
  t.stationToggle = true;
  const distAnchored = stepNavigation(sim.nav, sim.tiles, 'clear', 0.5);
  assert.equal(distAnchored, 0);
  assert.equal(sim.nav.anchored, true);
  assert.ok(Math.abs(sim.nav.raftZ - startZ) < 1e-6);
});

test('Steering wheel 90-degree rotation transforms tiles, players, and heading synchronously', () => {
  const sim = new RaftSimulation('ROT1');
  const p = sim.addPlayer('p1', '领航员', 0);
  p.x = 2.5;
  p.z = -1.5;
  const headingBefore = sim.nav.raftHeading;
  const tileCountBefore = sim.tiles.size;

  rotateRaftGrid90(sim.tiles, sim.players, sim.animals, sim.nav, true);

  assert.equal(sim.tiles.size, tileCountBefore);
  assert.ok(Math.abs(sim.nav.raftHeading - (headingBefore + Math.PI / 2)) < 1e-5);
  assert.ok(Math.abs(p.x - 1.5) < 1e-5);
  assert.ok(Math.abs(p.z - 2.5) < 1e-5);
});
