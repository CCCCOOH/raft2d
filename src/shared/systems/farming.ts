import { COOKING_RECIPES, ITEMS, WEATHER_CONFIG } from '../data/index.js';
import { SURVIVAL_CONFIG } from '../gameConfig.js';
import type {
  CookingRecipeId,
  ItemId,
  PlayerState,
  TileState,
  WeatherKind,
} from '../types.js';

export const SEED_TO_CROP: Partial<Record<ItemId, { cropId: ItemId; isTree: boolean; isFlower: boolean; growthSec: number }>> = {
  seedPotato: { cropId: 'potato', isTree: false, isFlower: false, growthSec: 45 },
  seedBeet: { cropId: 'beet', isTree: false, isFlower: false, growthSec: 45 },
  seedWatermelon: { cropId: 'watermelon', isTree: false, isFlower: false, growthSec: 65 },
  seedPineapple: { cropId: 'pineapple', isTree: false, isFlower: false, growthSec: 65 },
  seedStrawberry: { cropId: 'strawberry', isTree: false, isFlower: false, growthSec: 55 },
  seedBanana: { cropId: 'banana', isTree: false, isFlower: false, growthSec: 70 },
  seedPalm: { cropId: 'coconut', isTree: true, isFlower: false, growthSec: 95 },
  seedMango: { cropId: 'mango', isTree: true, isFlower: false, growthSec: 95 },
  seedPine: { cropId: 'wood', isTree: true, isFlower: false, growthSec: 90 },
  seedFlowerRed: { cropId: 'flowerRed', isTree: false, isFlower: true, growthSec: 38 },
  seedFlowerYellow: { cropId: 'flowerYellow', isTree: false, isFlower: true, growthSec: 38 },
  seedFlowerBlue: { cropId: 'flowerBlue', isTree: false, isFlower: true, growthSec: 38 },
  seedFlowerWhite: { cropId: 'flowerWhite', isTree: false, isFlower: true, growthSec: 38 },
  seedFlowerBlack: { cropId: 'flowerBlack', isTree: false, isFlower: true, growthSec: 38 },
};

export function stepFarmingAndBees(
  tiles: Map<string, TileState>,
  weather: WeatherKind,
  dt: number
): void {
  const rainFill = WEATHER_CONFIG[weather].cropWaterFillPerSec;
  const flowerTiles: TileState[] = [];

  for (const t of tiles.values()) {
    if (t.station === 'plotGrass') {
      if (rainFill > 0) t.stationWater = Math.min(100, t.stationWater + rainFill * 100 * dt);
      else t.stationWater = Math.max(0, t.stationWater - dt * 0.25);
      continue;
    }

    if (
      t.station === 'plotSmall' ||
      t.station === 'plotMedium' ||
      t.station === 'plotLarge' ||
      t.station === 'plotTree'
    ) {
      if (!t.crop) continue;
      if (rainFill > 0) {
        t.crop.water = Math.min(1, t.crop.water + rainFill * dt);
      }
      if (t.crop.water > 0 && t.crop.growth < 1) {
        const meta = SEED_TO_CROP[t.crop.seedId];
        const growthSec = meta?.growthSec ?? 55;
        t.crop.growth = Math.min(1, t.crop.growth + dt / growthSec);
        t.crop.water = Math.max(0, t.crop.water - dt * 0.009);
      }
      if (t.crop.isFlower && t.crop.growth >= 1) {
        flowerTiles.push(t);
      }
    }

    if (t.station === 'birdNest' && t.stationCount < 4) {
      t.stationTimer += dt;
      if (t.stationTimer >= 42) {
        t.stationTimer = 0;
        t.stationCount += 1;
        t.stationState = 'ready';
      }
    }
  }

  // Beehives produce honeycomb when nearby flowers are grown
  for (const t of tiles.values()) {
    if (t.station !== 'beehive') continue;
    const hasFlower = flowerTiles.some(
      (f) => Math.hypot(f.gx - t.gx, f.gz - t.gz) <= 4.5
    );
    if (!hasFlower) continue;
    t.stationTimer += dt;
    if (t.stationTimer >= 38 && t.stationCount < 6) {
      t.stationTimer = 0;
      t.stationCount += 1;
      t.stationState = 'ready';
    }
  }
}

export function matchCookingRecipe(
  station: 'cookingPot' | 'juicer',
  inputs: ItemId[]
): CookingRecipeId | null {
  if (inputs.length < 4) return null;
  const sortedIn = [...inputs.slice(0, 4)].sort().join(',');
  for (const rec of COOKING_RECIPES) {
    if (rec.station !== station) continue;
    if ([...rec.ingredients].sort().join(',') === sortedIn) return rec.id;
  }
  return null;
}

/**
 * Consume food/dish/drink and apply golden bonus saturation bar (Raft signature mechanic).
 * While bonusHunger/bonusThirst > 0, base hunger/thirst do NOT drain!
 */
export function applyConsumableEffect(p: PlayerState, itemId: ItemId): void {
  const def = ITEMS[itemId];
  if (def.hunger) p.hunger = Math.min(SURVIVAL_CONFIG.PLAYER_MAX_HUNGER, p.hunger + def.hunger);
  if (def.thirst) p.thirst = Math.min(SURVIVAL_CONFIG.PLAYER_MAX_THIRST, p.thirst + def.thirst);
  if (def.bonusHunger) {
    p.bonusHunger = Math.min(SURVIVAL_CONFIG.PLAYER_MAX_BONUS_SAT, p.bonusHunger + def.bonusHunger);
  }
  if (def.bonusThirst) {
    p.bonusThirst = Math.min(SURVIVAL_CONFIG.PLAYER_MAX_BONUS_SAT, p.bonusThirst + def.bonusThirst);
  }
  if (def.hp) {
    p.hp = Math.max(0, Math.min(p.maxHp, p.hp + def.hp));
  }
}

export function getFilledContainer(emptyId: ItemId, waterType: 'salt' | 'fresh'): ItemId | null {
  if (emptyId === 'cupEmpty') return waterType === 'salt' ? 'cupSalt' : 'cupFresh';
  if (emptyId === 'bottleEmpty') return waterType === 'salt' ? 'bottleSalt' : 'bottleFresh';
  if (emptyId === 'canteenEmpty') return waterType === 'salt' ? 'canteenSalt' : 'canteenFresh';
  if (waterType === 'fresh') {
    if (emptyId === 'cupSalt') return 'cupFresh';
    if (emptyId === 'bottleSalt') return 'bottleFresh';
    if (emptyId === 'canteenSalt') return 'canteenFresh';
  }
  return null;
}

export function getEmptiedContainer(fullId: ItemId): ItemId | null {
  if (fullId === 'cupSalt' || fullId === 'cupFresh') return 'cupEmpty';
  if (fullId === 'bottleSalt' || fullId === 'bottleFresh') return 'bottleEmpty';
  if (fullId === 'canteenSalt' || fullId === 'canteenFresh') return 'canteenEmpty';
  if (fullId === 'bucketMilk') return 'bucketEmpty';
  return null;
}
