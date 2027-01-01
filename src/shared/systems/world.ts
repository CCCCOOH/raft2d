import { DAY_LENGTH_SECONDS } from '../constants.js';
import { BIOMES, STORY_CHAPTERS, WEATHER_CONFIG } from '../data/index.js';
import { getTradingPostOffset } from './collision.js';
import { createSupplyCrateSlots, type IslandCrateFlavor } from './diving.js';
import type {
  BiomeId,
  DayPhase,
  IslandEntity,
  IslandPoiKind,
  WeatherKind,
  WorldClockState,
  WorldNode,
} from '../types.js';

export function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createInitialClock(): WorldClockState {
  return {
    day: 1,
    timeOfDay: 0.36, // bright morning
    phase: 'day',
    weather: 'clear',
    weatherTimer: 65,
    rainIntensity: 0,
    fogIntensity: 0,
  };
}

export function getDayPhase(timeOfDay: number): DayPhase {
  if (timeOfDay < 0.2 || timeOfDay >= 0.84) return 'night';
  if (timeOfDay < 0.3) return 'dawn';
  if (timeOfDay < 0.72) return 'day';
  return 'dusk';
}

export function stepWorldClock(clock: WorldClockState, dt: number): void {
  clock.timeOfDay += dt / DAY_LENGTH_SECONDS;
  if (clock.timeOfDay >= 1) {
    clock.timeOfDay -= 1;
    clock.day += 1;
  }
  clock.phase = getDayPhase(clock.timeOfDay);

  clock.weatherTimer -= dt;
  if (clock.weatherTimer <= 0) {
    clock.weatherTimer = 55 + Math.random() * 65;
    const roll = Math.random();
    let acc = 0;
    let picked: WeatherKind = 'clear';
    for (const k of ['clear', 'windy', 'rain', 'fog'] as WeatherKind[]) {
      acc += WEATHER_CONFIG[k].weight;
      if (roll <= acc) {
        picked = k;
        break;
      }
    }
    clock.weather = picked;
  }

  const wCfg = WEATHER_CONFIG[clock.weather];
  clock.rainIntensity += (wCfg.rainRate - clock.rainIntensity) * Math.min(1, dt * 0.9);
  clock.fogIntensity += (wCfg.fogTarget - clock.fogIntensity) * Math.min(1, dt * 0.6);
}

let nextNodeId = 1;
function makeNode(
  kind: WorldNode['kind'],
  localX: number,
  localZ: number,
  submerged = false,
  hp = 3,
  meta?: string,
  idOverride?: number,
  crateFlavor: IslandCrateFlavor = 'standard'
): WorldNode {
  const node: WorldNode = {
    id: idOverride ?? nextNodeId++,
    kind,
    localX: Math.round(localX * 100) / 100,
    localZ: Math.round(localZ * 100) / 100,
    submerged,
    hp,
    maxHp: hp,
    harvested: false,
    meta,
  };
  if (kind === 'crate') node.containerSlots = createSupplyCrateSlots(crateFlavor);
  return node;
}

export function createStoryIslands(): IslandEntity[] {
  return STORY_CHAPTERS.map((ch) => {
    const rng = createRng(10000 + ch.chapter * 977);
    const nodes: WorldNode[] = [];
    const idBase = (ch.chapter + 1) * 1000;
    let localSeq = 0;
    const storyNode = (
      kind: WorldNode['kind'],
      localX: number,
      localZ: number,
      submerged = false,
      hp = 3,
      meta?: string
    ): WorldNode => makeNode(kind, localX, localZ, submerged, hp, meta, idBase + localSeq++);

    // Core story console & blueprint loot
    nodes.push(storyNode('storyConsole', 0, -2, false, 1, ch.id));
    nodes.push(storyNode('storyLoot', 3, -1, false, 1, ch.id));

    // Chapter-specific interactive puzzle nodes
    if (ch.id === 'balboa') {
      nodes.push(storyNode('vineBarrier', -4, 3, false, 3));
      nodes.push(storyNode('vineBarrier', 4, 3, false, 3));
      nodes.push(storyNode('relayStation', -8, -5, false, 1, '1'));
      nodes.push(storyNode('relayStation', 8, -5, false, 1, '2'));
      nodes.push(storyNode('relayStation', 0, 8, false, 1, '3'));
      nodes.push(storyNode('beeSwarm', -5, -2, false, 1));
      nodes.push(storyNode('mushroom', -6, 5, false, 1));
      nodes.push(storyNode('mushroom', 6, 6, false, 1));
      nodes.push(storyNode('campfire', -9, 2, false, 1));
    } else if (ch.id === 'caravanTown') {
      nodes.push(storyNode('waterPump', -6, 0, false, 1, '1'));
      nodes.push(storyNode('waterPump', 6, 0, false, 1, '2'));
      nodes.push(storyNode('waterPump', 0, 7, false, 1, '3'));
      nodes.push(storyNode('giantClam', -3, 12, true, 2));
      nodes.push(storyNode('campfire', -8, 6, false, 1));
    } else if (ch.id === 'tangaroa') {
      nodes.push(storyNode('generator', -6, -4, false, 1, '1'));
      nodes.push(storyNode('generator', 6, -4, false, 1, '2'));
      nodes.push(storyNode('bananaTree', -9, 5, false, 4));
      nodes.push(storyNode('strawberry', 7, 5, false, 1));
    } else if (ch.id === 'varunaPoint') {
      nodes.push(storyNode('pillarTarget', -7, -6, true, 4, 'pillar'));
      nodes.push(storyNode('pillarTarget', 7, -6, true, 4, 'pillar'));
      nodes.push(storyNode('pillarTarget', 0, 7, true, 4, 'pillar'));
      nodes.push(storyNode('metalOre', -5, 11, true, 3));
      nodes.push(storyNode('titaniumNode', 6, 12, true, 2));
      nodes.push(storyNode('seaweed', 5, 10, true, 2));
    } else if (ch.id === 'temperance') {
      nodes.push(storyNode('campfire', -7, 6, false, 1));
      nodes.push(storyNode('caveEntrance', 8, 5, false, 3, 'arctic'));
      nodes.push(storyNode('titaniumNode', -12, 16, true, 3));
    } else if (ch.id === 'utopia') {
      nodes.push(storyNode('bridgeGear', -8, 2, false, 1, '1'));
      nodes.push(storyNode('bridgeGear', 8, 2, false, 1, '2'));
      nodes.push(storyNode('strawberry', -5, 8, false, 1));
      nodes.push(storyNode('chili', 5, 8, false, 1));
    }

    // Surrounding resource flora + coastal driftwood + seabed diving ring
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rng() * 0.35;
      const r = ch.radius * (0.52 + rng() * 0.32);
      const treeKind: WorldNode['kind'] = ch.id === 'balboa' || ch.id === 'temperance' ? 'pine' : 'palm';
      nodes.push(storyNode(treeKind, Math.cos(a) * r, Math.sin(a) * r, false, 4));
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.5 + rng() * 0.3;
      const r = ch.radius * (0.42 + rng() * 0.34);
      nodes.push(storyNode('crate', Math.cos(a) * r, Math.sin(a) * r, false, 1));
    }
    nodes.push(storyNode('driftwoodPile', ch.radius * 0.78, ch.radius * 0.25, false, 1));
    const reefTypes: WorldNode['kind'][] = [
      'sand',
      'clay',
      'stone',
      'scrap',
      'metalOre',
      'copperOre',
      'seaweed',
      'giantClam',
      'coral',
    ];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rng() * 0.25;
      const r = ch.radius + 3 + rng() * 5.2;
      const rk =
        ch.chapter >= 5 && i % 5 === 0
          ? 'titaniumNode'
          : reefTypes[i % reefTypes.length];
      nodes.push(storyNode(rk, Math.cos(a) * r, Math.sin(a) * r, true, 2));
    }

    return {
      id: `story_${ch.id}`,
      name: ch.name,
      biome: 'story',
      storyId: ch.id,
      poiKind: 'outpost',
      wx: ch.wx,
      wz: ch.wz,
      radius: ch.radius,
      seed: 10000 + ch.chapter * 977,
      hasTradingPost: ch.chapter >= 1,
      nodes,
      puzzleProgress: 0,
      completed: false,
      bossSpawned: false,
      visited: false,
    };
  });
}

export function generateProceduralIsland(
  seed: number,
  chunkX: number,
  chunkZ: number
): IslandEntity | null {
  const hash = Math.abs(Math.sin(chunkX * 127.1 + chunkZ * 311.7 + seed * 0.13) * 43758.5453);
  const frac = hash - Math.floor(hash);
  // Sparse spacing so ocean still feels vast and serene
  if (frac < 0.42) return null;
  // Don't spawn right on top of starter (0,0)
  if (Math.abs(chunkX) === 0 && Math.abs(chunkZ) === 0) return null;

  const rng = createRng(Math.floor(frac * 1_000_000) + chunkX * 73856093 + chunkZ * 19349663);
  const wx = chunkX * 130 + (rng() - 0.5) * 46;
  const wz = chunkZ * 130 + (rng() - 0.5) * 46;

  // Avoid overlapping story islands
  for (const ch of STORY_CHAPTERS) {
    if (Math.hypot(wx - ch.wx, wz - ch.wz) < ch.radius + 45) return null;
  }

  // Abandoned sinking raft variant (~14%)
  if (frac > 0.86) {
    const raftSeed = Math.floor(rng() * 1e6);
    return {
      id: `raft_${chunkX}_${chunkZ}`,
      name: '废弃木筏',
      biome: 'ocean',
      wx,
      wz,
      radius: 5.5,
      seed: raftSeed,
      hasTradingPost: false,
      sinking: false,
      sinkProgress: 0,
      nodes: [
        makeNode('crate', -1.8, -1.2, false, 1, undefined, raftSeed * 100 + 1, 'standard'),
        makeNode('crate', 1.9, 1.1, false, 1, undefined, raftSeed * 100 + 2, 'standard'),
        makeNode('scrap', 0.2, -1.6, false, 2, undefined, raftSeed * 100 + 3),
        makeNode('driftwoodPile', -0.4, 2.0, false, 1, undefined, raftSeed * 100 + 4),
      ],
      puzzleProgress: 0,
      completed: false,
      bossSpawned: false,
      visited: false,
    };
  }

  let biome: BiomeId = 'tropicalSmall';
  if (wz < -420) biome = 'arctic';
  else if (rng() > 0.72) biome = 'evergreen';
  else if (rng() > 0.45) biome = 'tropicalLarge';

  const def = BIOMES[biome];
  const radius = def.minRadius + rng() * (def.maxRadius - def.minRadius);
  const islSeed = Math.floor(rng() * 1e6);
  const isShipwreck = (biome === 'tropicalSmall' || biome === 'tropicalLarge') && rng() < 0.16;

  let poiKind: IslandPoiKind = 'cairn';
  if (isShipwreck) poiKind = 'shipwreck';
  else if (biome === 'arctic') poiKind = rng() < 0.6 ? 'glacierCave' : 'campsite';
  else if (biome === 'evergreen') {
    const r = rng();
    poiKind = r < 0.38 ? 'campsite' : r < 0.72 ? 'ruins' : 'outpost';
  } else if (biome === 'tropicalLarge') {
    const r = rng();
    poiKind = r < 0.45 ? 'campsite' : r < 0.75 ? 'outpost' : 'ruins';
  }

  const nodes: WorldNode[] = [];
  const occupied: Array<{ x: number; z: number; r: number }> = [
    // Reserve central landmark area
    { x: 0, z: -radius * 0.12, r: 2.3 },
  ];
  if (def.hasTradingPost) {
    const tp = getTradingPostOffset({ radius, seed: islSeed });
    occupied.push({ x: tp.localX, z: tp.localZ, r: 2.6 });
  }

  const detNode = (
    kind: WorldNode['kind'],
    localX: number,
    localZ: number,
    submerged = false,
    hp = 3,
    meta?: string,
    crateFlavor: IslandCrateFlavor = 'standard'
  ): WorldNode =>
    makeNode(kind, localX, localZ, submerged, hp, meta, islSeed * 100 + nodes.length + 1, crateFlavor);

  const tryPlace = (
    minFrac: number,
    maxFrac: number,
    clearance: number,
    preferAngle?: number,
    angleSpread = Math.PI * 2
  ): { x: number; z: number } | null => {
    for (let attempt = 0; attempt < 20; attempt++) {
      const a =
        preferAngle !== undefined
          ? preferAngle + (rng() - 0.5) * angleSpread
          : rng() * Math.PI * 2;
      const r = (minFrac + rng() * (maxFrac - minFrac)) * radius;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      let ok = true;
      for (let i = 0; i < occupied.length; i++) {
        const o = occupied[i];
        const minD = o.r + clearance;
        if ((x - o.x) * (x - o.x) + (z - o.z) * (z - o.z) < minD * minD) {
          ok = false;
          break;
        }
      }
      if (ok) {
        occupied.push({ x, z, r: clearance });
        return { x, z };
      }
    }
    return null;
  };

  // Zone 1: Island POIs (Multi-stage Cave alcove, Survivor Campsite + Crate, Shipwreck salvage)
  if (def.hasCave) {
    const cavePos = tryPlace(0.38, 0.52, 1.8, Math.PI * 0.28, 1.1);
    if (cavePos) {
      nodes.push(detNode('caveEntrance', cavePos.x, cavePos.z, false, 3, biome === 'arctic' ? 'arctic' : biome));
    }
  }

  if (isShipwreck) {
    const c1 = tryPlace(0.45, 0.72, 1.5, Math.PI * 0.75, 1.2);
    if (c1) nodes.push(detNode('crate', c1.x, c1.z, false, 1, 'shipwreck', 'shipwreck'));
    const c2 = tryPlace(0.55, 0.78, 1.4, -Math.PI * 0.65, 1.4);
    if (c2) nodes.push(detNode('crate', c2.x, c2.z, false, 1, undefined, 'standard'));
    const fire = tryPlace(0.32, 0.56, 1.5, Math.PI * 0.62, 1.0);
    if (fire) nodes.push(detNode('campfire', fire.x, fire.z, false, 1));
  } else if (biome === 'tropicalLarge' || biome === 'evergreen' || biome === 'arctic') {
    // Abandoned survivor campsite: warm campfire + crate + occasional mushrooms nearby
    const campAng = ((islSeed * 1.7) % (Math.PI * 2)) + Math.PI;
    const firePos = tryPlace(0.44, 0.64, 1.5, campAng, 0.8);
    if (firePos) {
      nodes.push(detNode('campfire', firePos.x, firePos.z, false, 1));
      const crateFlavor: IslandCrateFlavor = biome === 'arctic' ? 'arctic' : 'campsite';
      const cx = firePos.x + Math.cos(campAng + 0.9) * 2.1;
      const cz = firePos.z + Math.sin(campAng + 0.9) * 2.1;
      if (Math.hypot(cx, cz) < radius * 0.82) {
        occupied.push({ x: cx, z: cz, r: 1.2 });
        nodes.push(detNode('crate', cx, cz, false, 1, crateFlavor, crateFlavor));
      }
    }
    const extraCrate = tryPlace(0.52, 0.78, 1.3);
    if (extraCrate) nodes.push(detNode('crate', extraCrate.x, extraCrate.z, false, 1, undefined, 'standard'));
  } else {
    // Small tropical island always gets 1 washed-up supply crate on the beach!
    const beachCrate = tryPlace(0.55, 0.78, 1.3);
    if (beachCrate) nodes.push(detNode('crate', beachCrate.x, beachCrate.z, false, 1, undefined, 'standard'));
  }

  // Zone 2: Trees spaced naturally across mid-forest & summit rim
  const treeCount = biome === 'tropicalSmall' ? 6 : biome === 'arctic' ? 8 : 11;
  for (let i = 0; i < treeCount; i++) {
    const pos = tryPlace(0.32, 0.74, 1.55);
    if (!pos) continue;
    const tk = def.trees[Math.floor(rng() * def.trees.length)];
    nodes.push(detNode(tk, pos.x, pos.z, false, 4));
  }

  // Zone 3: Wild crops (ensuring biome signature foods spawn cleanly)
  const cropCount = biome === 'tropicalSmall' ? 5 : 8;
  for (let i = 0; i < cropCount; i++) {
    const ck = def.crops[i < def.crops.length ? i : Math.floor(rng() * def.crops.length)];
    const minF = ck === 'mushroom' ? 0.24 : 0.36;
    const maxF = ck === 'mushroom' ? 0.56 : 0.76;
    const pos = tryPlace(minF, maxF, 1.05);
    if (!pos) continue;
    nodes.push(detNode(ck, pos.x, pos.z, false, 1));
  }

  // Wildflowers clustered naturally
  const flowerCount = biome === 'tropicalSmall' ? 4 : 6;
  for (let i = 0; i < flowerCount; i++) {
    const pos = tryPlace(0.28, 0.78, 0.9);
    if (!pos) continue;
    const fk = def.flowers[Math.floor(rng() * def.flowers.length)];
    nodes.push(detNode(fk, pos.x, pos.z, false, 1));
  }

  // Zone 4: Coastal beachcombing driftwood piles, dirt mounds, buried treasures & bee swarms
  const driftCount = isShipwreck || biome !== 'tropicalSmall' ? 2 : 1;
  for (let i = 0; i < driftCount; i++) {
    const dp = tryPlace(0.74, 0.88, 1.2);
    if (dp) nodes.push(detNode('driftwoodPile', dp.x, dp.z, false, 1));
  }

  const dirtPos = tryPlace(0.35, 0.76, 1.1);
  if (dirtPos) nodes.push(detNode('dirt', dirtPos.x, dirtPos.z, false, 1));

  const treasureCount = biome === 'tropicalSmall' && !isShipwreck ? 1 : 2;
  for (let i = 0; i < treasureCount; i++) {
    const tp = tryPlace(0.34, 0.82, 1.3);
    if (tp) nodes.push(detNode('treasure', tp.x, tp.z, false, 2));
  }

  if (def.hasBees) {
    const bp = tryPlace(0.32, 0.68, 1.2);
    if (bp) nodes.push(detNode('beeSwarm', bp.x, bp.z, false, 1));
  }

  // Zone 5: Underwater shallow lagoon & outer coral reef diving ring
  const reefKinds: WorldNode['kind'][] = isShipwreck
    ? ['scrap', 'metalOre', 'copperOre', 'sand', 'clay', 'stone', 'seaweed', 'giantClam', 'coral']
    : biome === 'arctic'
      ? ['metalOre', 'copperOre', 'titaniumNode', 'stone', 'sand', 'clay', 'scrap', 'seaweed', 'coral']
      : ['sand', 'clay', 'stone', 'scrap', 'metalOre', 'copperOre', 'seaweed', 'giantClam', 'coral'];
  const reefCount = biome === 'tropicalSmall' ? 10 : 16;
  for (let i = 0; i < reefCount; i++) {
    const a = (i / reefCount) * Math.PI * 2 + rng() * 0.3;
    const r = radius + 2.3 + rng() * 5.6;
    const rk = reefKinds[i < reefKinds.length ? i : Math.floor(rng() * reefKinds.length)];
    const hp = rk === 'titaniumNode' ? 3 : 2;
    nodes.push(detNode(rk, Math.cos(a) * r, Math.sin(a) * r, true, hp));
  }

  return {
    id: `isl_${chunkX}_${chunkZ}`,
    name: isShipwreck ? '沉船暗礁岛' : def.name,
    biome,
    poiKind,
    wx,
    wz,
    radius,
    seed: islSeed,
    hasTradingPost: def.hasTradingPost,
    nodes,
    puzzleProgress: 0,
    completed: false,
    bossSpawned: false,
    visited: false,
  };
}
