import { localToOceanWorld } from '../constants.js';
import {
  BIRD_PERCH_MIN_CLEARANCE,
  BIRD_STUCK_MIN_DISP_M,
} from '../systems/birds.js';
import {
  PX_PER_METER,
  hasIslandObstacleClearance,
} from '../systems/collision.js';
import { evaluateSharkNoSwim } from '../systems/shark.js';
import type {
  EnemyEntity,
  IslandEntity,
  NavigationState,
  SharkState,
  SurfaceZone,
  TileState,
} from '../types.js';

export interface ActiveTransientHintInfo {
  id: string;
  text: string;
  ageMs: number;
  maxLifeMs: number;
  kind: 'overhead' | 'toast';
}

export interface InvariantViolation {
  kind:
    | 'bird_stuck'
    | 'bird_obstacle_overlap'
    | 'hint_lingering'
    | 'hint_ttl_exceeded'
    | 'backward_rubberband'
    | 'shark_raft_clip'
    | 'shark_island_clip';
  message: string;
  timeMs: number;
}

export interface InvariantSummary {
  birdStuckAlerts: number;
  birdObstacleOverlaps: number;
  hintViolations: number;
  backwardJumpAlerts: number;
  sharkRaftClipAlerts: number;
  sharkIslandClipAlerts: number;
  violations: InvariantViolation[];
}

const DIVE_HINT_RE = /请先跳入|入水后再按|跳入海中/;
const BIRD_STUCK_ALERT_SEC = 2.05; // Stuck recovery must fire at 1.5s; >2.05s stuck = real failure!
const HINT_MAX_TTL_MS = 1750; // 1500ms TTL + 250ms frame/timer slack

interface BirdTrack {
  anchorWx: number;
  anchorWz: number;
  stillSec: number;
  alerted: boolean;
}

/**
 * Shared runtime & headless state invariant checker:
 * - Verifies birds (seagulls / screechers) never remain stuck > 2.05s in moving/flying state
 *   and never perch inside island obstacle minClearance
 * - Verifies transient hints (e.g. dive guidance) never linger past 1.5s TTL or across
 *   terrain switches / leaving water
 * - Verifies continuous local movement never exhibits consecutive backward rubberbanding
 */
export class StateInvariantChecker {
  private birdTracks = new Map<number, BirdTrack>();
  private prevSurface: SurfaceZone | null = null;
  private prevInWater: boolean | null = null;
  private prevMovePos: { x: number; z: number; coordSpace: 'raft' | 'island' } | null = null;
  private prevInputDir: { mx: number; mz: number } | null = null;
  private consecutiveBackwardFrames = 0;

  birdStuckAlerts = 0;
  birdObstacleOverlaps = 0;
  hintViolations = 0;
  backwardJumpAlerts = 0;
  sharkRaftClipAlerts = 0;
  sharkIslandClipAlerts = 0;
  violations: InvariantViolation[] = [];

  reset(): void {
    this.birdTracks.clear();
    this.prevSurface = null;
    this.prevInWater = null;
    this.prevMovePos = null;
    this.prevInputDir = null;
    this.consecutiveBackwardFrames = 0;
    this.birdStuckAlerts = 0;
    this.birdObstacleOverlaps = 0;
    this.hintViolations = 0;
    this.backwardJumpAlerts = 0;
    this.sharkRaftClipAlerts = 0;
    this.sharkIslandClipAlerts = 0;
    this.violations = [];
  }

  /**
   * Diagnostic assertion for shark AI:
   * Entering raft foundation interior or island land core is recorded immediately as a failure alert.
   */
  checkSharks(
    sharks: ReadonlyArray<SharkState>,
    tiles: Iterable<TileState>,
    islands: ReadonlyArray<IslandEntity>,
    nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
    nowMs: number
  ): void {
    const tileList = Array.isArray(tiles) ? tiles : Array.from(tiles);
    for (let i = 0; i < sharks.length; i++) {
      const s = sharks[i];
      if (s.phase === 'dead') continue;
      const ev = evaluateSharkNoSwim(s.x, s.z, tileList, islands, nav, 0, 0);
      if (ev.insideRaft) {
        this.sharkRaftClipAlerts++;
        this.pushViolation(
          'shark_raft_clip',
          `Shark #${s.id ?? i} (phase=${s.phase}) entered raft interior at (${s.x.toFixed(2)}, ${s.z.toFixed(2)}) edgeDist=${ev.minRaftEdgeDist.toFixed(2)}`,
          nowMs
        );
      }
      if (ev.insideIsland) {
        this.sharkIslandClipAlerts++;
        this.pushViolation(
          'shark_island_clip',
          `Shark #${s.id ?? i} (phase=${s.phase}) entered island land core at (${s.x.toFixed(2)}, ${s.z.toFixed(2)}) coreDist=${ev.minIslandCoreDist.toFixed(2)}`,
          nowMs
        );
      }
    }
  }

  private pushViolation(kind: InvariantViolation['kind'], message: string, timeMs: number): void {
    if (this.violations.length < 100) {
      this.violations.push({ kind, message, timeMs });
    }
  }

  checkBirds(
    enemies: ReadonlyArray<EnemyEntity>,
    islands: ReadonlyArray<IslandEntity>,
    nav: NavigationState,
    dt: number,
    nowMs: number
  ): void {
    const aliveIds = new Set<number>();

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.phase === 'dead' || (e.kind !== 'seagull' && e.kind !== 'screecher')) continue;
      aliveIds.add(e.id);

      const wx = e.wx ?? localToOceanWorld(e.x, e.z, nav.raftX, nav.raftZ, nav.raftHeading).wx;
      const wz = e.wz ?? localToOceanWorld(e.x, e.z, nav.raftX, nav.raftZ, nav.raftHeading).wz;

      // 1. Validate perched bird clearance on island (exclude raft crop-raiding attack perches)
      if (e.birdState === 'perch' && e.phase !== 'attack' && e.islandId) {
        const isl = islands.find((it) => it.id === e.islandId);
        if (isl) {
          const ok = hasIslandObstacleClearance(
            isl,
            wx - isl.wx,
            wz - isl.wz,
            BIRD_PERCH_MIN_CLEARANCE - 0.05
          );
          if (!ok) {
            this.birdObstacleOverlaps++;
            this.pushViolation(
              'bird_obstacle_overlap',
              `Bird #${e.id} (${e.kind}) perched inside obstacle clearance on ${isl.id}`,
              nowMs
            );
          }
        }
      }

      // 2. Track moving/flying displacement in world space
      const isMovingOrFlying = e.birdState !== 'perch' && e.phase !== 'windup';
      let tr = this.birdTracks.get(e.id);
      if (!tr || !isMovingOrFlying) {
        this.birdTracks.set(e.id, { anchorWx: wx, anchorWz: wz, stillSec: 0, alerted: false });
        continue;
      }

      const disp = Math.hypot(wx - tr.anchorWx, wz - tr.anchorWz);
      if (disp >= BIRD_STUCK_MIN_DISP_M) {
        tr.anchorWx = wx;
        tr.anchorWz = wz;
        tr.stillSec = 0;
        tr.alerted = false;
      } else {
        tr.stillSec += dt;
        if (tr.stillSec >= BIRD_STUCK_ALERT_SEC && !tr.alerted) {
          tr.alerted = true;
          this.birdStuckAlerts++;
          this.pushViolation(
            'bird_stuck',
            `Bird #${e.id} (${e.kind}, state=${e.birdState ?? e.phase}) displaced only ${(disp * PX_PER_METER).toFixed(1)}px over ${tr.stillSec.toFixed(2)}s`,
            nowMs
          );
        }
      }
    }

    for (const id of this.birdTracks.keys()) {
      if (!aliveIds.has(id)) this.birdTracks.delete(id);
    }
  }

  checkTransientHints(
    surface: SurfaceZone,
    inWater: boolean,
    activeHints: ReadonlyArray<ActiveTransientHintInfo>,
    nowMs: number
  ): void {
    const surfaceChanged = this.prevSurface !== null && this.prevSurface !== surface;
    const leftWater = this.prevInWater === true && !inWater;
    this.prevSurface = surface;
    this.prevInWater = inWater;

    for (let i = 0; i < activeHints.length; i++) {
      const h = activeHints[i];
      if (h.ageMs > HINT_MAX_TTL_MS) {
        this.hintViolations++;
        this.pushViolation(
          'hint_ttl_exceeded',
          `Transient hint "${h.text}" (${h.kind}) exceeded TTL: ${Math.round(h.ageMs)}ms > ${HINT_MAX_TTL_MS}ms`,
          nowMs
        );
      }
      if ((surfaceChanged || leftWater) && DIVE_HINT_RE.test(h.text)) {
        this.hintViolations++;
        this.pushViolation(
          'hint_lingering',
          `Dive hint "${h.text}" lingered after ${leftWater ? 'leaving water' : `surface switch -> ${surface}`}`,
          nowMs
        );
      }
      if (h.text.includes('请先跳入海中再下潜')) {
        this.hintViolations++;
        this.pushViolation(
          'hint_lingering',
          `Obsolete red dive hint "${h.text}" appeared on surface=${surface}`,
          nowMs
        );
      }
    }
  }

  checkMovementContinuity(
    x: number,
    z: number,
    mx: number,
    mz: number,
    coordSpace: 'raft' | 'island',
    nowMs: number
  ): void {
    const mag = Math.hypot(mx, mz);
    if (
      !this.prevMovePos ||
      this.prevMovePos.coordSpace !== coordSpace ||
      mag < 0.1 ||
      !this.prevInputDir ||
      Math.hypot(this.prevInputDir.mx, this.prevInputDir.mz) < 0.1
    ) {
      this.prevMovePos = { x, z, coordSpace };
      this.prevInputDir = { mx, mz };
      this.consecutiveBackwardFrames = 0;
      return;
    }

    // Only judge steady held direction (same input direction as previous frame)
    const dirDot =
      (mx * this.prevInputDir.mx + mz * this.prevInputDir.mz) /
      (mag * Math.hypot(this.prevInputDir.mx, this.prevInputDir.mz));
    if (dirDot < 0.85) {
      this.prevMovePos = { x, z, coordSpace };
      this.prevInputDir = { mx, mz };
      this.consecutiveBackwardFrames = 0;
      return;
    }

    const ux = mx / mag;
    const uz = mz / mag;
    const stepForward = (x - this.prevMovePos.x) * ux + (z - this.prevMovePos.z) * uz;
    const stepForwardPx = stepForward * PX_PER_METER;

    if (stepForwardPx < -2.5) {
      this.consecutiveBackwardFrames++;
      // Either a single big backward jump (> 18px) or >= 2 consecutive backward frames = rubberbanding!
      if (stepForwardPx < -18 || this.consecutiveBackwardFrames >= 2) {
        this.backwardJumpAlerts++;
        this.pushViolation(
          'backward_rubberband',
          `Backward jump of ${stepForwardPx.toFixed(1)}px while holding (${ux.toFixed(1)},${uz.toFixed(1)}) in ${coordSpace} space`,
          nowMs
        );
        this.consecutiveBackwardFrames = 0;
      }
    } else {
      this.consecutiveBackwardFrames = 0;
    }

    this.prevMovePos = { x, z, coordSpace };
    this.prevInputDir = { mx, mz };
  }

  getSummary(): InvariantSummary {
    return {
      birdStuckAlerts: this.birdStuckAlerts,
      birdObstacleOverlaps: this.birdObstacleOverlaps,
      hintViolations: this.hintViolations,
      backwardJumpAlerts: this.backwardJumpAlerts,
      sharkRaftClipAlerts: this.sharkRaftClipAlerts,
      sharkIslandClipAlerts: this.sharkIslandClipAlerts,
      violations: [...this.violations],
    };
  }
}
