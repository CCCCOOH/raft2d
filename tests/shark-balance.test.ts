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

test('Swimmer near shark dies via 4 bites (Raft 30 dmg each) and Raft config matches wiki', () => {
  const { sim, p } = makeDuel();
  const hurtTimes: number[] = [];
  let deathTime: number | null = null;

  for (let i = 0; i < 420; i++) {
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

  assert.equal(hurtTimes.length, 4, `Expected 4 bites (30 dmg) to kill 100HP player on Normal, got ${hurtTimes.length}`);
  assert.ok(deathTime !== null, 'Unarmored 100HP swimmer must die when staying next to shark');
  for (let i = 1; i < hurtTimes.length; i++) {
    const gap = hurtTimes[i] - hurtTimes[i - 1];
    assert.ok(gap >= 1.5 && gap <= 5.5, `Expected readable bite cadence, got ${gap.toFixed(2)}s`);
  }

  // Exact official Raft Bruce stats
  assert.equal(SHARK_CONFIG.getMaxHp(1), 150);
  assert.equal(SHARK_CONFIG.PATROL_INITIAL_MIN, 240);
  assert.equal(SHARK_CONFIG.PATROL_INITIAL_MAX, 300);
  assert.equal(SHARK_CONFIG.BITE_COOLDOWN_MIN, 280);
  assert.equal(SHARK_CONFIG.BITE_COOLDOWN_MAX, 320);
  assert.equal(SHARK_CONFIG.TELEGRAPH_DURATION, 1.5);
  assert.equal(SHARK_CONFIG.CHEW_TELEGRAPH_DURATION, 2.5);
  assert.equal(SHARK_CONFIG.BITE_DAMAGE, 20);
  assert.equal(SHARK_CONFIG.PLAYER_BITE_DAMAGE, 30);
  assert.equal(SHARK_CONFIG.INTERRUPT_DAMAGE, 15);
  assert.equal(SHARK_CONFIG.RESPAWN_MIN, 180);
  assert.equal(SHARK_CONFIG.RESPAWN_MAX, 180);
  assert.equal(SHARK_CONFIG.ANCHORED_COOLDOWN_RATE, 0.5);
  // Swimmer telegraph & cooldown stay responsive
  assert.equal(SHARK_CONFIG.PLAYER_BITE_COOLDOWN_MIN, 1.8);
  assert.equal(SHARK_CONFIG.PLAYER_BITE_COOLDOWN_MAX, 2.4);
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

test('Raft chew stays latched until broken or chased off by 15 spear dmg; Hard mode uses 2min cooldown', () => {
  const sim = new RaftSimulation('PRE0', 33, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', 'Swimmer', 0);
  sim.islands = [];
  anchorStarterRaft(sim);
  sim.nav.raftX = 0;
  sim.nav.raftZ = 0;
  sim.nav.raftHeading = 0;
  p.x = 18;
  p.z = 0;
  p.inWater = true;
  p.floor = 0;
  p.invulnTimer = 0;
  const t0 = sim.tiles.get(tileKey(0, 0, 0))!;

  // 1. Raft bite deals 20 dmg and stays latched (chewLatched -> telegraph) for next chew tick
  sim.shark.phase = 'bite';
  sim.shark.targetPlayerId = null;
  sim.shark.targetTileKey = tileKey(0, 0, 0);
  sim.shark.biteResolved = false;
  sim.shark.biteTimer = SHARK_CONFIG.BITE_ANIM_DURATION;
  sim.shark.x = 11;
  sim.shark.z = 0;
  sim.step(0.05);
  assert.equal(t0.hp, t0.maxHp - SHARK_CONFIG.BITE_DAMAGE, 'Each chew bite deals 20 dmg');
  for (let i = 0; i < 15; i++) sim.step(0.05);
  assert.equal(sim.shark.phase, 'telegraph', 'Bruce stays latched chewing until tile breaks or chased off');
  assert.equal(sim.shark.chewLatched, true);
  assert.equal(sim.shark.targetTileKey, tileKey(0, 0, 0));

  // 2. Hard mode uses 0.4x cooldown (~112-128s) and caps single chew bite at 20 dmg
  const hardSim = new RaftSimulation('HRD1', 34, 'hard');
  hardSim.startGame();
  hardSim.addPlayer('p1', 'Hard', 0);
  hardSim.islands = [];
  const ht0 = hardSim.tiles.get(tileKey(0, 0, 0))!;
  hardSim.shark.phase = 'bite';
  hardSim.shark.targetPlayerId = null;
  hardSim.shark.targetTileKey = tileKey(0, 0, 0);
  hardSim.shark.biteResolved = false;
  hardSim.shark.biteTimer = SHARK_CONFIG.BITE_ANIM_DURATION;
  hardSim.shark.x = 11;
  hardSim.shark.z = 0;
  hardSim.step(0.05);
  assert.equal(ht0.hp, ht0.maxHp - SHARK_CONFIG.BITE_DAMAGE, 'Hard mode chew bite capped at 20 dmg per tick');
  // Chase Bruce off on Hard with Wood Spear (3 hits x 5 = 15 dmg)
  const hp1 = hardSim.players.get('p1')!;
  hp1.x = hardSim.shark.x - 1.5;
  hp1.z = hardSim.shark.z;
  hp1.inventory[0] = { itemId: 'spearWood', qty: 1, durability: 20, maxDurability: 20 };
  hp1.selectedHotbar = 0;
  for (let k = 0; k < 3; k++) {
    hardSim.handleAction('p1', { type: 'action', action: 'primary', aimX: hardSim.shark.x, aimZ: hardSim.shark.z });
    hp1.spearCooldown = 0;
  }
  assert.equal(hardSim.shark.phase, 'retreat', '3 wooden spear hits chase Bruce off on Hard');
  assert.ok(
    hardSim.shark.biteCooldown >= SHARK_CONFIG.BITE_COOLDOWN_MIN * 0.4 - 1 &&
      hardSim.shark.biteCooldown <= SHARK_CONFIG.BITE_COOLDOWN_MAX * 0.4 + 1,
    `Hard cooldown should be ~2min (112-128s), got ${hardSim.shark.biteCooldown.toFixed(1)}s`
  );

  // 3. Long raft biteCooldown (295s) must NOT block aggro on a swimmer 18m away
  sim.shark.phase = 'cooldown';
  sim.shark.biteCooldown = 295;
  sim.shark.playerAggroCooldown = 0;
  sim.shark.targetPlayerId = null;
  sim.shark.targetTileKey = null;
  sim.shark.x = 0;
  sim.shark.z = -5;
  p.x = 18;
  p.z = 0;
  p.inWater = true;
  p.invulnTimer = 0;
  sim.step(0.05);
  assert.equal(
    sim.shark.targetPlayerId,
    p.id,
    'Swimmer aggro must stay active even during the 5-min raft bite cooldown'
  );
  assert.equal(sim.shark.phase, 'approach');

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

test('Shark only damages the last remaining plank to broken (hp=0), then only patrols and attacks players', () => {
  const sim = new RaftSimulation('LAST', 999, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', 'Solo', 0);
  sim.phase = 'playing';
  sim.islands = [];
  sim.nav.raftX = 0;
  sim.nav.raftZ = 0;
  sim.nav.raftHeading = 0;

  // Reduce starter raft to a single unarmored 1F plank.
  const onlyKey = tileKey(0, 0, 0);
  const onlyTile = sim.tiles.get(onlyKey)!;
  onlyTile.armored = false;
  onlyTile.hp = onlyTile.maxHp;
  onlyTile.station = 'anchorStationary';
  onlyTile.stationToggle = true;
  sim.tiles.clear();
  sim.tiles.set(onlyKey, onlyTile);
  (sim as unknown as { tilesVersion: number }).tilesVersion += 1;

  // Place player safely on the single plank.
  const wc = tileToWorld(0, 0);
  p.x = wc.x;
  p.z = wc.z;
  p.inWater = false;
  p.floor = 0;
  p.hp = 100;
  p.invulnTimer = 0;

  // Put shark nearby with zero cooldown so it attacks the single plank.
  sim.shark.x = 5;
  sim.shark.z = 0;
  sim.shark.phase = 'patrol';
  sim.shark.biteCooldown = 0;
  sim.shark.playerAggroCooldown = 0;
  sim.shark.targetPlayerId = null;
  sim.shark.targetTileKey = null;

  let sawBrokenEvent = false;
  sim.shark.x = 5;
  sim.shark.z = 0;
  sim.shark.phase = 'patrol';
  sim.shark.biteCooldown = 0;
  sim.shark.playerAggroCooldown = 0;
  sim.shark.targetPlayerId = null;
  sim.shark.targetTileKey = null;
  const getCurPhase = (): string => sim.shark.phase;
  // Uninterrupted continuous chew (5 bites x 20 dmg = 100 HP) damages last plank to broken (hp=0) and retreats.
  for (let j = 0; j < 400; j++) {
    sim.step(0.05);
    for (const ev of drainEvents(sim)) {
      if (ev.kind === 'break' && ev.text?.includes('咬坏')) sawBrokenEvent = true;
    }
    if (getCurPhase() === 'retreat') break;
  }

  assert.equal(sim.tiles.size, 1, 'Last remaining plank must NOT be deleted');
  assert.ok(sim.tiles.has(onlyKey), 'Last remaining plank tile key must persist');
  assert.equal(onlyTile.hp, 0, 'Last remaining plank should be clamped to hp = 0');
  assert.equal(sawBrokenEvent, true, 'Expected break event announcing the last plank was damaged');
  assert.equal(sim.shark.targetTileKey, null, 'Shark must release latch once last plank is broken');

  const internals = sim as unknown as { getExposedEdgeTiles: () => Array<{ gx: number; gz: number }> };
  assert.equal(internals.getExposedEdgeTiles().length, 0, 'Broken last plank must not be targetable');

  // After retreat finishes, shark stays in patrol and never targets the last plank again (even at cd=0).
  sim.shark.biteCooldown = 0;
  for (let i = 0; i < 400; i++) {
    sim.step(0.05);
    assert.equal(sim.shark.targetTileKey, null, 'Shark must never re-target the broken last plank');
    assert.ok(
      sim.shark.phase === 'patrol' || sim.shark.phase === 'retreat',
      `Expected patrol/retreat when last plank is broken, got ${sim.shark.phase}`
    );
  }
  assert.equal(sim.tiles.size, 1);
  assert.equal(onlyTile.hp, 0);

  // Even a forced latch on the broken last plank must abort immediately without damage.
  sim.shark.phase = 'telegraph';
  sim.shark.targetTileKey = onlyKey;
  sim.shark.targetPlayerId = null;
  sim.shark.windupProgress = 0.5;
  sim.step(0.05);
  assert.equal(sim.shark.targetTileKey, null, 'Forced latch on broken last plank must abort');

  // Wait in patrol with player stepping into water (~18m away, beyond high-priority close dist 14m):
  // shark should still immediately aggro and attack the swimmer.
  sim.shark.phase = 'cooldown';
  sim.shark.biteCooldown = 16;
  sim.shark.playerAggroCooldown = 0;
  sim.shark.x = 0;
  sim.shark.z = -5;
  p.x = 18;
  p.z = 0;
  p.inWater = true;
  sim.step(0.05);
  assert.equal(sim.shark.targetPlayerId, p.id, 'Shark must chase swimmer in water while last plank is broken');
  assert.equal(sim.shark.phase, 'approach');

  // Repairing the broken last plank uses official Raft cost: 1 Plank per +50% HP (0 -> 50 -> 100).
  p.x = wc.x;
  p.z = wc.z;
  p.inWater = false;
  sim.shark.targetPlayerId = null;
  sim.shark.phase = 'patrol';
  sim.shark.biteCooldown = 20;
  p.inventory[2] = { itemId: 'wood', qty: 10 };
  const repairFn = (sim as unknown as {
    tryBuildOrRepair: (pl: typeof p, gx: number, gz: number, mode: string) => void;
  }).tryBuildOrRepair.bind(sim);
  repairFn(p, 0, 0, 'tile');
  assert.equal(onlyTile.hp, 50, '1 Plank must repair +50% durability (50 HP)');
  assert.equal(internals.getExposedEdgeTiles().length, 1, 'Partially repaired last plank becomes targetable again');
  repairFn(p, 0, 0, 'tile');
  assert.equal(onlyTile.hp, onlyTile.maxHp, '2 Planks must fully repair broken plank from 0 to 100 HP');
});

test('Spear reliably chases Bruce off during approach/telegraph/bite with exact Raft hit counts', () => {
  const cases: Array<{
    itemId: 'spearWood' | 'spearMetal' | 'spearTitanium' | 'machete';
    hitsNeeded: number;
    phase: 'approach' | 'telegraph' | 'bite';
  }> = [
    { itemId: 'spearWood', hitsNeeded: 3, phase: 'approach' },
    { itemId: 'spearMetal', hitsNeeded: 2, phase: 'telegraph' },
    { itemId: 'spearTitanium', hitsNeeded: 1, phase: 'bite' },
    { itemId: 'machete', hitsNeeded: 1, phase: 'bite' },
  ];

  for (const c of cases) {
    const sim = new RaftSimulation('SPRC', 101, 'normal');
    sim.startGame();
    const p = sim.addPlayer('p1', 'Spearer', 0);
    sim.islands = [];
    const t0 = sim.tiles.get(tileKey(0, 0, 0))!;
    const wc = tileToWorld(0, 0);
    p.x = wc.x;
    p.z = wc.z;
    p.inventory[0] = { itemId: c.itemId, qty: 1, durability: 20, maxDurability: 20 };
    p.selectedHotbar = 0;

    sim.shark.phase = c.phase;
    sim.shark.targetTileKey = tileKey(0, 0, 0);
    sim.shark.targetPlayerId = null;
    sim.shark.x = wc.x + 1.8;
    sim.shark.z = wc.z;
    sim.shark.staggerHits = 0;
    sim.shark.biteTimer = 0.42;
    sim.shark.biteResolved = true;

    for (let h = 1; h <= c.hitsNeeded; h++) {
      p.spearCooldown = 0;
      sim.handleAction('p1', { type: 'action', action: 'primary', aimX: sim.shark.x, aimZ: sim.shark.z });
      if (h < c.hitsNeeded) {
        assert.equal(sim.shark.phase, c.phase, `${c.itemId} hit ${h}/${c.hitsNeeded} must not yet chase off`);
      } else {
        assert.equal(sim.shark.phase, 'retreat', `${c.itemId} hit ${h}/${c.hitsNeeded} must chase Bruce off`);
        assert.equal(sim.shark.targetTileKey, null);
        assert.equal(sim.shark.chewLatched, false);
        assert.equal(t0.hp, t0.maxHp, 'Chased-off tile stays intact');
      }
    }
  }
});

test('Raft-aligned building interactions: multi-food grill (cap 3), engine refuel without stop, demolish cleanup & battery eject', () => {
  const sim = new RaftSimulation('BLDI', 202, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', 'Builder', 0);
  p.inventory.fill(null);

  // 1. Advanced Grill holds 3 fish -> cooks into 3 cookedFish (1:1, no duplication)
  const grillTile = sim.tiles.get(tileKey(0, 0, 0))!;
  grillTile.station = 'grillAdv';
  const gwc = tileToWorld(0, 0);
  p.x = gwc.x;
  p.z = gwc.z;
  p.inventory[0] = { itemId: 'rawSalmon', qty: 3 };
  p.inventory[1] = { itemId: 'wood', qty: 2 };
  p.selectedHotbar = 0;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(grillTile.stationCount, 3, 'Advanced grill accepts 3 items (Raft 1:1)');
  assert.equal(grillTile.stationRecipe, 'cookedFish');
  for (let i = 0; i < 140; i++) sim.step(0.05);
  assert.equal(grillTile.stationState, 'ready');
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(p.inventory.find((s) => s?.itemId === 'cookedFish')?.qty, 3);

  // 2. Engine refuel while holding biofuel adds fuel without stopping a running engine
  const engTile = sim.tiles.get(tileKey(-1, 0, 0))!;
  engTile.station = 'engine';
  engTile.stationToggle = true;
  engTile.stationFuel = 20;
  const ewc = tileToWorld(-1, 0);
  p.x = ewc.x;
  p.z = ewc.z;
  p.inventory[0] = { itemId: 'biofuel', qty: 1 };
  p.selectedHotbar = 0;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(engTile.stationToggle, true, 'Holding fuel must refuel without stopping running engine');
  assert.equal(engTile.stationFuel, 80);

  // 3. Demolishing a powered station ejects battery & resets stale station fields; armored tile refunds armor
  const recTile = sim.tiles.get(tileKey(0, -1, 0))!;
  recTile.station = 'recycler';
  recTile.stationLabel = 'batterySimple';
  recTile.stationBattery = 64;
  recTile.stationState = 'working';
  recTile.armored = true;
  const verBefore = (sim as unknown as { tilesVersion: number }).tilesVersion;
  sim.handleAction('p1', { type: 'action', action: 'demolish', gx: 0, gz: -1, floor: 0 });
  assert.equal(recTile.station, null);
  assert.equal(recTile.stationLabel, '');
  assert.equal(recTile.stationState, 'idle');
  assert.ok(
    (sim as unknown as { tilesVersion: number }).tilesVersion > verBefore,
    'Demolishing station must bump tilesVersion'
  );
  const ejected = p.inventory.find((s) => s?.itemId === 'batterySimple');
  assert.ok(ejected && ejected.charge === 64, 'Demolishing powered station must eject battery with charge');
});
