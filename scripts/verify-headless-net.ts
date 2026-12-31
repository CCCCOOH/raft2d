import {
  DT_FIXED,
  oceanWorldToLocal,
  tileKey,
} from '../src/shared/constants.js';
import { RaftSimulation } from '../src/shared/simulation.js';
import {
  BIRD_STUCK_WINDOW_SEC,
} from '../src/shared/systems/birds.js';
import {
  getIslandSolidObstacles,
} from '../src/shared/systems/collision.js';
import type { ActiveTransientHintInfo } from '../src/shared/diagnostics/invariants.js';
import type { ClientInput, GameSnapshot, SurfaceZone } from '../src/shared/types.js';
import { LocalPlayerPredictor } from '../src/client/prediction.js';
import { NetTelemetryRecorder } from '../src/client/telemetry.js';

interface DelayedPacket<T> {
  deliverMs: number;
  payload: T;
}

/**
 * Headless 80~150ms RTT + Jitter + Packet Loss Multiplayer Regression Script.
 * Verifies:
 *  1. Drifting raft WASD movement & sharp stops (zero consecutive backward jumps, zero hard pullbacks)
 *  2. Swimming & boarding Radio Tower island (raft <-> island coord switch, obstacle slide, zero raft-drift leakage)
 *  3. Dive / water / land transient hint lifecycle (1.5s TTL, instant clear on terrain switch / leaving water)
 *  4. Island & raft Seagull / Screecher AI + adversarial 1.5s Stuck Timer recovery (zero lingering AI stuck alerts)
 */
function runHeadlessRegression(): void {
  const sim = new RaftSimulation('HNET', 9021, 'normal');
  sim.startGame();

  // Widen raft slightly to 4x4 so player can freely walk N/S/E/W before swimming off to Radio Tower
  const baseTile = sim.tiles.get(tileKey(0, 0, 0))!;
  for (let gx = -2; gx <= 1; gx++) {
    for (let gz = -2; gz <= 1; gz++) {
      if (!sim.tiles.has(tileKey(gx, gz, 0))) {
        sim.tiles.set(tileKey(gx, gz, 0), { ...baseTile, gx, gz, station: null });
      }
    }
  }
  // Add a crop plot so a raft-raiding seagull is also exercised alongside the Radio Tower seagull
  const cropTile = sim.tiles.get(tileKey(-2, 1, 0))!;
  cropTile.station = 'plotSmall';
  cropTile.crop = {
    seedId: 'seedPotato',
    cropId: 'potato',
    growth: 0.5,
    water: 0.8,
    isTree: false,
    isFlower: false,
    peckedByGull: false,
  };

  const p = sim.addPlayer('p1', '回归测试员', 0);
  p.x = 0;
  p.z = 0;
  sim.debugFlags.godMode = true;
  sim.debugFlags.lockVitals = true;

  // Position raft ~6m south of Radio Tower shore, unanchored so raft drifts gently while testing!
  const radioTower = sim.islands.find((i) => i.storyId === 'radioTower')!;
  if (!radioTower) throw new Error('Missing radioTower story island');
  sim.nav.raftHeading = 0;
  sim.nav.anchored = false;
  sim.nav.raftX = radioTower.wx;
  sim.nav.raftZ = radioTower.wz + radioTower.radius + 7.5;
  sim.nav.windAngle = Math.PI * 0.15; // East-southeast drift so raft slides away from island
  sim.nav.windSpeed = 1.8;

  // Also spawn a screecher near Radio Tower to validate both flying bird types
  sim.step(DT_FIXED);
  sim.enemies.push({
    id: 9901,
    kind: 'screecher',
    islandId: radioTower.id,
    x: 0,
    z: -(radioTower.radius + 6),
    wx: radioTower.wx + radioTower.radius + 4,
    wz: radioTower.wz,
    birdState: 'cruise',
    orbitAngle: 0.2,
    hp: 12,
    maxHp: 12,
    phase: 'patrol',
    timer: 3,
    facingX: 1,
    hitFlash: 0,
    isBoss: false,
    targetPlayerId: null,
    submerged: false,
  });

  const telemetry = new NetTelemetryRecorder(true);
  const predictor = new LocalPlayerPredictor(telemetry);

  // Deterministic PRNG for reproducible 80~150ms RTT (40..75ms one-way) + 3% packet loss
  let seed = 424242;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const sampleOneWayMs = () => 40 + rand() * 35; // 80..150ms RTT!

  const uplinkInputs: DelayedPacket<ClientInput>[] = [];
  const uplinkActions: DelayedPacket<{ action: 'toggleDive' | 'interact' }>[] = [];
  const downlinkSnaps: DelayedPacket<GameSnapshot>[] = [];

  // Simulated client transient hint manager mirroring render/core.ts + ui/core.ts (1.5s TTL, instant clear on terrain switch)
  let activeHints: Array<ActiveTransientHintInfo & { createdAtMs: number }> = [];
  const processedEventIds = new Set<number>();
  let lastSurface: SurfaceZone | null = null;
  let lastInWater: boolean | null = null;

  let latestSnap = structuredClone(sim.snapshot());
  let seq = 0;
  const frameDt = 1 / 60;
  const frameMs = frameDt * 1000;
  let serverAccumMs = 0;
  let inputAccumSec = 0;
  let lastMx = 0;
  let lastMz = 0;

  let boardedIsland = false;
  let enteredWater = false;
  let divedUnderwater = false;
  let interactedOnIsland = false;
  let diveHintTriggeredCount = 0;
  let adversarialGullInjected = false;
  let adversarialGullId = -1;
  let adversarialRecoveryObserved = false;

  const sendInput = (mx: number, mz: number, dt: number, nowMs: number, reliable = false) => {
    seq += 1;
    const pkt: ClientInput = {
      seq,
      dt,
      mx,
      mz,
      aimX: 0,
      aimZ: -10,
      selectedHotbar: 0,
      buildMode: 'none',
      hookHeld: false,
      interactHeld: false,
      diveHeld: false,
    };
    predictor.recordInput(seq, mx, mz, false, dt);
    const drop = !reliable && dt > 0 && Math.hypot(mx, mz) > 0.01 && rand() < 0.03;
    if (!drop) {
      uplinkInputs.push({ deliverMs: nowMs + sampleOneWayMs(), payload: pkt });
    }
    return seq;
  };

  // Run 24 seconds of 60fps client + 20Hz server + 10Hz snapshot broadcast under 80~150ms RTT!
  const TOTAL_FRAMES = 24 * 60;
  for (let frame = 0; frame < TOTAL_FRAMES; frame++) {
    const nowMs = frame * frameMs;
    const sec = nowMs / 1000;

    // Scripted realistic gameplay choreography across all 4 phases:
    let mx = 0;
    let mz = 0;
    if (sec < 1.2) {
      // Phase 1a: Walk East on drifting raft
      mx = 1; mz = 0;
    } else if (sec < 1.8) {
      // Phase 1b: Full stop on drifting raft
      mx = 0; mz = 0;
    } else if (sec < 2.8) {
      // Phase 1c: Walk West back toward raft center
      mx = -1; mz = 0;
    } else if (sec < 3.2) {
      mx = 0; mz = 0;
    } else if (sec < 7.8) {
      // Phase 2a: Swim North off raft & board Radio Tower island!
      const curPos = latestSnap.players[0];
      const iloc = oceanWorldToLocal(
        radioTower.wx,
        radioTower.wz,
        latestSnap.nav.raftX,
        latestSnap.nav.raftZ,
        latestSnap.nav.raftHeading
      );
      const dx = iloc.lx - curPos.x;
      const dz = iloc.lz - curPos.z;
      const d = Math.hypot(dx, dz);
      if (d > 2.8) {
        mx = Math.max(-1, Math.min(1, dx / d));
        mz = Math.max(-1, Math.min(1, dz / d));
      } else {
        mx = 0; mz = 0;
      }
    } else if (sec < 10.5) {
      // Phase 2b: Stand still ashore on island while unanchored raft drifts away!
      mx = 0; mz = 0;
    } else if (sec < 12.2) {
      // Phase 2c: Walk North directly into radar tower base obstacle to test smooth obstacle sliding
      mx = 0.2; mz = -1;
    } else if (sec < 13.0) {
      // Phase 3a: Stop ashore, press Shift on island -> transient hint must appear then clear when entering water!
      mx = 0; mz = 0;
    } else if (sec < 17.5) {
      // Phase 3b: Walk South off island into ocean water (`island -> shallow`), dive (`shallow -> deep`), surface
      mx = 0; mz = 1;
    } else if (sec < 20.8) {
      // Phase 3c: Swim back North onto island (`shallow -> island`) & verify hint clears cleanly
      mx = 0; mz = -1;
    } else {
      // Phase 4: Observe birds & island stability
      mx = 0; mz = 0;
    }

    // Trigger discrete gameplay actions at scripted timestamps
    if (frame === Math.round(12.4 * 60)) {
      // Press Shift while ashore on island -> triggers transient dive guidance hint
      uplinkActions.push({ deliverMs: nowMs + sampleOneWayMs(), payload: { action: 'toggleDive' } });
    }
    if (frame === Math.round(15.6 * 60)) {
      // Press Shift while in shallow ocean water -> dives underwater!
      predictor.toggleLocalDive(nowMs);
      uplinkActions.push({ deliverMs: nowMs + sampleOneWayMs(), payload: { action: 'toggleDive' } });
    }
    if (frame === Math.round(16.6 * 60)) {
      // Press Shift underwater -> surfaces cleanly!
      predictor.toggleLocalDive(nowMs);
      uplinkActions.push({ deliverMs: nowMs + sampleOneWayMs(), payload: { action: 'toggleDive' } });
    }
    if (frame === Math.round(21.2 * 60)) {
      // Interact on island
      uplinkActions.push({ deliverMs: nowMs + sampleOneWayMs(), payload: { action: 'interact' } });
      interactedOnIsland = true;
    }

    // Phase 4 adversarial stuck-bird check at sec=13.5: trap a seagull next to radar tower base
    if (!adversarialGullInjected && sec >= 13.5) {
      const gull = sim.enemies.find((e) => e.kind === 'seagull' && e.islandId === radioTower.id);
      if (gull) {
        adversarialGullInjected = true;
        adversarialGullId = gull.id;
        const towerObs = getIslandSolidObstacles(radioTower).find((o) => o.kind === 'landmark')!;
        const trapWx = radioTower.wx + towerObs.localX + 0.4;
        const trapWz = radioTower.wz + towerObs.localZ + 0.4;
        gull.wx = trapWx;
        gull.wz = trapWz;
        gull.birdState = 'flyAway';
        gull.targetX = trapWx + 0.01;
        gull.targetZ = trapWz + 0.01;
        gull.stuckTimer = 0;
        gull.stuckAnchorX = trapWx;
        gull.stuckAnchorZ = trapWz;
      }
    }
    if (adversarialGullInjected && !adversarialRecoveryObserved) {
      const gull = sim.enemies.find((e) => e.id === adversarialGullId);
      if (gull) {
        if ((gull.stuckRecoveries ?? 0) > 0) {
          adversarialRecoveryObserved = true;
        } else {
          // Hold target stagnant until the 1.5s Stuck Timer fires!
          const towerObs = getIslandSolidObstacles(radioTower).find((o) => o.kind === 'landmark')!;
          gull.wx = radioTower.wx + towerObs.localX + 0.4;
          gull.wz = radioTower.wz + towerObs.localZ + 0.4;
          gull.targetX = gull.wx + 0.01;
          gull.targetZ = gull.wz + 0.01;
        }
      }
    }

    // Advance client prediction & reconciliation BEFORE flushing 20Hz uplink (mirrors main.ts phase-lock!)
    const pred = predictor.stepAndReconcile(
      latestSnap,
      latestSnap.players[0],
      { mx, mz, aimX: 0, aimZ: -10, hookHeld: false, diveHeld: false, blocked: false },
      frameDt,
      nowMs
    );

    // Mirror main.ts exact intent-change segment flush + 20Hz sampling!
    const intentChanged = Math.abs(mx - lastMx) > 0.05 || Math.abs(mz - lastMz) > 0.05;
    if (intentChanged) {
      if (inputAccumSec > 0.002 && Math.hypot(lastMx, lastMz) > 0.01) {
        const segDt = Math.min(DT_FIXED, inputAccumSec);
        inputAccumSec = 0;
        sendInput(lastMx, lastMz, segDt, nowMs, true);
      } else {
        inputAccumSec = 0;
      }
      lastMx = mx;
      lastMz = mz;
      if (Math.hypot(mx, mz) <= 0.01) {
        const stopSeq = sendInput(0, 0, 0, nowMs, true);
        predictor.lockStop(stopSeq, nowMs);
      } else {
        sendInput(mx, mz, 0, nowMs, true);
      }
    }

    inputAccumSec += frameDt;
    while (inputAccumSec >= DT_FIXED) {
      inputAccumSec -= DT_FIXED;
      sendInput(mx, mz, DT_FIXED, nowMs, Math.hypot(mx, mz) <= 0.01);
    }

    // Deliver arrived uplink inputs & actions to authoritative server
    for (let i = uplinkInputs.length - 1; i >= 0; i--) {
      if (uplinkInputs[i].deliverMs <= nowMs) {
        sim.setInput('p1', uplinkInputs[i].payload);
        uplinkInputs.splice(i, 1);
      }
    }
    for (let i = uplinkActions.length - 1; i >= 0; i--) {
      if (uplinkActions[i].deliverMs <= nowMs) {
        sim.handleAction('p1', { type: 'action', action: uplinkActions[i].payload.action });
        uplinkActions.splice(i, 1);
      }
    }

    // Server 20Hz simulation & 10Hz snapshot broadcast
    serverAccumMs += frameMs;
    while (serverAccumMs >= 50) {
      serverAccumMs -= 50;
      sim.step(DT_FIXED);
      if (sim.tick % 2 === 0) {
        downlinkSnaps.push({ deliverMs: nowMs + sampleOneWayMs(), payload: structuredClone(sim.snapshot()) });
      }
    }

    // Deliver arrived downlink snapshots (including jitter reordering!)
    for (let i = downlinkSnaps.length - 1; i >= 0; i--) {
      if (downlinkSnaps[i].deliverMs <= nowMs) {
        const snap = downlinkSnaps[i].payload;
        downlinkSnaps.splice(i, 1);
        latestSnap = snap;
        // Process incoming transient hint events identically to GameRenderer.handleEvents
        for (const ev of snap.events) {
          if (processedEventIds.has(ev.id)) continue;
          processedEventIds.add(ev.id);
          if (
            (ev.kind === 'dive' || ev.kind === 'surface' || ev.kind === 'actionDenied' || ev.kind === 'invFull') &&
            ev.text
          ) {
            if (ev.text.includes('下潜')) diveHintTriggeredCount++;
            // Overwrite previous transient hint immediately!
            activeHints = [
              {
                id: `ev_${ev.id}`,
                text: ev.text,
                ageMs: 0,
                maxLifeMs: 1500,
                kind: 'overhead',
                createdAtMs: nowMs,
              },
            ];
          }
        }
      }
    }

    if (pred.surface === 'island') boardedIsland = true;
    if (pred.inWater) enteredWater = true;
    if (pred.diving) divedUnderwater = true;

    // Mirror client transient hint lifecycle: 1.5s auto-clear & instant clear on terrain switch / leaving water
    const surfaceChanged = lastSurface !== null && lastSurface !== pred.surface;
    const leftWater = lastInWater === true && !pred.inWater;
    if (surfaceChanged || leftWater) {
      activeHints = [];
    }
    lastSurface = pred.surface;
    lastInWater = pred.inWater;
    activeHints = activeHints
      .map((h) => ({ ...h, ageMs: nowMs - h.createdAtMs }))
      .filter((h) => h.ageMs < h.maxLifeMs);

    // Step shared invariants (bird stuck, bird obstacle clearance, transient hints, backward rubberband)
    telemetry.stepInvariants(
      {
        enemies: latestSnap.enemies,
        islands: latestSnap.islands,
        nav: latestSnap.nav,
        surface: pred.surface,
        inWater: pred.inWater,
        activeHints,
        playerX: pred.coordSpace === 'island' ? pred.worldX : pred.x,
        playerZ: pred.coordSpace === 'island' ? pred.worldZ : pred.z,
        mx,
        mz,
        coordSpace: pred.coordSpace,
      },
      frameDt,
      nowMs
    );
  }

  const report = telemetry.getReport();
  const summary = {
    scenario: 'Headless 80~150ms RTT + Jitter + 3% Loss (24s)',
    milestones: {
      boardedIsland,
      enteredWater,
      divedUnderwater,
      interactedOnIsland,
      diveHintTriggeredCount,
      adversarialGullInjected,
      adversarialRecoveryObserved,
    },
    metrics: {
      pullbackCount: report.pullbackCount,
      smoothCorrectionCount: report.smoothCorrectionCount,
      hardPullbackCount: report.hardPullbackCount,
      maxPullbackPx: report.maxPullbackPx,
      maxSeqLag: report.maxSeqLag,
      avgSeqLag: report.avgSeqLag,
      coordSwitchCount: report.coordSwitchCount,
      backwardJumpAlerts: report.invariants.backwardJumpAlerts,
      birdStuckAlerts: report.invariants.birdStuckAlerts,
      birdObstacleOverlaps: report.invariants.birdObstacleOverlaps,
      hintViolations: report.invariants.hintViolations,
    },
    violations: report.invariants.violations,
  };

  console.log(JSON.stringify(summary, null, 2));

  const failures: string[] = [];
  if (!boardedIsland) failures.push('Failed to board Radio Tower island');
  if (!enteredWater) failures.push('Failed to enter ocean water');
  if (!divedUnderwater) failures.push('Failed to dive underwater');
  if (diveHintTriggeredCount < 1) failures.push('Did not trigger transient dive hint to test its lifecycle');
  if (!adversarialRecoveryObserved) {
    failures.push(`Adversarial stuck seagull did not recover within ${BIRD_STUCK_WINDOW_SEC}s`);
  }
  if (report.coordSwitchCount < 2) {
    failures.push(`Expected >= 2 coordSwitches (raft<->island), got ${report.coordSwitchCount}`);
  }
  if (report.invariants.backwardJumpAlerts > 0) {
    failures.push(`Detected ${report.invariants.backwardJumpAlerts} backward rubberbanding jump alerts`);
  }
  if (report.hardPullbackCount > 0) {
    failures.push(`Detected ${report.hardPullbackCount} hard pullbacks (>48px)`);
  }
  if (report.invariants.birdStuckAlerts > 0) {
    failures.push(`Detected ${report.invariants.birdStuckAlerts} prolonged bird stuck alerts`);
  }
  if (report.invariants.birdObstacleOverlaps > 0) {
    failures.push(`Detected ${report.invariants.birdObstacleOverlaps} bird obstacle clearance violations`);
  }
  if (report.invariants.hintViolations > 0) {
    failures.push(`Detected ${report.invariants.hintViolations} transient hint lifecycle violations`);
  }

  if (failures.length > 0) {
    console.error('\n[FAIL] Headless latency regression failed:');
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log('\n[PASS] Headless 80~150ms latency & invariants regression PASSED.');
}

runHeadlessRegression();
