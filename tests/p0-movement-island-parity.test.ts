import test from 'node:test';
import assert from 'node:assert/strict';
import { DT_FIXED, tileKey, tileToWorld, oceanWorldToLocal } from '../src/shared/constants.js';
import { countItemInSlots, insertIntoSlots, PERF_CONFIG } from '../src/shared/gameConfig.js';
import { RaftSimulation } from '../src/shared/simulation.js';
import { getTradingPostOffset } from '../src/shared/systems/collision.js';
import type { BiomeId, ClientInput, GameSnapshot } from '../src/shared/types.js';
import { LocalPlayerPredictor } from '../src/client/prediction.js';
import {
  renderIslandFoamBuffer,
  renderIslandLandmarkBuffer,
  renderIslandReefBuffer,
  renderIslandTerrainBuffer,
  renderIslandTerraceBuffer,
  type IslandLandmarkKind,
} from '../src/client/sprites/islandTerrain.js';

function countOpaque(data: Uint8ClampedArray): number {
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 128) n++;
  return n;
}

function hasDarkInkPixel(data: Uint8ClampedArray): boolean {
  // PALETTE.ink = #151210 -> (21, 18, 16)
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] > 200 && data[i] <= 24 && data[i + 1] <= 21 && data[i + 2] <= 19) {
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// 1. P0 Movement Feel under ~110ms RTT + Jitter + Packet Loss + Out-of-Order Seq
// ---------------------------------------------------------------------------
test('P0 Feel: 110ms RTT + jitter + packet loss yields zero post-release bounce/twitch & rejects stale seq', () => {
  const sim = new RaftSimulation('JITT', 7001, 'peaceful');
  sim.startGame();
  // Build a wider 5x5 raft so player walks freely on a drifting unanchored raft
  for (let gx = -2; gx <= 2; gx++) {
    for (let gz = -2; gz <= 2; gz++) {
      if (!sim.tiles.has(tileKey(gx, gz, 0))) {
        sim.tiles.set(tileKey(gx, gz, 0), {
          ...sim.tiles.get(tileKey(0, 0, 0))!,
          gx,
          gz,
          station: null,
        });
      }
    }
  }
  const p = sim.addPlayer('p1', '领航员', 0);
  p.x = 0;
  p.z = 0;

  const predictor = new LocalPlayerPredictor();

  interface DelayedInput {
    deliverMs: number;
    input: ClientInput;
  }
  interface DelayedSnap {
    deliverMs: number;
    snap: GameSnapshot;
  }

  const uplink: DelayedInput[] = [];
  const downlink: DelayedSnap[] = [];

  // Deterministic pseudo-random jitter in [38ms..78ms] one-way (~76-156ms RTT) + ~8% uplink loss
  let prng = 1337;
  const nextRand = () => {
    prng = (Math.imul(prng, 1664525) + 1013904223) >>> 0;
    return prng / 4294967296;
  };

  let latestClientSnap = sim.snapshot();
  let seq = 0;
  let nowMs = 0;
  const frameDt = 1 / 60;
  const frameMs = frameDt * 1000;
  let serverAccumMs = 0;
  let inputAccumMs = 0;
  let prevMoving = false;
  let stopTimeMs = -1;

  const postStopPositions: Array<{ tMs: number; x: number; z: number; vx: number; vz: number }> = [];

  // Run 2.6 seconds of 60fps simulation:
  // 0..950ms: hold D (+X) on drifting unanchored raft
  // 950ms..2600ms: release all keys (must stop dead cleanly with zero twitch/rubberband!)
  for (let frame = 0; frame < 156; frame++) {
    nowMs = frame * frameMs;
    const moving = nowMs < 950;
    const mx = moving ? 1 : 0;
    const mz = 0;

    // Edge-triggered keyup -> immediate stop lock + zero-dt stop packet
    if (prevMoving && !moving) {
      stopTimeMs = nowMs;
      seq += 1;
      const stopSeq = seq;
      predictor.lockStop(stopSeq, nowMs);
      const stopInput: ClientInput = {
        seq: stopSeq,
        mx: 0,
        mz: 0,
        aimX: 5,
        aimZ: 0,
        selectedHotbar: 0,
        buildMode: 'none',
        hookHeld: false,
        interactHeld: false,
        diveHeld: false,
      };
      // Deliver stop packet with 55ms one-way delay
      uplink.push({ deliverMs: nowMs + 55, input: stopInput });
      // Also inject a delayed STALE out-of-order moving packet arriving AFTER stop (seq - 3)!
      uplink.push({
        deliverMs: nowMs + 95,
        input: { ...stopInput, seq: Math.max(1, stopSeq - 3), mx: 1 },
      });
    }
    prevMoving = moving;

    // 20Hz fixed-step input sampling (simulates main.ts)
    inputAccumMs += frameMs;
    if (inputAccumMs >= 50) {
      inputAccumMs -= 50;
      seq += 1;
      const pkt: ClientInput = {
        seq,
        mx,
        mz,
        aimX: 5,
        aimZ: 0,
        selectedHotbar: 0,
        buildMode: 'none',
        hookHeld: false,
        interactHeld: false,
        diveHeld: false,
      };
      predictor.recordInput(seq, mx, mz, false, DT_FIXED);
      // Simulate 8% random packet loss on moving inputs (keep follow-up stop confirmation reliable)
      const drop = moving && nextRand() < 0.08;
      if (!drop) {
        const oneWayMs = 42 + nextRand() * 34; // 42..76ms one-way
        uplink.push({ deliverMs: nowMs + oneWayMs, input: pkt });
      }
    }

    // Deliver arrived uplink packets to server
    for (let i = uplink.length - 1; i >= 0; i--) {
      if (uplink[i].deliverMs <= nowMs) {
        sim.setInput('p1', uplink[i].input);
        uplink.splice(i, 1);
      }
    }

    // 20Hz server tick + 10Hz snapshot broadcast
    serverAccumMs += frameMs;
    while (serverAccumMs >= 50) {
      serverAccumMs -= 50;
      sim.step(DT_FIXED);
      if (sim.tick % 2 === 0) {
        const oneWayMs = 42 + nextRand() * 34;
        downlink.push({ deliverMs: nowMs + oneWayMs, snap: structuredClone(sim.snapshot()) });
      }
    }

    // Deliver arrived downlink snapshots (including occasional out-of-order arrivals!)
    for (let i = downlink.length - 1; i >= 0; i--) {
      if (downlink[i].deliverMs <= nowMs) {
        latestClientSnap = downlink[i].snap;
        downlink.splice(i, 1);
      }
    }

    const serverMe = latestClientSnap.players[0];
    const pred = predictor.stepAndReconcile(
      latestClientSnap,
      serverMe,
      { mx, mz, aimX: 5, aimZ: 0, hookHeld: false, diveHeld: false, blocked: false },
      frameDt,
      nowMs
    );

    if (stopTimeMs >= 0) {
      postStopPositions.push({ tMs: nowMs, x: pred.x, z: pred.z, vx: pred.vx, vz: pred.vz });
    }
  }

  assert.ok(sim.nav.raftSpeed > 0.4, 'Raft must actually be drifting during movement test');
  assert.ok(postStopPositions.length > 50, 'Should have post-stop frames recorded');

  // 1. Immediate frame-0 zero velocity on key release
  assert.equal(postStopPositions[0].vx, 0, 'vx must zero immediately on key release');
  assert.equal(postStopPositions[0].vz, 0, 'vz must zero immediately on key release');

  // 2. Zero post-stop backward rubberbanding or oscillation!
  const stopX = postStopPositions[0].x;
  let maxDriftFromStop = 0;
  let signFlips = 0;
  let prevDir = 0;
  for (let i = 1; i < postStopPositions.length; i++) {
    const dx = postStopPositions[i].x - postStopPositions[i - 1].x;
    const drift = Math.abs(postStopPositions[i].x - stopX);
    if (drift > maxDriftFromStop) maxDriftFromStop = drift;
    if (Math.abs(dx) > 0.004) {
      const dir = dx > 0 ? 1 : -1;
      if (prevDir !== 0 && dir !== prevDir) signFlips++;
      prevDir = dir;
    }
  }
  assert.equal(signFlips, 0, `Expected ZERO back-and-forth twitching after key release, got ${signFlips} flips`);
  assert.ok(
    maxDriftFromStop < 0.25,
    `Expected tight post-stop stability (<0.25m), got ${maxDriftFromStop.toFixed(3)}m`
  );

  // 3. Stale out-of-order seq packet did NOT resume walking on server!
  assert.equal(p.vx, 0, 'Server must remain stopped after stale out-of-order moving packet');
  assert.equal(p.input.mx, 0, 'Stale seq packet must never overwrite newer stop input');
});

test('P0 Truthful Ack: lastProcessedInput updates ONLY after sim.step() integrates input', () => {
  const sim = new RaftSimulation('ACK1', 7002, 'peaceful');
  sim.startGame();
  const p = sim.addPlayer('p1', '测试', 0);

  sim.setInput('p1', {
    seq: 10,
    mx: 1,
    mz: 0,
    aimX: 3,
    aimZ: 0,
    selectedHotbar: 0,
    buildMode: 'none',
    hookHeld: false,
    interactHeld: false,
  });
  // Before step(), seq=10 must NOT yet be reported as processed!
  assert.equal(p.lastProcessedInput, 0, 'Input must not be acked before simulation step runs');
  sim.step(DT_FIXED);
  assert.equal(p.lastProcessedInput, 10, 'Input must be acked immediately after simulation step');

  // Out-of-order seq=8 must be dropped completely
  sim.setInput('p1', {
    seq: 8,
    mx: -1,
    mz: 0,
    aimX: -3,
    aimZ: 0,
    selectedHotbar: 0,
    buildMode: 'none',
    hookHeld: false,
    interactHeld: false,
  });
  assert.equal(p.input.mx, 1, 'Out-of-order seq must be ignored');
});

// ---------------------------------------------------------------------------
// 2. Surface Transition Debounce, Mutual Exclusion & Honest Dive Guidance
// ---------------------------------------------------------------------------
test('Surface debounce & mutual exclusion: deck forbids dive without blocking error; water toggles cleanly', () => {
  const sim = new RaftSimulation('SURF', 7003, 'peaceful');
  sim.startGame();
  const p = sim.addPlayer('p1', '潜水员', 0);
  const deckPos = tileToWorld(0, 0);
  p.x = deckPos.x;
  p.z = deckPos.z;
  sim.step(DT_FIXED);
  assert.equal(p.inWater, false);

  // Press Shift on deck -> must NOT emit actionDenied or misleading "跳入海中" wording
  sim.handleAction('p1', { type: 'action', action: 'toggleDive' });
  const evs = sim.snapshot().events;
  assert.equal(p.diving, false, 'Cannot dive while standing on dry deck');
  assert.ok(!evs.some((e) => e.kind === 'actionDenied'), 'Should not fire harsh error shake on deck Shift');
  assert.ok(!evs.some((e) => (e.text ?? '').includes('跳入')), 'Must not tell user to jump in a 2D game');

  // Move into water & wait past lock -> Shift toggles shallow -> deep cleanly
  p.x = 10;
  p.z = 0;
  for (let i = 0; i < 16; i++) sim.step(DT_FIXED);
  assert.equal(p.inWater, true);

  sim.handleAction('p1', { type: 'action', action: 'toggleDive' });
  assert.equal(p.diving, true, 'First Shift in water dives');

  // Immediate double-tap within 180ms debounce must be ignored (no flicker!)
  sim.handleAction('p1', { type: 'action', action: 'toggleDive' });
  assert.equal(p.diving, true, '180ms debounce prevents rapid dive flicker');

  // After debounce window (200ms), Shift surfaces cleanly even if diveHeld was true in previous input!
  for (let i = 0; i < 5; i++) sim.step(DT_FIXED);
  sim.handleAction('p1', { type: 'action', action: 'toggleDive' });
  assert.equal(p.diving, false, 'Second Shift surfaces cleanly without being forced back down');
});

// ---------------------------------------------------------------------------
// 3. Full Island Loop: Starter Spawn, Trading Post Offset, Left-Click Tools, Full-Bag Guard & Unload
// ---------------------------------------------------------------------------
test('Island full loop: starter island ahead, Trading Post never blocks story console, LMB tools & unload', () => {
  const sim = new RaftSimulation('ISLP', 7004, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '探险家', 0);

  // 1. Starter resource island exists ahead within visual horizon
  const starter = sim.islands.find((i) => !i.storyId && Math.hypot(i.wx, i.wz) < 75);
  assert.ok(starter, 'New world should spawn a reachable starter tropical island within ~75m');

  // 2. Trading Post offset NEVER blocks Radio Tower / Vasagatan story console at (0, -2)
  const vasa = sim.islands.find((i) => i.storyId === 'vasagatan')!;
  assert.equal(vasa.hasTradingPost, true);
  sim.nav.raftX = vasa.wx;
  sim.nav.raftZ = vasa.wz;
  sim.nav.raftHeading = 0;
  const tpOff = getTradingPostOffset(vasa);
  const consoleNode = vasa.nodes.find((n) => n.kind === 'storyConsole')!;
  assert.ok(
    Math.hypot(tpOff.localX - consoleNode.localX, tpOff.localZ - consoleNode.localZ) > 3.5,
    'Trading post must be clearly separated from story console'
  );

  // Stand at storyConsole with keycard and press E -> must complete story console, NOT open trading!
  insertIntoSlots(p.inventory, 'keycard', 1);
  p.x = consoleNode.localX;
  p.z = consoleNode.localZ;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(p.openPanel, 'none', 'Pressing E at storyConsole must NOT open Trading Post');
  assert.equal(vasa.completed, true, 'Vasagatan story console must complete cleanly');

  // Walk to Trading Post offset and press E -> opens Trading Post!
  p.x = tpOff.localX;
  p.z = tpOff.localZ;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(p.openPanel, 'trading', 'Pressing E at Trading Post kiosk opens trading panel');
  p.openPanel = 'none';

  // 3. Left-click axe harvests palm tree on island, and full backpack protects loot from vanishing
  const palm = starter.nodes.find((n) => n.kind === 'palm')!;
  sim.nav.raftX = starter.wx;
  sim.nav.raftZ = starter.wz;
  p.x = palm.localX;
  p.z = palm.localZ;
  p.inventory[0] = { itemId: 'axeTitanium', qty: 1, durability: 150, maxDurability: 150 };
  p.selectedHotbar = 0;
  // Fill every other slot with non-stackable stones so backpack is completely full
  for (let i = 1; i < p.inventory.length; i++) {
    p.inventory[i] = { itemId: 'hookPlastic', qty: 1, durability: 10, maxDurability: 30 };
  }
  sim.handleAction('p1', { type: 'action', action: 'primary', aimX: palm.localX, aimZ: palm.localZ });
  assert.equal(palm.harvested, false, 'Full inventory must NOT destroy node loot');

  // Free space -> left-click axe chops palm tree and grants wood + coconut!
  for (let i = 1; i < 6; i++) p.inventory[i] = null;
  sim.handleAction('p1', { type: 'action', action: 'primary', aimX: palm.localX, aimZ: palm.localZ });
  assert.equal(palm.harvested, true, 'Left-click axe harvests island palm tree');
  assert.ok(countItemInSlots(p.inventory, 'coconut') >= 1);

  // 4. Visited procedural island unloads cleanly after sailing > ISLAND_CULL_RADIUS away
  starter.visited = true;
  sim.nav.raftX = starter.wx + PERF_CONFIG.ISLAND_CULL_RADIUS + 80;
  sim.nav.raftZ = starter.wz;
  p.x = 0;
  p.z = 0;
  for (let i = 0; i < 60; i++) sim.step(DT_FIXED);
  assert.ok(
    !sim.islands.some((i) => i.id === starter.id),
    'Visited procedural island must unload once raft sails far away so chunks refresh cleanly'
  );
});

// ---------------------------------------------------------------------------
// 4. Multiplayer Chest Sync, Demolish Safety & Left-Click Water Scoop
// ---------------------------------------------------------------------------
test('Multiplayer chest swap triggers tilePatches delta, demolish protects non-empty chests, LMB scoops water', () => {
  const sim = new RaftSimulation('SYNC', 7005, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '船员', 0);

  // Warm delta cache
  const chestTile = sim.tiles.get(tileKey(0, 0, 0))!;
  chestTile.station = 'storageSmall';
  chestTile.chestSlots = Array(12).fill(null);
  chestTile.chestSlots[0] = { itemId: 'wood', qty: 5 };
  sim.buildDelta();

  // Move wood from slot 0 -> slot 5 (total qty unchanged = 5!) -> MUST still emit tilePatches!
  sim.handleAction('p1', {
    type: 'action',
    action: 'invMove',
    from: { kind: 'chest', tileKey: tileKey(0, 0, 0) },
    fromIndex: 0,
    to: { kind: 'chest', tileKey: tileKey(0, 0, 0) },
    toIndex: 5,
  });
  const delta = sim.buildDelta();
  assert.equal(delta.tilePatches?.length, 1, 'Chest slot move with same total qty must broadcast tile patch');
  assert.equal(delta.tilePatches?.[0].chestSlots[5]?.itemId, 'wood');

  // Trying to demolish non-empty chest must be rejected!
  sim.handleAction('p1', { type: 'action', action: 'demolish', gx: 0, gz: 0, floor: 0 });
  assert.equal(chestTile.station, 'storageSmall', 'Server must refuse to demolish non-empty chest');

  // Left-click empty cup at raft edge scoops saltwater
  const wc = tileToWorld(0, 0);
  p.x = wc.x;
  p.z = wc.z;
  p.inventory[1] = { itemId: 'cupEmpty', qty: 1 };
  p.selectedHotbar = 1;
  sim.handleAction('p1', { type: 'action', action: 'primary', aimX: wc.x + 2, aimZ: wc.z });
  assert.equal(p.inventory[1]?.itemId, 'cupSalt', 'Left-click empty cup at edge scoops saltwater');
});

// ---------------------------------------------------------------------------
// 5. 100% Pure-Code Procedural Island Terrain, Surf Foam & Landmark Art Coverage
// ---------------------------------------------------------------------------
test('Procedural island terrain, terrace, surf foam, reef & all 13 landmarks render non-empty dark-ink pixel art', () => {
  const biomes: BiomeId[] = ['ocean', 'tropicalSmall', 'tropicalLarge', 'evergreen', 'arctic', 'story'];
  for (const biome of biomes) {
    const base = renderIslandTerrainBuffer(biome, 3);
    assert.ok(countOpaque(base.data) > 2500, `Island terrain for ${biome} too sparse`);
    assert.ok(hasDarkInkPixel(base.data), `Island terrain for ${biome} must have #151210 dark ink outline`);

    const reef = renderIslandReefBuffer(biome, 3);
    assert.ok(countOpaque(reef.data) > 2000, `Island reef for ${biome} too sparse`);

    if (biome !== 'ocean') {
      const ter = renderIslandTerraceBuffer(biome, 3);
      assert.ok(countOpaque(ter.data) > 1200, `Island terrace for ${biome} too sparse`);
      assert.ok(hasDarkInkPixel(ter.data), `Island terrace for ${biome} must have #151210 ink rim`);
    }
  }

  const f0 = renderIslandFoamBuffer(2, 0);
  const f1 = renderIslandFoamBuffer(2, 1);
  assert.ok(countOpaque(f0.data) > 300 && countOpaque(f1.data) > 300, 'Animated shoreline foam must render');

  const landmarks: IslandLandmarkKind[] = [
    'tradingPost',
    'abandonedMast',
    'tropicalCairn',
    'evergreenTotem',
    'arcticSpire',
    'radioTower',
    'vasagatan',
    'balboa',
    'caravanTown',
    'tangaroa',
    'varunaPoint',
    'temperance',
    'utopia',
  ];
  for (const lm of landmarks) {
    const buf = renderIslandLandmarkBuffer(lm, 0);
    assert.ok(countOpaque(buf.data) > 180, `Landmark ${lm} rendered too few pixels`);
    assert.ok(hasDarkInkPixel(buf.data), `Landmark ${lm} must have dark ink pixel outline`);
  }
});

// Sanity helper reference check
test('Ocean world-to-local inverse consistency check', () => {
  const loc = oceanWorldToLocal(10, -20, 4, -5, 0);
  assert.deepEqual(loc, { lx: 6, lz: -15 });
});
