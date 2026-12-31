import { DAY_LENGTH_SECONDS } from '../constants.js';
import { BIOMES, STORY_CHAPTERS, WEATHER_CONFIG } from '../data/index.js';
import { createSupplyCrateSlots } from './diving.js';
import type {
  BiomeId,
  DayPhase,
  IslandEntity,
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
  idOverride?: number
): WorldNode {
  const node: WorldNode = {
    id: idOverride ?? nextNodeId++,
    kind,
    localX,
    localZ,
    submerged,
    hp,
    maxHp: hp,
    harvested: false,
    meta,
  };
  if (kind === 'crate') node.containerSlots = createSupplyCrateSlots();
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
    } else if (ch.id === 'caravanTown') {
      nodes.push(storyNode('waterPump', -6, 0, false, 1, '1'));
      nodes.push(storyNode('waterPump', 6, 0, false, 1, '2'));
      nodes.push(storyNode('waterPump', 0, 7, false, 1, '3'));
      nodes.push(storyNode('giantClam', -3, 12, true, 2));
    } else if (ch.id === 'tangaroa') {
      nodes.push(storyNode('generator', -6, -4, false, 1, '1'));
      nodes.push(storyNode('generator', 6, -4, false, 1, '2'));
    } else if (ch.id === 'varunaPoint') {
      nodes.push(storyNode('pillarTarget', -7, -6, true, 4, 'pillar'));
      nodes.push(storyNode('pillarTarget', 7, -6, true, 4, 'pillar'));
      nodes.push(storyNode('pillarTarget', 0, 7, true, 4, 'pillar'));
      nodes.push(storyNode('metalOre', -5, 11, true, 3));
      nodes.push(storyNode('seaweed', 5, 10, true, 2));
    } else if (ch.id === 'utopia') {
      nodes.push(storyNode('bridgeGear', -8, 2, false, 1, '1'));
      nodes.push(storyNode('bridgeGear', 8, 2, false, 1, '2'));
    }

    // Surrounding resource flora + seabed diving ring
    for (let i = 0; i < 6; i++) {
      const a = rng() * Math.PI * 2;
      const r = ch.radius * (0.45 + rng() * 0.4);
      const treeKind: WorldNode['kind'] = ch.id === 'balboa' || ch.id === 'temperance' ? 'pine' : 'palm';
      nodes.push(storyNode(treeKind, Math.cos(a) * r, Math.sin(a) * r, false, 4));
    }
    for (let i = 0; i < 4; i++) {
      const a = rng() * Math.PI * 2;
      const r = ch.radius * (0.35 + rng() * 0.45);
      nodes.push(storyNode('crate', Math.cos(a) * r, Math.sin(a) * r, false, 1));
    }
    const reefTypes: WorldNode['kind'][] = ['sand', 'clay', 'stone', 'scrap', 'metalOre', 'copperOre', 'seaweed', 'giantClam'];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + rng() * 0.3;
      const r = ch.radius + 3 + rng() * 5;
      nodes.push(storyNode(reefTypes[i % reefTypes.length], Math.cos(a) * r, Math.sin(a) * r, true, 2));
    }

    return {
      id: `story_${ch.id}`,
      name: ch.name,
      biome: 'story',
      storyId: ch.id,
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

  // Abandoned raft variant (~14%)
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
        makeNode('crate', -1.8, -1.2, false, 1, undefined, raftSeed * 100 + 1),
        makeNode('crate', 1.9, 1.1, false, 1, undefined, raftSeed * 100 + 2),
        makeNode('scrap', 0.2, -1.6, false, 2, undefined, raftSeed * 100 + 3),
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
  const nodes: WorldNode[] = [];

  const islSeed = Math.floor(rng() * 1e6);
  const detNode = (
    kind: WorldNode['kind'],
    localX: number,
    localZ: number,
    submerged = false,
    hp = 3,
    meta?: string
  ): WorldNode => makeNode(kind, localX, localZ, submerged, hp, meta, islSeed * 100 + nodes.length + 1);

  // Trees
  const treeCount = biome === 'tropicalSmall' ? 5 : 10;
  for (let i = 0; i < treeCount; i++) {
    const a = rng() * Math.PI * 2;
    const r = rng() * radius * 0.75;
    const tk = def.trees[Math.floor(rng() * def.trees.length)];
    nodes.push(detNode(tk, Math.cos(a) * r, Math.sin(a) * r, false, 4));
  }

  // Crops & Flowers
  for (let i = 0; i < 6; i++) {
    const a = rng() * Math.PI * 2;
    const r = rng() * radius * 0.7;
    const ck = def.crops[Math.floor(rng() * def.crops.length)];
    nodes.push(detNode(ck, Math.cos(a) * r, Math.sin(a) * r, false, 1));
  }
  for (let i = 0; i < 5; i++) {
    const a = rng() * Math.PI * 2;
    const r = rng() * radius * 0.78;
    const fk = def.flowers[Math.floor(rng() * def.flowers.length)];
    nodes.push(detNode(fk, Math.cos(a) * r, Math.sin(a) * r, false, 1));
  }

  // Dirt mounds & buried treasure for metal detector + shovel
  nodes.push(detNode('dirt', (rng() - 0.5) * radius, (rng() - 0.5) * radius, false, 1));
  nodes.push(detNode('treasure', (rng() - 0.5) * radius * 0.8, (rng() - 0.5) * radius * 0.8, false, 2));
  if (def.hasBees) {
    nodes.push(detNode('beeSwarm', (rng() - 0.5) * radius * 0.7, (rng() - 0.5) * radius * 0.7, false, 1));
  }

  // Underwater diving reef ring
  const reefKinds: WorldNode['kind'][] = [
    'sand',
    'clay',
    'stone',
    'scrap',
    'metalOre',
    'copperOre',
    'seaweed',
    'giantClam',
  ];
  const reefCount = biome === 'tropicalSmall' ? 8 : 14;
  for (let i = 0; i < reefCount; i++) {
    const a = (i / reefCount) * Math.PI * 2 + rng() * 0.35;
    const r = radius + 2.4 + rng() * 5.2;
    const rk = reefKinds[Math.floor(rng() * reefKinds.length)];
    nodes.push(detNode(rk, Math.cos(a) * r, Math.sin(a) * r, true, 2));
  }

  return {
    id: `isl_${chunkX}_${chunkZ}`,
    name: def.name,
    biome,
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
