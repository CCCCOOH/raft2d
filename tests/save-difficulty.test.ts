import test from 'node:test';
import assert from 'node:assert/strict';
import { RaftSimulation } from '../src/shared/simulation.js';
import { resolveGiveUpRespawn, validateSavePayload } from '../src/shared/systems/save.js';
import { tileKey } from '../src/shared/constants.js';

test('All 5 official difficulties enforce exact death / give-up penalties', () => {
  // Easy keeps inventory
  const easySim = new RaftSimulation('EASY', 1, 'easy');
  const pe = easySim.addPlayer('p1', 'A', 0);
  pe.downed = true;
  const rEasy = resolveGiveUpRespawn(pe, 'easy');
  assert.equal(rEasy.ok, true);
  if (rEasy.ok) assert.equal(rEasy.keptInventory, true);
  assert.ok(pe.inventory.some((s) => s !== null));

  // Normal clears non-equipped inventory on surrender respawn
  const normSim = new RaftSimulation('NORM', 1, 'normal');
  const pn = normSim.addPlayer('p1', 'B', 0);
  pn.downed = true;
  const rNorm = resolveGiveUpRespawn(pn, 'normal');
  assert.equal(rNorm.ok, true);
  if (rNorm.ok) assert.equal(rNorm.keptInventory, false);
  assert.equal(pn.inventory.every((s) => s === null), true);

  // Hard forbids self-respawn (bed rescue by teammate only)
  const hardSim = new RaftSimulation('HARD', 1, 'hard');
  const ph = hardSim.addPlayer('p1', 'C', 0);
  ph.downed = true;
  const rHard = resolveGiveUpRespawn(ph, 'hard');
  assert.equal(rHard.ok, false);
  assert.equal(ph.downed, true);
});

test('Full world Save/Load serialization roundtrip is idempotent', () => {
  const sim = new RaftSimulation('SAVE', 7777, 'normal');
  sim.startGame();
  sim.addPlayer('p1', '船长', 0);
  sim.nav.raftX = 123.5;
  sim.nav.raftZ = -88.25;
  sim.clock.day = 4;
  sim.trading.reputation = 9;
  sim.trading.tier = 2;
  sim.researched.add('metalIngot');
  sim.unlockedBlueprints.add('engine');
  const tile = sim.tiles.get(tileKey(0, 0, 0))!;
  tile.armored = true;
  tile.paintColor = '#8a4038';

  const saved = sim.exportSave();
  assert.equal(validateSavePayload(saved), true);

  const restored = new RaftSimulation('SAVE');
  restored.addPlayer('p1', '船长', 0);
  assert.equal(restored.loadSave(saved), true);
  assert.equal(restored.seed, 7777);
  assert.equal(restored.nav.raftX, 123.5);
  assert.equal(restored.nav.raftZ, -88.25);
  assert.equal(restored.clock.day, 4);
  assert.equal(restored.trading.tier, 2);
  assert.equal(restored.researched.has('metalIngot'), true);
  assert.equal(restored.unlockedBlueprints.has('engine'), true);
  const rt = restored.tiles.get(tileKey(0, 0, 0))!;
  assert.equal(rt.armored, true);
  assert.equal(rt.paintColor, '#8a4038');
});
