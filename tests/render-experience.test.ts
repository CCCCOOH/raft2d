import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { RaftSimulation } from '../src/shared/simulation.js';
import {
  PLAYER_RADIUS,
  oceanWorldToLocal,
  sampleWaveHeight,
  tileKey,
  tileToWorld,
} from '../src/shared/constants.js';
import { renderSailPartBuffer, renderStationBuffer } from '../src/client/sprites/stations.js';
import {
  ELEVATED_FLOOR_VARIANTS,
  renderElevatedFloorBuffer,
} from '../src/client/sprites/world.js';
import { sampleGroundInfo } from '../src/client/render/groundHeight.js';
import { uprightBillboardScaleY } from '../src/client/render/uprightBillboard.js';
import { addEdgeWall, removeEdgeWall } from '../src/shared/systems/walls.js';
import { STATION_META } from '../src/shared/data/stations.js';
import { getStationColliderRadius } from '../src/shared/systems/collision.js';
import {
  LIGHT_CAPACITY_HIGH,
  LIGHT_CAPACITY_LOW_SPEC,
  LIGHT_CAPACITY_NORMAL,
  LIGHT_MAX_INTENSITY,
  collectLightSources,
  deterministicFlicker,
  sampleAmbient,
} from '../src/client/render/lighting.js';
import {
  LocalPlayerPredictor,
  SAIL_STEP_RAD,
  dampAngleRad,
  normalizeAngleRad,
  shortestAngleDelta,
} from '../src/client/prediction.js';
import type { GameSnapshot, IslandEntity, StationKind, TileState } from '../src/shared/types.js';
import {
  STATION_INTERACT_RANGE,
  pickInteractableStation,
  type InteractableStationTile,
} from '../src/client/interaction.js';

function pixelHash(data: Uint8ClampedArray): number {
  let h = 2166136261;
  for (let i = 0; i < data.length; i += 17) {
    h ^= data[i];
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function countOpaque(data: Uint8ClampedArray): number {
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 128) n++;
  return n;
}

function countItem(inv: Array<{ itemId: string; qty: number } | null>, itemId: string): number {
  return inv.reduce((sum, s) => sum + (s && s.itemId === itemId ? s.qty : 0), 0);
}

test('R1 codex/guide readability: semantic contrast classes, wrapping desc, no inline low-contrast colors', () => {
  const guideSrc = fs.readFileSync(path.join(process.cwd(), 'src/client/ui/codexGuide.ts'), 'utf8');
  const css = fs.readFileSync(path.join(process.cwd(), 'src/client/styles.css'), 'utf8');
  assert.equal(guideSrc.includes("acqEl.style.color"), false, 'codex acquisition color must be CSS class');
  assert.equal(guideSrc.includes("relEl.style.color"), false, 'codex relation color must be CSS class');
  assert.equal(guideSrc.includes('color:#e6c675'), false, 'guide meta color must be CSS class');
  assert.match(guideSrc, /codex-acq/);
  assert.match(guideSrc, /codex-rel/);
  assert.match(guideSrc, /guide-meta/);
  assert.match(css, /#e6dcc2/);
  assert.match(css, /\.codex-card \.hb-desc[\s\S]*white-space:\s*normal/);
  assert.match(css, /\.codex-card \.codex-acq[\s\S]*#5b4318/);
  assert.match(css, /\.codex-card \.codex-rel[\s\S]*#2a5568/);
  assert.match(css, /\.guide-step-card \.guide-meta[\s\S]*#5b4318/);
});

test('R2 netAdv sprite uses layered palette colors (no legacy drifting hardcoded colors)', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src/client/sprites/stations.ts'), 'utf8');
  const start = src.indexOf('netAdv: (b, s) => {');
  const end = src.indexOf('  smelter: (b, s) => {', start);
  const block = src.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.equal(block.includes('#a8b8c4'), false);
  assert.equal(block.includes('#c48f5a'), false);
  const wood = block.indexOf('woodPlanks(');
  const water = block.indexOf('PALETTE.oceanMid');
  const net = block.indexOf('PALETTE.ropeMid');
  const frame = block.indexOf('PALETTE.ironHi');
  assert.ok(wood >= 0 && wood < water && water < net && net < frame, 'layers must draw wood -> water -> net -> frame');
  const buf = renderStationBuffer('netAdv', { phase: 'idle', frame: 0, toggle: false, filled: true });
  assert.ok(countOpaque(buf.data) > 700);
});

test('R3 elevated 2F floor texture family matches 1F density and provides deterministic variants', () => {
  assert.equal(ELEVATED_FLOOR_VARIANTS, 4);
  const a = renderElevatedFloorBuffer(12, 0);
  const b = renderElevatedFloorBuffer(12, 0);
  const c = renderElevatedFloorBuffer(12, 1);
  assert.equal(a.width, 64);
  assert.equal(a.height, 64);
  assert.equal(pixelHash(a.data), pixelHash(b.data), 'same seed/variant must be deterministic');
  assert.notEqual(pixelHash(a.data), pixelHash(c.data), 'variants must differ in wear detail');
  assert.ok(countOpaque(a.data) > 3500);
  let inkPixels = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (a.data[i + 3] > 200 && a.data[i] < 40 && a.data[i + 1] < 40 && a.data[i + 2] < 40) inkPixels++;
  }
  assert.ok(inkPixels > 100, 'elevated floor must keep dark pixel ink border');
});

test('R4 wall sprite family provides four directions and door/window state variants', () => {
  for (const kind of ['wallWood', 'wallWindow', 'wallDoor'] as const) {
    const hashes = new Set<number>();
    for (const face of [0, 1, 2, 3] as const) {
      const buf = renderStationBuffer(kind, { phase: 'idle', frame: 0, toggle: false, wallFace: face });
      assert.ok(countOpaque(buf.data) > 500, `${kind} face ${face} must be non-empty`);
      hashes.add(pixelHash(buf.data));
    }
    assert.equal(hashes.size, 4, `${kind} must have four distinct directional sprites`);
  }
  const closed = renderStationBuffer('wallDoor', { phase: 'idle', frame: 0, toggle: false, wallFace: 0 });
  const open = renderStationBuffer('wallDoor', { phase: 'idle', frame: 0, toggle: true, wallFace: 0 });
  assert.notEqual(pixelHash(closed.data), pixelHash(open.data));
});

test('R5-A sampleGroundY resolves deck, 2F, island, terrace, water and underwater in one SSOT', () => {
  const sim = new RaftSimulation('GND1', 11, 'peaceful');
  sim.startGame();
  const p = sim.addPlayer('p1', '测高员', 0);
  const baseTile = Array.from(sim.tiles.values())[0];
  const wc = tileToWorld(baseTile.gx, baseTile.gz);
  p.x = wc.x;
  p.z = wc.z;
  p.floor = 0;
  p.inWater = false;

  const isl: IslandEntity = {
    id: 'ground_isl',
    name: '台地测试岛',
    biome: 'tropicalLarge',
    wx: 30,
    wz: 0,
    radius: 16,
    seed: 3,
    hasTradingPost: false,
    nodes: [],
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: false,
  };
  sim.islands = [isl];
  let snap = sim.snapshot();
  const wave = sampleWaveHeight(wc.x, wc.z, snap.time);
  const deck = sampleGroundInfo(snap, wc.x, wc.z, snap.time, { floor: 0, nav: snap.nav });
  assert.equal(deck.kind, 'deck1f');
  assert.ok(Math.abs(deck.y - (wave + 0.16)) < 1e-6);

  sim.tiles.set(tileKey(baseTile.gx, baseTile.gz, 1), {
    ...baseTile,
    floor: 1,
    station: null,
  } as TileState);
  snap = sim.snapshot();
  const upper = sampleGroundInfo(snap, wc.x, wc.z, snap.time, { floor: 1, nav: snap.nav });
  assert.equal(upper.kind, 'deck2f');
  assert.ok(Math.abs(upper.y - (wave + 2.36)) < 1e-6);

  const c = oceanWorldToLocal(isl.wx, isl.wz, snap.nav.raftX, snap.nav.raftZ, snap.nav.raftHeading);
  const islandEdge = sampleGroundInfo(snap, c.lx + 12, c.lz, snap.time, { floor: 0, nav: snap.nav });
  assert.equal(islandEdge.kind, 'island');
  assert.ok(Math.abs(islandEdge.y - 0.45) < 1e-6);
  const terrace = sampleGroundInfo(snap, c.lx + 2, c.lz, snap.time, { floor: 0, nav: snap.nav });
  assert.equal(terrace.kind, 'terrace');
  assert.ok(Math.abs(terrace.y - 0.8) < 1e-6);
  const shore = sampleGroundInfo(snap, c.lx + 18, c.lz, snap.time, { floor: 0, nav: snap.nav });
  assert.equal(shore.kind, 'water');
  const underwater = sampleGroundInfo(snap, c.lx + 18, c.lz, snap.time, {
    floor: 0,
    nav: snap.nav,
    underwater: true,
  });
  assert.equal(underwater.kind, 'underwater');
  assert.ok(underwater.y < shore.y);
});

test('R5-B authoritative dropItem: deduct, spawn, pickup return, expiry cleanup, modal guard and conservation', () => {
  const sim = new RaftSimulation('DRP1', 21, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '搬运工', 0);
  const tile = Array.from(sim.tiles.values())[0];
  const wc = tileToWorld(tile.gx, tile.gz);
  p.x = wc.x;
  p.z = wc.z;
  p.floor = 0;
  p.inWater = false;
  p.aimAngle = 0;
  p.inventory[0] = { itemId: 'wood', qty: 5 };
  const totalWoodBefore = countItem(p.inventory, 'wood');

  sim.handleAction('p1', { type: 'action', action: 'dropItem', slotIndex: 0, qty: 2 });
  assert.equal(p.inventory[0]?.qty, 3, 'drop must deduct exact quantity immediately on authority');
  const dropped = sim.debris[sim.debris.length - 1];
  assert.equal(dropped.itemId, 'wood');
  assert.equal(dropped.qty, 2);
  assert.equal(dropped.grounded, true);
  assert.equal(dropped.floor, 0);
  assert.ok((dropped.expireAt ?? 0) > sim.time + 170);

  // Grounded drops never auto-absorb: standing on them must wait for explicit E interaction
  p.x = dropped.x;
  p.z = dropped.z;
  sim.step(0.05);
  assert.equal(sim.debris.some((d) => d.id === dropped.id), true, 'fresh drop must not instantly re-pickup');
  sim.time += 1;
  sim.step(0.05);
  assert.equal(sim.debris.some((d) => d.id === dropped.id), true, 'grounded drop must wait for E pickup, never auto-absorb');
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(sim.debris.some((d) => d.id === dropped.id), false, 'pressing E near grounded drop must pick it up');
  assert.equal(countItem(p.inventory, 'wood'), totalWoodBefore, 'pickup must return exact dropped quantity');

  // Modal/container open guard rejects silent/denied without consuming items
  p.openChestKey = 'fake_chest_key';
  const beforeDebris = sim.debris.length;
  sim.handleAction('p1', { type: 'action', action: 'dropItem', slotIndex: 0, qty: 1 });
  assert.equal(countItem(p.inventory, 'wood'), totalWoodBefore);
  assert.equal(sim.debris.length, beforeDebris);
  p.openChestKey = null;

  // Water drop becomes a floating hook/body-pickup item with unified 180s lifetime
  sim.time += 1;
  p.x = wc.x + 20;
  p.z = wc.z;
  p.inWater = true;
  p.floor = 0;
  p.inventory[0] = { itemId: 'cookedMeat', qty: 3 };
  sim.handleAction('p1', { type: 'action', action: 'dropItem', slotIndex: 0, qty: 3 });
  const floating = sim.debris[sim.debris.length - 1];
  assert.equal(floating.itemId, 'cookedMeat');
  assert.equal(floating.qty, 3);
  assert.equal(floating.grounded, false);
  assert.ok((floating.expireAt ?? 0) >= sim.time + 179);

  // Unified expiry cleanup removes dropped item naturally
  floating.expireAt = sim.time + 0.001;
  p.x = -50;
  p.z = -50;
  sim.step(0.05);
  assert.equal(sim.debris.some((d) => d.id === floating.id), false, 'expired drop must be removed');
});

test('R5-C floating debris requires E pickup and never auto-absorbs at raft edge', () => {
  const sim = new RaftSimulation('DRPE', 22, 'normal');
  sim.startGame();
  const p = sim.addPlayer('p1', '捞手', 0);
  sim.debris = [];
  const tile = Array.from(sim.tiles.values())[0];
  const wc = tileToWorld(tile.gx, tile.gz);
  p.x = wc.x;
  p.z = wc.z;
  p.floor = 0;
  p.inWater = false;
  const floating = {
    id: 9999,
    kind: 'wood' as const,
    x: p.x + 0.9,
    z: p.z,
    vx: 0,
    vz: 0,
    rot: 0,
    swayPhase: 0,
    scale: 1,
    hookedBy: null,
    spawnBounce: 0,
  };
  const woodBefore = countItem(p.inventory, 'wood');
  sim.debris.push(floating);
  sim.step(0.05);
  assert.equal(sim.debris.some((d) => d.id === floating.id), true, 'floating debris must not auto-absorb near deck edge');
  assert.equal(countItem(p.inventory, 'wood'), woodBefore, 'inventory must stay untouched before E');
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  assert.equal(sim.debris.some((d) => d.id === floating.id), false, 'E near floating debris must collect it');
  assert.equal(countItem(p.inventory, 'wood'), woodBefore + 1, 'collected floating wood must enter inventory');
});

test('R4-B directional station sprites provide distinct fence/stairs/pipe facings', () => {
  for (const kind of ['fence', 'stairs', 'fuelPipe', 'waterPipe'] as const) {
    const hashes = new Set<number>();
    for (const facing of [0, 1, 2, 3] as const) {
      const buf = renderStationBuffer(kind, { phase: 'idle', frame: 0, toggle: false, facing });
      assert.ok(countOpaque(buf.data) > 200, `${kind} facing ${facing} must be non-empty`);
      hashes.add(pixelHash(buf.data));
    }
    assert.ok(hashes.size >= (kind === 'fuelPipe' || kind === 'waterPipe' ? 2 : 3), `${kind} must show distinct facings`);
  }
});

test('R4-C player collision keeps body clearance from walls and solid stations (no model clipping)', () => {
  const sim = new RaftSimulation('CLIP', 4242, 'creative');
  sim.startGame();
  const p = sim.addPlayer('p1', '贴墙测试', 0);
  const wallTile = sim.tiles.get(tileKey(0, 0, 0))!;
  // Edge 3 (-X) wall plane sits exactly on tile (0,0)'s x=0 boundary.
  addEdgeWall(wallTile, 3, 'wallWood');
  const start = tileToWorld(-1, 0);
  p.x = start.x;
  p.z = start.z;
  sim.setInput('p1', {
    mx: 1,
    mz: 0,
    aimX: start.x + 4,
    aimZ: start.z,
    selectedHotbar: 0,
    buildMode: 'none',
    hookHeld: false,
    interactHeld: false,
  });
  for (let i = 0; i < 30; i++) sim.step(0.05);
  // Wall plane at x=0 + body clearance 0.58 => player center stays <= -0.58.
  assert.ok(p.x <= -0.575, `player body must not overlap wall plane (got x=${p.x})`);

  // A wall on +Z edge must NOT block the whole tile interior (collision matches thin edge plane).
  removeEdgeWall(wallTile, 3);
  addEdgeWall(wallTile, 0, 'wallWood');
  p.x = start.x;
  p.z = start.z;
  for (let i = 0; i < 30; i++) sim.step(0.05);
  assert.ok(p.x > 0.5, `edge wall must not block tile center walkway (got x=${p.x})`);
  removeEdgeWall(wallTile, 0);

  // Functional stations (e.g. chest) are freely walkable so deck movement stays unobstructed.
  wallTile.station = 'storageSmall';
  assert.equal(getStationColliderRadius('storageSmall'), 0, 'functional station storageSmall should have no collider');
  p.x = start.x;
  p.z = start.z;
  for (let i = 0; i < 30; i++) sim.step(0.05);
  assert.ok(p.x > tileToWorld(0, 0).x, `player must walk freely through chest (got x=${p.x})`);

  // Clean rainy noon stays below the darkness threshold so lights never paint daytime haze.
  const rainyNoon = sampleAmbient(
    { ...sim.snapshot().clock, timeOfDay: 0.5, rainIntensity: 1, fogIntensity: 1 } as ReturnType<
      typeof sim.snapshot
    >['clock'],
    0
  );
  assert.ok(rainyNoon.darkness <= 0.06, `rainy noon must stay clean daylight (darkness=${rainyNoon.darkness})`);
});

test('Station collider SSOT: all functional stations are walkable while edge walls keep solid collision', () => {
  const sim = new RaftSimulation('STCL', 4243, 'creative');
  sim.startGame();
  const p = sim.addPlayer('p1', '通行测试', 0);

  const centerTile = sim.tiles.get(tileKey(0, 0, 0))!;
  const centerWorld = tileToWorld(0, 0);
  const start = tileToWorld(-1, 0);
  sim.setInput('p1', {
    mx: 1,
    mz: 0,
    aimX: start.x + 5,
    aimZ: start.z,
    selectedHotbar: 0,
    buildMode: 'none',
    hookHeld: false,
    interactHeld: false,
  });

  const allStations = Object.keys(STATION_META) as StationKind[];
  for (const kind of allStations) {
    assert.equal(getStationColliderRadius(kind), 0, `${kind} should have center colliderRadius 0`);
    if (STATION_META[kind].isWall) continue;
    centerTile.station = kind;
    p.x = start.x;
    p.z = start.z;
    p.floor = 0;
    p.inWater = false;
    for (let i = 0; i < 20; i++) sim.step(0.05);
    assert.ok(p.x > centerWorld.x, `player must walk straight through functional station ${kind} (got x=${p.x.toFixed(3)})`);
  }

  // Edge walls / closed doors / fences still strictly block movement across the wall plane.
  centerTile.station = null;
  for (const wallKind of ['wallWood', 'wallWindow', 'wallDoor', 'fence'] as const) {
    addEdgeWall(centerTile, 3, wallKind);
    p.x = start.x;
    p.z = start.z;
    p.floor = 0;
    p.inWater = false;
    for (let i = 0; i < 30; i++) sim.step(0.05);
    assert.ok(p.x <= -0.575, `${wallKind} must keep blocking player body (got x=${p.x.toFixed(3)})`);
    removeEdgeWall(centerTile, 3);
  }
});

test('R6 light collection reads SSOT metadata, crops by capacity, clamps intensity, grades day/night', () => {
  const sim = new RaftSimulation('LGT1', 31, 'peaceful');
  sim.startGame();
  const base = Array.from(sim.tiles.values())[0];
  const tiles: TileState[] = [];
  for (let i = 0; i < 40; i++) {
    tiles.push({
      ...base,
      gx: i % 8,
      gz: Math.floor(i / 8),
      station: i % 2 === 0 ? 'lantern' : 'fireplace',
      floor: i % 5 === 0 ? 1 : 0,
    } as TileState);
  }
  const snap: GameSnapshot = { ...sim.snapshot(), tiles };
  const normal = collectLightSources(snap, undefined, { focusX: 0, focusZ: 0 });
  const low = collectLightSources(snap, undefined, { lowSpec: true, focusX: 0, focusZ: 0 });
  const high = collectLightSources(snap, undefined, { highSpec: true, focusX: 0, focusZ: 0 });
  assert.equal(normal.length, LIGHT_CAPACITY_NORMAL);
  assert.equal(low.length, LIGHT_CAPACITY_LOW_SPEC);
  assert.equal(high.length, LIGHT_CAPACITY_HIGH);
  for (const s of high) {
    assert.ok(s.intensity <= LIGHT_MAX_INTENSITY);
    assert.ok(s.radius > 0);
  }
  const day = sampleAmbient({ ...snap.clock, timeOfDay: 0.5, rainIntensity: 0, fogIntensity: 0 } as typeof snap.clock, 0);
  const night = sampleAmbient({ ...snap.clock, timeOfDay: 0.05, rainIntensity: 0, fogIntensity: 0 } as typeof snap.clock, 0);
  assert.ok(day.darkness < 0.05, 'noon must be neutral daylight');
  assert.ok(night.darkness > 0.5 && night.b > night.r, 'night must be deep-blue darkening');
  assert.equal(deterministicFlicker(7, 3.25), deterministicFlicker(7, 3.25));
  assert.ok(deterministicFlicker(7, 3.25) >= 0.86 && deterministicFlicker(7, 3.25) <= 1.12);
});

test('R7b sail mast stays fixed while only boom+cloth rotates', () => {
  const mastIdle = renderSailPartBuffer('mast', { phase: 'idle', frame: 0, toggle: true });
  const mastFurled = renderSailPartBuffer('mast', { phase: 'idle', frame: 1, toggle: false });
  assert.equal(
    pixelHash(mastIdle.data),
    pixelHash(mastFurled.data),
    'mast texture must be state-independent so it never moves when adjusting the sail'
  );
  assert.ok(countOpaque(mastIdle.data) > 100, 'mast sprite must be non-empty');

  const clothA = renderSailPartBuffer('cloth', { phase: 'idle', frame: 0, toggle: true });
  const clothB = renderSailPartBuffer('cloth', { phase: 'idle', frame: 1, toggle: true });
  const clothFurled = renderSailPartBuffer('cloth', { phase: 'idle', frame: 0, toggle: false });
  assert.notEqual(pixelHash(clothA.data), pixelHash(clothB.data), 'cloth bulge frame must animate');
  assert.notEqual(pixelHash(clothA.data), pixelHash(clothFurled.data), 'furled cloth must differ');
  assert.ok(countOpaque(clothA.data) > 100, 'cloth sprite must be non-empty');

  // Split rendering must yaw only the cloth plane around the mast's world Y axis.
  const worldSrc = fs.readFileSync(path.resolve('src/client/render/worldExtension.ts'), 'utf8');
  assert.ok(
    worldSrc.includes('cm.rotation.set(0, -sailAngle, 0)'),
    'cloth mesh must yaw around world Y by sail direction'
  );
  assert.equal(/cm\.rotateZ\(/.test(worldSrc), false, 'cloth must not spin in screen space (rotateZ)');
  assert.equal(/cm\.quaternion\.copy\(this\.camera/.test(worldSrc), false, 'cloth must not be camera-locked');
  assert.equal(
    /sm\.rotateZ\(-sailAngle\)/.test(worldSrc),
    false,
    'mast mesh must never be rotated by sail direction'
  );
});

test('R7 sail optimistic rotation: shortest wrap path, no rebound during partial acks, fold optimism', () => {
  const sim = new RaftSimulation('SAILO', 41, 'peaceful');
  sim.startGame();
  const p = sim.addPlayer('p1', '帆手', 0);
  const tile = Array.from(sim.tiles.values())[0];
  tile.station = 'sail';
  tile.stationToggle = true;
  tile.stationRotation = 0;
  const wc = tileToWorld(tile.gx, tile.gz);
  p.x = wc.x;
  p.z = wc.z;
  p.floor = 0;
  p.inWater = false;
  const key = tileKey(tile.gx, tile.gz, 0);
  const input = {
    mx: 0,
    mz: 0,
    aimX: wc.x + 1,
    aimZ: wc.z,
    hookHeld: false,
    diveHeld: false,
    blocked: false,
  };
  sim.step(0.05);
  let snap = sim.snapshot();
  let me = snap.players.find((pl) => pl.id === 'p1')!;
  const predictor = new LocalPlayerPredictor();
  predictor.stepAndReconcile(snap, me, input, 1 / 60, 1000);

  // Two rapid local E presses -> optimistic +90 deg immediately
  assert.equal(predictor.optimisticSailInteract(snap, me, 1000), true);
  assert.equal(predictor.optimisticSailInteract(snap, me, 1005), true);
  let display = predictor.applyInventoryPreview(snap, 'p1');
  let displayTile = display.tiles.find((t) => tileKey(t.gx, t.gz, t.floor) === key)!;
  assert.ok(Math.abs(shortestAngleDelta(2 * SAIL_STEP_RAD, displayTile.stationRotation)) < 1e-6);

  // Server acknowledges only one +45 step: local sail must NOT rebound to +45
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  sim.step(0.05);
  snap = sim.snapshot();
  me = snap.players.find((pl) => pl.id === 'p1')!;
  predictor.stepAndReconcile(snap, me, input, 1 / 60, 1100);
  display = predictor.applyInventoryPreview(snap, 'p1');
  displayTile = display.tiles.find((t) => tileKey(t.gx, t.gz, t.floor) === key)!;
  assert.ok(
    Math.abs(shortestAngleDelta(2 * SAIL_STEP_RAD, displayTile.stationRotation)) < 1e-6,
    'partial ack must not pull sail backward'
  );

  // Server acknowledges second step: optimistic override converges and clears
  sim.handleAction('p1', { type: 'action', action: 'interact' });
  sim.step(0.05);
  snap = sim.snapshot();
  me = snap.players.find((pl) => pl.id === 'p1')!;
  predictor.stepAndReconcile(snap, me, input, 1 / 60, 1200);
  display = predictor.applyInventoryPreview(snap, 'p1');
  displayTile = display.tiles.find((t) => tileKey(t.gx, t.gz, t.floor) === key)!;
  assert.ok(Math.abs(shortestAngleDelta(2 * SAIL_STEP_RAD, displayTile.stationRotation)) < 1e-6);
  assert.equal(predictor.hasDisplayOverrides(), false, 'optimistic sail override should converge cleanly');

  // Fold optimism is immediate too
  assert.equal(predictor.optimisticFoldSail(snap, me, 1300), true);
  display = predictor.applyInventoryPreview(snap, 'p1');
  displayTile = display.tiles.find((t) => tileKey(t.gx, t.gz, t.floor) === key)!;
  assert.equal(displayTile.stationToggle, false);

  // Shortest path across 315 -> 0 deg wrapper (never long-way backwards)
  const from = (315 * Math.PI) / 180;
  assert.ok(Math.abs(shortestAngleDelta(from, 0) - Math.PI / 4) < 1e-6);
  const next = dampAngleRad(from, 0, 0.016, 18);
  const step = shortestAngleDelta(normalizeAngleRad(from), next);
  assert.ok(step > 0 && step < Math.PI / 4, 'damped angle must travel shortest path toward 0 deg');
});

test('R4-D upright billboard compensation preserves height and puts character depth on its ground plane', () => {
  const pitch = -0.74;
  const q = new (class {
    x = Math.sin(pitch / 2);
    y = 0;
    z = 0;
    w = Math.cos(pitch / 2);
  })();
  const scaleY = uprightBillboardScaleY({ quaternion: q } as never);
  // cos(pitch) = 1 - 2*qx^2; scale must compensate that foreshortening.
  const expected = 1 / Math.abs(1 - 2 * q.x * q.x);
  assert.ok(Math.abs(scaleY - expected) < 1e-6, `scaleY mismatch: ${scaleY} vs ${expected}`);
  assert.ok(scaleY > 1.2 && scaleY < 1.8, `unexpected pitch compensation (${scaleY})`);
});

test('R4-E E-key station target picks aimed research table even when another station is nearby', () => {
  // Tile (0,0) center is (1,1); tile (1,0) center is (3,1); player at (2,1) is 1 unit from both.
  const tiles: InteractableStationTile[] = [
    { gx: 0, gz: 0, station: 'researchTable' },
    { gx: 1, gz: 0, station: 'grill' },
  ];
  // Both stations are inside the old 2.45 blanket block radius, but aiming at research table must win.
  const aimedAtResearch = pickInteractableStation(tiles, 2, 1, Math.PI, STATION_INTERACT_RANGE);
  assert.equal(aimedAtResearch?.station, 'researchTable');
  const aimedAtGrill = pickInteractableStation(tiles, 2, 1, 0, STATION_INTERACT_RANGE);
  assert.equal(aimedAtGrill?.station, 'grill');
});

test('R4-F E-key station target ignores wall station tiles and out-of-range stations', () => {
  const tiles: InteractableStationTile[] = [
    { gx: 0, gz: 0, station: 'wallWood' },
    { gx: 4, gz: 0, station: 'researchTable' },
  ];
  assert.equal(pickInteractableStation(tiles, 1, 1, 0, STATION_INTERACT_RANGE), null);
  const nearWallOnly: InteractableStationTile[] = [{ gx: 0, gz: 0, station: 'wallDoor' }];
  assert.equal(pickInteractableStation(nearWallOnly, 1, 1, 0, STATION_INTERACT_RANGE), null);
});
