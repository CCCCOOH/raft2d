import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import WebSocket from 'ws';
import { createRaftServer } from '../server/serverApp.js';
import { MemoryMailer } from '../server/mailer.js';
import { RaftSimulation } from '../src/shared/simulation.js';
import type { ClientMessage, ServerMessage } from '../src/shared/types.js';
import { registerAndVerifyAccount } from './helpers/accountTestHelper.js';

function connectWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function createQueue(ws: WebSocket) {
  const queue: ServerMessage[] = [];
  const waiters: Array<(msg: ServerMessage) => void> = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString()) as ServerMessage;
    const w = waiters.shift();
    if (w) w(msg);
    else queue.push(msg);
  });
  return {
    next(predicate: (m: ServerMessage) => boolean, timeoutMs = 4000): Promise<ServerMessage> {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timed out')), timeoutMs);
        const pump = () => {
          while (queue.length) {
            const item = queue.shift()!;
            if (predicate(item)) {
              clearTimeout(timer);
              resolve(item);
              return;
            }
          }
          waiters.push((item) => {
            if (predicate(item)) {
              clearTimeout(timer);
              resolve(item);
            } else pump();
          });
        };
        pump();
      });
    },
    send(msg: ClientMessage) {
      ws.send(JSON.stringify(msg));
    },
  };
}

test('Debug simulator commands: spawn/clear sharks, time/weather/wind, and lockVitals locks HP too', () => {
  const sim = new RaftSimulation('OPDB', 77, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', 'OP', 0);
  sim.handleDebugCommand('p1', { kind: 'toggleLockVitals' });
  p.hp = 12;
  p.hunger = 0;
  p.thirst = 0;
  sim.step(0.05);
  assert.equal(p.hp, p.maxHp);
  assert.equal(p.hunger, 100);
  assert.equal(p.thirst, 100);

  assert.equal(sim.handleDebugCommand('p1', { kind: 'spawnShark' }).ok, true);
  assert.equal(sim.extraSharks.length, 1);
  assert.equal(sim.handleDebugCommand('p1', { kind: 'clearSharks' }).ok, true);
  assert.equal(sim.extraSharks.length, 0);
  assert.equal(sim.shark.phase, 'dead');

  // One-click unlock all items/blueprints (research + story blueprints)
  const invBefore = JSON.stringify(p.inventory);
  const unlockRes = sim.handleDebugCommand('p1', { kind: 'unlockAllItems' });
  assert.equal(unlockRes.ok, true);
  for (const id of ['rope', 'scrap', 'titaniumIngot', 'circuit', 'trashCube'] as const) {
    assert.equal(sim.researched.has(id), true, `research ${id} must be unlocked`);
  }
  for (const bp of ['net', 'receiver', 'engine', 'batteryAdv', 'hookTitanium'] as const) {
    assert.equal(sim.unlockedBlueprints.has(bp), true, `blueprint ${bp} must be unlocked`);
  }
  // Unlocking must not inject free materials into the inventory
  assert.equal(JSON.stringify(p.inventory), invBefore);
  // Idempotent re-run
  assert.equal(sim.handleDebugCommand('p1', { kind: 'unlockAllItems' }).ok, true);

  const dayBefore = sim.clock.day;
  assert.equal(sim.handleDebugCommand('p1', { kind: 'setTimeOfDay', timeOfDay: 0.92 }).ok, true);
  assert.equal(sim.clock.phase, 'night');
  assert.equal(sim.clock.day, dayBefore);
  assert.equal(sim.handleDebugCommand('p1', { kind: 'setWeather', weather: 'rain' }).ok, true);
  assert.equal(sim.clock.weather, 'rain');
  assert.equal(sim.handleDebugCommand('p1', { kind: 'setWind', windAngle: 0 }).ok, true);
  assert.equal(sim.nav.windAngle, 0);
});

test('Server OP guard: room host is authorized, non-host guest is denied with DEBUG_FORBIDDEN', async () => {
  const mailer = new MemoryMailer();
  const srv = createRaftServer({
    port: 0,
    host: '127.0.0.1',
    enableDiskSaves: false,
    wsDeflate: false,
    mailer,
    resendCooldownMs: 0,
    heartbeatIntervalMs: 60_000,
  });
  const { port } = await srv.start();
  const baseHttp = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  const sockets: WebSocket[] = [];
  try {
    const host = await registerAndVerifyAccount(baseHttp, mailer, {
      email: `host${Date.now()}@example.com`,
      displayName: '房主',
    });
    const guest = await registerAndVerifyAccount(baseHttp, mailer, {
      email: `guest${Date.now()}@example.com`,
      displayName: '访客',
    });
    const roomCode = `OP${crypto.randomInt(100, 999)}`;
    const hostWs = await connectWs(`${wsUrl}?token=${encodeURIComponent(host.token)}`);
    sockets.push(hostWs);
    const hostQ = createQueue(hostWs);
    hostQ.send({ type: 'join', roomCode, name: '房主', charIndex: 0, createIfMissing: true, startIfLobby: true });
    const hostWelcome = await hostQ.next((m) => m.type === 'welcome');
    assert.equal(hostWelcome.type === 'welcome' && hostWelcome.isOp, true);

    const guestWs = await connectWs(`${wsUrl}?token=${encodeURIComponent(guest.token)}`);
    sockets.push(guestWs);
    const guestQ = createQueue(guestWs);
    guestQ.send({ type: 'join', roomCode, name: '访客', charIndex: 1 });
    const guestWelcome = await guestQ.next((m) => m.type === 'welcome');
    assert.equal(guestWelcome.type === 'welcome' && guestWelcome.isHost, false);
    assert.equal(guestWelcome.type === 'welcome' && guestWelcome.isOp, false);

    guestQ.send({ type: 'debug', command: { kind: 'giveStarterMats' } });
    const denied = await guestQ.next((m) => m.type === 'error', 5000);
    assert.equal(denied.type === 'error' && denied.code, 'DEBUG_FORBIDDEN');
    assert.match(denied.type === 'error' ? denied.message : '', /权限不足/);

    hostQ.send({ type: 'debug', command: { kind: 'toggleLockVitals' } });
    const hostChat = await hostQ.next(
      (m) => m.type === 'chat' && m.message.system === true && m.message.senderName === '调试',
      5000
    );
    assert.match(hostChat.type === 'chat' ? hostChat.message.text : '', /锁饥饿/);

    // Host unlock-all must be recognized by the server (never '未知调试指令') and broadcast to delta
    hostQ.send({ type: 'debug', command: { kind: 'unlockAllItems' } });
    const unlockChat = await hostQ.next(
      (m) =>
        m.type === 'chat' &&
        m.message.system === true &&
        m.message.senderName === '调试' &&
        /解锁全部物品/.test(m.message.text),
      5000
    );
    assert.match(unlockChat.type === 'chat' ? unlockChat.message.text : '', /已一键解锁全部物品\/蓝图/);
    const unlockState = await hostQ.next(
      (m) =>
        (m.type === 'delta' && Array.isArray(m.delta.researched) && m.delta.researched.includes('rope')) ||
        (m.type === 'state' && m.state.researched.includes('rope')),
      5000
    );
    assert.ok(unlockState.type === 'delta' || unlockState.type === 'state');
  } finally {
    for (const ws of sockets) ws.close();
    await srv.close();
  }
});
