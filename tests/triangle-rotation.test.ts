import test from 'node:test';
import assert from 'node:assert/strict';
import { RaftSimulation } from '../src/shared/simulation.js';
import { tileKey, tileToWorld } from '../src/shared/constants.js';

test('Triangle foundation preserves build rotation (direct build, blueprint completion, save/load)', () => {
  // 1. Creative direct build stores quantized shapeRotation
  const creative = new RaftSimulation('TRI1', 4242, 'creative');
  creative.startGame();
  creative.addPlayer('p1', '甲板工', 0);
  creative.handleAction('p1', {
    type: 'action',
    action: 'build',
    gx: 1,
    gz: 0,
    floor: 0,
    buildMode: 'triangleTile',
    rotation: Math.PI / 2,
  });
  const built = creative.tiles.get(tileKey(1, 0, 0));
  assert.ok(built, 'triangle foundation must be created');
  assert.equal(built.shape, 'triangle');
  assert.ok(Math.abs((built.shapeRotation ?? 0) - Math.PI / 2) < 1e-6, 'shapeRotation must match rotation');

  // 2. Save/load round-trip keeps shapeRotation
  const saved = creative.exportSave();
  const restored = new RaftSimulation('TRI2', 4242, 'creative');
  assert.equal(restored.loadSave(saved), true);
  const reloaded = restored.tiles.get(tileKey(1, 0, 0));
  assert.ok(reloaded && reloaded.shape === 'triangle');
  assert.ok(Math.abs((reloaded.shapeRotation ?? 0) - Math.PI / 2) < 1e-6, 'save must preserve shapeRotation');

  // 3. Blueprint path stores rotation and applies it when materials complete
  const normal = new RaftSimulation('TRI3', 4242, 'normal');
  normal.startGame();
  const p = normal.addPlayer('p1', '木匠', 0);
  p.inventory.fill(null);
  const wc = tileToWorld(1, 0);
  p.x = wc.x;
  p.z = wc.z;
  normal.handleAction('p1', {
    type: 'action',
    action: 'build',
    gx: 1,
    gz: 0,
    floor: 0,
    buildMode: 'triangleTile',
    rotation: Math.PI,
  });
  assert.equal(normal.blueprints.size, 1, 'missing mats must place a blueprint');
  const bp = Array.from(normal.blueprints.values())[0];
  assert.ok(Math.abs(bp.rotation - Math.PI) < 1e-6, 'blueprint must keep triangle rotation');
  p.inventory[0] = { itemId: 'wood', qty: 1 };
  p.inventory[1] = { itemId: 'plastic', qty: 1 };
  normal.handleAction('p1', {
    type: 'action',
    action: 'contributeBlueprint',
    blueprintId: bp.blueprintId,
    contributeMode: 'all',
  });
  const completed = normal.tiles.get(tileKey(1, 0, 0));
  assert.ok(completed && completed.shape === 'triangle');
  assert.ok(
    Math.abs((completed.shapeRotation ?? 0) - Math.PI) < 1e-6,
    'completed blueprint must materialize with its stored rotation'
  );
});
