import assert from 'node:assert/strict';
import test from 'node:test';
import WebSocket from 'ws';
import { createRaftServer } from '../server/serverApp.js';
import { RoomRegistry, hashRoomPassword, verifyRoomPassword } from '../server/roomRegistry.js';
import { RaftSimulation } from '../src/shared/simulation.js';
import { MemoryMailer } from '../server/mailer.js';
import { registerAndVerifyAccount } from './helpers/accountTestHelper.js';
import type { ClientMessage, RoomPublicSummary, ServerMessage } from '../src/shared/types.js';

function connectWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function createMsgQueue(ws: WebSocket) {
  const queue: ServerMessage[] = [];
  const waiters: Array<(msg: ServerMessage) => void> = [];
  ws.on('message', (raw) => {
    const parsed = JSON.parse(raw.toString()) as ServerMessage;
    const w = waiters.shift();
    if (w) w(parsed);
    else queue.push(parsed);
  });
  return {
    next(predicate?: (m: ServerMessage) => boolean, timeoutMs = 3000): Promise<ServerMessage> {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for WS message')), timeoutMs);
        const pump = () => {
          while (queue.length > 0) {
            const item = queue.shift()!;
            if (!predicate || predicate(item)) {
              clearTimeout(timer);
              resolve(item);
              return;
            }
          }
          waiters.push((item) => {
            if (!predicate || predicate(item)) {
              clearTimeout(timer);
              resolve(item);
            } else {
              pump();
            }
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

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

test('RoomRegistry password hashing uses salted scrypt and never exposes plaintext or hash in public summaries', () => {
  const secret = 'S3cr3tRaft!99';
  const h1 = hashRoomPassword(secret);
  const h2 = hashRoomPassword(secret);
  assert.notEqual(h1, h2, 'Each password hash must use a fresh random salt');
  assert.equal(verifyRoomPassword(secret, h1), true);
  assert.equal(verifyRoomPassword('wrong-pass', h1), false);
  assert.equal(verifyRoomPassword('', h1), false);

  const reg = new RoomRegistry({ idleTimeoutMs: 5000 });
  const created = reg.createRoom({
    title: '加密测试木筏',
    description: '仅限好友',
    password: secret,
    maxPlayers: 3,
    difficulty: 'hard',
    hostName: '船长甲',
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const list = reg.listPublicRooms();
  assert.equal(list.length, 1);
  const serialized = JSON.stringify(list);
  assert.equal(serialized.includes(secret), false, 'Public list must never contain plaintext password');
  assert.equal(serialized.includes(created.room.passwordHash!), false, 'Public list must never contain passwordHash');
  assert.equal('password' in list[0], false);
  assert.equal('passwordHash' in list[0], false);
  assert.equal(list[0].hasPassword, true);
  assert.equal(list[0].maxPlayers, 3);
  assert.equal(list[0].difficulty, 'hard');
});

test('RoomRegistry enforces creation validation, default titles, capacity limits, and idle timeout cleanup', () => {
  let now = 1_000_000;
  const reg = new RoomRegistry<{ tag: string }>({ idleTimeoutMs: 1000 });

  // Invalid configs rejected
  assert.equal(reg.createRoom({ maxPlayers: 1 }, now).ok, false);
  assert.equal(reg.createRoom({ maxPlayers: 5 }, now).ok, false);
  assert.equal(reg.createRoom({ title: 'x'.repeat(40) }, now).ok, false);
  assert.equal(reg.createRoom({ description: 'd'.repeat(130) }, now).ok, false);
  assert.equal(reg.createRoom({ difficulty: 'nightmare' as never }, now).ok, false);

  // Blank title gets deterministic default name
  const created = reg.createRoom({ maxPlayers: 2, hostName: '铁钩手' }, now);
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.summary.title, '铁钩手的木筏');
  assert.equal(created.summary.hasPassword, false);

  // Non-existent room rejected when createIfMissing is false
  const missing = reg.authorizeJoin('ZZZZ', 'c1', { createIfMissing: false }, now);
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.code, 'ROOM_NOT_FOUND');

  // Attach 2 players -> full -> 3rd rejected
  const auth1 = reg.authorizeJoin(created.summary.roomId, 'c1', {}, now);
  assert.equal(auth1.ok, true);
  if (auth1.ok) reg.attachClient(auth1.room, 'c1', { tag: 'a' }, '铁钩手', 0, now);

  const auth2 = reg.authorizeJoin(created.summary.roomId, 'c2', {}, now);
  assert.equal(auth2.ok, true);
  if (auth2.ok) reg.attachClient(auth2.room, 'c2', { tag: 'b' }, '咸鱼王', 1, now);

  const auth3 = reg.authorizeJoin(created.summary.roomId, 'c3', {}, now);
  assert.equal(auth3.ok, false);
  if (!auth3.ok) assert.equal(auth3.code, 'ROOM_FULL');

  // Host leaves -> hostName migrates to remaining player & player count drops
  now += 200;
  reg.detachClient(created.summary.roomId, 'c1', now);
  const afterOneLeft = reg.getPublicSummary(created.summary.roomId, now);
  assert.ok(afterOneLeft);
  assert.equal(afterOneLeft.currentPlayers, 1);
  assert.equal(afterOneLeft.hostName, '咸鱼王');

  // Last player leaves -> room hits 0 players and is pruned after idleTimeoutMs
  now += 200;
  reg.detachClient(created.summary.roomId, 'c2', now);
  assert.equal(reg.getPublicSummary(created.summary.roomId, now)?.currentPlayers, 0);

  now += 999;
  assert.equal(reg.listPublicRooms({}, now).length, 1, 'Should still exist right before timeout');

  now += 2;
  assert.equal(reg.listPublicRooms({}, now).length, 0, 'Empty room must be purged once timeout expires');
  assert.equal(reg.getPublicSummary(created.summary.roomId, now), null);
});

test('HTTP + WebSocket E2E: public & locked rooms, password retry, maxPlayers rejection, save-import create, and ghost-room cleanup', async () => {
  const mailer = new MemoryMailer();
  const srv = createRaftServer({
    port: 0,
    host: '127.0.0.1',
    enableDiskSaves: false,
    roomIdleTimeoutMs: 650,
    heartbeatIntervalMs: 60_000,
    wsDeflate: false,
    mailer,
    resendCooldownMs: 0,
  });
  const { port } = await srv.start();
  const baseHttp = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  const sockets: WebSocket[] = [];
  const openClient = async (token: string) => {
    const ws = await connectWs(`${wsUrl}?token=${encodeURIComponent(token)}`);
    sockets.push(ws);
    return { ws, q: createMsgQueue(ws) };
  };

  try {
    const hostPub = await registerAndVerifyAccount(baseHttp, mailer, {
      email: 'pubhost@example.com',
      displayName: '领航员A',
    });
    const hostLock = await registerAndVerifyAccount(baseHttp, mailer, {
      email: 'lockhost@example.com',
      displayName: '船长B',
    });
    const guestLock = await registerAndVerifyAccount(baseHttp, mailer, {
      email: 'guestlock@example.com',
      displayName: '访客',
    });
    const player1 = await registerAndVerifyAccount(baseHttp, mailer, {
      email: 'player1@example.com',
      displayName: '玩家1',
    });
    const player2 = await registerAndVerifyAccount(baseHttp, mailer, {
      email: 'player2@example.com',
      displayName: '玩家2',
    });
    const player3 = await registerAndVerifyAccount(baseHttp, mailer, {
      email: 'player3@example.com',
      displayName: '玩家3',
    });
    const hostSave = await registerAndVerifyAccount(baseHttp, mailer, {
      email: 'savehost@example.com',
      displayName: '老船长',
    });
    // 1. Create a public room (maxPlayers = 2) and a locked room (password = 'raft-42', maxPlayers = 3)
    const pubResp = await fetch(`${baseHttp}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hostPub.token}` },
      body: JSON.stringify({
        title: '公开休闲漂流',
        description: '欢迎萌新一起捞垃圾',
        maxPlayers: 2,
        difficulty: 'easy',
        hostName: '领航员A',
        startImmediately: true,
      }),
    });
    assert.equal(pubResp.status, 201);
    const pubData = (await pubResp.json()) as { ok: boolean; room: RoomPublicSummary };
    assert.equal(pubData.ok, true);
    assert.equal(pubData.room.hasPassword, false);
    assert.equal(pubData.room.maxPlayers, 2);
    assert.equal(pubData.room.status, 'sailing');

    const secretPwd = 'raft-42';
    const lockResp = await fetch(`${baseHttp}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hostLock.token}` },
      body: JSON.stringify({
        title: '暗号海盗船',
        description: '熟人开黑硬核局',
        password: secretPwd,
        maxPlayers: 3,
        difficulty: 'hard',
        hostName: '船长B',
        startImmediately: false,
      }),
    });
    assert.equal(lockResp.status, 201);
    const lockData = (await lockResp.json()) as { ok: boolean; room: RoomPublicSummary };
    assert.equal(lockData.ok, true);
    assert.equal(lockData.room.hasPassword, true);
    assert.equal(lockData.room.status, 'waiting');

    // 2. GET /api/rooms lists both rooms and NEVER leaks plaintext password
    const listResp = await fetch(`${baseHttp}/api/rooms`, {
      headers: { Authorization: `Bearer ${hostPub.token}` },
    });
    assert.equal(listResp.status, 200);
    const listText = await listResp.text();
    assert.equal(listText.includes(secretPwd), false, 'GET /api/rooms must never leak password');
    const listJson = JSON.parse(listText) as { ok: boolean; rooms: RoomPublicSummary[] };
    assert.equal(listJson.ok, true);
    assert.equal(listJson.rooms.length, 2);

    // Filter publicOnly=1
    const pubOnlyResp = await fetch(`${baseHttp}/api/rooms?publicOnly=1`, {
      headers: { Authorization: `Bearer ${hostPub.token}` },
    });
    const pubOnlyJson = (await pubOnlyResp.json()) as { rooms: RoomPublicSummary[] };
    assert.equal(pubOnlyJson.rooms.length, 1);
    assert.equal(pubOnlyJson.rooms[0].roomId, pubData.room.roomId);

    // 3. Locked room rejects missing/wrong password without leaking state, then accepts correct password
    const cLock = await openClient(guestLock.token);
    cLock.q.send({
      type: 'join',
      roomCode: lockData.room.roomId,
      name: '访客',
      charIndex: 1,
    });
    const missingErr = await cLock.q.next((m) => m.type === 'error');
    assert.equal(missingErr.type, 'error');
    if (missingErr.type === 'error') {
      assert.equal(missingErr.code, 'PASSWORD_REQUIRED');
    }

    cLock.q.send({
      type: 'join',
      roomCode: lockData.room.roomId,
      name: '访客',
      charIndex: 1,
      password: 'wrong-password',
    });
    const wrongErr = await cLock.q.next((m) => m.type === 'error');
    assert.equal(wrongErr.type, 'error');
    if (wrongErr.type === 'error') {
      assert.equal(wrongErr.code, 'INVALID_PASSWORD');
    }

    // Retry with correct password -> welcome + state received!
    cLock.q.send({
      type: 'join',
      roomCode: lockData.room.roomId,
      name: '访客',
      charIndex: 1,
      password: secretPwd,
    });
    const welcomeLock = await cLock.q.next((m) => m.type === 'welcome');
    assert.equal(welcomeLock.type, 'welcome');
    if (welcomeLock.type === 'welcome') {
      assert.equal(welcomeLock.roomCode, lockData.room.roomId);
      assert.equal(welcomeLock.maxPlayers, 3);
      assert.equal(welcomeLock.roomInfo?.hasPassword, true);
    }

    // 4. Public room (maxPlayers = 2): 2 players join, 3rd player is rejected with ROOM_FULL
    const c1 = await openClient(player1.token);
    const c2 = await openClient(player2.token);
    const c3 = await openClient(player3.token);

    c1.q.send({ type: 'join', roomCode: pubData.room.roomId, name: '玩家1', charIndex: 0 });
    await c1.q.next((m) => m.type === 'welcome');

    c2.q.send({ type: 'join', roomCode: pubData.room.roomId, name: '玩家2', charIndex: 1 });
    await c2.q.next((m) => m.type === 'welcome');

    // hideFull=1 hides the now-full public room
    const notFullResp = await fetch(`${baseHttp}/api/rooms?hideFull=1`, {
      headers: { Authorization: `Bearer ${hostPub.token}` },
    });
    const notFullJson = (await notFullResp.json()) as { rooms: RoomPublicSummary[] };
    assert.equal(
      notFullJson.rooms.some((r) => r.roomId === pubData.room.roomId),
      false,
      'hideFull=1 should exclude rooms at maxPlayers'
    );

    c3.q.send({ type: 'join', roomCode: pubData.room.roomId, name: '玩家3', charIndex: 2 });
    const fullErr = await c3.q.next((m) => m.type === 'error');
    assert.equal(fullErr.type, 'error');
    if (fullErr.type === 'error') {
      assert.equal(fullErr.code, 'ROOM_FULL');
    }

    // 5. Create room with imported save data
    const sampleSim = new RaftSimulation('ORIG', 1234, 'normal');
    sampleSim.startGame();
    sampleSim.clock.day = 7;
    const exportedSave = sampleSim.exportSave();
    const saveRoomResp = await fetch(`${baseHttp}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hostSave.token}` },
      body: JSON.stringify({
        title: '老档重开',
        maxPlayers: 4,
        difficulty: 'normal',
        hostName: '老船长',
        saveData: exportedSave,
      }),
    });
    assert.equal(saveRoomResp.status, 201);
    const saveRoomJson = (await saveRoomResp.json()) as { ok: boolean; room: RoomPublicSummary };
    assert.equal(saveRoomJson.room.day, 7);
    assert.equal(saveRoomJson.room.status, 'sailing');

    // 6. Disconnect all players -> currentPlayers updates immediately -> pruned after roomIdleTimeoutMs (250ms)
    c1.ws.close();
    c2.ws.close();
    cLock.ws.close();
    await sleep(60);

    const midResp = await fetch(`${baseHttp}/api/rooms/${pubData.room.roomId}`, {
      headers: { Authorization: `Bearer ${hostPub.token}` },
    });
    if (midResp.status === 200) {
      const midJson = (await midResp.json()) as { room: RoomPublicSummary };
      assert.equal(midJson.room.currentPlayers, 0, 'Disconnected players must drop count to 0 immediately');
    }

    // Wait past idleTimeoutMs (650ms)
    await sleep(750);
    const afterCleanupResp = await fetch(`${baseHttp}/api/rooms`, {
      headers: { Authorization: `Bearer ${hostPub.token}` },
    });
    const afterCleanupJson = (await afterCleanupResp.json()) as { rooms: RoomPublicSummary[] };
    assert.equal(afterCleanupJson.rooms.length, 0, 'All empty rooms must be cleaned up after timeout');
  } finally {
    for (const s of sockets) {
      try {
        s.terminate();
      } catch {
        // ignore
      }
    }
    await srv.close();
  }
});
