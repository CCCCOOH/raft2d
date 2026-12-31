import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_KEYBINDINGS,
  KEY_ACTIONS,
  KeybindingManager,
  normalizeKeyToken,
} from '../src/shared/keybindings.js';

test('Default keybindings: Q/E orbit camera, F uses/interacts, Z quick-eats, no collisions', () => {
  assert.equal(DEFAULT_KEYBINDINGS.rotateCamLeft, 'q');
  assert.equal(DEFAULT_KEYBINDINGS.rotateCamRight, 'e');
  assert.equal(DEFAULT_KEYBINDINGS.interact, 'f');
  assert.equal(DEFAULT_KEYBINDINGS.eatFood, 'z');

  // Every default binding must be unique so no action steals another's key.
  const seen = new Map<string, string>();
  for (const def of KEY_ACTIONS) {
    const key = DEFAULT_KEYBINDINGS[def.id];
    assert.ok(key.length > 0, `${def.id} must have a default key`);
    const prev = seen.get(key);
    assert.equal(prev, undefined, `default key "${key}" collides between ${prev} and ${def.id}`);
    seen.set(key, def.id);
  }

  const mgr = new KeybindingManager();
  const keys = new Set(['q']);
  assert.equal(mgr.matches('rotateCamLeft', keys), true);
  assert.equal(mgr.matches('rotateCamRight', keys), false);
  assert.equal(mgr.matches('interact', new Set(['f'])), true);
  assert.equal(mgr.matches('eatFood', new Set(['z'])), true);
  assert.equal(normalizeKeyToken('E'), 'e');
});

test('Legacy v2 bindings migrate: old E/F defaults move, custom keys survive', () => {
  const store = new Map<string, string>();
  const fakeStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
  const g = globalThis as unknown as { localStorage?: typeof fakeStorage };
  const prev = g.localStorage;
  g.localStorage = fakeStorage;
  try {
    // Simulate a v2 player who kept default E/F but rebound dropItem to 'p'.
    store.set(
      'raft2d.keybindings.v2',
      JSON.stringify({ ...DEFAULT_KEYBINDINGS, interact: 'e', eatFood: 'f', dropItem: 'p' })
    );
    const mgr = new KeybindingManager();
    assert.equal(mgr.get('rotateCamLeft'), 'q');
    assert.equal(mgr.get('rotateCamRight'), 'e');
    assert.equal(mgr.get('interact'), 'f');
    assert.equal(mgr.get('eatFood'), 'z');
    assert.equal(mgr.get('dropItem'), 'p');
  } finally {
    g.localStorage = prev;
  }
});
