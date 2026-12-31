import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import WebSocket from 'ws';
import { createRaftServer } from '../server/serverApp.js';
import { MemoryMailer } from '../server/mailer.js';
import { loadEnvFile } from '../server/envFile.js';
import { openDatabase } from '../server/db/database.js';
import { AccountService } from '../server/auth/accountService.js';
import { AccountStore } from '../server/accountStore.js';
import { INITIAL_SCHEMA_SQL, FRIENDS_SCHEMA_SQL, LATEST_SCHEMA_VERSION } from '../server/db/migrations.js';
import type { AccountProfile, AuthSession } from '../src/shared/account.js';
import type { ClientMessage, ServerMessage } from '../src/shared/types.js';
import { registerAndVerifyAccount } from './helpers/accountTestHelper.js';

function connectWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', (err) => reject(err));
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
    next(predicate?: (m: ServerMessage) => boolean, timeoutMs = 4000): Promise<ServerMessage> {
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

test('Database schema deliverable matches migration SQL and creates all relational tables', () => {
  const schemaFile = fs.readFileSync(path.join(process.cwd(), 'server', 'db', 'schema.sql'), 'utf8');
  assert.equal(
    schemaFile.startsWith(INITIAL_SCHEMA_SQL.trim()),
    true,
    'schema.sql must contain migration 1 SQL verbatim'
  );
  const normalizedSchema = schemaFile.replace(/--[^\n]*\n/g, '').replace(/\s+/g, ' ').trim();
  const normalizedLatest = `${INITIAL_SCHEMA_SQL}\n${FRIENDS_SCHEMA_SQL}`.replace(/--[^\n]*\n/g, '').replace(/\s+/g, ' ').trim();
  assert.equal(normalizedSchema, normalizedLatest, 'schema.sql must cover every migration SQL');
  assert.equal(LATEST_SCHEMA_VERSION, 2);

  const db = openDatabase({ path: ':memory:' });
  const tables = (
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>
  ).map((r) => r.name);
  for (const required of [
    'users',
    'email_verifications',
    'player_profiles',
    'rooms',
    'room_members',
    'match_records',
    'match_participants',
    'sessions',
    'schema_migrations',
    'friend_requests',
    'friendships',
    'user_blocks',
    'direct_messages',
    'room_invites',
  ]) {
    assert.equal(tables.includes(required), true, `missing table ${required}`);
  }
  const cols = (
    db.prepare('PRAGMA table_info(player_profiles)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  assert.equal(cols.includes('version'), true, 'player_profiles must carry optimistic lock version');
  db.close();
});

test('AccountService: hashed 6-digit codes with TTL, attempt limits, resend cooldown and login gating', async () => {
  const db = openDatabase({ path: ':memory:' });
  const mailer = new MemoryMailer();
  let now = 1_700_000_000_000;
  const accounts = new AccountService({
    db,
    mailer,
    now: () => now,
    codeTtlMs: 10 * 60 * 1000,
    resendCooldownMs: 60_000,
    maxCodeAttempts: 3,
    loginMaxFailures: 3,
    loginLockMs: 5 * 60 * 1000,
    rateLimitWindowMs: 10 * 60 * 1000,
    codeSendLimit: 10,
    ipRateLimit: 200,
  });

  const email = 'captain@example.com';
  const reg = await accounts.register({ email, password: 'Raft2dPass9', displayName: '船长', ip: '1.1.1.1' });
  assert.equal(reg.ok, true);
  if (!reg.ok) return;
  const firstCode = mailer.lastCodeFor(email);
  assert.ok(firstCode && /^\d{6}$/.test(firstCode));

  const row = db
    .prepare('SELECT code_hash, expires_at, attempts, max_attempts FROM email_verifications WHERE email = ?')
    .get(email) as { code_hash: string; expires_at: number; attempts: number; max_attempts: number };
  assert.equal(row.code_hash.includes(firstCode), false, 'verification code must never be stored in plaintext');
  assert.match(row.code_hash, /^[0-9a-f]{64}$/);
  assert.equal(Number(row.expires_at), now + 600_000);

  const unverifiedLogin = accounts.login({ email, password: 'Raft2dPass9', ip: '1.1.1.1' });
  assert.equal(unverifiedLogin.ok, false);
  if (!unverifiedLogin.ok) assert.equal(unverifiedLogin.code, 'EMAIL_NOT_VERIFIED');

  // Immediate resend is rate limited by cooldown
  const earlyResend = await accounts.resendVerification({ email, ip: '1.1.1.1' });
  assert.equal(earlyResend.ok, false);
  if (!earlyResend.ok) {
    assert.equal(earlyResend.code, 'CODE_RATE_LIMITED');
    assert.ok((earlyResend.retryAfterMs ?? 0) > 0);
  }

  // Wrong code increments attempts and locks after max attempts
  const wrong1 = accounts.verifyEmail({ email, code: '000000', ip: '1.1.1.1' });
  assert.equal(wrong1.ok, false);
  if (!wrong1.ok) {
    assert.equal(wrong1.code, 'INVALID_CODE');
    assert.equal(wrong1.attemptsRemaining, 2);
  }
  accounts.verifyEmail({ email, code: '000000', ip: '1.1.1.1' });
  const wrong3 = accounts.verifyEmail({ email, code: '000000', ip: '1.1.1.1' });
  assert.equal(wrong3.ok, false);
  if (!wrong3.ok) assert.equal(wrong3.code, 'CODE_TOO_MANY_ATTEMPTS');

  // Cannot verify with the locked code even when correct; resend after cooldown issues a new one
  now += 61_000;
  const resend = await accounts.resendVerification({ email, ip: '1.1.1.1' });
  assert.equal(resend.ok, true);
  const secondCode = mailer.lastCodeFor(email);
  assert.ok(secondCode && /^\d{6}$/.test(secondCode));

  // TTL expiry check
  now += 10 * 60 * 1000 + 1;
  const expired = accounts.verifyEmail({ email, code: secondCode!, ip: '1.1.1.1' });
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.code, 'CODE_EXPIRED');

  now += 61_000;
  const resend2 = await accounts.resendVerification({ email, ip: '1.1.1.1' });
  assert.equal(resend2.ok, true);
  const thirdCode = mailer.lastCodeFor(email)!;
  const verified = accounts.verifyEmail({ email, code: thirdCode, ip: '1.1.1.1' });
  assert.equal(verified.ok, true);
  if (!verified.ok) return;
  assert.equal(verified.profile.emailVerified, true);
  assert.ok(verified.session.token.startsWith('st_'));

  // Reusing the consumed code fails
  const replay = accounts.verifyEmail({ email, code: thirdCode, ip: '1.1.1.1' });
  assert.equal(replay.ok, false);

  // Sessions resolve by hashed token
  const resolved = accounts.resolveToken(verified.session.token);
  assert.equal(resolved.state, 'ok');
  assert.equal(resolved.state === 'ok' && resolved.profile.userId, verified.profile.userId);

  // Login failure lockout after configured max failures
  const wrongPwd = accounts.login({ email, password: 'WrongPass9', ip: '1.1.1.1' });
  assert.equal(wrongPwd.ok, false);
  if (!wrongPwd.ok) assert.equal(wrongPwd.code, 'INVALID_CREDENTIALS');
  accounts.login({ email, password: 'WrongPass9', ip: '1.1.1.1' });
  const locked = accounts.login({ email, password: 'WrongPass9', ip: '1.1.1.1' });
  assert.equal(locked.ok, false);
  if (!locked.ok) assert.equal(locked.code, 'ACCOUNT_LOCKED');
  const stillLocked = accounts.login({ email, password: 'Raft2dPass9', ip: '1.1.1.1' });
  assert.equal(stillLocked.ok, false);
  if (!stillLocked.ok) assert.equal(stillLocked.code, 'ACCOUNT_LOCKED');
  now += 5 * 60 * 1000 + 1;
  const loggedIn = accounts.login({ email, password: 'Raft2dPass9', ip: '1.1.1.1' });
  assert.equal(loggedIn.ok, true);

  // Logout revokes the session
  if (loggedIn.ok) {
    assert.equal(accounts.logout(loggedIn.session.token), true);
    assert.equal(accounts.resolveToken(loggedIn.session.token).state, 'invalid');
  }

  db.close();
});

test('Auth gate blocks unauthenticated and unverified access to lobby, rooms, cloud saves and WebSocket gameplay', async () => {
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
    // Unauthenticated HTTP endpoints are rejected
    for (const [method, url] of [
      ['GET', '/api/rooms'],
      ['GET', '/api/rooms/ABCD'],
      ['GET', '/api/worlds'],
      ['GET', '/api/profile'],
      ['GET', '/api/auth/session'],
      ['POST', '/api/rooms'],
    ] as Array<[string, string]>) {
      const resp = await fetch(`${baseHttp}${url}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify({ title: '未登录房间' }) : undefined,
      });
      assert.equal(resp.status, 401, `${method} ${url} must require auth`);
      const data = (await resp.json()) as { code?: string };
      assert.equal(data.code, 'AUTH_REQUIRED');
    }

    // WebSocket without token or with a forged token is rejected before gameplay
    await assert.rejects(() => connectWs(wsUrl));
    await assert.rejects(() => connectWs(`${wsUrl}?token=st_forged_token_value_1234567890`));

    // Register but do not verify yet
    const pendingEmail = 'pending@example.com';
    const regResp = await fetch(`${baseHttp}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: pendingEmail, password: 'Raft2dPass9', displayName: '待验证' }),
    });
    assert.equal(regResp.status, 201);
    const pendingCode = mailer.lastCodeFor(pendingEmail);
    assert.ok(pendingCode);

    // Login before verification is blocked
    const unverifiedLogin = await fetch(`${baseHttp}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: pendingEmail, password: 'Raft2dPass9' }),
    });
    assert.equal(unverifiedLogin.status, 403);
    assert.equal(((await unverifiedLogin.json()) as { code?: string }).code, 'EMAIL_NOT_VERIFIED');

    // Wrong verification code rejected, then correct code issues session
    const badVerify = await fetch(`${baseHttp}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: pendingEmail, code: '000000' }),
    });
    assert.equal(badVerify.status, 400);
    const verifyResp = await fetch(`${baseHttp}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: pendingEmail, code: pendingCode }),
    });
    assert.equal(verifyResp.status, 200);
    const verifyJson = (await verifyResp.json()) as { ok: boolean; session: AuthSession; profile: AccountProfile };
    const token = verifyJson.session.token;
    assert.equal(verifyJson.profile.emailVerified, true);

    // Duplicate registration on verified email rejected
    const dupResp = await fetch(`${baseHttp}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: pendingEmail, password: 'Raft2dPass9', displayName: '重复' }),
    });
    assert.equal(dupResp.status, 409);
    assert.equal(((await dupResp.json()) as { code?: string }).code, 'EMAIL_TAKEN');

    // Verified account can browse lobby, create room, and connect WebSocket
    const roomsResp = await fetch(`${baseHttp}/api/rooms`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(roomsResp.status, 200);

    const createResp = await fetch(`${baseHttp}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ title: '认证房间', maxPlayers: 2, hostName: '待验证' }),
    });
    assert.equal(createResp.status, 201);
    const createJson = (await createResp.json()) as { room: { roomId: string } };

    const ws = await connectWs(`${wsUrl}?token=${encodeURIComponent(token)}`);
    sockets.push(ws);
    const q = createMsgQueue(ws);
    q.send({
      type: 'join',
      roomCode: createJson.room.roomId,
      name: '待验证',
      charIndex: 0,
    });
    const welcome = await q.next((m) => m.type === 'welcome');
    assert.equal(welcome.type, 'welcome');
    if (welcome.type === 'welcome') {
      assert.equal(welcome.profile?.email, pendingEmail);
      assert.equal(welcome.isHost, true);
    }

    // Profile snapshot + optimistic lock conflict on stale version
    const profileResp = await fetch(`${baseHttp}/api/profile`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(profileResp.status, 200);
    const profileJson = (await profileResp.json()) as { profile: AccountProfile };
    const v1 = profileJson.profile.version;
    const patch1 = await fetch(`${baseHttp}/api/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ displayName: '新昵称', charIndex: 2, version: v1 }),
    });
    assert.equal(patch1.status, 200);
    const patched = (await patch1.json()) as { profile: AccountProfile };
    assert.equal(patched.profile.displayName, '新昵称');
    assert.equal(patched.profile.version, v1 + 1);

    const stale = await fetch(`${baseHttp}/api/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ displayName: '旧版本覆盖', version: v1 }),
    });
    assert.equal(stale.status, 409);
    assert.equal(((await stale.json()) as { code?: string }).code, 'PROFILE_VERSION_CONFLICT');

    // Logout invalidates the session token for HTTP and WebSocket
    const logoutResp = await fetch(`${baseHttp}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(logoutResp.status, 200);
    const afterLogout = await fetch(`${baseHttp}/api/rooms`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(afterLogout.status, 401);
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

test('Account-bound host ownership, seat recovery on reconnect, profileSync push and transactional match settlement', async () => {
  const mailer = new MemoryMailer();
  const srv = createRaftServer({
    port: 0,
    host: '127.0.0.1',
    enableDiskSaves: false,
    wsDeflate: false,
    mailer,
    resendCooldownMs: 0,
    heartbeatIntervalMs: 60_000,
    roomIdleTimeoutMs: 60_000,
  });
  const { port } = await srv.start();
  const baseHttp = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  const sockets: WebSocket[] = [];

  try {
    const host = await registerAndVerifyAccount(baseHttp, mailer, {
      email: 'host-owner@example.com',
      displayName: '房主甲',
    });
    const guest = await registerAndVerifyAccount(baseHttp, mailer, {
      email: 'guest-seat@example.com',
      displayName: '船员乙',
    });

    const createResp = await fetch(`${baseHttp}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${host.token}` },
      body: JSON.stringify({
        title: '归属测试房',
        maxPlayers: 4,
        hostName: '房主甲',
        startImmediately: true,
      }),
    });
    assert.equal(createResp.status, 201);
    const roomCode = ((await createResp.json()) as { room: { roomId: string; worldId: string } }).room
      .roomId;
    const room = srv.registry.rooms.get(roomCode)!;
    assert.equal(room.hostUserId, host.userId, 'host ownership must be keyed by user_id');

    const hostWs = await connectWs(`${wsUrl}?token=${encodeURIComponent(host.token)}`);
    sockets.push(hostWs);
    const hostQ = createMsgQueue(hostWs);
    hostQ.send({ type: 'join', roomCode, name: '房主甲', charIndex: 0 });
    const hostWelcome = await hostQ.next((m) => m.type === 'welcome');
    assert.equal(hostWelcome.type === 'welcome' && hostWelcome.isHost, true);
    await hostQ.next((m) => m.type === 'state');

    // Second authenticated socket for the guest account receives profileSync pushes
    const guestSyncWs = await connectWs(`${wsUrl}?token=${encodeURIComponent(guest.token)}`);
    sockets.push(guestSyncWs);
    const guestSyncQ = createMsgQueue(guestSyncWs);
    const guestWs = await connectWs(`${wsUrl}?token=${encodeURIComponent(guest.token)}`);
    sockets.push(guestWs);
    const guestQ = createMsgQueue(guestWs);
    guestQ.send({ type: 'join', roomCode, name: '船员乙', charIndex: 1 });
    const guestWelcome = await guestQ.next((m) => m.type === 'welcome');
    assert.equal(guestWelcome.type, 'welcome');
    await guestQ.next((m) => m.type === 'state');

    // Persisted room + member rows are keyed by user_id
    const hostRow = srv.accountStore.findRoomMember(roomCode, Number(host.userId));
    const guestRow = srv.accountStore.findRoomMember(roomCode, Number(guest.userId));
    assert.ok(hostRow);
    assert.equal(hostRow.isHost, true);
    assert.equal(hostRow.connected, true);
    assert.ok(guestRow);
    assert.equal(guestRow.isHost, false);
    const guestSeat = guestRow.seatIndex;

    // Mutate guest state, then disconnect and reconnect: seat + player save restored
    const guestConn = Array.from(room.clients.values()).find((c) => c.userId === Number(guest.userId));
    assert.ok(guestConn);
    const guestPlayer = room.sim.players.get(guestConn.id)!;
    guestPlayer.inventory[0] = { itemId: 'scrap', qty: 7, durability: 10, maxDurability: 20 };
    const savedName = guestPlayer.name;
    const savedAtBefore = room.lastSavedAt;
    guestWs.close();
    for (let i = 0; i < 40; i++) {
      await sleep(50);
      if (room.lastSavedAt > savedAtBefore && !room.saving) break;
    }
    const afterLeave = srv.accountStore.findRoomMember(roomCode, Number(guest.userId));
    assert.equal(afterLeave?.connected, false);

    // Host leaves: ownership stays with host user_id, never transfers to guest
    hostWs.close();
    await sleep(120);
    assert.equal(room.hostId, null, 'host live seat released on disconnect');
    assert.equal(room.hostUserId, host.userId, 'host ownership remains bound to user_id');
    assert.equal(room.sim.players.size, 0);

    const guestWs2 = await connectWs(`${wsUrl}?token=${encodeURIComponent(guest.token)}`);
    sockets.push(guestWs2);
    const guestQ2 = createMsgQueue(guestWs2);
    guestQ2.send({ type: 'join', roomCode, name: savedName, charIndex: 1 });
    const welcome2 = await guestQ2.next((m) => m.type === 'welcome');
    assert.equal(welcome2.type === 'welcome' && welcome2.isHost, false);
    const state2 = await guestQ2.next((m) => m.type === 'state');
    assert.equal(state2.type, 'state');
    if (state2.type === 'state') {
      const restored = state2.state.players[0];
      assert.ok(restored);
      assert.equal(restored.inventory[0]?.itemId, 'scrap', 'player inventory restored on reconnect');
      assert.equal(restored.inventory[0]?.qty, 7);
    }
    const guestRow2 = srv.accountStore.findRoomMember(roomCode, Number(guest.userId));
    assert.equal(guestRow2?.seatIndex, guestSeat, 'seat index recovered for the same account');

    // Host reconnects: isHost restored by user_id
    const hostWs2 = await connectWs(`${wsUrl}?token=${encodeURIComponent(host.token)}`);
    sockets.push(hostWs2);
    const hostQ2 = createMsgQueue(hostWs2);
    hostQ2.send({ type: 'join', roomCode, name: '房主甲', charIndex: 0 });
    const hostWelcome2 = await hostQ2.next((m) => m.type === 'welcome');
    assert.equal(hostWelcome2.type === 'welcome' && hostWelcome2.isHost, true);

    // Profile update pushed to active sessions of the same account (updateProfile action)
    const beforeProfile = srv.accountStore.getProfile(guest.userId)!;
    guestQ2.send({ type: 'updateProfile', name: '船员乙改', charIndex: 3 });
    const sync1 = await guestSyncQ.next((m) => m.type === 'profileSync');
    assert.equal(sync1.type, 'profileSync');
    if (sync1.type === 'profileSync') {
      assert.equal(sync1.profile.displayName, '船员乙改');
      assert.equal(sync1.profile.charIndex, 3);
      assert.equal(sync1.profile.version, beforeProfile.version + 1);
    }

    // Force match end inside the real tick loop -> settlement wrapped in a transaction
    // (Note: team wipe now triggers fixed-countdown raft respawn without deleting save or ending room!)
    const beforeGuest = srv.accountStore.getProfile(guest.userId)!;
    const beforeHost = srv.accountStore.getProfile(host.userId)!;
    const origStep = room.sim.step.bind(room.sim);
    let endedOnce = false;
    room.sim.step = (dt: number) => {
      origStep(dt);
      if (!endedOnce) {
        endedOnce = true;
        room.sim.phase = 'gameover';
        room.sim.gameoverReason = '测试结算';
      }
    };
    const settledGuest = await guestSyncQ.next(
      (m) => m.type === 'profileSync' && m.profile.gamesPlayed > beforeGuest.gamesPlayed
    );
    assert.equal(settledGuest.type, 'profileSync');
    if (settledGuest.type === 'profileSync') {
      assert.equal(settledGuest.profile.gamesPlayed, beforeGuest.gamesPlayed + 1);
      assert.equal(settledGuest.profile.wins, beforeGuest.wins);
      assert.ok(settledGuest.profile.xp > beforeGuest.xp);
    }
    const hostAfter = srv.accountStore.getProfile(host.userId)!;
    assert.equal(hostAfter.gamesPlayed, beforeHost.gamesPlayed + 1);
    assert.equal(hostAfter.version, beforeHost.version + 1);
    const history = srv.accountStore.listMatchHistory(guest.userId, 5);
    assert.equal(history.length, 1);
    assert.equal(history[0]!.outcome, 'gameover');

    const dbRoom = srv.db.prepare('SELECT host_user_id FROM rooms WHERE code = ?').get(roomCode) as {
      host_user_id: number;
    };
    assert.equal(Number(dbRoom.host_user_id), Number(host.userId));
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

test('AccountStore optimistic locking rejects stale profile writes and settlement updates match + profile atomically', async () => {
  const db = openDatabase({ path: ':memory:' });
  const mailer = new MemoryMailer();
  let now = 1_760_000_000_000;
  const accounts = new AccountService({ db, mailer, now: () => now, resendCooldownMs: 0 });
  const store = new AccountStore(db);

  const reg = await accounts.register({
    email: 'tx@example.com',
    password: 'Raft2dPass9',
    displayName: '事务测试',
    ip: '2.2.2.2',
  });
  assert.equal(reg.ok, true);
  const code = mailer.lastCodeFor('tx@example.com')!;
  const verified = accounts.verifyEmail({ email: 'tx@example.com', code, ip: '2.2.2.2' });
  assert.equal(verified.ok, true);
  if (!verified.ok) return;
  const userId = verified.profile.userId;

  const first = store.updateProfile(userId, { displayName: '版本一', charIndex: 1 }, 1, now);
  assert.equal(first.ok, true);
  if (first.ok) assert.equal(first.profile.version, 2);

  const stale = store.updateProfile(userId, { displayName: '过期写入' }, 1, now);
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.equal(stale.code, 'PROFILE_VERSION_CONFLICT');
  assert.equal(store.getProfile(userId)?.displayName, '版本一');

  const settled = store.settleMatch(
    {
      roomCode: 'TX01',
      worldId: 'w_tx',
      worldName: '事务世界',
      difficulty: 'normal',
      outcome: 'gameover',
      dayReached: 9,
      durationSec: 420,
      startedAt: now - 420_000,
      endedAt: now,
      participants: [
        { userId, displayName: '版本一', charIndex: 1, won: false, dayReached: 9, survivedSec: 420 },
      ],
    },
    now
  );
  assert.equal(settled.ok, true);
  const profile = store.getProfile(userId)!;
  assert.equal(profile.gamesPlayed, 1);
  assert.equal(profile.wins, 0);
  assert.equal(profile.bestDay, 9);
  assert.equal(profile.version, 3);
  const matchCount = db.prepare('SELECT COUNT(*) AS n FROM match_records').get() as { n: number };
  const partCount = db.prepare('SELECT COUNT(*) AS n FROM match_participants').get() as { n: number };
  assert.equal(Number(matchCount.n), 1);
  assert.equal(Number(partCount.n), 1);
  db.close();
});

test('loadEnvFile loads KEY=VALUE pairs from .env without overriding existing process.env', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raft2d-env-'));
  const envPath = path.join(dir, '.env');
  fs.writeFileSync(
    envPath,
    [
      '# comment line',
      'RAFT2D_TEST_MAIL_HOST=smtp.163.com',
      'RAFT2D_TEST_MAIL_SECRET="quoted-secret-value"',
      'RAFT2D_TEST_EXISTING=from-file',
    ].join('\n'),
    'utf8'
  );
  const prevHost = process.env.RAFT2D_TEST_MAIL_HOST;
  const prevPass = process.env.RAFT2D_TEST_MAIL_SECRET;
  const prevExisting = process.env.RAFT2D_TEST_EXISTING;
  process.env.RAFT2D_TEST_EXISTING = 'from-process';
  try {
    const loaded = loadEnvFile(envPath);
    assert.ok(loaded >= 2);
    assert.equal(process.env.RAFT2D_TEST_MAIL_HOST, 'smtp.163.com');
    assert.equal(process.env.RAFT2D_TEST_MAIL_SECRET, 'quoted-secret-value');
    assert.equal(process.env.RAFT2D_TEST_EXISTING, 'from-process', 'existing env vars win');
  } finally {
    delete process.env.RAFT2D_TEST_MAIL_HOST;
    delete process.env.RAFT2D_TEST_MAIL_SECRET;
    if (prevHost !== undefined) process.env.RAFT2D_TEST_MAIL_HOST = prevHost;
    if (prevPass !== undefined) process.env.RAFT2D_TEST_MAIL_SECRET = prevPass;
    if (prevExisting !== undefined) process.env.RAFT2D_TEST_EXISTING = prevExisting;
    else delete process.env.RAFT2D_TEST_EXISTING;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
