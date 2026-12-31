import { RaftSimulation } from '../src/shared/simulation.js';
import { tileKey, tileToWorld } from '../src/shared/constants.js';
import type { IslandEntity } from '../src/shared/types.js';

/**
 * Isolated shark subsystem micro-benchmark.
 * Usage: node --expose-gc dist-tests/scripts/bench-shark.js [ticks]
 */
const TICKS = Number(process.argv[2] ?? 2000);
const WARMUP = 300;

function buildWorld(): RaftSimulation {
  const sim = new RaftSimulation('SBEN', 4242, 'hard');
  sim.startGame();
  const base = sim.tiles.get(tileKey(0, 0, 0))!;
  // 7x7 raft (~49 foundation tiles) + 4 nearby islands to stress no-swim evaluation.
  for (let gx = -3; gx <= 3; gx++) {
    for (let gz = -3; gz <= 3; gz++) {
      const key = tileKey(gx, gz, 0);
      if (!sim.tiles.has(key)) {
        const wc = tileToWorld(gx, gz);
        sim.tiles.set(key, {
          ...base,
          gx,
          gz,
          station: gx === 0 && gz === 0 ? 'anchorStationary' : null,
          stationToggle: gx === 0 && gz === 0,
          chestSlots: [],
        });
        void wc;
      }
    }
  }
  const anchor = sim.tiles.get(tileKey(0, 0, 0))!;
  anchor.station = 'anchorStationary';
  anchor.stationToggle = true;
  sim.nav.anchored = true;

  const islands: IslandEntity[] = [
    { id: 'b1', name: 'B1', biome: 'tropicalLarge', wx: 34, wz: 6, radius: 14, seed: 1, hasTradingPost: false, nodes: [], puzzleProgress: 0, completed: false, bossSpawned: false, visited: true },
    { id: 'b2', name: 'B2', biome: 'tropicalLarge', wx: -32, wz: -10, radius: 12, seed: 2, hasTradingPost: false, nodes: [], puzzleProgress: 0, completed: false, bossSpawned: false, visited: true },
    { id: 'b3', name: 'B3', biome: 'tropicalSmall', wx: 4, wz: -30, radius: 9, seed: 3, hasTradingPost: false, nodes: [], puzzleProgress: 0, completed: false, bossSpawned: false, visited: true },
    { id: 'b4', name: 'B4', biome: 'tropicalSmall', wx: 2, wz: 31, radius: 10, seed: 4, hasTradingPost: false, nodes: [], puzzleProgress: 0, completed: false, bossSpawned: false, visited: true },
  ];
  sim.islands = islands;
  sim.extraSharks = [(sim as unknown as { createInitialShark: (n: number, a?: number) => typeof sim.shark }).createInitialShark(4, Math.PI)];

  for (let i = 0; i < 4; i++) {
    const p = sim.addPlayer(`p${i}`, `P${i}`, i);
    p.x = 7.5 + i * 0.7;
    p.z = -7.5 + i * 0.4;
    p.inWater = true;
    p.hp = 100;
    p.invulnTimer = 0;
  }
  sim.shark.x = 11;
  sim.shark.z = -9;
  sim.shark.phase = 'patrol';
  sim.shark.biteCooldown = 0;
  return sim;
}

function stepSharkSubsystem(sim: RaftSimulation, dt: number): void {
  const anySim = sim as unknown as {
    updateSharkSubsystem?: (d: number) => void;
    beginSharkTick?: () => void;
    updateShark: (s: unknown, d: number) => void;
  };
  if (anySim.updateSharkSubsystem) {
    anySim.updateSharkSubsystem(dt);
    return;
  }
  anySim.updateShark(sim.shark, dt);
  for (const es of sim.extraSharks) anySim.updateShark(es, dt);
}

const sim = buildWorld();
const anyGlobal = globalThis as unknown as { gc?: () => void };
for (let i = 0; i < WARMUP; i++) stepSharkSubsystem(sim, 0.05);
anyGlobal.gc?.();
const heapBefore = process.memoryUsage().heapUsed;
const t0 = process.hrtime.bigint();
for (let i = 0; i < TICKS; i++) {
  // Keep players alive in water so chase/bite cycles consistently exercise the hot path.
  for (const p of sim.players.values()) {
    p.hp = 100;
    p.downed = false;
    p.inWater = true;
    p.invulnTimer = 0;
    p.x = 7.5 + Math.sin(i * 0.03) * 1.2;
    p.z = -7.5 + Math.cos(i * 0.03) * 1.2;
  }
  stepSharkSubsystem(sim, 0.05);
}
const t1 = process.hrtime.bigint();
const totalMs = Number(t1 - t0) / 1e6;

// Separate allocation-rate pass: sample heapUsed per tick and accumulate positive deltas.
anyGlobal.gc?.();
let allocBytes = 0;
let gcDrops = 0;
let prevHeap = process.memoryUsage().heapUsed;
for (let i = 0; i < TICKS; i++) {
  for (const p of sim.players.values()) {
    p.hp = 100;
    p.downed = false;
    p.inWater = true;
    p.invulnTimer = 0;
  }
  stepSharkSubsystem(sim, 0.05);
  const h = process.memoryUsage().heapUsed;
  const d = h - prevHeap;
  if (d > 0) allocBytes += d;
  else gcDrops += 1;
  prevHeap = h;
}
void heapBefore;
console.log(
  JSON.stringify(
    {
      ticks: TICKS,
      totalMs: Number(totalMs.toFixed(2)),
      usPerTick: Number(((totalMs * 1000) / TICKS).toFixed(2)),
      sampledAllocBytes: allocBytes,
      sampledBytesPerTick: Number((allocBytes / TICKS).toFixed(2)),
      gcDropSamples: gcDrops,
    },
    null,
    2
  )
);
