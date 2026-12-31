import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { performance } from 'node:perf_hooks';
import { WebSocketServer, WebSocket } from 'ws';
import { DT_FIXED, MAX_PLAYERS, TICK_RATE } from '../src/shared/constants.js';
import { RaftSimulation } from '../src/shared/simulation.js';
import { validateSavePayload } from '../src/shared/systems/save.js';
import type {
  ChatMessage,
  ClientMessage,
  SaveFilePayload,
  ServerMessage,
  ServerPerfMetrics,
} from '../src/shared/types.js';

interface ClientConn {
  id: string;
  ws: WebSocket;
  roomCode: string | null;
  alive: boolean;
  lastChatAt: number;
}

interface Room {
  code: string;
  sim: RaftSimulation;
  clients: Map<string, ClientConn>;
  hostId: string | null;
  emptySince: number | null;
  lastSavedAt: number;
  saving: boolean;
  chatHistory: ChatMessage[];
  nextChatId: number;
  tickMsSamples: number[];
  tickMsMax: number;
  lastPayloadBytes: number;
  fullPayloadBytes: number;
}

const PORT = Number(process.env.PORT || 3000);
const SERVER_STARTED_AT = new Date().toISOString();
const DIST_DIR = path.resolve(process.cwd(), 'dist');
const SAVE_DIR = path.resolve(process.cwd(), 'data', 'saves');
const AUTOSAVE_INTERVAL_MS = 30_000;
const MAX_WS_BUFFERED_BYTES = 48 * 1024;
const LOW_SPEC_MODE = process.env.LOW_SPEC_MODE === 'true';
const STATE_BROADCAST_EVERY = Number(process.env.BROADCAST_EVERY || (LOW_SPEC_MODE ? 2 : 2)); // 10 Hz broadcast on 20 Hz sim
const ENABLE_DEBUG_TOOLS =
  process.env.ENABLE_DEBUG_TOOLS === 'true' ||
  (process.env.ENABLE_DEBUG_TOOLS !== 'false' && process.env.NODE_ENV !== 'production');
const WS_DEFLATE_ENABLED = process.env.WS_DEFLATE !== 'false';
const HEARTBEAT_INTERVAL_MS = 15_000;
const MAX_CHAT_HISTORY = 30;
const CHAT_RATE_LIMIT_MS = 350;

fs.mkdirSync(SAVE_DIR, { recursive: true });

const MAX_GZIP_CACHE_ENTRIES = 64;
const gzipAssetCache = new Map<string, { mtimeMs: number; buf: Buffer }>();

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const rooms = new Map<string, Room>();

function normalizeRoomCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return cleaned || 'RAFT';
}

function savePathFor(code: string): string {
  return path.join(SAVE_DIR, `${normalizeRoomCode(code)}.json`);
}

function saveRoomToDiskAsync(room: Room): void {
  if (room.sim.phase === 'lobby' || room.saving) return;
  room.saving = true;
  const payload = JSON.stringify(room.sim.exportSave());
  const fp = savePathFor(room.code);
  const tmp = `${fp}.tmp`;
  fs.promises
    .writeFile(tmp, payload, 'utf8')
    .then(() => fs.promises.rename(tmp, fp))
    .then(() => {
      room.lastSavedAt = Date.now();
    })
    .catch((err) => {
      console.error(`[Save] Failed to save room ${room.code}:`, err);
    })
    .finally(() => {
      room.saving = false;
    });
}

function saveRoomToDiskSync(room: Room): void {
  if (room.sim.phase === 'lobby') return;
  try {
    const payload = room.sim.exportSave();
    const fp = savePathFor(room.code);
    fs.writeFileSync(`${fp}.tmp`, JSON.stringify(payload), 'utf8');
    fs.renameSync(`${fp}.tmp`, fp);
    room.lastSavedAt = Date.now();
  } catch (err) {
    console.error(`[Save] Failed to save room ${room.code}:`, err);
  }
}

function tryLoadRoomFromDisk(code: string): SaveFilePayload | null {
  const fp = savePathFor(code);
  if (!fs.existsSync(fp)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(fp, 'utf8')) as unknown;
    return validateSavePayload(raw) ? raw : null;
  } catch {
    return null;
  }
}

function getOrCreateRoom(code: string): Room {
  let room = rooms.get(code);
  if (!room) {
    const sim = new RaftSimulation(code);
    const saved = tryLoadRoomFromDisk(code);
    if (saved) {
      sim.loadSave(saved);
    }
    room = {
      code,
      sim,
      clients: new Map(),
      hostId: null,
      emptySince: null,
      lastSavedAt: Date.now(),
      saving: false,
      chatHistory: [],
      nextChatId: 1,
      tickMsSamples: [],
      tickMsMax: 0,
      lastPayloadBytes: 0,
      fullPayloadBytes: 0,
    };
    rooms.set(code, room);
  }
  room.emptySince = null;
  return room;
}

function send(ws: WebSocket, msg: ServerMessage): number {
  if (ws.readyState !== WebSocket.OPEN) return 0;
  const payload = JSON.stringify(msg);
  ws.send(payload);
  return Buffer.byteLength(payload, 'utf8');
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

function buildPerfMetrics(room: Room): ServerPerfMetrics {
  const samples = room.tickMsSamples;
  const avg = samples.length > 0 ? samples.reduce((a, b) => a + b, 0) / samples.length : 0;
  const fullBytes = Math.max(room.fullPayloadBytes, room.lastPayloadBytes, 1);
  const savings = Math.max(0, Math.min(99, Math.round((1 - room.lastPayloadBytes / fullBytes) * 100)));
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

function removeClientFromRoom(conn: ClientConn): void {
  if (!conn.roomCode) return;
  const room = rooms.get(conn.roomCode);
  conn.roomCode = null;
  if (!room) return;
  const leavingPlayer = room.sim.players.get(conn.id);
  const leavingName = leavingPlayer?.name;
  room.clients.delete(conn.id);
  room.sim.removePlayer(conn.id);
  room.sim.invalidateDeltaCache();

  if (room.hostId === conn.id) {
    const nextHost = room.clients.keys().next().value as string | undefined;
    room.hostId = nextHost ?? null;
  }
  if (leavingName && room.clients.size > 0) {
    broadcastChat(room, {
      senderId: 'system',
      senderName: '系统',
      charIndex: 0,
      text: `${leavingName} 离开了木筏`,
      system: true,
    });
  }
  if (room.clients.size === 0) {
    saveRoomToDiskAsync(room);
    room.emptySince = Date.now();
  }
}

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (reqUrl.pathname === '/health') {
    const roomList = Array.from(rooms.values());
    const perfs = roomList.map((r) => buildPerfMetrics(r));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        ok: true,
        startedAt: SERVER_STARTED_AT,
        uptimeSec: Math.round(process.uptime()),
        broadcastEvery: STATE_BROADCAST_EVERY,
        broadcastHz: Math.round((TICK_RATE / STATE_BROADCAST_EVERY) * 10) / 10,
        wsDeflate: WS_DEFLATE_ENABLED,
        rooms: rooms.size,
        players: roomList.reduce((sum, r) => sum + r.clients.size, 0),
        lowSpecMode: LOW_SPEC_MODE,
        debugToolsEnabled: ENABLE_DEBUG_TOOLS,
        tickMsAvg:
          perfs.length > 0
            ? Math.round((perfs.reduce((sum, p) => sum + p.tickMsAvg, 0) / perfs.length) * 100) / 100
            : 0,
        lastPayloadBytes:
          perfs.length > 0 ? Math.max(...perfs.map((p) => p.lastPayloadBytes)) : 0,
        deltaSavingsPct:
          perfs.length > 0
            ? Math.round(perfs.reduce((sum, p) => sum + p.deltaSavingsPct, 0) / perfs.length)
            : 0,
      })
    );
    return;
  }

  if (reqUrl.pathname.startsWith('/api/save/')) {
    const code = normalizeRoomCode(reqUrl.pathname.slice('/api/save/'.length));
    const room = rooms.get(code);
    const data = room ? room.sim.exportSave() : tryLoadRoomFromDisk(code);
    if (!data) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Save not found' }));
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="raft2d-${code}.json"`,
    });
    res.end(JSON.stringify(data, null, 2));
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
  const compressible = ext === '.js' || ext === '.css' || ext === '.html' || ext === '.json' || ext === '.txt';
  const acceptGzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));

  if (compressible && acceptGzip) {
    const stat = fs.statSync(candidate);
    let cached = gzipAssetCache.get(candidate);
    if (!cached || cached.mtimeMs !== stat.mtimeMs) {
      if (gzipAssetCache.size >= MAX_GZIP_CACHE_ENTRIES) {
        const oldestKey = gzipAssetCache.keys().next().value;
        if (oldestKey !== undefined) gzipAssetCache.delete(oldestKey);
      }
      cached = { mtimeMs: stat.mtimeMs, buf: zlib.gzipSync(fs.readFileSync(candidate), { level: 6 }) };
      gzipAssetCache.set(candidate, cached);
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Encoding': 'gzip',
      'Vary': 'Accept-Encoding',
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
        threshold: 2048, // Bypass zlib completely for lean ~1KB delta frames; compress full syncs!
        concurrencyLimit: 4,
        serverNoContextTakeover: true,
        clientNoContextTakeover: true,
      }
    : false,
});

wss.on('connection', (ws, req) => {
  // Disable Nagle's algorithm so real-time 10Hz state deltas flush immediately without 40-200ms kernel delay!
  req.socket?.setNoDelay?.(true);

  const conn: ClientConn = {
    id: crypto.randomUUID().slice(0, 8),
    ws,
    roomCode: null,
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

    if (msg.type === 'join') {
      const code = normalizeRoomCode(msg.roomCode);
      if (conn.roomCode && conn.roomCode !== code) {
        removeClientFromRoom(conn);
      }

      const room = getOrCreateRoom(code);
      if (!room.clients.has(conn.id) && room.clients.size >= MAX_PLAYERS) {
        send(ws, { type: 'error', message: `房间 ${code} 已满 (${MAX_PLAYERS}/${MAX_PLAYERS})` });
        return;
      }

      const isNew = !room.clients.has(conn.id);
      conn.roomCode = code;
      if (isNew) {
        room.clients.set(conn.id, conn);
        if (!room.hostId) room.hostId = conn.id;
        room.sim.addPlayer(conn.id, msg.name, msg.charIndex);
      } else {
        room.sim.updateProfile(conn.id, msg.name, msg.charIndex);
      }

      if (msg.difficulty) {
        room.sim.setDifficulty(msg.difficulty);
      }
      if (msg.startIfLobby && room.sim.phase === 'lobby') {
        room.sim.startGame(msg.difficulty);
      }

      const joinedPlayer = room.sim.players.get(conn.id);
      send(ws, {
        type: 'welcome',
        playerId: conn.id,
        roomCode: code,
        maxPlayers: MAX_PLAYERS,
        isHost: room.hostId === conn.id,
        debugAllowed: ENABLE_DEBUG_TOOLS,
        chatHistory: room.chatHistory,
      });

      const snap = room.sim.snapshot();
      snap.perf = buildPerfMetrics(room);
      const fullBytes = send(ws, { type: 'state', state: snap });
      room.fullPayloadBytes = fullBytes;
      room.sim.invalidateDeltaCache();

      if (isNew && joinedPlayer && room.clients.size > 1) {
        broadcastChat(room, {
          senderId: 'system',
          senderName: '系统',
          charIndex: joinedPlayer.charIndex,
          text: `${joinedPlayer.name} 登上了木筏`,
          system: true,
        });
      }
      return;
    }

    if (!conn.roomCode) return;
    const room = rooms.get(conn.roomCode);
    if (!room) return;

    if (msg.type === 'updateProfile') {
      room.sim.updateProfile(conn.id, msg.name, msg.charIndex);
    } else if (msg.type === 'setDifficulty') {
      room.sim.setDifficulty(msg.difficulty);
      room.sim.invalidateDeltaCache();
    } else if (msg.type === 'startGame') {
      room.sim.startGame(msg.difficulty);
      broadcastFullState(room);
    } else if (msg.type === 'restartGame') {
      room.sim.restartGame(msg.difficulty);
      saveRoomToDiskAsync(room);
      broadcastFullState(room);
    } else if (msg.type === 'loadSave') {
      if (room.sim.loadSave(msg.saveData)) {
        saveRoomToDiskAsync(room);
        broadcastFullState(room);
      } else {
        send(ws, { type: 'error', message: '存档文件格式无效或已损坏' });
      }
    } else if (msg.type === 'requestSave') {
      send(ws, { type: 'saveExport', data: room.sim.exportSave() });
    } else if (msg.type === 'input') {
      room.sim.setInput(conn.id, msg.input);
    } else if (msg.type === 'action') {
      room.sim.handleAction(conn.id, msg);
    } else if (msg.type === 'chat') {
      const now = Date.now();
      if (now - conn.lastChatAt < CHAT_RATE_LIMIT_MS) return;
      const cleaned = String(msg.text || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);
      if (!cleaned) return;
      conn.lastChatAt = now;
      const p = room.sim.players.get(conn.id);
      if (!p) return;

      // Host slash command support for debug warp
      if (cleaned.startsWith('/warp')) {
        if (!ENABLE_DEBUG_TOOLS) {
          send(ws, { type: 'error', message: '当前服务器未开启调试工具 (ENABLE_DEBUG_TOOLS=true)' });
          return;
        }
        const dist = Number(cleaned.split(/\s+/)[1]) || 35;
        const res = room.sim.handleDebugCommand(conn.id, { kind: 'warpNearIsland', distance: dist });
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
        send(ws, { type: 'error', message: '服务端未启用调试修改器（需开发环境或 ENABLE_DEBUG_TOOLS=true）' });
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
    removeClientFromRoom(conn);
  });

  ws.on('error', () => {
    removeClientFromRoom(conn);
  });
});

// Dead-socket heartbeat sweep so ghost connections never keep idle rooms alive
const heartbeatTimer = setInterval(() => {
  for (const room of rooms.values()) {
    for (const c of Array.from(room.clients.values())) {
      if (!c.alive || c.ws.readyState === WebSocket.CLOSED || c.ws.readyState === WebSocket.CLOSING) {
        c.ws.terminate();
        removeClientFromRoom(c);
        continue;
      }
      c.alive = false;
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.ping();
      }
    }
  }
}, HEARTBEAT_INTERVAL_MS);

// Fixed 20 Hz simulation tick, 10 Hz lean dirty-gated delta broadcast & non-blocking autosave
let broadcastCounter = 0;
const simTimer = setInterval(() => {
  const now = Date.now();
  broadcastCounter = (broadcastCounter + 1) % STATE_BROADCAST_EVERY;
  const shouldBroadcast = broadcastCounter === 0;

  for (const [code, room] of Array.from(rooms.entries())) {
    if (room.clients.size === 0) {
      if (room.emptySince !== null && now - room.emptySince > 60_000) {
        saveRoomToDiskAsync(room);
        room.chatHistory.length = 0;
        room.tickMsSamples.length = 0;
        rooms.delete(code);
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
    if (room.sim.tick % 200 === 0) room.tickMsMax = elapsedMs; // decay peak periodically

    if (now - room.lastSavedAt >= AUTOSAVE_INTERVAL_MS) {
      saveRoomToDiskAsync(room);
    }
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
  }
}, Math.round(1000 / TICK_RATE));

function flushAllAndExit(): void {
  clearInterval(simTimer);
  clearInterval(heartbeatTimer);
  for (const room of rooms.values()) {
    saveRoomToDiskSync(room);
  }
  process.exit(0);
}

process.on('SIGINT', flushAllAndExit);
process.on('SIGTERM', flushAllAndExit);

server.listen(PORT, '0.0.0.0', () => {
  console.log(
    `Raft2D server listening on http://localhost:${PORT} (debug=${ENABLE_DEBUG_TOOLS}, lowSpec=${LOW_SPEC_MODE}, deflate=${WS_DEFLATE_ENABLED})`
  );
});
