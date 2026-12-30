import type {
  BlueprintId,
  ContainerSlot,
  CraftRecipeId,
  ItemCategory,
  ItemId,
  ResearchMaterial,
  ResourceCost,
  SmelterRecipeId,
  StationKind,
} from './types.js';

// ---------------------------------------------------------------------------
// 1. Canonical Item Registry (Single Source of Truth)
// ---------------------------------------------------------------------------
export interface ItemDefinition {
  id: ItemId;
  name: string;
  shortName: string;
  category: ItemCategory;
  maxStack: number;
  maxDurability?: number;
  color: string;
}

export const ITEMS: Record<ItemId, ItemDefinition> = {
  // T0 Materials
  wood: { id: 'wood', name: '木板', shortName: '木', category: 'material', maxStack: 20, color: '#b89464' },
  plastic: { id: 'plastic', name: '塑料', shortName: '塑', category: 'material', maxStack: 20, color: '#7eb2bd' },
  leaf: { id: 'leaf', name: '棕榈叶', shortName: '叶', category: 'material', maxStack: 20, color: '#87ad61' },
  rope: { id: 'rope', name: '绳子', shortName: '绳', category: 'material', maxStack: 20, color: '#c2a673' },

  // T1 Materials
  scrap: { id: 'scrap', name: '废铁', shortName: '铁', category: 'material', maxStack: 20, color: '#8d9296' },
  nail: { id: 'nail', name: '钉子', shortName: '钉', category: 'material', maxStack: 20, color: '#a6abb0' },
  stone: { id: 'stone', name: '石头', shortName: '石', category: 'material', maxStack: 20, color: '#918c82' },
  sand: { id: 'sand', name: '沙子', shortName: '沙', category: 'material', maxStack: 20, color: '#ccb88a' },
  clay: { id: 'clay', name: '黏土', shortName: '黏', category: 'material', maxStack: 20, color: '#b07b63' },
  brick: { id: 'brick', name: '干砖', shortName: '砖', category: 'material', maxStack: 20, color: '#bf6c54' },
  metalOre: { id: 'metalOre', name: '金属矿', shortName: '矿', category: 'material', maxStack: 20, color: '#7a8a99' },
  copperOre: { id: 'copperOre', name: '铜矿', shortName: '铜矿', category: 'material', maxStack: 20, color: '#c4835b' },
  metalIngot: { id: 'metalIngot', name: '金属锭', shortName: '锭', category: 'material', maxStack: 20, color: '#cfd6db' },
  copperIngot: { id: 'copperIngot', name: '铜锭', shortName: '铜锭', category: 'material', maxStack: 20, color: '#d99364' },
  glass: { id: 'glass', name: '玻璃', shortName: '玻', category: 'material', maxStack: 20, color: '#a8dbe3' },
  circuit: { id: 'circuit', name: '电路板', shortName: '路', category: 'material', maxStack: 20, color: '#79b879' },

  // Food
  rawMeat: { id: 'rawMeat', name: '生肉', shortName: '生肉', category: 'food', maxStack: 20, color: '#c97165' },
  cookedMeat: { id: 'cookedMeat', name: '烤肉', shortName: '烤肉', category: 'food', maxStack: 20, color: '#e0a958' },

  // Tools & Weapons (non-stackable, shatter at 0 durability)
  hookPlastic: {
    id: 'hookPlastic',
    name: '塑料钩子',
    shortName: '塑钩',
    category: 'tool',
    maxStack: 1,
    maxDurability: 30,
    color: '#95c4cc',
  },
  hookScrap: {
    id: 'hookScrap',
    name: '废铁钩子',
    shortName: '铁钩',
    category: 'tool',
    maxStack: 1,
    maxDurability: 60,
    color: '#b8ced6',
  },
  spearWood: {
    id: 'spearWood',
    name: '木矛',
    shortName: '木矛',
    category: 'weapon',
    maxStack: 1,
    maxDurability: 20,
    color: '#c4a472',
  },
  spearMetal: {
    id: 'spearMetal',
    name: '金属长矛',
    shortName: '铁矛',
    category: 'weapon',
    maxStack: 1,
    maxDurability: 45,
    color: '#dce5eb',
  },
};

// ---------------------------------------------------------------------------
// 2. Canonical Build, Repair & Demolish Costs (NO hardcoded numbers elsewhere!)
// ---------------------------------------------------------------------------
export const BUILD_COSTS = {
  foundation_build: { wood: 2, plastic: 2 } as ResourceCost,
  foundation_repair: { wood: 1 } as ResourceCost,
  grill: { wood: 2, leaf: 2 } as ResourceCost,
  purifier: { wood: 2, plastic: 4, leaf: 2 } as ResourceCost,
  chest: { wood: 6, plastic: 4 } as ResourceCost,
  researchTable: { wood: 10, plastic: 6, scrap: 2 } as ResourceCost,
  net: { wood: 6, plastic: 4, rope: 4, nail: 2 } as ResourceCost,
  smelter: { brick: 4, scrap: 2, wood: 6, nail: 2 } as ResourceCost,
  grillAdv: { wood: 6, metalIngot: 2, scrap: 2, nail: 2 } as ResourceCost,
  purifierAdv: { wood: 6, glass: 2, metalIngot: 2, plastic: 4 } as ResourceCost,
} as const;

/** Unified lookup keyed by BuildMode / StationKind / 'repair' */
export const COSTS: Record<'tile' | 'repair' | StationKind, ResourceCost> = {
  tile: BUILD_COSTS.foundation_build,
  repair: BUILD_COSTS.foundation_repair,
  grill: BUILD_COSTS.grill,
  purifier: BUILD_COSTS.purifier,
  storageSmall: BUILD_COSTS.chest,
  researchTable: BUILD_COSTS.researchTable,
  net: BUILD_COSTS.net,
  smelter: BUILD_COSTS.smelter,
  grillAdv: BUILD_COSTS.grillAdv,
  purifierAdv: BUILD_COSTS.purifierAdv,
};

/** Demolish refund rule: 50% rounded down per ingredient (min 1 wood for tiles). */
export const DEMOLISH_CONFIG = {
  refundRatio: 0.5,
  minTileCount: 1, // Cannot demolish the very last raft tile
  label: '返还原价 50%（向下取整）',
} as const;

/** Station fuel options shared across grill / grillAdv / purifier / purifierAdv */
export const STATION_FUEL_OPTIONS: ReadonlyArray<{ type: 'wood' | 'leaf'; qty: number }> = [
  { type: 'wood', qty: 1 },
  { type: 'leaf', qty: 2 },
];

export function formatFuelOptionsText(): string {
  return STATION_FUEL_OPTIONS.map((o) => `${o.qty}${ITEMS[o.type].name}`).join(' 或 ');
}

export function computeDemolishRefund(cost: ResourceCost): ResourceCost {
  const out: ResourceCost = {};
  for (const [id, need] of Object.entries(cost) as Array<[ItemId, number]>) {
    if (!need || need <= 0) continue;
    const amt = Math.floor(need * DEMOLISH_CONFIG.refundRatio);
    if (amt > 0) out[id] = amt;
  }
  if (Object.keys(out).length === 0) {
    // Fallback so single-item cheap stations still return 1 of their first ingredient
    const first = (Object.entries(cost) as Array<[ItemId, number]>).find(([, v]) => v > 0);
    if (first) out[first[0]] = 1;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3. Station Metadata (dynamically references fuel config!)
// ---------------------------------------------------------------------------
export const STATION_META: Record<
  StationKind,
  { name: string; short: string; desc: string; blueprint?: BlueprintId; walkable?: boolean }
> = {
  grill: {
    name: '简易烤架',
    short: '烤架',
    desc: `耗 ${formatFuelOptionsText()} 燃料，8s 烤熟 (+38饱食 +8生命)`,
  },
  purifier: {
    name: '简易净水器',
    short: '净水',
    desc: `耗 ${formatFuelOptionsText()} 燃料，8s 蒸馏 (+28水分 +4生命)`,
  },
  storageSmall: {
    name: '小型储物箱',
    short: '储物箱',
    desc: '12 格共享实体储物箱，按 E 双栏存取',
  },
  researchTable: {
    name: '研究台',
    short: '研究台',
    desc: '大件消耗目标 · 提交新材料解锁全队蓝图',
  },
  net: {
    name: '收集网',
    short: '收集网',
    desc: '自动拦截半径1.35格漂流物 (上限10件)',
    blueprint: 'net',
    walkable: true,
  },
  smelter: {
    name: '简易熔炉',
    short: '熔炉',
    desc: '耗木板烧炼金属锭/铜锭/玻璃',
    blueprint: 'smelter',
  },
  grillAdv: {
    name: '高级烤架',
    short: '高烤架',
    desc: `双倍容量，耗 ${formatFuelOptionsText()} 燃料，6s 烤熟 (+46饱食 +12生命)`,
    blueprint: 'grillAdv',
  },
  purifierAdv: {
    name: '高级净水器',
    short: '高净水',
    desc: `耗 ${formatFuelOptionsText()} 燃料，5.5s 蒸馏 (+38水分 +8生命)`,
    blueprint: 'purifierAdv',
  },
};

// ---------------------------------------------------------------------------
// 4. Research Matrix & Crafting / Smelter Recipes
// ---------------------------------------------------------------------------
export const RESEARCH_ITEMS: ReadonlyArray<{
  id: ResearchMaterial;
  unlocksText: string;
}> = [
  { id: 'rope', unlocksText: '收集网 · 废铁钩/金属长矛前置' },
  { id: 'scrap', unlocksText: '熔炉/废铁钩前置' },
  { id: 'nail', unlocksText: '收集网/熔炉材料解锁记录' },
  { id: 'stone', unlocksText: '石锚前置 (后续阶段)' },
  { id: 'brick', unlocksText: '简易熔炉' },
  { id: 'metalIngot', unlocksText: '金属长矛 · 高级烤架' },
  { id: 'glass', unlocksText: '高级净水器' },
  { id: 'copperIngot', unlocksText: '电路板 (后续雷达前置)' },
];

export const BLUEPRINT_REQUIREMENTS: Record<BlueprintId, ResearchMaterial[]> = {
  net: ['rope'],
  smelter: ['brick', 'scrap'],
  grillAdv: ['metalIngot'],
  purifierAdv: ['glass'],
  hookScrap: ['scrap', 'rope'],
  spearMetal: ['metalIngot', 'rope'],
  circuit: ['copperIngot'],
};

export const CRAFT_RECIPES: ReadonlyArray<{
  id: CraftRecipeId;
  name: string;
  desc: string;
  cost: ResourceCost;
  outputItem: ItemId;
  outputQty: number;
  blueprint?: BlueprintId;
}> = [
  {
    id: 'rope',
    name: '绳子',
    desc: '棕榈叶编织的基础耗材',
    cost: { leaf: 2 },
    outputItem: 'rope',
    outputQty: 1,
  },
  {
    id: 'hookPlastic',
    name: '塑料钩子',
    desc: '耐久 30 次捞取 · 归零直接碎裂',
    cost: { plastic: 2, leaf: 2 },
    outputItem: 'hookPlastic',
    outputQty: 1,
  },
  {
    id: 'spearWood',
    name: '木矛',
    desc: '1 伤 / 耐久 20 次有效击打',
    cost: { wood: 8, rope: 2 },
    outputItem: 'spearWood',
    outputQty: 1,
  },
  {
    id: 'nail',
    name: '钉子 ×2',
    desc: '废铁锻造铁钉',
    cost: { scrap: 1 },
    outputItem: 'nail',
    outputQty: 2,
  },
  {
    id: 'brick',
    name: '干砖',
    desc: '黏土与沙子压制，研究解锁熔炉',
    cost: { clay: 2, sand: 2 },
    outputItem: 'brick',
    outputQty: 1,
  },
  {
    id: 'hookScrap',
    name: '废铁钩子',
    desc: '射程更远 / 耐久 60 次',
    cost: { scrap: 2, rope: 2, wood: 2, nail: 1 },
    outputItem: 'hookScrap',
    outputQty: 1,
    blueprint: 'hookScrap',
  },
  {
    id: 'spearMetal',
    name: '金属长矛',
    desc: '2 伤 / 耐久 45 次有效击打',
    cost: { metalIngot: 2, rope: 2, wood: 4 },
    outputItem: 'spearMetal',
    outputQty: 1,
    blueprint: 'spearMetal',
  },
  {
    id: 'circuit',
    name: '电路板',
    desc: '后期雷达与电子设备组件',
    cost: { copperIngot: 2, plastic: 2, scrap: 1 },
    outputItem: 'circuit',
    outputQty: 1,
    blueprint: 'circuit',
  },
];

export const SMELTER_RECIPES: Record<
  SmelterRecipeId,
  { id: SmelterRecipeId; name: string; input: ResourceCost; outputKey: ItemId; duration: number }
> = {
  metalIngot: {
    id: 'metalIngot',
    name: '金属锭',
    input: { metalOre: 1, wood: 2 },
    outputKey: 'metalIngot',
    duration: 12.0,
  },
  copperIngot: {
    id: 'copperIngot',
    name: '铜锭',
    input: { copperOre: 1, wood: 2 },
    outputKey: 'copperIngot',
    duration: 12.0,
  },
  glass: {
    id: 'glass',
    name: '玻璃',
    input: { sand: 1, wood: 1 },
    outputKey: 'glass',
    duration: 8.0,
  },
};

export const SMELTER_RECIPE_ORDER: ReadonlyArray<SmelterRecipeId> = [
  'metalIngot',
  'copperIngot',
  'glass',
];

// ---------------------------------------------------------------------------
// 5. Pure Inventory / Deficit / Formatting Helpers (Server + Client Shared)
// ---------------------------------------------------------------------------
export interface CostDeficit {
  itemId: ItemId;
  have: number;
  need: number;
  missing: number;
}

export function isBlueprintUnlocked(
  bp: BlueprintId | undefined,
  researched: ReadonlySet<ResearchMaterial> | ReadonlyArray<ResearchMaterial>
): boolean {
  if (!bp) return true;
  const reqs = BLUEPRINT_REQUIREMENTS[bp];
  if (Array.isArray(researched)) {
    return reqs.every((r) => researched.includes(r));
  }
  const set = researched as ReadonlySet<ResearchMaterial>;
  return reqs.every((r) => set.has(r));
}

export function countItemInSlots(slots: ReadonlyArray<ContainerSlot>, itemId: ItemId): number {
  let sum = 0;
  for (const s of slots) {
    if (s && s.itemId === itemId) sum += s.qty;
  }
  return sum;
}

export function computeCostDeficits(
  slots: ReadonlyArray<ContainerSlot>,
  cost: ResourceCost
): CostDeficit[] {
  const out: CostDeficit[] = [];
  for (const [id, need] of Object.entries(cost) as Array<[ItemId, number]>) {
    if (!need || need <= 0) continue;
    const have = countItemInSlots(slots, id);
    if (have < need) {
      out.push({ itemId: id, have, need, missing: need - have });
    }
  }
  return out;
}

export function formatDeficitsShort(deficits: ReadonlyArray<CostDeficit>): string {
  return deficits.map((d) => `${ITEMS[d.itemId].name} x${d.missing}`).join('、');
}

export function formatCostHaveNeed(
  slots: ReadonlyArray<ContainerSlot>,
  cost: ResourceCost
): string {
  return (Object.entries(cost) as Array<[ItemId, number]>)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${ITEMS[k].name} ${countItemInSlots(slots, k)}/${v}`)
    .join(' · ');
}

export function formatRefundText(refund: ResourceCost): string {
  return (Object.entries(refund) as Array<[ItemId, number]>)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${ITEMS[k].name} +${v}`)
    .join(' · ');
}

export function canAffordSlots(slots: ReadonlyArray<ContainerSlot>, cost: ResourceCost): boolean {
  return computeCostDeficits(slots, cost).length === 0;
}

export function canFitInSlots(
  slots: ReadonlyArray<ContainerSlot>,
  itemId: ItemId,
  qty: number
): boolean {
  const def = ITEMS[itemId];
  let remain = qty;
  if (def.maxStack > 1) {
    for (const s of slots) {
      if (s && s.itemId === itemId && s.qty < def.maxStack) {
        remain -= def.maxStack - s.qty;
        if (remain <= 0) return true;
      }
    }
  }
  for (const s of slots) {
    if (s === null) {
      remain -= def.maxStack;
      if (remain <= 0) return true;
    }
  }
  return remain <= 0;
}

export function insertIntoSlots(
  slots: ContainerSlot[],
  itemId: ItemId,
  qty: number,
  durability?: number
): number {
  const def = ITEMS[itemId];
  if (qty <= 0) return 0;
  let remain = qty;

  if (def.maxStack > 1) {
    for (const s of slots) {
      if (s && s.itemId === itemId && s.qty < def.maxStack) {
        const take = Math.min(remain, def.maxStack - s.qty);
        s.qty += take;
        remain -= take;
        if (remain <= 0) return qty;
      }
    }
  }

  for (let i = 0; i < slots.length && remain > 0; i++) {
    if (slots[i] !== null) continue;
    const take = Math.min(remain, def.maxStack);
    slots[i] =
      def.maxDurability !== undefined
        ? {
            itemId,
            qty: 1,
            durability: durability ?? def.maxDurability,
            maxDurability: def.maxDurability,
          }
        : { itemId, qty: take };
    remain -= take;
  }

  return qty - remain;
}

export function consumeFromSlots(slots: ContainerSlot[], cost: ResourceCost): boolean {
  if (!canAffordSlots(slots, cost)) return false;
  for (const [id, need] of Object.entries(cost) as Array<[ItemId, number]>) {
    let remain = need;
    for (let i = slots.length - 1; i >= 0 && remain > 0; i--) {
      const s = slots[i];
      if (!s || s.itemId !== id) continue;
      const take = Math.min(remain, s.qty);
      s.qty -= take;
      remain -= take;
      if (s.qty <= 0) slots[i] = null;
    }
  }
  return true;
}

export function formatCostCompact(cost: ResourceCost): string {
  return (Object.entries(cost) as Array<[ItemId, number]>)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${v}${ITEMS[k].shortName}`)
    .join('');
}

export function findAvailableFuel(
  slots: ReadonlyArray<ContainerSlot>
): { type: 'wood' | 'leaf'; qty: number } | null {
  for (const opt of STATION_FUEL_OPTIONS) {
    if (countItemInSlots(slots, opt.type) >= opt.qty) return opt;
  }
  return null;
}

export function canFitAllItems(
  slots: ReadonlyArray<ContainerSlot>,
  items: ReadonlyArray<[ItemId, number]>
): boolean {
  const clone: ContainerSlot[] = slots.map((s) => (s ? { ...s } : null));
  for (const [id, qty] of items) {
    if (insertIntoSlots(clone, id, qty) < qty) return false;
  }
  return true;
}
