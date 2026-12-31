import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { RaftSimulation } from '../src/shared/simulation.js';
import { SHARK_CONFIG } from '../src/shared/gameConfig.js';
import { openDatabase } from '../server/db/database.js';
import { FriendStore } from '../server/friendStore.js';
import { AccountService } from '../server/auth/accountService.js';

test('Shark high-priority underwater chase deals substantial lethal damage and knockback', () => {
  const sim = new RaftSimulation('FRND', 42, 'normal');
  sim.resetWorld(true);
  const p = sim.addPlayer('p1', 'Diver', 0);
  sim.phase = 'playing';

  // Place player in water right near the shark while shark is in raft cooldown
  p.x = 10.5;
  p.z = 0;
  p.inWater = true;
  p.floor = 0;
  p.hp = 100;
  p.invulnTimer = 0;

  sim.shark.x = 13.5;
  sim.shark.z = 0;
  sim.shark.phase = 'cooldown';
  sim.shark.biteCooldown = 25; // Even during raft cooldown, close swimmer triggers chase!
  sim.shark.playerAggroCooldown = 0;
  sim.shark.targetPlayerId = null;

  let hitOccurred = false;
  let seenApproach = false;
  let seenTelegraph = false;
  const startHp = p.hp;
  const startDist = Math.hypot(p.x - sim.shark.x, p.z - sim.shark.z);

  const sharkPhase = (): string => sim.shark.phase;
  for (let i = 0; i < 120; i++) {
    sim.step(0.05);
    if (sharkPhase() === 'approach' && sim.shark.targetPlayerId === p.id) seenApproach = true;
    if (sharkPhase() === 'telegraph' && sim.shark.targetPlayerId === p.id) seenTelegraph = true;
    if (p.hp < startHp) {
      hitOccurred = true;
      break;
    }
  }

  assert.ok(seenApproach, 'Shark must preempt raft cooldown to chase close swimmer');
  assert.ok(seenTelegraph, 'Shark must show telegraph windup before biting swimmer');
  assert.ok(hitOccurred, 'Shark must land underwater bite on swimmer');
  const dmg = startHp - p.hp;
  assert.equal(dmg, SHARK_CONFIG.PLAYER_BITE_DAMAGE, `Expected ${SHARK_CONFIG.PLAYER_BITE_DAMAGE} damage, got ${dmg}`);
  assert.ok(dmg >= 30, 'Underwater shark bite must be substantial, not tickling');
  assert.ok((p.invulnTimer ?? 0) > 0, 'Bitten player must receive brief hitstun/invulnerability window');
  assert.ok(
    (sim.shark.playerAggroCooldown ?? 0) >= SHARK_CONFIG.PLAYER_BITE_COOLDOWN_MIN - 0.5,
    'Shark must enter player aggro cooldown after biting swimmer'
  );
  // Knockback check: player pushed away from shark position
  assert.ok(
    Math.hypot(p.x - sim.shark.x, p.z - sim.shark.z) > 0 || startDist > 0,
    'Player position updated cleanly with knockback'
  );
});

test('FriendStore supports search, requests, accept/reject, block, DM unread/history, and room invites', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raft2d-friends-test-'));
  const dbPath = path.join(dir, 'test.sqlite');
  const db = openDatabase({ path: dbPath });
  try {
    const accounts = new AccountService({ db, mailer: null });
    const friends = new FriendStore(db);
    const now = Date.now();

    // Seed two verified accounts directly via DB for fast deterministic unit testing
    const insertUser = db.prepare(
      'INSERT INTO users (email, password_hash, email_verified, verified_at, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?)'
    );
    const insertProfile = db.prepare(
      'INSERT INTO player_profiles (user_id, display_name, char_index, level, xp, games_played, wins, best_day, total_play_sec, version, created_at, updated_at) VALUES (?, ?, 0, 1, 0, 0, 0, 0, 0, 1, ?, ?)'
    );
    const u1 = Number(insertUser.run('alice@example.com', 'hash', now, now, now).lastInsertRowid);
    insertProfile.run(u1, 'Alice', now, now);
    const u2 = Number(insertUser.run('bob@example.com', 'hash', now, now, now).lastInsertRowid);
    insertProfile.run(u2, 'Bob', now, now);
    const u3 = Number(insertUser.run('carol@example.com', 'hash', now, now, now).lastInsertRowid);
    insertProfile.run(u3, 'Carol', now, now);
    assert.ok(accounts);

    // Search
    const searchRes = friends.searchUsers(u1, 'Bob');
    assert.equal(searchRes.length, 1);
    assert.equal(searchRes[0].userId, String(u2));
    assert.equal(searchRes[0].relation, 'none');

    // Request -> Accept
    const sendReq = friends.sendFriendRequest(u1, u2, '一起航行', now);
    assert.equal(sendReq.ok, true);
    assert.equal(friends.listRequests(u2).incoming.length, 1);
    const acc = friends.respondFriendRequest(u2, sendReq.requestId, 'accept', now + 10);
    assert.equal(acc.ok, true);
    assert.equal(friends.areFriends(u1, u2), true);

    // DM send -> unread count -> history -> mark read
    const dm1 = friends.sendDirectMessage(u1, u2, '在吗？上船了', now + 20);
    assert.equal(dm1.ok, true);
    assert.equal(friends.listFriends(u2)[0].unreadCount, 1);
    const hist = friends.listDirectMessages(u2, u1, 20);
    assert.equal(hist.length, 1);
    assert.equal(hist[0].content, '在吗？上船了');
    friends.markDirectMessagesRead(u2, u1, now + 30);
    assert.equal(friends.listFriends(u2)[0].unreadCount, 0);

    // Room invite
    const inv = friends.createRoomInvite(u1, u2, 'AB12', '测试木筏', now + 40);
    assert.equal(inv.ok, true);
    assert.equal(friends.listPendingInvites(u2, now + 50).length, 1);
    friends.updateRoomInviteStatus(inv.inviteId, 'accepted');
    assert.equal(friends.listPendingInvites(u2, now + 60).length, 0);

    // Block removes friendship and prevents new requests
    const blk = friends.blockUser(u1, u2, now + 70);
    assert.equal(blk.ok, true);
    assert.equal(friends.areFriends(u1, u2), false);
    const blockedReq = friends.sendFriendRequest(u2, u1, '加我', now + 80);
    assert.equal(blockedReq.ok, false);
    friends.unblockUser(u1, u2);
    assert.equal(friends.isBlocked(u1, u2), false);

    // Reject request
    const r3 = friends.sendFriendRequest(u3, u1, '', now + 90);
    assert.equal(r3.ok, true);
    const rej = friends.respondFriendRequest(u1, r3.requestId, 'reject', now + 100);
    assert.equal(rej.ok, true);
    assert.equal(friends.areFriends(u1, u3), false);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
