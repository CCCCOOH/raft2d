import { tileKey } from '../constants.js';
import {
  ITEMS,
  TRADING_BUY_CATALOG,
  TRADING_TIER_THRESHOLDS,
  canFitInSlots,
  consumeFromSlots,
  countItemInSlots,
  insertIntoSlots,
} from '../data/index.js';
import type { ContainerSlot, ItemId, TileState, TradingState } from '../types.js';

function getNeighbors(tiles: Map<string, TileState>, t: TileState): TileState[] {
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  const out: TileState[] = [];
  for (const [dx, dz] of dirs) {
    const n = tiles.get(tileKey(t.gx + dx, t.gz + dz, t.floor));
    if (n) out.push(n);
  }
  return out;
}

/**
 * BFS pipe transfer:
 * - Fuel tanks push biofuel across connected `fuelPipe` tiles to `engine` & `batteryCharger`.
 * - Water tanks / electric purifiers push fresh water across `waterPipe` tiles to `sprinkler`.
 */
export function stepPipeNetworks(tiles: Map<string, TileState>, dt: number): void {
  // 1. Fuel network
  for (const src of tiles.values()) {
    if (src.station !== 'biofuelTank' || src.stationFuel <= 0.5) continue;
    const visited = new Set<string>([tileKey(src.gx, src.gz, src.floor)]);
    const queue: TileState[] = [src];
    while (queue.length > 0 && src.stationFuel > 0.5) {
      const cur = queue.shift()!;
      for (const n of getNeighbors(tiles, cur)) {
        const nk = tileKey(n.gx, n.gz, n.floor);
        if (visited.has(nk)) continue;
        visited.add(nk);
        if (n.station === 'fuelPipe') {
          queue.push(n);
        } else if (
          (n.station === 'engine' || n.station === 'batteryCharger') &&
          n.stationFuel < 98
        ) {
          const transfer = Math.min(src.stationFuel, 100 - n.stationFuel, dt * 20);
          src.stationFuel -= transfer;
          n.stationFuel += transfer;
        }
      }
    }
  }

  // 2. Water network
  for (const src of tiles.values()) {
    if (
      (src.station !== 'waterTank' && src.station !== 'electricPurifier') ||
      src.stationWater <= 0.5
    ) {
      continue;
    }
    const visited = new Set<string>([tileKey(src.gx, src.gz, src.floor)]);
    const queue: TileState[] = [src];
    while (queue.length > 0 && src.stationWater > 0.5) {
      const cur = queue.shift()!;
      for (const n of getNeighbors(tiles, cur)) {
        const nk = tileKey(n.gx, n.gz, n.floor);
        if (visited.has(nk)) continue;
        visited.add(nk);
        if (n.station === 'waterPipe') {
          queue.push(n);
        } else if (n.station === 'sprinkler' && n.stationWater < 98) {
          const transfer = Math.min(src.stationWater, 100 - n.stationWater, dt * 25);
          src.stationWater -= transfer;
          n.stationWater += transfer;
        } else if (n.station === 'waterTank' && src.station === 'electricPurifier' && n.stationWater < 98) {
          const transfer = Math.min(src.stationWater, 100 - n.stationWater, dt * 20);
          src.stationWater -= transfer;
          n.stationWater += transfer;
        }
      }
    }
  }
}

export function stepPowerAndAutomation(
  tiles: Map<string, TileState>,
  raftSpeed: number,
  windSpeed: number,
  dt: number
): void {
  stepPipeNetworks(tiles, dt);

  for (const t of tiles.values()) {
    const isAdvBat = t.stationLabel === 'batteryAdv';
    const drainScale = isAdvBat ? 0.35 : 1.0;

    // Wind turbine charges an inserted battery freely on 2F
    if (t.station === 'windTurbine') {
      if (t.stationLabel === 'batterySimple' || t.stationLabel === 'batteryAdv') {
        t.stationBattery = Math.min(100, t.stationBattery + dt * (2.6 + windSpeed * 1.2));
        t.stationState = t.stationBattery >= 100 ? 'ready' : 'working';
        t.stationProgress = t.stationBattery / 100;
      } else {
        t.stationState = 'idle';
        t.stationProgress = 0;
      }
    }

    // Battery charger consumes biofuel to recharge an inserted battery
    if (t.station === 'batteryCharger') {
      const hasBat = t.stationLabel === 'batterySimple' || t.stationLabel === 'batteryAdv';
      if (hasBat && t.stationFuel > 0 && t.stationBattery < 100) {
        t.stationFuel = Math.max(0, t.stationFuel - dt * 1.8);
        t.stationBattery = Math.min(100, t.stationBattery + dt * 6.0);
        t.stationState = 'working';
        t.stationProgress = t.stationBattery / 100;
      } else if (hasBat && t.stationBattery >= 100) {
        t.stationState = 'ready';
        t.stationProgress = 1;
      } else {
        t.stationState = 'idle';
        t.stationProgress = hasBat ? t.stationBattery / 100 : 0;
      }
    }

    // Receiver gently draws battery power when installed
    if (t.station === 'receiver' && t.stationBattery > 0) {
      t.stationBattery = Math.max(0, t.stationBattery - dt * 0.12 * drainScale);
      t.stationState = t.stationBattery > 0 ? 'working' : 'idle';
    }

    // Sprinkler auto-waters surrounding plots & grass plots (O(1) spatial hash lookup)
    if (t.station === 'sprinkler') {
      if (t.stationBattery > 0 && t.stationWater > 0) {
        t.stationBattery = Math.max(0, t.stationBattery - dt * 0.35 * drainScale);
        t.stationWater = Math.max(0, t.stationWater - dt * 0.9);
        t.stationState = 'working';
        for (let dx = -2; dx <= 2; dx++) {
          for (let dz = -2; dz <= 2; dz++) {
            if (dx * dx + dz * dz > 6.76) continue;
            const other = tiles.get(tileKey(t.gx + dx, t.gz + dz, t.floor));
            if (!other) continue;
            if (other.station === 'plotGrass') {
              other.stationWater = Math.min(100, other.stationWater + dt * 14);
            } else if (other.crop) {
              other.crop.water = Math.min(1, other.crop.water + dt * 0.14);
            }
          }
        }
      } else {
        t.stationState = 'idle';
      }
    }

    // Paint mill grinds flowers into paint only while raft is moving
    if (t.station === 'paintMill' && t.stationState === 'working' && raftSpeed > 0.2) {
      t.stationTimer -= dt * Math.min(2.5, raftSpeed * 0.9);
      t.stationProgress = Math.max(0, Math.min(1, 1 - t.stationTimer / 10));
      if (t.stationTimer <= 0) {
        t.stationTimer = 0;
        t.stationState = 'ready';
        t.stationProgress = 1;
      }
    }

    // Electric purifier generates fresh water continuously while powered
    if (t.station === 'electricPurifier') {
      if (t.stationBattery > 0 && t.stationWater < 100) {
        t.stationBattery = Math.max(0, t.stationBattery - dt * 0.5 * drainScale);
        t.stationWater = Math.min(100, t.stationWater + dt * 7.5);
        t.stationState = t.stationWater >= 100 ? 'ready' : 'working';
      } else if (t.stationWater >= 100) {
        t.stationState = 'ready';
      } else {
        t.stationState = 'idle';
      }
    }

    // Recycler compacts loaded trash material into a Trash Cube while powered
    if (t.station === 'recycler' && t.stationState === 'working') {
      if (t.stationBattery > 0) {
        t.stationBattery = Math.max(0, t.stationBattery - dt * 0.65 * drainScale);
        t.stationTimer -= dt;
        t.stationProgress = Math.max(0, Math.min(1, 1 - t.stationTimer / 12));
        if (t.stationTimer <= 0) {
          t.stationTimer = 0;
          t.stationState = 'ready';
          t.stationProgress = 1;
          t.stationCount += 1;
        }
      }
    }
  }
}

export function updateTradingTier(trading: TradingState): void {
  if (trading.reputation >= TRADING_TIER_THRESHOLDS[3]) trading.tier = 3;
  else if (trading.reputation >= TRADING_TIER_THRESHOLDS[2]) trading.tier = 2;
  else trading.tier = 1;
}

export function executeTradeBuy(
  trading: TradingState,
  slots: ContainerSlot[],
  itemId: ItemId
): { ok: true; qty: number } | { ok: false; reason: string } {
  const listing = TRADING_BUY_CATALOG.find((l) => l.itemId === itemId);
  if (!listing) return { ok: false, reason: '该商品不在贸易清单内' };
  if (trading.tier < listing.tier) {
    return { ok: false, reason: `需要贸易站声望 Tier ${listing.tier}` };
  }
  if (listing.coinCost > 0 && countItemInSlots(slots, 'tradeCoin') < listing.coinCost) {
    return { ok: false, reason: `贸易币不足 (需 ${listing.coinCost})` };
  }
  if (listing.trashCost > 0 && countItemInSlots(slots, 'trashCube') < listing.trashCost) {
    return { ok: false, reason: `垃圾方块不足 (需 ${listing.trashCost})` };
  }
  if (!canFitInSlots(slots, listing.itemId, listing.qty)) {
    return { ok: false, reason: '背包空间不足' };
  }
  if (listing.coinCost > 0) consumeFromSlots(slots, { tradeCoin: listing.coinCost });
  if (listing.trashCost > 0) consumeFromSlots(slots, { trashCube: listing.trashCost });
  insertIntoSlots(slots, listing.itemId, listing.qty);
  return { ok: true, qty: listing.qty };
}

export function executeTradeSell(
  trading: TradingState,
  slots: ContainerSlot[],
  itemId: ItemId,
  qty = 1
): { ok: true; coinsEarned: number } | { ok: false; reason: string } {
  const def = ITEMS[itemId];
  const unitCoins = def.sellCoins ?? 0;
  if (unitCoins <= 0) return { ok: false, reason: '贸易站不收购该物品' };
  const have = countItemInSlots(slots, itemId);
  const sellQty = Math.min(have, Math.max(1, qty));
  if (sellQty <= 0) return { ok: false, reason: '没有可出售的数量' };
  const earned = unitCoins * sellQty;
  consumeFromSlots(slots, { [itemId]: sellQty });
  insertIntoSlots(slots, 'tradeCoin', earned);
  trading.reputation += earned;
  updateTradingTier(trading);
  return { ok: true, coinsEarned: earned };
}
