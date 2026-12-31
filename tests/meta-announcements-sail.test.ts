import assert from 'node:assert/strict';
import test from 'node:test';
import WebSocket from 'ws';
import { createRaftServer } from '../server/serverApp.js';
import { MemoryMailer } from '../server/mailer.js';
import { RaftSimulation } from '../src/shared/simulation.js';
import { tileToWorld } from '../src/shared/constants.js';
import type { ServerMessage } from '../src/shared/types.js';
import {
  connectWsWithToken,
  registerAndVerifyAccount,
} from './helpers/accountTestHelper.js';

test('GET /api/meta returns build metadata, X-Server-Build header, and announcements', async () => {
  const srv = createRaftServer({
    port: 0,
    host: '127.0.0.1',
    enableDiskSaves: false,
    serverBuildId: 'test-build-meta-1',
    minClientBuildId: '0',
    wsDeflate: false,
  });
  const { port } = await srv.start();
  try {
    const resp = await fetch(`http://127.0.0.1:${port}/api/meta`);
    assert.equal(resp.status, 200);
    assert.equal(resp.headers.get('x-server-build'), 'test-build-meta-1');
    const meta = (await resp.json()) as {
      serverBuildId: string;
      protocolVersion: number;
      minClientBuildId: string;
      announcements: Array<{ id: string; version: string; publishedAt: string; items: string[] }>;
    };
    assert.equal(meta.serverBuildId, 'test-build-meta-1');
    assert.equal(typeof meta.protocolVersion, 'number');
    assert.equal(meta.minClientBuildId, '0');
    assert.ok(meta.announcements.length >= 1);
    const ids = new Set<string>();
    for (const a of meta.announcements) {
      assert.ok(a.id && !ids.has(a.id));
      ids.add(a.id);
      assert.ok(a.version.length > 0);
      assert.ok(Number.isFinite(Date.parse(a.publishedAt)));
      assert.ok(a.items.length > 0);
    }
    const healthResp = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(healthResp.headers.get('x-server-build'), 'test-build-meta-1');
    const indexResp = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(indexResp.headers.get('x-server-build'), 'test-build-meta-1');
  } finally {
    await srv.flushActiveRooms();
    await srv.close();
  }
});

test('WS join rejects stale clientBuildId below minClientBuildId with BUILD_MISMATCH', async () => {
  const mailer = new MemoryMailer();
  const srv = createRaftServer({
    port: 0,
    host: '127.0.0.1',
    enableDiskSaves: false,
    serverBuildId: 'test-build-meta-2',
    minClientBuildId: '2000',
    wsDeflate: false,
    mailer,
    resendCooldownMs: 0,
    heartbeatIntervalMs: 60_000,
  });
  const { port } = await srv.start();
  const baseHttp = `http://127.0.0.1:${port}`;
  const sockets: WebSocket[] = [];
  try {
    const acc = await registerAndVerifyAccount(baseHttp, mailer, {
      email: `meta${Date.now()}@example.com`,
      displayName: '公告测试',
    });
    const ws = await connectWsWithToken(`ws://127.0.0.1:${port}/ws`, acc.token);
    sockets.push(ws);
    const msgPromise = new Promise<ServerMessage>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out waiting for BUILD_MISMATCH')), 4000);
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as ServerMessage;
        if (msg.type === 'error') {
          clearTimeout(timer);
          resolve(msg);
        }
      });
    });
    ws.send(
      JSON.stringify({
        type: 'join',
        roomCode: 'META',
        name: '公告测试',
        charIndex: 0,
        createIfMissing: true,
        startIfLobby: true,
        clientBuildId: '1000',
      })
    );
    const errMsg = await msgPromise;
    assert.equal(errMsg.type === 'error' && errMsg.code, 'BUILD_MISMATCH');
  } finally {
    for (const ws of sockets) ws.close();
    await srv.flushActiveRooms();
    await srv.close();
  }
});

test('Sail interaction unfolds, rotates with wind feedback, and Shift+E foldSail furls it', () => {
  const sim = new RaftSimulation('SAILT', 3, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '帆手', 0);
  const sail = Array.from(sim.tiles.values()).find((t) => t.floor === 0)!;
  sail.station = 'sail';
  sail.stationToggle = false;
  sail.stationRotation = -Math.PI / 2;
  const wc = tileToWorld(sail.gx, sail.gz);
  p.x = wc.x;
  p.z = wc.z;
  p.floor = 0;
  p.inWater = false;
  sim.nav.windAngle = -Math.PI / 2;

  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(sail.stationToggle, true, 'First E must unfold the sail');
  const unfoldEvents = sim.snapshot().events;
  const unfoldEvent = unfoldEvents[unfoldEvents.length - 1];
  assert.match(unfoldEvent.text ?? '', /展开船帆/);
  assert.match(unfoldEvent.text ?? '', /顺风/);

  const rotBefore = sail.stationRotation;
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(sail.stationToggle, true);
  assert.notEqual(sail.stationRotation, rotBefore, 'Subsequent E must rotate the sail');

  sim.handleAction('p1', { type: 'action', action: 'foldSail' });
  assert.equal(sail.stationToggle, false, 'foldSail must furl the sail');
  const foldEvents = sim.snapshot().events;
  const foldEvent = foldEvents[foldEvents.length - 1];
  assert.match(foldEvent.text ?? '', /收起/);
});
