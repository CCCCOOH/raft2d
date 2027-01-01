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

  // Shark behavior debug toggles & forced player chase
  sim.handleDebugCommand('p1', { kind: 'spawnShark' });
  sim.shark = sim.extraSharks.pop()!;
  sim.shark.phase = 'patrol';
  sim.shark.biteCooldown = 0;
  sim.islands = [];
  assert.equal(sim.handleDebugCommand('p1', { kind: 'toggleSharkNoRaftAttack' }).ok, true);
  assert.equal(sim.debugFlags.sharkNoRaftAttack, true);
  for (let i = 0; i < 20; i++) sim.step(0.05);
  assert.equal(sim.shark.targetTileKey, null, 'sharkNoRaftAttack must block raft attacks');

  p.x = 12;
  p.z = 0;
  p.inWater = true;
  p.downed = false;
  sim.debugFlags.godMode = false;
  sim.debugFlags.lockVitals = false;
  assert.equal(sim.handleDebugCommand('p1', { kind: 'toggleSharkNoPlayerAttack' }).ok, true);
  assert.equal(sim.debugFlags.sharkNoPlayerAttack, true);
  for (let i = 0; i < 10; i++) sim.step(0.05);
  assert.equal(sim.shark.targetPlayerId, null, 'sharkNoPlayerAttack must block swimmer aggro');

  assert.equal(sim.handleDebugCommand('p1', { kind: 'triggerSharkPlayerAttack' }).ok, true);
  assert.equal(sim.debugFlags.sharkNoPlayerAttack, false, 'triggerSharkPlayerAttack clears suppression');
  assert.equal(sim.shark.targetPlayerId, p.id);

  assert.equal(sim.handleDebugCommand('p1', { kind: 'toggleSharkFrozen' }).ok, true);
  const frozenX = sim.shark.x;
  const frozenZ = sim.shark.z;
  for (let i = 0; i < 20; i++) sim.step(0.05);
  assert.equal(sim.shark.x, frozenX, 'sharkFrozen must stop shark movement');
  assert.equal(sim.shark.z, frozenZ, 'sharkFrozen must stop shark movement');
  assert.equal(sim.handleDebugCommand('p1', { kind: 'toggleSharkFrozen' }).ok, true);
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

test('Solo settings pause: pauses single-player room, resumes on close, never pauses multiplayer, auto-resumes when 2nd player joins', async () => {
  const sim = new RaftSimulation('PAUS', 88, 'normal');
  sim.startGame();
  sim.addPlayer('p1', '单人', 0);
  const t0 = sim.time;
  const tick0 = sim.tick;
  sim.paused = true;
  for (let i = 0; i < 10; i++) sim.step(0.05);
  assert.equal(sim.time, t0, 'paused simulation must freeze time');
  assert.equal(sim.tick, tick0, 'paused simulation must freeze tick');
  sim.paused = false;
  sim.step(0.05);
  assert.ok(sim.time > t0 && sim.tick > tick0, 'resumed simulation advances');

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
    const p1 = await registerAndVerifyAccount(baseHttp, mailer, {
      email: `solo${Date.now()}@example.com`,
      displayName: '独行',
    });
    const p2 = await registerAndVerifyAccount(baseHttp, mailer, {
      email: `join${Date.now()}@example.com`,
      displayName: '伙伴',
    });
    const roomCode = `PS${crypto.randomInt(100, 999)}`;
    const ws1 = await connectWs(`${wsUrl}?token=${encodeURIComponent(p1.token)}`);
    sockets.push(ws1);
    const q1 = createQueue(ws1);
    q1.send({ type: 'join', roomCode, name: '独行', charIndex: 0, createIfMissing: true, startIfLobby: true });
    await q1.next((m) => m.type === 'welcome');

    // Opening settings in a 1-player room pauses the game.
    q1.send({ type: 'setPaused', paused: true });
    const pausedMsg = await q1.next((m) => m.type === 'delta' && m.delta.paused === true, 4000);
    assert.equal(pausedMsg.type === 'delta' && pausedMsg.delta.paused, true);
    const pausedTick = pausedMsg.type === 'delta' ? pausedMsg.delta.tick : -1;
    await new Promise((r) => setTimeout(r, 220));
    const stillPaused = await q1.next((m) => m.type === 'delta', 4000);
    assert.equal(stillPaused.type === 'delta' && stillPaused.delta.paused, true);
    assert.equal(stillPaused.type === 'delta' ? stillPaused.delta.tick : -2, pausedTick);

    // When a 2nd player joins, the room auto-resumes even though p1 still has settings open.
    const ws2 = await connectWs(`${wsUrl}?token=${encodeURIComponent(p2.token)}`);
    sockets.push(ws2);
    const q2 = createQueue(ws2);
    q2.send({ type: 'join', roomCode, name: '伙伴', charIndex: 1 });
    const welcome2 = await q2.next((m) => m.type === 'state');
    assert.equal(welcome2.type === 'state' && Boolean(welcome2.state.paused), false);
    const resumedForP1 = await q1.next((m) => m.type === 'delta' && m.delta.paused === false, 4000);
    assert.equal(resumedForP1.type === 'delta' && resumedForP1.delta.paused, false);

    // Multiplayer room opening settings must NOT pause.
    q2.send({ type: 'setPaused', paused: true });
    await new Promise((r) => setTimeout(r, 180));
    const multiDelta = await q1.next((m) => m.type === 'delta', 4000);
    assert.equal(multiDelta.type === 'delta' && Boolean(multiDelta.delta.paused), false);

    // Leaving back down to 1 player who still has settings open pauses again, and closing resumes.
    ws1.close();
    const soloAgain = await q2.next((m) => m.type === 'delta' && m.delta.paused === true, 4000);
    assert.equal(soloAgain.type === 'delta' && soloAgain.delta.paused, true);
    q2.send({ type: 'setPaused', paused: false });
    const unpaused = await q2.next((m) => m.type === 'delta' && m.delta.paused === false, 4000);
    assert.equal(unpaused.type === 'delta' && unpaused.delta.paused, false);
  } finally {
    for (const ws of sockets) ws.close();
    await srv.close();
  }
});
