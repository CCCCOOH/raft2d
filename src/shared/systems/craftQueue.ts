import {
  COOKING_RECIPES,
  CRAFT_RECIPES,
  ITEMS,
  SMELTER_RECIPES,
  computeCostDeficits,
  isBlueprintUnlocked,
  type CostDeficit,
  type CraftRecipeDef,
} from '../data/index.js';
import type {
  BlueprintId,
  ContainerSlot,
  ItemId,
  ResearchMaterial,
  ResourceCost,
  StationKind,
} from '../types.js';

export const CRAFT_QUEUE_MAX_PER_RECIPE = 99;
export const CRAFT_QUEUE_MAX_ENTRIES = 48;

export interface CraftQueueEntry {
  recipeId: string;
  qty: number;
}

export type CraftDependencyTarget =
  | {
      kind: 'craft';
      tab: 'craft';
      recipeId: string;
      name: string;
      outputQty: number;
    }
  | {
      kind: 'smelter';
      tab: 'build';
      recipeId: string;
      stationKind: StationKind;
      name: string;
    }
  | {
      kind: 'cooking';
      tab: 'build';
      recipeId: string;
      stationKind: StationKind;
      name: string;
    };

const CRAFT_RECIPE_BY_ID = new Map<string, CraftRecipeDef>(CRAFT_RECIPES.map((r) => [r.id, r]));
const CRAFT_RECIPE_BY_OUTPUT = new Map<ItemId, CraftRecipeDef>();
for (const rec of CRAFT_RECIPES) {
  if (!CRAFT_RECIPE_BY_OUTPUT.has(rec.outputItem)) CRAFT_RECIPE_BY_OUTPUT.set(rec.outputItem, rec);
}

/** Resolve where an ingredient can be crafted/produced (dependency auto-jump SSOT). */
export function resolveCraftDependency(itemId: ItemId): CraftDependencyTarget | null {
  const craft = CRAFT_RECIPE_BY_OUTPUT.get(itemId);
  if (craft) {
    return {
      kind: 'craft',
      tab: 'craft',
      recipeId: craft.id,
      name: craft.name,
      outputQty: craft.outputQty,
    };
  }
  for (const rec of Object.values(SMELTER_RECIPES)) {
    if (rec.outputKey === itemId) {
      return {
        kind: 'smelter',
        tab: 'build',
        recipeId: rec.id,
        stationKind: 'smelter',
        name: rec.name,
      };
    }
  }
  for (const rec of COOKING_RECIPES) {
    if (rec.output === itemId) {
      return {
        kind: 'cooking',
        tab: 'build',
        recipeId: rec.id,
        stationKind: rec.station,
        name: rec.name,
      };
    }
  }
  return null;
}

export function sanitizeCraftQueue(raw: unknown): CraftQueueEntry[] {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(data)) return [];
  const out: CraftQueueEntry[] = [];
  const seen = new Set<string>();
  for (const item of data) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { recipeId?: unknown; qty?: unknown };
    if (typeof rec.recipeId !== 'string' || !CRAFT_RECIPE_BY_ID.has(rec.recipeId)) continue;
    if (seen.has(rec.recipeId)) continue;
    const qtyRaw = typeof rec.qty === 'number' && Number.isFinite(rec.qty) ? Math.floor(rec.qty) : 1;
    const qty = Math.max(1, Math.min(CRAFT_QUEUE_MAX_PER_RECIPE, qtyRaw));
    out.push({ recipeId: rec.recipeId, qty });
    seen.add(rec.recipeId);
    if (out.length >= CRAFT_QUEUE_MAX_ENTRIES) break;
  }
  return out;
}

export function parseCraftQueue(raw: string | null | undefined): CraftQueueEntry[] {
  if (!raw) return [];
  return sanitizeCraftQueue(raw);
}

export function addCraftQueueEntry(
  queue: ReadonlyArray<CraftQueueEntry>,
  recipeId: string,
  delta = 1
): CraftQueueEntry[] {
  const rec = CRAFT_RECIPE_BY_ID.get(recipeId);
  if (!rec) return queue.map((e) => ({ ...e }));
  const out = queue.map((e) => ({ ...e }));
  const existing = out.find((e) => e.recipeId === recipeId);
  if (existing) {
    existing.qty = Math.max(1, Math.min(CRAFT_QUEUE_MAX_PER_RECIPE, existing.qty + delta));
  } else if (delta > 0 && out.length < CRAFT_QUEUE_MAX_ENTRIES) {
    out.push({ recipeId, qty: Math.min(CRAFT_QUEUE_MAX_PER_RECIPE, Math.max(1, delta)) });
  }
  return out;
}

export function setCraftQueueQty(
  queue: ReadonlyArray<CraftQueueEntry>,
  recipeId: string,
  qty: number
): CraftQueueEntry[] {
  const next = Math.floor(qty);
  if (next <= 0) return removeCraftQueueEntry(queue, recipeId);
  const out: CraftQueueEntry[] = [];
  for (const e of queue) {
    if (e.recipeId === recipeId) {
      out.push({ recipeId, qty: Math.min(CRAFT_QUEUE_MAX_PER_RECIPE, next) });
    } else {
      out.push({ ...e });
    }
  }
  return out;
}

export function removeCraftQueueEntry(
  queue: ReadonlyArray<CraftQueueEntry>,
  recipeId: string
): CraftQueueEntry[] {
  return queue.filter((e) => e.recipeId !== recipeId).map((e) => ({ ...e }));
}

export interface CraftQueueRequirement {
  itemId: ItemId;
  need: number;
  have: number;
  missing: number;
}

export interface CraftQueuePlanEntry {
  recipeId: string;
  qty: number;
  recipe: CraftRecipeDef;
  unlocked: boolean;
  totalCost: ResourceCost;
  /** Material snapshot after earlier queue entries have reserved what they need. */
  requirements: CraftQueueRequirement[];
  deficits: CostDeficit[];
  craftable: boolean;
}

export interface CraftQueuePlan {
  entries: CraftQueuePlanEntry[];
  totalQty: number;
  totalCost: ResourceCost;
  /** Aggregate deficits of the whole queue compared against current carried inventory. */
  deficits: CostDeficit[];
}

export interface CraftQueuePlanOptions {
  isCreative?: boolean;
  researched?: ReadonlyArray<ResearchMaterial>;
  unlockedBlueprints?: ReadonlyArray<BlueprintId>;
}

function scaleCost(cost: ResourceCost, qty: number): ResourceCost {
  const out: ResourceCost = {};
  for (const [id, need] of Object.entries(cost) as Array<[ItemId, number]>) {
    if (!need || need <= 0) continue;
    out[id] = need * qty;
  }
  return out;
}

function addCosts(a: ResourceCost, b: ResourceCost): ResourceCost {
  const out: ResourceCost = { ...a };
  for (const [id, need] of Object.entries(b) as Array<[ItemId, number]>) {
    if (!need || need <= 0) continue;
    out[id] = (out[id] ?? 0) + need;
  }
  return out;
}

/**
 * Build the crafting queue plan: aggregate material deficits for the whole queue plus
 * per-entry reservation so the player can see exactly what is still missing at each step.
 */
export function computeCraftQueuePlan(
  queue: ReadonlyArray<CraftQueueEntry>,
  inventory: ReadonlyArray<ContainerSlot>,
  opts: CraftQueuePlanOptions = {}
): CraftQueuePlan {
  const isCreative = Boolean(opts.isCreative);
  const pool = new Map<ItemId, number>();
  for (const slot of inventory) {
    if (!slot) continue;
    pool.set(slot.itemId, (pool.get(slot.itemId) ?? 0) + slot.qty);
  }

  const entries: CraftQueuePlanEntry[] = [];
  let totalCost: ResourceCost = {};
  let totalQty = 0;

  for (const q of queue) {
    const recipe = CRAFT_RECIPE_BY_ID.get(q.recipeId);
    if (!recipe) continue;
    const qty = Math.max(1, Math.min(CRAFT_QUEUE_MAX_PER_RECIPE, Math.floor(q.qty)));
    const unlocked =
      isCreative ||
      opts.researched === undefined ||
      isBlueprintUnlocked(recipe.blueprint, opts.researched, opts.unlockedBlueprints ?? []);

    const entryCost = scaleCost(recipe.cost, qty);
    totalCost = addCosts(totalCost, entryCost);
    totalQty += qty;

    const requirements: CraftQueueRequirement[] = [];
    const deficits: CostDeficit[] = [];
    for (const [id, need] of Object.entries(entryCost) as Array<[ItemId, number]>) {
      if (!need || need <= 0) continue;
      if (isCreative) {
        requirements.push({ itemId: id, need, have: need, missing: 0 });
        continue;
      }
      const available = pool.get(id) ?? 0;
      const used = Math.min(available, need);
      const missing = need - used;
      pool.set(id, available - used);
      requirements.push({ itemId: id, need, have: available, missing });
      if (missing > 0) {
        deficits.push({ itemId: id, have: available, need, missing });
      }
    }

    entries.push({
      recipeId: recipe.id,
      qty,
      recipe,
      unlocked,
      totalCost: entryCost,
      requirements,
      deficits,
      craftable: unlocked && deficits.length === 0,
    });
  }

  const aggregateDeficits = isCreative ? [] : computeCostDeficits(inventory, totalCost);
  return { entries, totalQty, totalCost, deficits: aggregateDeficits };
}

export function formatCraftQueueSummary(plan: CraftQueuePlan): string {
  if (plan.totalQty <= 0) return '队列为空 · 在配方卡片点击「入队」提前规划';
  if (plan.deficits.length === 0) return '队列材料齐备，可直接制作';
  return `队列还差：${plan.deficits
    .map((d) => `${ITEMS[d.itemId].name} ×${d.missing}`)
    .join('、')}`;
}

// ---------------------------------------------------------------------------
// Quick-Craft Pinned Slot Bar (SSOT helpers, persisted locally on client)
// ---------------------------------------------------------------------------

export const QUICK_CRAFT_MAX_SLOTS = 6;

export interface QuickCraftSlotStatus {
  recipeId: string;
  recipe: CraftRecipeDef;
  unlocked: boolean;
  requirements: CraftQueueRequirement[];
  deficits: CostDeficit[];
  craftable: boolean;
}

export function getCraftRecipeById(recipeId: string): CraftRecipeDef | undefined {
  return CRAFT_RECIPE_BY_ID.get(recipeId);
}

export function sanitizeQuickCraftSlots(raw: unknown): string[] {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(data)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of data) {
    if (typeof item !== 'string') continue;
    if (!CRAFT_RECIPE_BY_ID.has(item) || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= QUICK_CRAFT_MAX_SLOTS) break;
  }
  return out;
}

export function parseQuickCraftSlots(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return sanitizeQuickCraftSlots(raw);
}

export function toggleQuickCraftSlot(
  slots: ReadonlyArray<string>,
  recipeId: string
): { slots: string[]; added: boolean; full: boolean } {
  if (!CRAFT_RECIPE_BY_ID.has(recipeId)) {
    return { slots: sanitizeQuickCraftSlots(slots), added: false, full: false };
  }
  const clean = sanitizeQuickCraftSlots(slots);
  const existingIdx = clean.indexOf(recipeId);
  if (existingIdx >= 0) {
    clean.splice(existingIdx, 1);
    return { slots: clean, added: false, full: false };
  }
  if (clean.length >= QUICK_CRAFT_MAX_SLOTS) {
    return { slots: clean, added: false, full: true };
  }
  clean.push(recipeId);
  return { slots: clean, added: true, full: false };
}

export function removeQuickCraftSlot(slots: ReadonlyArray<string>, recipeId: string): string[] {
  return sanitizeQuickCraftSlots(slots).filter((id) => id !== recipeId);
}

export function moveQuickCraftSlot(
  slots: ReadonlyArray<string>,
  fromIndex: number,
  toIndex: number
): string[] {
  const clean = sanitizeQuickCraftSlots(slots);
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= clean.length ||
    toIndex >= clean.length ||
    fromIndex === toIndex
  ) {
    return clean;
  }
  const [item] = clean.splice(fromIndex, 1);
  clean.splice(toIndex, 0, item);
  return clean;
}

export function evaluateQuickCraftSlots(
  slots: ReadonlyArray<string>,
  inventory: ReadonlyArray<ContainerSlot>,
  opts: CraftQueuePlanOptions = {}
): QuickCraftSlotStatus[] {
  const isCreative = Boolean(opts.isCreative);
  const out: QuickCraftSlotStatus[] = [];
  for (const recipeId of sanitizeQuickCraftSlots(slots)) {
    const recipe = CRAFT_RECIPE_BY_ID.get(recipeId);
    if (!recipe) continue;
    const unlocked =
      isCreative ||
      opts.researched === undefined ||
      isBlueprintUnlocked(recipe.blueprint, opts.researched, opts.unlockedBlueprints ?? []);
    const deficits = isCreative ? [] : computeCostDeficits(inventory, recipe.cost);
    const requirements: CraftQueueRequirement[] = [];
    for (const [id, need] of Object.entries(recipe.cost) as Array<[ItemId, number]>) {
      if (!need || need <= 0) continue;
      if (isCreative) {
        requirements.push({ itemId: id, need, have: need, missing: 0 });
      } else {
        let have = 0;
        for (const slot of inventory) {
          if (slot && slot.itemId === id) have += slot.qty;
        }
        requirements.push({ itemId: id, need, have, missing: Math.max(0, need - have) });
      }
    }
    out.push({
      recipeId,
      recipe,
      unlocked,
      requirements,
      deficits,
      craftable: unlocked && deficits.length === 0,
    });
  }
  return out;
}
