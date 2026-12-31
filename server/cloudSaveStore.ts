import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  sanitizePlayerToken,
  sanitizeWorldId,
  validateWorldName,
} from '../src/shared/rooms.js';
import {
  validateCloudWorldMeta,
  validatePlayerWorldSave,
  validateSavePayload,
} from '../src/shared/systems/save.js';
import type {
  CloudWorldMeta,
  CloudWorldSummary,
  DifficultyId,
  PlayerIdentityProfile,
  PlayerWorldSave,
  SaveFilePayload,
} from '../src/shared/types.js';

export interface CloudSaveStoreOptions {
  baseDir: string;
  enabled?: boolean;
  maxBackups?: number;
}

export function generatePlayerToken(): string {
  return `pt_${crypto.randomBytes(18).toString('base64url')}`;
}

export function generateWorldId(): string {
  const ts = Date.now().toString(36);
  const rand = crypto.randomBytes(4).toString('hex');
  return `w_${ts}_${rand}`;
}

function backupPath(filePath: string, index: number): string {
  return `${filePath}.bak${index}`;
}

/**
 * Crash-safe atomic write with rolling backups (.bak1, .bak2):
 * 1. Write full payload to a unique temp file.
 * 2. Rotate existing primary file into .bak1 -> .bak2 (copy+rename so primary never disappears).
 * 3. Atomically rename temp file onto primary path.
 */
export async function atomicWriteJsonWithBackup(
  filePath: string,
  data: unknown,
  maxBackups = 2
): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.promises.mkdir(dir, { recursive: true });
  const payload = JSON.stringify(data);
  const nonce = `${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
  const tmpPath = `${filePath}.${nonce}.tmp`;

  try {
    await fs.promises.writeFile(tmpPath, payload, 'utf8');

    if (maxBackups > 0 && fs.existsSync(filePath)) {
      for (let i = maxBackups; i >= 2; i--) {
        const prev = backupPath(filePath, i - 1);
        const dest = backupPath(filePath, i);
        if (fs.existsSync(prev)) {
          await fs.promises.copyFile(prev, `${dest}.${nonce}.tmp`);
          await fs.promises.rename(`${dest}.${nonce}.tmp`, dest);
        }
      }
      const bak1 = backupPath(filePath, 1);
      const bakTmp = `${bak1}.${nonce}.tmp`;
      await fs.promises.copyFile(filePath, bakTmp);
      await fs.promises.rename(bakTmp, bak1);
    }

    await fs.promises.rename(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) await fs.promises.unlink(tmpPath);
    } catch {
      // ignore cleanup errors
    }
    throw err;
  }
}

export function atomicWriteJsonWithBackupSync(
  filePath: string,
  data: unknown,
  maxBackups = 2
): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const payload = JSON.stringify(data);
  const nonce = `${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
  const tmpPath = `${filePath}.${nonce}.tmp`;

  try {
    fs.writeFileSync(tmpPath, payload, 'utf8');

    if (maxBackups > 0 && fs.existsSync(filePath)) {
      for (let i = maxBackups; i >= 2; i--) {
        const prev = backupPath(filePath, i - 1);
        const dest = backupPath(filePath, i);
        if (fs.existsSync(prev)) {
          const destTmp = `${dest}.${nonce}.tmp`;
          fs.copyFileSync(prev, destTmp);
          fs.renameSync(destTmp, dest);
        }
      }
      const bak1 = backupPath(filePath, 1);
      const bakTmp = `${bak1}.${nonce}.tmp`;
      fs.copyFileSync(filePath, bakTmp);
      fs.renameSync(bakTmp, bak1);
    }

    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup errors
    }
    throw err;
  }
}

export function readJsonWithBackupFallback<T>(
  filePath: string,
  validator: (raw: unknown) => raw is T,
  maxBackups = 2
): { data: T; recoveredFromBackup: boolean } | null {
  const candidates = [filePath];
  for (let i = 1; i <= maxBackups; i++) {
    candidates.push(backupPath(filePath, i));
  }

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    if (!fs.existsSync(candidate)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(candidate, 'utf8')) as unknown;
      if (validator(raw)) {
        return { data: raw, recoveredFromBackup: i > 0 };
      }
    } catch {
      // Try next backup candidate
    }
  }
  return null;
}

function validateIdentity(raw: unknown): raw is PlayerIdentityProfile {
  if (!raw || typeof raw !== 'object') return false;
  const p = raw as Partial<PlayerIdentityProfile>;
  return (
    typeof p.token === 'string' &&
    sanitizePlayerToken(p.token).length > 0 &&
    typeof p.name === 'string' &&
    typeof p.charIndex === 'number'
  );
}

export class CloudSaveStore {
  readonly baseDir: string;
  readonly worldsDir: string;
  readonly identitiesDir: string;
  readonly enabled: boolean;
  readonly maxBackups: number;

  // In-memory mirrors when disk saves are disabled (e.g. fast ephemeral tests)
  private memIdentities = new Map<string, PlayerIdentityProfile>();
  private memMeta = new Map<string, CloudWorldMeta>();
  private memWorlds = new Map<string, SaveFilePayload>();
  private memPlayers = new Map<string, PlayerWorldSave>();
  private writeQueues = new Map<string, Promise<unknown>>();

  constructor(opts: CloudSaveStoreOptions) {
    this.baseDir = opts.baseDir;
    this.worldsDir = path.join(opts.baseDir, 'worlds');
    this.identitiesDir = path.join(opts.baseDir, 'identities');
    this.enabled = opts.enabled ?? true;
    this.maxBackups = Math.max(1, Math.min(3, opts.maxBackups ?? 2));
    if (this.enabled) {
      fs.mkdirSync(this.worldsDir, { recursive: true });
      fs.mkdirSync(this.identitiesDir, { recursive: true });
    }
  }

  private enqueueWrite<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.writeQueues.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const tracked = next.finally(() => {
      if (this.writeQueues.get(key) === tracked) {
        this.writeQueues.delete(key);
      }
    });
    this.writeQueues.set(key, tracked);
    return next;
  }

  worldDir(worldId: string): string {
    const safe = sanitizeWorldId(worldId);
    if (!safe) throw new Error('INVALID_WORLD_ID');
    return path.join(this.worldsDir, safe);
  }

  worldFilePath(worldId: string): string {
    return path.join(this.worldDir(worldId), 'world.json');
  }

  metaFilePath(worldId: string): string {
    return path.join(this.worldDir(worldId), 'meta.json');
  }

  playerFilePath(worldId: string, playerToken: string): string {
    const safeToken = sanitizePlayerToken(playerToken);
    if (!safeToken) throw new Error('INVALID_PLAYER_TOKEN');
    return path.join(this.worldDir(worldId), 'players', `${safeToken}.json`);
  }

  identityFilePath(playerToken: string): string {
    const safeToken = sanitizePlayerToken(playerToken);
    if (!safeToken) throw new Error('INVALID_PLAYER_TOKEN');
    return path.join(this.identitiesDir, `${safeToken}.json`);
  }

  // ---------------------------------------------------------------------------
  // Identity Management
  // ---------------------------------------------------------------------------
  resolveOrCreateIdentity(
    rawToken?: string,
    rawName?: string,
    rawCharIndex?: number,
    now = Date.now()
  ): PlayerIdentityProfile {
    const cleanedToken = rawToken ? sanitizePlayerToken(rawToken) : '';
    const cleanedName = String(rawName || '')
      .replace(/[\r\n\t]+/g, ' ')
      .trim()
      .slice(0, 12);
    const charIndex =
      typeof rawCharIndex === 'number' && Number.isInteger(rawCharIndex) && rawCharIndex >= 0
        ? Math.min(7, rawCharIndex)
        : 0;

    if (cleanedToken) {
      const existing = this.getIdentity(cleanedToken);
      if (existing) {
        const updated: PlayerIdentityProfile = {
          ...existing,
          name: cleanedName || existing.name,
          charIndex: rawCharIndex !== undefined ? charIndex : existing.charIndex,
          lastSeenAt: now,
        };
        this.saveIdentitySync(updated);
        return updated;
      }
      const created: PlayerIdentityProfile = {
        token: cleanedToken,
        name: cleanedName || '幸存者',
        charIndex,
        createdAt: now,
        lastSeenAt: now,
      };
      this.saveIdentitySync(created);
      return created;
    }

    const token = generatePlayerToken();
    const profile: PlayerIdentityProfile = {
      token,
      name: cleanedName || '幸存者',
      charIndex,
      createdAt: now,
      lastSeenAt: now,
    };
    this.saveIdentitySync(profile);
    return profile;
  }

  getIdentity(rawToken: string): PlayerIdentityProfile | null {
    const token = sanitizePlayerToken(rawToken);
    if (!token) return null;
    if (!this.enabled) {
      return this.memIdentities.get(token) ?? null;
    }
    const res = readJsonWithBackupFallback(
      this.identityFilePath(token),
      validateIdentity,
      1
    );
    return res?.data ?? null;
  }

  private saveIdentitySync(profile: PlayerIdentityProfile): void {
    this.memIdentities.set(profile.token, profile);
    if (!this.enabled) return;
    try {
      atomicWriteJsonWithBackupSync(this.identityFilePath(profile.token), profile, 1);
    } catch (err) {
      console.error(`[CloudSave] Failed to persist identity ${profile.token}:`, err);
    }
  }

  // ---------------------------------------------------------------------------
  // World Persistence
  // ---------------------------------------------------------------------------
  createWorldRecord(params: {
    worldId?: string;
    name: string;
    ownerToken: string;
    difficulty: DifficultyId;
    savePayload: SaveFilePayload;
    now?: number;
  }): CloudWorldMeta {
    const now = params.now ?? Date.now();
    const worldId = params.worldId ? sanitizeWorldId(params.worldId) : generateWorldId();
    const meta: CloudWorldMeta = {
      version: 1,
      worldId,
      name: params.name,
      ownerToken: params.ownerToken,
      difficulty: params.difficulty,
      day: params.savePayload.clock.day,
      tileCount: params.savePayload.tiles.length,
      createdAt: now,
      updatedAt: now,
      lastPlayedAt: now,
    };
    const enrichedPayload: SaveFilePayload = {
      ...params.savePayload,
      worldId,
      worldName: meta.name,
      ownerToken: meta.ownerToken,
    };
    this.memMeta.set(worldId, meta);
    this.memWorlds.set(worldId, enrichedPayload);

    if (this.enabled) {
      atomicWriteJsonWithBackupSync(this.metaFilePath(worldId), meta, 1);
      atomicWriteJsonWithBackupSync(this.worldFilePath(worldId), enrichedPayload, this.maxBackups);
    }
    return meta;
  }

  getWorldMeta(worldId: string): CloudWorldMeta | null {
    const safe = sanitizeWorldId(worldId);
    if (!safe) return null;
    if (!this.enabled) {
      return this.memMeta.get(safe) ?? null;
    }
    const res = readJsonWithBackupFallback(this.metaFilePath(safe), validateCloudWorldMeta, 1);
    return res?.data ?? null;
  }

  loadWorldSave(worldId: string): { payload: SaveFilePayload; meta: CloudWorldMeta; recoveredFromBackup: boolean } | null {
    const safe = sanitizeWorldId(worldId);
    if (!safe) return null;
    const meta = this.getWorldMeta(safe);
    if (!meta) return null;

    if (!this.enabled) {
      const payload = this.memWorlds.get(safe);
      if (!payload) return null;
      return { payload, meta, recoveredFromBackup: false };
    }

    const res = readJsonWithBackupFallback(
      this.worldFilePath(safe),
      validateSavePayload,
      this.maxBackups
    );
    if (!res) return null;
    if (res.recoveredFromBackup) {
      console.warn(`[CloudSave] Recovered world ${safe} from rolling backup!`);
    }
    return {
      payload: res.data,
      meta,
      recoveredFromBackup: res.recoveredFromBackup,
    };
  }

  async saveWorldAsync(
    worldId: string,
    payload: SaveFilePayload,
    metaPatch: Partial<Pick<CloudWorldMeta, 'name' | 'difficulty' | 'ownerToken'>> = {},
    playerSaves: PlayerWorldSave[] = [],
    now = Date.now()
  ): Promise<CloudWorldMeta> {
    const safe = sanitizeWorldId(worldId);
    if (!safe) throw new Error('INVALID_WORLD_ID');

    return this.enqueueWrite(`world:${safe}`, async () => {
      const existing = this.getWorldMeta(safe);
      const meta: CloudWorldMeta = {
        version: 1,
        worldId: safe,
        name: metaPatch.name ?? existing?.name ?? payload.worldName ?? `漂流世界 #${payload.roomCode}`,
        ownerToken: metaPatch.ownerToken ?? existing?.ownerToken ?? payload.ownerToken ?? '',
        difficulty: metaPatch.difficulty ?? payload.difficulty ?? existing?.difficulty ?? 'normal',
        day: payload.clock.day,
        tileCount: payload.tiles.length,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        lastPlayedAt: now,
      };
      const enrichedPayload: SaveFilePayload = {
        ...payload,
        worldId: safe,
        worldName: meta.name,
        ownerToken: meta.ownerToken,
      };

      this.memMeta.set(safe, meta);
      this.memWorlds.set(safe, enrichedPayload);
      for (const ps of playerSaves) {
        const cleanTok = sanitizePlayerToken(ps.playerToken);
        if (cleanTok) {
          this.memPlayers.set(`${safe}:${cleanTok}`, ps);
        }
      }

      if (this.enabled) {
        await atomicWriteJsonWithBackup(this.worldFilePath(safe), enrichedPayload, this.maxBackups);
        await atomicWriteJsonWithBackup(this.metaFilePath(safe), meta, 1);
        for (const ps of playerSaves) {
          const cleanTok = sanitizePlayerToken(ps.playerToken);
          if (!cleanTok) continue;
          await atomicWriteJsonWithBackup(this.playerFilePath(safe, cleanTok), ps, 1);
        }
      }

      return meta;
    });
  }

  saveWorldSync(
    worldId: string,
    payload: SaveFilePayload,
    metaPatch: Partial<Pick<CloudWorldMeta, 'name' | 'difficulty' | 'ownerToken'>> = {},
    playerSaves: PlayerWorldSave[] = [],
    now = Date.now()
  ): CloudWorldMeta {
    const safe = sanitizeWorldId(worldId);
    if (!safe) throw new Error('INVALID_WORLD_ID');

    const existing = this.getWorldMeta(safe);
    const meta: CloudWorldMeta = {
      version: 1,
      worldId: safe,
      name: metaPatch.name ?? existing?.name ?? payload.worldName ?? `漂流世界 #${payload.roomCode}`,
      ownerToken: metaPatch.ownerToken ?? existing?.ownerToken ?? payload.ownerToken ?? '',
      difficulty: metaPatch.difficulty ?? payload.difficulty ?? existing?.difficulty ?? 'normal',
      day: payload.clock.day,
      tileCount: payload.tiles.length,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastPlayedAt: now,
    };
    const enrichedPayload: SaveFilePayload = {
      ...payload,
      worldId: safe,
      worldName: meta.name,
      ownerToken: meta.ownerToken,
    };

    this.memMeta.set(safe, meta);
    this.memWorlds.set(safe, enrichedPayload);
    for (const ps of playerSaves) {
      const cleanTok = sanitizePlayerToken(ps.playerToken);
      if (cleanTok) {
        this.memPlayers.set(`${safe}:${cleanTok}`, ps);
      }
    }

    if (this.enabled) {
      atomicWriteJsonWithBackupSync(this.worldFilePath(safe), enrichedPayload, this.maxBackups);
      atomicWriteJsonWithBackupSync(this.metaFilePath(safe), meta, 1);
      for (const ps of playerSaves) {
        const cleanTok = sanitizePlayerToken(ps.playerToken);
        if (!cleanTok) continue;
        atomicWriteJsonWithBackupSync(this.playerFilePath(safe, cleanTok), ps, 1);
      }
    }
    return meta;
  }

  // ---------------------------------------------------------------------------
  // Per-Player World Save
  // ---------------------------------------------------------------------------
  loadPlayerSave(worldId: string, playerToken: string): PlayerWorldSave | null {
    const safeW = sanitizeWorldId(worldId);
    const safeT = sanitizePlayerToken(playerToken);
    if (!safeW || !safeT) return null;

    if (!this.enabled) {
      return this.memPlayers.get(`${safeW}:${safeT}`) ?? null;
    }
    const res = readJsonWithBackupFallback(
      this.playerFilePath(safeW, safeT),
      validatePlayerWorldSave,
      1
    );
    return res?.data ?? null;
  }

  async savePlayerSaveAsync(save: PlayerWorldSave): Promise<void> {
    const safeW = sanitizeWorldId(save.worldId);
    const safeT = sanitizePlayerToken(save.playerToken);
    if (!safeW || !safeT) return;

    await this.enqueueWrite(`world:${safeW}`, async () => {
      this.memPlayers.set(`${safeW}:${safeT}`, save);
      if (this.enabled) {
        await atomicWriteJsonWithBackup(this.playerFilePath(safeW, safeT), save, 1);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Listing, Renaming & Deleting Cloud Worlds
  // ---------------------------------------------------------------------------
  listWorldsForOwner(
    ownerToken: string,
    activeRoomsByWorld?: Map<string, { roomId: string; currentPlayers: number }>
  ): CloudWorldSummary[] {
    const safeOwner = sanitizePlayerToken(ownerToken);
    if (!safeOwner) return [];

    const metas: CloudWorldMeta[] = [];
    if (!this.enabled) {
      for (const meta of this.memMeta.values()) {
        if (meta.ownerToken === safeOwner) metas.push(meta);
      }
    } else if (fs.existsSync(this.worldsDir)) {
      const entries = fs.readdirSync(this.worldsDir, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const meta = this.getWorldMeta(ent.name);
        if (meta && meta.ownerToken === safeOwner) {
          metas.push(meta);
        }
      }
    }

    const summaries: CloudWorldSummary[] = metas.map((meta) => {
      const active = activeRoomsByWorld?.get(meta.worldId);
      const hasBackup = this.enabled
        ? fs.existsSync(backupPath(this.worldFilePath(meta.worldId), 1))
        : false;
      return {
        worldId: meta.worldId,
        name: meta.name,
        ownerToken: meta.ownerToken,
        isOwner: meta.ownerToken === safeOwner,
        difficulty: meta.difficulty,
        day: meta.day,
        tileCount: meta.tileCount,
        createdAt: meta.createdAt,
        updatedAt: meta.updatedAt,
        lastPlayedAt: meta.lastPlayedAt,
        activeRoomId: active?.roomId ?? null,
        activePlayers: active?.currentPlayers ?? 0,
        hasBackup,
      };
    });

    summaries.sort((a, b) => b.lastPlayedAt - a.lastPlayedAt || b.updatedAt - a.updatedAt);
    return summaries;
  }

  renameWorld(
    worldId: string,
    ownerToken: string,
    rawName: string,
    now = Date.now()
  ): { ok: true; meta: CloudWorldMeta } | { ok: false; code: 'WORLD_NOT_FOUND' | 'WORLD_FORBIDDEN' | 'INVALID_WORLD_NAME'; error: string } {
    const safeW = sanitizeWorldId(worldId);
    const safeT = sanitizePlayerToken(ownerToken);
    if (!safeW) return { ok: false, code: 'WORLD_NOT_FOUND', error: '世界存档不存在' };

    const meta = this.getWorldMeta(safeW);
    if (!meta) return { ok: false, code: 'WORLD_NOT_FOUND', error: '世界存档不存在' };
    if (!safeT || meta.ownerToken !== safeT) {
      return { ok: false, code: 'WORLD_FORBIDDEN', error: '无权修改该世界存档' };
    }

    const nameCheck = validateWorldName(rawName);
    if (!nameCheck.ok) {
      return { ok: false, code: 'INVALID_WORLD_NAME', error: nameCheck.error };
    }

    const updated: CloudWorldMeta = {
      ...meta,
      name: nameCheck.name,
      updatedAt: now,
    };
    this.memMeta.set(safeW, updated);
    if (this.enabled) {
      atomicWriteJsonWithBackupSync(this.metaFilePath(safeW), updated, 1);
    }
    return { ok: true, meta: updated };
  }

  deleteWorld(
    worldId: string,
    ownerToken: string
  ): { ok: true; worldId: string } | { ok: false; code: 'WORLD_NOT_FOUND' | 'WORLD_FORBIDDEN'; error: string } {
    const safeW = sanitizeWorldId(worldId);
    const safeT = sanitizePlayerToken(ownerToken);
    if (!safeW) return { ok: false, code: 'WORLD_NOT_FOUND', error: '世界存档不存在' };

    const meta = this.getWorldMeta(safeW);
    if (!meta) return { ok: false, code: 'WORLD_NOT_FOUND', error: '世界存档不存在' };
    if (!safeT || meta.ownerToken !== safeT) {
      return { ok: false, code: 'WORLD_FORBIDDEN', error: '无权删除该世界存档' };
    }

    this.memMeta.delete(safeW);
    this.memWorlds.delete(safeW);
    for (const key of Array.from(this.memPlayers.keys())) {
      if (key.startsWith(`${safeW}:`)) this.memPlayers.delete(key);
    }

    if (this.enabled) {
      fs.rmSync(this.worldDir(safeW), { recursive: true, force: true });
    }
    return { ok: true, worldId: safeW };
  }

  async flushAll(): Promise<void> {
    while (this.writeQueues.size > 0) {
      await Promise.allSettled(Array.from(this.writeQueues.values()));
    }
  }

  /** Legacy room-code single-file fallback (for migrating old data/saves/<CODE>.json if present). */
  tryLoadLegacyRoomSave(roomCode: string): SaveFilePayload | null {
    if (!this.enabled) return null;
    const fp = path.join(this.baseDir, `${roomCode}.json`);
    if (!fs.existsSync(fp)) return null;
    const res = readJsonWithBackupFallback(fp, validateSavePayload, 1);
    return res?.data ?? null;
  }
}
