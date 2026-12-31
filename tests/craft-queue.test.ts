import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addCraftQueueEntry,
  computeCraftQueuePlan,
  formatCraftQueueSummary,
  parseCraftQueue,
  removeCraftQueueEntry,
  resolveCraftDependency,
  sanitizeCraftQueue,
  setCraftQueueQty,
} from '../src/shared/systems/craftQueue.js';
import type { ContainerSlot } from '../src/shared/types.js';

function slots(entries: Array<[string, number]>): ContainerSlot[] {
  return entries.map(([itemId, qty]) => ({ itemId, qty }) as ContainerSlot);
}

test('resolveCraftDependency routes craftable ingredients to craft recipe cards and smelter items to smelter facility', () => {
  const rope = resolveCraftDependency('rope');
  assert.deepEqual(rope, {
    kind: 'craft',
    tab: 'craft',
    recipeId: 'rope',
    name: '绳子',
    outputQty: 1,
  });

  const circuit = resolveCraftDependency('circuit');
  assert.equal(circuit?.kind, 'craft');
  assert.equal(circuit?.tab, 'craft');
  assert.equal(circuit?.recipeId, 'circuit');

  const ingot = resolveCraftDependency('metalIngot');
  assert.equal(ingot?.kind, 'smelter');
  assert.equal(ingot?.tab, 'build');
  assert.equal(ingot?.stationKind, 'smelter');

  const glass = resolveCraftDependency('glass');
  assert.equal(glass?.kind, 'smelter');
  assert.equal(glass?.stationKind, 'smelter');

  // Raw materials cannot be crafted: cost chips stay non-clickable.
  assert.equal(resolveCraftDependency('wood'), null);
  assert.equal(resolveCraftDependency('scrap'), null);
});

test('crafting queue add/update/sanitize persists only valid unique entries with caps', () => {
  let q = addCraftQueueEntry([], 'rope', 1);
  q = addCraftQueueEntry(q, 'rope', 2);
  q = addCraftQueueEntry(q, 'nail', 1);
  assert.deepEqual(q, [
    { recipeId: 'rope', qty: 3 },
    { recipeId: 'nail', qty: 1 },
  ]);
  assert.deepEqual(setCraftQueueQty(q, 'rope', 2), [
    { recipeId: 'rope', qty: 2 },
    { recipeId: 'nail', qty: 1 },
  ]);
  assert.deepEqual(setCraftQueueQty(q, 'rope', 0), [{ recipeId: 'nail', qty: 1 }]);
  assert.deepEqual(removeCraftQueueEntry(q, 'nail'), [{ recipeId: 'rope', qty: 3 }]);
  assert.deepEqual(addCraftQueueEntry(q, 'notARecipe', 1), q);

  const sanitized = sanitizeCraftQueue(
    JSON.stringify([
      { recipeId: 'rope', qty: 500 },
      { recipeId: 'rope', qty: 2 },
      { recipeId: 'bogus', qty: 1 },
      { recipeId: 'nail', qty: -4 },
      null,
    ])
  );
  assert.deepEqual(sanitized, [
    { recipeId: 'rope', qty: 99 },
    { recipeId: 'nail', qty: 1 },
  ]);
  assert.deepEqual(parseCraftQueue('{bad json'), []);
  assert.deepEqual(parseCraftQueue(null), []);
});

test('queue plan aggregates total deficits and reserves materials sequentially per entry', () => {
  const q = addCraftQueueEntry(addCraftQueueEntry([], 'circuit', 1), 'batterySimple', 1);
  // circuit: copperIngot 2 + plastic 2 + scrap 1
  // batterySimple: copperIngot 1 + scrap 2 + plastic 2
  const inv = slots([
    ['copperIngot', 3],
    ['plastic', 4],
    ['scrap', 2],
  ]);
  const plan = computeCraftQueuePlan(q, inv);

  assert.equal(plan.totalQty, 2);
  assert.deepEqual(plan.totalCost, { copperIngot: 3, plastic: 4, scrap: 3 });
  assert.deepEqual(
    plan.deficits.map((d) => ({ id: d.itemId, missing: d.missing })),
    [{ id: 'scrap', missing: 1 }]
  );

  assert.equal(plan.entries[0].craftable, true);
  assert.deepEqual(plan.entries[0].deficits, []);
  // After circuit reserves its materials, batterySimple is short 1 scrap.
  assert.equal(plan.entries[1].craftable, false);
  assert.equal(plan.entries[1].deficits.length, 1);
  assert.equal(plan.entries[1].deficits[0].itemId, 'scrap');
  assert.equal(plan.entries[1].deficits[0].have, 1);
  assert.equal(plan.entries[1].deficits[0].need, 2);
  assert.equal(plan.entries[1].deficits[0].missing, 1);

  assert.equal(formatCraftQueueSummary(plan), '队列还差：废铁 ×1');

  const fullInv = slots([
    ['copperIngot', 3],
    ['plastic', 4],
    ['scrap', 3],
  ]);
  const fullPlan = computeCraftQueuePlan(q, fullInv);
  assert.equal(fullPlan.deficits.length, 0);
  assert.equal(fullPlan.entries.every((e) => e.craftable), true);
  assert.equal(formatCraftQueueSummary(fullPlan), '队列材料齐备，可直接制作');
});

test('queue plan respects blueprint unlock state unless creative', () => {
  const q = addCraftQueueEntry([], 'circuit', 1);
  const inv = slots([
    ['copperIngot', 2],
    ['plastic', 2],
    ['scrap', 1],
  ]);
  const locked = computeCraftQueuePlan(q, inv, {
    researched: [],
    unlockedBlueprints: [],
  });
  assert.equal(locked.entries[0].unlocked, false);
  assert.equal(locked.entries[0].craftable, false);

  const unlocked = computeCraftQueuePlan(q, inv, {
    researched: ['copperIngot'],
    unlockedBlueprints: [],
  });
  assert.equal(unlocked.entries[0].unlocked, true);
  assert.equal(unlocked.entries[0].craftable, true);

  const creative = computeCraftQueuePlan(q, [], {
    isCreative: true,
    researched: [],
    unlockedBlueprints: [],
  });
  assert.equal(creative.entries[0].unlocked, true);
  assert.equal(creative.entries[0].craftable, true);
  assert.equal(creative.deficits.length, 0);
});
