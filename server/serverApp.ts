import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { WebSocketServer, WebSocket } from 'ws';
import {
  DT_FIXED,
  ROOM_IDLE_TIMEOUT_MS,
  TICK_RATE,
  defaultWorldName,
  sanitizeRoomCode,
  sanitizeWorldId,
} from '../src/shared/constants.js';
import type {
  ChatMessage,
  ClientActionType,
  ClientMessage,
  CreateRoomRequest,
  DifficultyId,
  GameEvent,
  PlayerWorldSave,
  ServerMessage,
  ServerPerfMetrics,
} from '../src/shared/types.js';
import { CloudSaveStore, generateWorldId } from './cloudSaveStore.js';
import { RoomRegistry, type ManagedRoom } from './roomRegistry.js';
import { openDatabase, type Db } from './db/database.js';
import { AccountService, profilePatchFromInput } from './auth/accountService.js';
import { AccountStore } from './accountStore.js';
import { FriendStore } from './friendStore.js';
import { resolveMailerFromEnv, type Mailer } from './mailer.js';
import type {
  FriendPresenceState,
  FriendsSnapshot,
  RoomInviteEntry,
} from '../src/shared/friends.js';
import {
  accountStorageKey,
  normalizeEmail,
  sanitizeCharIndex,
  sanitizeDisplayName,
} from '../src/shared/account.js';
import type { AccountProfile, AuthErrorCode } from '../src/shared/account.js';
import { phaseToRoomStatus } from '../src/shared/rooms.js';
import { PROTOCOL_VERSION, buildMetaPayload } from '../src/shared/buildInfo.js';

export interface ClientConn {
  id: string;
  ws: WebSocket;
  roomCode: string | null;
  playerToken: string | null;
  userId: number | null;
  accountKey: string | null;
  authToken: string | null;
  alive: boolean;
  lastChatAt: number;
  settingsOpen: boolean;
}

export type Room = ManagedRoom<ClientConn>;

export interface RaftServerOptions {
  port?: number;
  host?: string;
  distDir?: string;
  saveDir?: string;
  enableDiskSaves?: boolean;
  autosaveIntervalMs?: number;
  autosaveDebounceMs?: number;
  roomIdleTimeoutMs?: number;
  heartbeatIntervalMs?: number;
  enableDebugTools?: boolean;
  lowSpecMode?: boolean;
  broadcastEvery?: number;
  wsDeflate?: boolean;
  databasePath?: string;
  mailer?: Mailer;
  codeTtlMs?: number;
  resendCooldownMs?: number;
  maxCodeAttempts?: number;
  authRateLimitWindowMs?: number;
  codeSendLimit?: number;
  ipRateLimit?: number;
  loginMaxFailures?: number;
  loginLockMs?: number;
  sessionTtlMs?: number;
  /** Account emails granted global OP debug permission (comma-separated env OP_EMAILS also supported). */
  opEmails?: string[];
  /** Account numeric user ids granted global OP debug permission (env OP_USER_IDS also supported). */
  opUserIds?: string[];
  /** Explicit server build id; defaults to env SERVER_BUILD_ID or a runtime fingerprint. */
  serverBuildId?: string;
  /** Minimum accepted numeric client build id; defaults to env MIN_CLIENT_BUILD_ID or 0. */
  minClientBuildId?: string;
}

export interface RaftServerInstance {
  server: http.Server;
  wss: WebSocketServer;
  registry: RoomRegistry<ClientConn>;
  cloudStore: CloudSaveStore;
  db: Db;
  accounts: AccountService;
  accountStore: AccountStore;
  friendStore: FriendStore;
  start: () => Promise<{ port: number }>;
  /** Try to snapshot every active room before a graceful shutdown. */
  flushActiveRooms: () => Promise<void>;
  close: () => Promise<void>;
}

const DEFAULT_AUTOSAVE_INTERVAL_MS = 60_000;
const DEFAULT_AUTOSAVE_DEBOUNCE_MS = 2_500;
const MAX_WS_BUFFERED_BYTES = 48 * 1024;
const MAX_CHAT_HISTORY = 30;
const CHAT_RATE_LIMIT_MS = 350;
const MAX_GZIP_CACHE_ENTRIES = 64;
const MAX_JSON_BODY_BYTES = 4 * 1024 * 1024;
// Allow the first deploy of lazy room restore to recover rooms that the previous
// server binary marked closed during its graceful shutdown (rooms table row keeps
// the cloud world save; only closed_at was flipped).
const ROOM_RESTORE_RECENT_CLOSE_MS = 30 * 60_000;

const MILESTONE_ACTIONS = new Set<ClientActionType>([
  'build',
  'demolish',
  'placeBlueprint',
  'contributeBlueprint',
  'cancelBlueprint',
  'research',
  'invMove',
  'invSplit',
  'invQuickTransfer',
  'equipItem',
  'unequipItem',
  'tradeBuy',
  'tradeSell',
  'setDifficulty',
  'setReceiverCode',
  'setSignText',
  'skipNight',
]);

const MILESTONE_EVENTS = new Set<GameEvent['kind']>([
  'build',
  'demolish',
  'blueprintPlace',
  'blueprintComplete',
  'blueprintCancel',
  'research',
  'storyUnlock',
  'bossDefeat',
  'trade',
  'sleepSkip',
]);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_JSON_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

const SESSION_TOKEN_RE = /^st_[A-Za-z0-9_-]{20,128}$/;

function cleanSessionToken(raw: unknown): string {
  const token = String(raw ?? '').trim();
  return SESSION_TOKEN_RE.test(token) ? token : '';
}

function headerValue(req: http.IncomingMessage, name: string): string {
  const val = req.headers[name];
  return Array.isArray(val) ? String(val[0] ?? '') : String(val ?? '');
}

function extractSessionToken(
  req: http.IncomingMessage,
  reqUrl: URL,
  bodyToken?: unknown
): string {
  const authHeader = headerValue(req, 'authorization').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = cleanSessionToken(authHeader.slice(7));
    if (token) return token;
  }
  const fromSessionHeader = cleanSessionToken(headerValue(req, 'x-session-token'));
  if (fromSessionHeader) return fromSessionHeader;
  const fromPlayerHeader = cleanSessionToken(headerValue(req, 'x-player-token'));
  if (fromPlayerHeader) return fromPlayerHeader;
  const fromBody = cleanSessionToken(bodyToken);
  if (fromBody) return fromBody;
  return cleanSessionToken(reqUrl.searchParams.get('token') ?? '');
}

function extractSocketToken(req: http.IncomingMessage): string {
  const rawUrl = req.url || '/ws';
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    const fromQuery = cleanSessionToken(parsed.searchParams.get('token') ?? '');
    if (fromQuery) return fromQuery;
  } catch {
    // ignore malformed URL
  }
  const authHeader = headerValue(req, 'authorization').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = cleanSessionToken(authHeader.slice(7));
    if (token) return token;
  }
  const fromSession = cleanSessionToken(headerValue(req, 'x-session-token'));
  if (fromSession) return fromSession;
  return '';
}

function requestIp(req: http.IncomingMessage): string {
  const forwarded = headerValue(req, 'x-forwarded-for').split(',')[0]?.trim();
  return forwarded || req.socket.remoteAddress || 'local';
}

export function createRaftServer(opts: RaftServerOptions = {}): RaftServerInstance {
  const PORT = opts.port ?? Number(process.env.PORT || 3000);
  const HOST = opts.host ?? '0.0.0.0';
  const SERVER_STARTED_AT = new Date().toISOString();
  const SERVER_BUILD_ID =
    String(opts.serverBuildId ?? process.env.SERVER_BUILD_ID ?? '').trim() ||
    crypto
      .createHash('sha1')
      .update(`${PROTOCOL_VERSION}|${SERVER_STARTED_AT}|${process.pid}`)
      .digest('hex')
      .slice(0, 12);
  const MIN_CLIENT_BUILD_ID =
    String(opts.minClientBuildId ?? process.env.MIN_CLIENT_BUILD_ID ?? '0').trim() || '0';
  const DIST_DIR = opts.distDir ?? path.resolve(process.cwd(), 'dist');
  const SAVE_DIR = opts.saveDir ?? path.resolve(process.cwd(), 'data', 'saves');
  const ENABLE_DISK_SAVES = opts.enableDiskSaves ?? true;
  const AUTOSAVE_INTERVAL_MS = Math.max(
    1_000,
    opts.autosaveIntervalMs ?? Number(process.env.AUTOSAVE_INTERVAL_MS || DEFAULT_AUTOSAVE_INTERVAL_MS)
  );
  const AUTOSAVE_DEBOUNCE_MS = Math.max(
    100,
    opts.autosaveDebounceMs ?? Number(process.env.AUTOSAVE_DEBOUNCE_MS || DEFAULT_AUTOSAVE_DEBOUNCE_MS)
  );
  const LOW_SPEC_MODE = opts.lowSpecMode ?? process.env.LOW_SPEC_MODE === 'true';
  const STATE_BROADCAST_EVERY =
    opts.broadcastEvery ?? Number(process.env.BROADCAST_EVERY || (LOW_SPEC_MODE ? 2 : 2));
  const ENABLE_DEBUG_TOOLS =
    opts.enableDebugTools ??
    (process.env.ENABLE_DEBUG_TOOLS === 'true' ||
      (process.env.ENABLE_DEBUG_TOOLS !== 'false' && process.env.NODE_ENV !== 'production'));
  const WS_DEFLATE_ENABLED = opts.wsDeflate ?? process.env.WS_DEFLATE !== 'false';
  const HEARTBEAT_INTERVAL_MS = opts.heartbeatIntervalMs ?? 15_000;
  const ROOM_IDLE_MS =
    opts.roomIdleTimeoutMs ?? Number(process.env.ROOM_IDLE_TIMEOUT_MS || ROOM_IDLE_TIMEOUT_MS);

  const cloudStore = new CloudSaveStore({
    baseDir: SAVE_DIR,
    enabled: ENABLE_DISK_SAVES,
    maxBackups: 2,
  });

  const DB_PATH =
    opts.databasePath ??
    process.env.DATABASE_PATH ??
    (ENABLE_DISK_SAVES ? path.join(SAVE_DIR, 'raft2d.sqlite') : ':memory:');
  const db = openDatabase({ path: DB_PATH });
  const mailerResolution = opts.mailer
    ? { mailer: opts.mailer, reason: '使用注入的邮件发送器' }
    : resolveMailerFromEnv(process.env);
  const accounts = new AccountService({
    db,
    mailer: mailerResolution.mailer,
    mailerReason: mailerResolution.reason,
    codeTtlMs: opts.codeTtlMs,
    resendCooldownMs: opts.resendCooldownMs,
    maxCodeAttempts: opts.maxCodeAttempts,
    codeSendLimit: opts.codeSendLimit,
    rateLimitWindowMs: opts.authRateLimitWindowMs,
    ipRateLimit: opts.ipRateLimit,
    loginMaxFailures: opts.loginMaxFailures,
    loginLockMs: opts.loginLockMs,
    sessionTtlMs: opts.sessionTtlMs,
  });
  const accountStore = new AccountStore(db);
  const friendStore = new FriendStore(db);
  const userConnections = new Map<number, Set<ClientConn>>();

  // Server-side OP debug permission: configured accounts (global) + current room host (room-scoped).
  // Client-side UI overlays are local-only; any state-mutating debug command must pass this check.
  const rawOpEmails = opts.opEmails ?? String(process.env.OP_EMAILS || '').split(/[,;\s]+/);
  const opEmails = new Set(
    rawOpEmails.map((e) => normalizeEmail(String(e || '').trim())).filter(Boolean)
  );
  const rawOpUserIds = opts.opUserIds ?? String(process.env.OP_USER_IDS || '').split(/[,;\s]+/);
  const opUserIds = new Set(rawOpUserIds.map((id) => String(id || '').trim()).filter(Boolean));

  function isConfiguredOp(conn: ClientConn): boolean {
    if (conn.userId === null) return false;
    if (opUserIds.has(String(conn.userId))) return true;
    if (opEmails.size > 0) {
      const profile = accounts.loadProfile(conn.userId);
      if (profile && opEmails.has(normalizeEmail(profile.email))) return true;
    }
    return false;
  }

  function resolveRoomIsOp(conn: ClientConn, room: Room | null | undefined): boolean {
    if (isConfiguredOp(conn)) return true;
    if (room && conn.userId !== null && room.hostUserId && room.hostUserId === String(conn.userId)) {
      return true;
    }
    return false;
  }

  function denyDebugCommand(ws: WebSocket, action = '调试指令'): void {
    send(ws, {
      type: 'error',
      code: 'DEBUG_FORBIDDEN',
      message: `权限不足：${action}仅限服务端已授权 OP 账号或当前房间房主使用`,
    });
  }

  function getUserPresence(userId: number): {
    online: boolean;
    presence: FriendPresenceState;
    roomCode: string | null;
    roomTitle: string | null;
  } {
    const set = userConnections.get(userId);
    if (!set || set.size === 0) {
      return { online: false, presence: 'offline', roomCode: null, roomTitle: null };
    }
    let hasOpen = false;
    for (const conn of set) {
      if (conn.ws.readyState !== WebSocket.OPEN) continue;
      hasOpen = true;
      if (conn.roomCode) {
        const room = registry.rooms.get(conn.roomCode);
        if (room) {
          return {
            online: true,
            presence: room.sim.phase === 'playing' ? 'playing' : 'lobby',
            roomCode: room.code,
            roomTitle: room.title,
          };
        }
      }
    }
    return hasOpen
      ? { online: true, presence: 'lobby', roomCode: null, roomTitle: null }
      : { online: false, presence: 'offline', roomCode: null, roomTitle: null };
  }

  function notifyFriendEvent(
    userId: number,
    event: 'presence' | 'request' | 'requestUpdated' | 'message' | 'invite' | 'inviteUpdated' | 'refresh',
    data?: Record<string, unknown>
  ): void {
    const set = userConnections.get(userId);
    if (!set) return;
    const payload = JSON.stringify({ type: 'friendEvent', event, data } satisfies ServerMessage);
    for (const conn of set) {
      if (conn.ws.readyState === WebSocket.OPEN) {
        conn.ws.send(payload);
      }
    }
  }

  function notifyFriendsPresence(userId: number): void {
    const presence = getUserPresence(userId);
    const friendIds = friendStore.listFriendIds(userId);
    for (const fid of friendIds) {
      notifyFriendEvent(fid, 'presence', {
        userId: String(userId),
        ...presence,
      });
    }
  }

  function enrichRoomInviteMeta(
    roomCode: string
  ): Pick<RoomInviteEntry, 'roomStatus' | 'playerCount' | 'maxPlayers' | 'hasPassword' | 'roomTitle'> {
    const live = registry.rooms.get(roomCode);
    if (live) {
      return {
        roomStatus: live.sim.phase === 'playing' ? 'playing' : 'lobby',
        playerCount: live.clients.size,
        maxPlayers: live.maxPlayers,
        hasPassword: Boolean(live.passwordHash),
        roomTitle: live.title,
      };
    }
    const stored = accountStore.getRoom(roomCode);
    if (!stored) {
      return {
        roomStatus: 'missing',
        playerCount: 0,
        maxPlayers: 4,
        hasPassword: false,
        roomTitle: '',
      };
    }
    return {
      roomStatus: stored.closedAt !== null ? 'closed' : 'lobby',
      playerCount: 0,
      maxPlayers: stored.maxPlayers,
      hasPassword: Boolean(stored.passwordHash),
      roomTitle: stored.title,
    };
  }

  function buildFriendsSnapshot(userId: number): FriendsSnapshot {
    const rawFriends = friendStore.listFriends(userId);
    const friends = rawFriends.map((f) => {
      const p = getUserPresence(Number(f.userId));
      return {
        ...f,
        online: p.online,
        presence: p.presence,
        roomCode: p.roomCode,
        roomTitle: p.roomTitle,
      };
    });
    // Sort: online first, then unread desc, then displayName
    friends.sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
      return a.displayName.localeCompare(b.displayName, 'zh-CN');
    });
    const reqs = friendStore.listRequests(userId);
    const blocked = friendStore.listBlocked(userId);
    const pendingInvites = friendStore.listPendingInvites(userId, Date.now(), enrichRoomInviteMeta);
    const totalUnread = friends.reduce((sum, f) => sum + f.unreadCount, 0);
    return {
      friends,
      incomingRequests: reqs.incoming,
      outgoingRequests: reqs.outgoing,
      blocked,
      pendingInvites,
      totalUnread,
    };
  }

  function registerUserConnection(conn: ClientConn): void {
    if (conn.userId === null) return;
    let set = userConnections.get(conn.userId);
    if (!set) {
      set = new Set();
      userConnections.set(conn.userId, set);
    }
    set.add(conn);
    notifyFriendsPresence(conn.userId);
  }

  function unregisterUserConnection(conn: ClientConn): void {
    if (conn.userId === null) return;
    const set = userConnections.get(conn.userId);
    if (!set) return;
    set.delete(conn);
    if (set.size === 0) userConnections.delete(conn.userId);
    notifyFriendsPresence(conn.userId);
  }

  function notifyProfileSync(userId: number, profile: AccountProfile): void {
    const set = userConnections.get(userId);
    if (!set) return;
    const payload = JSON.stringify({ type: 'profileSync', profile } satisfies ServerMessage);
    for (const conn of set) {
      if (conn.ws.readyState === WebSocket.OPEN) {
        conn.ws.send(payload);
      }
    }
  }

  function authFailure(
    res: http.ServerResponse,
    status: number,
    code: AuthErrorCode,
    error: string,
    extra?: Record<string, unknown>
  ): void {
    sendJson(res, status, { ok: false, code, error, ...(extra ?? {}) });
  }

  function requireVerifiedRequest(
    req: http.IncomingMessage,
    reqUrl: URL,
    res: http.ServerResponse,
    bodyToken?: unknown
  ): { userId: number; accountKey: string; profile: AccountProfile; token: string } | null {
    const token = extractSessionToken(req, reqUrl, bodyToken);
    if (!token) {
      authFailure(res, 401, 'AUTH_REQUIRED', '请先登录已完成邮箱验证的账号');
      return null;
    }
    const resolution = accounts.resolveToken(token);
    if (resolution.state === 'unverified') {
      authFailure(res, 403, 'EMAIL_NOT_VERIFIED', '邮箱尚未验证，请先完成邮箱验证码校验');
      return null;
    }
    if (resolution.state !== 'ok') {
      authFailure(res, 401, 'SESSION_INVALID', '登录状态已失效，请重新登录');
      return null;
    }
    return {
      userId: resolution.userId,
      accountKey: accountStorageKey(resolution.userId),
      profile: resolution.profile,
      token,
    };
  }

  function persistRoom(room: Room, now = Date.now()): void {
    const hostUserId = Number(room.hostUserId);
    if (!Number.isInteger(hostUserId) || hostUserId <= 0) return;
    try {
      accountStore.saveRoom({
        code: room.code,
        worldId: room.worldId,
        worldName: room.worldName,
        title: room.title,
        description: room.description,
        passwordHash: room.passwordHash,
        maxPlayers: room.maxPlayers,
        difficulty: room.sim.difficulty,
        hostUserId,
        status: phaseToRoomStatus(room.sim.phase),
        day: Math.max(1, room.sim.clock.day),
        createdAt: room.createdAt,
        updatedAt: now,
      });
    } catch (err) {
      console.error(`[AccountStore] Failed to persist room ${room.code}:`, err);
    }
  }

  function persistRoomProgress(room: Room, now = Date.now()): void {
    const hostUserId = Number(room.hostUserId);
    if (!Number.isInteger(hostUserId) || hostUserId <= 0) return;
    try {
      accountStore.updateRoomState(room.code, {
        status: phaseToRoomStatus(room.sim.phase),
        day: Math.max(1, room.sim.clock.day),
        worldName: room.worldName,
        title: room.title,
        updatedAt: now,
      });
    } catch (err) {
      console.error(`[AccountStore] Failed to update room ${room.code}:`, err);
    }
  }

  function pickSeatIndex(room: Room, userId: number): number {
    try {
      const members = accountStore.listRoomMembers(room.code);
      const used = new Set<number>();
      for (const m of members) {
        if (m.userId !== userId) used.add(m.seatIndex);
      }
      for (let i = 0; i < room.maxPlayers; i++) {
        if (!used.has(i)) return i;
      }
      return members.length % Math.max(1, room.maxPlayers);
    } catch {
      return 0;
    }
  }

  function persistRoomMember(
    room: Room,
    userId: number | null,
    name: string,
    charIndex: number,
    connected: boolean,
    now = Date.now()
  ): void {
    if (userId === null || !Number.isInteger(userId) || userId <= 0) return;
    let existing: ReturnType<AccountStore['findRoomMember']> = null;
    try {
      existing = accountStore.findRoomMember(room.code, userId);
    } catch {
      existing = null;
    }
    const seatIndex = existing ? existing.seatIndex : pickSeatIndex(room, userId);
    const isHost = room.hostUserId === String(userId);
    try {
      accountStore.upsertRoomMember({
        roomCode: room.code,
        userId,
        seatIndex,
        charIndex,
        displayName: name,
        isHost,
        connected,
        now,
      });
    } catch (err) {
      console.error(`[AccountStore] Failed to persist member ${userId} in room ${room.code}:`, err);
    }
  }

  function closeRoomRecord(room: Room): void {
    const hostUserId = Number(room.hostUserId);
    if (!Number.isInteger(hostUserId) || hostUserId <= 0) return;
    try {
      persistRoom(room, Date.now());
      accountStore.closeRoom(room.code, Date.now());
    } catch (err) {
      console.error(`[AccountStore] Failed to close room ${room.code}:`, err);
    }
  }

  function settleRoomMatch(room: Room, now: number): void {
    if (room.matchSettled) return;
    room.matchSettled = true;
    const outcome: 'gameover' | 'victory' = room.sim.phase === 'victory' ? 'victory' : 'gameover';
    const participants: Array<{
      userId: string;
      displayName: string;
      charIndex: number;
      won: boolean;
      dayReached: number;
      survivedSec: number;
    }> = [];
    const seen = new Set<number>();
    for (const [clientId, client] of room.clients.entries()) {
      const conn = client as unknown as ClientConn;
      if (conn.userId === null || conn.userId === undefined || seen.has(conn.userId)) continue;
      seen.add(conn.userId);
      const player = room.sim.players.get(clientId);
      const profile = accounts.loadProfile(conn.userId);
      participants.push({
        userId: String(conn.userId),
        displayName: player?.name || profile?.displayName || '幸存者',
        charIndex: player?.charIndex ?? profile?.charIndex ?? 0,
        won: outcome === 'victory',
        dayReached: Math.max(1, room.sim.clock.day),
        survivedSec: Math.max(1, Math.round((now - room.startedAt) / 1000)),
      });
    }
    if (participants.length === 0) return;
    try {
      const settled = accountStore.settleMatch(
        {
          roomCode: room.code,
          worldId: room.worldId,
          worldName: room.worldName,
          difficulty: room.sim.difficulty,
          outcome,
          dayReached: Math.max(1, room.sim.clock.day),
          durationSec: Math.max(1, Math.round((now - room.startedAt) / 1000)),
          startedAt: room.startedAt,
          endedAt: now,
          participants,
        },
        now
      );
      for (const profile of settled.profiles) {
        notifyProfileSync(Number(profile.userId), profile);
      }
    } catch (err) {
      room.matchSettled = false;
      console.error(`[AccountStore] Failed to settle match for room ${room.code}:`, err);
    }
    persistRoomProgress(room, now);
  }

  const gzipAssetCache = new Map<string, { mtimeMs: number; buf: Buffer }>();

  function send(ws: WebSocket, msg: ServerMessage): number {
    if (ws.readyState !== WebSocket.OPEN) return 0;
    const payload = JSON.stringify(msg);
    ws.send(payload);
    return Buffer.byteLength(payload, 'utf8');
  }

  function broadcastSaveStatus(
    room: Room,
    status: 'saving' | 'saved' | 'error',
    savedAt?: number,
    message?: string
  ): void {
    const payload = JSON.stringify({
      type: 'saveStatus',
      status,
      savedAt,
      message,
    } satisfies ServerMessage);
    for (const c of room.clients.values()) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(payload);
      }
    }
  }

  function markRoomDirtyForSave(room: Room, now = Date.now()): void {
    if (room.sim.phase === 'lobby') return;
    if (room.dirtySaveAt === null) {
      room.dirtySaveAt = now;
    }
  }

  async function saveRoomNow(
    room: Room,
    extraPlayerSaves: PlayerWorldSave[] = [],
    forceEvenIfLobby = false
  ): Promise<{ ok: boolean; savedAt: number }> {
    if (!forceEvenIfLobby && room.sim.phase === 'lobby' && !cloudStore.getWorldMeta(room.worldId)) {
      return { ok: false, savedAt: room.lastSavedAt };
    }
    room.dirtySaveAt = null;
    room.saving = true;
    broadcastSaveStatus(room, 'saving');
    try {
      const worldPayload = room.sim.exportSave();
      const onlineSaves = registry.exportOnlinePlayerSaves(room);
      const mergedMap = new Map<string, PlayerWorldSave>();
      for (const ps of extraPlayerSaves) {
        mergedMap.set(ps.playerToken, ps);
      }
      for (const ps of onlineSaves) {
        mergedMap.set(ps.playerToken, ps);
      }
      const now = Date.now();
      await cloudStore.saveWorldAsync(
        room.worldId,
        worldPayload,
        {
          name: room.worldName,
          difficulty: room.sim.difficulty,
          ownerToken: room.ownerToken,
        },
        Array.from(mergedMap.values()),
        now
      );
      room.lastSavedAt = now;
      broadcastSaveStatus(room, 'saved', now);
      return { ok: true, savedAt: now };
    } catch (err) {
      console.error(`[CloudSave] Failed to save world ${room.worldId} (room ${room.code}):`, err);
      broadcastSaveStatus(room, 'error', room.lastSavedAt, '云存档写入失败，稍后将自动重试');
      return { ok: false, savedAt: room.lastSavedAt };
    } finally {
      room.saving = false;
    }
  }

  function saveRoomToDiskSync(room: Room): void {
    if (room.sim.phase === 'lobby' && !cloudStore.getWorldMeta(room.worldId)) return;
    try {
      const worldPayload = room.sim.exportSave();
      const onlineSaves = registry.exportOnlinePlayerSaves(room);
      const now = Date.now();
      cloudStore.saveWorldSync(
        room.worldId,
        worldPayload,
        {
          name: room.worldName,
          difficulty: room.sim.difficulty,
          ownerToken: room.ownerToken,
        },
        onlineSaves,
        now
      );
      room.lastSavedAt = now;
      room.dirtySaveAt = null;
    } catch (err) {
      console.error(`[CloudSave] Failed sync save for world ${room.worldId}:`, err);
    }
  }

  const registry = new RoomRegistry<ClientConn>({
    idleTimeoutMs: ROOM_IDLE_MS,
    loadDiskSave: (code) => cloudStore.tryLoadLegacyRoomSave(code),
    onBeforePrune: (room) => {
      const managed = room as unknown as Room;
      saveRoomToDiskSync(managed);
      persistRoomProgress(managed, Date.now());
      closeRoomRecord(managed);
    },
  });

  /**
   * Redeploy / restart recovery: rooms live in memory, but an active room record
   * (closed_at IS NULL) plus its cloud world save survive a server restart.
   * Lazily rebuild the exact room (same code, worldId, password, host, difficulty)
   * from the persisted snapshot so refreshing players land straight back in the
   * save they were playing instead of creating a brand-new world/lobby.
   */
  function tryRestorePersistedRoom(rawCode: string, now = Date.now()): Room | null {
    const code = sanitizeRoomCode(rawCode);
    if (!code) return null;
    const live = registry.rooms.get(code);
    if (live) return live;
    const stored = accountStore.getRoom(code);
    if (!stored) return null;
    if (stored.closedAt !== null && now - stored.closedAt > ROOM_RESTORE_RECENT_CLOSE_MS) return null;
    const worldMeta = cloudStore.getWorldMeta(stored.worldId);
    if (!worldMeta) return null;
    const loaded = cloudStore.loadWorldSave(stored.worldId);
    if (!loaded) return null;

    const hostUserId = Number(stored.hostUserId);
    const hostProfile = Number.isInteger(hostUserId) && hostUserId > 0
      ? accounts.loadProfile(hostUserId)
      : null;
    const created = registry.createRoom(
      {
        roomId: stored.code,
        title: stored.title,
        description: stored.description,
        maxPlayers: stored.maxPlayers,
        difficulty: (stored.difficulty || loaded.payload.difficulty) as DifficultyId,
        hostName: hostProfile?.displayName || '船长',
        startImmediately: false,
      },
      now,
      {
        worldId: stored.worldId,
        worldName: stored.worldName,
        ownerToken: worldMeta.ownerToken,
        hostUserId: String(stored.hostUserId),
        savePayload: loaded.payload,
      }
    );
    if (!created.ok) return null;
    const room = created.room;
    room.passwordHash = stored.passwordHash;
    if (hostProfile?.displayName) room.hostName = hostProfile.displayName;
    room.createdAt = stored.createdAt;
    room.updatedAt = stored.updatedAt;
    room.emptySince = now;
    room.lastSavedAt = loaded.meta.lastPlayedAt || stored.updatedAt;
    room.startedAt = stored.updatedAt;
    // Legacy/waiting snapshots must not trap clients in the deprecated lobby phase.
    if (room.sim.phase === 'lobby') room.sim.startGame(room.sim.difficulty);
    console.log(`[Room] Restored active room #${code} (world ${stored.worldId}) after restart`);
    return room;
  }

  function broadcastRoomInfo(room: Room): void {
    const payload = JSON.stringify({
      type: 'roomInfo',
      room: registry.toPublicSummary(room),
    } satisfies ServerMessage);
    for (const c of room.clients.values()) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(payload);
      }
    }
  }

  function broadcastChat(room: Room, msg: Omit<ChatMessage, 'id' | 'ts'>): void {
    const full: ChatMessage = {
      ...msg,
      id: room.nextChatId++,
      ts: Date.now(),
    };
    room.chatHistory.push(full);
    if (room.chatHistory.length > MAX_CHAT_HISTORY) {
      room.chatHistory.splice(0, room.chatHistory.length - MAX_CHAT_HISTORY);
    }
    const payload = JSON.stringify({ type: 'chat', message: full } satisfies ServerMessage);
    for (const c of room.clients.values()) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(payload);
      }
    }
  }

  function buildPerfMetrics(room: Room): ServerPerfMetrics {
    const samples = room.tickMsSamples;
    const avg = samples.length > 0 ? samples.reduce((a, b) => a + b, 0) / samples.length : 0;
    const fullBytes = Math.max(room.fullPayloadBytes, room.lastPayloadBytes, 1);
    const savings = Math.max(
      0,
      Math.min(99, Math.round((1 - room.lastPayloadBytes / fullBytes) * 100))
    );
    return {
      tickMsAvg: Math.round(avg * 100) / 100,
      tickMsMax: Math.round(room.tickMsMax * 100) / 100,
      lastPayloadBytes: room.lastPayloadBytes,
      fullPayloadBytes: room.fullPayloadBytes,
      deltaSavingsPct: savings,
      tiles: room.sim.tiles.size,
      debris: room.sim.debris.length,
      islands: room.sim.islands.length,
      animals: room.sim.animals.length,
      enemies: room.sim.enemies.length,
    };
  }

  function broadcastFullState(room: Room): void {
    room.sim.invalidateDeltaCache();
    const snap = room.sim.snapshot();
    snap.perf = buildPerfMetrics(room);
    const payload = JSON.stringify({ type: 'state', state: snap } satisfies ServerMessage);
    const bytes = Buffer.byteLength(payload, 'utf8');
    room.fullPayloadBytes = bytes;
    room.lastPayloadBytes = bytes;
    for (const c of room.clients.values()) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(payload);
      }
    }
  }

  function syncRoomPauseState(room: Room, notifyNow = true): void {
    const shouldPause =
      room.sim.phase === 'playing' &&
      room.clients.size === 1 &&
      Array.from(room.clients.values()).some((c) => c.settingsOpen);
    if (room.sim.paused === shouldPause) return;
    room.sim.paused = shouldPause;
    room.sim.invalidateDeltaCache();
    if (!notifyNow || room.clients.size === 0) return;
    const perf = buildPerfMetrics(room);
    const delta = room.sim.buildDelta(perf);
    const payload = JSON.stringify({ type: 'delta', delta } satisfies ServerMessage);
    room.lastPayloadBytes = Buffer.byteLength(payload, 'utf8');
    for (const c of room.clients.values()) {
      if (c.ws.readyState === WebSocket.OPEN && c.ws.bufferedAmount < MAX_WS_BUFFERED_BYTES) {
        c.ws.send(payload);
      }
    }
  }

  async function removeClientFromRoom(
    conn: ClientConn,
    optsRemove?: { awaitSave?: boolean; silent?: boolean }
  ): Promise<{ savedAt?: number }> {
    if (!conn.roomCode) return {};
    const prevCode = conn.roomCode;
    conn.roomCode = null;
    const now = Date.now();
    const res = registry.detachClient(prevCode, conn.id, now);
    if (!res) return {};
    const { room, leavingName, leavingPlayerSave } = res;
    if (conn.userId !== null) {
      try {
        accountStore.setMemberConnected(room.code, conn.userId, false, now);
      } catch (err) {
        console.error(`[AccountStore] Failed to mark member detached:`, err);
      }
    }

    if (!optsRemove?.silent && leavingName && room.clients.size > 0) {
      broadcastChat(room, {
        senderId: 'system',
        senderName: '系统',
        charIndex: 0,
        text: `${leavingName} 离开了木筏`,
        system: true,
      });
    }
    if (room.clients.size > 0) {
      broadcastRoomInfo(room);
    }
    syncRoomPauseState(room);

    const extraSaves = leavingPlayerSave ? [leavingPlayerSave] : [];
    const savePromise = saveRoomNow(room, extraSaves, false);
    if (optsRemove?.awaitSave) {
      const result = await savePromise;
      return { savedAt: result.savedAt };
    }
    void savePromise;
    return { savedAt: room.lastSavedAt };
  }

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const method = (req.method || 'GET').toUpperCase();
    res.setHeader('X-Server-Build', SERVER_BUILD_ID);

    if (reqUrl.pathname === '/api/meta') {
      sendJson(res, 200, buildMetaPayload(SERVER_BUILD_ID, MIN_CLIENT_BUILD_ID, SERVER_STARTED_AT));
      return;
    }

    if (reqUrl.pathname === '/health') {
      registry.pruneExpiredRooms(Date.now());
      const roomList = Array.from(registry.rooms.values());
      const perfs = roomList.map((r) => buildPerfMetrics(r));
      sendJson(res, 200, {
        ok: true,
        serverBuildId: SERVER_BUILD_ID,
        protocolVersion: PROTOCOL_VERSION,
        minClientBuildId: MIN_CLIENT_BUILD_ID,
        startedAt: SERVER_STARTED_AT,
        uptimeSec: Math.round(process.uptime()),
        broadcastEvery: STATE_BROADCAST_EVERY,
        broadcastHz: Math.round((TICK_RATE / STATE_BROADCAST_EVERY) * 10) / 10,
        wsDeflate: WS_DEFLATE_ENABLED,
        rooms: registry.rooms.size,
        players: roomList.reduce((sum, r) => sum + r.clients.size, 0),
        lowSpecMode: LOW_SPEC_MODE,
        debugToolsEnabled: ENABLE_DEBUG_TOOLS,
        cloudSavesEnabled: ENABLE_DISK_SAVES,
        mailConfigured: Boolean(accounts.mailer),
        accountAuthRequired: true,
        tickMsAvg:
          perfs.length > 0
            ? Math.round((perfs.reduce((sum, p) => sum + p.tickMsAvg, 0) / perfs.length) * 100) /
              100
            : 0,
        lastPayloadBytes:
          perfs.length > 0 ? Math.max(...perfs.map((p) => p.lastPayloadBytes)) : 0,
        deltaSavingsPct:
          perfs.length > 0
            ? Math.round(perfs.reduce((sum, p) => sum + p.deltaSavingsPct, 0) / perfs.length)
            : 0,
      });
      return;
    }

    // Account Authentication & Email Verification API
    if (reqUrl.pathname === '/api/auth/register' && method === 'POST') {
      try {
        const body = (await readJsonBody(req)) as {
          email?: string;
          password?: string;
          displayName?: string;
        };
        const result = await accounts.register({
          email: String(body?.email ?? ''),
          password: String(body?.password ?? ''),
          displayName: String(body?.displayName ?? ''),
          ip: requestIp(req),
        });
        if (!result.ok) {
          authFailure(res, result.status, result.code, result.error, {
            retryAfterMs: result.retryAfterMs,
          });
          return;
        }
        sendJson(res, 201, {
          ok: true,
          requiresVerification: true,
          email: result.email,
          expiresAt: result.expiresAt,
        });
      } catch {
        authFailure(res, 400, 'INVALID_REQUEST', '注册请求格式无效');
      }
      return;
    }

    if (reqUrl.pathname === '/api/auth/verify-email' && method === 'POST') {
      try {
        const body = (await readJsonBody(req)) as { email?: string; code?: string };
        const result = accounts.verifyEmail({
          email: String(body?.email ?? ''),
          code: String(body?.code ?? ''),
          ip: requestIp(req),
          userAgent: headerValue(req, 'user-agent'),
        });
        if (!result.ok) {
          authFailure(res, result.status, result.code, result.error, {
            retryAfterMs: result.retryAfterMs,
            attemptsRemaining: result.attemptsRemaining,
          });
          return;
        }
        const accountKey = accountStorageKey(result.profile.userId);
        cloudStore.resolveOrCreateIdentity(
          accountKey,
          result.profile.displayName,
          result.profile.charIndex,
          Date.now()
        );
        sendJson(res, 200, { ok: true, session: result.session, profile: result.profile });
      } catch {
        authFailure(res, 400, 'INVALID_REQUEST', '邮箱验证请求格式无效');
      }
      return;
    }

    if (reqUrl.pathname === '/api/auth/resend-code' && method === 'POST') {
      try {
        const body = (await readJsonBody(req)) as { email?: string };
        const result = await accounts.resendVerification({
          email: String(body?.email ?? ''),
          ip: requestIp(req),
        });
        if (!result.ok) {
          authFailure(res, result.status, result.code, result.error, {
            retryAfterMs: result.retryAfterMs,
          });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          requiresVerification: true,
          email: result.email,
          expiresAt: result.expiresAt,
        });
      } catch {
        authFailure(res, 400, 'INVALID_REQUEST', '验证码重发请求格式无效');
      }
      return;
    }

    if (reqUrl.pathname === '/api/auth/login' && method === 'POST') {
      try {
        const body = (await readJsonBody(req)) as { email?: string; password?: string };
        const result = accounts.login({
          email: String(body?.email ?? ''),
          password: String(body?.password ?? ''),
          ip: requestIp(req),
          userAgent: headerValue(req, 'user-agent'),
        });
        if (!result.ok) {
          authFailure(res, result.status, result.code, result.error, {
            retryAfterMs: result.retryAfterMs,
          });
          return;
        }
        const accountKey = accountStorageKey(result.profile.userId);
        cloudStore.resolveOrCreateIdentity(
          accountKey,
          result.profile.displayName,
          result.profile.charIndex,
          Date.now()
        );
        sendJson(res, 200, { ok: true, session: result.session, profile: result.profile });
      } catch {
        authFailure(res, 400, 'INVALID_REQUEST', '登录请求格式无效');
      }
      return;
    }

    if (reqUrl.pathname === '/api/auth/logout' && method === 'POST') {
      const token = extractSessionToken(req, reqUrl);
      if (token) accounts.logout(token);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (
      (reqUrl.pathname === '/api/auth/session' || reqUrl.pathname === '/api/auth/me') &&
      method === 'GET'
    ) {
      const token = extractSessionToken(req, reqUrl);
      if (!token) {
        authFailure(res, 401, 'AUTH_REQUIRED', '请先登录账号');
        return;
      }
      const resolution = accounts.resolveToken(token);
      if (resolution.state === 'unverified') {
        authFailure(res, 403, 'EMAIL_NOT_VERIFIED', '邮箱尚未验证，请先完成邮箱验证码校验');
        return;
      }
      if (resolution.state !== 'ok') {
        authFailure(res, 401, 'SESSION_INVALID', '登录状态已失效，请重新登录');
        return;
      }
      sendJson(res, 200, { ok: true, profile: resolution.profile });
      return;
    }

    if (reqUrl.pathname === '/api/profile' && method === 'GET') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      const history = accountStore.listMatchHistory(auth.userId, 20).map((m) => ({
        id: m.id,
        roomCode: m.roomCode,
        worldId: m.worldId,
        worldName: m.worldName,
        difficulty: m.difficulty,
        outcome: m.outcome,
        dayReached: m.dayReached,
        durationSec: m.durationSec,
        endedAt: m.endedAt,
      }));
      sendJson(res, 200, { ok: true, profile: auth.profile, matchHistory: history });
      return;
    }

    if (reqUrl.pathname === '/api/profile' && method === 'PATCH') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      try {
        const body = (await readJsonBody(req)) as {
          displayName?: string;
          charIndex?: number;
          version?: number;
        };
        const patch = profilePatchFromInput(body, auth.profile);
        const expectedVersion =
          typeof body?.version === 'number' && Number.isFinite(body.version)
            ? Math.floor(body.version)
            : undefined;
        const updated = accountStore.updateProfile(auth.userId, patch, expectedVersion, Date.now());
        if (!updated.ok) {
          authFailure(res, 409, 'PROFILE_VERSION_CONFLICT', '档案已在其他设备更新，请刷新后重试', {
            profile: updated.profile,
          });
          return;
        }
        cloudStore.resolveOrCreateIdentity(
          auth.accountKey,
          updated.profile.displayName,
          updated.profile.charIndex,
          Date.now()
        );
        notifyProfileSync(auth.userId, updated.profile);
        sendJson(res, 200, { ok: true, profile: updated.profile });
      } catch {
        authFailure(res, 400, 'INVALID_REQUEST', '档案更新请求格式无效');
      }
      return;
    }

    // Friends, requests, blocks, direct messages & room invites REST API (account-bound)
    if (reqUrl.pathname === '/api/friends' && method === 'GET') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      sendJson(res, 200, { ok: true, ...buildFriendsSnapshot(auth.userId) });
      return;
    }

    if (reqUrl.pathname === '/api/friends/search' && method === 'GET') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      const q = String(reqUrl.searchParams.get('q') ?? '').trim();
      const results = friendStore.searchUsers(auth.userId, q).map((u) => {
        const p = getUserPresence(Number(u.userId));
        return { ...u, online: p.online, presence: p.presence };
      });
      sendJson(res, 200, { ok: true, results });
      return;
    }

    if (reqUrl.pathname === '/api/friends/requests' && method === 'POST') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      try {
        const body = (await readJsonBody(req)) as { targetUserId?: string | number; message?: string };
        const targetId = Number(body?.targetUserId);
        if (!Number.isInteger(targetId) || targetId <= 0) {
          sendJson(res, 400, { ok: false, code: 'INVALID_REQUEST', error: '目标玩家 ID 无效' });
          return;
        }
        const result = friendStore.sendFriendRequest(auth.userId, targetId, body?.message ?? '', Date.now());
        if (!result.ok) {
          sendJson(res, 400, result);
          return;
        }
        if (result.autoAccepted) {
          notifyFriendEvent(auth.userId, 'refresh', { reason: 'autoAccepted' });
          notifyFriendEvent(targetId, 'requestUpdated', {
            action: 'accepted',
            fromUserId: String(auth.userId),
            fromDisplayName: auth.profile.displayName,
          });
        } else {
          notifyFriendEvent(targetId, 'request', {
            requestId: result.requestId,
            fromUserId: String(auth.userId),
            fromDisplayName: auth.profile.displayName,
          });
        }
        sendJson(res, 200, result);
      } catch {
        sendJson(res, 400, { ok: false, code: 'INVALID_REQUEST', error: '请求格式无效' });
      }
      return;
    }

    const reqRespondMatch = /^\/api\/friends\/requests\/(\d+)\/respond$/.exec(reqUrl.pathname);
    if (reqRespondMatch && method === 'POST') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      try {
        const reqId = Number(reqRespondMatch[1]);
        const body = (await readJsonBody(req)) as { action?: string };
        const action = body?.action;
        if (action !== 'accept' && action !== 'reject' && action !== 'cancel') {
          sendJson(res, 400, { ok: false, code: 'INVALID_REQUEST', error: '操作类型无效' });
          return;
        }
        const result = friendStore.respondFriendRequest(auth.userId, reqId, action, Date.now());
        if (!result.ok) {
          sendJson(res, 400, result);
          return;
        }
        const peerId = result.fromUserId === auth.userId ? result.toUserId : result.fromUserId;
        notifyFriendEvent(peerId, 'requestUpdated', {
          requestId: reqId,
          status: result.status,
          byUserId: String(auth.userId),
          byDisplayName: auth.profile.displayName,
        });
        notifyFriendEvent(auth.userId, 'refresh', { reason: 'requestResponded' });
        sendJson(res, 200, { ok: true, status: result.status });
      } catch {
        sendJson(res, 400, { ok: false, code: 'INVALID_REQUEST', error: '请求格式无效' });
      }
      return;
    }

    const friendBlockMatch = /^\/api\/friends\/(\d+)\/block$/.exec(reqUrl.pathname);
    if (friendBlockMatch && method === 'POST') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      const targetId = Number(friendBlockMatch[1]);
      const result = friendStore.blockUser(auth.userId, targetId, Date.now());
      if (!result.ok) {
        sendJson(res, 400, { ok: false, error: result.error });
        return;
      }
      notifyFriendEvent(targetId, 'refresh', { reason: 'blocked' });
      sendJson(res, 200, { ok: true });
      return;
    }
    if (friendBlockMatch && method === 'DELETE') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      const targetId = Number(friendBlockMatch[1]);
      friendStore.unblockUser(auth.userId, targetId);
      sendJson(res, 200, { ok: true });
      return;
    }

    const friendMsgsMatch = /^\/api\/friends\/(\d+)\/messages$/.exec(reqUrl.pathname);
    if (friendMsgsMatch && method === 'GET') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      const peerId = Number(friendMsgsMatch[1]);
      if (!friendStore.areFriends(auth.userId, peerId)) {
        sendJson(res, 403, { ok: false, code: 'NOT_FRIENDS', error: '只能查看好友私聊记录' });
        return;
      }
      const limit = Number(reqUrl.searchParams.get('limit') ?? 60);
      const beforeIdRaw = reqUrl.searchParams.get('beforeId');
      const beforeId = beforeIdRaw ? Number(beforeIdRaw) : undefined;
      const messages = friendStore.listDirectMessages(auth.userId, peerId, limit, beforeId);
      friendStore.markDirectMessagesRead(auth.userId, peerId, Date.now());
      sendJson(res, 200, { ok: true, messages });
      return;
    }
    if (friendMsgsMatch && method === 'POST') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      try {
        const peerId = Number(friendMsgsMatch[1]);
        const body = (await readJsonBody(req)) as { content?: string };
        const result = friendStore.sendDirectMessage(auth.userId, peerId, body?.content ?? '', Date.now());
        if (!result.ok) {
          sendJson(res, 400, result);
          return;
        }
        notifyFriendEvent(peerId, 'message', {
          message: result.message,
          fromDisplayName: auth.profile.displayName,
        });
        sendJson(res, 200, result);
      } catch {
        sendJson(res, 400, { ok: false, code: 'INVALID_REQUEST', error: '消息发送请求无效' });
      }
      return;
    }

    const friendInviteMatch = /^\/api\/friends\/(\d+)\/invite$/.exec(reqUrl.pathname);
    if (friendInviteMatch && method === 'POST') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      try {
        const targetId = Number(friendInviteMatch[1]);
        const body = (await readJsonBody(req)) as { roomCode?: string };
        const roomCode = sanitizeRoomCode(body?.roomCode ?? '');
        if (!roomCode) {
          sendJson(res, 400, { ok: false, code: 'INVALID_ROOM', error: '请先进入一个房间后再邀请好友' });
          return;
        }
        const room = registry.rooms.get(roomCode);
        if (!room) {
          sendJson(res, 404, { ok: false, code: 'ROOM_NOT_FOUND', error: '房间不存在或已关闭' });
          return;
        }
        if (room.clients.size >= room.maxPlayers) {
          sendJson(res, 409, { ok: false, code: 'ROOM_FULL', error: '当前房间人数已满' });
          return;
        }
        const senderInRoom = Array.from(room.clients.values()).some((c) => c.userId === auth.userId);
        if (!senderInRoom) {
          sendJson(res, 403, { ok: false, code: 'NOT_IN_ROOM', error: '你当前不在此房间中，无法发送邀请' });
          return;
        }
        const result = friendStore.createRoomInvite(
          auth.userId,
          targetId,
          room.code,
          room.title,
          Date.now()
        );
        if (!result.ok) {
          sendJson(res, 400, result);
          return;
        }
        notifyFriendEvent(targetId, 'invite', {
          inviteId: result.inviteId,
          fromUserId: String(auth.userId),
          fromDisplayName: auth.profile.displayName,
          roomCode: room.code,
          roomTitle: room.title,
          playerCount: room.clients.size,
          maxPlayers: room.maxPlayers,
          hasPassword: Boolean(room.passwordHash),
        });
        sendJson(res, 200, { ok: true, inviteId: result.inviteId, roomCode: room.code });
      } catch {
        sendJson(res, 400, { ok: false, code: 'INVALID_REQUEST', error: '邀请请求格式无效' });
      }
      return;
    }

    const inviteRespondMatch = /^\/api\/friends\/invites\/(\d+)\/respond$/.exec(reqUrl.pathname);
    if (inviteRespondMatch && method === 'POST') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      try {
        const inviteId = Number(inviteRespondMatch[1]);
        const body = (await readJsonBody(req)) as { action?: string };
        const action = body?.action;
        if (action !== 'accept' && action !== 'decline') {
          sendJson(res, 400, { ok: false, code: 'INVALID_REQUEST', error: '操作类型无效' });
          return;
        }
        const invite = friendStore.getRoomInvite(inviteId);
        if (!invite || invite.toUserId !== auth.userId) {
          sendJson(res, 404, { ok: false, code: 'INVITE_NOT_FOUND', error: '房间邀请不存在' });
          return;
        }
        if (invite.status !== 'pending' || invite.expiresAt <= Date.now()) {
          if (invite.status === 'pending') friendStore.updateRoomInviteStatus(inviteId, 'expired');
          sendJson(res, 410, { ok: false, code: 'INVITE_EXPIRED', error: '该房间邀请已过期或已处理' });
          return;
        }
        if (action === 'decline') {
          friendStore.updateRoomInviteStatus(inviteId, 'declined');
          notifyFriendEvent(invite.fromUserId, 'inviteUpdated', {
            inviteId,
            status: 'declined',
            byDisplayName: auth.profile.displayName,
          });
          sendJson(res, 200, { ok: true, status: 'declined' });
          return;
        }
        // Validate room state before allowing one-click accept!
        const meta = enrichRoomInviteMeta(invite.roomCode);
        if (meta.roomStatus === 'missing' || meta.roomStatus === 'closed') {
          friendStore.updateRoomInviteStatus(inviteId, 'expired');
          sendJson(res, 410, { ok: false, code: 'ROOM_CLOSED', error: '目标房间已关闭或不存在' });
          return;
        }
        if (meta.playerCount >= meta.maxPlayers) {
          sendJson(res, 409, { ok: false, code: 'ROOM_FULL', error: '目标房间人数已满' });
          return;
        }
        friendStore.updateRoomInviteStatus(inviteId, 'accepted');
        notifyFriendEvent(invite.fromUserId, 'inviteUpdated', {
          inviteId,
          status: 'accepted',
          byDisplayName: auth.profile.displayName,
        });
        sendJson(res, 200, {
          ok: true,
          status: 'accepted',
          roomCode: invite.roomCode,
          roomTitle: meta.roomTitle || invite.roomTitle,
          hasPassword: meta.hasPassword,
        });
      } catch {
        sendJson(res, 400, { ok: false, code: 'INVALID_REQUEST', error: '邀请处理请求无效' });
      }
      return;
    }

    const friendRemoveMatch = /^\/api\/friends\/(\d+)$/.exec(reqUrl.pathname);
    if (friendRemoveMatch && method === 'DELETE') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      const friendId = Number(friendRemoveMatch[1]);
      friendStore.removeFriend(auth.userId, friendId);
      notifyFriendEvent(friendId, 'refresh', { reason: 'removed' });
      sendJson(res, 200, { ok: true });
      return;
    }

    // Cloud World Slots REST API (account-bound)
    if (reqUrl.pathname === '/api/worlds' && method === 'GET') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      const activeMap = registry.getActiveWorldRoomMap(Date.now());
      const worlds = cloudStore.listWorldsForOwner(auth.accountKey, activeMap);
      sendJson(res, 200, { ok: true, worlds, serverTime: Date.now() });
      return;
    }

    if (reqUrl.pathname.startsWith('/api/worlds/') && method === 'PATCH') {
      const rawWorldId = decodeURIComponent(reqUrl.pathname.slice('/api/worlds/'.length));
      const worldId = sanitizeWorldId(rawWorldId);
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      const token = auth.accountKey;
      try {
        const body = (await readJsonBody(req)) as { name?: string };
        const renamed = cloudStore.renameWorld(worldId, token, body?.name ?? '', Date.now());
        if (!renamed.ok) {
          const status =
            renamed.code === 'WORLD_NOT_FOUND'
              ? 404
              : renamed.code === 'WORLD_FORBIDDEN'
                ? 403
                : 400;
          sendJson(res, status, { ok: false, code: renamed.code, error: renamed.error });
          return;
        }
        const activeRoom = registry.findRoomByWorldId(worldId, Date.now());
        if (activeRoom) {
          activeRoom.worldName = renamed.meta.name;
          activeRoom.updatedAt = Date.now();
          persistRoomProgress(activeRoom, Date.now());
          broadcastRoomInfo(activeRoom);
        }
        const activeMap = registry.getActiveWorldRoomMap(Date.now());
        const world = cloudStore
          .listWorldsForOwner(token, activeMap)
          .find((w) => w.worldId === worldId);
        sendJson(res, 200, { ok: true, world });
      } catch {
        sendJson(res, 400, { ok: false, code: 'INVALID_WORLD_NAME', error: '请求体 JSON 格式无效' });
      }
      return;
    }

    if (reqUrl.pathname.startsWith('/api/worlds/') && method === 'DELETE') {
      const rawWorldId = decodeURIComponent(reqUrl.pathname.slice('/api/worlds/'.length));
      const worldId = sanitizeWorldId(rawWorldId);
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      const token = auth.accountKey;
      const activeRoom = registry.findRoomByWorldId(worldId, Date.now());
      if (activeRoom) {
        if (activeRoom.clients.size > 0) {
          sendJson(res, 409, {
            ok: false,
            code: 'WORLD_IN_USE',
            error: `该世界正在房间 #${activeRoom.code} 中游玩，请先退出房间后再删除`,
            activeRoomId: activeRoom.code,
          });
          return;
        }
        registry.evictEmptyRoom(activeRoom.code);
      }
      const deleted = cloudStore.deleteWorld(worldId, token);
      if (!deleted.ok) {
        const status = deleted.code === 'WORLD_NOT_FOUND' ? 404 : 403;
        sendJson(res, status, { ok: false, code: deleted.code, error: deleted.error });
        return;
      }
      sendJson(res, 200, { ok: true, worldId: deleted.worldId });
      return;
    }

    // Room Browser REST API (authoritative, never exposes passwords; verified accounts only)
    if (reqUrl.pathname === '/api/rooms' && method === 'GET') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      const q = reqUrl.searchParams.get('q') || undefined;
      const hideFull =
        reqUrl.searchParams.get('hideFull') === '1' ||
        reqUrl.searchParams.get('hideFull') === 'true';
      const publicOnly =
        reqUrl.searchParams.get('publicOnly') === '1' ||
        reqUrl.searchParams.get('publicOnly') === 'true';
      const rooms = registry.listPublicRooms({ q, hideFull, publicOnly }, Date.now());
      sendJson(res, 200, { ok: true, rooms, serverTime: Date.now() });
      return;
    }

    if (reqUrl.pathname === '/api/rooms' && method === 'POST') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      try {
        const body = (await readJsonBody(req)) as CreateRoomRequest;
        const now = Date.now();
        const hostName = sanitizeDisplayName(body?.hostName, auth.profile.displayName);
        const identity = cloudStore.resolveOrCreateIdentity(
          auth.accountKey,
          hostName,
          auth.profile.charIndex,
          now
        );

        if (body?.worldId) {
          const safeWorldId = sanitizeWorldId(body.worldId);
          const loaded = cloudStore.loadWorldSave(safeWorldId);
          if (!loaded) {
            sendJson(res, 404, {
              ok: false,
              code: 'WORLD_NOT_FOUND',
              error: '云存档世界不存在或已损坏',
            });
            return;
          }
          if (!identity || loaded.meta.ownerToken !== identity.token) {
            sendJson(res, 403, {
              ok: false,
              code: 'WORLD_FORBIDDEN',
              error: '无权使用该云存档世界开房',
            });
            return;
          }

          const created = registry.createRoom(
            {
              ...body,
              hostName,
              difficulty: loaded.payload.difficulty,
              playerToken: identity.token,
              startImmediately: body.startImmediately ?? true,
            },
            now,
            {
              worldId: loaded.meta.worldId,
              worldName: loaded.meta.name,
              ownerToken: loaded.meta.ownerToken,
              hostUserId: String(auth.userId),
              savePayload: loaded.payload,
            }
          );

          if (!created.ok) {
            const status =
              created.code === 'ROOM_ALREADY_EXISTS' || created.code === 'WORLD_ALREADY_HOSTED'
                ? 409
                : 400;
            sendJson(res, status, {
              ok: false,
              code: created.code,
              error: created.error,
              activeRoomId: created.activeRoomId,
            });
            return;
          }

          persistRoom(created.room, now);
          persistRoomMember(created.room, auth.userId, hostName, auth.profile.charIndex, false, now);
          sendJson(res, 201, {
            ok: true,
            room: created.summary,
            recoveredFromBackup: loaded.recoveredFromBackup,
          });
          return;
        }

        // Creating a brand-new world (owned by the authenticated account)
        const newWorldId = generateWorldId();
        const ownerToken = identity.token;
        const desiredWorldName =
          (body?.worldName || body?.title || '').trim() ||
          defaultWorldName(hostName, body?.roomId);
        const created = registry.createRoom(
          {
            ...body,
            hostName,
            playerToken: ownerToken,
          },
          now,
          {
            worldId: newWorldId,
            worldName: desiredWorldName,
            ownerToken,
            hostUserId: String(auth.userId),
          }
        );

        if (!created.ok) {
          const status = created.code === 'ROOM_ALREADY_EXISTS' ? 409 : 400;
          sendJson(res, status, { ok: false, code: created.code, error: created.error });
          return;
        }

        cloudStore.createWorldRecord({
          worldId: created.room.worldId,
          name: created.room.worldName,
          ownerToken,
          difficulty: created.room.sim.difficulty,
          savePayload: created.room.sim.exportSave(),
          now,
        });
        created.room.lastSavedAt = now;
        persistRoom(created.room, now);
        persistRoomMember(created.room, auth.userId, hostName, auth.profile.charIndex, false, now);

        sendJson(res, 201, { ok: true, room: registry.toPublicSummary(created.room) });
      } catch (err) {
        const msg =
          err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE'
            ? '请求体过大（超过 4MB 限制）'
            : '请求体 JSON 格式无效';
        sendJson(res, 400, { ok: false, code: 'INVALID_ROOM_CONFIG', error: msg });
      }
      return;
    }

    if (reqUrl.pathname.startsWith('/api/rooms/') && method === 'GET') {
      const auth = requireVerifiedRequest(req, reqUrl, res);
      if (!auth) return;
      const rawId = decodeURIComponent(reqUrl.pathname.slice('/api/rooms/'.length));
      const now = Date.now();
      tryRestorePersistedRoom(rawId, now);
      const summary = registry.getPublicSummary(rawId, now);
      if (!summary) {
        sendJson(res, 404, {
          ok: false,
          code: 'ROOM_NOT_FOUND',
          error: `房间 ${sanitizeRoomCode(rawId) || rawId} 不存在或已关闭`,
        });
        return;
      }
      sendJson(res, 200, { ok: true, room: summary });
      return;
    }

    const filePath = reqUrl.pathname === '/' ? '/index.html' : decodeURIComponent(reqUrl.pathname);
    const resolved = path.normalize(path.join(DIST_DIR, filePath));
    if (!resolved.startsWith(DIST_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    const candidate =
      fs.existsSync(resolved) && fs.statSync(resolved).isFile()
        ? resolved
        : path.join(DIST_DIR, 'index.html');

    if (!fs.existsSync(candidate)) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Raft2D server is running. Run "npm run build" first to serve the client bundle.');
      return;
    }

    const ext = path.extname(candidate).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const cacheControl = ext === '.html' ? 'no-cache' : 'public, max-age=3600';
    const compressible =
      ext === '.js' || ext === '.css' || ext === '.html' || ext === '.json' || ext === '.txt';
    const acceptGzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));

    if (compressible && acceptGzip) {
      const stat = fs.statSync(candidate);
      let cached = gzipAssetCache.get(candidate);
      if (!cached || cached.mtimeMs !== stat.mtimeMs) {
        if (gzipAssetCache.size >= MAX_GZIP_CACHE_ENTRIES) {
          const oldestKey = gzipAssetCache.keys().next().value;
          if (oldestKey !== undefined) gzipAssetCache.delete(oldestKey);
        }
        cached = {
          mtimeMs: stat.mtimeMs,
          buf: zlib.gzipSync(fs.readFileSync(candidate), { level: 6 }),
        };
        gzipAssetCache.set(candidate, cached);
      }
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Encoding': 'gzip',
        Vary: 'Accept-Encoding',
        'Cache-Control': cacheControl,
      });
      res.end(cached.buf);
      return;
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    });
    fs.createReadStream(candidate).pipe(res);
  });

  const wss = new WebSocketServer({
    server,
    path: '/ws',
    verifyClient: (info, cb) => {
      const token = extractSocketToken(info.req);
      const resolution = accounts.resolveToken(token);
      if (resolution.state === 'ok') {
        cb(true);
      } else if (resolution.state === 'unverified') {
        cb(false, 403, 'EMAIL_NOT_VERIFIED');
      } else {
        cb(false, 401, 'AUTH_REQUIRED');
      }
    },
    perMessageDeflate: WS_DEFLATE_ENABLED
      ? {
          zlibDeflateOptions: { level: 1 },
          zlibInflateOptions: { chunkSize: 10 * 1024 },
          threshold: 2048,
          concurrencyLimit: 4,
          serverNoContextTakeover: true,
          clientNoContextTakeover: true,
        }
      : false,
  });

  wss.on('connection', (ws, req) => {
    req.socket?.setNoDelay?.(true);

    const socketToken = extractSocketToken(req);
    const socketResolution = accounts.resolveToken(socketToken);
    if (socketResolution.state !== 'ok') {
      send(ws, {
        type: 'error',
        code: socketResolution.state === 'unverified' ? 'EMAIL_NOT_VERIFIED' : 'AUTH_REQUIRED',
        message: '请先登录并完成邮箱验证',
      });
      try {
        ws.close(socketResolution.state === 'unverified' ? 4403 : 4401);
      } catch {
        // ignore
      }
      return;
    }

    const conn: ClientConn = {
      id: crypto.randomUUID().slice(0, 8),
      ws,
      roomCode: null,
      playerToken: null,
      userId: socketResolution.userId,
      accountKey: accountStorageKey(socketResolution.userId),
      authToken: socketToken,
      alive: true,
      lastChatAt: 0,
      settingsOpen: false,
    };
    registerUserConnection(conn);

    ws.on('pong', () => {
      conn.alive = true;
    });

    ws.on('message', (data) => {
      conn.alive = true;
      let msg: ClientMessage;
      try {
        msg = JSON.parse(data.toString()) as ClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        send(ws, { type: 'pong', ts: msg.ts });
        return;
      }

      if (msg.type === 'friendAuth') {
        const token = String(msg.token ?? '').trim();
        if (token) {
          const resolved = accounts.resolveToken(token);
          if (resolved.state === 'ok') {
            conn.userId = Number(resolved.userId);
            conn.accountKey = accountStorageKey(resolved.userId);
            conn.authToken = token;
            registerUserConnection(conn);
          }
        }
        return;
      }

      if (msg.type === 'listRooms') {
        send(ws, {
          type: 'roomList',
          rooms: registry.listPublicRooms({}, Date.now()),
          serverTime: Date.now(),
        });
        return;
      }

      if (msg.type === 'leaveRoom') {
        void removeClientFromRoom(conn, { awaitSave: false }).then(({ savedAt }) => {
          send(ws, { type: 'leftRoom', savedAt });
          if (conn.userId !== null) notifyFriendsPresence(conn.userId);
        });
        return;
      }

      if (msg.type === 'saveAndLeave') {
        void removeClientFromRoom(conn, { awaitSave: true }).then(({ savedAt }) => {
          send(ws, { type: 'leftRoom', savedAt });
          if (conn.userId !== null) notifyFriendsPresence(conn.userId);
        });
        return;
      }

      if (msg.type === 'join') {
        const now = Date.now();
        const clientBuild = String(msg.clientBuildId ?? '').trim();
        if (
          clientBuild &&
          /^\d+$/.test(clientBuild) &&
          /^\d+$/.test(MIN_CLIENT_BUILD_ID) &&
          Number(clientBuild) < Number(MIN_CLIENT_BUILD_ID)
        ) {
          send(ws, {
            type: 'error',
            code: 'BUILD_MISMATCH',
            message: '客户端版本过旧，服务端已完成更新，请刷新页面后重试',
          });
          try {
            ws.close(4426);
          } catch {
            // ignore
          }
          return;
        }
        if (conn.userId === null || !conn.accountKey) {
          send(ws, { type: 'error', code: 'AUTH_REQUIRED', message: '请先登录并完成邮箱验证' });
          return;
        }
        const liveProfile = accounts.loadProfile(conn.userId);
        if (!liveProfile || !liveProfile.emailVerified) {
          send(ws, { type: 'error', code: 'EMAIL_NOT_VERIFIED', message: '邮箱尚未验证' });
          try {
            ws.close(4403);
          } catch {
            // ignore
          }
          return;
        }
        const identity = cloudStore.resolveOrCreateIdentity(
          conn.accountKey,
          liveProfile.displayName,
          liveProfile.charIndex,
          now
        );
        conn.playerToken = identity.token;

        const targetCode = sanitizeRoomCode(msg.roomCode);
        // Rehydrate a persisted active room after server restart/redeploy before
        // falling back to createIfMissing/ROOM_NOT_FOUND.
        tryRestorePersistedRoom(targetCode, now);
        const auth = registry.authorizeJoin(
          targetCode,
          conn.id,
          {
            password: msg.password,
            createIfMissing: msg.createIfMissing === true,
            hostName: sanitizeDisplayName(msg.name, liveProfile.displayName),
            difficulty: msg.difficulty,
            playerToken: identity.token,
            hostUserId: String(conn.userId),
          },
          now
        );

        if (!auth.ok) {
          send(ws, {
            type: 'error',
            code: auth.code,
            message: auth.error,
            roomId: auth.roomId,
          });
          return;
        }

        const room = auth.room;
        if (conn.roomCode && conn.roomCode !== room.code) {
          void removeClientFromRoom(conn, { awaitSave: false });
        }

        // Seat recovery: reuse the persisted seat / profile of this account in this room.
        let savedMember: ReturnType<AccountStore['findRoomMember']> = null;
        try {
          savedMember = accountStore.findRoomMember(room.code, conn.userId);
        } catch {
          savedMember = null;
        }
        const joinName = sanitizeDisplayName(
          msg.name || savedMember?.displayName || liveProfile.displayName,
          liveProfile.displayName
        );
        const joinCharIndex =
          Number.isInteger(msg.charIndex) && msg.charIndex >= 0 && msg.charIndex <= 3
            ? sanitizeCharIndex(msg.charIndex, liveProfile.charIndex)
            : savedMember
              ? savedMember.charIndex
              : liveProfile.charIndex;

        // Seamless refresh/rejoin: if the same account has a stale open socket in this room,
        // flush its live state and replace it cleanly without leaving a ghost avatar.
        let restoredSave: PlayerWorldSave | null = null;
        const dup = registry.findClientByToken(room, identity.token, conn.id);
        if (dup) {
          const liveSave = room.sim.exportPlayerSave(dup.clientId, room.worldId, identity.token);
          if (liveSave) {
            restoredSave = liveSave;
            void cloudStore.savePlayerSaveAsync(liveSave);
          }
          dup.client.roomCode = null;
          registry.detachClient(room.code, dup.clientId, now);
          send(dup.client.ws, {
            type: 'error',
            code: 'REPLACED_BY_NEW_SESSION',
            message: '你在另一标签页重新连接了该房间',
            roomId: room.code,
          });
          try {
            dup.client.ws.close();
          } catch {
            // ignore
          }
        } else {
          restoredSave = cloudStore.loadPlayerSave(room.worldId, identity.token);
        }

        conn.roomCode = room.code;
        const { isNew } = registry.attachClient(
          room,
          conn.id,
          conn,
          joinName,
          joinCharIndex,
          now,
          identity.token,
          restoredSave,
          { hostUserId: String(conn.userId) }
        );

        // Persist room host ownership & seat for reconnect recovery.
        persistRoom(room, now);
        persistRoomMember(room, conn.userId, joinName, joinCharIndex, true, now);

        if (msg.difficulty && room.sim.phase === 'lobby' && room.hostId === conn.id) {
          room.sim.setDifficulty(msg.difficulty);
        }
        // The pre-start waiting lobby is deprecated: joining a room always starts
        // (or resumes) the voyage immediately.
        if (room.sim.phase === 'lobby') {
          room.sim.startGame(msg.difficulty ?? room.sim.difficulty);
          room.startedAt = now;
          room.matchSettled = false;
          persistRoomProgress(room, now);
        }

        // Ensure fallback-created rooms also have an initial cloud world record for their owner
        if (room.ownerToken && !cloudStore.getWorldMeta(room.worldId)) {
          cloudStore.createWorldRecord({
            worldId: room.worldId,
            name: room.worldName,
            ownerToken: room.ownerToken,
            difficulty: room.sim.difficulty,
            savePayload: room.sim.exportSave(),
            now,
          });
          room.lastSavedAt = now;
        }

        const summary = registry.toPublicSummary(room);
        const joinedPlayer = room.sim.players.get(conn.id);
        const connIsOp = resolveRoomIsOp(conn, room);
        send(ws, {
          type: 'welcome',
          playerId: conn.id,
          playerToken: identity.token,
          roomCode: room.code,
          worldId: room.worldId,
          worldName: room.worldName,
          lastSavedAt: room.lastSavedAt,
          maxPlayers: room.maxPlayers,
          isHost: room.hostId === conn.id,
          isOp: connIsOp,
          debugAllowed: connIsOp,
          serverBuildId: SERVER_BUILD_ID,
          minClientBuildId: MIN_CLIENT_BUILD_ID,
          protocolVersion: PROTOCOL_VERSION,
          chatHistory: room.chatHistory,
          roomInfo: summary,
          profile: accounts.loadProfile(conn.userId) ?? liveProfile,
        });

        // Update pause state BEFORE sending initial snapshot so joining player immediately
        // sees `paused: false` and solo player waiting in settings receives the resume delta.
        syncRoomPauseState(room, true);

        const snap = room.sim.snapshot();
        snap.perf = buildPerfMetrics(room);
        const fullBytes = send(ws, { type: 'state', state: snap });
        room.fullPayloadBytes = fullBytes;
        room.sim.invalidateDeltaCache();

        if (isNew && joinedPlayer && room.clients.size > 1 && !dup) {
          broadcastChat(room, {
            senderId: 'system',
            senderName: '系统',
            charIndex: joinedPlayer.charIndex,
            text: `${joinedPlayer.name} 登上了木筏`,
            system: true,
          });
        }
        broadcastRoomInfo(room);
        return;
      }

      if (!conn.roomCode) return;
      const room = registry.rooms.get(conn.roomCode);
      if (!room) return;

      if (msg.type === 'saveNow') {
        void saveRoomNow(room, [], true);
      } else if (msg.type === 'setPaused') {
        conn.settingsOpen = Boolean(msg.paused);
        syncRoomPauseState(room);
      } else if (msg.type === 'updateProfile') {
        const now = Date.now();
        const name = sanitizeDisplayName(msg.name);
        const charIndex = sanitizeCharIndex(msg.charIndex, 0);
        registry.updateMemberProfile(room, conn.id, name, charIndex, now);
        if (conn.userId !== null) {
          const updated = accountStore.updateProfile(
            conn.userId,
            { displayName: name, charIndex },
            undefined,
            now
          );
          if (updated.ok) {
            notifyProfileSync(conn.userId, updated.profile);
            if (conn.accountKey) {
              cloudStore.resolveOrCreateIdentity(
                conn.accountKey,
                updated.profile.displayName,
                updated.profile.charIndex,
                now
              );
            }
          }
          persistRoomMember(room, conn.userId, name, charIndex, true, now);
        }
        broadcastRoomInfo(room);
      } else if (msg.type === 'setDifficulty') {
        room.sim.setDifficulty(msg.difficulty);
        room.updatedAt = Date.now();
        room.sim.invalidateDeltaCache();
        markRoomDirtyForSave(room);
        broadcastRoomInfo(room);
      } else if (msg.type === 'startGame') {
        room.sim.startGame(msg.difficulty);
        room.updatedAt = Date.now();
        room.startedAt = Date.now();
        room.matchSettled = false;
        persistRoomProgress(room, room.updatedAt);
        void saveRoomNow(room, [], true);
        broadcastFullState(room);
        broadcastRoomInfo(room);
      } else if (msg.type === 'restartGame') {
        room.sim.restartGame(msg.difficulty);
        room.updatedAt = Date.now();
        room.startedAt = Date.now();
        room.matchSettled = false;
        persistRoomProgress(room, room.updatedAt);
        void saveRoomNow(room, [], true);
        broadcastFullState(room);
        broadcastRoomInfo(room);
      } else if (msg.type === 'loadSave') {
        if (room.sim.loadSave(msg.saveData)) {
          room.updatedAt = Date.now();
          room.startedAt = room.updatedAt;
          room.matchSettled = false;
          persistRoomProgress(room, room.updatedAt);
          void saveRoomNow(room, [], true);
          broadcastFullState(room);
          broadcastRoomInfo(room);
        } else {
          send(ws, {
            type: 'error',
            code: 'INVALID_SAVE_DATA',
            message: '存档文件格式无效或已损坏',
          });
        }
      } else if (msg.type === 'input') {
        room.sim.setInput(conn.id, msg.input);
      } else if (msg.type === 'action') {
        room.sim.handleAction(conn.id, msg);
        if (MILESTONE_ACTIONS.has(msg.action)) {
          markRoomDirtyForSave(room);
        }
      } else if (msg.type === 'chat') {
        const now = Date.now();
        if (now - conn.lastChatAt < CHAT_RATE_LIMIT_MS) return;
        const cleaned = String(msg.text || '')
          .replace(/[\r\n\t]+/g, ' ')
          .trim()
          .slice(0, 120);
        if (!cleaned) return;
        conn.lastChatAt = now;
        const p = room.sim.players.get(conn.id);
        if (!p) return;

        const normalizedCmd = cleaned.trim().toLowerCase().replace(/\s+/g, ' ');
        if (normalizedCmd === '/op') {
          const authorized = resolveRoomIsOp(conn, room);
          send(ws, {
            type: 'chat',
            message: {
              id: room.nextChatId++,
              senderId: 'system',
              senderName: '调试',
              charIndex: 0,
              text: authorized
                ? '服务器 OP 权限：已授权（可使用 /op 调试菜单）'
                : '权限不足：当前账号未获服务端 OP 授权（仅本地 UI 叠加层可用）',
              ts: Date.now(),
              system: true,
            },
          } satisfies ServerMessage);
          return;
        }

        if (normalizedCmd === '/warp' || normalizedCmd.startsWith('/warp ')) {
          if (!resolveRoomIsOp(conn, room)) {
            denyDebugCommand(ws, '/warp 传送');
            return;
          }
          const dist = Number(normalizedCmd.split(' ')[1]) || 35;
          const res = room.sim.handleDebugCommand(conn.id, {
            kind: 'warpNearIsland',
            distance: dist,
          });
          broadcastChat(room, {
            senderId: 'system',
            senderName: '调试',
            charIndex: 0,
            text: res.message,
            system: true,
          });
          broadcastFullState(room);
          return;
        }

        broadcastChat(room, {
          senderId: p.id,
          senderName: p.name,
          charIndex: p.charIndex,
          text: cleaned,
        });
      } else if (msg.type === 'debug') {
        if (!resolveRoomIsOp(conn, room)) {
          denyDebugCommand(ws, '调试修改器指令');
          return;
        }
        const debugCmd = msg.command;
        if (debugCmd.kind === 'forceCloudSave') {
          void saveRoomNow(room, [], true).then((res) => {
            const timeStr = res.savedAt
              ? new Date(res.savedAt).toLocaleTimeString('zh-CN', { hour12: false })
              : '';
            broadcastChat(room, {
              senderId: 'system',
              senderName: '调试',
              charIndex: 0,
              text: res.ok
                ? `已强制触发云存档快照${timeStr ? `（${timeStr}）` : ''}`
                : '云存档快照写入失败，请查看服务端日志',
              system: true,
            });
          });
          return;
        }
        const res = room.sim.handleDebugCommand(conn.id, debugCmd);
        if (!res.ok) {
          send(ws, { type: 'error', message: res.message });
        }
        broadcastChat(room, {
          senderId: 'system',
          senderName: '调试',
          charIndex: 0,
          text: res.message,
          system: true,
        });
        if (debugCmd.kind === 'warpNearIsland') {
          broadcastFullState(room);
        }
      }
    });

    ws.on('close', () => {
      void removeClientFromRoom(conn, { awaitSave: false });
      unregisterUserConnection(conn);
    });

    ws.on('error', () => {
      void removeClientFromRoom(conn, { awaitSave: false });
      unregisterUserConnection(conn);
    });
  });

  const heartbeatTimer = setInterval(() => {
    for (const room of registry.rooms.values()) {
      for (const c of Array.from(room.clients.values())) {
        if (
          !c.alive ||
          c.ws.readyState === WebSocket.CLOSED ||
          c.ws.readyState === WebSocket.CLOSING
        ) {
          c.ws.terminate();
          void removeClientFromRoom(c, { awaitSave: false });
          continue;
        }
        c.alive = false;
        if (c.ws.readyState === WebSocket.OPEN) {
          c.ws.ping();
        }
      }
    }
  }, HEARTBEAT_INTERVAL_MS);

  let broadcastCounter = 0;
  const simTimer = setInterval(() => {
    const now = Date.now();
    broadcastCounter = (broadcastCounter + 1) % STATE_BROADCAST_EVERY;
    const shouldBroadcast = broadcastCounter === 0;

    registry.pruneExpiredRooms(now);

    for (const [code, room] of Array.from(registry.rooms.entries())) {
      if (room.clients.size === 0) continue;

      const prevDay = room.sim.clock.day;
      const prevPhase = room.sim.phase;
      if (room.sim.paused && room.sim.phase === 'playing') {
        if (!shouldBroadcast) continue;
        const perf = buildPerfMetrics(room);
        const delta = room.sim.buildDelta(perf);
        const payload = JSON.stringify({ type: 'delta', delta } satisfies ServerMessage);
        room.lastPayloadBytes = Buffer.byteLength(payload, 'utf8');
        if (room.fullPayloadBytes === 0) room.fullPayloadBytes = room.lastPayloadBytes;
        for (const c of room.clients.values()) {
          if (c.ws.readyState === WebSocket.OPEN && c.ws.bufferedAmount < MAX_WS_BUFFERED_BYTES) {
            c.ws.send(payload);
          }
        }
        continue;
      }
      const t0 = performance.now();
      try {
        room.sim.step(DT_FIXED);
      } catch (err) {
        console.error(`[Sim] Tick error in room ${code}:`, err);
        continue;
      }
      const elapsedMs = performance.now() - t0;
      room.tickMsSamples.push(elapsedMs);
      if (room.tickMsSamples.length > 20) room.tickMsSamples.shift();
      if (elapsedMs > room.tickMsMax) room.tickMsMax = elapsedMs;
      if (room.sim.tick % 200 === 0) room.tickMsMax = elapsedMs;

      if (room.sim.clock.day !== prevDay || room.sim.phase !== prevPhase) {
        room.updatedAt = now;
        markRoomDirtyForSave(room, now);
        if (room.sim.phase !== prevPhase) {
          persistRoomProgress(room, now);
        }
        if (
          prevPhase === 'playing' &&
          (room.sim.phase === 'gameover' || room.sim.phase === 'victory')
        ) {
          settleRoomMatch(room, now);
        }
        broadcastRoomInfo(room);
      }

      if (!room.saving) {
        const debouncedReady =
          room.dirtySaveAt !== null && now - room.dirtySaveAt >= AUTOSAVE_DEBOUNCE_MS;
        const periodicReady = now - room.lastSavedAt >= AUTOSAVE_INTERVAL_MS;
        if (debouncedReady || periodicReady) {
          void saveRoomNow(room, [], false);
        }
      }

      if (!shouldBroadcast) continue;

      const perf = buildPerfMetrics(room);
      const delta = room.sim.buildDelta(perf);
      if (delta.events.some((ev) => MILESTONE_EVENTS.has(ev.kind))) {
        markRoomDirtyForSave(room, now);
      }
      const payload = JSON.stringify({ type: 'delta', delta } satisfies ServerMessage);
      room.lastPayloadBytes = Buffer.byteLength(payload, 'utf8');
      if (room.fullPayloadBytes === 0) room.fullPayloadBytes = room.lastPayloadBytes;

      for (const c of room.clients.values()) {
        if (c.ws.readyState === WebSocket.OPEN && c.ws.bufferedAmount < MAX_WS_BUFFERED_BYTES) {
          c.ws.send(payload);
        }
      }
    }
  }, Math.round(1000 / TICK_RATE));

  const start = (): Promise<{ port: number }> =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(PORT, HOST, () => {
        server.off('error', reject);
        const addr = server.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : PORT;
        resolve({ port: boundPort });
      });
    });

  const flushActiveRooms = async (): Promise<void> => {
    const activeRooms = Array.from(registry.rooms.values()).filter(
      (room) => room.clients.size > 0 || room.sim.phase !== 'lobby'
    );
    if (activeRooms.length === 0) return;
    await Promise.allSettled(
      activeRooms.map(async (room) => {
        try {
          if (room.clients.size > 0) {
            broadcastChat(room, {
              senderId: 'system',
              senderName: '系统',
              charIndex: 0,
              text: '服务器即将更新，正在保存当前对局云存档...',
              system: true,
            });
          }
          await saveRoomNow(room, [], true);
          persistRoomProgress(room, Date.now());
        } catch (err) {
          console.error(`[CloudSave] Shutdown snapshot failed for room ${room.code}:`, err);
        }
      })
    );
  };

  const close = async (): Promise<void> => {
    clearInterval(simTimer);
    clearInterval(heartbeatTimer);
    for (const room of registry.rooms.values()) {
      saveRoomToDiskSync(room);
      persistRoomProgress(room, Date.now());
      // Keep records of rooms that still have players open (closed_at NULL) so a
      // redeploy can lazily restore them; only mark abandoned/empty rooms closed.
      if (room.clients.size === 0) closeRoomRecord(room);
    }
    for (const client of wss.clients) {
      client.terminate();
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await cloudStore.flushAll();
    try {
      db.close();
    } catch {
      // ignore double close
    }
  };

  return { server, wss, registry, cloudStore, db, accounts, accountStore, friendStore, start, flushActiveRooms, close };
}
