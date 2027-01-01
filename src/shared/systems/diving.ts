import { CONTAINER_CONFIG, SURVIVAL_CONFIG, getPlayerMaxOxygen } from '../gameConfig.js';
import type { ContainerSlot, ItemId, PlayerState, WorldNode } from '../types.js';

/** Fixed supply crate loot table (SSOT: container slots use the same table as legacy node loot). */
export const SUPPLY_CRATE_LOOT: ReadonlyArray<readonly [ItemId, number]> = [
  ['wood', 2],
  ['scrap', 2],
  ['plastic', 2],
  ['rope', 1],
  ['potato', 1],
];

/** Loot table when cracking open a dug-up Treasure Safe (保险箱). */
export const TREASURE_SAFE_LOOT: ReadonlyArray<readonly [ItemId, number]> = [
  ['tradeCoin', 3],
  ['titaniumOre', 2],
  ['scrap', 3],
  ['bolt', 1],
  ['hinge', 1],
];

export type IslandCrateFlavor = 'standard' | 'shipwreck' | 'campsite' | 'arctic';

export function createSupplyCrateSlots(flavor: IslandCrateFlavor = 'standard'): ContainerSlot[] {
  const slots: ContainerSlot[] = Array(CONTAINER_CONFIG.SUPPLY_CRATE_SLOTS).fill(null);
  const table: ReadonlyArray<readonly [ItemId, number]> =
    flavor === 'shipwreck'
      ? [
          ['scrap', 4],
          ['rope', 2],
          ['bolt', 2],
          ['hinge', 1],
          ['tradeCoin', 2],
          ['hatCaptain', 1],
        ]
      : flavor === 'campsite'
        ? [
            ['wood', 3],
            ['scrap', 2],
            ['rope', 2],
            ['potato', 2],
            ['healingSalve', 1],
            ['recipeCard', 1],
          ]
        : flavor === 'arctic'
          ? [
              ['scrap', 3],
              ['metalOre', 2],
              ['titaniumOre', 1],
              ['rope', 2],
              ['chili', 2],
              ['tradeCoin', 2],
            ]
          : SUPPLY_CRATE_LOOT;
  for (let i = 0; i < table.length && i < slots.length; i++) {
    const [itemId, qty] = table[i];
    slots[i] = { itemId, qty };
  }
  return slots;
}

/**
 * Step player underwater oxygen drain/recovery and drowning damage.
 * Returns true if the player took drowning damage this tick.
 */
export function stepPlayerOxygen(p: PlayerState, dt: number): boolean {
  p.maxOxygen = getPlayerMaxOxygen(p.equipment);
  if (!p.inWater) {
    p.diving = false;
  }

  if (p.diving && p.inWater && !p.downed) {
    p.oxygen = Math.max(0, p.oxygen - SURVIVAL_CONFIG.OXYGEN_DRAIN_PER_SEC * dt);
    if (p.oxygen <= 0) {
      p.hp = Math.max(0, p.hp - SURVIVAL_CONFIG.DROWN_HP_DRAIN_PER_SEC * dt);
      return true;
    }
    return false;
  }

  p.oxygen = Math.min(p.maxOxygen, p.oxygen + SURVIVAL_CONFIG.OXYGEN_REFILL_PER_SEC * dt);
  return false;
}

/**
 * Multi-stage Raft island cave delving rewards (3 stages: entrance -> ore vein -> deep cache).
 * Holding a torch or wearing a headlamp grants illumination bonus yield!
 */
export function getCaveDelveStageLoot(
  node: Pick<WorldNode, 'hp' | 'maxHp' | 'meta'>,
  illuminated: boolean
): { stage: number; totalStages: number; loot: Array<[ItemId, number]> } {
  const totalStages = Math.max(1, node.maxHp || 3);
  const stage = Math.min(totalStages, Math.max(1, totalStages - node.hp + 1));
  const isArctic = node.meta === 'arctic';

  if (totalStages === 1 || stage >= totalStages) {
    // Final deep chamber cache!
    const loot: Array<[ItemId, number]> = isArctic
      ? [
          ['titaniumOre', illuminated ? 2 : 1],
          ['metalOre', 2],
          ['tradeCoin', 2],
          ['mushroom', 2],
        ]
      : [
          ['metalOre', 2],
          ['copperOre', 2],
          ['tradeCoin', 2],
          ['recipeCard', 1],
        ];
    if (illuminated) {
      loot.push(isArctic ? ['batterySimple', 1] : ['titaniumOre', 1]);
    }
    return { stage, totalStages, loot };
  }

  if (stage === 1) {
    const loot: Array<[ItemId, number]> = [
      ['mushroom', illuminated ? 3 : 2],
      ['scrap', 2],
    ];
    return { stage, totalStages, loot };
  }

  // Stage 2: mid-cave ore vein
  const loot: Array<[ItemId, number]> = isArctic
    ? [
        ['metalOre', illuminated ? 3 : 2],
        ['stone', 2],
      ]
    : [
        ['metalOre', illuminated ? 3 : 2],
        ['copperOre', 1],
      ];
  return { stage, totalStages, loot };
}

function getReefHookDamage(heldTool: ItemId | null, hardOre = false): number {
  if (heldTool === 'hookTitanium') return 4;
  if (heldTool === 'hookScrap') return hardOre ? 2 : 3;
  if (heldTool === 'hookPlastic') return hardOre ? 1 : 2;
  return hardOre ? 1 : 2;
}

/** Determine loot dropped when harvesting a world/seabed node. */
export function getWorldNodeLoot(
  node: WorldNode,
  heldTool: ItemId | null
): { loot: Array<[ItemId, number]>; requiredToolHint?: string; damage: number } {
  switch (node.kind) {
    case 'palm': {
      const isAxe = heldTool === 'axeStone' || heldTool === 'axeMetal' || heldTool === 'axeTitanium';
      if (!isAxe) return { loot: [], requiredToolHint: '需要斧头砍伐棕榈树', damage: 0 };
      const dmg = heldTool === 'axeTitanium' ? 4 : heldTool === 'axeMetal' ? 2 : 1;
      return {
        loot: [
          ['wood', 3],
          ['leaf', 2],
          ['coconut', 1],
          ['seedPalm', 1],
        ],
        damage: dmg,
      };
    }
    case 'mango': {
      const isAxe = heldTool === 'axeStone' || heldTool === 'axeMetal' || heldTool === 'axeTitanium';
      if (!isAxe) return { loot: [], requiredToolHint: '需要斧头砍伐芒果树', damage: 0 };
      const dmg = heldTool === 'axeTitanium' ? 4 : heldTool === 'axeMetal' ? 2 : 1;
      return {
        loot: [
          ['wood', 3],
          ['leaf', 2],
          ['mango', 2],
          ['seedMango', 1],
        ],
        damage: dmg,
      };
    }
    case 'pine': {
      const isAxe = heldTool === 'axeStone' || heldTool === 'axeMetal' || heldTool === 'axeTitanium';
      if (!isAxe) return { loot: [], requiredToolHint: '需要斧头砍伐松树', damage: 0 };
      const dmg = heldTool === 'axeTitanium' ? 4 : heldTool === 'axeMetal' ? 2 : 1;
      return {
        loot: [
          ['wood', 4],
          ['leaf', 1],
          ['seedPine', 1],
        ],
        damage: dmg,
      };
    }
    case 'bananaTree': {
      const isAxe = heldTool === 'axeStone' || heldTool === 'axeMetal' || heldTool === 'axeTitanium';
      if (!isAxe) return { loot: [], requiredToolHint: '需要斧头砍伐香蕉树', damage: 0 };
      const dmg = heldTool === 'axeTitanium' ? 4 : heldTool === 'axeMetal' ? 2 : 1;
      return {
        loot: [
          ['wood', 2],
          ['leaf', 2],
          ['banana', 2],
          ['seedBanana', 1],
        ],
        damage: dmg,
      };
    }
    case 'watermelon':
      return { loot: [['watermelon', 1], ['seedWatermelon', 1]], damage: 1 };
    case 'pineapple':
      return { loot: [['pineapple', 1], ['seedPineapple', 1]], damage: 1 };
    case 'redBerry':
      return { loot: [['redBerry', 2]], damage: 1 };
    case 'strawberry':
      return { loot: [['strawberry', 2], ['seedStrawberry', 1]], damage: 1 };
    case 'mushroom':
      return { loot: [['mushroom', 2]], damage: 1 };
    case 'turmeric':
      return { loot: [['turmeric', 2]], damage: 1 };
    case 'chili':
      return { loot: [['chili', 2]], damage: 1 };
    case 'driftwoodPile':
      return {
        loot: [
          ['wood', 2],
          ['rope', 1],
          ['plastic', 1],
          ['scrap', 1],
        ],
        damage: 1,
      };
    case 'caveEntrance': {
      const stageInfo = getCaveDelveStageLoot(node, false);
      return {
        loot: stageInfo.loot,
        damage: 1,
      };
    }
    case 'coral':
      return {
        loot: [
          ['stone', 2],
          ['sand', 2],
          ['clay', 1],
        ],
        damage: getReefHookDamage(heldTool, false),
      };
    case 'titaniumNode':
      return {
        loot: [
          ['titaniumOre', 2],
          ['stone', 1],
        ],
        damage: getReefHookDamage(heldTool, true),
      };
    case 'flowerRed':
      return { loot: [['flowerRed', 1], ['seedFlowerRed', 1]], damage: 1 };
    case 'flowerYellow':
      return { loot: [['flowerYellow', 1], ['seedFlowerYellow', 1]], damage: 1 };
    case 'flowerBlue':
      return { loot: [['flowerBlue', 1], ['seedFlowerBlue', 1]], damage: 1 };
    case 'flowerWhite':
      return { loot: [['flowerWhite', 1], ['seedFlowerWhite', 1]], damage: 1 };
    case 'flowerBlack':
      return { loot: [['flowerBlack', 1], ['seedFlowerBlack', 1]], damage: 1 };
    case 'dirt':
      return { loot: [['dirt', 2], ['clay', 1]], damage: 1 };
    case 'treasure': {
      if (heldTool !== 'shovel') return { loot: [], requiredToolHint: '需要铲子挖掘宝藏', damage: 0 };
      return {
        loot: [
          ['scrap', 2],
          ['titaniumOre', 1],
          ['tradeCoin', 2],
          ['treasureSafe', 1],
        ],
        damage: 2,
      };
    }
    case 'beeSwarm': {
      if (heldTool !== 'sweepNet') return { loot: [], requiredToolHint: '需要捕虫网捕捉蜜蜂', damage: 0 };
      return { loot: [['honeycomb', 2]], damage: 1 };
    }
    case 'crate':
      return {
        loot: SUPPLY_CRATE_LOOT.map(([itemId, qty]) => [itemId, qty]),
        damage: 1,
      };
    case 'sand':
      return { loot: [['sand', 2]], damage: getReefHookDamage(heldTool, false) };
    case 'clay':
      return { loot: [['clay', 2]], damage: getReefHookDamage(heldTool, false) };
    case 'stone':
      return { loot: [['stone', 2]], damage: getReefHookDamage(heldTool, false) };
    case 'scrap':
      return { loot: [['scrap', 2]], damage: getReefHookDamage(heldTool, false) };
    case 'metalOre':
      return { loot: [['metalOre', 2]], damage: getReefHookDamage(heldTool, true) };
    case 'copperOre':
      return { loot: [['copperOre', 2]], damage: getReefHookDamage(heldTool, true) };
    case 'seaweed':
      return { loot: [['seaweed', 2]], damage: getReefHookDamage(heldTool, false) };
    case 'giantClam':
      return { loot: [['pearl', 1]], damage: getReefHookDamage(heldTool, false) };
    case 'vineBarrier': {
      if (heldTool !== 'machete') return { loot: [], requiredToolHint: '需要砍刀劈开藤蔓', damage: 0 };
      return { loot: [['leaf', 2], ['rope', 1]], damage: 3 };
    }
    default:
      return { loot: [], damage: 0 };
  }
}
