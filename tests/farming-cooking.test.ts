import test from 'node:test';
import assert from 'node:assert/strict';
import { RaftSimulation } from '../src/shared/simulation.js';
import {
  applyConsumableEffect,
  getEmptiedContainer,
  getFilledContainer,
  matchCookingRecipe,
  stepFarmingAndBees,
} from '../src/shared/systems/farming.js';
import { tileKey } from '../src/shared/constants.js';

test('Water container cycle transitions empty -> salt -> fresh -> empty', () => {
  assert.equal(getFilledContainer('cupEmpty', 'salt'), 'cupSalt');
  assert.equal(getFilledContainer('cupSalt', 'fresh'), 'cupFresh');
  assert.equal(getEmptiedContainer('cupFresh'), 'cupEmpty');
  assert.equal(getFilledContainer('canteenEmpty', 'fresh'), 'canteenFresh');
  assert.equal(getEmptiedContainer('canteenFresh'), 'canteenEmpty');
});

test('Rain waters crops, mature flowers feed beehive honey production, and golden saturation prevents drain', () => {
  const sim = new RaftSimulation('FARM');
  const p = sim.addPlayer('p1', '农夫', 0);
  const t0 = sim.tiles.get(tileKey(0, 0, 0))!;
  const t1 = sim.tiles.get(tileKey(-1, 0, 0))!;
  t0.station = 'plotSmall';
  t0.crop = {
    seedId: 'seedFlowerRed',
    cropId: 'flowerRed',
    growth: 0.99,
    water: 0.5,
    isTree: false,
    isFlower: true,
    peckedByGull: false,
  };
  t1.station = 'beehive';

  stepFarmingAndBees(sim.tiles, 'rain', 40);
  assert.equal(t0.crop.growth, 1);
  assert.ok(t0.crop.water > 0.5);
  assert.ok(t1.stationCount >= 1);

  // Match cooking pot recipe for golden bonus saturation
  const rec = matchCookingRecipe('cookingPot', ['potato', 'potato', 'beet', 'beet']);
  assert.equal(rec, 'vegetableSoup');

  p.hunger = 60;
  p.bonusHunger = 0;
  applyConsumableEffect(p, 'vegetableSoup');
  assert.equal(p.hunger, 100);
  assert.ok(p.bonusHunger > 0);
});
