import type { EnemyKind, ItemId, LivestockKind } from '../types.js';

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  hp: number;
  damage: number;
  speed: number;
  aggroRange: number;
  attackRange: number;
  attackCooldown: number;
  submerged?: boolean;
  isBoss?: boolean;
  loot: Array<{ itemId: ItemId; qty: number; chance: number }>;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  shark: {
    kind: 'shark',
    name: '鲨鱼',
    hp: 150,
    damage: 30,
    speed: 5.2,
    aggroRange: 18,
    attackRange: 1.6,
    attackCooldown: 2.2,
    submerged: true,
    loot: [
      { itemId: 'rawMeat', qty: 3, chance: 1 },
      { itemId: 'sharkHead', qty: 1, chance: 0.55 },
    ],
  },
  puffer: {
    kind: 'puffer',
    name: '河豚',
    hp: 35,
    damage: 25,
    speed: 2.6,
    aggroRange: 10,
    attackRange: 2.1,
    attackCooldown: 3.0,
    submerged: true,
    loot: [
      { itemId: 'explosiveGoo', qty: 2, chance: 1 },
      { itemId: 'rawPuffer', qty: 1, chance: 1 },
      { itemId: 'pufferHead', qty: 1, chance: 0.4 },
    ],
  },
  anglerfish: {
    kind: 'anglerfish',
    name: '安康鱼',
    hp: 75,
    damage: 20,
    speed: 3.4,
    aggroRange: 11,
    attackRange: 1.7,
    attackCooldown: 1.8,
    submerged: true,
    loot: [
      { itemId: 'rawMeat', qty: 2, chance: 1 },
      { itemId: 'explosiveGoo', qty: 1, chance: 0.5 },
    ],
  },
  rhinoShark: {
    kind: 'rhinoShark',
    name: '犀牛鲨 Boss',
    hp: 450,
    damage: 30,
    speed: 6.2,
    aggroRange: 24,
    attackRange: 2.5,
    attackCooldown: 2.6,
    submerged: true,
    isBoss: true,
    loot: [
      { itemId: 'rawMeat', qty: 8, chance: 1 },
      { itemId: 'sharkHead', qty: 2, chance: 1 },
      { itemId: 'titaniumOre', qty: 4, chance: 1 },
    ],
  },
  seagull: {
    kind: 'seagull',
    name: '海鸥',
    hp: 5,
    damage: 0,
    speed: 4.0,
    aggroRange: 14,
    attackRange: 1.2,
    attackCooldown: 3.0,
    loot: [
      { itemId: 'rawDrumstick', qty: 1, chance: 1 },
      { itemId: 'feather', qty: 2, chance: 1 },
    ],
  },
  screecher: {
    kind: 'screecher',
    name: '投石巨鸟',
    hp: 90,
    damage: 20,
    speed: 4.4,
    aggroRange: 18,
    attackRange: 12,
    attackCooldown: 4.2,
    loot: [
      { itemId: 'rawDrumstick', qty: 2, chance: 1 },
      { itemId: 'feather', qty: 4, chance: 1 },
    ],
  },
  warthog: {
    kind: 'warthog',
    name: '疣猪',
    hp: 90,
    damage: 25,
    speed: 4.6,
    aggroRange: 12,
    attackRange: 1.8,
    attackCooldown: 2.5,
    loot: [
      { itemId: 'rawMeat', qty: 2, chance: 1 },
      { itemId: 'leather', qty: 2, chance: 1 },
      { itemId: 'boarHead', qty: 1, chance: 0.45 },
    ],
  },
  mudhog: {
    kind: 'mudhog',
    name: '泥猪',
    hp: 110,
    damage: 28,
    speed: 4.8,
    aggroRange: 12,
    attackRange: 1.9,
    attackCooldown: 2.4,
    loot: [
      { itemId: 'rawMeat', qty: 3, chance: 1 },
      { itemId: 'leather', qty: 3, chance: 1 },
      { itemId: 'boarHead', qty: 1, chance: 0.6 },
    ],
  },
  lurker: {
    kind: 'lurker',
    name: '潜伏者',
    hp: 50,
    damage: 15,
    speed: 3.8,
    aggroRange: 9,
    attackRange: 1.6,
    attackCooldown: 1.6,
    loot: [
      { itemId: 'rawMeat', qty: 1, chance: 1 },
      { itemId: 'mechanicalPart', qty: 1, chance: 0.4 },
    ],
  },
  bear: {
    kind: 'bear',
    name: '棕熊',
    hp: 100,
    damage: 25,
    speed: 4.1,
    aggroRange: 13,
    attackRange: 2.1,
    attackCooldown: 2.0,
    loot: [
      { itemId: 'rawMeat', qty: 4, chance: 1 },
      { itemId: 'leather', qty: 3, chance: 1 },
      { itemId: 'bearHead', qty: 1, chance: 0.5 },
    ],
  },
  mamaBear: {
    kind: 'mamaBear',
    name: '母熊',
    hp: 750,
    damage: 35,
    speed: 3.8,
    aggroRange: 14,
    attackRange: 2.4,
    attackCooldown: 2.1,
    isBoss: true,
    loot: [
      { itemId: 'rawMeat', qty: 6, chance: 1 },
      { itemId: 'leather', qty: 5, chance: 1 },
      { itemId: 'bearHead', qty: 1, chance: 1 },
    ],
  },
  butlerBot: {
    kind: 'butlerBot',
    name: '管家机器人',
    hp: 100,
    damage: 20,
    speed: 3.5,
    aggroRange: 11,
    attackRange: 1.8,
    attackCooldown: 1.7,
    loot: [
      { itemId: 'scrap', qty: 3, chance: 1 },
      { itemId: 'circuit', qty: 1, chance: 0.6 },
      { itemId: 'vendingToken', qty: 1, chance: 0.5 },
    ],
  },
  polarBear: {
    kind: 'polarBear',
    name: '北极熊',
    hp: 100,
    damage: 28,
    speed: 4.3,
    aggroRange: 14,
    attackRange: 2.2,
    attackCooldown: 2.0,
    loot: [
      { itemId: 'rawMeat', qty: 5, chance: 1 },
      { itemId: 'leather', qty: 4, chance: 1 },
      { itemId: 'bearHead', qty: 1, chance: 0.7 },
    ],
  },
  hyena: {
    kind: 'hyena',
    name: '鬣狗',
    hp: 100,
    damage: 22,
    speed: 5.0,
    aggroRange: 15,
    attackRange: 1.9,
    attackCooldown: 1.6,
    loot: [
      { itemId: 'rawMeat', qty: 2, chance: 1 },
      { itemId: 'leather', qty: 2, chance: 1 },
      { itemId: 'hyenaHead', qty: 1, chance: 0.4 },
    ],
  },
  alphaHyena: {
    kind: 'alphaHyena',
    name: '阿尔法鬣狗 Boss',
    hp: 450,
    damage: 32,
    speed: 5.2,
    aggroRange: 20,
    attackRange: 2.4,
    attackCooldown: 1.8,
    isBoss: true,
    loot: [
      { itemId: 'rawMeat', qty: 6, chance: 1 },
      { itemId: 'hyenaHead', qty: 2, chance: 1 },
      { itemId: 'titaniumIngot', qty: 4, chance: 1 },
    ],
  },
  olof: {
    kind: 'olof',
    name: '奥洛夫 Boss',
    hp: 350,
    damage: 25,
    speed: 3.4,
    aggroRange: 18,
    attackRange: 10,
    attackCooldown: 2.5,
    isBoss: true,
    loot: [
      { itemId: 'titaniumIngot', qty: 5, chance: 1 },
      { itemId: 'tradeCoin', qty: 12, chance: 1 },
    ],
  },
};

export interface LivestockDef {
  kind: LivestockKind;
  name: string;
  produceItem: ItemId;
  harvestTool: ItemId | null;
  produceSeconds: number;
  hungerDrainPerSec: number;
}

export const LIVESTOCK: Record<LivestockKind, LivestockDef> = {
  llama: {
    kind: 'llama',
    name: '羊驼',
    produceItem: 'wool',
    harvestTool: 'shears',
    produceSeconds: 55,
    hungerDrainPerSec: 0.8,
  },
  goat: {
    kind: 'goat',
    name: '山羊',
    produceItem: 'milk',
    harvestTool: 'bucketEmpty',
    produceSeconds: 50,
    hungerDrainPerSec: 0.85,
  },
  clucker: {
    kind: 'clucker',
    name: '咕咕鸡',
    produceItem: 'egg',
    harvestTool: null,
    produceSeconds: 40,
    hungerDrainPerSec: 0.7,
  },
};
