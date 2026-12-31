import {
  DT_FIXED,
  HOOK_STATS,
  SPEAR_STATS,
  localToOceanWorld,
  oceanWorldToLocal,
  tileKey,
} from '../shared/constants.js';
import {
  resolvePlayerMovementShared,
  type IslandCollider,
} from '../shared/systems/collision.js';
import type {
  FloorLevel,
  GameSnapshot,
  HookPhase,
  HookState,
  PlayerState,
  SurfaceZone,
  TileState,
} from '../shared/types.js';

export interface PendingInput {
  seq: number;
  mx: number;
  mz: number;
  dt: number;
  diveHeld: boolean;
}

export interface PredictedLocalState {
  x: number;
  z: number;
  vx: number;
  vz: number;
  floor: FloorLevel;
  inWater: boolean;
  diving: boolean;
  surface: SurfaceZone;
  onIsland: IslandCollider | null;
  walkPhase: number;
  facingX: number;
  aimAngle: number;
  spearSwing: number;
  hook: HookState;
  moving: boolean;
}

type HookId = keyof typeof HOOK_STATS;
type SpearId = keyof typeof SPEAR_STATS;

const MAX_PENDING_INPUTS = 64;
const MOVE_RECONCILE_DEADZONE = 0.14;
const STOP_RECONCILE_DEADZONE = 0.22;
const HARD_SNAP_THRESHOLD = 3.4;
const STOP_LOCK_GRACE_MS = 420;
const SURFACE_DEBOUNCE_MS = 180;
const DIVE_TOGGLE_GRACE_MS = 280;

/**
 * 3-Stage Authoritative Client-Side Prediction & Reconciliation Pipeline:
 * 1. Local Raft-Local Input Prediction (60fps zero-latency WASD + island world-space decoupling)
 * 2. Stop-Lock + Authoritative Reconciliation (drops stale/out-of-order ticks & seqs,
 *    locks velocity to 0 immediately on key release, deadzone + exponential smooth damping)
 * 3. Smooth Visual Output (zero rubberband, zero post-release twitching under 80-150ms RTT + jitter)
 */
export class LocalPlayerPredictor {
  private initialized = false;
  private predX = 0;
  private predZ = 0;
  private predVx = 0;
  private predVz = 0;
  private predFloor: FloorLevel = 0;
  private predInWater = false;
  private predDiving = false;
  private predSurface: SurfaceZone = 'deck';
  private predOnIsland: IslandCollider | null = null;
  private predWalkPhase = 0;
  private predFacingX = 1;
  private predAimAngle = 0;

  // Visual error offset decayed smoothly to zero (critical exponential damping, zero overshoot)
  private errX = 0;
  private errZ = 0;

  // Strict monotonic tick/seq tracking (discards stale/reordered server packets)
  private lastReconciledTick = -1;
  private lastAckSeq = 0;
  private lastRecordedSeq = 0;
  private lastRaftHeading = 0;
  private pending: PendingInput[] = [];

  // Immediate key-release stop lock (prevents in-flight older snapshots from dragging player backward!)
  private stopLocked = false;
  private stopLockSeq = 0;
  private stopLockAtMs = 0;
  private wasMovingInput = false;

  // Surface / dive state transition debounce & mutual exclusion lock
  private diveLockUntilMs = 0;
  private divePendingUntilMs = 0;
  private desiredDiving = false;

  // Local immediate action prediction (spear swing, hook charge/throw)
  private localSpearSwing = 0;
  private localSpearCooldown = 0;
  private localHookActive = false;
  private localHookPhase: HookPhase = 'idle';
  private localHookCharge = 0;
  private localHookStartX = 0;
  private localHookStartZ = 0;
  private localHookTargetX = 0;
  private localHookTargetZ = 0;
  private localHookX = 0;
  private localHookY = 0.9;
  private localHookZ = 0;
  private localHookFlightT = 0;
  private localHookFlightDur = 0.35;
  private localHookExpireAt = 0;
  private localHookId: HookId = 'hookPlastic';

  // Cached tile lookup map rebuilt only when snapshot tiles reference changes
  private cachedTilesRef: TileState[] | null = null;
  private tileMap = new Map<string, TileState>();

  reset(): void {
    this.initialized = false;
    this.predVx = 0;
    this.predVz = 0;
    this.errX = 0;
    this.errZ = 0;
    this.pending = [];
    this.lastReconciledTick = -1;
    this.lastAckSeq = 0;
    this.lastRecordedSeq = 0;
    this.stopLocked = false;
    this.stopLockSeq = 0;
    this.stopLockAtMs = 0;
    this.wasMovingInput = false;
    this.diveLockUntilMs = 0;
    this.divePendingUntilMs = 0;
    this.localSpearSwing = 0;
    this.localSpearCooldown = 0;
    this.localHookActive = false;
    this.localHookPhase = 'idle';
  }

  private ensureTileMap(tiles: TileState[]): Map<string, TileState> {
    if (this.cachedTilesRef !== tiles) {
      this.cachedTilesRef = tiles;
      this.tileMap.clear();
      for (let i = 0; i < tiles.length; i++) {
        const t = tiles[i];
        this.tileMap.set(tileKey(t.gx, t.gz, t.floor), t);
      }
    }
    return this.tileMap;
  }

  /**
   * Record an input packet sent to the server with its sequence number and exact dt.
   * Edge-triggered stop/start notifications pass dt=0 so they never double-count movement time!
   */
  recordInput(seq: number, mx: number, mz: number, diveHeld: boolean, dt = DT_FIXED): void {
    if (seq > this.lastRecordedSeq) {
      this.lastRecordedSeq = seq;
    }
    if (dt <= 0) {
      // Zero-dt stop packet locks stopLockSeq without injecting phantom movement time
      if (Math.abs(mx) <= 0.01 && Math.abs(mz) <= 0.01 && this.stopLocked) {
        this.stopLockSeq = Math.max(this.stopLockSeq, seq);
      }
      return;
    }
    this.pending.push({ seq, mx, mz, dt, diveHeld });
    if (this.pending.length > MAX_PENDING_INPUTS) {
      this.pending.splice(0, this.pending.length - MAX_PENDING_INPUTS);
    }
  }

  /**
   * Immediately zero local velocity and lock position when movement keys are released.
   * Prevents visual pull-back / twitching while the stop packet is still in flight!
   */
  lockStop(stopSeq?: number, nowMs = performance.now()): void {
    this.predVx = 0;
    this.predVz = 0;
    this.stopLocked = true;
    this.stopLockSeq = Math.max(this.stopLockSeq, stopSeq ?? this.lastRecordedSeq);
    this.stopLockAtMs = nowMs;
    this.wasMovingInput = false;
    // Freeze current visual position cleanly as the logical stop anchor (no post-stop drift!)
    if (Math.hypot(this.errX, this.errZ) < STOP_RECONCILE_DEADZONE) {
      this.predX += this.errX;
      this.predZ += this.errZ;
      this.errX = 0;
      this.errZ = 0;
    }
  }

  /** Trigger immediate local spear swing animation on left click (frame 0). */
  triggerLocalSpearSwing(spearId: SpearId, aimAngle: number): boolean {
    if (this.localSpearCooldown > 0) return false;
    const spec = SPEAR_STATS[spearId];
    this.localSpearSwing = 0.24;
    this.localSpearCooldown = spec.cooldown;
    this.predAimAngle = aimAngle;
    return true;
  }

  /** Trigger immediate local hook charge on pointerdown (frame 0). */
  startLocalHookCharge(hookId: HookId, aimAngle: number): void {
    if (this.predDiving) return;
    this.localHookId = hookId;
    this.localHookActive = true;
    this.localHookPhase = 'charging';
    this.localHookCharge = 0.08;
    this.localHookX = this.predX;
    this.localHookY = 0.9;
    this.localHookZ = this.predZ;
    this.predAimAngle = aimAngle;
    this.localHookExpireAt = performance.now() + 1800;
  }

  /** Trigger immediate local hook release/flight on pointerup (frame 0). */
  releaseLocalHook(aimX: number, aimZ: number): boolean {
    if (!this.localHookActive || this.localHookPhase !== 'charging') return false;
    const stat = HOOK_STATS[this.localHookId];
    const dist = stat.minDist + (stat.maxDist - stat.minDist) * Math.max(0.15, this.localHookCharge);
    const ang = Math.atan2(aimZ - this.predZ, aimX - this.predX);
    this.localHookStartX = this.predX;
    this.localHookStartZ = this.predZ;
    this.localHookTargetX = this.predX + Math.cos(ang) * dist;
    this.localHookTargetZ = this.predZ + Math.sin(ang) * dist;
    this.localHookFlightT = 0;
    this.localHookFlightDur = Math.max(0.24, Math.min(0.68, dist / stat.flySpeed));
    this.localHookPhase = 'flying';
    this.localHookExpireAt = performance.now() + Math.round(this.localHookFlightDur * 1000) + 320;
    return true;
  }

  /** Cancel local hook prediction (right-click or switching item/build mode). */
  cancelLocalHook(): void {
    this.localHookActive = false;
    this.localHookPhase = 'idle';
    this.localHookCharge = 0;
  }

  /**
   * Debounced, mutually-exclusive local dive toggle feedback.
   * Returns true if toggle was accepted (in water & outside 180ms debounce window).
   */
  toggleLocalDive(nowMs = performance.now()): boolean {
    if (!this.predInWater) return false;
    if (nowMs < this.diveLockUntilMs) return false;
    this.predDiving = !this.predDiving;
    this.desiredDiving = this.predDiving;
    this.predSurface = this.predDiving ? 'deep' : 'shallow';
    this.diveLockUntilMs = nowMs + SURFACE_DEBOUNCE_MS;
    this.divePendingUntilMs = nowMs + DIVE_TOGGLE_GRACE_MS;
    return true;
  }

  /**
   * Reconcile against the latest authoritative server snapshot (runs once per strictly newer tick),
   * then advance 60fps local prediction for the current frame.
   */
  stepAndReconcile(
    snapshot: GameSnapshot,
    serverMe: PlayerState,
    input: {
      mx: number;
      mz: number;
      aimX: number;
      aimZ: number;
      hookHeld: boolean;
      diveHeld: boolean;
      blocked: boolean;
    },
    dt: number,
    nowMs = performance.now()
  ): PredictedLocalState {
    const tiles = this.ensureTileMap(snapshot.tiles);
    const getTile = (gx: number, gz: number, fl: FloorLevel) => tiles.get(tileKey(gx, gz, fl));

    const canMove =
      !serverMe.downed &&
      !serverMe.ziplineRide &&
      !input.blocked &&
      !serverMe.openChestKey &&
      serverMe.openPanel === 'none';

    const effMx = canMove ? input.mx : 0;
    const effMz = canMove ? input.mz : 0;
    const hasMoveInput = Math.hypot(effMx, effMz) > 0.01;

    // Detect transition from moving -> stopped and engage immediate stop-lock
    if (this.initialized) {
      if (hasMoveInput) {
        this.stopLocked = false;
        this.wasMovingInput = true;
      } else if (this.wasMovingInput) {
        this.lockStop(this.lastRecordedSeq, nowMs);
      }
    }

    // 1. Initialize on first snapshot
    if (!this.initialized) {
      this.initialized = true;
      this.predX = serverMe.x;
      this.predZ = serverMe.z;
      this.predVx = 0;
      this.predVz = 0;
      this.predFloor = serverMe.floor;
      this.predInWater = serverMe.inWater;
      this.predDiving = serverMe.diving;
      this.predSurface = !serverMe.inWater
        ? tiles.has(tileKey(Math.floor(serverMe.x / 2), Math.floor(serverMe.z / 2), serverMe.floor))
          ? 'deck'
          : 'island'
        : serverMe.diving
          ? 'deep'
          : 'shallow';
      this.predWalkPhase = serverMe.walkPhase;
      this.predFacingX = serverMe.facingX;
      this.predAimAngle = serverMe.aimAngle;
      this.lastRaftHeading = snapshot.nav.raftHeading;
      this.lastReconciledTick = snapshot.tick;
      this.lastAckSeq = serverMe.lastProcessedInput ?? 0;
      this.errX = 0;
      this.errZ = 0;
    }

    // 2. Authoritative reconciliation ONLY on strictly newer server ticks (drop stale/out-of-order!)
    if (snapshot.tick > this.lastReconciledTick) {
      this.lastReconciledTick = snapshot.tick;
      const headingJumped = Math.abs(snapshot.nav.raftHeading - this.lastRaftHeading) > 0.1;
      this.lastRaftHeading = snapshot.nav.raftHeading;

      const rawAck = serverMe.lastProcessedInput ?? 0;
      if (rawAck > this.lastAckSeq) {
        this.lastAckSeq = rawAck;
      }
      const ackSeq = this.lastAckSeq;

      if (ackSeq > 0) {
        let dropCount = 0;
        while (dropCount < this.pending.length && this.pending[dropCount].seq <= ackSeq) {
          dropCount++;
        }
        if (dropCount > 0) this.pending.splice(0, dropCount);
      }

      if (headingJumped || serverMe.downed || serverMe.ziplineRide) {
        // Discrete server-driven teleport/rotation: snap cleanly with zero residual offset
        this.predX = serverMe.x;
        this.predZ = serverMe.z;
        this.predVx = 0;
        this.predVz = 0;
        this.predFloor = serverMe.floor;
        this.predInWater = serverMe.inWater;
        this.predDiving = serverMe.diving;
        this.errX = 0;
        this.errZ = 0;
        this.pending = [];
        this.stopLocked = false;
      } else {
        const waitingForStopAck =
          this.stopLocked &&
          !hasMoveInput &&
          ackSeq < this.stopLockSeq &&
          nowMs - this.stopLockAtMs < STOP_LOCK_GRACE_MS;

        if (!waitingForStopAck) {
          // Replay ONLY unacknowledged moving inputs on top of authoritative server state
          let rx = serverMe.x;
          let rz = serverMe.z;
          let rFloor = serverMe.floor;
          let rDiving = nowMs < this.divePendingUntilMs && serverMe.inWater ? this.desiredDiving : serverMe.diving;
          let rInWater = serverMe.inWater;
          let rSurface: SurfaceZone = this.predSurface;
          let rIsland: IslandCollider | null = null;

          if (!this.stopLocked || hasMoveInput) {
            for (let i = 0; i < this.pending.length; i++) {
              const inp = this.pending[i];
              if (inp.dt <= 0) continue;
              const res = resolvePlayerMovementShared({
                x: rx,
                z: rz,
                floor: rFloor,
                diving: rDiving,
                mx: inp.mx,
                mz: inp.mz,
                diveHeld: false,
                equipment: serverMe.equipment,
                dt: inp.dt,
                nav: snapshot.nav,
                islands: snapshot.islands,
                getTile,
              });
              rx = res.x;
              rz = res.z;
              rFloor = res.floor;
              rDiving = res.diving;
              rInWater = res.inWater;
              rSurface = res.surface;
              rIsland = res.onIsland;
            }
          } else {
            // Stopped & server acked stop: drop any lingering old pending inputs
            this.pending.length = 0;
            const probe = resolvePlayerMovementShared({
              x: rx,
              z: rz,
              floor: rFloor,
              diving: rDiving,
              mx: 0,
              mz: 0,
              diveHeld: false,
              equipment: serverMe.equipment,
              dt: 0,
              nav: snapshot.nav,
              islands: snapshot.islands,
              getTile,
            });
            rFloor = probe.floor;
            rDiving = probe.diving;
            rInWater = probe.inWater;
            rSurface = probe.surface;
            rIsland = probe.onIsland;
          }

          const curVisX = this.predX + this.errX;
          const curVisZ = this.predZ + this.errZ;
          const errDist = Math.hypot(rx - this.predX, rz - this.predZ);
          const deadzone = !hasMoveInput ? STOP_RECONCILE_DEADZONE : MOVE_RECONCILE_DEADZONE;

          if (errDist >= HARD_SNAP_THRESHOLD) {
            this.predX = rx;
            this.predZ = rz;
            this.errX = 0;
            this.errZ = 0;
          } else if (errDist >= deadzone) {
            // Smoothly absorb authoritative delta into visual error offset (zero hard bounce!)
            this.predX = rx;
            this.predZ = rz;
            this.errX = curVisX - rx;
            this.errZ = curVisZ - rz;
          }

          this.predFloor = rFloor;
          this.predInWater = rInWater;
          this.predDiving = rDiving;
          this.predSurface = rSurface;
          this.predOnIsland = rIsland;
        }
      }

      // Sync local hook predictor once server hook catches up
      if (this.localHookActive) {
        if (
          (this.localHookPhase === 'charging' && serverMe.hook.phase === 'charging') ||
          (this.localHookPhase === 'flying' &&
            (serverMe.hook.phase === 'flying' || serverMe.hook.phase === 'reeling'))
        ) {
          if (serverMe.hook.phase === 'reeling') {
            this.localHookActive = false;
          }
        }
      }
    }

    // 3. Frame-level local simulation (60fps):
    // If standing on dry island land while unanchored raft drifts, decouple predX/Z identically to server!
    if (
      this.predOnIsland &&
      !this.predInWater &&
      this.predFloor === 0 &&
      !snapshot.nav.anchored &&
      (Math.abs(snapshot.nav.raftVx) > 0.001 || Math.abs(snapshot.nav.raftVz) > 0.001)
    ) {
      const wpos = localToOceanWorld(
        this.predX,
        this.predZ,
        snapshot.nav.raftX,
        snapshot.nav.raftZ,
        snapshot.nav.raftHeading
      );
      const nextRaftX = snapshot.nav.raftX + snapshot.nav.raftVx * dt;
      const nextRaftZ = snapshot.nav.raftZ + snapshot.nav.raftVz * dt;
      const loc = oceanWorldToLocal(wpos.wx, wpos.wz, nextRaftX, nextRaftZ, snapshot.nav.raftHeading);
      this.predX = loc.lx;
      this.predZ = loc.lz;
    }

    const res = resolvePlayerMovementShared({
      x: this.predX,
      z: this.predZ,
      floor: this.predFloor,
      diving: this.predDiving,
      mx: effMx,
      mz: effMz,
      diveHeld: false,
      equipment: serverMe.equipment,
      dt: hasMoveInput ? dt : 0,
      nav: snapshot.nav,
      islands: snapshot.islands,
      getTile,
    });
    this.predX = res.x;
    this.predZ = res.z;
    this.predVx = hasMoveInput ? res.vx : 0;
    this.predVz = hasMoveInput ? res.vz : 0;
    this.predFloor = res.floor;
    this.predInWater = res.inWater;
    this.predDiving = res.diving;
    this.predSurface = res.surface;
    this.predOnIsland = res.onIsland;

    if (res.moved && hasMoveInput) {
      this.predWalkPhase += dt * (this.predInWater ? 5.5 : 8.5);
      if (Math.abs(effMx) > 0.1) this.predFacingX = effMx >= 0 ? 1 : -1;
    } else {
      const dxAim = input.aimX - this.predX;
      if (Math.abs(dxAim) > 0.2) this.predFacingX = dxAim >= 0 ? 1 : -1;
    }
    this.predAimAngle = Math.atan2(input.aimZ - this.predZ, input.aimX - this.predX);

    // 4. Decay visual reconciliation offset smoothly (pure monotonic decay, zero oscillation)
    const decayRate = hasMoveInput ? 14 : 11;
    const decay = Math.exp(-dt * decayRate);
    this.errX *= decay;
    this.errZ *= decay;
    if (Math.abs(this.errX) < 0.002) this.errX = 0;
    if (Math.abs(this.errZ) < 0.002) this.errZ = 0;

    // 5. Advance immediate local spear swing & hook prediction
    if (this.localSpearSwing > 0) this.localSpearSwing = Math.max(0, this.localSpearSwing - dt);
    if (this.localSpearCooldown > 0) this.localSpearCooldown = Math.max(0, this.localSpearCooldown - dt);

    let effectiveHook: HookState = serverMe.hook;
    if (this.localHookActive) {
      if (nowMs > this.localHookExpireAt || serverMe.downed || serverMe.buildMode !== 'none') {
        this.localHookActive = false;
      } else if (this.localHookPhase === 'charging') {
        if (!input.hookHeld && serverMe.hook.phase === 'idle') {
          this.releaseLocalHook(input.aimX, input.aimZ);
        } else if (serverMe.hook.phase === 'flying' || serverMe.hook.phase === 'reeling') {
          this.localHookActive = false;
        } else {
          const stat = HOOK_STATS[this.localHookId];
          this.localHookCharge = Math.min(
            1,
            this.localHookCharge + (dt * stat.chargeRate) / (stat.maxDist - stat.minDist)
          );
          this.localHookX = this.predX + this.errX;
          this.localHookZ = this.predZ + this.errZ;
          effectiveHook = {
            ...serverMe.hook,
            phase: 'charging',
            charge: Math.max(this.localHookCharge, serverMe.hook.charge),
            x: this.localHookX,
            y: 0.9,
            z: this.localHookZ,
          };
        }
      } else if (this.localHookPhase === 'flying') {
        if (serverMe.hook.phase === 'reeling') {
          this.localHookActive = false;
        } else {
          this.localHookFlightT += dt / this.localHookFlightDur;
          const u = Math.min(1, this.localHookFlightT);
          this.localHookX = this.localHookStartX + (this.localHookTargetX - this.localHookStartX) * u;
          this.localHookZ = this.localHookStartZ + (this.localHookTargetZ - this.localHookStartZ) * u;
          this.localHookY = 0.9 + Math.sin(u * Math.PI) * 2.8;
          effectiveHook = {
            ...serverMe.hook,
            phase: 'flying',
            x: this.localHookX,
            y: this.localHookY,
            z: this.localHookZ,
            startX: this.localHookStartX,
            startZ: this.localHookStartZ,
            targetX: this.localHookTargetX,
            targetZ: this.localHookTargetZ,
            flightT: u,
            flightDuration: this.localHookFlightDur,
          };
          if (u >= 1 && serverMe.hook.phase !== 'idle') {
            this.localHookActive = false;
          }
        }
      }
    }

    return {
      x: this.predX + this.errX,
      z: this.predZ + this.errZ,
      vx: this.predVx,
      vz: this.predVz,
      floor: this.predFloor,
      inWater: this.predInWater,
      diving: this.predDiving,
      surface: this.predSurface,
      onIsland: this.predOnIsland,
      walkPhase: this.predWalkPhase,
      facingX: this.predFacingX,
      aimAngle: this.predAimAngle,
      spearSwing: Math.max(this.localSpearSwing, serverMe.spearSwing),
      hook: effectiveHook,
      moving: res.moved && hasMoveInput,
    };
  }
}
