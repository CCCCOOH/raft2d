import crypto from 'node:crypto';
import {
  ROOM_DEFAULT_MAX_PLAYERS,
  ROOM_IDLE_TIMEOUT_MS,
  defaultRoomTitle,
  defaultWorldName,
  generateRoomCode,
  phaseToRoomStatus,
  sanitizePlayerToken,
  sanitizeRoomCode,
  validateCreateRoomInput,
} from '../src/shared/rooms.js';
import { RaftSimulation } from '../src/shared/simulation.js';
import { validateSavePayload } from '../src/shared/systems/save.js';
import type {
  ChatMessage,
  CreateRoomRequest,
  DifficultyId,
  PlayerWorldSave,
  RoomErrorCode,
  RoomPublicSummary,
  SaveFilePayload,
} from '../src/shared/types.js';
import { generateWorldId } from './cloudSaveStore.js';

const SCRYPT_KEYLEN = 32;

export function hashRoomPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyRoomPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash) return true;
  if (!password) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const expected = Buffer.from(keyHex, 'hex');
    const derived = crypto.scryptSync(password, salt, expected.length);
    return expected.length === derived.length && crypto.timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

export interface ManagedRoom<TClient> {
  code: string;
  worldId: string;
  worldName: string;
  ownerToken: string;
  hostUserId: string;
  title: string;
  description: string;
  passwordHash: string | null;
  maxPlayers: number;
  sim: RaftSimulation;
  clients: Map<string, TClient>;
  clientTokens: Map<string, string>;
  hostId: string | null;
  hostName: string;
  createdAt: number;
  updatedAt: number;
  emptySince: number | null;
  lastSavedAt: number;
  dirtySaveAt: number | null;
  saving: boolean;
  chatHistory: ChatMessage[];
  nextChatId: number;
  tickMsSamples: number[];
  tickMsMax: number;
  lastPayloadBytes: number;
  fullPayloadBytes: number;
  matchSettled: boolean;
  startedAt: number;
}

export interface RoomRegistryOptions {
  idleTimeoutMs?: number;
  loadDiskSave?: (code: string) => SaveFilePayload | null;
  onBeforePrune?: <TClient>(room: ManagedRoom<TClient>) => void;
}

export interface RoomListFilter {
  q?: string;
  hideFull?: boolean;
  publicOnly?: boolean;
}

export interface CreateRoomCloudContext {
  worldId: string;
  worldName: string;
  ownerToken: string;
  hostUserId?: string;
  savePayload?: SaveFilePayload;
}

export type CreateRoomResult<TClient> =
  | { ok: true; room: ManagedRoom<TClient>; summary: RoomPublicSummary }
  | { ok: false; code: RoomErrorCode; error: string; activeRoomId?: string };

export type AuthorizeJoinResult<TClient> =
  | { ok: true; room: ManagedRoom<TClient>; isNewMember: boolean }
  | { ok: false; code: RoomErrorCode; error: string; roomId: string };

export class RoomRegistry<TClient = unknown> {
  readonly rooms = new Map<string, ManagedRoom<TClient>>();
  private idleTimeoutMs: number;
  private loadDiskSave: (code: string) => SaveFilePayload | null;
  private onBeforePrune?: (room: ManagedRoom<TClient>) => void;

  constructor(opts: RoomRegistryOptions = {}) {
    this.idleTimeoutMs = Math.max(100, opts.idleTimeoutMs ?? ROOM_IDLE_TIMEOUT_MS);
    this.loadDiskSave = opts.loadDiskSave ?? (() => null);
    this.onBeforePrune = opts.onBeforePrune as ((room: ManagedRoom<TClient>) => void) | undefined;
  }

  getIdleTimeoutMs(): number {
    return this.idleTimeoutMs;
  }

  toPublicSummary(room: ManagedRoom<TClient>): RoomPublicSummary {
    const activeHost = room.hostId ? room.sim.players.get(room.hostId)?.name : undefined;
    const hostName = activeHost || room.hostName || '船长';
    return {
      roomId: room.code,
      worldId: room.worldId,
      worldName: room.worldName,
      title: room.title,
      description: room.description,
      hasPassword: Boolean(room.passwordHash),
      maxPlayers: room.maxPlayers,
      currentPlayers: room.clients.size,
      day: room.sim.clock.day,
      difficulty: room.sim.difficulty,
      status: phaseToRoomStatus(room.sim.phase),
      hostName,
      updatedAt: room.updatedAt,
      lastSavedAt: room.lastSavedAt,
    };
  }

  getRoom(roomId: string, now = Date.now()): ManagedRoom<TClient> | undefined {
    this.pruneExpiredRooms(now);
    const code = sanitizeRoomCode(roomId);
    if (!code) return undefined;
    return this.rooms.get(code);
  }

  findRoomByWorldId(worldId: string, now = Date.now()): ManagedRoom<TClient> | undefined {
    this.pruneExpiredRooms(now);
    for (const room of this.rooms.values()) {
      if (room.worldId === worldId) return room;
    }
    return undefined;
  }

  getActiveWorldRoomMap(now = Date.now()): Map<string, { roomId: string; currentPlayers: number }> {
    this.pruneExpiredRooms(now);
    const map = new Map<string, { roomId: string; currentPlayers: number }>();
    for (const room of this.rooms.values()) {
      map.set(room.worldId, { roomId: room.code, currentPlayers: room.clients.size });
    }
    return map;
  }

  getPublicSummary(roomId: string, now = Date.now()): RoomPublicSummary | null {
    const room = this.getRoom(roomId, now);
    return room ? this.toPublicSummary(room) : null;
  }

  evictEmptyRoom(code: string): boolean {
    const room = this.rooms.get(code);
    if (!room || room.clients.size > 0) return false;
    this.onBeforePrune?.(room);
    room.chatHistory.length = 0;
    room.tickMsSamples.length = 0;
    this.rooms.delete(code);
    return true;
  }

  createRoom(
    req: CreateRoomRequest,
    now = Date.now(),
    cloudCtx?: CreateRoomCloudContext
  ): CreateRoomResult<TClient> {
    this.pruneExpiredRooms(now);
    const validation = validateCreateRoomInput(req);
    if (!validation.ok) {
      return { ok: false, code: validation.code, error: validation.error };
    }

    const { data } = validation;
    const effectiveSave = cloudCtx?.savePayload ?? req.saveData;
    if (effectiveSave !== undefined && !validateSavePayload(effectiveSave)) {
      return {
        ok: false,
        code: 'INVALID_SAVE_DATA',
        error: '存档文件格式无效或已损坏',
      };
    }

    // Prevent two rooms simultaneously mutating the same cloud world
    if (cloudCtx?.worldId) {
      const existingWorldRoom = this.findRoomByWorldId(cloudCtx.worldId, now);
      if (existingWorldRoom) {
        if (existingWorldRoom.clients.size > 0) {
          return {
            ok: false,
            code: 'WORLD_ALREADY_HOSTED',
            error: `该世界已在房间 #${existingWorldRoom.code} 中运行，可直接加入`,
            activeRoomId: existingWorldRoom.code,
          };
        }
        this.evictEmptyRoom(existingWorldRoom.code);
      }
    }

    let code = data.roomId;
    if (code) {
      if (this.rooms.has(code)) {
        return {
          ok: false,
          code: 'ROOM_ALREADY_EXISTS',
          error: `房间号 ${code} 已存在，请更换其他房间号或直接加入`,
        };
      }
    } else {
      code = generateRoomCode(new Set(this.rooms.keys()));
    }

    const sim = new RaftSimulation(code, undefined, data.difficulty);
    if (effectiveSave) {
      const loaded = sim.loadSave(effectiveSave);
      if (!loaded) {
        return {
          ok: false,
          code: 'INVALID_SAVE_DATA',
          error: '存档文件加载失败，请检查文件完整性',
        };
      }
      if (data.startImmediately && sim.phase === 'lobby') {
        sim.startGame(sim.difficulty);
      }
    } else if (data.startImmediately && sim.phase === 'lobby') {
      sim.startGame(data.difficulty);
    }

    const worldId = cloudCtx?.worldId || generateWorldId();
    const worldName =
      cloudCtx?.worldName ||
      data.worldName ||
      data.title ||
      defaultWorldName(data.hostName, code);
    const ownerToken = cloudCtx?.ownerToken || data.playerToken || '';
    const title = data.title || cloudCtx?.worldName || data.worldName || defaultRoomTitle(code, data.hostName);
    const passwordHash = data.password.length > 0 ? hashRoomPassword(data.password) : null;

    const room: ManagedRoom<TClient> = {
      code,
      worldId,
      worldName,
      ownerToken,
      title,
      description: data.description,
      passwordHash,
      maxPlayers: data.maxPlayers,
      sim,
      clients: new Map(),
      clientTokens: new Map(),
      hostUserId: cloudCtx?.hostUserId || '',
      hostId: null,
      hostName: data.hostName || '船长',
      createdAt: now,
      updatedAt: now,
      emptySince: now,
      lastSavedAt: now,
      dirtySaveAt: null,
      saving: false,
      chatHistory: [],
      nextChatId: 1,
      tickMsSamples: [],
      tickMsMax: 0,
      lastPayloadBytes: 0,
      fullPayloadBytes: 0,
      matchSettled: false,
      startedAt: now,
    };

    this.rooms.set(code, room);
    return {
      ok: true,
      room,
      summary: this.toPublicSummary(room),
    };
  }

  private createFallbackPublicRoom(
    code: string,
    opts: { hostName?: string; difficulty?: DifficultyId; ownerToken?: string; hostUserId?: string },
    now: number
  ): ManagedRoom<TClient> {
    const sim = new RaftSimulation(code, undefined, opts.difficulty ?? 'normal');
    const saved = this.loadDiskSave(code);
    if (saved) {
      sim.loadSave(saved);
    }
    const worldName = defaultRoomTitle(code, opts.hostName);
    const room: ManagedRoom<TClient> = {
      code,
      worldId: saved?.worldId || generateWorldId(),
      worldName: saved?.worldName || worldName,
      ownerToken: opts.ownerToken || saved?.ownerToken || '',
      hostUserId: opts.hostUserId || '',
      title: worldName,
      description: '',
      passwordHash: null,
      maxPlayers: ROOM_DEFAULT_MAX_PLAYERS,
      sim,
      clients: new Map(),
      clientTokens: new Map(),
      hostId: null,
      hostName: opts.hostName || '船长',
      createdAt: now,
      updatedAt: now,
      emptySince: now,
      lastSavedAt: now,
      dirtySaveAt: null,
      saving: false,
      chatHistory: [],
      nextChatId: 1,
      tickMsSamples: [],
      tickMsMax: 0,
      lastPayloadBytes: 0,
      fullPayloadBytes: 0,
      matchSettled: false,
      startedAt: now,
    };
    this.rooms.set(code, room);
    return room;
  }

  authorizeJoin(
    rawRoomId: string,
    clientId: string,
    opts: {
      password?: string;
      createIfMissing?: boolean;
      hostName?: string;
      difficulty?: DifficultyId;
      playerToken?: string;
      hostUserId?: string;
    } = {},
    now = Date.now()
  ): AuthorizeJoinResult<TClient> {
    this.pruneExpiredRooms(now);
    const code = sanitizeRoomCode(rawRoomId);
    if (!code) {
      return {
        ok: false,
        code: 'ROOM_NOT_FOUND',
        error: '请输入有效的房间号',
        roomId: '',
      };
    }

    let room = this.rooms.get(code);
    if (!room) {
      if (!opts.createIfMissing) {
        return {
          ok: false,
          code: 'ROOM_NOT_FOUND',
          error: `房间 ${code} 不存在或已关闭`,
          roomId: code,
        };
      }
      room = this.createFallbackPublicRoom(
        code,
        {
          hostName: opts.hostName,
          difficulty: opts.difficulty,
          ownerToken: opts.playerToken,
          hostUserId: opts.hostUserId,
        },
        now
      );
    }

    const cleanToken = opts.playerToken ? sanitizePlayerToken(opts.playerToken) : '';
    let isTokenReconnect = false;
    if (cleanToken) {
      for (const [cid, tok] of room.clientTokens.entries()) {
        if (cid !== clientId && tok === cleanToken) {
          isTokenReconnect = true;
          break;
        }
      }
    }

    const alreadyMember = room.clients.has(clientId);
    if (!alreadyMember) {
      if (!isTokenReconnect && room.clients.size >= room.maxPlayers) {
        return {
          ok: false,
          code: 'ROOM_FULL',
          error: `房间 ${code} 已满 (${room.clients.size}/${room.maxPlayers})`,
          roomId: code,
        };
      }
      if (room.passwordHash) {
        const pwd = opts.password ?? '';
        if (!pwd) {
          return {
            ok: false,
            code: 'PASSWORD_REQUIRED',
            error: `房间 ${code} 已加密，请输入密码`,
            roomId: code,
          };
        }
        if (!verifyRoomPassword(pwd, room.passwordHash)) {
          return {
            ok: false,
            code: 'INVALID_PASSWORD',
            error: '房间密码错误，请重试',
            roomId: code,
          };
        }
      }
    }

    return {
      ok: true,
      room,
      isNewMember: !alreadyMember,
    };
  }

  findClientByToken(
    room: ManagedRoom<TClient>,
    playerToken: string,
    excludeClientId?: string
  ): { clientId: string; client: TClient } | null {
    const clean = sanitizePlayerToken(playerToken);
    if (!clean) return null;
    for (const [cid, tok] of room.clientTokens.entries()) {
      if (cid !== excludeClientId && tok === clean) {
        const client = room.clients.get(cid);
        if (client) return { clientId: cid, client };
      }
    }
    return null;
  }

  attachClient(
    room: ManagedRoom<TClient>,
    clientId: string,
    client: TClient,
    playerName: string,
    charIndex: number,
    now = Date.now(),
    playerToken?: string,
    savedPlayer?: PlayerWorldSave | null,
    opts?: { hostUserId?: string }
  ): { isNew: boolean; restoredFromSave: boolean } {
    const isNew = !room.clients.has(clientId);
    let restoredFromSave = false;
    room.emptySince = null;
    const hostUserId = opts?.hostUserId || room.hostUserId;
    if (isNew) {
      room.clients.set(clientId, client);
      if (hostUserId) {
        // Account-bound host ownership: the host seat always belongs to hostUserId.
        if (hostUserId === room.hostUserId && !room.hostId) {
          room.hostId = clientId;
        }
      } else if (!room.hostId) {
        room.hostId = clientId;
      }
      room.sim.addPlayer(clientId, playerName, charIndex);
      if (savedPlayer) {
        restoredFromSave = room.sim.applyPlayerSave(clientId, savedPlayer);
      }
    } else {
      room.sim.updateProfile(clientId, playerName, charIndex);
    }

    const cleanTok = playerToken ? sanitizePlayerToken(playerToken) : '';
    if (cleanTok) {
      room.clientTokens.set(clientId, cleanTok);
      if (!room.ownerToken) {
        room.ownerToken = cleanTok;
      }
    }

    if (room.hostId === clientId) {
      const hostPlayer = room.sim.players.get(clientId);
      if (hostPlayer?.name) room.hostName = hostPlayer.name;
    }
    room.updatedAt = now;
    return { isNew, restoredFromSave };
  }

  updateMemberProfile(
    room: ManagedRoom<TClient>,
    clientId: string,
    name: string,
    charIndex: number,
    now = Date.now()
  ): void {
    room.sim.updateProfile(clientId, name, charIndex);
    if (room.hostId === clientId) {
      const hostPlayer = room.sim.players.get(clientId);
      if (hostPlayer?.name) room.hostName = hostPlayer.name;
    }
    room.updatedAt = now;
  }

  exportOnlinePlayerSaves(room: ManagedRoom<TClient>): PlayerWorldSave[] {
    const list: PlayerWorldSave[] = [];
    for (const [cid, token] of room.clientTokens.entries()) {
      const ps = room.sim.exportPlayerSave(cid, room.worldId, token);
      if (ps) list.push(ps);
    }
    return list;
  }

  detachClient(
    roomId: string,
    clientId: string,
    now = Date.now()
  ): {
    room: ManagedRoom<TClient>;
    leavingName?: string;
    leavingToken?: string;
    leavingPlayerSave?: PlayerWorldSave | null;
  } | null {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    const leavingPlayer = room.sim.players.get(clientId);
    const leavingName = leavingPlayer?.name;
    const leavingToken = room.clientTokens.get(clientId);
    const leavingPlayerSave = leavingToken
      ? room.sim.exportPlayerSave(clientId, room.worldId, leavingToken)
      : null;

    const existed = room.clients.delete(clientId);
    room.clientTokens.delete(clientId);
    room.sim.removePlayer(clientId);
    room.sim.invalidateDeltaCache();

    if (room.hostId === clientId) {
      if (room.hostUserId) {
        // Host ownership is bound to hostUserId: keep ownership for reconnection.
        room.hostId = null;
      } else {
        const nextHost = room.clients.keys().next().value as string | undefined;
        room.hostId = nextHost ?? null;
        if (nextHost) {
          const nextPlayer = room.sim.players.get(nextHost);
          if (nextPlayer?.name) room.hostName = nextPlayer.name;
        }
      }
    }

    if (room.clients.size === 0) {
      room.emptySince = now;
    }
    if (existed || leavingName) {
      room.updatedAt = now;
    }
    return { room, leavingName, leavingToken, leavingPlayerSave };
  }

  listPublicRooms(filter: RoomListFilter = {}, now = Date.now()): RoomPublicSummary[] {
    this.pruneExpiredRooms(now);
    const q = (filter.q || '').trim().toLowerCase();
    const list: RoomPublicSummary[] = [];

    for (const room of this.rooms.values()) {
      const summary = this.toPublicSummary(room);
      if (filter.hideFull && summary.currentPlayers >= summary.maxPlayers) continue;
      if (filter.publicOnly && summary.hasPassword) continue;
      if (q) {
        const match =
          summary.roomId.toLowerCase().includes(q) ||
          summary.title.toLowerCase().includes(q) ||
          summary.description.toLowerCase().includes(q) ||
          summary.hostName.toLowerCase().includes(q) ||
          (summary.worldName || '').toLowerCase().includes(q);
        if (!match) continue;
      }
      list.push(summary);
    }

    list.sort((a, b) => {
      const aActive = a.currentPlayers > 0 ? 1 : 0;
      const bActive = b.currentPlayers > 0 ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      return b.updatedAt - a.updatedAt;
    });
    return list;
  }

  pruneExpiredRooms(
    now = Date.now(),
    onBeforeDelete?: (room: ManagedRoom<TClient>) => void
  ): string[] {
    const pruned: string[] = [];
    for (const [code, room] of Array.from(this.rooms.entries())) {
      if (
        room.clients.size === 0 &&
        room.emptySince !== null &&
        now - room.emptySince >= this.idleTimeoutMs
      ) {
        onBeforeDelete?.(room);
        this.onBeforePrune?.(room);
        room.chatHistory.length = 0;
        room.tickMsSamples.length = 0;
        this.rooms.delete(code);
        pruned.push(code);
      }
    }
    return pruned;
  }
}
