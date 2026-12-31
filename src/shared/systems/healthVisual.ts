/**
 * SSOT health-to-art thresholds.
 * The game never renders floating HP bars: entities communicate damage
 * through procedural pixel-art variants driven by these deterministic stages.
 */
export type DamageVisualStage = 0 | 1 | 2;

export const DAMAGE_STAGE_WOUNDED_RATIO = 0.66;
export const DAMAGE_STAGE_CRITICAL_RATIO = 0.33;

export function getDamageVisualStage(hp: number, maxHp: number): DamageVisualStage {
  if (!Number.isFinite(maxHp) || maxHp <= 0) return 2;
  const safeHp = Number.isFinite(hp) ? hp : 0;
  const ratio = Math.max(0, Math.min(1, safeHp / maxHp));
  if (ratio > DAMAGE_STAGE_WOUNDED_RATIO) return 0;
  if (ratio > DAMAGE_STAGE_CRITICAL_RATIO) return 1;
  return 2;
}
