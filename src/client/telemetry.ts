import { PX_PER_METER } from '../shared/systems/collision.js';
import {
  StateInvariantChecker,
  type ActiveTransientHintInfo,
  type InvariantSummary,
} from '../shared/diagnostics/invariants.js';
import type { EnemyEntity, IslandEntity, NavigationState, SurfaceZone } from '../shared/types.js';

export interface CoordSwitchEvent {
  timeMs: number;
  from: 'raft' | 'island';
  to: 'raft' | 'island';
  islandId: string | null;
  wx: number;
  wz: number;
}

export interface PullbackEvent {
  timeMs: number;
  kind: 'smooth' | 'hard';
  errPx: number;
  errMeters: number;
  coordSpace: 'raft' | 'island';
  seqLag: number;
}

export interface NetTelemetryReport {
  enabled: boolean;
  pullbackCount: number;
  smoothCorrectionCount: number;
  hardPullbackCount: number;
  maxPullbackPx: number;
  maxPullbackMeters: number;
  currentSeqLag: number;
  maxSeqLag: number;
  avgSeqLag: number;
  coordSwitchCount: number;
  coordSwitches: CoordSwitchEvent[];
  recentPullbacks: PullbackEvent[];
  invariants: InvariantSummary;
}

/**
 * Toggleable lightweight multiplayer & gameplay telemetry recorder.
 * Zero allocations when disabled; exposes structured diagnostics for Debug Panel,
 * Headless latency regression scripts, and Playwright smoke checks.
 */
export class NetTelemetryRecorder {
  private enabled: boolean;
  private pullbackCount = 0;
  private smoothCorrectionCount = 0;
  private hardPullbackCount = 0;
  private maxPullbackPx = 0;
  private maxPullbackMeters = 0;
  private currentSeqLag = 0;
  private maxSeqLag = 0;
  private seqLagSum = 0;
  private seqLagSamples = 0;
  private coordSwitches: CoordSwitchEvent[] = [];
  private recentPullbacks: PullbackEvent[] = [];
  readonly invariants = new StateInvariantChecker();

  constructor(enabled = false) {
    this.enabled = enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  reset(): void {
    this.pullbackCount = 0;
    this.smoothCorrectionCount = 0;
    this.hardPullbackCount = 0;
    this.maxPullbackPx = 0;
    this.maxPullbackMeters = 0;
    this.currentSeqLag = 0;
    this.maxSeqLag = 0;
    this.seqLagSum = 0;
    this.seqLagSamples = 0;
    this.coordSwitches = [];
    this.recentPullbacks = [];
    this.invariants.reset();
  }

  recordSeqLag(sentSeq: number, ackSeq: number): void {
    if (!this.enabled) return;
    const lag = Math.max(0, sentSeq - ackSeq);
    this.currentSeqLag = lag;
    if (lag > this.maxSeqLag) this.maxSeqLag = lag;
    this.seqLagSum += lag;
    this.seqLagSamples += 1;
  }

  recordPullback(
    kind: 'smooth' | 'hard',
    errMeters: number,
    coordSpace: 'raft' | 'island',
    seqLag: number,
    timeMs = performance.now(),
    pxPerMeter = PX_PER_METER
  ): void {
    if (!this.enabled) return;
    const errPx = errMeters * pxPerMeter;
    this.pullbackCount += 1;
    if (kind === 'hard') this.hardPullbackCount += 1;
    else this.smoothCorrectionCount += 1;
    if (errPx > this.maxPullbackPx) this.maxPullbackPx = errPx;
    if (errMeters > this.maxPullbackMeters) this.maxPullbackMeters = errMeters;
    this.recentPullbacks.push({
      timeMs: Math.round(timeMs),
      kind,
      errPx: Math.round(errPx * 10) / 10,
      errMeters: Math.round(errMeters * 1000) / 1000,
      coordSpace,
      seqLag,
    });
    if (this.recentPullbacks.length > 40) {
      this.recentPullbacks.shift();
    }
  }

  recordCoordSwitch(
    from: 'raft' | 'island',
    to: 'raft' | 'island',
    islandId: string | null,
    wx: number,
    wz: number,
    timeMs = performance.now()
  ): void {
    if (!this.enabled) return;
    this.coordSwitches.push({
      timeMs: Math.round(timeMs),
      from,
      to,
      islandId,
      wx: Math.round(wx * 100) / 100,
      wz: Math.round(wz * 100) / 100,
    });
    if (this.coordSwitches.length > 40) {
      this.coordSwitches.shift();
    }
  }

  stepInvariants(
    params: {
      enemies: ReadonlyArray<EnemyEntity>;
      islands: ReadonlyArray<IslandEntity>;
      nav: NavigationState;
      surface: SurfaceZone;
      inWater: boolean;
      activeHints: ReadonlyArray<ActiveTransientHintInfo>;
      playerX: number;
      playerZ: number;
      mx: number;
      mz: number;
      coordSpace: 'raft' | 'island';
    },
    dt: number,
    nowMs = performance.now()
  ): void {
    if (!this.enabled) return;
    this.invariants.checkBirds(params.enemies, params.islands, params.nav, dt, nowMs);
    this.invariants.checkTransientHints(params.surface, params.inWater, params.activeHints, nowMs);
    this.invariants.checkMovementContinuity(
      params.playerX,
      params.playerZ,
      params.mx,
      params.mz,
      params.coordSpace,
      nowMs
    );
  }

  getReport(): NetTelemetryReport {
    return {
      enabled: this.enabled,
      pullbackCount: this.pullbackCount,
      smoothCorrectionCount: this.smoothCorrectionCount,
      hardPullbackCount: this.hardPullbackCount,
      maxPullbackPx: Math.round(this.maxPullbackPx * 10) / 10,
      maxPullbackMeters: Math.round(this.maxPullbackMeters * 1000) / 1000,
      currentSeqLag: this.currentSeqLag,
      maxSeqLag: this.maxSeqLag,
      avgSeqLag:
        this.seqLagSamples > 0
          ? Math.round((this.seqLagSum / this.seqLagSamples) * 100) / 100
          : 0,
      coordSwitchCount: this.coordSwitches.length,
      coordSwitches: [...this.coordSwitches],
      recentPullbacks: [...this.recentPullbacks],
      invariants: this.invariants.getSummary(),
    };
  }
}
