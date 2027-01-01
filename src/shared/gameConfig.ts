import type { ContainerSlot, DifficultyId, PlayerEquipment } from './types.js';
import { ITEMS, STATION_FUEL_OPTIONS } from './data/index.js';

export * from './data/index.js';

// ---------------------------------------------------------------------------
// 1. 5 Official Raft Difficulties
// ---------------------------------------------------------------------------
export interface DifficultyConfig {
  id: DifficultyId;
  label: string;
  desc: string;
  hungerDrainMult: number;
  thirstDrainMult: number;
  enemyDamageMult: number;
  /** Multiplier for shark raft-attack cooldown (Raft: Normal ~5min, Hard ~2min). */
  raftAttackCooldownMult: number;
  hostileEnemies: boolean;
  freeBuild: boolean;
  allBlueprints: boolean;
  keepInvOnGiveUp: boolean;
  allowSelfRespawn: boolean; // false on Hard: must be rescued on bed by teammate
  multiSharkChance: number; // chance to spawn extra shark on Hard
}

export const DIFFICULTY_CONFIGS: Record<DifficultyId, DifficultyConfig> = {
  creative: {
    id: 'creative',
    label: '创意',
    desc: '无饥饿口渴伤害 · 全配方免费无限建造 · 和平无袭击',
    hungerDrainMult: 0,
    thirstDrainMult: 0,
    enemyDamageMult: 0,
    raftAttackCooldownMult: 0,
    hostileEnemies: false,
    freeBuild: true,
    allBlueprints: true,
    keepInvOnGiveUp: true,
    allowSelfRespawn: true,
    multiSharkChance: 0,
  },
  peaceful: {
    id: 'peaceful',
    label: '和平',
    desc: '正常生存与经济 · 所有野生生物与鲨鱼不主动攻击',
    hungerDrainMult: 0.8,
    thirstDrainMult: 0.8,
    enemyDamageMult: 0,
    raftAttackCooldownMult: 0,
    hostileEnemies: false,
    freeBuild: false,
    allBlueprints: false,
    keepInvOnGiveUp: true,
    allowSelfRespawn: true,
    multiSharkChance: 0,
  },
  easy: {
    id: 'easy',
    label: '简单',
    desc: '标准消耗 · 放弃救援复活保留全部背包物品',
    hungerDrainMult: 0.85,
    thirstDrainMult: 0.85,
    enemyDamageMult: 0.75,
    raftAttackCooldownMult: 1.0,
    hostileEnemies: true,
    freeBuild: false,
    allBlueprints: false,
    keepInvOnGiveUp: true,
    allowSelfRespawn: true,
    multiSharkChance: 0,
  },
  normal: {
    id: 'normal',
    label: '普通',
    desc: '队友抬上床无损救起；放弃自救则扣除随身背包物品',
    hungerDrainMult: 1.0,
    thirstDrainMult: 1.0,
    enemyDamageMult: 1.0,
    raftAttackCooldownMult: 1.0,
    hostileEnemies: true,
    freeBuild: false,
    allBlueprints: false,
    keepInvOnGiveUp: false,
    allowSelfRespawn: true,
    multiSharkChance: 0,
  },
  hard: {
    id: 'hard',
    label: '困难',
    desc: '高消耗高伤害 · 概率双鲨鱼协同 · 仅能由队友搬到床上救援',
    hungerDrainMult: 1.35,
    thirstDrainMult: 1.35,
    enemyDamageMult: 1.5,
    raftAttackCooldownMult: 0.4,
    hostileEnemies: true,
    freeBuild: false,
    allBlueprints: false,
    keepInvOnGiveUp: false,
    allowSelfRespawn: false,
    multiSharkChance: 0.45,
  },
};

export const DIFFICULTY_ORDER: ReadonlyArray<DifficultyId> = [
  'creative',
  'peaceful',
  'easy',
  'normal',
  'hard',
];

// ---------------------------------------------------------------------------
// 2. Container & Stack Limits
// ---------------------------------------------------------------------------
export const CONTAINER_CONFIG = {
  HOTBAR_SLOTS: 10,
  BACKPACK_SLOTS: 20,
  PLAYER_TOTAL_SLOTS: 30,
  MAX_PLAYER_SLOTS_WITH_BACKPACK: 45, // +15 max with Large Titanium Backpack
  CHEST_SMALL_SLOTS: 12,
  CHEST_MEDIUM_SLOTS: 20,
  LOCKER_SLOTS: 32,
  SUPPLY_CRATE_SLOTS: 8,
  DEFAULT_MATERIAL_STACK: 20,
  DEFAULT_FOOD_STACK: 20,
  TOOL_STACK: 1,
} as const;

// ---------------------------------------------------------------------------
// 3. Tool & Weapon Performance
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
  hookTitanium: {
    name: ITEMS.hookTitanium.name,
    minDist: 2.4,
    maxDist: 21.5,
    chargeRate: 24.0,
    flySpeed: 26.5,
    reelSpeed: 19.5,
    fastReelSpeed: 28.0,
    snagRadius: 1.4,
    maxSnag: 8,
    maxDurability: ITEMS.hookTitanium.maxDurability!,
  },
} as const;

export type HookId = keyof typeof HOOK_STATS;

/** SSOT hook charge progression (shared by server simulation & client prediction). */
export function advanceHookCharge(hookId: HookId, charge: number, dt: number): number {
  const stat = HOOK_STATS[hookId];
  return Math.min(1, Math.max(0, charge) + (Math.max(0, dt) * stat.chargeRate) / (stat.maxDist - stat.minDist));
}

/** SSOT hook throw distance from normalized charge [0..1]. */
export function getHookThrowDistance(hookId: HookId, charge: number): number {
  const stat = HOOK_STATS[hookId];
  return stat.minDist + (stat.maxDist - stat.minDist) * Math.max(0.15, Math.min(1, charge));
}

/** SSOT hook flight duration in seconds from throw distance. */
export function getHookFlightDuration(hookId: HookId, dist: number): number {
  const stat = HOOK_STATS[hookId];
  return Math.max(0.24, Math.min(0.68, dist / stat.flySpeed));
}

/** SSOT hook parabolic apex height above start/end chord from throw distance. */
export function getHookArcHeight(dist: number): number {
  return Math.min(3.4, 0.9 + Math.max(0, dist) * 0.16);
}

/** SSOT hook height at normalized flight progress u in [0..1]. */
export function sampleHookFlightHeight(
  u: number,
  arcHeight: number,
  startY = 0.72,
  endY = 0.1
): number {
  const c = Math.max(0, Math.min(1, u));
  return startY * (1 - c) + endY * c + Math.sin(c * Math.PI) * arcHeight;
}

export const SPEAR_STATS = {
  spearWood: {
    name: ITEMS.spearWood.name,
    damage: 5,
    cooldown: 0.5,
    range: 3.3,
    staggerHits: 3,
    maxDurability: ITEMS.spearWood.maxDurability!,
  },
  spearMetal: {
    name: ITEMS.spearMetal.name,
    damage: 10,
    cooldown: 0.45,
    range: 3.8,
    staggerHits: 2,
    maxDurability: ITEMS.spearMetal.maxDurability!,
  },
  spearTitanium: {
    name: ITEMS.spearTitanium.name,
    damage: 15,
    cooldown: 0.4,
    range: 4.1,
    staggerHits: 1,
    maxDurability: ITEMS.spearTitanium.maxDurability!,
  },
  machete: {
    name: ITEMS.machete.name,
    damage: 15,
    cooldown: 0.42,
    range: 3.1,
    staggerHits: 1,
    maxDurability: ITEMS.machete.maxDurability!,
  },
} as const;

export const BOW_STATS = {
  bowWood: { damageMult: 1.0, speed: 22 },
  bowTitanium: { damageMult: 1.5, speed: 28 },
} as const;

export const ARROW_DAMAGE = {
  arrowStone: 10,
  arrowMetal: 15,
  arrowTitanium: 20,
} as const;

// ---------------------------------------------------------------------------
// 4. Ocean Spawn & Economy Tuning
// ---------------------------------------------------------------------------
export const ECONOMY_CONFIG = {
  MAX_DEBRIS_ON_SCREEN: 12,
  INITIAL_SEED_DEBRIS: 8,
  SPAWN_INTERVAL_MIN: 2.2,
  SPAWN_INTERVAL_MAX: 3.8,
  SPAWN_BATCH_MIN: 1,
  SPAWN_BATCH_MAX: 2,
  getSpawnRateScale(playerCount: number): number {
    return 1 + (Math.max(1, playerCount) - 1) * 0.5;
  },
  WEIGHTS: {
    wood: 0.35,
    plastic: 0.35,
    leaf: 0.2,
    barrel: 0.1,
  },
  DRIFT_SPEED_MIN: 0.85,
  DRIFT_SPEED_MAX: 1.25,
  DRIFT_SPAWN_Z: -22,
  DRIFT_DESPAWN_Z: 23,
  DRIFT_SPREAD_X: 13.5,
  OCEAN_DRIFT_SCROLL: 1.05,
  STATION_FUEL_OPTIONS,
  NET_CAPACITY: 10,
  NET_ADV_CAPACITY: 15,
  NET_INTERCEPT_RADIUS: 1.45,
} as const;

// ---------------------------------------------------------------------------
// 5. Survival Pacing
// ---------------------------------------------------------------------------
export const SURVIVAL_CONFIG = {
  PLAYER_MAX_HP: 100,
  PLAYER_MAX_HUNGER: 100,
  PLAYER_MAX_THIRST: 100,
  PLAYER_MAX_BONUS_SAT: 100,
  BASE_MAX_OXYGEN: 100,
  OXYGEN_DRAIN_PER_SEC: 4.5, // ~22s base underwater, ~50s with Oxygen Bottle
  OXYGEN_REFILL_PER_SEC: 30,
  DROWN_HP_DRAIN_PER_SEC: 8.5,
  THIRST_DRAIN_PER_SEC: 100 / 800,
  HUNGER_DRAIN_PER_SEC: 100 / 1111,
  STARVE_HP_DRAIN_PER_SEC: 1.5,
  DEHYDRATE_HP_DRAIN_PER_SEC: 2.0,
  REGEN_THRESHOLD: 78,
  REGEN_HP_PER_SEC: 0.65,
  /** Raft wiki: Building Hammer repairs 50% foundation durability per 1 Plank */
  FOUNDATION_REPAIR_HP: 50,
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
  GRILL_ELECTRIC_COOK_TIME: 4.0,
  GRILL_ADV_CAPACITY: 3,
  PURIFIER_DISTILL_TIME: 8.0,
  PURIFIER_ADV_DISTILL_TIME: 5.5,
  PURIFIER_ELECTRIC_TIME: 3.5,
  SHARK_BAIT_DURATION: 60.0,
  /** Solo player death -> fixed-countdown automatic raft respawn (seconds) */
  RESPAWN_COUNTDOWN_SECONDS: 6.0,
  /** Team wipe -> fixed-countdown collective raft respawn (never deletes save or destroys room) */
  WIPE_RESPAWN_COUNTDOWN_SECONDS: 7.0,
  /** Brief post-respawn damage immunity window (seconds) */
  RESPAWN_INVULN_SECONDS: 4.0,
  RESPAWN_HP: 60,
  RESPAWN_HUNGER_FLOOR: 45,
  RESPAWN_THIRST_FLOOR: 45,
} as const;

// ---------------------------------------------------------------------------
// 6. Island Authoritative Collision Tuning
// ---------------------------------------------------------------------------
export const ISLAND_COLLISION_CONFIG = {
  /** Solid land core ratio matching walkable island terrain & visual disc edge */
  LAND_CORE_SCALE: 0.96,
  /** Extra shallow-water buffer outside land core for smooth docking & debris deflection */
  SHOAL_BUFFER: 3.0,
  /** Per-tile collision radius (slightly larger than half of TILE_SIZE=2.0) */
  TILE_COLLISION_RADIUS: 1.08,
  /** Visual island disc top height (matches WorldRenderExtension island cylinder top) */
  ISLAND_GROUND_TOP_Y: 0.45,
  /** Gentle drag applied to raft inside shoal buffer */
  SHOAL_DRAG_RATE: 0.9,
  /** Fraction of tangential velocity preserved when sliding along an island shore */
  TANGENTIAL_SLIDE_KEEP: 0.72,
  /** Extra outward separation epsilon to prevent repeated micro-penetration */
  PUSH_OUT_EPS: 0.03,
  /** Velocity lock threshold when anchored or gently pinned against an island shore */
  DOCKED_SPEED_LOCK: 0.14,
  /** Debris collision radius against island shore */
  DEBRIS_RADIUS: 0.58,
  /** Debris tangential deflection zone outside solid core */
  DEBRIS_SHOAL_MARGIN: 2.4,
  /** Strength of flow deflection guiding debris around islands */
  DEBRIS_DEFLECT_SPEED: 1.45,
  /** Seconds before debris pinned head-on against a windward shore is recycled */
  DEBRIS_STRAND_TIMEOUT: 5.5,
} as const;

// ---------------------------------------------------------------------------
// 7. Shark AI & Combat Tuning (1:1 Aligned with Official Raft Wiki)
// ---------------------------------------------------------------------------
export const SHARK_CONFIG = {
  /** Official Raft: Bruce has 150 HP on Normal (30 Wooden Spear hits / 15 Metal Spear hits). */
  getMaxHp(_playerCount?: number): number {
    return 150;
  },
  /** Initial grace patrol period before first raft attack (Raft Normal ~4-5 min; Hard x0.4). */
  PATROL_INITIAL_MIN: 240,
  PATROL_INITIAL_MAX: 300,
  /** Post-bite / post-retreat cooldown before next raft attack (Raft Normal ~5 min; Hard x0.4 ~2 min). */
  BITE_COOLDOWN_MIN: 280,
  BITE_COOLDOWN_MAX: 320,
  /** Recovery cooldown after a landed swimmer bite. */
  PLAYER_BITE_COOLDOWN_MIN: 1.8,
  PLAYER_BITE_COOLDOWN_MAX: 2.4,
  /** Short retry cooldown after a missed swimmer bite. */
  PLAYER_BITE_MISS_COOLDOWN_MIN: 1.0,
  PLAYER_BITE_MISS_COOLDOWN_MAX: 1.4,
  /** Close-range threshold where a swimming player triggers immediate high-priority chase. */
  PLAYER_HIGH_PRIORITY_DIST: 14.0,
  /** Max time shark spends approaching an unreachable/shore-safe swimmer before giving up. */
  PLAYER_APPROACH_TIMEOUT: 6.0,
  /** Slower cooldown tick rate when raft is anchored or docked near an island. */
  ANCHORED_COOLDOWN_RATE: 0.5,
  /** Distance from island boundary considered docked near island. */
  ISLAND_SAFE_DIST: 18.0,
  /** Max distance from raft where shark will chase swimming players. */
  PLAYER_AGGRO_MAX_DIST: 30.0,
  /** Official Raft: Bruce respawns 3 minutes (180s) after being killed. */
  RESPAWN_MIN: 180,
  RESPAWN_MAX: 180,
  APPROACH_SPEED: 6.0,
  /** Faster lunge pursuit speed when actively hunting a swimmer in water. */
  SWIMMER_APPROACH_SPEED: 7.0,
  /** Clear warning telegraph before first foundation chew bite (seconds). */
  TELEGRAPH_DURATION: 1.5,
  /** Interval between consecutive latched chew bites while chewing a foundation (~13.6s total to destroy). */
  CHEW_TELEGRAPH_DURATION: 2.5,
  /** Crisp lunge telegraph when chasing a swimmer in open water (parryable with spear). */
  SWIMMER_TELEGRAPH_DURATION: 0.85,
  /** Single-bite animation window; strictly 1 damage settlement per bite cycle. */
  BITE_ANIM_DURATION: 0.42,
  /** 20 HP per chew bite: 5 uninterrupted bites (~13.6s) destroy a 100 HP foundation. */
  BITE_DAMAGE: 20,
  /** Official Raft: Bruce deals 30 dmg on Normal (45 on Hard via 1.5x, 22.5 on Easy via 0.75x). */
  PLAYER_BITE_DAMAGE: 30,
  /** Forgiving underwater bite reach used with frontal cone tolerance. */
  PLAYER_BITE_RANGE: 4.2,
  /** Half-angle of frontal bite tolerance cone (radians); ignored inside close-snap radius. */
  PLAYER_BITE_CONE_HALF_ANGLE: (68 * Math.PI) / 180,
  /** Very-close proximity always counts as a bite hit regardless of facing angle. */
  PLAYER_BITE_CLOSE_SNAP_DIST: 1.9,
  /** Knockback distance pushed onto the bitten swimmer away from the shark. */
  PLAYER_BITE_KNOCKBACK: 2.2,
  /** Brief post-bite hitstun/invulnerability window preventing same-frame multi-hits. */
  PLAYER_BITE_INVULN_DURATION: 0.85,
  HIT_FLASH_TIME: 0.18,
  /** Explicit retreat/knockback duration after being chased off or finishing a bite. */
  RETREAT_DURATION: 1.4,
  RETREAT_SPEED: 6.4,
  /** Official Raft: 15 cumulative damage forces Bruce to release the raft (3 Wood / 2 Metal / 1 Titanium or Machete). */
  INTERRUPT_DAMAGE: 15,
  /** Wooden spear baseline hits to chase off (kept for UI/legacy references). */
  INTERRUPT_HITS_BASE: 3,
} as const;

// ---------------------------------------------------------------------------
// 8. Server & Client Performance / Low-Spec Tuning
// ---------------------------------------------------------------------------
export const PERF_CONFIG = {
  /** Radius around raft where procedural islands stay active in physics/AI */
  ISLAND_ACTIVE_RADIUS: 95,
  /** Distance beyond which unvisited procedural islands & wild animals are culled */
  ISLAND_CULL_RADIUS: 360,
  /** Ocean mesh segments for normal vs low-spec rendering */
  OCEAN_SEGMENTS_NORMAL: 64,
  OCEAN_SEGMENTS_LOW_SPEC: 36,
  /** Particle caps for normal vs low-spec rendering */
  MAX_PARTICLES_NORMAL: 96,
  MAX_PARTICLES_LOW_SPEC: 36,
  /** Max devicePixelRatio for normal vs low-spec rendering */
  MAX_DPR_NORMAL: 1.5,
  MAX_DPR_LOW_SPEC: 1.0,
} as const;

export function createEmptyEquipment(): PlayerEquipment {
  return {
    head: null,
    body: null,
    legs: null,
    back: null,
    feet: null,
    accessory: null,
  };
}

export function getPlayerMaxSlots(eq: PlayerEquipment): number {
  const bonus = eq.back ? ITEMS[eq.back.itemId].backpackBonus ?? 0 : 0;
  return CONTAINER_CONFIG.PLAYER_TOTAL_SLOTS + bonus;
}

export function getPlayerArmorReduction(eq: PlayerEquipment): number {
  let def = 0;
  for (const k of ['head', 'body', 'legs'] as const) {
    const slot = eq[k];
    if (slot) def += ITEMS[slot.itemId].armorDefense ?? 0;
  }
  return Math.min(0.75, def);
}

export function getPlayerMaxOxygen(eq: PlayerEquipment): number {
  const bonus = eq.accessory ? ITEMS[eq.accessory.itemId].oxygenBonus ?? 0 : 0;
  return SURVIVAL_CONFIG.BASE_MAX_OXYGEN + bonus;
}

export function getPlayerSwimBonus(eq: PlayerEquipment): number {
  return eq.feet ? ITEMS[eq.feet.itemId].swimSpeedBonus ?? 0 : 0;
}

export function createStarterInventory(): ContainerSlot[] {
  const slots: ContainerSlot[] = Array(CONTAINER_CONFIG.PLAYER_TOTAL_SLOTS).fill(null);
  slots[0] = {
    itemId: 'hookPlastic',
    qty: 1,
    durability: ITEMS.hookPlastic.maxDurability,
    maxDurability: ITEMS.hookPlastic.maxDurability,
  };
  slots[1] = { itemId: 'cupEmpty', qty: 1 };
  slots[2] = { itemId: 'wood', qty: 6 };
  slots[3] = { itemId: 'plastic', qty: 6 };
  slots[4] = { itemId: 'leaf', qty: 4 };
  slots[5] = { itemId: 'rawMeat', qty: 1 };
  return slots;
}
