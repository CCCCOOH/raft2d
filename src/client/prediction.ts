import {
  DT_FIXED,
  HOOK_STATS,
  SPEAR_STATS,
  tileKey,
} from '../shared/constants';
import {
  resolvePlayerMovementShared,
  type IslandCollider,
} from '../shared/systems/collision';
import type {
  FloorLevel,
  GameSnapshot,
  HookPhase,
  HookState,
  PlayerState,
  TileState,
} from '../shared/types';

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
const RECONCILE_EPSILON = 0.11;
const HARD_SNAP_THRESHOLD = 3.4;

/**
 * Authoritative Client-Side Prediction & Soft Reconciliation engine for the local player:
 * - Zero-latency local WASD movement using the exact same shared collision solver as the server
 * - Sequence-numbered input replay (`lastProcessedInput`) with exponential visual error smoothing
 *   (ignores tiny jitter < 0.11m, smoothly eases 0.11m..3.4m error, never hard-rubbers!)
 * - Immediate frame-0 local animations for hook charging/throwing, spear swings, and water/island entry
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
  private predOnIsland: IslandCollider | null = null;
  private predWalkPhase = 0;
  private predFacingX = 1;
  private predAimAngle = 0;

  // Visual error offset decayed smoothly to zero (prevents abrupt snap-back)
  private errX = 0;
  private errZ = 0;

  private lastReconciledTick = -1;
  private lastRaftHeading = 0;
  private pending: PendingInput[] = [];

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
    this.errX = 0;
    this.errZ = 0;
    this.pending = [];
    this.lastReconciledTick = -1;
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

  /** Record a fixed-step input packet sent to the server with its sequence number. */
  recordInput(seq: number, mx: number, mz: number, diveHeld: boolean, dt = DT_FIXED): void {
    this.pending.push({ seq, mx, mz, dt, diveHeld });
    if (this.pending.length > MAX_PENDING_INPUTS) {
      this.pending.splice(0, this.pending.length - MAX_PENDING_INPUTS);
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

  /** Trigger immediate local dive toggle feedback. */
  toggleLocalDive(): void {
    if (this.predInWater) {
      this.predDiving = !this.predDiving;
    }
  }

  /**
   * Reconcile against the latest authoritative server snapshot (runs once per new server tick),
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
    dt: number
  ): PredictedLocalState {
    const tiles = this.ensureTileMap(snapshot.tiles);
    const getTile = (gx: number, gz: number, fl: FloorLevel) => tiles.get(tileKey(gx, gz, fl));

    // 1. Initialize on first snapshot
    if (!this.initialized) {
      this.initialized = true;
      this.predX = serverMe.x;
      this.predZ = serverMe.z;
      this.predFloor = serverMe.floor;
      this.predInWater = serverMe.inWater;
      this.predDiving = serverMe.diving;
      this.predWalkPhase = serverMe.walkPhase;
      this.predFacingX = serverMe.facingX;
      this.predAimAngle = serverMe.aimAngle;
      this.lastRaftHeading = snapshot.nav.raftHeading;
      this.lastReconciledTick = snapshot.tick;
      this.errX = 0;
      this.errZ = 0;
    }

    // 2. Authoritative reconciliation whenever a new server tick arrives
    if (snapshot.tick !== this.lastReconciledTick) {
      this.lastReconciledTick = snapshot.tick;
      const headingJumped = Math.abs(snapshot.nav.raftHeading - this.lastRaftHeading) > 0.1;
      this.lastRaftHeading = snapshot.nav.raftHeading;

      const ackSeq = serverMe.lastProcessedInput ?? 0;
      if (ackSeq > 0) {
        let dropCount = 0;
        while (dropCount < this.pending.length && this.pending[dropCount].seq <= ackSeq) {
          dropCount++;
        }
        if (dropCount > 0) this.pending.splice(0, dropCount);
      }

      if (headingJumped || serverMe.downed || serverMe.ziplineRide) {
        // Discrete server-driven teleport/rotation: snap cleanly with no stale offset
        this.predX = serverMe.x;
        this.predZ = serverMe.z;
        this.predFloor = serverMe.floor;
        this.predInWater = serverMe.inWater;
        this.predDiving = serverMe.diving;
        this.errX = 0;
        this.errZ = 0;
        this.pending = [];
      } else {
        // Replay unacknowledged inputs on top of authoritative server state
        let rx = serverMe.x;
        let rz = serverMe.z;
        let rFloor = serverMe.floor;
        let rDiving = serverMe.diving;
        let rInWater = serverMe.inWater;
        let rIsland: IslandCollider | null = null;

        for (let i = 0; i < this.pending.length; i++) {
          const inp = this.pending[i];
          const res = resolvePlayerMovementShared({
            x: rx,
            z: rz,
            floor: rFloor,
            diving: rDiving,
            mx: inp.mx,
            mz: inp.mz,
            diveHeld: inp.diveHeld,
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
          rIsland = res.onIsland;
        }

        const curVisX = this.predX + this.errX;
        const curVisZ = this.predZ + this.errZ;
        const errDist = Math.hypot(rx - this.predX, rz - this.predZ);

        if (errDist >= HARD_SNAP_THRESHOLD) {
          this.predX = rx;
          this.predZ = rz;
          this.errX = 0;
          this.errZ = 0;
        } else if (errDist >= RECONCILE_EPSILON) {
          // Move logical prediction to reconciled position while storing visual difference
          // in errX/errZ so visual rendering eases smoothly without any jarring snap!
          this.predX = rx;
          this.predZ = rz;
          this.errX = curVisX - rx;
          this.errZ = curVisZ - rz;
        }
        this.predFloor = rFloor;
        this.predInWater = rInWater;
        this.predDiving = rDiving;
        this.predOnIsland = rIsland;
      }

      // Sync local hook predictor once server hook catches up
      if (this.localHookActive) {
        if (
          (this.localHookPhase === 'charging' && serverMe.hook.phase === 'charging') ||
          (this.localHookPhase === 'flying' &&
            (serverMe.hook.phase === 'flying' || serverMe.hook.phase === 'reeling'))
        ) {
          // Server confirmed our action! Hand over cleanly to authoritative hook state
          if (serverMe.hook.phase === 'reeling') {
            this.localHookActive = false;
          }
        }
      }
    }

    // 3. Advance frame-level local movement prediction (60fps responsive!)
    const canMove =
      !serverMe.downed &&
      !serverMe.ziplineRide &&
      !input.blocked &&
      !serverMe.openChestKey &&
      serverMe.openPanel === 'none';

    const res = resolvePlayerMovementShared({
      x: this.predX,
      z: this.predZ,
      floor: this.predFloor,
      diving: this.predDiving,
      mx: canMove ? input.mx : 0,
      mz: canMove ? input.mz : 0,
      diveHeld: canMove && input.diveHeld,
      equipment: serverMe.equipment,
      dt,
      nav: snapshot.nav,
      islands: snapshot.islands,
      getTile,
    });
    this.predX = res.x;
    this.predZ = res.z;
    this.predVx = res.vx;
    this.predVz = res.vz;
    this.predFloor = res.floor;
    this.predInWater = res.inWater;
    this.predDiving = res.diving;
    this.predOnIsland = res.onIsland;

    if (res.moved) {
      this.predWalkPhase += dt * (this.predInWater ? 5.5 : 8.5);
      if (Math.abs(input.mx) > 0.1) this.predFacingX = input.mx >= 0 ? 1 : -1;
    } else {
      // Gently align idle aim facing
      const dxAim = input.aimX - this.predX;
      if (Math.abs(dxAim) > 0.2) this.predFacingX = dxAim >= 0 ? 1 : -1;
    }
    this.predAimAngle = Math.atan2(input.aimZ - this.predZ, input.aimX - this.predX);

    // 4. Decay visual reconciliation offset smoothly (~110ms time constant)
    const decay = Math.exp(-dt * 14);
    this.errX *= decay;
    this.errZ *= decay;
    if (Math.abs(this.errX) < 0.002) this.errX = 0;
    if (Math.abs(this.errZ) < 0.002) this.errZ = 0;

    // 5. Advance immediate local spear swing & hook prediction
    if (this.localSpearSwing > 0) this.localSpearSwing = Math.max(0, this.localSpearSwing - dt);
    if (this.localSpearCooldown > 0) this.localSpearCooldown = Math.max(0, this.localSpearCooldown - dt);

    let effectiveHook: HookState = serverMe.hook;
    if (this.localHookActive) {
      const now = performance.now();
      if (now > this.localHookExpireAt || serverMe.downed || serverMe.buildMode !== 'none') {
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
      onIsland: this.predOnIsland,
      walkPhase: this.predWalkPhase,
      facingX: this.predFacingX,
      aimAngle: this.predAimAngle,
      spearSwing: Math.max(this.localSpearSwing, serverMe.spearSwing),
      hook: effectiveHook,
      moving: res.moved,
    };
  }
}
