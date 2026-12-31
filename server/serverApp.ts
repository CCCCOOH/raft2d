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
  sanitizePlayerToken,
  sanitizeRoomCode,
  sanitizeWorldId,
} from '../src/shared/constants.js';
import type {
  ChatMessage,
  ClientActionType,
  ClientMessage,
  CreateRoomRequest,
  GameEvent,
  PlayerWorldSave,
  ServerMessage,
  ServerPerfMetrics,
} from '../src/shared/types.js';
import { CloudSaveStore, generateWorldId } from './cloudSaveStore.js';
import { RoomRegistry, type ManagedRoom } from './roomRegistry.js';

export interface ClientConn {
  id: string;
  ws: WebSocket;
  roomCode: string | null;
  playerToken: string | null;
  alive: boolean;
  lastChatAt: number;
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
}

export interface RaftServerInstance {
  server: http.Server;
  wss: WebSocketServer;
  registry: RoomRegistry<ClientConn>;
  cloudStore: CloudSaveStore;
  start: () => Promise<{ port: number }>;
  close: () => Promise<void>;
}

const DEFAULT_AUTOSAVE_INTERVAL_MS = 60_000;
const DEFAULT_AUTOSAVE_DEBOUNCE_MS = 2_500;
const MAX_WS_BUFFERED_BYTES = 48 * 1024;
const MAX_CHAT_HISTORY = 30;
const CHAT_RATE_LIMIT_MS = 350;
const MAX_GZIP_CACHE_ENTRIES = 64;
const MAX_JSON_BODY_BYTES = 4 * 1024 * 1024;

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

function extractRequestToken(req: http.IncomingMessage, reqUrl: URL, bodyToken?: unknown): string {
  const headerVal = req.headers['x-player-token'];
  const fromHeader = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  const fromQuery = reqUrl.searchParams.get('token') ?? '';
  const raw = typeof bodyToken === 'string' && bodyToken ? bodyToken : fromHeader || fromQuery;
  return sanitizePlayerToken(raw || '');
}

export function createRaftServer(opts: RaftServerOptions = {}): RaftServerInstance {
  const PORT = opts.port ?? Number(process.env.PORT || 3000);
  const HOST = opts.host ?? '0.0.0.0';
  const SERVER_STARTED_AT = new Date().toISOString();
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
      saveRoomToDiskSync(room as unknown as Room);
    },
  });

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

  async function removeClientFromRoom(
    conn: ClientConn,
    optsRemove?: { awaitSave?: boolean; silent?: boolean }
  ): Promise<{ savedAt?: number }> {
    if (!conn.roomCode) return {};
    const prevCode = conn.roomCode;
    conn.roomCode = null;
    const res = registry.detachClient(prevCode, conn.id, Date.now());
    if (!res) return {};
    const { room, leavingName, leavingPlayerSave } = res;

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

    if (reqUrl.pathname === '/health') {
      registry.pruneExpiredRooms(Date.now());
      const roomList = Array.from(registry.rooms.values());
      const perfs = roomList.map((r) => buildPerfMetrics(r));
      sendJson(res, 200, {
        ok: true,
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

    // Player Identity Token Issuance & Profile Sync (Zero-friction cloud save auth)
    if (reqUrl.pathname === '/api/identity' && method === 'POST') {
      try {
        const body = (await readJsonBody(req)) as {
          token?: string;
          name?: string;
          charIndex?: number;
        };
        const reqToken = extractRequestToken(req, reqUrl, body?.token);
        const profile = cloudStore.resolveOrCreateIdentity(
          reqToken || undefined,
          body?.name,
          body?.charIndex,
          Date.now()
        );
        sendJson(res, 200, { ok: true, identity: profile });
      } catch {
        sendJson(res, 400, { ok: false, code: 'INVALID_ROOM_CONFIG', error: '身份请求格式无效' });
      }
      return;
    }

    // Cloud World Slots REST API
    if (reqUrl.pathname === '/api/worlds' && method === 'GET') {
      const token = extractRequestToken(req, reqUrl);
      if (!token) {
        sendJson(res, 400, {
          ok: false,
          code: 'INVALID_PLAYER_TOKEN',
          error: '缺少有效的玩家身份令牌',
        });
        return;
      }
      const activeMap = registry.getActiveWorldRoomMap(Date.now());
      const worlds = cloudStore.listWorldsForOwner(token, activeMap);
      sendJson(res, 200, { ok: true, worlds, serverTime: Date.now() });
      return;
    }

    if (reqUrl.pathname.startsWith('/api/worlds/') && method === 'PATCH') {
      const rawWorldId = decodeURIComponent(reqUrl.pathname.slice('/api/worlds/'.length));
      const worldId = sanitizeWorldId(rawWorldId);
      const token = extractRequestToken(req, reqUrl);
      if (!token) {
        sendJson(res, 400, {
          ok: false,
          code: 'INVALID_PLAYER_TOKEN',
          error: '缺少有效的玩家身份令牌',
        });
        return;
      }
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
      const token = extractRequestToken(req, reqUrl);
      if (!token) {
        sendJson(res, 400, {
          ok: false,
          code: 'INVALID_PLAYER_TOKEN',
          error: '缺少有效的玩家身份令牌',
        });
        return;
      }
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

    // Room Browser REST API (authoritative, never exposes passwords)
    if (reqUrl.pathname === '/api/rooms' && method === 'GET') {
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
      try {
        const body = (await readJsonBody(req)) as CreateRoomRequest;
        const reqToken = extractRequestToken(req, reqUrl, body?.playerToken);
        const now = Date.now();
        const identity = reqToken
          ? cloudStore.resolveOrCreateIdentity(reqToken, body?.hostName, undefined, now)
          : null;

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
              difficulty: loaded.payload.difficulty,
              playerToken: identity.token,
              startImmediately: body.startImmediately ?? true,
            },
            now,
            {
              worldId: loaded.meta.worldId,
              worldName: loaded.meta.name,
              ownerToken: loaded.meta.ownerToken,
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

          sendJson(res, 201, {
            ok: true,
            room: created.summary,
            recoveredFromBackup: loaded.recoveredFromBackup,
          });
          return;
        }

        // Creating a brand-new world
        const newWorldId = generateWorldId();
        const ownerToken = identity?.token || '';
        const desiredWorldName =
          (body?.worldName || body?.title || '').trim() ||
          defaultWorldName(body?.hostName, body?.roomId);
        const created = registry.createRoom(
          {
            ...body,
            playerToken: ownerToken || undefined,
          },
          now,
          {
            worldId: newWorldId,
            worldName: desiredWorldName,
            ownerToken,
          }
        );

        if (!created.ok) {
          const status = created.code === 'ROOM_ALREADY_EXISTS' ? 409 : 400;
          sendJson(res, status, { ok: false, code: created.code, error: created.error });
          return;
        }

        if (ownerToken) {
          cloudStore.createWorldRecord({
            worldId: created.room.worldId,
            name: created.room.worldName,
            ownerToken,
            difficulty: created.room.sim.difficulty,
            savePayload: created.room.sim.exportSave(),
            now,
          });
          created.room.lastSavedAt = now;
        }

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
      const rawId = decodeURIComponent(reqUrl.pathname.slice('/api/rooms/'.length));
      const summary = registry.getPublicSummary(rawId, Date.now());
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

    const conn: ClientConn = {
      id: crypto.randomUUID().slice(0, 8),
      ws,
      roomCode: null,
      playerToken: null,
      alive: true,
      lastChatAt: 0,
    };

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
        });
        return;
      }

      if (msg.type === 'saveAndLeave') {
        void removeClientFromRoom(conn, { awaitSave: true }).then(({ savedAt }) => {
          send(ws, { type: 'leftRoom', savedAt });
        });
        return;
      }

      if (msg.type === 'join') {
        const now = Date.now();
        const identity = cloudStore.resolveOrCreateIdentity(
          msg.playerToken,
          msg.name,
          msg.charIndex,
          now
        );
        conn.playerToken = identity.token;

        const targetCode = sanitizeRoomCode(msg.roomCode);
        const auth = registry.authorizeJoin(
          targetCode,
          conn.id,
          {
            password: msg.password,
            createIfMissing: msg.createIfMissing === true,
            hostName: msg.name,
            difficulty: msg.difficulty,
            playerToken: identity.token,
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

        // Seamless refresh/rejoin: if same playerToken has a stale open socket in this room,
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
          msg.name,
          msg.charIndex,
          now,
          identity.token,
          restoredSave
        );

        if (msg.difficulty && room.sim.phase === 'lobby' && room.hostId === conn.id) {
          room.sim.setDifficulty(msg.difficulty);
        }
        if (msg.startIfLobby && room.sim.phase === 'lobby') {
          room.sim.startGame(msg.difficulty ?? room.sim.difficulty);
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
          debugAllowed: ENABLE_DEBUG_TOOLS,
          chatHistory: room.chatHistory,
          roomInfo: summary,
        });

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
      } else if (msg.type === 'updateProfile') {
        registry.updateMemberProfile(room, conn.id, msg.name, msg.charIndex, Date.now());
        if (conn.playerToken) {
          cloudStore.resolveOrCreateIdentity(conn.playerToken, msg.name, msg.charIndex, Date.now());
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
        void saveRoomNow(room, [], true);
        broadcastFullState(room);
        broadcastRoomInfo(room);
      } else if (msg.type === 'restartGame') {
        room.sim.restartGame(msg.difficulty);
        room.updatedAt = Date.now();
        void saveRoomNow(room, [], true);
        broadcastFullState(room);
        broadcastRoomInfo(room);
      } else if (msg.type === 'loadSave') {
        if (room.sim.loadSave(msg.saveData)) {
          room.updatedAt = Date.now();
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

        if (cleaned.startsWith('/warp')) {
          if (!ENABLE_DEBUG_TOOLS) {
            send(ws, {
              type: 'error',
              message: '当前服务器未开启调试工具 (ENABLE_DEBUG_TOOLS=true)',
            });
            return;
          }
          const dist = Number(cleaned.split(/\s+/)[1]) || 35;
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
        if (!ENABLE_DEBUG_TOOLS) {
          send(ws, {
            type: 'error',
            message: '服务端未启用调试修改器（需开发环境或 ENABLE_DEBUG_TOOLS=true）',
          });
          return;
        }
        const res = room.sim.handleDebugCommand(conn.id, msg.command);
        broadcastChat(room, {
          senderId: 'system',
          senderName: '调试',
          charIndex: 0,
          text: res.message,
          system: true,
        });
        if (msg.command.kind === 'warpNearIsland') {
          broadcastFullState(room);
        }
      }
    });

    ws.on('close', () => {
      void removeClientFromRoom(conn, { awaitSave: false });
    });

    ws.on('error', () => {
      void removeClientFromRoom(conn, { awaitSave: false });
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

  const close = async (): Promise<void> => {
    clearInterval(simTimer);
    clearInterval(heartbeatTimer);
    for (const room of registry.rooms.values()) {
      saveRoomToDiskSync(room);
    }
    for (const client of wss.clients) {
      client.terminate();
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await cloudStore.flushAll();
  };

  return { server, wss, registry, cloudStore, start, close };
}
