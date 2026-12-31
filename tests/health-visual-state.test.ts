import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { getDamageVisualStage } from '../src/shared/systems/healthVisual.js';
import { renderSharkFinBuffer, renderSharkHeadBuffer } from '../src/client/sprites/shark.js';
import { renderEnemyBuffer } from '../src/client/sprites/creatures.js';
import type { EnemyKind } from '../src/shared/types.js';

function pixelHash(data: Uint8ClampedArray): number {
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

test('health art stages follow SSOT HP thresholds', () => {
  assert.equal(getDamageVisualStage(100, 100), 0);
  assert.equal(getDamageVisualStage(67, 100), 0);
  assert.equal(getDamageVisualStage(66, 100), 1);
  assert.equal(getDamageVisualStage(34, 100), 1);
  assert.equal(getDamageVisualStage(33, 100), 2);
  assert.equal(getDamageVisualStage(0, 100), 2);
  assert.equal(getDamageVisualStage(40, 0), 2);
});

test('shark art communicates healthy / wounded / critical without HP bars', () => {
  const finHashes = new Set<number>();
  const headHashes = new Set<number>();
  const snapHashes = new Set<number>();
  for (const stage of [0, 1, 2] as const) {
    const fin = renderSharkFinBuffer(stage);
    const head = renderSharkHeadBuffer(false, stage);
    const snap = renderSharkHeadBuffer(true, stage);
    assert.equal(fin.width, 64);
    assert.equal(head.width, 72);
    assert.equal(pixelHash(fin.data), pixelHash(renderSharkFinBuffer(stage).data));
    finHashes.add(pixelHash(fin.data));
    headHashes.add(pixelHash(head.data));
    snapHashes.add(pixelHash(snap.data));
  }
  assert.equal(finHashes.size, 3, 'each shark fin damage stage must be visually distinct');
  assert.equal(headHashes.size, 3, 'each shark head damage stage must be visually distinct');
  assert.equal(snapHashes.size, 3, 'each shark bite-snap damage stage must be visually distinct');
});

test('enemy wounded/critical variants differ from healthy art', () => {
  const kinds: EnemyKind[] = ['shark', 'puffer', 'warthog', 'polarBear', 'bear'];
  for (const kind of kinds) {
    const healthy = pixelHash(renderEnemyBuffer(kind, 0, false, 0).data);
    const wounded = pixelHash(renderEnemyBuffer(kind, 0, false, 1).data);
    const critical = pixelHash(renderEnemyBuffer(kind, 0, false, 2).data);
    assert.notEqual(healthy, wounded, `${kind} wounded art must differ from healthy`);
    assert.notEqual(wounded, critical, `${kind} critical art must differ from wounded`);
    assert.notEqual(healthy, critical, `${kind} critical art must differ from healthy`);
  }
});

test('floating HP bars are removed in favor of procedural art feedback', () => {
  const coreSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/render/core.ts'), 'utf8');
  const extSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/client/render/worldExtension.ts'),
    'utf8'
  );
  const css = fs.readFileSync(path.join(process.cwd(), 'src/client/styles.css'), 'utf8');
  assert.equal(coreSrc.includes('shark-hp'), false);
  assert.equal(coreSrc.includes('tag-hp'), false);
  assert.equal(css.includes('shark-hp'), false);
  assert.equal(css.includes('tag-hp'), false);
  assert.match(coreSrc, /reviveRingGeo/);
  assert.match(coreSrc, /criticalWalk/);
  assert.match(extSrc, /getDamageVisualStage\(e\.hp, e\.maxHp\)/);
});
