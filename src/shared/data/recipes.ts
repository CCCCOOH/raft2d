import type {
  BlueprintId,
  CookingRecipeId,
  ItemId,
  ResearchMaterial,
  ResourceCost,
  SmelterRecipeId,
  StationKind,
} from '../types.js';

export const BUILD_COSTS: Record<
  'foundation_build' | 'foundation_triangle' | 'foundation_armor' | 'foundation_elevated' | 'foundation_repair' | StationKind,
  ResourceCost
> = {
  foundation_build: { wood: 2, plastic: 2 },
  foundation_triangle: { wood: 1, plastic: 1 },
  foundation_armor: { metalIngot: 1, nail: 2 },
  foundation_elevated: { wood: 2, nail: 1 },
  foundation_repair: { wood: 1 },
  // Core
  grill: { wood: 2, leaf: 2 },
  purifier: { wood: 2, plastic: 4, leaf: 2 },
  storageSmall: { wood: 6, plastic: 4 },
  storageMedium: { wood: 10, plastic: 6, hinge: 1 },
  locker: { wood: 12, scrap: 4, hinge: 2, nail: 4 },
  researchTable: { wood: 10, plastic: 6, scrap: 2 },
  net: { wood: 6, plastic: 4, rope: 4, nail: 2 },
  netAdv: { wood: 8, plastic: 6, rope: 6, metalIngot: 2, nail: 4 },
  smelter: { brick: 4, scrap: 2, wood: 6, nail: 2 },
  grillAdv: { wood: 6, metalIngot: 2, scrap: 2, nail: 2 },
  purifierAdv: { wood: 6, glass: 2, metalIngot: 2, plastic: 4 },
  sign: { wood: 3, nail: 1 },
  lantern: { wood: 2, glass: 1, scrap: 1 },
  fireplace: { stone: 6, wood: 4, scrap: 2 },
  bedSimple: { wood: 8, leaf: 6, rope: 4 },
  hammock: { wood: 6, leaf: 8, rope: 6, wool: 2 },
  paintMill: { wood: 6, plastic: 4, rope: 4, scrap: 2 },
  // Nav
  streamer: { leaf: 2, wood: 2, rope: 1 },
  sail: { wood: 8, leaf: 12, rope: 4 },
  anchorThrow: { stone: 4, rope: 4, wood: 2 },
  anchorStationary: { wood: 6, metalIngot: 4, rope: 6, hinge: 1 },
  anchorAdv: { titaniumIngot: 2, metalIngot: 4, circuit: 1, bolt: 4 },
  steeringWheel: { wood: 8, metalIngot: 2, bolt: 2, rope: 4 },
  engine: { wood: 10, metalIngot: 4, scrap: 6, circuit: 1, rope: 4 },
  engineControls: { metalIngot: 2, copperIngot: 2, circuit: 2, bolt: 2 },
  // 2F Build
  wallWood: { wood: 3, nail: 1 },
  wallWindow: { wood: 3, nail: 1 },
  wallDoor: { wood: 4, hinge: 1, nail: 2 },
  pillar: { wood: 2 },
  stairs: { wood: 6, nail: 3 },
  ziplinePost: { wood: 6, scrap: 2, rope: 4 },
  fence: { wood: 2, rope: 1 },
  // Farming & Biofuel
  plotSmall: { wood: 4, rope: 2 },
  plotMedium: { wood: 6, rope: 4, nail: 2 },
  plotLarge: { wood: 8, metalIngot: 2, nail: 4, plastic: 4 },
  plotTree: { wood: 8, plastic: 4, rope: 4, nail: 2 },
  plotGrass: { wood: 4, dirt: 2, leaf: 4 },
  scarecrow: { wood: 4, leaf: 6, rope: 2 },
  birdNest: { wood: 4, leaf: 8 },
  beehive: { wood: 6, clay: 2, rope: 2 },
  cookingPot: { wood: 6, scrap: 4, clay: 2, nail: 2 },
  juicer: { wood: 6, plastic: 4, glass: 2, scrap: 2 },
  biofuelRefiner: { wood: 8, metalIngot: 2, glass: 2, plastic: 4, vineGoo: 2 },
  biofuelRefinerAdv: { titaniumIngot: 2, metalIngot: 4, glass: 2, circuit: 2 },
  // Pipes & Power
  fuelPipe: { scrap: 2, plastic: 1 },
  biofuelTank: { wood: 6, metalIngot: 2, plastic: 4 },
  waterPipe: { plastic: 2, scrap: 1 },
  waterTank: { wood: 6, plastic: 6, metalIngot: 1 },
  sprinkler: { plastic: 4, scrap: 2, circuit: 1, copperIngot: 1 },
  batteryCharger: { metalIngot: 2, copperIngot: 2, circuit: 2, biofuel: 1 },
  windTurbine: { titaniumIngot: 2, metalIngot: 4, circuit: 2, glass: 1 },
  recycler: { plastic: 6, scrap: 4, circuit: 1, bolt: 2 },
  electricPurifier: { titaniumIngot: 1, metalIngot: 3, glass: 2, circuit: 2 },
  electricSmelter: { titaniumIngot: 2, brick: 4, circuit: 2, metalIngot: 2 },
  electricGrill: { titaniumIngot: 1, metalIngot: 2, circuit: 1 },
  // Story
  receiver: { plastic: 6, scrap: 4, copperIngot: 2, circuit: 1 },
  antenna: { scrap: 4, copperIngot: 1, wood: 2, bolt: 1 },
};

export const COSTS: Record<'tile' | 'triangleTile' | 'armor' | 'elevatedTile' | 'repair' | StationKind, ResourceCost> = {
  tile: BUILD_COSTS.foundation_build,
  triangleTile: BUILD_COSTS.foundation_triangle,
  armor: BUILD_COSTS.foundation_armor,
  elevatedTile: BUILD_COSTS.foundation_elevated,
  repair: BUILD_COSTS.foundation_repair,
  ...BUILD_COSTS,
};

export const DEMOLISH_CONFIG = {
  refundRatio: 0.5,
  minTileCount: 1,
  label: '返还原价 50%（向下取整）',
} as const;

export const RESEARCH_ITEMS: ReadonlyArray<{ id: ResearchMaterial; unlocksText: string }> = [
  { id: 'rope', unlocksText: '收集网 · 废铁工具 · 船帆/草地盆' },
  { id: 'scrap', unlocksText: '熔炉 · 废铁钩 · 金属探测器' },
  { id: 'nail', unlocksText: '收集网 · 加固地基 · 熔炉' },
  { id: 'stone', unlocksText: '抛投石锚 · 石斧 · 石箭' },
  { id: 'sand', unlocksText: '玻璃 · 干砖' },
  { id: 'clay', unlocksText: '干砖 · 烹饪锅 · 蜂箱' },
  { id: 'brick', unlocksText: '简易熔炉' },
  { id: 'metalIngot', unlocksText: '金属武器 · 固定锚 · 高级烤架' },
  { id: 'copperIngot', unlocksText: '电路板 · 电池 · 雷达' },
  { id: 'glass', unlocksText: '太阳能净水器 · 榨汁机' },
  { id: 'vineGoo', unlocksText: '生物燃料精炼器 · 脚蹼/氧气瓶' },
  { id: 'explosivePowder', unlocksText: '网枪 · 网弹 · 简易炸弹' },
  { id: 'wool', unlocksText: '皮革/羊毛护甲 · 小背包' },
  { id: 'leather', unlocksText: '全套皮革护甲' },
  { id: 'bolt', unlocksText: '舵轮 · 引擎 · 回收机' },
  { id: 'hinge', unlocksText: '木门 · 储物箱 · 固定锚' },
  { id: 'circuit', unlocksText: '雷达 · 洒水器 · 电器' },
  { id: 'biofuel', unlocksText: '燃料充电机 · 引擎供油' },
  { id: 'trashCube', unlocksText: '贸易站高阶材料兑换' },
  { id: 'titaniumIngot', unlocksText: '钛合金终极工具/护甲/大背包' },
];

export const BLUEPRINT_REQUIREMENTS: Record<BlueprintId, ResearchMaterial[]> = {
  net: ['rope'],
  smelter: ['brick', 'scrap'],
  grillAdv: ['metalIngot'],
  purifierAdv: ['glass'],
  hookScrap: ['scrap', 'rope'],
  hookTitanium: ['titaniumIngot'],
  spearMetal: ['metalIngot', 'rope'],
  spearTitanium: ['titaniumIngot'],
  axeMetal: ['metalIngot'],
  axeTitanium: ['titaniumIngot'],
  bowTitanium: ['titaniumIngot'],
  arrowMetal: ['metalIngot'],
  arrowTitanium: ['titaniumIngot'],
  circuit: ['copperIngot'],
  anchorThrow: ['stone', 'rope'],
  anchorStationary: ['metalIngot', 'hinge'],
  anchorAdv: ['titaniumIngot', 'circuit'],
  engine: ['metalIngot', 'bolt'],
  steeringWheel: ['metalIngot', 'bolt'],
  engineControls: ['circuit', 'copperIngot'],
  machete: ['metalIngot'],
  biofuelRefiner: ['vineGoo', 'glass'],
  biofuelRefinerAdv: ['titaniumIngot', 'circuit'],
  fuelPipe: ['scrap'],
  biofuelTank: ['metalIngot'],
  waterPipe: ['scrap'],
  waterTank: ['metalIngot'],
  plotLarge: ['metalIngot'],
  recycler: ['circuit'],
  headlamp: ['circuit', 'glass'],
  headlampAdv: ['titaniumIngot', 'circuit'],
  batteryCharger: ['biofuel', 'circuit'],
  windTurbine: ['titaniumIngot', 'circuit'],
  metalDetector: ['circuit', 'scrap'],
  ziplineTool: ['scrap', 'bolt'],
  firework: ['explosivePowder'],
  electricPurifier: ['titaniumIngot', 'circuit'],
  electricSmelter: ['titaniumIngot', 'circuit'],
  electricGrill: ['titaniumIngot', 'circuit'],
  batteryAdv: ['titaniumIngot', 'circuit'],
  backpackLarge: ['titaniumIngot', 'wool'],
  armorSet: ['leather', 'wool'],
  netLauncher: ['explosivePowder', 'bolt'],
  sprinkler: ['circuit', 'copperIngot'],
  receiver: ['circuit', 'copperIngot'],
  antenna: ['copperIngot'],
};

export interface CraftRecipeDef {
  id: string;
  name: string;
  desc: string;
  cost: ResourceCost;
  outputItem: ItemId;
  outputQty: number;
  blueprint?: BlueprintId;
  category: 'material' | 'tool' | 'weapon' | 'armor' | 'survival';
}

export const CRAFT_RECIPES: ReadonlyArray<CraftRecipeDef> = [
  // Basic Materials
  { id: 'rope', name: '绳子', desc: '棕榈叶编织', cost: { leaf: 2 }, outputItem: 'rope', outputQty: 1, category: 'material' },
  { id: 'nail', name: '钉子 ×2', desc: '废铁锻造', cost: { scrap: 1 }, outputItem: 'nail', outputQty: 2, category: 'material' },
  { id: 'bolt', name: '螺栓', desc: '金属锭加工', cost: { metalIngot: 1 }, outputItem: 'bolt', outputQty: 1, category: 'material' },
  { id: 'hinge', name: '铰链', desc: '金属锭加工', cost: { metalIngot: 1 }, outputItem: 'hinge', outputQty: 1, category: 'material' },
  { id: 'brick', name: '干砖', desc: '黏土+沙子压制', cost: { clay: 2, sand: 2 }, outputItem: 'brick', outputQty: 1, category: 'material' },
  { id: 'circuit', name: '电路板', desc: '电子设施核心组件', cost: { copperIngot: 2, plastic: 2, scrap: 1 }, outputItem: 'circuit', outputQty: 1, blueprint: 'circuit', category: 'material' },
  { id: 'clayBowl', name: '陶碗 ×2', desc: '盛放烹饪锅料理', cost: { clay: 2 }, outputItem: 'clayBowl', outputQty: 2, category: 'material' },
  { id: 'honeyJar', name: '蜂蜜罐', desc: '蜂巢装入玻璃罐', cost: { honeycomb: 2, glass: 1 }, outputItem: 'honeyJar', outputQty: 1, category: 'material' },
  { id: 'batterySimple', name: '简易电池', desc: '驱动雷达/洒水器/探测器', cost: { copperIngot: 1, scrap: 2, plastic: 2 }, outputItem: 'batterySimple', outputQty: 1, blueprint: 'circuit', category: 'material' },
  { id: 'batteryAdv', name: '高级电池', desc: '三倍续航电力核心', cost: { titaniumIngot: 1, copperIngot: 2, circuit: 1 }, outputItem: 'batteryAdv', outputQty: 1, blueprint: 'batteryAdv', category: 'material' },

  // Containers, Fishing & Utility
  { id: 'cupEmpty', name: '空杯子', desc: '装海水蒸馏饮用', cost: { plastic: 2 }, outputItem: 'cupEmpty', outputQty: 1, category: 'survival' },
  { id: 'bottleEmpty', name: '空塑料水瓶', desc: '2 次饮用容量', cost: { plastic: 4, vineGoo: 1 }, outputItem: 'bottleEmpty', outputQty: 1, category: 'survival' },
  { id: 'canteenEmpty', name: '空水壶', desc: '5 次饮用大容量', cost: { leather: 2, vineGoo: 2, plastic: 2 }, outputItem: 'canteenEmpty', outputQty: 1, category: 'survival' },
  { id: 'bucketEmpty', name: '空水桶', desc: '用于给山羊挤奶', cost: { wood: 4, scrap: 2 }, outputItem: 'bucketEmpty', outputQty: 1, category: 'survival' },
  { id: 'fishingRodWood', name: '木鱼竿', desc: '海边垂钓基础鱼类', cost: { wood: 6, rope: 4 }, outputItem: 'fishingRodWood', outputQty: 1, category: 'tool' },
  { id: 'fishingRodMetal', name: '金属鱼竿', desc: '高耐久快速咬钩', cost: { metalIngot: 2, bolt: 2, rope: 4 }, outputItem: 'fishingRodMetal', outputQty: 1, blueprint: 'spearMetal', category: 'tool' },
  { id: 'baitBasic', name: '普通鱼饵 ×2', desc: '提升钓鱼咬钩速度', cost: { rawFish: 1, potato: 1 }, outputItem: 'baitBasic', outputQty: 2, category: 'survival' },
  { id: 'sharkBait', name: '鲨鱼饵', desc: '吸引鲨鱼 60 秒掩护潜水', cost: { rawFish: 2, rope: 2 }, outputItem: 'sharkBait', outputQty: 1, category: 'survival' },
  { id: 'healingSalve', name: '疗伤药膏', desc: '恢复 35 生命值', cost: { clay: 2, leaf: 3, egg: 1 }, outputItem: 'healingSalve', outputQty: 1, category: 'survival' },
  { id: 'goodSalve', name: '好药膏', desc: '恢复 70 生命值', cost: { honeyJar: 1, clay: 2, leaf: 2 }, outputItem: 'goodSalve', outputQty: 1, category: 'survival' },
  { id: 'simpleBomb', name: '简易炸弹', desc: '爆破瓦萨加坦舰桥门', cost: { explosivePowder: 2, scrap: 2, rope: 1 }, outputItem: 'simpleBomb', outputQty: 1, blueprint: 'netLauncher', category: 'survival' },
  { id: 'nameTag', name: '名牌', desc: '为驯养牲畜命名', cost: { wood: 2, nail: 1 }, outputItem: 'nameTag', outputQty: 1, category: 'survival' },
  { id: 'paintBrush', name: '油漆刷', desc: '给木筏地板/墙体上色', cost: { wood: 2, leaf: 2 }, outputItem: 'paintBrush', outputQty: 1, category: 'tool' },
  { id: 'torch', name: '火把', desc: '夜间手持照明光源', cost: { wood: 2, leaf: 2 }, outputItem: 'torch', outputQty: 1, category: 'tool' },
  { id: 'firework', name: '烟花 ×3', desc: '庆典与照明礼花', cost: { explosivePowder: 1, plastic: 2 }, outputItem: 'firework', outputQty: 3, blueprint: 'firework', category: 'survival' },

  // Tools & Weapons
  { id: 'hookPlastic', name: '塑料钩子', desc: '耐久 30 次', cost: { plastic: 2, leaf: 2 }, outputItem: 'hookPlastic', outputQty: 1, category: 'tool' },
  { id: 'hookScrap', name: '废铁钩子', desc: '射程更远/耐久 60', cost: { scrap: 2, rope: 2, wood: 2, nail: 1 }, outputItem: 'hookScrap', outputQty: 1, blueprint: 'hookScrap', category: 'tool' },
  { id: 'hookTitanium', name: '钛合金钩', desc: '极速收钩/耐久 160', cost: { titaniumIngot: 2, rope: 4, bolt: 2 }, outputItem: 'hookTitanium', outputQty: 1, blueprint: 'hookTitanium', category: 'tool' },
  { id: 'axeStone', name: '石斧', desc: '砍伐岛上树木', cost: { wood: 4, stone: 4, rope: 2 }, outputItem: 'axeStone', outputQty: 1, category: 'tool' },
  { id: 'axeMetal', name: '金属斧', desc: '高效伐木', cost: { wood: 4, metalIngot: 2, rope: 2 }, outputItem: 'axeMetal', outputQty: 1, blueprint: 'axeMetal', category: 'tool' },
  { id: 'axeTitanium', name: '钛合金斧', desc: '极速伐木', cost: { wood: 4, titaniumIngot: 2, bolt: 2 }, outputItem: 'axeTitanium', outputQty: 1, blueprint: 'axeTitanium', category: 'tool' },
  { id: 'paddle', name: '船桨', desc: '手持划水逆风微调', cost: { wood: 6, plastic: 2 }, outputItem: 'paddle', outputQty: 1, category: 'tool' },
  { id: 'shovel', name: '铲子', desc: '挖掘岛上埋藏宝藏', cost: { wood: 4, scrap: 3, rope: 2 }, outputItem: 'shovel', outputQty: 1, category: 'tool' },
  { id: 'shears', name: '剪刀', desc: '修剪羊驼获取羊毛', cost: { scrap: 3, hinge: 1 }, outputItem: 'shears', outputQty: 1, category: 'tool' },
  { id: 'sweepNet', name: '捕虫网', desc: '在花丛旁捕捉蜜蜂', cost: { wood: 4, leaf: 4, rope: 2 }, outputItem: 'sweepNet', outputQty: 1, category: 'tool' },
  { id: 'netLauncher', name: '网枪', desc: '发射网弹抓捕牲畜', cost: { scrap: 4, rope: 4, explosivePowder: 2, bolt: 2 }, outputItem: 'netLauncher', outputQty: 1, blueprint: 'netLauncher', category: 'tool' },
  { id: 'netCanister', name: '网弹 ×2', desc: '网枪专用弹药', cost: { rope: 4, explosivePowder: 1, stone: 2 }, outputItem: 'netCanister', outputQty: 2, blueprint: 'netLauncher', category: 'tool' },
  { id: 'metalDetector', name: '金属探测器', desc: '探测岛上宝藏点', cost: { scrap: 4, plastic: 4, circuit: 1, batterySimple: 1 }, outputItem: 'metalDetector', outputQty: 1, blueprint: 'metalDetector', category: 'tool' },
  { id: 'ziplineTool', name: '滑索滑轮', desc: '滑索快速穿梭', cost: { scrap: 2, hinge: 1, bolt: 2 }, outputItem: 'ziplineTool', outputQty: 1, blueprint: 'ziplineTool', category: 'armor' },
  { id: 'spearWood', name: '木矛', desc: '近战 1 伤', cost: { wood: 8, rope: 2 }, outputItem: 'spearWood', outputQty: 1, category: 'weapon' },
  { id: 'spearMetal', name: '金属长矛', desc: '近战 2 伤', cost: { metalIngot: 2, rope: 2, wood: 4 }, outputItem: 'spearMetal', outputQty: 1, blueprint: 'spearMetal', category: 'weapon' },
  { id: 'spearTitanium', name: '钛合金长矛', desc: '近战 4 伤', cost: { titaniumIngot: 2, rope: 2, wood: 4 }, outputItem: 'spearTitanium', outputQty: 1, blueprint: 'spearTitanium', category: 'weapon' },
  { id: 'machete', name: '砍刀', desc: '劈开巴尔博亚藤蔓/近战', cost: { metalIngot: 3, wood: 2, leather: 1 }, outputItem: 'machete', outputQty: 1, blueprint: 'machete', category: 'weapon' },
  { id: 'bowWood', name: '木弓', desc: '远程射击鸟类/敌人', cost: { wood: 6, rope: 4, nail: 2 }, outputItem: 'bowWood', outputQty: 1, category: 'weapon' },
  { id: 'bowTitanium', name: '钛合金弓', desc: '高伤害远程神弓', cost: { titaniumIngot: 2, rope: 4, bolt: 2 }, outputItem: 'bowTitanium', outputQty: 1, blueprint: 'bowTitanium', category: 'weapon' },
  { id: 'arrowStone', name: '石箭 ×6', desc: '基础弓箭弹药', cost: { wood: 2, stone: 2, feather: 2 }, outputItem: 'arrowStone', outputQty: 6, category: 'weapon' },
  { id: 'arrowMetal', name: '金属箭 ×6', desc: '高伤穿透弓箭', cost: { wood: 2, metalIngot: 1, feather: 2 }, outputItem: 'arrowMetal', outputQty: 6, blueprint: 'arrowMetal', category: 'weapon' },
  { id: 'arrowTitanium', name: '钛箭 ×6', desc: '终极高伤弓箭', cost: { wood: 2, titaniumIngot: 1, feather: 2 }, outputItem: 'arrowTitanium', outputQty: 6, blueprint: 'arrowTitanium', category: 'weapon' },

  // Equipment & Armor
  { id: 'flippers', name: '脚蹼', desc: '泳速/潜泳速度 +45%', cost: { plastic: 4, vineGoo: 2, rope: 2 }, outputItem: 'flippers', outputQty: 1, category: 'armor' },
  { id: 'oxygenBottle', name: '氧气瓶', desc: '水下呼吸时间翻倍', cost: { plastic: 6, vineGoo: 2, scrap: 2 }, outputItem: 'oxygenBottle', outputQty: 1, category: 'armor' },
  { id: 'backpackSmall', name: '小背包', desc: '背包容量 +10 格', cost: { leather: 4, wool: 4, rope: 4 }, outputItem: 'backpackSmall', outputQty: 1, blueprint: 'armorSet', category: 'armor' },
  { id: 'backpackLarge', name: '钛合金大背包', desc: '背包容量 +15 格', cost: { titaniumIngot: 2, leather: 6, wool: 6 }, outputItem: 'backpackLarge', outputQty: 1, blueprint: 'backpackLarge', category: 'armor' },
  { id: 'helmetLeather', name: '皮头盔', desc: '减伤 18%', cost: { leather: 4, rope: 2 }, outputItem: 'helmetLeather', outputQty: 1, blueprint: 'armorSet', category: 'armor' },
  { id: 'chestLeather', name: '皮护甲', desc: '减伤 25%', cost: { leather: 6, wool: 4, rope: 2 }, outputItem: 'chestLeather', outputQty: 1, blueprint: 'armorSet', category: 'armor' },
  { id: 'greavesLeather', name: '皮护腿', desc: '减伤 18%', cost: { leather: 5, wool: 2, rope: 2 }, outputItem: 'greavesLeather', outputQty: 1, blueprint: 'armorSet', category: 'armor' },
  { id: 'headlamp', name: '头灯', desc: '夜间自动前照照明', cost: { circuit: 1, glass: 1, batterySimple: 1, rope: 2 }, outputItem: 'headlamp', outputQty: 1, blueprint: 'headlamp', category: 'armor' },
  { id: 'headlampAdv', name: '高级头灯', desc: '超大范围强力夜灯', cost: { titaniumIngot: 1, glass: 2, batteryAdv: 1 }, outputItem: 'headlampAdv', outputQty: 1, blueprint: 'headlampAdv', category: 'armor' },
];

export const SMELTER_RECIPES: Record<
  SmelterRecipeId,
  { id: SmelterRecipeId; name: string; input: ResourceCost; outputKey: ItemId; duration: number }
> = {
  metalIngot: { id: 'metalIngot', name: '金属锭', input: { metalOre: 1, wood: 2 }, outputKey: 'metalIngot', duration: 12.0 },
  copperIngot: { id: 'copperIngot', name: '铜锭', input: { copperOre: 1, wood: 2 }, outputKey: 'copperIngot', duration: 12.0 },
  glass: { id: 'glass', name: '玻璃', input: { sand: 1, wood: 1 }, outputKey: 'glass', duration: 8.0 },
  vineGoo: { id: 'vineGoo', name: '藤蔓黏液', input: { seaweed: 1, wood: 1 }, outputKey: 'vineGoo', duration: 7.0 },
  explosivePowder: { id: 'explosivePowder', name: '爆炸粉末', input: { explosiveGoo: 1, wood: 1 }, outputKey: 'explosivePowder', duration: 7.5 },
  titaniumIngot: { id: 'titaniumIngot', name: '钛合金锭', input: { titaniumOre: 1, wood: 2 }, outputKey: 'titaniumIngot', duration: 15.0 },
};

export const SMELTER_RECIPE_ORDER: ReadonlyArray<SmelterRecipeId> = [
  'metalIngot',
  'copperIngot',
  'glass',
  'vineGoo',
  'explosivePowder',
  'titaniumIngot',
];

export interface CookingRecipeDef {
  id: CookingRecipeId;
  name: string;
  station: 'cookingPot' | 'juicer';
  ingredients: ItemId[];
  output: ItemId;
  duration: number;
  needsBowl?: boolean;
}

export const COOKING_RECIPES: ReadonlyArray<CookingRecipeDef> = [
  { id: 'vegetableSoup', name: '蔬菜汤', station: 'cookingPot', ingredients: ['potato', 'potato', 'beet', 'beet'], output: 'vegetableSoup', duration: 10, needsBowl: true },
  { id: 'sharkDinner', name: '鲨鱼晚宴', station: 'cookingPot', ingredients: ['rawMeat', 'rawMeat', 'mushroom', 'clayBowl'], output: 'sharkDinner', duration: 14, needsBowl: false },
  { id: 'salmonSalad', name: '鲑鱼沙拉', station: 'cookingPot', ingredients: ['rawSalmon', 'pineapple', 'redBerry', 'potato'], output: 'salmonSalad', duration: 12, needsBowl: true },
  { id: 'coconutChicken', name: '椰香鸡', station: 'cookingPot', ingredients: ['rawDrumstick', 'coconut', 'mushroom', 'chili'], output: 'coconutChicken', duration: 13, needsBowl: true },
  { id: 'headBroth', name: '头骨肉汤', station: 'cookingPot', ingredients: ['sharkHead', 'potato', 'mushroom', 'beet'], output: 'headBroth', duration: 15, needsBowl: true },
  { id: 'simpleSmoothie', name: '鲜果奶昔', station: 'juicer', ingredients: ['mango', 'milk', 'pineapple', 'coconut'], output: 'simpleSmoothie', duration: 9 },
  { id: 'coconutBeat', name: '椰子汁', station: 'juicer', ingredients: ['coconut', 'coconut', 'redBerry', 'beet'], output: 'coconutBeat', duration: 8 },
  { id: 'strawberrySmoothie', name: '草莓汁', station: 'juicer', ingredients: ['strawberry', 'strawberry', 'milk', 'honeyJar'], output: 'strawberrySmoothie', duration: 9 },
  { id: 'redBerryDrink', name: '红莓饮', station: 'juicer', ingredients: ['redBerry', 'redBerry', 'beet', 'coconut'], output: 'redBerryDrink', duration: 8 },
  { id: 'mangoSmoothie', name: '芒果特饮', station: 'juicer', ingredients: ['mango', 'mango', 'milk', 'pineapple'], output: 'mangoSmoothie', duration: 9 },
];

export interface TradeListing {
  itemId: ItemId;
  qty: number;
  tier: 1 | 2 | 3;
  coinCost: number;
  trashCost: number;
}

export const TRADING_BUY_CATALOG: ReadonlyArray<TradeListing> = [
  { itemId: 'baitRareT1', qty: 2, tier: 1, coinCost: 0, trashCost: 1 },
  { itemId: 'baitRareT2', qty: 2, tier: 2, coinCost: 1, trashCost: 1 },
  { itemId: 'baitRareT3', qty: 2, tier: 3, coinCost: 2, trashCost: 2 },
  { itemId: 'titaniumOre', qty: 2, tier: 2, coinCost: 3, trashCost: 2 },
  { itemId: 'titaniumIngot', qty: 1, tier: 3, coinCost: 4, trashCost: 2 },
  { itemId: 'vendingToken', qty: 1, tier: 1, coinCost: 2, trashCost: 1 },
  { itemId: 'firework', qty: 3, tier: 1, coinCost: 1, trashCost: 1 },
  { itemId: 'hatCaptain', qty: 1, tier: 1, coinCost: 3, trashCost: 1 },
  { itemId: 'recipeCard', qty: 1, tier: 2, coinCost: 2, trashCost: 1 },
  { itemId: 'biofuel', qty: 2, tier: 2, coinCost: 2, trashCost: 1 },
  { itemId: 'honeyJar', qty: 1, tier: 1, coinCost: 1, trashCost: 1 },
  { itemId: 'goodSalve', qty: 2, tier: 2, coinCost: 2, trashCost: 1 },
];

export const TRADING_TIER_THRESHOLDS: Readonly<Record<1 | 2 | 3, number>> = {
  1: 0,
  2: 6,
  3: 16,
};

export const RECYCLER_INPUTS: ReadonlyArray<ItemId> = [
  'wood',
  'plastic',
  'leaf',
  'rope',
  'scrap',
  'wool',
  'feather',
  'stone',
  'sand',
  'clay',
];
