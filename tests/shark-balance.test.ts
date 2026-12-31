import test from 'node:test';
import assert from 'node:assert/strict';
import { RaftSimulation } from '../src/shared/simulation.js';
import { SHARK_CONFIG, tileKey, tileToWorld } from '../src/shared/constants.js';
import type { GameEvent, IslandEntity } from '../src/shared/types.js';

function anchorStarterRaft(sim: RaftSimulation): void {
  const t0 = sim.tiles.get(tileKey(0, 0, 0));
  if (t0) {
    t0.station = 'anchorStationary';
    t0.stationToggle = true;
  }
}

function makeDuel(): { sim: RaftSimulation; p: ReturnType<RaftSimulation['addPlayer']> } {
  const sim = new RaftSimulation('SHD0', 42, 'normal');
  sim.resetWorld(true);
  const p = sim.addPlayer('p1', 'Diver', 0);
  sim.phase = 'playing';
  sim.islands = [];
  anchorStarterRaft(sim);
  sim.nav.raftX = 0;
  sim.nav.raftZ = 0;
  sim.nav.raftHeading = 0;
  p.x = 10.5;
  p.z = 0;
  p.inWater = true;
  p.floor = 0;
  p.hp = 100;
  p.maxHp = 100;
  p.invulnTimer = 0;
  sim.shark.x = 13.5;
  sim.shark.z = 0;
  sim.shark.angle = Math.PI;
  sim.shark.phase = 'cooldown';
  sim.shark.biteCooldown = 25;
  sim.shark.playerAggroCooldown = 0;
  sim.shark.targetPlayerId = null;
  sim.shark.targetTileKey = null;
  return { sim, p };
}

function drainEvents(sim: RaftSimulation): GameEvent[] {
  return sim.buildDelta().events ?? [];
}

test('Swimmer near shark dies in about 6-9s via 3 bites while raft bite cadence config is unchanged', () => {
  const { sim, p } = makeDuel();
  const hurtTimes: number[] = [];
  let deathTime: number | null = null;

  for (let i = 0; i < 260; i++) {
    sim.step(0.05);
    for (const ev of drainEvents(sim)) {
      if (ev.kind === 'playerHurt' && ev.text && ev.text.includes('咬')) {
        hurtTimes.push(sim.time);
      }
    }
    if (p.hp <= 0) {
      deathTime = sim.time;
      break;
    }
  }

  assert.equal(hurtTimes.length, 3, `Expected 3 bites to kill 100HP player, got ${hurtTimes.length}`);
  assert.ok(deathTime !== null, 'Unarmored 100HP swimmer must die when staying next to shark');
  assert.ok(
    deathTime >= 6.0 && deathTime <= 9.0,
    `Expected 6-9s time-to-death, got ${deathTime.toFixed(2)}s (bites at ${hurtTimes.map((t) => t.toFixed(2)).join(', ')})`
  );
  for (let i = 1; i < hurtTimes.length; i++) {
    const gap = hurtTimes[i] - hurtTimes[i - 1];
    assert.ok(gap >= 1.5 && gap <= 4.5, `Expected readable bite cadence, got ${gap.toFixed(2)}s`);
  }

  // Strengthened raft bite cadence (12-18s cooldown, 1.65s first telegraph, 40 damage)
  assert.equal(SHARK_CONFIG.BITE_COOLDOWN_MIN, 12);
  assert.equal(SHARK_CONFIG.BITE_COOLDOWN_MAX, 18);
  assert.equal(SHARK_CONFIG.TELEGRAPH_DURATION, 1.65);
  assert.equal(SHARK_CONFIG.BITE_DAMAGE, 40);
  assert.equal(SHARK_CONFIG.ANCHORED_COOLDOWN_RATE, 0.85);
  assert.ok(SHARK_CONFIG.CHEW_TELEGRAPH_DURATION < SHARK_CONFIG.TELEGRAPH_DURATION);
  // Swimmer telegraph stays within the 0.55-0.95s counterplay window
  assert.ok(SHARK_CONFIG.SWIMMER_TELEGRAPH_DURATION >= 0.55);
  assert.ok(SHARK_CONFIG.SWIMMER_TELEGRAPH_DURATION <= 0.95);
});

test('Missed swimmer bite uses a short retry cooldown while landed bites use tuned recovery cadence', () => {
  const { sim, p } = makeDuel();
  // Put shark mid-bite facing away from the far swimmer -> both samples miss.
  p.x = 20;
  p.z = 0;
  p.inWater = true;
  sim.shark.x = 13.5;
  sim.shark.z = 0;
  sim.shark.angle = 0;
  sim.shark.phase = 'bite';
  sim.shark.targetPlayerId = p.id;
  sim.shark.targetTileKey = null;
  sim.shark.biteCooldown = 0;
  sim.shark.playerAggroCooldown = 0;
  sim.shark.biteResolved = false;
  sim.shark.biteSamples = 0;
  sim.shark.biteHit = false;
  sim.shark.biteTimer = SHARK_CONFIG.BITE_ANIM_DURATION;

  let resolvedMiss = false;
  let missPlayerAggroCd = 0;
  let missBiteCd = 0;
  for (let i = 0; i < 30; i++) {
    sim.step(0.05);
    assert.equal(p.hp, 100, 'Missed bite must deal zero damage');
    if (sim.shark.biteResolved && !sim.shark.biteHit) {
      resolvedMiss = true;
      missPlayerAggroCd = sim.shark.playerAggroCooldown ?? 0;
      missBiteCd = sim.shark.biteCooldown;
      break;
    }
  }
  assert.equal(resolvedMiss, true, 'Bite window must eventually settle as a miss');
  assert.ok(
    missPlayerAggroCd <= 1.5,
    `Miss retry player cooldown must be <=1.5s, got ${missPlayerAggroCd.toFixed(2)}`
  );
  assert.ok(
    missBiteCd <= 1.5,
    `Miss retry must not enter full raft cooldown, got ${missBiteCd.toFixed(2)}`
  );
  assert.ok(
    SHARK_CONFIG.PLAYER_BITE_MISS_COOLDOWN_MIN >= 1.0 &&
      SHARK_CONFIG.PLAYER_BITE_MISS_COOLDOWN_MAX <= 1.5,
    'Miss cooldown config must stay in 1.0-1.5s window'
  );

  // Landed bite sets tuned player recovery cooldown within [MIN, MAX].
  const duel = makeDuel();
  duel.p.x = 10.5;
  duel.sim.shark.x = 11.8;
  duel.sim.shark.z = 0;
  duel.sim.shark.angle = Math.PI;
  duel.sim.shark.phase = 'telegraph';
  duel.sim.shark.targetPlayerId = duel.p.id;
  duel.sim.shark.windupProgress = 0.99;
  duel.sim.shark.biteCooldown = 0;
  duel.sim.shark.playerAggroCooldown = 0;
  duel.sim.step(0.05);
  for (let i = 0; i < 6 && duel.p.hp >= 100; i++) duel.sim.step(0.05);
  assert.ok(duel.p.hp < 100, 'Landed bite must deal damage');
  const cd = duel.sim.shark.playerAggroCooldown ?? 0;
  assert.ok(
    cd >= SHARK_CONFIG.PLAYER_BITE_COOLDOWN_MIN - 0.1 &&
      cd <= SHARK_CONFIG.PLAYER_BITE_COOLDOWN_MAX + 0.05,
    `Expected landed bite recovery in [${SHARK_CONFIG.PLAYER_BITE_COOLDOWN_MIN}, ${SHARK_CONFIG.PLAYER_BITE_COOLDOWN_MAX}], got ${cd.toFixed(2)}`
  );
});

test('Latched building attack is never released by a diver; retreat plays out naturally', () => {
  const sim = new RaftSimulation('PRE0', 33, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', 'Swimmer', 0);
  sim.islands = [];
  anchorStarterRaft(sim);
  sim.nav.raftX = 0;
  sim.nav.raftZ = 0;
  sim.nav.raftHeading = 0;
  p.x = 14;
  p.z = 0;
  p.inWater = true;
  p.floor = 0;
  p.invulnTimer = 0;
  const t0 = sim.tiles.get(tileKey(0, 0, 0))!;

  // 1. Latched APPROACH -> nearby diver must NOT release the building target
  sim.shark.x = 11;
  sim.shark.z = 0;
  sim.shark.phase = 'approach';
  sim.shark.targetPlayerId = null;
  sim.shark.targetTileKey = tileKey(0, 0, 0);
  sim.shark.biteCooldown = 30;
  sim.shark.playerAggroCooldown = 5;
  sim.step(0.05);
  assert.equal(sim.shark.phase, 'approach');
  assert.equal(sim.shark.targetPlayerId, null, 'Latched approach must ignore nearby swimmer');
  assert.equal(sim.shark.targetTileKey, tileKey(0, 0, 0), 'Latched target tile must be kept');

  // 2. Latched TELEGRAPH -> nearby diver must NOT release the windup
  sim.shark.phase = 'telegraph';
  sim.shark.targetPlayerId = null;
  sim.shark.targetTileKey = tileKey(0, 0, 0);
  sim.shark.windupProgress = 0.7;
  sim.shark.staggerHits = 0;
  sim.shark.biteCooldown = 30;
  sim.shark.x = 11;
  sim.shark.z = 0;
  sim.step(0.05);
  assert.equal(sim.shark.phase, 'telegraph');
  assert.equal(sim.shark.targetPlayerId, null, 'Latched telegraph must ignore nearby swimmer');
  assert.equal(sim.shark.targetTileKey, tileKey(0, 0, 0));

  // 3. Latched BITE -> settles raft damage even with diver present
  sim.shark.phase = 'bite';
  sim.shark.targetPlayerId = null;
  sim.shark.targetTileKey = tileKey(0, 0, 0);
  sim.shark.biteResolved = false;
  sim.shark.biteTimer = SHARK_CONFIG.BITE_ANIM_DURATION;
  sim.shark.x = 11;
  sim.shark.z = 0;
  sim.step(0.05);
  assert.equal(sim.shark.targetPlayerId, null, 'Latched bite must not switch to nearby swimmer');
  assert.equal(
    t0.hp,
    t0.maxHp - SHARK_CONFIG.BITE_DAMAGE,
    'Latched raft bite must settle full damage despite diver'
  );

  // 3b. Latched shark keeps gnawing the SAME tile to destruction while diver lingers nearby
  sim.shark.phase = 'telegraph';
  sim.shark.targetPlayerId = null;
  sim.shark.targetTileKey = tileKey(0, 0, 0);
  sim.shark.windupProgress = 0;
  sim.shark.staggerHits = 0;
  sim.shark.chewLatched = true;
  sim.shark.x = 11;
  sim.shark.z = 0;
  p.x = 14;
  p.z = 0;
  p.inWater = true;
  p.invulnTimer = 0;
  let destroyedWhileDiverNear = false;
  for (let i = 0; i < 240; i++) {
    sim.step(0.05);
    assert.equal(sim.shark.targetPlayerId, null, 'Latched gnaw must never retarget nearby diver');
    if (!sim.tiles.has(tileKey(0, 0, 0))) {
      destroyedWhileDiverNear = true;
      break;
    }
  }
  assert.equal(destroyedWhileDiverNear, true, 'Latched shark must gnaw target tile to destruction');
  assert.equal(p.hp, 100, 'Diver must not be bitten while shark is latched onto a building');

  // 4. RETREAT must finish naturally without mid-retreat retargeting
  sim.shark.phase = 'retreat';
  sim.shark.phaseTimer = 0.4;
  sim.shark.retreatDirX = 1;
  sim.shark.retreatDirZ = 0;
  sim.shark.targetPlayerId = null;
  sim.shark.targetTileKey = null;
  sim.shark.x = 11;
  sim.shark.z = 0;
  p.x = 12.5;
  p.z = 0;
  sim.step(0.05);
  assert.equal(sim.shark.phase, 'retreat', 'Retreat must not be interrupted mid-way');
  assert.equal(sim.shark.targetPlayerId, null);

  let exitedRetreat = false;
  for (let i = 0; i < 20; i++) {
    sim.step(0.05);
    if (sim.shark.phase !== 'retreat') {
      exitedRetreat = true;
      break;
    }
  }
  assert.equal(exitedRetreat, true, 'Retreat must eventually end');
  p.x = sim.shark.x + 2.0;
  p.z = sim.shark.z;
  p.inWater = true;
  p.invulnTimer = 0;
  sim.step(0.05);
  assert.equal(sim.shark.targetPlayerId, p.id, 'Close swimmer must re-aggro after retreat finishes');
});

test('Spear hits during swimmer telegraph interrupt shark, force retreat and full player recovery cooldown', () => {
  const { sim, p } = makeDuel();
  p.inventory[0] = { itemId: 'spearMetal', qty: 1, durability: 60, maxDurability: 60 };
  p.selectedHotbar = 0;
  p.hp = 100;
  sim.shark.x = 13.5;
  sim.shark.z = 0;
  sim.shark.phase = 'telegraph';
  sim.shark.targetPlayerId = p.id;
  sim.shark.targetTileKey = null;
  sim.shark.windupProgress = 0.35;
  sim.shark.staggerHits = 0;
  sim.shark.biteCooldown = 0;
  sim.shark.playerAggroCooldown = 0;

  for (let i = 0; i < SHARK_CONFIG.INTERRUPT_HITS_BASE; i++) {
    sim.handleAction('p1', { type: 'action', action: 'primary', aimX: sim.shark.x, aimZ: sim.shark.z });
    p.spearCooldown = 0;
  }
  assert.equal(sim.shark.phase, 'retreat', 'Enough spear hits must interrupt swimmer telegraph');
  assert.equal(sim.shark.targetPlayerId, null);
  assert.equal(p.hp, 100, 'Interrupted telegraph must deal zero damage');
  assert.ok(
    (sim.shark.playerAggroCooldown ?? 0) >= SHARK_CONFIG.PLAYER_BITE_COOLDOWN_MIN - 0.05,
    'Interrupt must apply full swimmer recovery cooldown'
  );
});

test('Shallow shoreline swimmer is reachable and bitten; enclosed shallow pocket is classified safe with visible hint', () => {
  // 1. Large island shoreline: player stands in shallow water just outside dry core.
  const sim = new RaftSimulation('SHAL', 7, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', 'Shore', 0);
  sim.phase = 'playing';
  anchorStarterRaft(sim);
  sim.nav.raftX = 0;
  sim.nav.raftZ = 0;
  sim.nav.raftHeading = 0;
  const R = 24;
  const core = R * 0.96;
  const shoreIsland: IslandEntity = {
    id: 'big_shore',
    name: '大岛',
    biome: 'tropicalLarge',
    wx: 0,
    wz: -40,
    radius: R,
    seed: 1,
    hasTradingPost: false,
    nodes: [],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: true,
  };
  sim.islands = [shoreIsland];
  p.x = 0;
  p.z = -40 + core + 0.6;
  p.inWater = true;
  p.floor = 0;
  p.hp = 100;
  p.invulnTimer = 0;
  sim.shark.x = 0;
  sim.shark.z = -14.0;
  sim.shark.phase = 'cooldown';
  sim.shark.biteCooldown = 0;
  sim.shark.playerAggroCooldown = 0;
  sim.shark.targetPlayerId = null;

  let shoreHit = false;
  let sawTelegraph = false;
  const shorePhase = (): string => sim.shark.phase;
  for (let i = 0; i < 200; i++) {
    sim.step(0.05);
    drainEvents(sim);
    if (shorePhase() === 'telegraph' && sim.shark.targetPlayerId === p.id) sawTelegraph = true;
    if (p.hp < 100) {
      shoreHit = true;
      break;
    }
  }
  assert.ok(sawTelegraph || shoreHit, 'Shallow shoreline swimmer must be reachable and bitten');
  assert.equal(shoreHit, true, 'Shallow shoreline swimmer should receive a real bite, not infinite whiffed telegraphs');

  // 2. Enclosed lens pocket between two large islands -> explicitly safe with visible hint, no telegraph loop.
  const sim2 = new RaftSimulation('SAFE', 8, 'normal');
  sim2.startGame();
  const p2 = sim2.addPlayer('p2', 'Pocket', 0);
  sim2.phase = 'playing';
  anchorStarterRaft(sim2);
  sim2.nav.raftX = 0;
  sim2.nav.raftZ = 0;
  sim2.nav.raftHeading = 0;
  const R2 = 20;
  const sep = 19.3;
  sim2.islands = [
    {
      id: 'pocket_a',
      name: 'A',
      biome: 'tropicalLarge',
      wx: 20,
      wz: sep,
      radius: R2,
      seed: 1,
      hasTradingPost: false,
      nodes: [],
      puzzleProgress: 0,
      completed: false,
      bossSpawned: false,
      visited: true,
    },
    {
      id: 'pocket_b',
      name: 'B',
      biome: 'tropicalLarge',
      wx: 20,
      wz: -sep,
      radius: R2,
      seed: 2,
      hasTradingPost: false,
      nodes: [],
      puzzleProgress: 0,
      completed: false,
      bossSpawned: false,
      visited: true,
    },
  ];
  p2.x = 20;
  p2.z = 0;
  p2.inWater = true;
  p2.floor = 0;
  p2.hp = 100;
  p2.invulnTimer = 0;
  sim2.shark.x = 25;
  sim2.shark.z = 0;
  sim2.shark.phase = 'patrol';
  sim2.shark.biteCooldown = 0;
  sim2.shark.playerAggroCooldown = 0;

  let safeHint = false;
  let targetTelegraphs = 0;
  const pocketPhase = (): string => sim2.shark.phase;
  for (let i = 0; i < 120; i++) {
    sim2.step(0.05);
    for (const ev of drainEvents(sim2)) {
      if (ev.text && ev.text.includes('浅滩安全区')) safeHint = true;
    }
    if (pocketPhase() === 'telegraph' && sim2.shark.targetPlayerId === p2.id) targetTelegraphs++;
  }
  assert.equal(safeHint, true, 'Geometrically unreachable shallow pocket must emit a visible safe-zone hint');
  assert.equal(targetTelegraphs, 0, 'Unreachable pocket must not enter implicit endless telegraph whiff loop');
  assert.equal(p2.hp, 100);
  assert.notEqual(sim2.shark.targetPlayerId, p2.id);
});

test('Shark subsystem per-tick cost stays bounded with no per-tick array/object churn (2000-tick audit)', () => {
  const sim = new RaftSimulation('SBEN', 4242, 'hard');
  sim.startGame();
  const base = sim.tiles.get(tileKey(0, 0, 0))!;
  for (let gx = -3; gx <= 3; gx++) {
    for (let gz = -3; gz <= 3; gz++) {
      const key = tileKey(gx, gz, 0);
      if (!sim.tiles.has(key)) {
        sim.tiles.set(key, {
          ...base,
          gx,
          gz,
          station: null,
          chestSlots: [],
        });
      }
    }
  }
  anchorStarterRaft(sim);
  sim.nav.anchored = true;
  sim.islands = [
    {
      id: 'perf_a',
      name: 'PerfA',
      biome: 'tropicalLarge',
      wx: 34,
      wz: 6,
      radius: 14,
      seed: 1,
      hasTradingPost: false,
      nodes: [],
      puzzleProgress: 0,
      completed: false,
      bossSpawned: false,
      visited: true,
    },
    {
      id: 'perf_b',
      name: 'PerfB',
      biome: 'tropicalLarge',
      wx: -32,
      wz: -10,
      radius: 12,
      seed: 2,
      hasTradingPost: false,
      nodes: [],
      puzzleProgress: 0,
      completed: false,
      bossSpawned: false,
      visited: true,
    },
  ];
  const creator = sim as unknown as { createInitialShark: (n: number, a?: number) => typeof sim.shark };
  sim.extraSharks = [creator.createInitialShark(4, Math.PI)];
  for (let i = 0; i < 4; i++) {
    const pl = sim.addPlayer(`p${i}`, `P${i}`, i);
    pl.x = 7.5 + i * 0.7;
    pl.z = -7.5 + i * 0.4;
    pl.inWater = true;
    pl.hp = 100;
    pl.invulnTimer = 0;
  }
  sim.shark.x = 11;
  sim.shark.z = -9;
  sim.shark.phase = 'patrol';
  sim.shark.biteCooldown = 0;

  const sub = sim as unknown as { updateSharkSubsystem: (dt: number) => void };
  const TICKS = 400;
  const runTick = (i: number): void => {
    for (const pl of sim.players.values()) {
      pl.hp = 100;
      pl.downed = false;
      pl.inWater = true;
      pl.invulnTimer = 0;
      pl.x = 7.5 + Math.sin(i * 0.03) * 1.2;
      pl.z = -7.5 + Math.cos(i * 0.03) * 1.2;
    }
    sub.updateSharkSubsystem(0.05);
  };
  for (let i = 0; i < 200; i++) runTick(i);

  const t0 = process.hrtime.bigint();
  for (let i = 0; i < TICKS; i++) runTick(i);
  const t1 = process.hrtime.bigint();
  const avgMs = Number(t1 - t0) / 1e6 / TICKS;
  assert.ok(avgMs < 3.0, `Shark subsystem too slow: ${avgMs.toFixed(3)}ms/tick`);

  // Sampled steady-state allocation must stay far below the pre-optimization ~0.85MB/tick.
  const g = globalThis as unknown as { gc?: () => void };
  g.gc?.();
  let prevHeap = process.memoryUsage().heapUsed;
  let allocBytes = 0;
  for (let i = 0; i < TICKS; i++) {
    runTick(i);
    const h = process.memoryUsage().heapUsed;
    const d = h - prevHeap;
    if (d > 0) allocBytes += d;
    prevHeap = h;
  }
  const bytesPerTick = allocBytes / TICKS;
  assert.ok(
    bytesPerTick < 200 * 1024,
    `Shark subsystem steady-state allocation too high: ${bytesPerTick.toFixed(0)} bytes/tick`
  );
});

test('Shark only targets non-bridge raft edge tiles so destruction never disconnects the raft', () => {
  const sim = new RaftSimulation('EDGE', 1234, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', 'Edge', 0);
  sim.phase = 'playing';
  sim.islands = [];
  sim.nav.raftX = 0;
  sim.nav.raftZ = 0;
  sim.nav.raftHeading = 0;

  // Build a 1-wide 5-tile strip raft (gx -2..2, gz 0). Middle tiles are exposed AND are
  // articulation points: destroying any of them would split the raft into two rigid pieces.
  const base = sim.tiles.get(tileKey(0, 0, 0))!;
  sim.tiles.clear();
  for (let gx = -2; gx <= 2; gx++) {
    sim.tiles.set(tileKey(gx, 0, 0), {
      ...base,
      gx,
      gz: 0,
      station: gx === 0 ? 'anchorStationary' : null,
      stationToggle: gx === 0 ? true : false,
      chestSlots: [],
    });
  }
  (sim as unknown as { tilesVersion: number }).tilesVersion += 1;

  const internals = sim as unknown as { getExposedEdgeTiles: () => Array<{ gx: number; gz: number }> };
  const targets = internals.getExposedEdgeTiles().map((t) => `${t.gx},${t.gz}`).sort();
  assert.deepEqual(
    targets,
    ['-2,0', '2,0'],
    `Only strip endpoints are safely destructible edges, got ${targets.join(' | ')}`
  );

  // Even if a shark was already latched onto a middle bridge tile, it must abort instead of
  // damaging it (e.g. topology changed after latching via building).
  p.x = tileToWorld(0, 0).x;
  p.z = tileToWorld(0, 0).z;
  sim.shark.phase = 'telegraph';
  sim.shark.targetPlayerId = null;
  sim.shark.targetTileKey = tileKey(0, 0, 0);
  sim.shark.windupProgress = 0.5;
  sim.shark.staggerHits = 0;
  sim.shark.biteCooldown = 0;
  sim.shark.x = 3.5;
  sim.shark.z = 0;
  const mid = sim.tiles.get(tileKey(0, 0, 0))!;
  sim.step(0.05);
  assert.equal(sim.shark.targetTileKey, null, 'Latched middle bridge tile must be released');
  assert.equal(mid.hp, mid.maxHp, 'Middle bridge tile must take zero damage');
  assert.equal(sim.tiles.size, 5, 'Raft must remain fully connected');
});
