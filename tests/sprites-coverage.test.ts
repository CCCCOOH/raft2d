import test from 'node:test';
import assert from 'node:assert/strict';
import { ENEMIES, ITEMS, LIVESTOCK, STATION_META } from '../src/shared/data/index.js';
import type { EnemyKind, ItemId, LivestockKind, StationKind, WorldNode } from '../src/shared/types.js';
import { ITEM_DRAWERS, renderItemIconBuffer } from '../src/client/sprites/items.js';
import { STATION_DRAWERS, renderStationBuffer } from '../src/client/sprites/stations.js';
import { WORLD_NODE_DRAWERS, renderWorldNodeBuffer } from '../src/client/sprites/world.js';
import {
  ENEMY_DRAWERS,
  LIVESTOCK_DRAWERS,
  renderEnemyBuffer,
  renderLivestockBuffer,
} from '../src/client/sprites/creatures.js';
import { renderEquipmentOverlayBuffer } from '../src/client/sprites/characters.js';
import { HANDHELD_TOOL_ITEMS } from '../src/client/sprites/items.js';
import {
  listHandheldToolIds,
  renderHandheldToolPreviewBuffer,
} from '../src/client/sprites/handheld.js';

function countOpaquePixels(data: Uint8ClampedArray): number {
  let count = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] > 128) count++;
  }
  return count;
}

const ALL_WORLD_NODE_KINDS: ReadonlyArray<WorldNode['kind']> = [
  'palm',
  'mango',
  'pine',
  'bananaTree',
  'watermelon',
  'pineapple',
  'redBerry',
  'strawberry',
  'mushroom',
  'turmeric',
  'chili',
  'flowerRed',
  'flowerYellow',
  'flowerBlue',
  'flowerWhite',
  'flowerBlack',
  'dirt',
  'treasure',
  'beeSwarm',
  'crate',
  'driftwoodPile',
  'campfire',
  'caveEntrance',
  'sand',
  'clay',
  'stone',
  'scrap',
  'metalOre',
  'copperOre',
  'titaniumNode',
  'seaweed',
  'giantClam',
  'coral',
  'vineBarrier',
  'storyConsole',
  'storyLoot',
  'relayStation',
  'waterPump',
  'generator',
  'pillarTarget',
  'bridgeGear',
];

test('100% of ITEMS have dedicated procedural pixel-art drawers with non-empty renders', () => {
  const itemIds = Object.keys(ITEMS) as ItemId[];
  assert.ok(itemIds.length > 150);
  for (const id of itemIds) {
    assert.equal(typeof ITEM_DRAWERS[id], 'function', `Missing dedicated drawer for item: ${id}`);
    const buf = renderItemIconBuffer(id);
    const opaque = countOpaquePixels(buf.data);
    assert.ok(opaque >= 25, `Item sprite ${id} rendered too few pixels (${opaque})`);
  }
});

test('100% of STATION_META kinds have dedicated procedural 2.5D drawers and state animations', () => {
  const stationIds = Object.keys(STATION_META) as StationKind[];
  assert.ok(stationIds.length >= 50);
  for (const st of stationIds) {
    assert.equal(typeof STATION_DRAWERS[st], 'function', `Missing dedicated drawer for station: ${st}`);
    const idleBuf = renderStationBuffer(st, { phase: 'idle', frame: 0, toggle: false });
    const workBuf = renderStationBuffer(st, { phase: 'working', frame: 1, toggle: true, growth: 0.95, wet: true, filled: true });
    assert.ok(countOpaquePixels(idleBuf.data) >= 60, `Station ${st} idle sprite too sparse`);
    assert.ok(countOpaquePixels(workBuf.data) >= 60, `Station ${st} working sprite too sparse`);
  }
});

test('100% of WorldNode kinds have dedicated procedural island/reef/story drawers', () => {
  for (const kind of ALL_WORLD_NODE_KINDS) {
    assert.equal(typeof WORLD_NODE_DRAWERS[kind], 'function', `Missing drawer for world node: ${kind}`);
    const f0 = renderWorldNodeBuffer(kind, 0);
    const f1 = renderWorldNodeBuffer(kind, 1);
    assert.ok(countOpaquePixels(f0.data) >= 40, `WorldNode ${kind} frame 0 too sparse`);
    assert.ok(countOpaquePixels(f1.data) >= 40, `WorldNode ${kind} frame 1 too sparse`);
  }
});

test('100% of LivestockKind and EnemyKind have dedicated procedural drawers & variants', () => {
  const livestockIds = Object.keys(LIVESTOCK) as LivestockKind[];
  for (const lk of livestockIds) {
    assert.equal(typeof LIVESTOCK_DRAWERS[lk], 'function', `Missing drawer for livestock: ${lk}`);
    const common = renderLivestockBuffer(lk, { rare: false, sheared: false, frame: 0 });
    const rareSheared = renderLivestockBuffer(lk, { rare: true, sheared: true, frame: 1 });
    assert.ok(countOpaquePixels(common.data) >= 70);
    assert.ok(countOpaquePixels(rareSheared.data) >= 60);
  }

  const enemyIds = Object.keys(ENEMIES) as EnemyKind[];
  assert.ok(enemyIds.length >= 16);
  for (const ek of enemyIds) {
    assert.equal(typeof ENEMY_DRAWERS[ek], 'function', `Missing drawer for enemy: ${ek}`);
    const f0 = renderEnemyBuffer(ek, 0, false);
    const special = renderEnemyBuffer(ek, 1, true);
    assert.ok(countOpaquePixels(f0.data) >= 65, `Enemy ${ek} base sprite too sparse`);
    assert.ok(countOpaquePixels(special.data) >= 65, `Enemy ${ek} special sprite too sparse`);
  }
});

test('All wearable equipment items render visible 2.5D character overlays', () => {
  const wearables = (Object.keys(ITEMS) as ItemId[]).filter((id) => Boolean(ITEMS[id].equipSlot));
  assert.ok(wearables.length >= 10);
  for (const id of wearables) {
    const buf = renderEquipmentOverlayBuffer(id);
    assert.ok(buf !== null, `Missing 2.5D equipment overlay for ${id}`);
    assert.ok(countOpaquePixels(buf.data) >= 20, `Equipment overlay ${id} too sparse`);
  }
});

test('100% of HANDHELD_TOOL_ITEMS have dedicated high-res procedural in-hand art', () => {
  const covered = new Set(listHandheldToolIds());
  for (const id of HANDHELD_TOOL_ITEMS) {
    assert.ok(covered.has(id), `Missing dedicated handheld art for tool: ${id}`);
    const buf = renderHandheldToolPreviewBuffer(id, 0);
    assert.ok(buf !== null, `Failed to render handheld preview for ${id}`);
    const opaque = countOpaquePixels(buf.data);
    assert.ok(opaque >= 80, `Handheld sprite ${id} too sparse (${opaque})`);
    assert.ok(
      Math.max(buf.width, buf.height) >= 34,
      `Handheld sprite ${id} resolution too low (${buf.width}x${buf.height})`
    );
  }
  // Torch must have two distinct animated flame frames
  const torch0 = renderHandheldToolPreviewBuffer('torch', 0)!;
  const torch1 = renderHandheldToolPreviewBuffer('torch', 1)!;
  let diff = 0;
  for (let i = 0; i < torch0.data.length; i += 4) {
    if (
      torch0.data[i] !== torch1.data[i] ||
      torch0.data[i + 1] !== torch1.data[i + 1] ||
      torch0.data[i + 2] !== torch1.data[i + 2] ||
      torch0.data[i + 3] !== torch1.data[i + 3]
    ) {
      diff++;
    }
  }
  assert.ok(diff >= 10, `Torch flame frames should visibly animate (diff=${diff})`);
});
