import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { DT_FIXED, MAX_PLAYERS, TICK_RATE } from '../src/shared/constants.js';
import { RaftSimulation } from '../src/shared/simulation.js';
import type { ClientMessage, ServerMessage } from '../src/shared/types.js';

interface ClientConn {
  id: string;
  ws: WebSocket;
  roomCode: string | null;
}

interface Room {
  code: string;
  sim: RaftSimulation;
  clients: Map<string, ClientConn>;
  emptySince: number | null;
}

const PORT = Number(process.env.PORT || 3000);
const DIST_DIR = path.resolve(process.cwd(), 'dist');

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

function getOrCreateRoom(code: string): Room {
  let room = rooms.get(code);
  if (!room) {
    room = {
      code,
      sim: new RaftSimulation(code),
      clients: new Map(),
      emptySince: null,
    };
    rooms.set(code, room);
  }
  room.emptySince = null;
  return room;
}

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (reqUrl.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        ok: true,
        rooms: rooms.size,
        players: Array.from(rooms.values()).reduce((sum, r) => sum + r.clients.size, 0),
      })
    );
    return;
  }

  let filePath = reqUrl.pathname === '/' ? '/index.html' : decodeURIComponent(reqUrl.pathname);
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
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(candidate).pipe(res);
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  const conn: ClientConn = {
    id: crypto.randomUUID().slice(0, 8),
    ws,
    roomCode: null,
  };

  ws.on('message', (data) => {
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
      // Leave previous room if any
      if (conn.roomCode && conn.roomCode !== code) {
        const oldRoom = rooms.get(conn.roomCode);
        if (oldRoom) {
          oldRoom.clients.delete(conn.id);
          oldRoom.sim.removePlayer(conn.id);
          if (oldRoom.clients.size === 0) oldRoom.emptySince = Date.now();
        }
      }

      const room = getOrCreateRoom(code);
      if (!room.clients.has(conn.id) && room.clients.size >= MAX_PLAYERS) {
        send(ws, { type: 'error', message: `房间 ${code} 已满 (${MAX_PLAYERS}/${MAX_PLAYERS})` });
        return;
      }

      conn.roomCode = code;
      if (!room.clients.has(conn.id)) {
        room.clients.set(conn.id, conn);
        room.sim.addPlayer(conn.id, msg.name, msg.charIndex);
      } else {
        room.sim.updateProfile(conn.id, msg.name, msg.charIndex);
      }

      if (msg.startIfLobby && room.sim.phase === 'lobby') {
        room.sim.startGame();
      }

      send(ws, {
        type: 'welcome',
        playerId: conn.id,
        roomCode: code,
        maxPlayers: MAX_PLAYERS,
      });
      send(ws, { type: 'state', state: room.sim.snapshot() });
      return;
    }

    if (!conn.roomCode) return;
    const room = rooms.get(conn.roomCode);
    if (!room) return;

    if (msg.type === 'updateProfile') {
      room.sim.updateProfile(conn.id, msg.name, msg.charIndex);
    } else if (msg.type === 'startGame') {
      room.sim.startGame();
    } else if (msg.type === 'restartGame') {
      room.sim.restartGame();
    } else if (msg.type === 'input') {
      room.sim.setInput(conn.id, msg.input);
    } else if (msg.type === 'action') {
      room.sim.handleAction(conn.id, msg);
    }
  });

  ws.on('close', () => {
    if (!conn.roomCode) return;
    const room = rooms.get(conn.roomCode);
    if (!room) return;
    room.clients.delete(conn.id);
    room.sim.removePlayer(conn.id);
    if (room.clients.size === 0) {
      room.emptySince = Date.now();
    }
  });
});

// Fixed 20 Hz simulation tick & broadcast
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (room.clients.size === 0) {
      if (room.emptySince !== null && now - room.emptySince > 60_000) {
        rooms.delete(code);
      }
      continue;
    }
    room.sim.step(DT_FIXED);
    const snap = room.sim.snapshot();
    const payload = JSON.stringify({ type: 'state', state: snap } satisfies ServerMessage);
    for (const c of room.clients.values()) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(payload);
      }
    }
  }
}, Math.round(1000 / TICK_RATE));

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Raft2D server listening on http://localhost:${PORT}`);
});
