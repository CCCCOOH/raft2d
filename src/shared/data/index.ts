import type {
  BlueprintId,
  ContainerSlot,
  ItemId,
  ResearchMaterial,
  ResourceCost,
} from '../types.js';
import { ITEMS } from './items.js';
import { BLUEPRINT_REQUIREMENTS, DEMOLISH_CONFIG } from './recipes.js';
import { STATION_FUEL_OPTIONS } from './stations.js';

export * from './items.js';
export * from './stations.js';
export * from './recipes.js';
export * from './biomes.js';
export * from './enemies.js';
export * from './story.js';

export interface CostDeficit {
  itemId: ItemId;
  have: number;
  need: number;
  missing: number;
}

export function computeDemolishRefund(cost: ResourceCost): ResourceCost {
  const out: ResourceCost = {};
  for (const [id, need] of Object.entries(cost) as Array<[ItemId, number]>) {
    if (!need || need <= 0) continue;
    const amt = Math.floor(need * DEMOLISH_CONFIG.refundRatio);
    if (amt > 0) out[id] = amt;
  }
  if (Object.keys(out).length === 0) {
    const first = (Object.entries(cost) as Array<[ItemId, number]>).find(([, v]) => v > 0);
    if (first) out[first[0]] = 1;
  }
  return out;
}

export function isBlueprintUnlocked(
  bp: BlueprintId | undefined,
  researched: ReadonlySet<ResearchMaterial> | ReadonlyArray<ResearchMaterial>,
  storyUnlocked?: ReadonlySet<BlueprintId> | ReadonlyArray<BlueprintId>
): boolean {
  if (!bp) return true;
  if (storyUnlocked) {
    const has = Array.isArray(storyUnlocked)
      ? storyUnlocked.includes(bp)
      : (storyUnlocked as ReadonlySet<BlueprintId>).has(bp);
    if (has) return true;
  }
  const reqs = BLUEPRINT_REQUIREMENTS[bp];
  if (!reqs) return true;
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
  durability?: number,
  charge?: number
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
            ...(charge !== undefined ? { charge } : {}),
          }
        : def.category === 'power'
          ? { itemId, qty: take, charge: charge ?? 100 }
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
  items: ReadonlyArray<readonly [ItemId, number]>
): boolean {
  const clone: ContainerSlot[] = slots.map((s) => (s ? { ...s } : null));
  for (const [id, qty] of items) {
    if (insertIntoSlots(clone, id, qty) < qty) return false;
  }
  return true;
}
