import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import WebSocket from 'ws';
import {
  CloudSaveStore,
  atomicWriteJsonWithBackup,
  readJsonWithBackupFallback,
} from '../server/cloudSaveStore.js';
import { createRaftServer } from '../server/serverApp.js';
import { MemoryMailer } from '../server/mailer.js';
import { registerAndVerifyAccount } from './helpers/accountTestHelper.js';
import { tileKey } from '../src/shared/constants.js';
import { accountStorageKey } from '../src/shared/account.js';
import type {
  ClientMessage,
  CloudWorldSummary,
  GameSnapshot,
  RoomPublicSummary,
  ServerMessage,
} from '../src/shared/types.js';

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
    next(predicate?: (m: ServerMessage) => boolean, timeoutMs = 4000): Promise<ServerMessage> {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Timed out waiting for WS message')),
          timeoutMs
        );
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

test('Atomic write rotates .bak1/.bak2 backups and automatically recovers from corrupted primary file', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'raft2d-atomic-'));
  try {
    const target = path.join(tmpDir, 'world.json');
    const validator = (raw: unknown): raw is { seq: number; label: string } =>
      Boolean(raw && typeof raw === 'object' && typeof (raw as { seq?: unknown }).seq === 'number');

    await atomicWriteJsonWithBackup(target, { seq: 1, label: 'v1' }, 2);
    await atomicWriteJsonWithBackup(target, { seq: 2, label: 'v2' }, 2);
    await atomicWriteJsonWithBackup(target, { seq: 3, label: 'v3' }, 2);

    assert.equal(fs.existsSync(target), true);
    assert.equal(fs.existsSync(`${target}.bak1`), true);
    assert.equal(fs.existsSync(`${target}.bak2`), true);

    // Verify no leftover .tmp files
    const entries = fs.readdirSync(tmpDir);
    assert.equal(
      entries.some((e) => e.endsWith('.tmp')),
      false,
      'Atomic write must not leave behind .tmp files'
    );

    const primary = readJsonWithBackupFallback(target, validator, 2);
    assert.ok(primary);
    assert.equal(primary.data.seq, 3);
    assert.equal(primary.recoveredFromBackup, false);

    // Corrupt primary file -> must seamlessly recover v2 from .bak1
    fs.writeFileSync(target, '{corrupted truncated json', 'utf8');
    const rec1 = readJsonWithBackupFallback(target, validator, 2);
    assert.ok(rec1);
    assert.equal(rec1.data.seq, 2);
    assert.equal(rec1.recoveredFromBackup, true);

    // Corrupt .bak1 as well -> must seamlessly recover v1 from .bak2
    fs.writeFileSync(`${target}.bak1`, 'not-json', 'utf8');
    const rec2 = readJsonWithBackupFallback(target, validator, 2);
    assert.ok(rec2);
    assert.equal(rec2.data.seq, 1);
    assert.equal(rec2.recoveredFromBackup, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Cloud save E2E: create world, mutate raft/chest/blueprint/inventory, saveAndLeave, restart server, reload & verify full recovery', async () => {
  const saveDir = fs.mkdtempSync(path.join(os.tmpdir(), 'raft2d-cloud-e2e-'));
  const mailer = new MemoryMailer();
  let srv1 = createRaftServer({
    port: 0,
    host: '127.0.0.1',
    saveDir,
    enableDiskSaves: true,
    autosaveIntervalMs: 60_000,
    autosaveDebounceMs: 250,
    roomIdleTimeoutMs: 5_000,
    heartbeatIntervalMs: 60_000,
    wsDeflate: false,
    mailer,
    resendCooldownMs: 0,
  });

  let srv2: ReturnType<typeof createRaftServer> | null = null;
  const sockets: WebSocket[] = [];

  try {
    const { port: port1 } = await srv1.start();
    const http1 = `http://127.0.0.1:${port1}`;
    const wsUrl1 = `ws://127.0.0.1:${port1}/ws`;

    // 1. Register and verify two accounts (owner + other for ownership checks)
    const owner = await registerAndVerifyAccount(http1, mailer, {
      email: 'cloud-owner@example.com',
      displayName: '云船长',
    });
    const other = await registerAndVerifyAccount(http1, mailer, {
      email: 'cloud-other@example.com',
      displayName: '路人乙',
    });
    const token = owner.token;
    assert.ok(token.startsWith('st_'));
    const tokenOther = other.token;

    // 2. Create a new cloud world & room
    const createResp = await fetch(`${http1}/api/rooms`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Player-Token': token,
      },
      body: JSON.stringify({
        worldName: '晴空漂流记',
        title: '晴空漂流记 · 开荒房',
        maxPlayers: 4,
        difficulty: 'normal',
        hostName: '云船长',
        startImmediately: true,
      }),
    });
    assert.equal(createResp.status, 201);
    const createJson = (await createResp.json()) as { ok: boolean; room: RoomPublicSummary };
    assert.equal(createJson.ok, true);
    const worldId = createJson.room.worldId!;
    const room1Code = createJson.room.roomId;
    assert.ok(worldId);

    // 3. Join room via WS with playerToken
    const ws1 = await connectWs(`${wsUrl1}?token=${encodeURIComponent(token)}`);
    sockets.push(ws1);
    const q1 = createMsgQueue(ws1);
    q1.send({
      type: 'join',
      roomCode: room1Code,
      name: '云船长',
      charIndex: 2,
      playerToken: token,
    });
    const welcome1 = await q1.next((m) => m.type === 'welcome');
    assert.equal(welcome1.type, 'welcome');
    const state1 = await q1.next((m) => m.type === 'state');
    assert.equal(state1.type, 'state');

    // 4. Authoritatively mutate raft tiles, storage chest, ghost blueprint, research, day, and player inventory/vitals
    const roomObj = srv1.registry.rooms.get(room1Code)!;
    assert.ok(roomObj);
    const p1 = Array.from(roomObj.sim.players.values())[0]!;

    // Expand raft with a new tile (1, 0) + small storage chest containing 17 scrap & 5 metalIngot
    roomObj.sim.tiles.set(tileKey(1, 0, 0), {
      gx: 1,
      gz: 0,
      floor: 0,
      shape: 'square',
      armored: true,
      paintColor: '#8a4038',
      wallPaintColor: null,
      hp: 250,
      maxHp: 250,
      seed: 42,
      hitFlash: 0,
      shakeTimer: 0,
      station: 'storageSmall',
      stationState: 'idle',
      stationProgress: 0,
      stationTimer: 0,
      stationCount: 0,
      stationRecipe: null,
      stationLoot: [],
      stationFuelType: null,
      stationRotation: 0,
      stationToggle: false,
      stationReverse: false,
      stationBattery: 0,
      stationWater: 0,
      stationFuel: 0,
      stationLabel: '',
      stationLinkKey: null,
      crop: null,
      chestSlots: [
        { itemId: 'scrap', qty: 17 },
        { itemId: 'metalIngot', qty: 5 },
      ],
      cookInputs: [],
    });
    roomObj.sim.blueprints.set('bp_test_1', {
      blueprintId: 'bp_test_1',
      itemId: 'sail',
      gridX: 0,
      gridY: 0,
      floor: 0,
      rotation: 0,
      required: { wood: 10, leaf: 20, rope: 3 },
      contributed: { wood: 4, rope: 1 },
      status: 'active',
      createdBy: p1.id,
      createdAt: Date.now(),
    });
    roomObj.sim.clock.day = 6;
    roomObj.sim.researched.add('metalIngot');
    roomObj.sim.unlockedBlueprints.add('engine');

    // Mutate player's backpack, hotbar, vitals & safe raft position
    p1.inventory[0] = { itemId: 'hookScrap', qty: 1, durability: 48, maxDurability: 60 };
    p1.inventory[10] = { itemId: 'cookedFish', qty: 9 };
    p1.selectedHotbar = 3;
    p1.hp = 77;
    p1.hunger = 64;
    p1.thirst = 58;
    p1.x = 3.0; // on tile (1, 0)
    p1.z = 1.0;

    // 5. Trigger saveAndLeave -> waits for server atomic flush + backup rotation
    q1.send({ type: 'saveAndLeave' });
    const leftMsg = await q1.next((m) => m.type === 'leftRoom');
    assert.equal(leftMsg.type, 'leftRoom');
    if (leftMsg.type === 'leftRoom') {
      assert.ok(typeof leftMsg.savedAt === 'number' && leftMsg.savedAt > 0);
    }
    ws1.close();

    // Verify files exist on disk (world.json + .bak1 + meta.json + players/<token>.json)
    const storeCheck = new CloudSaveStore({ baseDir: saveDir, enabled: true });
    assert.equal(fs.existsSync(storeCheck.worldFilePath(worldId)), true);
    assert.equal(fs.existsSync(`${storeCheck.worldFilePath(worldId)}.bak1`), true);
    assert.equal(fs.existsSync(storeCheck.metaFilePath(worldId)), true);
    assert.equal(fs.existsSync(storeCheck.playerFilePath(worldId, accountStorageKey(owner.userId))), true);

    // 6. Destroy server 1 completely and start brand-new server 2 pointing to same saveDir!
    await srv1.close();

    srv2 = createRaftServer({
      port: 0,
      host: '127.0.0.1',
      saveDir,
      enableDiskSaves: true,
      mailer,
      resendCooldownMs: 0,
      roomIdleTimeoutMs: 5_000,
      heartbeatIntervalMs: 60_000,
      wsDeflate: false,
    });
    const { port: port2 } = await srv2.start();
    const http2 = `http://127.0.0.1:${port2}`;
    const wsUrl2 = `ws://127.0.0.1:${port2}/ws`;

    // 7. List worlds for owner -> verify metadata
    const listResp = await fetch(`${http2}/api/worlds`, {
      headers: { 'X-Player-Token': token },
    });
    assert.equal(listResp.status, 200);
    const listJson = (await listResp.json()) as { ok: boolean; worlds: CloudWorldSummary[] };
    assert.equal(listJson.worlds.length, 1);
    assert.equal(listJson.worlds[0].worldId, worldId);
    assert.equal(listJson.worlds[0].name, '晴空漂流记');
    assert.equal(listJson.worlds[0].day, 6);
    assert.equal(listJson.worlds[0].tileCount, 5);
    assert.equal(listJson.worlds[0].hasBackup, true);

    // Unauthorized token cannot rename or open someone else's world
    const forbidRename = await fetch(`${http2}/api/worlds/${worldId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Player-Token': tokenOther },
      body: JSON.stringify({ name: '非法改名' }),
    });
    assert.equal(forbidRename.status, 403);

    // Owner renames world
    const renResp = await fetch(`${http2}/api/worlds/${worldId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Player-Token': token },
      body: JSON.stringify({ name: '晴空漂流记·二期' }),
    });
    assert.equal(renResp.status, 200);

    // 8. Re-host room from cloud worldId -> join with same token (even with a different nickname!)
    const reopenResp = await fetch(`${http2}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Player-Token': token },
      body: JSON.stringify({
        worldId,
        maxPlayers: 4,
        hostName: '改名后的云船长',
      }),
    });
    assert.equal(reopenResp.status, 201);
    const reopenJson = (await reopenResp.json()) as { ok: boolean; room: RoomPublicSummary };
    const room2Code = reopenJson.room.roomId;
    assert.equal(reopenJson.room.day, 6);
    assert.equal(reopenJson.room.worldName, '晴空漂流记·二期');

    const ws2 = await connectWs(`${wsUrl2}?token=${encodeURIComponent(token)}`);
    sockets.push(ws2);
    const q2 = createMsgQueue(ws2);
    q2.send({
      type: 'join',
      roomCode: room2Code,
      name: '改名后的云船长',
      charIndex: 2,
      playerToken: token,
    });
    await q2.next((m) => m.type === 'welcome');
    const state2Msg = await q2.next((m) => m.type === 'state');
    assert.equal(state2Msg.type, 'state');
    const snap2: GameSnapshot = (state2Msg as Extract<ServerMessage, { type: 'state' }>).state;

    // 9. Assert full world + chest + blueprint + research + player state restored!
    assert.equal(snap2.clock.day, 6);
    assert.equal(snap2.tiles.length, 5);
    const restoredChestTile = snap2.tiles.find((t) => t.gx === 1 && t.gz === 0 && t.floor === 0);
    assert.ok(restoredChestTile);
    assert.equal(restoredChestTile.armored, true);
    assert.equal(restoredChestTile.station, 'storageSmall');
    assert.equal(restoredChestTile.chestSlots[0]?.itemId, 'scrap');
    assert.equal(restoredChestTile.chestSlots[0]?.qty, 17);
    assert.equal(restoredChestTile.chestSlots[1]?.itemId, 'metalIngot');
    assert.equal(restoredChestTile.chestSlots[1]?.qty, 5);

    assert.equal(snap2.blueprints.length, 1);
    assert.equal(snap2.blueprints[0].itemId, 'sail');
    assert.equal(snap2.blueprints[0].contributed.wood, 4);
    assert.equal(snap2.researched.includes('metalIngot'), true);
    assert.equal(snap2.unlockedBlueprints.includes('engine'), true);

    const restoredPlayer = snap2.players[0];
    assert.ok(restoredPlayer);
    assert.equal(restoredPlayer.name, '改名后的云船长');
    assert.equal(restoredPlayer.inventory[0]?.itemId, 'hookScrap');
    assert.equal(restoredPlayer.inventory[0]?.durability, 48);
    assert.equal(restoredPlayer.inventory[10]?.itemId, 'cookedFish');
    assert.equal(restoredPlayer.inventory[10]?.qty, 9);
    assert.equal(restoredPlayer.selectedHotbar, 3);
    assert.equal(restoredPlayer.hp, 77);
    assert.equal(Math.abs(restoredPlayer.hunger - 64) < 0.25, true);
    assert.equal(Math.abs(restoredPlayer.thirst - 58) < 0.25, true);
    assert.equal(Math.abs(restoredPlayer.x - 3.0) < 0.01, true);

    // 10. Deleting a world currently in use is rejected with 409 WORLD_IN_USE
    const delInUse = await fetch(`${http2}/api/worlds/${worldId}`, {
      method: 'DELETE',
      headers: { 'X-Player-Token': token },
    });
    assert.equal(delInUse.status, 409);

    // Also cannot open a second concurrent room for the same active worldId
    const dupHost = await fetch(`${http2}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Player-Token': token },
      body: JSON.stringify({ worldId, hostName: '云船长' }),
    });
    assert.equal(dupHost.status, 409);

    // Leave room -> now deletion succeeds
    q2.send({ type: 'saveAndLeave' });
    await q2.next((m) => m.type === 'leftRoom');
    ws2.close();

    const delOk = await fetch(`${http2}/api/worlds/${worldId}`, {
      method: 'DELETE',
      headers: { 'X-Player-Token': token },
    });
    assert.equal(delOk.status, 200);
    assert.equal(fs.existsSync(storeCheck.worldDir(worldId)), false);
  } finally {
    for (const s of sockets) {
      try {
        s.terminate();
      } catch {
        // ignore
      }
    }
    try {
      await srv1.close();
    } catch {
      // already closed
    }
    if (srv2) {
      await srv2.close();
    }
    fs.rmSync(saveDir, { recursive: true, force: true });
  }
});

test('In-game HUD and lobby UI contain zero legacy Export/Import Save buttons', () => {
  const uiFiles = [
    path.resolve(process.cwd(), 'src/client/ui/panels.ts'),
    path.resolve(process.cwd(), 'src/client/ui/core.ts'),
    path.resolve(process.cwd(), 'src/client/ui/serverBrowser.ts'),
    path.resolve(process.cwd(), 'src/client/ui/navigationOverlays.ts'),
  ];
  for (const fp of uiFiles) {
    const content = fs.readFileSync(fp, 'utf8');
    assert.equal(
      content.includes('导出存档'),
      false,
      `${path.basename(fp)} must not contain legacy 导出存档 button`
    );
    assert.equal(
      content.includes('导入存档'),
      false,
      `${path.basename(fp)} must not contain legacy 导入存档 button`
    );
  }
});

test('Hot redeploy restores active room + cloud save by room code and joins straight into play', async () => {
  const saveDir = fs.mkdtempSync(path.join(os.tmpdir(), 'raft2d-redeploy-restore-'));
  const mailer = new MemoryMailer();
  const sockets: WebSocket[] = [];
  let srv1: ReturnType<typeof createRaftServer> | null = createRaftServer({
    port: 0,
    host: '127.0.0.1',
    saveDir,
    enableDiskSaves: true,
    autosaveIntervalMs: 60_000,
    autosaveDebounceMs: 200,
    roomIdleTimeoutMs: 5_000,
    heartbeatIntervalMs: 60_000,
    wsDeflate: false,
    mailer,
    resendCooldownMs: 0,
  });
  let srv2: ReturnType<typeof createRaftServer> | null = null;
  try {
    const { port: port1 } = await srv1.start();
    const http1 = `http://127.0.0.1:${port1}`;
    const wsUrl1 = `ws://127.0.0.1:${port1}/ws`;
    const owner = await registerAndVerifyAccount(http1, mailer, {
      email: 'redeploy-owner@example.com',
      displayName: '热更船长',
    });
    const createResp = await fetch(`${http1}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
      body: JSON.stringify({
        worldName: '热更世界',
        title: '热更测试房',
        maxPlayers: 4,
        difficulty: 'normal',
        hostName: '热更船长',
        startImmediately: true,
      }),
    });
    assert.equal(createResp.status, 201);
    const createJson = (await createResp.json()) as { ok: boolean; room: RoomPublicSummary };
    const roomCode = createJson.room.roomId;
    const worldId = createJson.room.worldId!;

    const ws1 = await connectWs(`${wsUrl1}?token=${encodeURIComponent(owner.token)}`);
    sockets.push(ws1);
    const q1 = createMsgQueue(ws1);
    q1.send({ type: 'join', roomCode, name: '热更船长', charIndex: 0 });
    await q1.next((m) => m.type === 'welcome');
    await q1.next((m) => m.type === 'state');

    const room1 = srv1.registry.rooms.get(roomCode)!;
    const p1 = Array.from(room1.sim.players.values())[0]!;
    p1.inventory[0] = { itemId: 'scrap', qty: 12, durability: 20, maxDurability: 20 };
    room1.sim.clock.day = 9;

    // Simulate server redeploy while the player is still in the room.
    await srv1.flushActiveRooms();
    await srv1.close();
    srv1 = null;

    srv2 = createRaftServer({
      port: 0,
      host: '127.0.0.1',
      saveDir,
      enableDiskSaves: true,
      autosaveIntervalMs: 60_000,
      autosaveDebounceMs: 200,
      roomIdleTimeoutMs: 5_000,
      heartbeatIntervalMs: 60_000,
      wsDeflate: false,
      mailer,
      resendCooldownMs: 0,
    });
    const { port: port2 } = await srv2.start();
    const http2 = `http://127.0.0.1:${port2}`;
    const wsUrl2 = `ws://127.0.0.1:${port2}/ws`;

    // The room must be lazily restored from its persisted record + cloud world save.
    const roomResp = await fetch(`${http2}/api/rooms/${roomCode}`, {
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    assert.equal(roomResp.status, 200);
    const roomJson = (await roomResp.json()) as { ok: boolean; room: RoomPublicSummary };
    assert.equal(roomJson.ok, true);
    assert.equal(roomJson.room.roomId, roomCode);
    assert.equal(roomJson.room.worldId, worldId);
    assert.equal(roomJson.room.status, 'sailing');
    assert.equal(roomJson.room.day, 9);

    // Reconnect (refresh) joins the same save and resumes straight into playing.
    const ws2 = await connectWs(`${wsUrl2}?token=${encodeURIComponent(owner.token)}`);
    sockets.push(ws2);
    const q2 = createMsgQueue(ws2);
    q2.send({ type: 'join', roomCode, name: '热更船长', charIndex: 0 });
    const welcome = await q2.next((m) => m.type === 'welcome');
    assert.equal(welcome.type, 'welcome');
    if (welcome.type === 'welcome') {
      assert.equal(welcome.roomCode, roomCode);
      assert.equal(welcome.worldId, worldId);
      assert.equal(welcome.worldName, '热更世界');
    }
    const stateMsg = await q2.next((m) => m.type === 'state');
    assert.equal(stateMsg.type, 'state');
    const snap = (stateMsg as Extract<ServerMessage, { type: 'state' }>).state;
    assert.equal(snap.phase, 'playing');
    assert.equal(snap.clock.day, 9);
    assert.equal(snap.players[0]?.inventory[0]?.itemId, 'scrap');
    assert.equal(snap.players[0]?.inventory[0]?.qty, 12);

    // No duplicate brand-new world was created during restore.
    const worldsResp = await fetch(`${http2}/api/worlds`, {
      headers: { Authorization: `Bearer ${owner.token}` },
    });
    const worldsJson = (await worldsResp.json()) as { worlds: CloudWorldSummary[] };
    assert.equal(worldsJson.worlds.length, 1);
    assert.equal(worldsJson.worlds[0]?.worldId, worldId);
  } finally {
    for (const s of sockets) {
      try {
        s.terminate();
      } catch {
        // ignore
      }
    }
    try {
      if (srv1) await srv1.close();
    } catch {
      // ignore
    }
    try {
      if (srv2) await srv2.close();
    } catch {
      // ignore
    }
    fs.rmSync(saveDir, { recursive: true, force: true });
  }
});

test('Deprecated pre-start lobby UI is removed and joins enter gameplay directly', () => {
  const core = fs.readFileSync(path.resolve(process.cwd(), 'src/client/ui/core.ts'), 'utf8');
  const main = fs.readFileSync(path.resolve(process.cwd(), 'src/client/main.ts'), 'utf8');
  const browser = fs.readFileSync(path.resolve(process.cwd(), 'src/client/ui/serverBrowser.ts'), 'utf8');
  assert.equal(core.includes('起航开捞'), false, 'deprecated lobby start screen must be removed');
  assert.equal(core.includes('lobby-start-btn'), false, 'deprecated lobby start button must be removed');
  assert.equal(main.includes('inLobbyModal'), false, 'deprecated waiting-lobby client state must be removed');
  assert.equal(browser.includes('等待队友集结'), false, 'create-room UI must always start immediately');
  assert.equal(main.includes('lastSession.v1'), true, 'client must remember last active room/world for refresh restore');
});
