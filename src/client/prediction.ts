import {
  DT_FIXED,
  HOOK_STATS,
  SPEAR_STATS,
  advanceHookCharge,
  getHookArcHeight,
  getHookFlightDuration,
  getHookThrowDistance,
  localToOceanWorld,
  oceanWorldToLocal,
  sampleHookFlightHeight,
  tileKey,
  tileToWorld,
} from '../shared/constants.js';
import {
  MAX_CLIENT_INPUT_DT,
  PX_PER_METER,
  resolvePlayerMovementShared,
  resolvePlayerMovementWorldShared,
  type IslandCollider,
} from '../shared/systems/collision.js';
import type {
  ContainerSlot,
  FloorLevel,
  GameSnapshot,
  HookPhase,
  HookState,
  ItemId,
  NavigationState,
  PlayerState,
  SurfaceZone,
  TileState,
} from '../shared/types.js';
import type { NetTelemetryRecorder } from './telemetry.js';

export interface PendingDropState {
  itemId: ItemId;
  lastServerQty: number;
  pendingQty: number;
  issuedAt: number;
}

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
  worldX: number;
  worldZ: number;
  coordSpace: 'raft' | 'island';
  onIslandId: string | null;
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
/** Pixel-calibrated convergence thresholds (PX_PER_METER = 48): <2px ignore, 2..48px smooth damp, >48px hard snap */
export const IGNORE_ERR_PX = 2.0;
export const HARD_SNAP_ERR_PX = 48.0;
const IGNORE_ERR_METERS = IGNORE_ERR_PX / PX_PER_METER;
const HARD_SNAP_METERS = HARD_SNAP_ERR_PX / PX_PER_METER;
const STOP_LOCK_GRACE_MS = 420;

export const SAIL_STEP_RAD = Math.PI / 4;
export const SAIL_OPTIMISTIC_TTL_MS = 2400;

export function normalizeAngleRad(angle: number): number {
  const twoPi = Math.PI * 2;
  return ((angle % twoPi) + twoPi) % twoPi;
}

/** Shortest signed angular delta from `from` to `to` in [-PI, PI] (handles 315° -> 0° wrapping). */
export function shortestAngleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function dampAngleRad(from: number, to: number, dt: number, rate = 18): number {
  const delta = shortestAngleDelta(from, to);
  const blend = 1 - Math.exp(-Math.max(0, dt) * rate);
  return normalizeAngleRad(from + delta * blend);
}

interface SailOptimisticState {
  key: string;
  lastAuthRot: number;
  lastAuthToggle: boolean;
  pendingRotSteps: number;
  pendingToggle: boolean | null;
  issuedAt: number;
}
const SURFACE_DEBOUNCE_MS = 180;
const DIVE_TOGGLE_GRACE_MS = 280;

/**
 * 3-Stage Authoritative Client-Side Prediction & Reconciliation Pipeline:
 * 1. Dual-Frame Prediction:
 *    - On raft / in water: raft-local coordinates (x, z)
 *    - Ashore on island: strictly stationary world/island coordinates (wx, wz) — ZERO raft-drift leakage!
 * 2. True Sequence + dt Reconciliation:
 *    - Drops inputs with seq <= lastAckSeq
 *    - Replays remaining unacked inputs + current unsent frame dt from authoritative server state
 *    - Pixel-calibrated error convergence: <2px ignore, 2~48px smooth exponential damping, >48px hard snap
 * 3. Immediate Stop-Lock & Smooth Visual Output (zero rubberband, zero post-release twitch under 80-150ms RTT)
 */
export class LocalPlayerPredictor {
  private initialized = false;
  private coordSpace: 'raft' | 'island' = 'raft';
  private boundIslandId: string | null = null;

  // Raft-local logical position (authoritative when coordSpace === 'raft')
  private predX = 0;
  private predZ = 0;
  // Stationary ocean-world position (authoritative when coordSpace === 'island')
  private predWx = 0;
  private predWz = 0;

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

  // Visual error offset in the CURRENT coordSpace (decayed smoothly to zero without overshoot)
  private errX = 0;
  private errZ = 0;

  // Strict monotonic tick/seq tracking (discards stale/reordered server packets)
  private lastReconciledTick = -1;
  private lastAckSeq = 0;
  private lastRecordedSeq = 0;
  private lastRaftHeading = 0;
  private lastRaftX = 0;
  private lastRaftZ = 0;
  private pending: PendingInput[] = [];

  // Tracks exact unsent movement dt accumulated between 20Hz uplink ticks so 60fps render
  // and 20Hz pending replay stay 100% phase-locked (eliminates periodic 0..11px pullback!)
  private unsentMoveDt = 0;
  private unsentMx = 0;
  private unsentMz = 0;

  // Immediate key-release stop lock (prevents in-flight older snapshots from dragging player backward!)
  private stopLocked = false;
  private stopLockSeq = 0;
  private stopLockAtMs = 0;
  private wasMovingInput = false;

  // Surface / dive state transition debounce & mutual exclusion lock
  private diveLockUntilMs = 0;
  private divePendingUntilMs = 0;
  private desiredDiving = false;

  // Optional toggleable telemetry recorder
  private telemetry: NetTelemetryRecorder | null = null;

  // Optimistic inventory drop feedback (deduct immediately, reconcile when authoritative snapshot catches up)
  private pendingDrops = new Map<number, PendingDropState>();
  // Optimistic sail orientation / furl state (client-side +45° per E; authoritative reconciliation with shortest path)
  private sailOverrides = new Map<string, SailOptimisticState>();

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
  private localHookY = 0.72;
  private localHookZ = 0;
  private localHookFlightT = 0;
  private localHookFlightDur = 0.35;
  private localHookFlightDist = 2.4;
  private localHookServerSeenCast = false;
  private localHookExpireAt = 0;
  private localHookReleaseAt = 0;
  private localHookId: HookId = 'hookPlastic';
  // Per-cast generation tracking so stale snapshots from the previous cast never hijack/stutter the next cast
  private lastServerHookCastId = 0;
  private lastServerHookPhase: HookPhase = 'idle';
  private localHookIgnoredCastId = -1;
  private localHookMatchedCastId: number | null = null;

  // Cached tile lookup map rebuilt only when snapshot tiles reference changes
  private cachedTilesRef: TileState[] | null = null;
  private tileMap = new Map<string, TileState>();

  constructor(telemetry?: NetTelemetryRecorder) {
    this.telemetry = telemetry ?? null;
  }

  setTelemetry(telemetry: NetTelemetryRecorder | null): void {
    this.telemetry = telemetry;
  }

  getCoordSpace(): 'raft' | 'island' {
    return this.coordSpace;
  }

  reset(): void {
    this.initialized = false;
    this.coordSpace = 'raft';
    this.boundIslandId = null;
    this.predVx = 0;
    this.predVz = 0;
    this.errX = 0;
    this.errZ = 0;
    this.pending = [];
    this.unsentMoveDt = 0;
    this.unsentMx = 0;
    this.unsentMz = 0;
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
    this.localHookCharge = 0;
    this.localHookServerSeenCast = false;
    this.localHookReleaseAt = 0;
    this.lastServerHookCastId = 0;
    this.lastServerHookPhase = 'idle';
    this.localHookIgnoredCastId = -1;
    this.localHookMatchedCastId = null;
    this.pendingDrops.clear();
    this.sailOverrides.clear();
  }

  hasPendingDrops(): boolean {
    return this.pendingDrops.size > 0;
  }

  hasDisplayOverrides(): boolean {
    return this.pendingDrops.size > 0 || this.sailOverrides.size > 0;
  }

  /**
   * Record an optimistic item drop from a hotbar/backpack slot.
   * Returns the actual quantity deducted locally (respecting previous unacked drops on the same slot).
   */
  queueLocalDrop(
    serverMe: PlayerState,
    slotIndex: number,
    requestedQty: number | 'all',
    nowMs = performance.now()
  ): { qty: number; itemId: ItemId } | null {
    const slot = serverMe.inventory[slotIndex];
    if (!slot || slot.qty <= 0) return null;
    const existing = this.pendingDrops.get(slotIndex);
    let state: PendingDropState;
    if (existing && existing.itemId === slot.itemId) {
      state = existing;
    } else {
      state = {
        itemId: slot.itemId,
        lastServerQty: slot.qty,
        pendingQty: 0,
        issuedAt: nowMs,
      };
      this.pendingDrops.set(slotIndex, state);
    }
    const available = Math.max(0, slot.qty - state.pendingQty);
    if (available <= 0) return null;
    const qty = requestedQty === 'all' ? available : Math.min(Math.max(1, Math.floor(requestedQty)), available);
    if (qty <= 0) return null;
    state.pendingQty += qty;
    state.issuedAt = nowMs;
    return { qty, itemId: slot.itemId };
  }

  private reconcilePendingDrops(serverMe: PlayerState, nowMs: number): void {
    if (this.pendingDrops.size === 0) return;
    for (const [slotIndex, state] of this.pendingDrops.entries()) {
      if (nowMs - state.issuedAt > 2600) {
        this.pendingDrops.delete(slotIndex);
        continue;
      }
      const slot = serverMe.inventory[slotIndex];
      if (!slot || slot.itemId !== state.itemId || slot.qty <= 0) {
        this.pendingDrops.delete(slotIndex);
        continue;
      }
      if (slot.qty < state.lastServerQty) {
        const acked = state.lastServerQty - slot.qty;
        state.pendingQty = Math.max(0, state.pendingQty - acked);
        state.lastServerQty = slot.qty;
      } else if (slot.qty > state.lastServerQty) {
        // Server refilled/changed the stack (e.g. craft/swap): trust authority.
        state.lastServerQty = slot.qty;
      }
      if (state.pendingQty <= 0) {
        this.pendingDrops.delete(slotIndex);
      }
    }
  }

  private getPreviewInventory(me: PlayerState): ContainerSlot[] {
    if (this.pendingDrops.size === 0) return me.inventory;
    const inv = me.inventory.map((s) => (s ? { ...s } : null));
    for (const [slotIndex, state] of this.pendingDrops.entries()) {
      const slot = inv[slotIndex];
      if (!slot || slot.itemId !== state.itemId) continue;
      const qty = slot.qty - state.pendingQty;
      inv[slotIndex] = qty > 0 ? { ...slot, qty } : null;
    }
    return inv;
  }

  /** Add an optimistic +45° / unfold step on the nearest sail within interact range. */
  optimisticSailInteract(
    snapshot: GameSnapshot,
    me: PlayerState,
    nowMs = performance.now()
  ): boolean {
    let best: TileState | null = null;
    let bestD = 2.6;
    for (let i = 0; i < snapshot.tiles.length; i++) {
      const t = snapshot.tiles[i];
      if (!t.station) continue;
      const wc = tileToWorld(t.gx, t.gz);
      const d = Math.hypot(wc.x - me.x, wc.z - me.z);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    if (!best || best.station !== 'sail') return false;
    const key = tileKey(best.gx, best.gz, best.floor);
    let state = this.sailOverrides.get(key);
    if (!state) {
      state = {
        key,
        lastAuthRot: normalizeAngleRad(best.stationRotation),
        lastAuthToggle: best.stationToggle,
        pendingRotSteps: 0,
        pendingToggle: null,
        issuedAt: nowMs,
      };
      this.sailOverrides.set(key, state);
    }
    const curToggle = state.pendingToggle !== null ? state.pendingToggle : state.lastAuthToggle;
    if (!curToggle) {
      state.pendingToggle = true;
    } else {
      state.pendingRotSteps += 1;
    }
    state.issuedAt = nowMs;
    return true;
  }

  /** Optimistically furl the nearest active sail within Shift+interact range. */
  optimisticFoldSail(snapshot: GameSnapshot, me: PlayerState, nowMs = performance.now()): boolean {
    let best: TileState | null = null;
    let bestD = 3.0;
    for (let i = 0; i < snapshot.tiles.length; i++) {
      const t = snapshot.tiles[i];
      if (t.station !== 'sail' || !t.stationToggle) continue;
      const wc = tileToWorld(t.gx, t.gz);
      const d = Math.hypot(wc.x - me.x, wc.z - me.z);
      if (d <= bestD) {
        bestD = d;
        best = t;
      }
    }
    if (!best) return false;
    const key = tileKey(best.gx, best.gz, best.floor);
    let state = this.sailOverrides.get(key);
    if (!state) {
      state = {
        key,
        lastAuthRot: normalizeAngleRad(best.stationRotation),
        lastAuthToggle: best.stationToggle,
        pendingRotSteps: 0,
        pendingToggle: null,
        issuedAt: nowMs,
      };
      this.sailOverrides.set(key, state);
    }
    state.pendingToggle = false;
    state.issuedAt = nowMs;
    return true;
  }

  private getSailOptimisticTransform(state: SailOptimisticState): { rotation: number; toggle: boolean } {
    return {
      rotation: normalizeAngleRad(state.lastAuthRot + state.pendingRotSteps * SAIL_STEP_RAD),
      toggle: state.pendingToggle !== null ? state.pendingToggle : state.lastAuthToggle,
    };
  }

  getOptimisticSailState(key: string): { rotation: number; toggle: boolean } | null {
    const state = this.sailOverrides.get(key);
    if (!state) return null;
    return this.getSailOptimisticTransform(state);
  }

  private reconcileSailOverrides(
    snapshot: GameSnapshot,
    headingJumped: boolean,
    nowMs: number
  ): void {
    if (this.sailOverrides.size === 0) return;
    for (const [key, state] of this.sailOverrides.entries()) {
      if (headingJumped || nowMs - state.issuedAt > SAIL_OPTIMISTIC_TTL_MS) {
        this.sailOverrides.delete(key);
        continue;
      }
      const tile = snapshot.tiles.find((t) => tileKey(t.gx, t.gz, t.floor) === key);
      if (!tile || tile.station !== 'sail') {
        this.sailOverrides.delete(key);
        continue;
      }
      if (tile.stationToggle !== state.lastAuthToggle) {
        state.lastAuthToggle = tile.stationToggle;
        if (state.pendingToggle === tile.stationToggle) state.pendingToggle = null;
      }
      const authRot = normalizeAngleRad(tile.stationRotation);
      const delta = shortestAngleDelta(state.lastAuthRot, authRot);
      if (Math.abs(delta) > 0.01) {
        if (state.pendingRotSteps > 0) {
          const steps = Math.round(delta / SAIL_STEP_RAD);
          if (steps > 0) state.pendingRotSteps = Math.max(0, state.pendingRotSteps - steps);
          else state.pendingRotSteps = 0;
        }
        state.lastAuthRot = authRot;
      }
      if (state.pendingRotSteps === 0 && state.pendingToggle === null) {
        this.sailOverrides.delete(key);
      }
    }
  }

  /** Shallow snapshot copy with optimistic drop + sail overlays applied for render/UI feedback. */
  applyInventoryPreview(snapshot: GameSnapshot, localPlayerId: string): GameSnapshot {
    const hasDrops = this.pendingDrops.size > 0;
    const hasSails = this.sailOverrides.size > 0;
    if (!hasDrops && !hasSails) return snapshot;
    let changed = false;
    let players = snapshot.players;
    if (hasDrops) {
      players = snapshot.players.map((p) => {
        if (p.id !== localPlayerId) return p;
        changed = true;
        return { ...p, inventory: this.getPreviewInventory(p) };
      });
    }
    let tiles = snapshot.tiles;
    if (hasSails) {
      let tilesChanged = false;
      tiles = snapshot.tiles.map((t) => {
        if (t.station !== 'sail') return t;
        const st = this.sailOverrides.get(tileKey(t.gx, t.gz, t.floor));
        if (!st) return t;
        const next = this.getSailOptimisticTransform(st);
        tilesChanged = true;
        return { ...t, stationToggle: next.toggle, stationRotation: next.rotation };
      });
      if (tilesChanged) changed = true;
      else tiles = snapshot.tiles;
    }
    if (!changed) return snapshot;
    return { ...snapshot, players, tiles };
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

  private switchCoordSpace(
    nextSpace: 'raft' | 'island',
    islandId: string | null,
    nav: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>,
    nowMs: number
  ): void {
    if (this.coordSpace === nextSpace) {
      this.boundIslandId = islandId;
      return;
    }
    const prevSpace = this.coordSpace;
    if (nextSpace === 'island') {
      // Capture current visual world position cleanly into island-stationary frame
      const wp = localToOceanWorld(
        this.predX + this.errX,
        this.predZ + this.errZ,
        nav.raftX,
        nav.raftZ,
        nav.raftHeading
      );
      this.predWx = wp.wx;
      this.predWz = wp.wz;
      this.errX = 0;
      this.errZ = 0;
    } else {
      // Project current visual world position cleanly back into raft-local frame
      const loc = oceanWorldToLocal(
        this.predWx + this.errX,
        this.predWz + this.errZ,
        nav.raftX,
        nav.raftZ,
        nav.raftHeading
      );
      this.predX = loc.lx;
      this.predZ = loc.lz;
      this.errX = 0;
      this.errZ = 0;
    }
    this.coordSpace = nextSpace;
    this.boundIslandId = islandId;
    this.telemetry?.recordCoordSwitch(prevSpace, nextSpace, islandId, this.predWx, this.predWz, nowMs);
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
      if (Math.abs(mx) <= 0.01 && Math.abs(mz) <= 0.01 && this.stopLocked) {
        this.stopLockSeq = Math.max(this.stopLockSeq, seq);
      }
      return;
    }
    const clampedDt = Math.min(MAX_CLIENT_INPUT_DT, dt);
    this.pending.push({ seq, mx, mz, dt: clampedDt, diveHeld });
    // Consume the corresponding portion of unsent local frame time (phase-locked!)
    this.unsentMoveDt = Math.max(0, this.unsentMoveDt - clampedDt);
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
    this.unsentMoveDt = 0;
    this.unsentMx = 0;
    this.unsentMz = 0;
    this.stopLocked = true;
    this.stopLockSeq = Math.max(this.stopLockSeq, stopSeq ?? this.lastRecordedSeq);
    this.stopLockAtMs = nowMs;
    this.wasMovingInput = false;
    // Absorb tiny residual error cleanly into the logical anchor so there is zero post-stop creep
    if (Math.hypot(this.errX, this.errZ) < 0.22) {
      if (this.coordSpace === 'island') {
        this.predWx += this.errX;
        this.predWz += this.errZ;
      } else {
        this.predX += this.errX;
        this.predZ += this.errZ;
      }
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

  /** Whether the local predicted hook is currently reeling back. */
  isLocalHookReeling(): boolean {
    return this.localHookActive && this.localHookPhase === 'reeling';
  }

  private getHeldHookIdFromServer(serverMe: PlayerState): HookId | null {
    const item = serverMe.inventory[serverMe.selectedHotbar];
    if (
      item &&
      (item.itemId === 'hookPlastic' ||
        item.itemId === 'hookScrap' ||
        item.itemId === 'hookTitanium')
    ) {
      return item.itemId;
    }
    return null;
  }

  private adoptServerHook(serverHook: HookState, nowMs: number, heldHookId: HookId | null): void {
    const serverCastId = serverHook.castId ?? 0;
    if (heldHookId) this.localHookId = heldHookId;
    this.localHookActive = true;
    this.localHookPhase = serverHook.phase;
    this.localHookCharge = serverHook.charge;
    this.localHookX = serverHook.x;
    this.localHookY = serverHook.y;
    this.localHookZ = serverHook.z;
    this.localHookStartX = serverHook.startX;
    this.localHookStartZ = serverHook.startZ;
    this.localHookTargetX = serverHook.targetX;
    this.localHookTargetZ = serverHook.targetZ;
    this.localHookFlightT = serverHook.flightT;
    this.localHookFlightDur = Math.max(0.18, serverHook.flightDuration);
    this.localHookFlightDist = Math.hypot(
      serverHook.targetX - serverHook.startX,
      serverHook.targetZ - serverHook.startZ
    );
    this.localHookMatchedCastId = serverCastId;
    this.localHookServerSeenCast = serverHook.phase === 'flying' || serverHook.phase === 'reeling';
    this.localHookExpireAt = nowMs + (serverHook.phase === 'charging' ? 3000 : 2600);
  }

  /** Trigger immediate local hook charge on pointerdown (frame 0). */
  startLocalHookCharge(hookId: HookId, aimAngle: number, nowMs = performance.now()): void {
    if (this.predDiving) return;
    if (this.localHookActive && (this.localHookPhase === 'flying' || this.localHookPhase === 'reeling')) {
      return;
    }
    // Guard against in-flight snapshots from the previous cast hijacking this new cast
    if (this.lastServerHookPhase !== 'idle') {
      this.localHookIgnoredCastId = Math.max(this.localHookIgnoredCastId, this.lastServerHookCastId);
    }
    this.localHookId = hookId;
    this.localHookActive = true;
    this.localHookPhase = 'charging';
    this.localHookCharge = 0.08;
    this.localHookServerSeenCast = false;
    this.localHookMatchedCastId = null;
    this.localHookX = this.predX + this.errX;
    this.localHookY = 0.72;
    this.localHookZ = this.predZ + this.errZ;
    this.predAimAngle = aimAngle;
    this.localHookExpireAt = nowMs + 3000;
  }

  /** Trigger immediate local hook release/flight on pointerup (frame 0). */
  releaseLocalHook(aimX: number, aimZ: number, nowMs = performance.now()): boolean {
    if (!this.localHookActive || this.localHookPhase !== 'charging') return false;
    const ox = this.predX + this.errX;
    const oz = this.predZ + this.errZ;
    const dist = getHookThrowDistance(this.localHookId, this.localHookCharge);
    const ang = Math.atan2(aimZ - oz, aimX - ox);
    this.localHookStartX = ox;
    this.localHookStartZ = oz;
    this.localHookTargetX = ox + Math.cos(ang) * dist;
    this.localHookTargetZ = oz + Math.sin(ang) * dist;
    this.localHookFlightDist = dist;
    this.localHookFlightT = 0;
    this.localHookFlightDur = getHookFlightDuration(this.localHookId, dist);
    this.localHookX = ox;
    this.localHookZ = oz;
    this.localHookY = 0.72;
    this.localHookServerSeenCast = false;
    this.localHookReleaseAt = nowMs;
    this.localHookPhase = 'flying';
    this.localHookExpireAt = nowMs + Math.round(this.localHookFlightDur * 1000) + 1200;
    return true;
  }

  /** Cancel local hook prediction (right-click or switching item/build mode). */
  cancelLocalHook(): void {
    if (this.lastServerHookPhase !== 'idle' || this.localHookMatchedCastId !== null) {
      this.localHookIgnoredCastId = Math.max(
        this.localHookIgnoredCastId,
        this.lastServerHookCastId,
        this.localHookMatchedCastId ?? -1
      );
    }
    this.localHookActive = false;
    this.localHookPhase = 'idle';
    this.localHookCharge = 0;
    this.localHookServerSeenCast = false;
    this.localHookMatchedCastId = null;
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
   * Optional `renderNav` projects island-bound world coordinates using renderer's smoothRaftX/Z so
   * players ashore stay pixel-locked to the island mesh with zero stutter!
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
    nowMs = performance.now(),
    renderNav?: Pick<NavigationState, 'raftX' | 'raftZ' | 'raftHeading'>
  ): PredictedLocalState {
    const tiles = this.ensureTileMap(snapshot.tiles);
    const getTile = (gx: number, gz: number, fl: FloorLevel) => tiles.get(tileKey(gx, gz, fl));
    const projNav = renderNav ?? snapshot.nav;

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

    // Helper: authoritative server world position (prefer explicit worldX/worldZ when present)
    const getServerWorldPos = (): { wx: number; wz: number } => {
      if (
        typeof serverMe.worldX === 'number' &&
        typeof serverMe.worldZ === 'number' &&
        Number.isFinite(serverMe.worldX) &&
        Number.isFinite(serverMe.worldZ)
      ) {
        return { wx: serverMe.worldX, wz: serverMe.worldZ };
      }
      return localToOceanWorld(
        serverMe.x,
        serverMe.z,
        snapshot.nav.raftX,
        snapshot.nav.raftZ,
        snapshot.nav.raftHeading
      );
    };

    // 1. Initialize on first snapshot
    if (!this.initialized) {
      this.initialized = true;
      this.predX = serverMe.x;
      this.predZ = serverMe.z;
      const swp = getServerWorldPos();
      this.predWx = swp.wx;
      this.predWz = swp.wz;
      this.predVx = 0;
      this.predVz = 0;
      this.predFloor = serverMe.floor;
      this.predInWater = serverMe.inWater;
      this.predDiving = serverMe.diving;
      const initProbe = resolvePlayerMovementShared({
        x: serverMe.x,
        z: serverMe.z,
        floor: serverMe.floor,
        diving: serverMe.diving,
        mx: 0,
        mz: 0,
        equipment: serverMe.equipment,
        dt: 0,
        nav: snapshot.nav,
        islands: snapshot.islands,
        getTile,
      });
      this.predSurface = initProbe.surface;
      this.predOnIsland = initProbe.onIsland;
      if (initProbe.onIsland) {
        this.coordSpace = 'island';
        this.boundIslandId = initProbe.onIsland.island.id;
      } else {
        this.coordSpace = 'raft';
        this.boundIslandId = null;
      }
      this.predWalkPhase = serverMe.walkPhase;
      this.predFacingX = serverMe.facingX;
      this.predAimAngle = serverMe.aimAngle;
      this.lastRaftHeading = snapshot.nav.raftHeading;
      this.lastRaftX = snapshot.nav.raftX;
      this.lastRaftZ = snapshot.nav.raftZ;
      this.lastReconciledTick = snapshot.tick;
      this.lastAckSeq = serverMe.lastAckSeq ?? serverMe.lastProcessedInput ?? 0;
      this.errX = 0;
      this.errZ = 0;
    }

    // 2. Authoritative reconciliation ONLY on strictly newer server ticks (drop stale/out-of-order!)
    if (snapshot.tick > this.lastReconciledTick) {
      this.lastReconciledTick = snapshot.tick;
      const headingJumped = Math.abs(snapshot.nav.raftHeading - this.lastRaftHeading) > 0.1;
      this.reconcileSailOverrides(snapshot, headingJumped, nowMs);
      const raftWarped =
        Math.hypot(snapshot.nav.raftX - this.lastRaftX, snapshot.nav.raftZ - this.lastRaftZ) > 12;
      this.lastRaftHeading = snapshot.nav.raftHeading;
      this.lastRaftX = snapshot.nav.raftX;
      this.lastRaftZ = snapshot.nav.raftZ;

      const rawAck = serverMe.lastAckSeq ?? serverMe.lastProcessedInput ?? 0;
      if (rawAck > this.lastAckSeq) {
        this.lastAckSeq = rawAck;
      }
      const ackSeq = this.lastAckSeq;
      const seqLag = Math.max(0, this.lastRecordedSeq - ackSeq);
      this.telemetry?.recordSeqLag(this.lastRecordedSeq, ackSeq);

      if (ackSeq > 0) {
        let dropCount = 0;
        while (dropCount < this.pending.length && this.pending[dropCount].seq <= ackSeq) {
          dropCount++;
        }
        if (dropCount > 0) this.pending.splice(0, dropCount);
      }

      if (headingJumped || raftWarped || serverMe.downed || serverMe.ziplineRide) {
        // Discrete server-driven teleport/rotation: snap cleanly with zero residual offset
        this.predX = serverMe.x;
        this.predZ = serverMe.z;
        const swp = getServerWorldPos();
        this.predWx = swp.wx;
        this.predWz = swp.wz;
        this.predVx = 0;
        this.predVz = 0;
        this.predFloor = serverMe.floor;
        this.predInWater = serverMe.inWater;
        this.predDiving = serverMe.diving;
        this.errX = 0;
        this.errZ = 0;
        this.pending = [];
        this.unsentMoveDt = 0;
        this.stopLocked = false;
        this.coordSpace = serverMe.onIslandId ? 'island' : 'raft';
        this.boundIslandId = serverMe.onIslandId ?? null;
      } else {
        const waitingForStopAck =
          this.stopLocked &&
          !hasMoveInput &&
          ackSeq < this.stopLockSeq &&
          nowMs - this.stopLockAtMs < STOP_LOCK_GRACE_MS;

        if (!waitingForStopAck) {
          // Replay ONLY unacknowledged inputs (+ current unsent frame dt) from authoritative server state
          const swp = getServerWorldPos();
          let rx = serverMe.x;
          let rz = serverMe.z;
          let rWx = swp.wx;
          let rWz = swp.wz;
          let rFloor = serverMe.floor;
          let rDiving =
            nowMs < this.divePendingUntilMs && serverMe.inWater ? this.desiredDiving : serverMe.diving;
          let rInWater = serverMe.inWater;
          let rSurface: SurfaceZone = serverMe.surface ?? this.predSurface;
          let rIsland: IslandCollider | null = null;
          let rInIslandSpace = Boolean(serverMe.onIslandId) && !rInWater && rFloor === 0;

          const replayStep = (rmx: number, rmz: number, rdt: number) => {
            if (rInIslandSpace) {
              const wres = resolvePlayerMovementWorldShared({
                wx: rWx,
                wz: rWz,
                mx: rmx,
                mz: rmz,
                raftHeading: snapshot.nav.raftHeading,
                dt: rdt,
                nav: snapshot.nav,
                islands: snapshot.islands,
                getTile,
              });
              rWx = wres.wx;
              rWz = wres.wz;
              rx = wres.x;
              rz = wres.z;
              rFloor = wres.floor;
              rDiving = wres.diving;
              rInWater = wres.inWater;
              rSurface = wres.surface;
              rIsland = wres.onIsland;
              rInIslandSpace = wres.onIsland !== null;
            } else {
              const res = resolvePlayerMovementShared({
                x: rx,
                z: rz,
                floor: rFloor,
                diving: rDiving,
                mx: rmx,
                mz: rmz,
                diveHeld: false,
                equipment: serverMe.equipment,
                dt: rdt,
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
              const wp = localToOceanWorld(rx, rz, snapshot.nav.raftX, snapshot.nav.raftZ, snapshot.nav.raftHeading);
              rWx = wp.wx;
              rWz = wp.wz;
              rInIslandSpace = res.onIsland !== null && !res.inWater && res.floor === 0;
            }
          };

          if (!this.stopLocked || hasMoveInput) {
            for (let i = 0; i < this.pending.length; i++) {
              const inp = this.pending[i];
              if (inp.dt <= 0) continue;
              replayStep(inp.mx, inp.mz, inp.dt);
            }
            // Replay current in-flight unsent render delta so variable-FPS prediction & 20Hz queue stay phase-locked!
            if (this.unsentMoveDt > 1e-4 && Math.hypot(this.unsentMx, this.unsentMz) > 0.01) {
              replayStep(this.unsentMx, this.unsentMz, Math.min(DT_FIXED * 2, this.unsentMoveDt));
            } else if (this.pending.length === 0) {
              replayStep(0, 0, 0);
            }
          } else {
            // Stopped & server acked stop: drop lingering pending inputs
            this.pending.length = 0;
            this.unsentMoveDt = 0;
            replayStep(0, 0, 0);
          }

          // Align coordinate space cleanly if authoritative replay crossed raft <-> island boundary
          const targetSpace: 'raft' | 'island' = rInIslandSpace ? 'island' : 'raft';
          const targetIslandId = rIsland ? (rIsland as IslandCollider).island.id : null;
          if (targetSpace !== this.coordSpace) {
            this.switchCoordSpace(targetSpace, targetIslandId, snapshot.nav, nowMs);
          } else {
            this.boundIslandId = targetIslandId;
          }

          // Compare in the authoritative coordinate space (world space on island, raft-local on raft/water)
          const predBaseX = this.coordSpace === 'island' ? this.predWx : this.predX;
          const predBaseZ = this.coordSpace === 'island' ? this.predWz : this.predZ;
          const authX = this.coordSpace === 'island' ? rWx : rx;
          const authZ = this.coordSpace === 'island' ? rWz : rz;
          const curVisX = predBaseX + this.errX;
          const curVisZ = predBaseZ + this.errZ;
          const errDist = Math.hypot(authX - predBaseX, authZ - predBaseZ);

          // Exact pixel-calibrated convergence policy:
          // < 2px: ignore; 2px ~ 48px: smooth damping catch-up; > 48px: hard snap
          if (errDist > HARD_SNAP_METERS) {
            if (this.coordSpace === 'island') {
              this.predWx = authX;
              this.predWz = authZ;
            } else {
              this.predX = authX;
              this.predZ = authZ;
            }
            this.errX = 0;
            this.errZ = 0;
            this.telemetry?.recordPullback('hard', errDist, this.coordSpace, seqLag, nowMs);
          } else if (errDist >= IGNORE_ERR_METERS) {
            if (this.coordSpace === 'island') {
              this.predWx = authX;
              this.predWz = authZ;
            } else {
              this.predX = authX;
              this.predZ = authZ;
            }
            // Absorb into smooth visual offset so visual position NEVER snaps backward on reconciliation frame!
            this.errX = curVisX - authX;
            this.errZ = curVisZ - authZ;
            // Clamp visual offset magnitude so smooth catch-up never exceeds 48px
            const visOff = Math.hypot(this.errX, this.errZ);
            if (visOff > HARD_SNAP_METERS) {
              const s = HARD_SNAP_METERS / visOff;
              this.errX *= s;
              this.errZ *= s;
            }
            this.telemetry?.recordPullback('smooth', errDist, this.coordSpace, seqLag, nowMs);
          }

          this.predFloor = rFloor;
          this.predInWater = rInWater;
          this.predDiving = rDiving;
          this.predSurface = rSurface;
          this.predOnIsland = rIsland;
        }
      }
    }

    this.reconcilePendingDrops(serverMe, nowMs);

    // 3. Frame-level local simulation (60fps) in the active coordinate frame
    let frameMoved = false;
    const stepDt = hasMoveInput ? dt : 0;
    if (hasMoveInput) {
      this.unsentMoveDt = Math.min(DT_FIXED * 2, this.unsentMoveDt + dt);
      this.unsentMx = effMx;
      this.unsentMz = effMz;
    }

    if (this.coordSpace === 'island') {
      // Strictly world/island-space movement — ZERO raft drift velocity contamination!
      const wres = resolvePlayerMovementWorldShared({
        wx: this.predWx,
        wz: this.predWz,
        mx: effMx,
        mz: effMz,
        raftHeading: projNav.raftHeading,
        dt: stepDt,
        nav: projNav,
        islands: snapshot.islands,
        getTile,
      });
      this.predWx = wres.wx;
      this.predWz = wres.wz;
      this.predX = wres.x;
      this.predZ = wres.z;
      this.predVx = hasMoveInput ? wres.vx : 0;
      this.predVz = hasMoveInput ? wres.vz : 0;
      this.predFloor = wres.floor;
      this.predInWater = wres.inWater;
      this.predDiving = wres.diving;
      this.predSurface = wres.surface;
      this.predOnIsland = wres.onIsland;
      frameMoved = wres.moved;

      if (!wres.onIsland) {
        this.switchCoordSpace('raft', null, projNav, nowMs);
      } else {
        this.boundIslandId = wres.onIsland.island.id;
      }
    } else {
      const res = resolvePlayerMovementShared({
        x: this.predX,
        z: this.predZ,
        floor: this.predFloor,
        diving: this.predDiving,
        mx: effMx,
        mz: effMz,
        diveHeld: false,
        equipment: serverMe.equipment,
        dt: stepDt,
        nav: projNav,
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
      frameMoved = res.moved;

      const wp = localToOceanWorld(this.predX, this.predZ, projNav.raftX, projNav.raftZ, projNav.raftHeading);
      this.predWx = wp.wx;
      this.predWz = wp.wz;

      if (res.onIsland && !res.inWater && res.floor === 0) {
        this.switchCoordSpace('island', res.onIsland.island.id, projNav, nowMs);
      }
    }

    // 4. Decay visual reconciliation offset smoothly (monotonic exponential damping, zero overshoot!)
    // While actively moving, gently cap backward visual decay so player never visibly walks backwards.
    const decayRate = hasMoveInput ? 10 : 12;
    const decay = Math.exp(-dt * decayRate);
    this.errX *= decay;
    this.errZ *= decay;
    if (Math.abs(this.errX) < 0.0015) this.errX = 0;
    if (Math.abs(this.errZ) < 0.0015) this.errZ = 0;

    // Project final visual coordinates into raft-local render space
    let visX: number;
    let visZ: number;
    let visWx: number;
    let visWz: number;
    if (this.coordSpace === 'island') {
      visWx = this.predWx + this.errX;
      visWz = this.predWz + this.errZ;
      const loc = oceanWorldToLocal(visWx, visWz, projNav.raftX, projNav.raftZ, projNav.raftHeading);
      visX = loc.lx;
      visZ = loc.lz;
    } else {
      visX = this.predX + this.errX;
      visZ = this.predZ + this.errZ;
      const wp = localToOceanWorld(visX, visZ, projNav.raftX, projNav.raftZ, projNav.raftHeading);
      visWx = wp.wx;
      visWz = wp.wz;
    }

    if (frameMoved && hasMoveInput) {
      this.predWalkPhase += dt * (this.predInWater ? 5.5 : 8.5);
      if (Math.abs(effMx) > 0.1) this.predFacingX = effMx >= 0 ? 1 : -1;
    } else {
      const dxAim = input.aimX - visX;
      if (Math.abs(dxAim) > 0.2) this.predFacingX = dxAim >= 0 ? 1 : -1;
    }
    this.predAimAngle = Math.atan2(input.aimZ - visZ, input.aimX - visX);

    // 5. Advance immediate local spear swing & hook prediction
    if (this.localSpearSwing > 0) this.localSpearSwing = Math.max(0, this.localSpearSwing - dt);
    if (this.localSpearCooldown > 0) this.localSpearCooldown = Math.max(0, this.localSpearCooldown - dt);

    const serverHook = serverMe.hook;
    const serverCastId = serverHook.castId ?? 0;
    this.lastServerHookCastId = serverCastId;
    this.lastServerHookPhase = serverHook.phase;
    const heldHookId = this.getHeldHookIdFromServer(serverMe);
    const canHoldCast =
      Boolean(heldHookId) &&
      !serverMe.downed &&
      serverMe.buildMode === 'none' &&
      !this.predDiving &&
      !serverMe.diving &&
      !serverMe.openChestKey;

    const isFreshServerCast = serverCastId > this.localHookIgnoredCastId;
    let serverMatchesCurrentCast =
      this.localHookMatchedCastId !== null
        ? serverCastId === this.localHookMatchedCastId
        : isFreshServerCast;
    const serverHasNewerCast =
      this.localHookMatchedCastId !== null && serverCastId > this.localHookMatchedCastId;

    // Seamless adoption: never let an active local hook fall back to raw 20Hz server stepping
    let adoptedThisFrame = false;
    if (!this.localHookActive && serverHook.phase !== 'idle' && isFreshServerCast) {
      if (
        !serverMe.downed &&
        serverMe.buildMode === 'none' &&
        (serverHook.phase !== 'charging' || (canHoldCast && input.hookHeld))
      ) {
        this.adoptServerHook(serverHook, nowMs, heldHookId);
        serverMatchesCurrentCast = true;
        adoptedThisFrame = true;
      }
    }

    let effectiveHook: HookState = serverHook;
    if (!this.localHookActive && serverHook.phase !== 'idle' && !isFreshServerCast) {
      // Hide stale snapshot from a previous cancelled/finished cast until server catches up
      effectiveHook = {
        ...serverHook,
        phase: 'idle',
        charge: 0,
        x: visX,
        y: 0.72,
        z: visZ,
      };
    }

    if (this.localHookActive) {
      const chargingHeld = this.localHookPhase === 'charging' && input.hookHeld;
      if (
        serverMe.downed ||
        serverMe.buildMode !== 'none' ||
        (!chargingHeld && nowMs > this.localHookExpireAt)
      ) {
        if (this.localHookMatchedCastId !== null) {
          this.localHookIgnoredCastId = Math.max(
            this.localHookIgnoredCastId,
            this.localHookMatchedCastId
          );
        }
        this.localHookActive = false;
        this.localHookPhase = 'idle';
        this.localHookServerSeenCast = false;
        this.localHookMatchedCastId = null;
        if (serverHook.phase !== 'idle' && !isFreshServerCast) {
          effectiveHook = { ...serverHook, phase: 'idle', charge: 0, x: visX, y: 0.72, z: visZ };
        }
      } else if (serverHasNewerCast && serverHook.phase !== 'idle') {
        // Server already transitioned into a newer cast (e.g., auto-chained after fast reel)
        this.localHookIgnoredCastId = Math.max(
          this.localHookIgnoredCastId,
          this.localHookMatchedCastId ?? -1
        );
        if (serverHook.phase !== 'charging' || (canHoldCast && input.hookHeld)) {
          this.adoptServerHook(serverHook, nowMs, heldHookId);
          serverMatchesCurrentCast = true;
          if (serverHook.phase === 'charging') {
            this.localHookCharge = advanceHookCharge(this.localHookId, this.localHookCharge, dt);
            this.localHookX = visX;
            this.localHookY = 0.72;
            this.localHookZ = visZ;
            effectiveHook = {
              ...serverHook,
              phase: 'charging',
              charge: this.localHookCharge,
              x: this.localHookX,
              y: this.localHookY,
              z: this.localHookZ,
            };
          } else {
            effectiveHook = {
              ...serverHook,
              phase: this.localHookPhase,
              x: this.localHookX,
              y: this.localHookY,
              z: this.localHookZ,
            };
          }
        } else {
          this.localHookActive = false;
          this.localHookPhase = 'idle';
          this.localHookServerSeenCast = false;
          this.localHookMatchedCastId = null;
        }
      } else if (this.localHookPhase === 'charging') {
        if (!canHoldCast) {
          if (serverHook.phase !== 'idle') {
            this.localHookIgnoredCastId = Math.max(this.localHookIgnoredCastId, serverCastId);
          }
          this.localHookActive = false;
          this.localHookPhase = 'idle';
          this.localHookServerSeenCast = false;
          this.localHookMatchedCastId = null;
          effectiveHook = { ...serverHook, phase: 'idle', charge: 0, x: visX, y: 0.72, z: visZ };
        } else if (!input.hookHeld && (!serverMatchesCurrentCast || serverHook.phase === 'idle')) {
          // Released locally (even if a stale previous-cast snapshot is still in flight!)
          this.releaseLocalHook(input.aimX, input.aimZ, nowMs);
        } else if (
          serverMatchesCurrentCast &&
          (serverHook.phase === 'flying' || serverHook.phase === 'reeling')
        ) {
          // Authoritative server already launched/reeled this exact cast
          this.adoptServerHook(serverHook, nowMs, heldHookId);
        } else {
          if (serverMatchesCurrentCast && serverHook.phase === 'charging') {
            this.localHookMatchedCastId = serverCastId;
          }
          // Keep charging smoothly at 60fps with zero snap back to 20Hz
          this.localHookExpireAt = nowMs + 3000;
          if (!adoptedThisFrame || serverHook.phase === 'charging') {
            this.localHookCharge = advanceHookCharge(this.localHookId, this.localHookCharge, dt);
          }
          this.localHookX = visX;
          this.localHookY = 0.72;
          this.localHookZ = visZ;
          effectiveHook = {
            ...serverHook,
            phase: 'charging',
            charge: this.localHookCharge,
            x: this.localHookX,
            y: this.localHookY,
            z: this.localHookZ,
          };
        }
      } else if (this.localHookPhase === 'flying') {
        if (serverMatchesCurrentCast && serverHook.phase === 'reeling') {
          // Transition seamlessly into predicted reeling from current position (zero pop!)
          this.localHookMatchedCastId = serverCastId;
          this.localHookServerSeenCast = true;
          this.localHookPhase = 'reeling';
          this.localHookExpireAt = nowMs + 2600;
        } else {
          if (
            serverMatchesCurrentCast &&
            (serverHook.phase === 'charging' || serverHook.phase === 'flying')
          ) {
            this.localHookMatchedCastId = serverCastId;
            if (serverHook.phase === 'flying') this.localHookServerSeenCast = true;
          }
          this.localHookFlightT += dt / this.localHookFlightDur;
          const u = Math.min(1, this.localHookFlightT);
          this.localHookX = this.localHookStartX + (this.localHookTargetX - this.localHookStartX) * u;
          this.localHookZ = this.localHookStartZ + (this.localHookTargetZ - this.localHookStartZ) * u;
          this.localHookY = sampleHookFlightHeight(
            u,
            getHookArcHeight(this.localHookFlightDist),
            0.72,
            0.1
          );
          effectiveHook = {
            ...serverHook,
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
          if (u >= 1) {
            this.localHookPhase = 'reeling';
            this.localHookY = 0.1;
            this.localHookExpireAt = nowMs + 2600;
          }
        }
      }

      if (this.localHookActive && this.localHookPhase === 'reeling') {
        const stat = HOOK_STATS[this.localHookId];
        const dx = visX - this.localHookX;
        const dz = visZ - this.localHookZ;
        const dist = Math.hypot(dx, dz);
        const reelSpeed = input.hookHeld ? stat.fastReelSpeed : stat.reelSpeed;
        if (dist > 0.001) {
          const move = Math.min(dist, reelSpeed * dt);
          this.localHookX += (dx / dist) * move;
          this.localHookZ += (dz / dist) * move;
        }
        // Smooth exponential reconciliation only toward THIS cast's authoritative reeling hook
        if (serverMatchesCurrentCast && serverHook.phase === 'reeling') {
          this.localHookMatchedCastId = serverCastId;
          this.localHookServerSeenCast = true;
          this.localHookExpireAt = nowMs + 1200;
          const ex = serverHook.x - this.localHookX;
          const ez = serverHook.z - this.localHookZ;
          const err = Math.hypot(ex, ez);
          if (err > 4.0) {
            this.localHookX = serverHook.x;
            this.localHookZ = serverHook.z;
          } else if (err > 0.015) {
            const blend = 1 - Math.exp(-dt * 10);
            this.localHookX += ex * blend;
            this.localHookZ += ez * blend;
          }
        }
        this.localHookY += (0.1 - this.localHookY) * (1 - Math.exp(-dt * 16));

        const postDist = Math.hypot(visX - this.localHookX, visZ - this.localHookZ);
        const serverDoneCurrent =
          serverMatchesCurrentCast && serverHook.phase === 'idle' && this.localHookServerSeenCast;
        const localArrivedWithoutServer =
          !this.localHookServerSeenCast &&
          postDist <= 1.25 &&
          nowMs - this.localHookReleaseAt > 200;
        if (serverDoneCurrent || localArrivedWithoutServer) {
          if (serverDoneCurrent) {
            this.localHookIgnoredCastId = Math.max(this.localHookIgnoredCastId, serverCastId);
          } else if (this.lastServerHookPhase !== 'idle') {
            this.localHookIgnoredCastId = Math.max(
              this.localHookIgnoredCastId,
              this.lastServerHookCastId
            );
          }
          this.localHookActive = false;
          this.localHookPhase = 'idle';
          this.localHookServerSeenCast = false;
          this.localHookMatchedCastId = null;

          // Seamless auto-chain: if player is still holding LMB with a valid hook, start next predicted charge immediately!
          if (input.hookHeld && canHoldCast && heldHookId) {
            this.startLocalHookCharge(heldHookId, this.predAimAngle, nowMs);
            effectiveHook = {
              ...serverHook,
              phase: 'charging',
              charge: this.localHookCharge,
              x: this.localHookX,
              y: this.localHookY,
              z: this.localHookZ,
            };
          } else {
            effectiveHook = {
              ...serverHook,
              phase: 'idle',
              charge: 0,
              x: visX,
              y: 0.72,
              z: visZ,
            };
          }
        } else {
          effectiveHook = {
            ...serverHook,
            phase: 'reeling',
            x: this.localHookX,
            y: this.localHookY,
            z: this.localHookZ,
            flightT: 1,
          };
        }
      }
    }

    return {
      x: visX,
      z: visZ,
      worldX: visWx,
      worldZ: visWz,
      coordSpace: this.coordSpace,
      onIslandId: this.boundIslandId,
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
      moving: frameMoved && hasMoveInput,
    };
  }
}
