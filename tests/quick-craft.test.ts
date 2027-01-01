import assert from 'node:assert/strict';
import test from 'node:test';
import {
  QUICK_CRAFT_MAX_SLOTS,
  evaluateQuickCraftSlots,
  moveQuickCraftSlot,
  parseQuickCraftSlots,
  removeQuickCraftSlot,
  sanitizeQuickCraftSlots,
  toggleQuickCraftSlot,
} from '../src/shared/systems/craftQueue.js';
import type { ContainerSlot } from '../src/shared/types.js';

function inv(entries: Array<[string, number]>): ContainerSlot[] {
  return entries.map(([itemId, qty]) => ({ itemId, qty }) as ContainerSlot);
}

test('Quick-craft slot helpers sanitize, deduplicate, cap at max slots, and reorder cleanly', () => {
  assert.deepEqual(parseQuickCraftSlots(null), []);
  assert.deepEqual(parseQuickCraftSlots('not-json'), []);
  assert.deepEqual(
    sanitizeQuickCraftSlots([
      'rope',
      'nonexistentRecipe',
      'rope',
      'nail',
      'bolt',
      'hinge',
      'brick',
      'cupEmpty',
      'torch',
    ]),
    ['rope', 'nail', 'bolt', 'hinge', 'brick', 'cupEmpty']
  );

  let slots: string[] = [];
  const candidates = ['rope', 'nail', 'bolt', 'hinge', 'brick', 'cupEmpty'];
  for (const id of candidates) {
    const r = toggleQuickCraftSlot(slots, id);
    assert.equal(r.added, true);
    assert.equal(r.full, false);
    slots = r.slots;
  }
  assert.equal(slots.length, QUICK_CRAFT_MAX_SLOTS);

  // Full bar rejects a 7th distinct recipe without mutating existing slots
  const fullRes = toggleQuickCraftSlot(slots, 'torch');
  assert.equal(fullRes.added, false);
  assert.equal(fullRes.full, true);
  assert.deepEqual(fullRes.slots, slots);

  // Toggling an existing recipe removes it cleanly
  const rmRes = toggleQuickCraftSlot(slots, 'nail');
  assert.equal(rmRes.added, false);
  assert.equal(rmRes.full, false);
  assert.equal(rmRes.slots.includes('nail'), false);

  assert.deepEqual(removeQuickCraftSlot(slots, 'rope'), ['nail', 'bolt', 'hinge', 'brick', 'cupEmpty']);
  assert.deepEqual(moveQuickCraftSlot(['rope', 'nail', 'torch'], 2, 0), ['torch', 'rope', 'nail']);
});

test('evaluateQuickCraftSlots reports affordable, missing-material, locked, and creative states', () => {
  const slots = ['rope', 'nail', 'circuit'];
  const status = evaluateQuickCraftSlots(slots, inv([['leaf', 2]]), {
    isCreative: false,
    researched: [],
    unlockedBlueprints: [],
  });
  assert.equal(status.length, 3);

  assert.equal(status[0].recipeId, 'rope');
  assert.equal(status[0].unlocked, true);
  assert.equal(status[0].craftable, true);
  assert.equal(status[0].deficits.length, 0);
  assert.deepEqual(status[0].requirements, [{ itemId: 'leaf', need: 2, have: 2, missing: 0 }]);

  assert.equal(status[1].recipeId, 'nail');
  assert.equal(status[1].unlocked, true);
  assert.equal(status[1].craftable, false);
  assert.equal(status[1].deficits[0]?.itemId, 'scrap');
  assert.deepEqual(status[1].requirements, [{ itemId: 'scrap', need: 1, have: 0, missing: 1 }]);

  assert.equal(status[2].recipeId, 'circuit');
  assert.equal(status[2].unlocked, false);
  assert.equal(status[2].craftable, false);
  assert.ok(status[2].requirements.every((r) => r.have === 0 && r.missing === r.need));

  const creativeStatus = evaluateQuickCraftSlots(slots, [], {
    isCreative: true,
    researched: [],
    unlockedBlueprints: [],
  });
  assert.equal(creativeStatus.every((s) => s.unlocked && s.craftable), true);
  assert.equal(creativeStatus.every((s) => s.requirements.every((r) => r.missing === 0 && r.have === r.need)), true);
});
