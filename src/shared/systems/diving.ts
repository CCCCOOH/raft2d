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

export function createSupplyCrateSlots(): ContainerSlot[] {
  const slots: ContainerSlot[] = Array(CONTAINER_CONFIG.SUPPLY_CRATE_SLOTS).fill(null);
  for (let i = 0; i < SUPPLY_CRATE_LOOT.length && i < slots.length; i++) {
    const [itemId, qty] = SUPPLY_CRATE_LOOT[i];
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
    case 'watermelon':
      return { loot: [['watermelon', 1], ['seedWatermelon', 1]], damage: 1 };
    case 'pineapple':
      return { loot: [['pineapple', 1], ['seedPineapple', 1]], damage: 1 };
    case 'redBerry':
      return { loot: [['redBerry', 2]], damage: 1 };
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
      return { loot: [['sand', 2]], damage: 2 };
    case 'clay':
      return { loot: [['clay', 2]], damage: 2 };
    case 'stone':
      return { loot: [['stone', 2]], damage: 2 };
    case 'scrap':
      return { loot: [['scrap', 2]], damage: 2 };
    case 'metalOre':
      return { loot: [['metalOre', 2]], damage: 2 };
    case 'copperOre':
      return { loot: [['copperOre', 2]], damage: 2 };
    case 'seaweed':
      return { loot: [['seaweed', 2]], damage: 2 };
    case 'giantClam':
      return { loot: [['pearl', 1]], damage: 2 };
    case 'vineBarrier': {
      if (heldTool !== 'machete') return { loot: [], requiredToolHint: '需要砍刀劈开藤蔓', damage: 0 };
      return { loot: [['leaf', 2], ['rope', 1]], damage: 3 };
    }
    default:
      return { loot: [], damage: 0 };
  }
}
