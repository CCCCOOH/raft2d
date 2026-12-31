import test from 'node:test';
import assert from 'node:assert/strict';
import { RaftSimulation } from '../src/shared/simulation.js';
import {
  PLAYER_RADIUS,
  tileKey,
  tileToWorld,
} from '../src/shared/constants.js';
import {
  getIslandCollider,
  resolvePlayerMovementShared,
  wouldTileOverlapIsland,
} from '../src/shared/systems/collision.js';
import { EntityInterpolationBuffer } from '../src/client/interpolation.js';

// ---------------------------------------------------------------------------
// 1. Unified Collision SSOT (Diving, Island Props, Build-into-Island Guard)
// ---------------------------------------------------------------------------
test('Diving player cannot clip inside island solid core and slides smoothly outside', () => {
  const sim = new RaftSimulation('DIVE', 101, 'peaceful');
  sim.startGame();
  const p = sim.addPlayer('p1', '潜水员', 0);

  const isl = {
    id: 'reef_isl',
    name: '暗礁岛',
    biome: 'tropicalSmall' as const,
    wx: 20,
    wz: 0,
    radius: 8,
    seed: 1,
    hasTradingPost: false,
    nodes: [],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: false,
  };
  sim.islands = [isl];
  const col = getIslandCollider(isl);

  // Place player underwater just outside island edge swimming directly inward (-X toward island center at x=20)
  p.x = 20 - col.coreRadius - 1.2;
  p.z = 0;
  p.inWater = true;
  p.diving = true;

  sim.setInput('p1', {
    seq: 1,
    mx: 1,
    mz: 0.25,
    aimX: 25,
    aimZ: 0,
    selectedHotbar: 0,
    buildMode: 'none',
    hookHeld: false,
    interactHeld: false,
    diveHeld: true,
  });

  for (let i = 0; i < 40; i++) {
    sim.step(0.05);
    const dist = Math.hypot(p.x - 20, p.z - 0);
    assert.ok(
      dist >= col.coreRadius + PLAYER_RADIUS - 0.05,
      `Diving player clipped inside island core at step ${i}: dist=${dist.toFixed(2)}`
    );
    assert.equal(p.diving, true, 'Player should remain diving outside core instead of snapping ashore');
  }
});

test('Land player slides around solid island obstacles (vineBarrier & trees) and cannot build foundations into islands', () => {
  const sim = new RaftSimulation('OBST', 202, 'creative');
  sim.startGame();
  const p = sim.addPlayer('p1', '探险家', 0);
  // Anchor raft at origin
  const t0 = sim.tiles.get(tileKey(0, 0, 0))!;
  t0.station = 'anchorStationary';
  t0.stationToggle = true;

  const isl = {
    id: 'obs_isl',
    name: '藤蔓岛',
    biome: 'tropicalLarge' as const,
    wx: 12,
    wz: 0,
    radius: 9,
    seed: 2,
    hasTradingPost: false,
    nodes: [
      {
        id: 1,
        kind: 'vineBarrier' as const,
        localX: 0,
        localZ: 0,
        submerged: false,
        hp: 3,
        maxHp: 3,
        harvested: false,
      },
    ],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: false,
  };
  sim.islands = [isl];

  // Building a 1F foundation tile overlapping the island at gx=2 (x=5) must be detected & blocked
  assert.equal(wouldTileOverlapIsland(2, 0, sim.nav, sim.islands), true);
  const countBefore = sim.tiles.size;
  sim.handleAction('p1', { type: 'action', action: 'build', gx: 2, gz: 0, buildMode: 'tile', floor: 0 });
  assert.equal(sim.tiles.size, countBefore, 'Cannot expand 1F foundation into solid island');

  // Walk straight into vineBarrier at (12, 0) from (10, 0.2) -> pushed cleanly outside barrier radius
  const res = resolvePlayerMovementShared({
    x: 10.9,
    z: 0.2,
    floor: 0,
    diving: false,
    mx: 1,
    mz: 0,
    equipment: p.equipment,
    dt: 0.1,
    nav: sim.nav,
    islands: sim.islands,
    getTile: (gx, gz, fl) => sim.tiles.get(tileKey(gx, gz, fl)),
  });
  const distFromVine = Math.hypot(res.x - 12, res.z - 0);
  assert.ok(distFromVine >= 0.95 + PLAYER_RADIUS - 0.02, `Expected solid vineBarrier separation, got ${distFromVine}`);
});

// ---------------------------------------------------------------------------
// 2. Original Raft Radar Gating (No Map Leak Before Receiver + 2F Antennas!)
// ---------------------------------------------------------------------------
test('Radar blips stay strictly hidden before Receiver + 2F Antennas are ready, and appear once online', () => {
  const sim = new RaftSimulation('RADR', 303, 'normal');
  sim.startGame();
  sim.addPlayer('p1', '领航员', 0);

  // Add a nearby resource island so we verify both green resource + blue story blips
  sim.islands.push({
    id: 'res_near',
    name: '热带大岛',
    biome: 'tropicalLarge',
    wx: 0,
    wz: -95,
    radius: 11,
    seed: 9,
    hasTradingPost: true,
    nodes: [],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: false,
  });

  // Before building receiver -> ZERO radar blips leaked!
  sim.step(0.05);
  assert.equal(sim.nav.receiverReady, false);
  assert.equal(sim.snapshot().radarBlips.length, 0, 'Must NOT leak radar blips before receiver is ready');

  // Build powered receiver + 3 properly spaced 2F antennas
  const base = sim.tiles.get(tileKey(0, 0, 0))!;
  base.station = 'receiver';
  base.stationBattery = 100;
  sim.tiles.set(tileKey(0, 0, 1), { ...base, gx: 0, gz: 0, floor: 1, station: 'antenna' });
  sim.tiles.set(tileKey(5, 0, 1), { ...base, gx: 5, gz: 0, floor: 1, station: 'antenna' });
  sim.tiles.set(tileKey(0, 5, 1), { ...base, gx: 0, gz: 5, floor: 1, station: 'antenna' });

  sim.step(0.05);
  assert.equal(sim.nav.receiverReady, true);
  const snap = sim.snapshot();
  assert.ok(snap.radarBlips.some((b) => b.isTarget && b.storyId === 'radioTower'), 'Locked blue story target appears');
  assert.ok(snap.radarBlips.some((b) => !b.isStory && b.id === 'res_near'), 'Nearby green resource island appears');
});

// ---------------------------------------------------------------------------
// 3. Input Sequence Echo, Incremental Tile Patches & Entity Interpolation Buffer
// ---------------------------------------------------------------------------
test('Server echoes lastProcessedInput seq and sends incremental tilePatches instead of full raft array', () => {
  const sim = new RaftSimulation('NET1', 404, 'normal');
  sim.startGame();
  sim.addPlayer('p1', '领航员', 0);

  sim.setInput('p1', {
    seq: 42,
    mx: 1,
    mz: 0,
    aimX: 3,
    aimZ: 0,
    selectedHotbar: 0,
    buildMode: 'none',
    hookHeld: false,
    interactHeld: false,
  });
  sim.step(0.05);

  // Warm delta cache
  const first = sim.buildDelta();
  assert.equal(first.players[0].lastProcessedInput, 42);
  assert.ok(Array.isArray(first.tiles) && first.tiles.length === 4);

  // Modify ONLY 1 tile HP -> delta should send 1-item tilePatches and omit full tiles!
  const t0 = sim.tiles.get(tileKey(0, 0, 0))!;
  t0.hp = 78;
  sim.step(0.05);
  const patchDelta = sim.buildDelta();
  assert.equal(patchDelta.tiles, undefined, 'Full tiles array must NOT be re-sent for a 1-tile update');
  assert.equal(patchDelta.tilePatches?.length, 1, 'Only the 1 dirty tile should be sent in tilePatches');
  assert.equal(patchDelta.tilePatches?.[0].hp, 78);

  // Idle hook & empty collections omitted
  assert.equal(patchDelta.players[0].hook, undefined, 'Unchanged idle hook omitted from delta');
  assert.equal(patchDelta.players[0].fishing, undefined, 'Unchanged idle fishing omitted from delta');
  assert.equal(patchDelta.projectiles, undefined, 'Empty unchanged projectiles omitted');

  // Verify tile removal sends removedTileKeys
  const rmKey = tileKey(-1, 0, 0);
  sim.tiles.delete(rmKey);
  const rmDelta = sim.buildDelta();
  assert.ok(rmDelta.removedTileKeys?.includes(rmKey), 'Deleted tile key emitted in removedTileKeys');
});

test('EntityInterpolationBuffer smoothly interpolates remote snapshots, snaps teleports, and prunes dead keys', () => {
  const buf = new EntityInterpolationBuffer(0.1);
  buf.push('p_remote', 1.0, 0, 0, 4, 0);
  buf.push('p_remote', 1.1, 0.4, 0, 4, 0);
  buf.push('p_remote', 1.2, 0.8, 0, 4, 0);

  // At smoothTime = 1.25 -> renderTime = 1.15 -> exact midpoint between 1.1 (0.4) and 1.2 (0.8) = 0.6
  const mid = buf.sample('p_remote', 1.25, 0.8, 0);
  assert.ok(Math.abs(mid.x - 0.6) < 1e-4, `Expected midpoint 0.6, got ${mid.x}`);

  // Teleport (> 6.5m) flushes history immediately
  buf.push('p_remote', 1.3, 20, 0, 0, 0);
  const afterTp = buf.sample('p_remote', 1.35, 20, 0);
  assert.equal(afterTp.x, 20);

  // Prune removes stale entities
  buf.push('deb_99', 1.0, 5, 5, 0, 0);
  assert.equal(buf.size(), 2);
  buf.prune(new Set(['p_remote']));
  assert.equal(buf.size(), 1);
});

test('Tile world conversion sanity check remains untouched', () => {
  const w = tileToWorld(0, 0);
  assert.deepEqual(w, { x: 1, z: 1 });
});
