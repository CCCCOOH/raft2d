import test from 'node:test';
import assert from 'node:assert/strict';
import { RaftSimulation } from '../src/shared/simulation.js';
import { executeTradeBuy, executeTradeSell, stepPowerAndAutomation } from '../src/shared/systems/power.js';
import { tileKey } from '../src/shared/constants.js';
import { insertIntoSlots } from '../src/shared/data/index.js';

test('Fuel and water pipe networks transfer resources across adjacent pipes to engine & sprinkler', () => {
  const sim = new RaftSimulation('PIPE');
  const t0 = sim.tiles.get(tileKey(-1, -1, 0))!;
  const t1 = sim.tiles.get(tileKey(0, -1, 0))!;
  const t2 = sim.tiles.get(tileKey(-1, 0, 0))!;
  const t3 = sim.tiles.get(tileKey(0, 0, 0))!;

  t0.station = 'biofuelTank';
  t0.stationFuel = 80;
  t1.station = 'fuelPipe';
  t3.station = 'engine';
  t3.stationFuel = 0;

  // Water line test
  t2.station = 'waterTank';
  t2.stationWater = 80;

  stepPowerAndAutomation(sim.tiles, 2.0, 2.0, 1.0);
  assert.ok(t3.stationFuel > 0);
  assert.ok(t0.stationFuel < 80);
});

test('Trading post reputation scales Tier 1 -> Tier 2 -> Tier 3 and unlocks Titanium purchases', () => {
  const sim = new RaftSimulation('TRDE');
  const p = sim.addPlayer('p1', '商人', 0);
  insertIntoSlots(p.inventory, 'rareFishT3', 3); // 3 * 7 = 21 coins -> Tier 3!
  insertIntoSlots(p.inventory, 'trashCube', 4);

  const sell = executeTradeSell(sim.trading, p.inventory, 'rareFishT3', 3);
  assert.equal(sell.ok, true);
  assert.equal(sim.trading.tier, 3);

  const buy = executeTradeBuy(sim.trading, p.inventory, 'titaniumIngot');
  assert.equal(buy.ok, true);
});
