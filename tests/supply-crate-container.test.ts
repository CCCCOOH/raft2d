import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTAINER_CONFIG } from '../src/shared/gameConfig.js';
import { countItemInSlots } from '../src/shared/gameConfig.js';
import { crateChestKey } from '../src/shared/constants.js';
import { RaftSimulation } from '../src/shared/simulation.js';

test('Supply crate opens shared container UI, transfers item-by-item, and persists partial loot', () => {
  const sim = new RaftSimulation('CRAT', 4242, 'peaceful');
  sim.startGame();
  const p = sim.addPlayer('p1', '船员', 0);

  const isl = sim.islands.find((i) => Boolean(i.storyId))!;
  const crates = isl.nodes.filter((n) => n.kind === 'crate');
  assert.ok(crates.length >= 2, 'Story island should contain multiple supply crates');
  const crate = crates[0];
  assert.ok(Array.isArray(crate.containerSlots), 'Supply crate should spawn with container slots');
  assert.equal(crate.containerSlots!.length, CONTAINER_CONFIG.SUPPLY_CRATE_SLOTS);
  assert.equal(crate.containerSlots![0]?.itemId, 'wood');

  sim.nav.raftX = isl.wx;
  sim.nav.raftZ = isl.wz;
  sim.nav.raftHeading = 0;
  p.x = crate.localX;
  p.z = crate.localZ;
  p.floor = 0;
  p.downed = false;
  p.diving = false;
  p.inWater = false;
  p.openChestKey = null;
  p.openPanel = 'none';
  p.openStationKey = null;
  for (let i = 0; i < p.inventory.length; i++) p.inventory[i] = null;

  // Pressing E opens the crate as a container and must NOT auto-deposit all loot into the backpack.
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  const key = crateChestKey(isl.id, crate.id);
  assert.equal(p.openChestKey, key, 'E interaction opens supply crate container');
  assert.equal(crate.harvested, false, 'Opening crate does not harvest it');
  assert.equal(countItemInSlots(p.inventory, 'wood'), 0, 'Opening crate must not auto-loot items');

  // Warm delta signature before modifying crate slots.
  sim.buildDelta();

  // Quick-transfer only the first stack (wood x2) out of the crate.
  sim.handleAction('p1', {
    type: 'action',
    action: 'invQuickTransfer',
    from: { kind: 'chest', tileKey: key },
    fromIndex: 0,
  });
  assert.equal(crate.containerSlots![0], null, 'Transferred slot becomes empty');
  assert.equal(crate.containerSlots![1]?.itemId, 'scrap', 'Other crate slots remain untouched');
  assert.equal(countItemInSlots(p.inventory, 'wood'), 2);
  assert.equal(crate.harvested, false, 'Partially looted crate stays openable');

  const delta = sim.buildDelta();
  const deltaIsl = delta.islands?.find((i) => i.id === isl.id);
  assert.ok(deltaIsl, 'Crate slot change must broadcast updated island snapshot');
  const deltaCrate = deltaIsl!.nodes.find((n) => n.id === crate.id)!;
  assert.equal(deltaCrate.containerSlots![0], null);
  assert.equal(deltaCrate.containerSlots![1]?.itemId, 'scrap');

  // Drag-move another stack from crate to backpack slot 10.
  sim.handleAction('p1', {
    type: 'action',
    action: 'invMove',
    from: { kind: 'chest', tileKey: key },
    fromIndex: 1,
    to: { kind: 'player' },
    toIndex: 10,
  });
  assert.equal(p.inventory[10]?.itemId, 'scrap');
  assert.equal(p.inventory[10]?.qty, 2);
  assert.equal(crate.containerSlots![1], null);

  // Empty remaining slots one by one; crate marks itself harvested only after the last item is taken.
  for (let i = 2; i < crate.containerSlots!.length; i++) {
    if (!crate.containerSlots![i]) continue;
    sim.handleAction('p1', {
      type: 'action',
      action: 'invQuickTransfer',
      from: { kind: 'chest', tileKey: key },
      fromIndex: i,
    });
    if (i < 4) assert.equal(crate.harvested, false, 'Crate remains until fully emptied');
  }
  assert.equal(crate.harvested, true, 'Empty supply crate marks node harvested');
  assert.equal(p.openChestKey, null, 'Emptied supply crate closes container UI');
  assert.equal(crate.containerSlots!.length, 0);

  // Partial loot of a second crate survives save/load roundtrip.
  const crate2 = crates[1];
  p.x = crate2.localX;
  p.z = crate2.localZ;
  p.openChestKey = null;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  const key2 = crateChestKey(isl.id, crate2.id);
  assert.equal(p.openChestKey, key2);
  sim.handleAction('p1', {
    type: 'action',
    action: 'invQuickTransfer',
    from: { kind: 'chest', tileKey: key2 },
    fromIndex: 0,
  });
  assert.equal(crate2.containerSlots![0], null);

  const saved = sim.exportSave();
  const savedIsl = saved.islandStates?.find((s) => s.id === isl.id);
  assert.ok(savedIsl?.crateSlots?.[String(crate2.id)], 'Save payload includes partial crate contents');

  const sim2 = new RaftSimulation('CRAT', 1234, 'peaceful');
  sim2.startGame();
  assert.equal(sim2.loadSave(saved), true);
  const isl2 = sim2.islands.find((i) => i.id === isl.id)!;
  const reloadedCrate1 = isl2.nodes.find((n) => n.id === crate.id)!;
  const reloadedCrate2 = isl2.nodes.find((n) => n.id === crate2.id)!;
  assert.equal(reloadedCrate1.harvested, true, 'Emptied crate stays harvested after load');
  assert.equal(reloadedCrate2.harvested, false, 'Partially looted crate stays openable after load');
  assert.equal(reloadedCrate2.containerSlots?.[0], null, 'Taken slot remains empty after load');
  assert.equal(reloadedCrate2.containerSlots?.[1]?.itemId, 'scrap');
  assert.equal(reloadedCrate2.containerSlots?.[1]?.qty, 2);
});
