import type { ContainerSlot } from './types.js';
import { ITEMS, STATION_FUEL_OPTIONS } from './recipes.js';

export * from './recipes.js';

// ---------------------------------------------------------------------------
// 1. Container & Stack Limits
// ---------------------------------------------------------------------------
export const CONTAINER_CONFIG = {
  HOTBAR_SLOTS: 10, // indices 0..9
  BACKPACK_SLOTS: 20, // indices 10..29
  PLAYER_TOTAL_SLOTS: 30,
  CHEST_SMALL_SLOTS: 12, // 3x4 grid
  DEFAULT_MATERIAL_STACK: 20,
  DEFAULT_FOOD_STACK: 20,
  TOOL_STACK: 1,
} as const;

// ---------------------------------------------------------------------------
// 2. Tool & Weapon Performance
// ---------------------------------------------------------------------------
export const HOOK_STATS = {
  hookPlastic: {
    name: ITEMS.hookPlastic.name,
    minDist: 2.4,
    maxDist: 14.5,
    chargeRate: 14.0,
    flySpeed: 18.5,
    reelSpeed: 11.2,
    fastReelSpeed: 16.5,
    snagRadius: 0.98,
    maxSnag: 3,
    maxDurability: ITEMS.hookPlastic.maxDurability!,
  },
  hookScrap: {
    name: ITEMS.hookScrap.name,
    minDist: 2.4,
    maxDist: 17.5,
    chargeRate: 17.5,
    flySpeed: 21.5,
    reelSpeed: 14.5,
    fastReelSpeed: 21.0,
    snagRadius: 1.18,
    maxSnag: 5,
    maxDurability: ITEMS.hookScrap.maxDurability!,
  },
} as const;

export const SPEAR_STATS = {
  spearWood: {
    name: ITEMS.spearWood.name,
    damage: 1,
    cooldown: 0.36,
    range: 3.1,
    staggerHits: 4,
    maxDurability: ITEMS.spearWood.maxDurability!,
  },
  spearMetal: {
    name: ITEMS.spearMetal.name,
    damage: 2,
    cooldown: 0.30,
    range: 3.7,
    staggerHits: 3,
    maxDurability: ITEMS.spearMetal.maxDurability!,
  },
} as const;

// ---------------------------------------------------------------------------
// 3. Ocean Spawn & Economy Tuning (Strict Raft-like Scarcity)
// ---------------------------------------------------------------------------
export const ECONOMY_CONFIG = {
  MAX_DEBRIS_ON_SCREEN: 10,
  INITIAL_SEED_DEBRIS: 7,
  SPAWN_INTERVAL_MIN: 2.5,
  SPAWN_INTERVAL_MAX: 4.0,
  SPAWN_BATCH_MIN: 1,
  SPAWN_BATCH_MAX: 2,
  getSpawnRateScale(playerCount: number): number {
    return 1 + (Math.max(1, playerCount) - 1) * 0.5;
  },
  WEIGHTS: {
    wood: 0.35,
    plastic: 0.35,
    leaf: 0.20,
    barrel: 0.10,
  },
  DRIFT_SPEED_MIN: 0.85,
  DRIFT_SPEED_MAX: 1.25,
  DRIFT_SPAWN_Z: -20,
  DRIFT_DESPAWN_Z: 21,
  DRIFT_SPREAD_X: 11.5,
  OCEAN_DRIFT_SCROLL: 1.05,
  STATION_FUEL_OPTIONS,
  NET_CAPACITY: 10,
  NET_INTERCEPT_RADIUS: 1.35,
} as const;

// ---------------------------------------------------------------------------
// 4. Survival Pacing
// ---------------------------------------------------------------------------
export const SURVIVAL_CONFIG = {
  PLAYER_MAX_HP: 100,
  PLAYER_MAX_HUNGER: 100,
  PLAYER_MAX_THIRST: 100,
  THIRST_DRAIN_PER_SEC: 100 / 420,
  HUNGER_DRAIN_PER_SEC: 100 / 660,
  STARVE_HP_DRAIN_PER_SEC: 1.5,
  DEHYDRATE_HP_DRAIN_PER_SEC: 2.0,
  REGEN_THRESHOLD: 78,
  REGEN_HP_PER_SEC: 0.65,
  WATER_THIRST: 28,
  WATER_HP: 4,
  WATER_ADV_THIRST: 38,
  WATER_ADV_HP: 8,
  COOKED_MEAT_HUNGER: 38,
  COOKED_MEAT_HP: 8,
  COOKED_MEAT_ADV_HUNGER: 46,
  COOKED_MEAT_ADV_HP: 12,
  RAW_FOOD_HUNGER: 12,
  GRILL_COOK_TIME: 8.0,
  GRILL_ADV_COOK_TIME: 6.0,
  GRILL_ADV_CAPACITY: 2,
  PURIFIER_DISTILL_TIME: 8.0,
  PURIFIER_ADV_DISTILL_TIME: 5.5,
} as const;

// ---------------------------------------------------------------------------
// 5. Shark AI & Combat Tuning
// ---------------------------------------------------------------------------
export const SHARK_CONFIG = {
  getMaxHp(playerCount: number): number {
    return Math.min(30, 14 + Math.max(1, playerCount) * 4);
  },
  CIRCLE_DURATION_MIN: 18,
  CIRCLE_DURATION_MAX: 26,
  RESPAWN_MIN: 28,
  RESPAWN_MAX: 38,
  APPROACH_SPEED: 5.2,
  WINDUP_DURATION: 0.95,
  BITE_DAMAGE: 18,
  PLAYER_BITE_DAMAGE: 18,
  BITE_INTERVAL: 2.2,
  HIT_FLASH_TIME: 0.18,
  RECOIL_TIME: 0.42,
  RECOIL_SPEED: 3.4,
} as const;

// ---------------------------------------------------------------------------
// 6. Starter Player Kit
// ---------------------------------------------------------------------------
export function createStarterInventory(): ContainerSlot[] {
  const slots: ContainerSlot[] = Array(CONTAINER_CONFIG.PLAYER_TOTAL_SLOTS).fill(null);
  slots[0] = {
    itemId: 'hookPlastic',
    qty: 1,
    durability: ITEMS.hookPlastic.maxDurability,
    maxDurability: ITEMS.hookPlastic.maxDurability,
  };
  slots[1] = { itemId: 'wood', qty: 4 };
  slots[2] = { itemId: 'plastic', qty: 4 };
  slots[3] = { itemId: 'leaf', qty: 3 };
  slots[4] = { itemId: 'rawMeat', qty: 1 };
  return slots;
}
