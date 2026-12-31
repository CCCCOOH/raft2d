import { STATION_META } from '../data/stations.js';
import { ITEMS, countItemInSlots } from '../gameConfig.js';
import type {
  BuildMode,
  ContainerSlot,
  FloorLevel,
  GhostBlueprint,
  ItemId,
  ResourceCost,
} from '../types.js';

export type BlueprintLayer = 'foundation' | 'armor' | 'station';

export function getBlueprintLayer(mode: BuildMode): BlueprintLayer {
  if (mode === 'tile' || mode === 'triangleTile' || mode === 'elevatedTile') return 'foundation';
  if (mode === 'armor') return 'armor';
  return 'station';
}

export function isBlueprintPlaceableMode(mode: BuildMode): boolean {
  return mode !== 'none' && mode !== 'demolish' && mode !== 'paint';
}

export function blueprintSlotKey(
  gx: number,
  gz: number,
  floor: FloorLevel,
  mode: BuildMode,
  rotation = 0
): string {
  const layer = getBlueprintLayer(mode);
  const isWallMode = mode !== 'none' && mode !== 'demolish' && mode !== 'paint' && mode !== 'tile' && mode !== 'triangleTile' && mode !== 'elevatedTile' && mode !== 'armor' && Boolean(STATION_META[mode as keyof typeof STATION_META]?.isWall);
  if (isWallMode) {
    return `${gx},${gz}@${floor}:${layer}:e${buildRotationQuarter(rotation)}`;
  }
  return `${gx},${gz}@${floor}:${layer}`;
}

export function normalizeBuildRotation(rad = 0): number {
  if (!Number.isFinite(rad)) return 0;
  const step = Math.PI / 2;
  const snapped = Math.round(rad / step) * step;
  return ((snapped % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
}

/** Quarter-turn index (0..3) for a build rotation: 0=+Z(下), 1=+X(右), 2=-Z(上), 3=-X(左). */
export function buildRotationQuarter(rad = 0): 0 | 1 | 2 | 3 {
  const snapped = normalizeBuildRotation(rad);
  const q = Math.round(snapped / (Math.PI / 2)) % 4;
  return (((q % 4) + 4) % 4) as 0 | 1 | 2 | 3;
}

/** Canonical yaw (0 / 90 / 180 / 270 deg) for a build rotation. */
export function buildRotationYaw(rad = 0): number {
  return buildRotationQuarter(rad) * (Math.PI / 2);
}

const BUILD_FACING_LABELS = ['朝下', '朝右', '朝上', '朝左'] as const;

/** Human-readable facing label matching the 2.5D screen-space quarter-turn. */
export function buildFacingLabel(rad = 0): string {
  return BUILD_FACING_LABELS[buildRotationQuarter(rad)];
}

export function getBlueprintRemaining(bp: Pick<GhostBlueprint, 'required' | 'contributed'>): ResourceCost {
  const out: ResourceCost = {};
  for (const [k, rawReq] of Object.entries(bp.required) as Array<[ItemId, number]>) {
    const req = Math.max(0, Math.floor(rawReq || 0));
    const got = Math.max(0, Math.floor(bp.contributed[k] ?? 0));
    const rem = req - got;
    if (rem > 0) out[k] = rem;
  }
  return out;
}

export interface BlueprintProgressPart {
  itemId: ItemId;
  name: string;
  have: number;
  need: number;
  remain: number;
}

export interface BlueprintProgressSummary {
  contributedTotal: number;
  requiredTotal: number;
  ratio: number;
  complete: boolean;
  parts: BlueprintProgressPart[];
}

export function getBlueprintProgress(bp: Pick<GhostBlueprint, 'required' | 'contributed'>): BlueprintProgressSummary {
  let contributedTotal = 0;
  let requiredTotal = 0;
  const parts: BlueprintProgressPart[] = [];

  for (const [itemId, rawNeed] of Object.entries(bp.required) as Array<[ItemId, number]>) {
    const need = Math.max(0, Math.floor(rawNeed || 0));
    if (need <= 0) continue;
    const have = Math.min(need, Math.max(0, Math.floor(bp.contributed[itemId] ?? 0)));
    const remain = Math.max(0, need - have);
    requiredTotal += need;
    contributedTotal += have;
    parts.push({
      itemId,
      name: ITEMS[itemId]?.shortName ?? ITEMS[itemId]?.name ?? itemId,
      have,
      need,
      remain,
    });
  }

  return {
    contributedTotal,
    requiredTotal,
    ratio: requiredTotal > 0 ? contributedTotal / requiredTotal : 1,
    complete: requiredTotal === 0 || contributedTotal >= requiredTotal,
    parts,
  };
}

export function formatBlueprintProgressText(bp: Pick<GhostBlueprint, 'required' | 'contributed'>): string {
  const { parts } = getBlueprintProgress(bp);
  if (parts.length === 0) return '已就绪';
  return parts.map((pt) => `${pt.name} ${pt.have}/${pt.need}`).join(' · ');
}

export function canPlayerContributeToBlueprint(
  inv: ReadonlyArray<ContainerSlot>,
  bp: Pick<GhostBlueprint, 'required' | 'contributed'>
): boolean {
  const rem = getBlueprintRemaining(bp);
  for (const [itemId, need] of Object.entries(rem) as Array<[ItemId, number]>) {
    if (need > 0 && countItemInSlots(inv as ContainerSlot[], itemId) > 0) return true;
  }
  return false;
}

/**
 * Compute atomic material contribution transfer strictly bounded by BOTH
 * player inventory ownership and remaining blueprint demand (never negative, never over-contributed).
 */
export function computeContributionBatch(
  inv: ReadonlyArray<ContainerSlot>,
  bp: Pick<GhostBlueprint, 'required' | 'contributed'>,
  mode: 'all' | 'one' = 'all'
): ResourceCost {
  const rem = getBlueprintRemaining(bp);
  const batch: ResourceCost = {};
  for (const [itemId, need] of Object.entries(rem) as Array<[ItemId, number]>) {
    if (need <= 0) continue;
    const owned = countItemInSlots(inv as ContainerSlot[], itemId);
    if (owned <= 0) continue;
    const take = mode === 'one' ? 1 : Math.min(owned, need);
    batch[itemId] = take;
    if (mode === 'one') break;
  }
  return batch;
}
