export interface InterpSample {
  t: number; // server time (seconds)
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export interface InterpResult {
  x: number;
  z: number;
}

const MAX_SAMPLES = 8;
const MAX_EXTRAPOLATE_S = 0.085;
const TELEPORT_SNAP_DIST = 6.5;

/**
 * Time-buffered Entity Interpolation for remote players, sharks, debris, enemies, and livestock.
 * Smooths out 90ms+ RTT and network jitter by rendering remote entities slightly behind
 * the latest server timestamp (~105ms buffer), interpolating linearly between bracketing snapshots.
 */
export class EntityInterpolationBuffer {
  private tracks = new Map<string, InterpSample[]>();
  private delaySec: number;

  constructor(delaySec = 0.105) {
    this.delaySec = delaySec;
  }

  /** Push a new authoritative snapshot sample for an entity (deduped by server time). */
  push(key: string, serverTime: number, x: number, z: number, vx = 0, vz = 0): void {
    let list = this.tracks.get(key);
    if (!list) {
      list = [{ t: serverTime, x, z, vx, vz }];
      this.tracks.set(key, list);
      return;
    }
    const last = list[list.length - 1];
    if (serverTime <= last.t) {
      // Same tick or out-of-order: ignore older sample, update if identical tick
      if (Math.abs(serverTime - last.t) < 1e-4) {
        last.x = x;
        last.z = z;
        last.vx = vx;
        last.vz = vz;
      }
      return;
    }
    // Teleport / 90° raft rotation detection: flush history to prevent sliding across map
    if (Math.hypot(x - last.x, z - last.z) > TELEPORT_SNAP_DIST) {
      list.length = 0;
    }
    list.push({ t: serverTime, x, z, vx, vz });
    if (list.length > MAX_SAMPLES) {
      list.splice(0, list.length - MAX_SAMPLES);
    }
  }

  /** Sample smoothly interpolated position at `smoothServerTime - delaySec`. */
  sample(key: string, smoothServerTime: number, fallbackX: number, fallbackZ: number): InterpResult {
    const list = this.tracks.get(key);
    if (!list || list.length === 0) {
      return { x: fallbackX, z: fallbackZ };
    }
    if (list.length === 1) {
      return { x: list[0].x, z: list[0].z };
    }

    const renderTime = smoothServerTime - this.delaySec;

    // Before earliest sample
    if (renderTime <= list[0].t) {
      return { x: list[0].x, z: list[0].z };
    }

    // Past latest sample: bounded short velocity extrapolation
    const latest = list[list.length - 1];
    if (renderTime >= latest.t) {
      const extra = Math.min(MAX_EXTRAPOLATE_S, renderTime - latest.t);
      return {
        x: latest.x + latest.vx * extra,
        z: latest.z + latest.vz * extra,
      };
    }

    // Find bracketing samples [a, b] where a.t <= renderTime <= b.t
    for (let i = list.length - 2; i >= 0; i--) {
      const a = list[i];
      const b = list[i + 1];
      if (renderTime >= a.t && renderTime <= b.t) {
        const span = b.t - a.t;
        const alpha = span > 1e-4 ? (renderTime - a.t) / span : 1;
        return {
          x: a.x + (b.x - a.x) * alpha,
          z: a.z + (b.z - a.z) * alpha,
        };
      }
    }

    return { x: latest.x, z: latest.z };
  }

  /** Clear all tracks (e.g. on 90° raft rotation or room switch). */
  clear(): void {
    this.tracks.clear();
  }

  /** Remove tracks for entities no longer alive (prevents long-session memory growth). */
  prune(aliveKeys: Set<string>): void {
    for (const key of this.tracks.keys()) {
      if (!aliveKeys.has(key)) {
        this.tracks.delete(key);
      }
    }
  }

  size(): number {
    return this.tracks.size;
  }
}
