import test from 'node:test';
import assert from 'node:assert/strict';
import { RaftSimulation } from '../src/shared/simulation.js';
import { STORY_CHAPTERS } from '../src/shared/data/story.js';
import { generateProceduralIsland } from '../src/shared/systems/world.js';
import { stepPlayerOxygen } from '../src/shared/systems/diving.js';
import { completeStoryIsland, computeRadarBlips, validateRadarSetup } from '../src/shared/systems/story.js';
import { tileKey } from '../src/shared/constants.js';

test('Procedural island generation is deterministic for identical seed and chunk', () => {
  const a = generateProceduralIsland(424242, 3, -2);
  const b = generateProceduralIsland(424242, 3, -2);
  assert.deepEqual(a, b);
});

test('Diving oxygen drains underwater, refills on surface, and extends with Oxygen Bottle', () => {
  const sim = new RaftSimulation('OXY1');
  const p = sim.addPlayer('p1', '潜水员', 0);
  p.inWater = true;
  p.diving = true;
  p.oxygen = 100;

  stepPlayerOxygen(p, 5.0);
  assert.ok(p.oxygen < 100);

  // Oxygen Bottle doubles max oxygen
  p.equipment.accessory = { itemId: 'oxygenBottle', qty: 1 };
  p.diving = false;
  stepPlayerOxygen(p, 10.0);
  assert.ok(p.maxOxygen > 200);
  assert.ok(p.oxygen > 100);
});

test('All 8 story islands exist with valid radar frequencies and Utopia victory progression', () => {
  assert.equal(STORY_CHAPTERS.length, 8);
  const sim = new RaftSimulation('STRY');
  assert.equal(sim.islands.filter((i) => i.storyId).length, 8);

  // Validate 2F antenna spacing requirement
  const base = sim.tiles.get(tileKey(0, 0, 0))!;
  sim.tiles.set(tileKey(0, 0, 1), { ...base, floor: 1, station: 'antenna' });
  sim.tiles.set(tileKey(1, 0, 1), { ...base, gx: 1, floor: 1, station: 'antenna' });
  sim.tiles.set(tileKey(2, 0, 1), { ...base, gx: 2, floor: 1, station: 'antenna' });
  base.station = 'receiver';
  base.stationBattery = 100;
  const bad = validateRadarSetup(sim.tiles);
  assert.equal(bad.ready, false);

  // Move antennas >= 4 tiles apart on 2F
  sim.tiles.delete(tileKey(1, 0, 1));
  sim.tiles.delete(tileKey(2, 0, 1));
  sim.tiles.set(tileKey(5, 0, 1), { ...base, gx: 5, floor: 1, station: 'antenna' });
  sim.tiles.set(tileKey(0, 5, 1), { ...base, gz: 5, floor: 1, station: 'antenna' });
  const good = validateRadarSetup(sim.tiles);
  assert.equal(good.ready, true);

  // Target beacon matches 4-digit code
  const blips = computeRadarBlips(sim.nav, sim.islands, sim.story);
  assert.equal(blips.some((b) => b.isTarget && b.storyId === 'radioTower'), true);

  // Completing Utopia achieves victory and unlocks Titanium blueprints
  const res = completeStoryIsland(sim.story, sim.unlockedBlueprints, 'utopia', sim.nav);
  assert.equal(res.isVictory, true);
  assert.equal(sim.story.victoryAchieved, true);
  assert.equal(sim.unlockedBlueprints.has('hookTitanium'), true);
});
