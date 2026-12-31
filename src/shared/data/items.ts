import type { EquipSlot, ItemCategory, ItemId } from '../types.js';

export interface ItemDefinition {
  id: ItemId;
  name: string;
  shortName: string;
  category: ItemCategory;
  maxStack: number;
  maxDurability?: number;
  color: string;
  equipSlot?: EquipSlot;
  armorDefense?: number;
  backpackBonus?: number;
  oxygenBonus?: number;
  swimSpeedBonus?: number;
  hunger?: number;
  thirst?: number;
  hp?: number;
  bonusHunger?: number;
  bonusThirst?: number;
  paintHex?: string;
  sellCoins?: number;
}

export const ITEMS: Record<ItemId, ItemDefinition> = {
  // T0 Materials
  wood: { id: 'wood', name: '木板', shortName: '木', category: 'material', maxStack: 20, color: '#b89464' },
  plastic: { id: 'plastic', name: '塑料', shortName: '塑', category: 'material', maxStack: 20, color: '#7eb2bd' },
  leaf: { id: 'leaf', name: '棕榈叶', shortName: '叶', category: 'material', maxStack: 20, color: '#87ad61' },
  rope: { id: 'rope', name: '绳子', shortName: '绳', category: 'material', maxStack: 20, color: '#c2a673' },

  // T1/T2 Materials
  scrap: { id: 'scrap', name: '废铁', shortName: '铁', category: 'material', maxStack: 20, color: '#8d9296' },
  nail: { id: 'nail', name: '钉子', shortName: '钉', category: 'material', maxStack: 20, color: '#a6abb0' },
  stone: { id: 'stone', name: '石头', shortName: '石', category: 'material', maxStack: 20, color: '#918c82' },
  sand: { id: 'sand', name: '沙子', shortName: '沙', category: 'material', maxStack: 20, color: '#ccb88a' },
  clay: { id: 'clay', name: '黏土', shortName: '黏', category: 'material', maxStack: 20, color: '#b07b63' },
  brick: { id: 'brick', name: '干砖', shortName: '砖', category: 'material', maxStack: 20, color: '#bf6c54' },
  metalOre: { id: 'metalOre', name: '金属矿', shortName: '矿', category: 'material', maxStack: 20, color: '#7a8a99' },
  copperOre: { id: 'copperOre', name: '铜矿', shortName: '铜矿', category: 'material', maxStack: 20, color: '#c4835b' },
  titaniumOre: { id: 'titaniumOre', name: '钛矿', shortName: '钛矿', category: 'material', maxStack: 20, color: '#8fa4b8' },
  metalIngot: { id: 'metalIngot', name: '金属锭', shortName: '锭', category: 'material', maxStack: 20, color: '#cfd6db' },
  copperIngot: { id: 'copperIngot', name: '铜锭', shortName: '铜锭', category: 'material', maxStack: 20, color: '#d99364' },
  titaniumIngot: { id: 'titaniumIngot', name: '钛合金锭', shortName: '钛锭', category: 'material', maxStack: 20, color: '#d8e4ed' },
  glass: { id: 'glass', name: '玻璃', shortName: '玻', category: 'material', maxStack: 20, color: '#a8dbe3' },
  circuit: { id: 'circuit', name: '电路板', shortName: '路', category: 'material', maxStack: 20, color: '#79b879' },
  bolt: { id: 'bolt', name: '螺栓', shortName: '栓', category: 'material', maxStack: 20, color: '#8c949c' },
  hinge: { id: 'hinge', name: '铰链', shortName: '铰', category: 'material', maxStack: 20, color: '#7d858c' },
  seaweed: { id: 'seaweed', name: '海藻', shortName: '藻', category: 'material', maxStack: 20, color: '#4f7a4a' },
  vineGoo: { id: 'vineGoo', name: '藤蔓黏液', shortName: '黏液', category: 'material', maxStack: 20, color: '#6b9c57' },
  explosiveGoo: { id: 'explosiveGoo', name: '爆炸黏液', shortName: '爆液', category: 'material', maxStack: 20, color: '#a3b349' },
  explosivePowder: { id: 'explosivePowder', name: '爆炸粉末', shortName: '爆粉', category: 'material', maxStack: 20, color: '#d1b954' },
  wool: { id: 'wool', name: '羊毛', shortName: '毛', category: 'material', maxStack: 20, color: '#e3dcd0' },
  feather: { id: 'feather', name: '羽毛', shortName: '羽', category: 'material', maxStack: 20, color: '#d1c8b8' },
  leather: { id: 'leather', name: '皮革', shortName: '皮', category: 'material', maxStack: 20, color: '#8c6244' },
  pearl: { id: 'pearl', name: '珍珠', shortName: '珠', category: 'material', maxStack: 20, color: '#ebe6dc', sellCoins: 2 },
  trashCube: { id: 'trashCube', name: '垃圾方块', shortName: '垃圾', category: 'material', maxStack: 20, color: '#7a756b' },
  tradeCoin: { id: 'tradeCoin', name: '贸易币', shortName: '币', category: 'material', maxStack: 99, color: '#d4ab4e' },
  vendingToken: { id: 'vendingToken', name: '售货机代币', shortName: '代币', category: 'material', maxStack: 20, color: '#c98842' },
  biofuel: { id: 'biofuel', name: '生物燃料', shortName: '燃油', category: 'material', maxStack: 20, color: '#c4a641' },
  honeycomb: { id: 'honeycomb', name: '蜂巢', shortName: '蜂巢', category: 'material', maxStack: 20, color: '#d6a442' },
  honeyJar: { id: 'honeyJar', name: '蜂蜜罐', shortName: '蜜罐', category: 'material', maxStack: 10, color: '#e0a938' },
  dirt: { id: 'dirt', name: '泥土', shortName: '土', category: 'material', maxStack: 20, color: '#70583f' },
  ductTape: { id: 'ductTape', name: '胶带', shortName: '胶带', category: 'story', maxStack: 10, color: '#8f9aa3' },
  mechanicalPart: { id: 'mechanicalPart', name: '机械零件', shortName: '零件', category: 'story', maxStack: 10, color: '#9c8c6e' },

  // Flowers & Paints
  flowerRed: { id: 'flowerRed', name: '红花', shortName: '红花', category: 'material', maxStack: 20, color: '#b5564d' },
  flowerYellow: { id: 'flowerYellow', name: '黄花', shortName: '黄花', category: 'material', maxStack: 20, color: '#c9a64c' },
  flowerBlue: { id: 'flowerBlue', name: '蓝花', shortName: '蓝花', category: 'material', maxStack: 20, color: '#587da1' },
  flowerWhite: { id: 'flowerWhite', name: '白花', shortName: '白花', category: 'material', maxStack: 20, color: '#dcd5c7' },
  flowerBlack: { id: 'flowerBlack', name: '黑花', shortName: '黑花', category: 'material', maxStack: 20, color: '#403b38' },
  paintRed: { id: 'paintRed', name: '砖红颜料', shortName: '红漆', category: 'paint', maxStack: 20, color: '#9e473f', paintHex: '#8a4038' },
  paintYellow: { id: 'paintYellow', name: '赭黄颜料', shortName: '黄漆', category: 'paint', maxStack: 20, color: '#b89444', paintHex: '#9e7e38' },
  paintBlue: { id: 'paintBlue', name: '灰蓝颜料', shortName: '蓝漆', category: 'paint', maxStack: 20, color: '#4d6f8a', paintHex: '#3f5d75' },
  paintWhite: { id: 'paintWhite', name: '米白颜料', shortName: '白漆', category: 'paint', maxStack: 20, color: '#cfc7b8', paintHex: '#b3aa9b' },
  paintBlack: { id: 'paintBlack', name: '煤黑颜料', shortName: '黑漆', category: 'paint', maxStack: 20, color: '#383431', paintHex: '#2e2a28' },
  paintGreen: { id: 'paintGreen', name: '苔绿颜料', shortName: '绿漆', category: 'paint', maxStack: 20, color: '#5e7a4e', paintHex: '#4b633e' },
  paintGold: { id: 'paintGold', name: '暗金颜料', shortName: '金漆', category: 'paint', maxStack: 20, color: '#c49d4b', paintHex: '#a88439' },

  // Seeds
  seedPotato: { id: 'seedPotato', name: '土豆种子', shortName: '土种', category: 'seed', maxStack: 20, color: '#b59d6c' },
  seedBeet: { id: 'seedBeet', name: '甜菜种子', shortName: '甜种', category: 'seed', maxStack: 20, color: '#9c5262' },
  seedWatermelon: { id: 'seedWatermelon', name: '西瓜种子', shortName: '瓜种', category: 'seed', maxStack: 20, color: '#5c7849' },
  seedPineapple: { id: 'seedPineapple', name: '菠萝种子', shortName: '菠种', category: 'seed', maxStack: 20, color: '#bfa154' },
  seedStrawberry: { id: 'seedStrawberry', name: '草莓种子', shortName: '莓种', category: 'seed', maxStack: 20, color: '#b85a5e' },
  seedBanana: { id: 'seedBanana', name: '香蕉种子', shortName: '蕉种', category: 'seed', maxStack: 20, color: '#c4b054' },
  seedPalm: { id: 'seedPalm', name: '棕榈树种', shortName: '棕种', category: 'seed', maxStack: 10, color: '#785a3a' },
  seedMango: { id: 'seedMango', name: '芒果树种', shortName: '芒种', category: 'seed', maxStack: 10, color: '#8f6940' },
  seedPine: { id: 'seedPine', name: '松果', shortName: '松果', category: 'seed', maxStack: 10, color: '#6b533b' },
  seedFlowerRed: { id: 'seedFlowerRed', name: '红花种子', shortName: '红种', category: 'seed', maxStack: 20, color: '#b5564d' },
  seedFlowerYellow: { id: 'seedFlowerYellow', name: '黄花种子', shortName: '黄种', category: 'seed', maxStack: 20, color: '#c9a64c' },
  seedFlowerBlue: { id: 'seedFlowerBlue', name: '蓝花种子', shortName: '蓝种', category: 'seed', maxStack: 20, color: '#587da1' },
  seedFlowerWhite: { id: 'seedFlowerWhite', name: '白花种子', shortName: '白种', category: 'seed', maxStack: 20, color: '#dcd5c7' },
  seedFlowerBlack: { id: 'seedFlowerBlack', name: '黑花种子', shortName: '黑种', category: 'seed', maxStack: 20, color: '#4a4440' },

  // Produce & Raw Food
  potato: { id: 'potato', name: '土豆', shortName: '土豆', category: 'food', maxStack: 20, color: '#b89866', hunger: 10, thirst: 2 },
  beet: { id: 'beet', name: '甜菜', shortName: '甜菜', category: 'food', maxStack: 20, color: '#9c4c5d', hunger: 10, thirst: 5 },
  watermelon: { id: 'watermelon', name: '西瓜', shortName: '西瓜', category: 'food', maxStack: 10, color: '#c45b58', hunger: 18, thirst: 26 },
  pineapple: { id: 'pineapple', name: '菠萝', shortName: '菠萝', category: 'food', maxStack: 10, color: '#cfab4e', hunger: 20, thirst: 22 },
  strawberry: { id: 'strawberry', name: '草莓', shortName: '草莓', category: 'food', maxStack: 20, color: '#bf565b', hunger: 10, thirst: 10 },
  banana: { id: 'banana', name: '香蕉', shortName: '香蕉', category: 'food', maxStack: 20, color: '#cfb853', hunger: 15, thirst: 4 },
  coconut: { id: 'coconut', name: '椰子', shortName: '椰子', category: 'food', maxStack: 10, color: '#7d6246', hunger: 12, thirst: 20 },
  mango: { id: 'mango', name: '芒果', shortName: '芒果', category: 'food', maxStack: 15, color: '#cf9546', hunger: 14, thirst: 12 },
  redBerry: { id: 'redBerry', name: '红莓', shortName: '红莓', category: 'food', maxStack: 20, color: '#a63e45', hunger: 8, thirst: 8 },
  mushroom: { id: 'mushroom', name: '蘑菇', shortName: '蘑菇', category: 'food', maxStack: 20, color: '#a3896e', hunger: 8, thirst: 0 },
  turmeric: { id: 'turmeric', name: '姜黄', shortName: '姜黄', category: 'food', maxStack: 20, color: '#cc9c3b' },
  chili: { id: 'chili', name: '辣椒', shortName: '辣椒', category: 'food', maxStack: 20, color: '#b84238' },
  egg: { id: 'egg', name: '禽蛋', shortName: '蛋', category: 'food', maxStack: 20, color: '#e0d6c2', hunger: 12 },
  milk: { id: 'milk', name: '羊奶', shortName: '奶', category: 'drink', maxStack: 10, color: '#e8e2d6', thirst: 24, hunger: 10 },
  rawMeat: { id: 'rawMeat', name: '生肉', shortName: '生肉', category: 'food', maxStack: 20, color: '#c97165', hunger: 12 },
  cookedMeat: { id: 'cookedMeat', name: '烤肉', shortName: '烤肉', category: 'food', maxStack: 20, color: '#e0a958', hunger: 38, hp: 8 },
  rawFish: { id: 'rawFish', name: '生鱼', shortName: '生鱼', category: 'food', maxStack: 20, color: '#6b8896', hunger: 10 },
  cookedFish: { id: 'cookedFish', name: '烤鱼', shortName: '烤鱼', category: 'food', maxStack: 20, color: '#c99b5d', hunger: 32, hp: 6 },
  rawDrumstick: { id: 'rawDrumstick', name: '生鸡腿', shortName: '鸡腿', category: 'food', maxStack: 20, color: '#c47b6e', hunger: 12 },
  cookedDrumstick: { id: 'cookedDrumstick', name: '烤鸡腿', shortName: '烤鸡', category: 'food', maxStack: 20, color: '#b8763e', hunger: 30, hp: 6 },
  rawPomfret: { id: 'rawPomfret', name: '鲳鱼', shortName: '鲳鱼', category: 'food', maxStack: 10, color: '#8ba1a8', hunger: 10, sellCoins: 1 },
  rawTilapia: { id: 'rawTilapia', name: '罗非鱼', shortName: '罗非', category: 'food', maxStack: 10, color: '#708c7a', hunger: 10, sellCoins: 1 },
  rawMackerel: { id: 'rawMackerel', name: '鲭鱼', shortName: '鲭鱼', category: 'food', maxStack: 10, color: '#58788a', hunger: 12, sellCoins: 1 },
  rawSalmon: { id: 'rawSalmon', name: '鲑鱼', shortName: '鲑鱼', category: 'food', maxStack: 10, color: '#bf796a', hunger: 16, sellCoins: 2 },
  rawCatfish: { id: 'rawCatfish', name: '鲶鱼', shortName: '鲶鱼', category: 'food', maxStack: 10, color: '#6b6f63', hunger: 16, sellCoins: 2 },
  rawPuffer: { id: 'rawPuffer', name: '河豚肉', shortName: '河豚', category: 'food', maxStack: 10, color: '#b5a86b', hunger: 10, hp: -6 },
  rareFishT1: { id: 'rareFishT1', name: '霓虹海鲈', shortName: '稀有1', category: 'food', maxStack: 10, color: '#6ba3ad', sellCoins: 2 },
  rareFishT2: { id: 'rareFishT2', name: '翡翠石斑', shortName: '稀有2', category: 'food', maxStack: 10, color: '#5e9c78', sellCoins: 4 },
  rareFishT3: { id: 'rareFishT3', name: '暗金皇鱼', shortName: '稀有3', category: 'food', maxStack: 10, color: '#cfa64c', sellCoins: 7 },
  sharkHead: { id: 'sharkHead', name: '鲨鱼头', shortName: '鲨头', category: 'material', maxStack: 5, color: '#4f6069' },
  boarHead: { id: 'boarHead', name: '野猪头', shortName: '猪头', category: 'material', maxStack: 5, color: '#6b5344' },
  pufferHead: { id: 'pufferHead', name: '河豚头', shortName: '豚头', category: 'material', maxStack: 5, color: '#9e9158' },
  bearHead: { id: 'bearHead', name: '熊头', shortName: '熊头', category: 'material', maxStack: 5, color: '#5c4638' },
  hyenaHead: { id: 'hyenaHead', name: '鬣狗头', shortName: '狗头', category: 'material', maxStack: 5, color: '#786853' },

  // Dishes & Drinks (Bonus Golden Saturation!)
  clayBowl: { id: 'clayBowl', name: '陶碗', shortName: '碗', category: 'material', maxStack: 20, color: '#9c7158' },
  vegetableSoup: { id: 'vegetableSoup', name: '蔬菜汤', shortName: '菜汤', category: 'dish', maxStack: 5, color: '#8ca65b', hunger: 40, thirst: 20, bonusHunger: 30, hp: 10 },
  sharkDinner: { id: 'sharkDinner', name: '鲨鱼晚宴', shortName: '鲨宴', category: 'dish', maxStack: 5, color: '#b8764b', hunger: 60, thirst: 10, bonusHunger: 55, hp: 18 },
  salmonSalad: { id: 'salmonSalad', name: '鲑鱼沙拉', shortName: '沙拉', category: 'dish', maxStack: 5, color: '#c4836c', hunger: 50, thirst: 15, bonusHunger: 45, hp: 15 },
  coconutChicken: { id: 'coconutChicken', name: '椰香鸡', shortName: '椰鸡', category: 'dish', maxStack: 5, color: '#ccb578', hunger: 55, thirst: 12, bonusHunger: 48, hp: 14 },
  headBroth: { id: 'headBroth', name: '头骨肉汤', shortName: '肉汤', category: 'dish', maxStack: 5, color: '#8f5246', hunger: 65, thirst: 15, bonusHunger: 65, hp: 22 },
  simpleSmoothie: { id: 'simpleSmoothie', name: '鲜果奶昔', shortName: '奶昔', category: 'drink', maxStack: 5, color: '#c9888c', hunger: 18, thirst: 45, bonusThirst: 35, hp: 6 },
  coconutBeat: { id: 'coconutBeat', name: '椰子汁', shortName: '椰汁', category: 'drink', maxStack: 5, color: '#d4ccb8', hunger: 12, thirst: 48, bonusThirst: 40, hp: 6 },
  strawberrySmoothie: { id: 'strawberrySmoothie', name: '草莓汁', shortName: '莓汁', category: 'drink', maxStack: 5, color: '#bd5e6b', hunger: 16, thirst: 52, bonusThirst: 45, hp: 8 },
  redBerryDrink: { id: 'redBerryDrink', name: '红莓饮', shortName: '红饮', category: 'drink', maxStack: 5, color: '#9e3e4d', hunger: 12, thirst: 44, bonusThirst: 38, hp: 6 },
  mangoSmoothie: { id: 'mangoSmoothie', name: '芒果特饮', shortName: '芒饮', category: 'drink', maxStack: 5, color: '#d49d46', hunger: 20, thirst: 54, bonusThirst: 48, hp: 10 },

  // Water Containers
  cupEmpty: { id: 'cupEmpty', name: '空杯子', shortName: '空杯', category: 'container', maxStack: 1, color: '#a89279' },
  cupSalt: { id: 'cupSalt', name: '海水杯', shortName: '海杯', category: 'container', maxStack: 1, color: '#4c798a' },
  cupFresh: { id: 'cupFresh', name: '淡水杯', shortName: '水杯', category: 'container', maxStack: 1, maxDurability: 1, color: '#87c2d4', thirst: 30, hp: 4 },
  bottleEmpty: { id: 'bottleEmpty', name: '空塑料水瓶', shortName: '空瓶', category: 'container', maxStack: 1, color: '#7eb2bd' },
  bottleSalt: { id: 'bottleSalt', name: '海水瓶', shortName: '海瓶', category: 'container', maxStack: 1, color: '#436e80' },
  bottleFresh: { id: 'bottleFresh', name: '淡水瓶', shortName: '水瓶', category: 'container', maxStack: 1, maxDurability: 2, color: '#91cde0', thirst: 34, hp: 5 },
  canteenEmpty: { id: 'canteenEmpty', name: '空水壶', shortName: '空壶', category: 'container', maxStack: 1, color: '#8c9487' },
  canteenSalt: { id: 'canteenSalt', name: '海水壶', shortName: '海壶', category: 'container', maxStack: 1, color: '#406a78' },
  canteenFresh: { id: 'canteenFresh', name: '淡水水壶', shortName: '水壶', category: 'container', maxStack: 1, maxDurability: 5, color: '#9ed6e6', thirst: 40, hp: 6 },
  bucketEmpty: { id: 'bucketEmpty', name: '空水桶', shortName: '空桶', category: 'container', maxStack: 1, color: '#8c7a64' },
  bucketMilk: { id: 'bucketMilk', name: '羊奶桶', shortName: '奶桶', category: 'drink', maxStack: 1, maxDurability: 3, color: '#e3dcd0', thirst: 28, hunger: 16 },

  // Fishing, Bait & Utility
  fishingRodWood: { id: 'fishingRodWood', name: '木鱼竿', shortName: '木竿', category: 'tool', maxStack: 1, maxDurability: 25, color: '#a38258' },
  fishingRodMetal: { id: 'fishingRodMetal', name: '金属鱼竿', shortName: '铁竿', category: 'tool', maxStack: 1, maxDurability: 60, color: '#b5c4cc' },
  baitBasic: { id: 'baitBasic', name: '普通鱼饵', shortName: '鱼饵', category: 'bait', maxStack: 20, color: '#8a9c61' },
  baitAdvanced: { id: 'baitAdvanced', name: '高级鱼饵', shortName: '高饵', category: 'bait', maxStack: 20, color: '#bfa658' },
  baitRareT1: { id: 'baitRareT1', name: '普通特制饵', shortName: '特饵1', category: 'bait', maxStack: 10, color: '#6ba3ad' },
  baitRareT2: { id: 'baitRareT2', name: '专家特制饵', shortName: '特饵2', category: 'bait', maxStack: 10, color: '#5e9c78' },
  baitRareT3: { id: 'baitRareT3', name: '大师特制饵', shortName: '特饵3', category: 'bait', maxStack: 10, color: '#cfa64c' },
  sharkBait: { id: 'sharkBait', name: '鲨鱼饵', shortName: '鲨饵', category: 'bait', maxStack: 5, color: '#b85a50' },
  nameTag: { id: 'nameTag', name: '名牌', shortName: '名牌', category: 'tool', maxStack: 10, color: '#cfc4a8' },
  paintBrush: { id: 'paintBrush', name: '油漆刷', shortName: '漆刷', category: 'tool', maxStack: 1, maxDurability: 80, color: '#c48f5a' },
  firework: { id: 'firework', name: '烟花', shortName: '烟花', category: 'tool', maxStack: 10, color: '#d46c50' },
  healingSalve: { id: 'healingSalve', name: '疗伤药膏', shortName: '药膏', category: 'food', maxStack: 10, color: '#8cb87a', hp: 35 },
  goodSalve: { id: 'goodSalve', name: '好药膏', shortName: '好药', category: 'food', maxStack: 10, color: '#78c49a', hp: 70 },
  simpleBomb: { id: 'simpleBomb', name: '简易炸弹', shortName: '炸弹', category: 'story', maxStack: 5, color: '#b55645' },
  keycard: { id: 'keycard', name: '门禁钥匙卡', shortName: '钥卡', category: 'story', maxStack: 5, color: '#6e9eb5' },
  boltCutter: { id: 'boltCutter', name: '断线钳', shortName: '钳子', category: 'story', maxStack: 1, color: '#a34a40' },
  ziplineTool: { id: 'ziplineTool', name: '滑索滑轮', shortName: '滑轮', category: 'armor', maxStack: 1, equipSlot: 'accessory', color: '#8ea3b0' },
  torch: { id: 'torch', name: '火把', shortName: '火把', category: 'tool', maxStack: 1, maxDurability: 100, color: '#d99338' },
  netCanister: { id: 'netCanister', name: '网弹', shortName: '网弹', category: 'ammo', maxStack: 10, color: '#b8b099' },

  // Tools & Weapons
  hookPlastic: { id: 'hookPlastic', name: '塑料钩子', shortName: '塑钩', category: 'tool', maxStack: 1, maxDurability: 30, color: '#95c4cc' },
  hookScrap: { id: 'hookScrap', name: '废铁钩子', shortName: '铁钩', category: 'tool', maxStack: 1, maxDurability: 60, color: '#b8ced6' },
  hookTitanium: { id: 'hookTitanium', name: '钛合金钩', shortName: '钛钩', category: 'tool', maxStack: 1, maxDurability: 160, color: '#d8e4ed' },
  axeStone: { id: 'axeStone', name: '石斧', shortName: '石斧', category: 'tool', maxStack: 1, maxDurability: 30, color: '#918c82' },
  axeMetal: { id: 'axeMetal', name: '金属斧', shortName: '铁斧', category: 'tool', maxStack: 1, maxDurability: 65, color: '#c4cdd4' },
  axeTitanium: { id: 'axeTitanium', name: '钛合金斧', shortName: '钛斧', category: 'tool', maxStack: 1, maxDurability: 150, color: '#dde8f0' },
  spearWood: { id: 'spearWood', name: '木矛', shortName: '木矛', category: 'weapon', maxStack: 1, maxDurability: 20, color: '#c4a472' },
  spearMetal: { id: 'spearMetal', name: '金属长矛', shortName: '铁矛', category: 'weapon', maxStack: 1, maxDurability: 45, color: '#dce5eb' },
  spearTitanium: { id: 'spearTitanium', name: '钛合金长矛', shortName: '钛矛', category: 'weapon', maxStack: 1, maxDurability: 110, color: '#e4eef5' },
  machete: { id: 'machete', name: '砍刀', shortName: '砍刀', category: 'weapon', maxStack: 1, maxDurability: 75, color: '#a8b5bd' },
  paddle: { id: 'paddle', name: '船桨', shortName: '桨', category: 'tool', maxStack: 1, maxDurability: 45, color: '#b08b5a' },
  bowWood: { id: 'bowWood', name: '木弓', shortName: '木弓', category: 'weapon', maxStack: 1, maxDurability: 45, color: '#a37b4b' },
  bowTitanium: { id: 'bowTitanium', name: '钛合金弓', shortName: '钛弓', category: 'weapon', maxStack: 1, maxDurability: 110, color: '#d0e0eb' },
  arrowStone: { id: 'arrowStone', name: '石箭', shortName: '石箭', category: 'ammo', maxStack: 30, color: '#9c9689' },
  arrowMetal: { id: 'arrowMetal', name: '金属箭', shortName: '铁箭', category: 'ammo', maxStack: 30, color: '#bcc7cf' },
  arrowTitanium: { id: 'arrowTitanium', name: '钛箭', shortName: '钛箭', category: 'ammo', maxStack: 30, color: '#dce8f0' },
  shovel: { id: 'shovel', name: '铲子', shortName: '铲', category: 'tool', maxStack: 1, maxDurability: 40, color: '#9ca3a8' },
  shears: { id: 'shears', name: '剪刀', shortName: '剪', category: 'tool', maxStack: 1, maxDurability: 45, color: '#b0b8bd' },
  sweepNet: { id: 'sweepNet', name: '捕虫网', shortName: '虫网', category: 'tool', maxStack: 1, maxDurability: 35, color: '#c4ba99' },
  netLauncher: { id: 'netLauncher', name: '网枪', shortName: '网枪', category: 'tool', maxStack: 1, maxDurability: 40, color: '#9e8860' },
  metalDetector: { id: 'metalDetector', name: '金属探测器', shortName: '探测', category: 'tool', maxStack: 1, maxDurability: 100, color: '#7ea89e' },

  // Power
  batterySimple: { id: 'batterySimple', name: '简易电池', shortName: '电池', category: 'power', maxStack: 5, color: '#6ea873' },
  batteryAdv: { id: 'batteryAdv', name: '高级电池', shortName: '高电', category: 'power', maxStack: 5, color: '#70a8d4' },

  // Armor & Equipment
  hatCaptain: { id: 'hatCaptain', name: '船长帽', shortName: '帽', category: 'armor', maxStack: 1, equipSlot: 'head', armorDefense: 0.05, color: '#425461' },
  headlamp: { id: 'headlamp', name: '头灯', shortName: '头灯', category: 'armor', maxStack: 1, equipSlot: 'head', armorDefense: 0.05, color: '#d4c37a' },
  headlampAdv: { id: 'headlampAdv', name: '高级头灯', shortName: '高灯', category: 'armor', maxStack: 1, equipSlot: 'head', armorDefense: 0.1, color: '#e6d891' },
  helmetLeather: { id: 'helmetLeather', name: '皮头盔', shortName: '皮盔', category: 'armor', maxStack: 1, equipSlot: 'head', armorDefense: 0.18, color: '#8f6244' },
  chestLeather: { id: 'chestLeather', name: '皮护甲', shortName: '皮甲', category: 'armor', maxStack: 1, equipSlot: 'body', armorDefense: 0.25, color: '#82573c' },
  greavesLeather: { id: 'greavesLeather', name: '皮护腿', shortName: '皮腿', category: 'armor', maxStack: 1, equipSlot: 'legs', armorDefense: 0.18, color: '#734b32' },
  backpackSmall: { id: 'backpackSmall', name: '小背包', shortName: '小包', category: 'armor', maxStack: 1, equipSlot: 'back', backpackBonus: 10, color: '#9c835c' },
  backpackLarge: { id: 'backpackLarge', name: '钛合金大背包', shortName: '大包', category: 'armor', maxStack: 1, equipSlot: 'back', backpackBonus: 15, color: '#a8b8c4' },
  flippers: { id: 'flippers', name: '脚蹼', shortName: '脚蹼', category: 'armor', maxStack: 1, equipSlot: 'feet', swimSpeedBonus: 0.45, color: '#588a96' },
  oxygenBottle: { id: 'oxygenBottle', name: '氧气瓶', shortName: '氧瓶', category: 'armor', maxStack: 1, equipSlot: 'accessory', oxygenBonus: 120, color: '#6ca0b8' },

  // Story
  recipeCard: { id: 'recipeCard', name: '菜谱卡片', shortName: '菜谱', category: 'story', maxStack: 10, color: '#dfd2b8' },
  antennaBlueprint: { id: 'antennaBlueprint', name: '天线蓝图', shortName: '蓝图', category: 'story', maxStack: 1, color: '#7ba6c4' },
  treasureSafe: { id: 'treasureSafe', name: '保险箱', shortName: '险箱', category: 'material', maxStack: 5, color: '#586066' },
};
