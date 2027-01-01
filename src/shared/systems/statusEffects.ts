import { DIFFICULTY_CONFIGS, SURVIVAL_CONFIG } from '../gameConfig.js';
import type { DifficultyId, PlayerState } from '../types.js';

export type StatusSeverity = 'none' | 'warn' | 'critical';
export type StatusTone = 'critical' | 'warn' | 'good' | 'info';
export type StatusBadgeIcon = 'heart' | 'hunger' | 'thirst' | 'oxygen' | 'shield' | 'regen';

export interface StatusBadge {
  id:
    | 'downed'
    | 'drowning'
    | 'lowOxygen'
    | 'hpCritical'
    | 'hpLow'
    | 'dehydrating'
    | 'thirstCritical'
    | 'thirsty'
    | 'starving'
    | 'hungerCritical'
    | 'hungry'
    | 'invuln'
    | 'regen'
    | 'goldenHunger'
    | 'goldenThirst';
  label: string;
  detail: string;
  tone: StatusTone;
  icon: StatusBadgeIcon;
  priority: number;
}

export interface StatusEdgeIntensities {
  /** 0..1 crimson low-HP peripheral vignette intensity */
  hpLow: number;
  /** 0..1 immediate scarlet hit-impact flash intensity */
  hitFlash: number;
  /** 0..1 dry sand / cracked salt thirst peripheral vignette intensity */
  thirstLow: number;
  /** 0..1 hollow ochre-umber hunger peripheral vignette intensity */
  hungerLow: number;
  /** 0..1 abyssal teal-blue low-oxygen peripheral vignette intensity */
  oxygenLow: number;
  /** 0..1 dark charcoal-crimson downed vignette intensity */
  downed: number;
  /** True if HP is actively draining from starvation, dehydration, or drowning */
  draining: boolean;
}

export interface PlayerStatusReport {
  hpSeverity: StatusSeverity;
  hungerSeverity: StatusSeverity;
  thirstSeverity: StatusSeverity;
  oxygenSeverity: StatusSeverity;
  hpRatio: number;
  hungerRatio: number;
  thirstRatio: number;
  oxygenRatio: number;
  isStarving: boolean;
  isDehydrating: boolean;
  isDrowning: boolean;
  isRegenerating: boolean;
  badges: StatusBadge[];
  edges: StatusEdgeIntensities;
  /** Tooltip summary for each vital bar */
  tooltips: {
    hp: string;
    hunger: string;
    thirst: string;
    oxygen: string;
  };
}

export const STATUS_THRESHOLDS = {
  HP_WARN: 35,
  HP_CRITICAL: 20,
  HUNGER_WARN: 30,
  HUNGER_CRITICAL: 12,
  THIRST_WARN: 30,
  THIRST_CRITICAL: 12,
  OXYGEN_WARN_RATIO: 0.35,
  OXYGEN_CRITICAL_RATIO: 0.15,
  HIT_FLASH_REF: 0.35,
} as const;

export type PlayerStatusInput = Pick<
  PlayerState,
  | 'hp'
  | 'maxHp'
  | 'hunger'
  | 'bonusHunger'
  | 'thirst'
  | 'bonusThirst'
  | 'oxygen'
  | 'maxOxygen'
  | 'diving'
  | 'downed'
  | 'hitFlash'
> & {
  invulnTimer?: number;
};

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function severityRatio(value: number, warnAt: number): number {
  if (warnAt <= 0) return 0;
  return clamp01((warnAt - value) / warnAt);
}

/**
 * Pure SSOT evaluation of a player's survival status.
 * Drives HUD vital bar states, status effect chips, tooltips, and screen-edge vignette intensities.
 */
export function evaluatePlayerStatus(
  player: PlayerStatusInput,
  difficulty: DifficultyId = 'normal'
): PlayerStatusReport {
  const diff = DIFFICULTY_CONFIGS[difficulty] ?? DIFFICULTY_CONFIGS.normal;
  const maxHp = Math.max(1, player.maxHp || SURVIVAL_CONFIG.PLAYER_MAX_HP);
  const maxOxy = Math.max(1, player.maxOxygen || SURVIVAL_CONFIG.BASE_MAX_OXYGEN);

  const hp = Math.max(0, Math.min(maxHp, player.hp));
  const hunger = Math.max(0, Math.min(SURVIVAL_CONFIG.PLAYER_MAX_HUNGER, player.hunger));
  const bonusHunger = Math.max(0, player.bonusHunger || 0);
  const thirst = Math.max(0, Math.min(SURVIVAL_CONFIG.PLAYER_MAX_THIRST, player.thirst));
  const bonusThirst = Math.max(0, player.bonusThirst || 0);
  const oxygen = Math.max(0, Math.min(maxOxy, player.oxygen));
  const hpRatio = clamp01(hp / maxHp);
  const hungerRatio = clamp01(hunger / SURVIVAL_CONFIG.PLAYER_MAX_HUNGER);
  const thirstRatio = clamp01(thirst / SURVIVAL_CONFIG.PLAYER_MAX_THIRST);
  const oxygenRatio = clamp01(oxygen / maxOxy);
  const invuln = Math.max(0, player.invulnTimer ?? 0);
  const survivalActive = diff.hungerDrainMult > 0 || diff.thirstDrainMult > 0;

  // Severities
  let hpSeverity: StatusSeverity = 'none';
  if (player.downed || hp <= 0 || hp <= STATUS_THRESHOLDS.HP_CRITICAL) {
    hpSeverity = 'critical';
  } else if (hp <= STATUS_THRESHOLDS.HP_WARN) {
    hpSeverity = 'warn';
  }

  let hungerSeverity: StatusSeverity = 'none';
  if (bonusHunger <= 0) {
    if (hunger <= STATUS_THRESHOLDS.HUNGER_CRITICAL) hungerSeverity = 'critical';
    else if (hunger <= STATUS_THRESHOLDS.HUNGER_WARN) hungerSeverity = 'warn';
  }

  let thirstSeverity: StatusSeverity = 'none';
  if (bonusThirst <= 0) {
    if (thirst <= STATUS_THRESHOLDS.THIRST_CRITICAL) thirstSeverity = 'critical';
    else if (thirst <= STATUS_THRESHOLDS.THIRST_WARN) thirstSeverity = 'warn';
  }

  let oxygenSeverity: StatusSeverity = 'none';
  if (player.diving || oxygen < maxOxy - 0.5) {
    if (oxygenRatio <= STATUS_THRESHOLDS.OXYGEN_CRITICAL_RATIO) oxygenSeverity = 'critical';
    else if (oxygenRatio <= STATUS_THRESHOLDS.OXYGEN_WARN_RATIO) oxygenSeverity = 'warn';
  }

  const isStarving = !player.downed && survivalActive && bonusHunger <= 0 && hunger <= 0;
  const isDehydrating = !player.downed && survivalActive && bonusThirst <= 0 && thirst <= 0;
  const isDrowning = !player.downed && player.diving && oxygen <= 0;
  const isRegenerating =
    !player.downed &&
    hp > 0 &&
    hp < maxHp &&
    hunger >= SURVIVAL_CONFIG.REGEN_THRESHOLD &&
    thirst >= SURVIVAL_CONFIG.REGEN_THRESHOLD;
  const draining = !player.downed && invuln <= 0 && (isStarving || isDehydrating || isDrowning);

  // Screen-edge vignette intensities (0..1)
  const hpLowIntensity = player.downed
    ? 0
    : hp <= STATUS_THRESHOLDS.HP_WARN
      ? Math.max(0.18, Math.pow(severityRatio(hp, STATUS_THRESHOLDS.HP_WARN), 0.78))
      : 0;
  const thirstLowIntensity =
    !player.downed && bonusThirst <= 0 && thirst <= STATUS_THRESHOLDS.THIRST_WARN
      ? Math.max(0.16, Math.pow(severityRatio(thirst, STATUS_THRESHOLDS.THIRST_WARN), 0.85))
      : 0;
  const hungerLowIntensity =
    !player.downed && bonusHunger <= 0 && hunger <= STATUS_THRESHOLDS.HUNGER_WARN
      ? Math.max(0.16, Math.pow(severityRatio(hunger, STATUS_THRESHOLDS.HUNGER_WARN), 0.85))
      : 0;
  const oxygenLowIntensity =
    !player.downed && (player.diving || oxygen < maxOxy - 0.5) && oxygenRatio <= STATUS_THRESHOLDS.OXYGEN_WARN_RATIO
      ? Math.max(0.18, Math.pow(severityRatio(oxygenRatio, STATUS_THRESHOLDS.OXYGEN_WARN_RATIO), 0.82))
      : 0;
  const hitFlashIntensity = clamp01(Math.max(0, player.hitFlash || 0) / STATUS_THRESHOLDS.HIT_FLASH_REF);

  const badges: StatusBadge[] = [];

  if (player.downed) {
    badges.push({
      id: 'downed',
      label: '已倒地',
      detail: '等待队友救援或自动在木筏复活',
      tone: 'critical',
      icon: 'heart',
      priority: 100,
    });
  } else {
    if (isDrowning) {
      badges.push({
        id: 'drowning',
        label: '窒息',
        detail: `氧气耗尽 · 生命每秒 -${SURVIVAL_CONFIG.DROWN_HP_DRAIN_PER_SEC.toFixed(1)}`,
        tone: 'critical',
        icon: 'oxygen',
        priority: 95,
      });
    } else if (oxygenSeverity !== 'none') {
      badges.push({
        id: 'lowOxygen',
        label: oxygenSeverity === 'critical' ? '缺氧危急' : '氧气偏低',
        detail: `剩余氧气 ${Math.round(oxygenRatio * 100)}% · 尽快上浮换气`,
        tone: oxygenSeverity === 'critical' ? 'critical' : 'warn',
        icon: 'oxygen',
        priority: oxygenSeverity === 'critical' ? 88 : 52,
      });
    }

    if (hpSeverity === 'critical') {
      badges.push({
        id: 'hpCritical',
        label: '生命危急',
        detail: `生命 ${Math.round(hp)}/${Math.round(maxHp)} · 尽快补充熟食、淡水或药膏`,
        tone: 'critical',
        icon: 'heart',
        priority: 92,
      });
    } else if (hpSeverity === 'warn') {
      badges.push({
        id: 'hpLow',
        label: '生命偏低',
        detail: `生命 ${Math.round(hp)}/${Math.round(maxHp)} · 建议尽快治疗`,
        tone: 'warn',
        icon: 'heart',
        priority: 58,
      });
    }

    if (isDehydrating) {
      badges.push({
        id: 'dehydrating',
        label: '严重脱水',
        detail: `口渴归零 · 生命每秒 -${SURVIVAL_CONFIG.DEHYDRATE_HP_DRAIN_PER_SEC.toFixed(1)}`,
        tone: 'critical',
        icon: 'thirst',
        priority: 90,
      });
    } else if (thirstSeverity === 'critical') {
      badges.push({
        id: 'thirstCritical',
        label: '极度口渴',
        detail: `口渴 ${Math.round(thirst)}/100 · 即将脱水扣血，请喝淡水`,
        tone: 'critical',
        icon: 'thirst',
        priority: 82,
      });
    } else if (thirstSeverity === 'warn') {
      badges.push({
        id: 'thirsty',
        label: '口渴',
        detail: `口渴 ${Math.round(thirst)}/100 · 建议饮用淡水`,
        tone: 'warn',
        icon: 'thirst',
        priority: 50,
      });
    }

    if (isStarving) {
      badges.push({
        id: 'starving',
        label: '严重饥饿',
        detail: `饥饿归零 · 生命每秒 -${SURVIVAL_CONFIG.STARVE_HP_DRAIN_PER_SEC.toFixed(1)}`,
        tone: 'critical',
        icon: 'hunger',
        priority: 89,
      });
    } else if (hungerSeverity === 'critical') {
      badges.push({
        id: 'hungerCritical',
        label: '极度饥饿',
        detail: `饥饿 ${Math.round(hunger)}/100 · 即将饥饿扣血，请进食`,
        tone: 'critical',
        icon: 'hunger',
        priority: 80,
      });
    } else if (hungerSeverity === 'warn') {
      badges.push({
        id: 'hungry',
        label: '饥饿',
        detail: `饥饿 ${Math.round(hunger)}/100 · 建议食用熟食`,
        tone: 'warn',
        icon: 'hunger',
        priority: 48,
      });
    }

    if (invuln > 0.05) {
      badges.push({
        id: 'invuln',
        label: '保护',
        detail: `复活无敌保护剩余 ${invuln.toFixed(1)}s`,
        tone: 'info',
        icon: 'shield',
        priority: 30,
      });
    }
    if (isRegenerating) {
      badges.push({
        id: 'regen',
        label: '回血',
        detail: `饱食与水分充足 · 生命每秒 +${SURVIVAL_CONFIG.REGEN_HP_PER_SEC.toFixed(2)}`,
        tone: 'good',
        icon: 'regen',
        priority: 20,
      });
    }
    if (bonusHunger > 0.5) {
      badges.push({
        id: 'goldenHunger',
        label: `黄金饱食 +${Math.round(bonusHunger)}`,
        detail: '黄金饱食度优先抵消饥饿消耗',
        tone: 'good',
        icon: 'hunger',
        priority: 12,
      });
    }
    if (bonusThirst > 0.5) {
      badges.push({
        id: 'goldenThirst',
        label: `黄金水分 +${Math.round(bonusThirst)}`,
        detail: '黄金水分值优先抵消口渴消耗',
        tone: 'good',
        icon: 'thirst',
        priority: 11,
      });
    }
  }

  badges.sort((a, b) => b.priority - a.priority);

  const hpTip = player.downed
    ? '已倒地 · 等待队友救援或自动复活'
    : draining
      ? `生命 ${Math.round(hp)}/${Math.round(maxHp)} · 正在持续流失`
      : isRegenerating
        ? `生命 ${Math.round(hp)}/${Math.round(maxHp)} · 自然缓慢恢复中`
        : hpSeverity === 'critical'
          ? `生命 ${Math.round(hp)}/${Math.round(maxHp)} · 生命危急`
          : hpSeverity === 'warn'
            ? `生命 ${Math.round(hp)}/${Math.round(maxHp)} · 生命偏低`
            : `生命 ${Math.round(hp)}/${Math.round(maxHp)}`;

  const hungerTip =
    bonusHunger > 0.5
      ? `饥饿 ${Math.round(hunger)}/100 (+${Math.round(bonusHunger)} 黄金饱食)`
      : isStarving
        ? `饥饿 0/100 · 正在饥饿扣血 (-${SURVIVAL_CONFIG.STARVE_HP_DRAIN_PER_SEC.toFixed(1)}/s)`
        : hungerSeverity === 'critical'
          ? `饥饿 ${Math.round(hunger)}/100 · 极度饥饿，请尽快进食`
          : hungerSeverity === 'warn'
            ? `饥饿 ${Math.round(hunger)}/100 · 有点饿了`
            : `饥饿 ${Math.round(hunger)}/100`;

  const thirstTip =
    bonusThirst > 0.5
      ? `口渴 ${Math.round(thirst)}/100 (+${Math.round(bonusThirst)} 黄金水分)`
      : isDehydrating
        ? `口渴 0/100 · 正在脱水扣血 (-${SURVIVAL_CONFIG.DEHYDRATE_HP_DRAIN_PER_SEC.toFixed(1)}/s)`
        : thirstSeverity === 'critical'
          ? `口渴 ${Math.round(thirst)}/100 · 极度口渴，请尽快喝水`
          : thirstSeverity === 'warn'
            ? `口渴 ${Math.round(thirst)}/100 · 口渴了`
            : `口渴 ${Math.round(thirst)}/100`;

  const oxyTip = isDrowning
    ? `氧气 0% · 正在窒息扣血 (-${SURVIVAL_CONFIG.DROWN_HP_DRAIN_PER_SEC.toFixed(1)}/s)`
    : oxygenSeverity !== 'none'
      ? `氧气 ${Math.round(oxygenRatio * 100)}% · 尽快上浮换气`
      : `氧气 ${Math.round(oxygenRatio * 100)}%`;

  return {
    hpSeverity,
    hungerSeverity,
    thirstSeverity,
    oxygenSeverity,
    hpRatio,
    hungerRatio,
    thirstRatio,
    oxygenRatio,
    isStarving,
    isDehydrating,
    isDrowning,
    isRegenerating,
    badges,
    edges: {
      hpLow: hpLowIntensity,
      hitFlash: hitFlashIntensity,
      thirstLow: thirstLowIntensity,
      hungerLow: hungerLowIntensity,
      oxygenLow: oxygenLowIntensity,
      downed: player.downed ? 1 : 0,
      draining,
    },
    tooltips: {
      hp: hpTip,
      hunger: hungerTip,
      thirst: thirstTip,
      oxygen: oxyTip,
    },
  };
}
