import { STORY_CHAPTERS } from '../data/index.js';
import type {
  ActiveOceanEvent,
  BlueprintId,
  GameSnapshot,
  IslandEntity,
  ItemId,
  NavigationState,
  OceanEventKind,
  ResearchMaterial,
  StoryIslandId,
  StoryState,
  TileState,
  TradingState,
  VoyageBounty,
  VoyageBountyMetric,
  VoyageState,
} from '../types.js';

export type VoyageActionShortcut =
  | 'handbook_build'
  | 'handbook_craft'
  | 'handbook_research'
  | 'notebook'
  | 'radar'
  | 'none';

export interface VoyageObjectiveSummary {
  stageId: string;
  stageIndex: number;
  totalStages: number;
  title: string;
  hint: string;
  detail: string;
  progressPct: number; // 0..100
  shortcut: VoyageActionShortcut;
  shortcutLabel: string;
  rewardCoins: number;
  rewardRep: number;
  rewardItem?: ItemId;
  rewardItemQty?: number;
  storyId?: StoryIslandId;
  targetCode?: string;
}

export interface VoyageMilestoneReward {
  stageId: string;
  title: string;
  coins: number;
  rep: number;
  item?: ItemId;
  itemQty?: number;
}

interface BountyTemplate {
  metric: VoyageBountyMetric;
  title: string;
  desc: string;
  target: number;
  rewardCoins: number;
  rewardRep: number;
  rewardItem?: ItemId;
  rewardItemQty?: number;
  tier: 1 | 2 | 3;
  minChapter: number;
}

export const VOYAGE_BOUNTY_POOL: ReadonlyArray<BountyTemplate> = [
  // Tier 1: Immediate early-game momentum
  {
    metric: 'salvage',
    title: '海面打捞',
    desc: '用钩子或拾取收集 8 件海面漂流物资',
    target: 8,
    rewardCoins: 1,
    rewardRep: 1,
    rewardItem: 'rope',
    rewardItemQty: 2,
    tier: 1,
    minChapter: 0,
  },
  {
    metric: 'buildTiles',
    title: '扩建木筏',
    desc: '扩建、加固或搭建 4 块木筏结构',
    target: 4,
    rewardCoins: 1,
    rewardRep: 1,
    rewardItem: 'nail',
    rewardItemQty: 3,
    tier: 1,
    minChapter: 0,
  },
  {
    metric: 'cooking',
    title: '海上炊烟',
    desc: '烤制熟食、蒸馏淡水或烹饪料理 2 次',
    target: 2,
    rewardCoins: 1,
    rewardRep: 1,
    rewardItem: 'potato',
    rewardItemQty: 3,
    tier: 1,
    minChapter: 0,
  },
  {
    metric: 'sharkDefense',
    title: '驱鲨护船',
    desc: '用长矛命中或击退鲨鱼 3 次',
    target: 3,
    rewardCoins: 2,
    rewardRep: 2,
    rewardItem: 'healingSalve',
    rewardItemQty: 1,
    tier: 1,
    minChapter: 0,
  },
  {
    metric: 'islandExplore',
    title: '荒岛踏勘',
    desc: '在岛屿上采集 4 处林木或作物资源',
    target: 4,
    rewardCoins: 2,
    rewardRep: 2,
    rewardItem: 'scrap',
    rewardItemQty: 3,
    tier: 1,
    minChapter: 0,
  },
  {
    metric: 'fishing',
    title: '海钓收获',
    desc: '使用鱼竿成功钓起 2 条海鱼',
    target: 2,
    rewardCoins: 2,
    rewardRep: 1,
    rewardItem: 'baitBasic',
    rewardItemQty: 2,
    tier: 1,
    minChapter: 0,
  },
  // Tier 2: Mid-game exploration, diving, combat & treasure
  {
    metric: 'reefDive',
    title: '深海采礁',
    desc: '下潜至岛屿礁盘采集 4 处水下矿脉或海藻',
    target: 4,
    rewardCoins: 2,
    rewardRep: 2,
    rewardItem: 'metalOre',
    rewardItemQty: 2,
    tier: 2,
    minChapter: 0,
  },
  {
    metric: 'treasureHunt',
    title: '寻宝奇兵',
    desc: '开启补给箱、探索岩洞或挖掘宝藏 2 次',
    target: 2,
    rewardCoins: 3,
    rewardRep: 2,
    rewardItem: 'bolt',
    rewardItemQty: 2,
    tier: 2,
    minChapter: 0,
  },
  {
    metric: 'combatHunt',
    title: '荒野猎手',
    desc: '击败 2 只岛屿敌人或海底守卫',
    target: 2,
    rewardCoins: 3,
    rewardRep: 2,
    rewardItem: 'leather',
    rewardItemQty: 2,
    tier: 2,
    minChapter: 1,
  },
  {
    metric: 'tradeAction',
    title: '远洋商客',
    desc: '在岛屿贸易站完成 2 次买卖交易',
    target: 2,
    rewardCoins: 2,
    rewardRep: 2,
    rewardItem: 'trashCube',
    rewardItemQty: 1,
    tier: 2,
    minChapter: 1,
  },
  // Tier 3: Late-game mastery
  {
    metric: 'salvage',
    title: '远洋大丰收',
    desc: '累计捞取或拾取 18 件漂流物资',
    target: 18,
    rewardCoins: 3,
    rewardRep: 3,
    rewardItem: 'copperOre',
    rewardItemQty: 3,
    tier: 3,
    minChapter: 2,
  },
  {
    metric: 'reefDive',
    title: '深渊探矿',
    desc: '采集 7 处水下矿脉、珊瑚或钛矿',
    target: 7,
    rewardCoins: 4,
    rewardRep: 3,
    rewardItem: 'titaniumOre',
    rewardItemQty: 2,
    tier: 3,
    minChapter: 2,
  },
];

export const VOYAGE_BOUNTY_SLOTS = 3;

export const BOTTLE_LORE_NOTES: ReadonlyArray<string> = [
  '「北方的无线电塔还在发报，记得把 3 根天线架在二层并隔开 4 格。」',
  '「大岛浅海藏着金属矿和巨蛤珍珠，小心礁石里的河豚！」',
  '「听说把多余木板压成垃圾方块，能在岛屿贸易站换到稀有装备。」',
  '「瓦萨加坦号的引擎图纸能逆风破浪，巴尔博亚就在逆风深处。」',
  '「每次靠岛先把船锚放下，鲨鱼和海流就不会把家推走。」',
  '「沉船暗礁的补给箱藏着好货，记得带铲子挖岛上的闪光土堆。」',
  '「用烹饪锅煮出黄金饱食料理，探险与打 Boss 时能稳稳撑住！」',
  '「极地浮冰的海底有珍贵钛矿脉，带氧气瓶和脚蹼下潜效率翻倍。」',
];

function deterministicRoll(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function pickNextBounty(
  existing: ReadonlyArray<VoyageBounty>,
  completedCount: number,
  currentChapter: number,
  seed: number
): VoyageBounty {
  const usedMetrics = new Set(existing.map((b) => b.metric));
  const eligible = VOYAGE_BOUNTY_POOL.filter(
    (tpl) => tpl.minChapter <= currentChapter && !usedMetrics.has(tpl.metric)
  );
  const pool = eligible.length > 0 ? eligible : VOYAGE_BOUNTY_POOL.filter((t) => !usedMetrics.has(t.metric));
  const finalPool = pool.length > 0 ? pool : VOYAGE_BOUNTY_POOL;
  const idx = Math.floor(deterministicRoll(seed + completedCount * 37 + existing.length * 13) * finalPool.length);
  const tpl = finalPool[Math.min(finalPool.length - 1, Math.max(0, idx))];
  return {
    id: `bounty_${completedCount}_${tpl.metric}_${Math.floor(deterministicRoll(seed + completedCount * 71) * 9999)}`,
    metric: tpl.metric,
    title: tpl.title,
    desc: tpl.desc,
    progress: 0,
    target: tpl.target,
    rewardCoins: tpl.rewardCoins,
    rewardRep: tpl.rewardRep,
    rewardItem: tpl.rewardItem,
    rewardItemQty: tpl.rewardItemQty,
    tier: tpl.tier,
  };
}

export function createInitialVoyageState(seed = 1): VoyageState {
  const bounties: VoyageBounty[] = [];
  // Seed first 3 diverse early-game bounties immediately
  const starterMetrics: VoyageBountyMetric[] = ['salvage', 'buildTiles', 'islandExplore'];
  for (let i = 0; i < starterMetrics.length; i++) {
    const tpl = VOYAGE_BOUNTY_POOL.find((t) => t.metric === starterMetrics[i] && t.tier === 1) ?? VOYAGE_BOUNTY_POOL[i];
    bounties.push({
      id: `bounty_init_${i}_${tpl.metric}`,
      metric: tpl.metric,
      title: tpl.title,
      desc: tpl.desc,
      progress: 0,
      target: tpl.target,
      rewardCoins: tpl.rewardCoins,
      rewardRep: tpl.rewardRep,
      rewardItem: tpl.rewardItem,
      rewardItemQty: tpl.rewardItemQty,
      tier: tpl.tier,
    });
  }
  return {
    bounties,
    completedBounties: 0,
    claimedMilestones: [],
    islandsCleared: 0,
    bottlesOpened: 0,
    activeEvent: null,
    nextEventTimer: 75 + Math.floor(deterministicRoll(seed + 19) * 35),
  };
}

export function normalizeVoyageState(raw: VoyageState | undefined, seed: number, currentChapter: number): VoyageState {
  if (!raw || typeof raw !== 'object') {
    return createInitialVoyageState(seed);
  }
  const state: VoyageState = {
    bounties: Array.isArray(raw.bounties) ? raw.bounties.map((b) => ({ ...b })) : [],
    completedBounties: Math.max(0, Math.floor(raw.completedBounties ?? 0)),
    claimedMilestones: Array.isArray(raw.claimedMilestones) ? [...raw.claimedMilestones] : [],
    islandsCleared: Math.max(0, Math.floor(raw.islandsCleared ?? 0)),
    bottlesOpened: Math.max(0, Math.floor(raw.bottlesOpened ?? 0)),
    activeEvent: raw.activeEvent ? { ...raw.activeEvent } : null,
    nextEventTimer: Number.isFinite(raw.nextEventTimer) ? Math.max(20, raw.nextEventTimer) : 95,
  };
  while (state.bounties.length < VOYAGE_BOUNTY_SLOTS) {
    state.bounties.push(
      pickNextBounty(state.bounties, state.completedBounties + state.bounties.length, currentChapter, seed)
    );
  }
  return state;
}

/**
 * Increment matching active bounties by `amount`.
 * Completed bounties are returned and immediately replaced by fresh ones so the loop never stalls.
 */
export function advanceVoyageBounty(
  voyage: VoyageState,
  metric: VoyageBountyMetric,
  amount: number,
  currentChapter: number,
  seed: number
): VoyageBounty[] {
  if (amount <= 0) return [];
  const completed: VoyageBounty[] = [];
  for (let i = 0; i < voyage.bounties.length; i++) {
    const b = voyage.bounties[i];
    if (b.metric !== metric) continue;
    b.progress = Math.min(b.target, b.progress + amount);
    if (b.progress >= b.target) {
      completed.push({ ...b });
      voyage.completedBounties += 1;
      const others = voyage.bounties.filter((_, idx) => idx !== i);
      voyage.bounties[i] = pickNextBounty(others, voyage.completedBounties, currentChapter, seed + voyage.completedBounties * 17);
    }
  }
  return completed;
}

/** Roll the next dynamic ocean event (flotsam surge, message bottle, or tailwind boost). */
export function createOceanEvent(kind: OceanEventKind): ActiveOceanEvent {
  switch (kind) {
    case 'flotsamSurge':
      return {
        kind,
        title: '物资漂流潮',
        desc: '洋流卷来大批木桶与稀缺残骸，抓紧钩捞或用收集网截获！',
        remainingSec: 28,
        durationSec: 28,
      };
    case 'messageBottle':
      return {
        kind,
        title: '神秘漂流瓶',
        desc: '前方海面漂来一只发光漂流瓶，捞起可获补给并揭示附近岛屿坐标！',
        remainingSec: 36,
        durationSec: 36,
      };
    case 'tailwindBoost':
      return {
        kind,
        title: '顺风商机',
        desc: '强劲顺风推动木筏加速前行，沿途浮现额外补给木桶！',
        remainingSec: 32,
        durationSec: 32,
      };
  }
}

export interface IslandExplorationStats {
  harvested: number;
  total: number;
  pct: number;
  cleared: boolean;
}

/** Compute exploration completion for any resource island (excluding campfire which is permanent). */
export function computeIslandExploration(isl: IslandEntity): IslandExplorationStats {
  let total = 0;
  let harvested = 0;
  for (let i = 0; i < isl.nodes.length; i++) {
    const n = isl.nodes[i];
    if (n.kind === 'campfire') continue;
    total += 1;
    if (n.harvested) harvested += 1;
  }
  const pct = total > 0 ? Math.round((harvested / total) * 100) : 0;
  const cleared = Boolean(isl.completed || (total > 0 && harvested >= Math.max(3, Math.ceil(total * 0.55))));
  return { harvested, total, pct, cleared };
}

export interface VoyageEvalInput {
  tiles: Iterable<TileState>;
  researched: ReadonlyArray<ResearchMaterial> | ReadonlySet<ResearchMaterial>;
  unlockedBlueprints: ReadonlyArray<BlueprintId> | ReadonlySet<BlueprintId>;
  nav: NavigationState;
  story: StoryState;
  trading: TradingState;
  stats: GameSnapshot['stats'];
}

function setSize(col: ReadonlyArray<string> | ReadonlySet<string>): number {
  return Array.isArray(col) ? col.length : (col as ReadonlySet<string>).size;
}

const PRE_STORY_STAGE_COUNT = 6;
const TOTAL_MAIN_STAGES = PRE_STORY_STAGE_COUNT + STORY_CHAPTERS.length;

/**
 * Evaluate the current active Voyage Objective stage AND list all already-satisfied milestone rewards.
 * Pure SSOT function used identically by server (reward claiming) and client HUD (live tracker)!
 */
export function evaluateVoyageProgression(input: VoyageEvalInput): {
  current: VoyageObjectiveSummary;
  satisfiedRewards: VoyageMilestoneReward[];
} {
  let foundations = 0;
  let hasGrill = false;
  let hasPurifier = false;
  let hasResearchTable = false;
  let netCount = 0;
  let hasSail = false;
  let hasSmelter = false;
  let hasReceiver = false;

  for (const t of input.tiles) {
    if (t.floor === 0) foundations += 1;
    if (t.station === 'grill' || t.station === 'grillAdv' || t.station === 'electricGrill') hasGrill = true;
    if (t.station === 'purifier' || t.station === 'purifierAdv' || t.station === 'electricPurifier') hasPurifier = true;
    if (t.station === 'researchTable') hasResearchTable = true;
    if (t.station === 'net' || t.station === 'netAdv') netCount += 1;
    if (t.station === 'sail') hasSail = true;
    if (t.station === 'smelter' || t.station === 'electricSmelter') hasSmelter = true;
    if (t.station === 'receiver') hasReceiver = true;
  }

  const researchedCount = setSize(input.researched);
  const visitedCount = input.stats.islandsVisited;
  const satisfiedRewards: VoyageMilestoneReward[] = [];

  const stages: Array<{
    done: boolean;
    summary: VoyageObjectiveSummary;
    reward: VoyageMilestoneReward;
  }> = [
    {
      done: hasGrill && hasPurifier,
      summary: {
        stageId: 'survive_basics',
        stageIndex: 1,
        totalStages: TOTAL_MAIN_STAGES,
        title: '初海求生：水与火',
        hint: '建造「简易净水器」与「简易烤架」，站稳求生第一步',
        detail: `净水器 ${hasPurifier ? 1 : 0}/1 · 烤架 ${hasGrill ? 1 : 0}/1`,
        progressPct: ((hasPurifier ? 1 : 0) + (hasGrill ? 1 : 0)) * 50,
        shortcut: 'handbook_build',
        shortcutLabel: '打开建造',
        rewardCoins: 1,
        rewardRep: 1,
        rewardItem: 'cupFresh',
        rewardItemQty: 1,
      },
      reward: {
        stageId: 'survive_basics',
        title: '初海求生达成',
        coins: 1,
        rep: 1,
        item: 'wood',
        itemQty: 4,
      },
    },
    {
      done: hasResearchTable && researchedCount >= 1,
      summary: {
        stageId: 'research_unlock',
        stageIndex: 2,
        totalStages: TOTAL_MAIN_STAGES,
        title: '科技启蒙：研究蓝图',
        hint: '建造「研究台」并提交 1 种材料解锁收集网、熔炉与雷达蓝图',
        detail: `研究台 ${hasResearchTable ? 1 : 0}/1 · 已研究 ${Math.min(1, researchedCount)}/1`,
        progressPct: ((hasResearchTable ? 1 : 0) + (researchedCount >= 1 ? 1 : 0)) * 50,
        shortcut: 'handbook_research',
        shortcutLabel: '打开研究',
        rewardCoins: 1,
        rewardRep: 1,
        rewardItem: 'scrap',
        rewardItemQty: 3,
      },
      reward: {
        stageId: 'research_unlock',
        title: '科技启蒙达成',
        coins: 1,
        rep: 1,
        item: 'scrap',
        itemQty: 3,
      },
    },
    {
      done: foundations >= 8 && netCount >= 2,
      summary: {
        stageId: 'automate_collect',
        stageIndex: 3,
        totalStages: TOTAL_MAIN_STAGES,
        title: '解放双手：扩建与收集网',
        hint: '扩建木筏至 8 格地基，并布置 2 座「收集网」自动捞货',
        detail: `地基 ${Math.min(8, foundations)}/8 · 收集网 ${Math.min(2, netCount)}/2`,
        progressPct: Math.round(((Math.min(8, foundations) / 8) * 0.5 + (Math.min(2, netCount) / 2) * 0.5) * 100),
        shortcut: 'handbook_build',
        shortcutLabel: '建造设施',
        rewardCoins: 2,
        rewardRep: 1,
        rewardItem: 'rope',
        rewardItemQty: 3,
      },
      reward: {
        stageId: 'automate_collect',
        title: '自动收集起步',
        coins: 2,
        rep: 1,
        item: 'rope',
        itemQty: 3,
      },
    },
    {
      done: hasSail && visitedCount >= 1,
      summary: {
        stageId: 'set_sail',
        stageIndex: 4,
        totalStages: TOTAL_MAIN_STAGES,
        title: '扬帆远航：初登资源岛',
        hint: '建造「船帆」掌控航向，靠近前方海岛登岛采集与开箱',
        detail: `船帆 ${hasSail ? 1 : 0}/1 · 探索岛屿 ${Math.min(1, visitedCount)}/1`,
        progressPct: ((hasSail ? 1 : 0) + (visitedCount >= 1 ? 1 : 0)) * 50,
        shortcut: 'handbook_build',
        shortcutLabel: '建造船帆',
        rewardCoins: 2,
        rewardRep: 2,
        rewardItem: 'metalOre',
        rewardItemQty: 2,
      },
      reward: {
        stageId: 'set_sail',
        title: '首次登岛探索',
        coins: 2,
        rep: 2,
        item: 'metalOre',
        itemQty: 2,
      },
    },
    {
      done: hasSmelter && researchedCount >= 4,
      summary: {
        stageId: 'industrial_age',
        stageIndex: 5,
        totalStages: TOTAL_MAIN_STAGES,
        title: '冶炼进阶：熔炉与金属',
        hint: '下潜采沙/黏土/矿石，建「简易熔炉」并累计研究 4 种材料',
        detail: `熔炉 ${hasSmelter ? 1 : 0}/1 · 已研究 ${Math.min(4, researchedCount)}/4`,
        progressPct: Math.round(((hasSmelter ? 0.5 : 0) + (Math.min(4, researchedCount) / 4) * 0.5) * 100),
        shortcut: 'handbook_research',
        shortcutLabel: '查看研究',
        rewardCoins: 2,
        rewardRep: 2,
        rewardItem: 'copperOre',
        rewardItemQty: 3,
      },
      reward: {
        stageId: 'industrial_age',
        title: '步入冶炼时代',
        coins: 2,
        rep: 2,
        item: 'copperOre',
        itemQty: 3,
      },
    },
    {
      done: input.nav.receiverReady || input.story.completedIslands.length > 0,
      summary: {
        stageId: 'radar_array',
        stageIndex: 6,
        totalStages: TOTAL_MAIN_STAGES,
        title: '锁定电波：激活雷达阵列',
        hint: '建造通电「雷达接收器」并在 2F 架设 3 根间距 >=4 格天线，追踪主线岛',
        detail: input.nav.receiverReady
          ? '雷达已就绪 · 频率 2748'
          : `接收器 ${hasReceiver ? 1 : 0}/1 · 2F天线 ${Math.min(3, input.nav.antennaCount)}/3`,
        progressPct: input.nav.receiverReady
          ? 100
          : Math.round(((hasReceiver ? 0.35 : 0) + (Math.min(3, input.nav.antennaCount) / 3) * 0.65) * 100),
        shortcut: hasReceiver ? 'radar' : 'handbook_build',
        shortcutLabel: hasReceiver ? '打开雷达' : '建造雷达',
        rewardCoins: 3,
        rewardRep: 2,
        rewardItem: 'batterySimple',
        rewardItemQty: 1,
      },
      reward: {
        stageId: 'radar_array',
        title: '雷达阵列上线',
        coins: 3,
        rep: 2,
        item: 'batterySimple',
        itemQty: 1,
      },
    },
  ];

  // Append all 8 official Raft story chapters!
  for (let i = 0; i < STORY_CHAPTERS.length; i++) {
    const ch = STORY_CHAPTERS[i];
    const done = input.story.completedIslands.includes(ch.id);
    const stageId = `chapter_${ch.id}`;
    stages.push({
      done,
      summary: {
        stageId,
        stageIndex: PRE_STORY_STAGE_COUNT + i + 1,
        totalStages: TOTAL_MAIN_STAGES,
        title: `${ch.subtitle.split('·')[0].trim()} · ${ch.name}`,
        hint: `调谐雷达至 [${ch.code}] 驶向${ch.name}：${ch.puzzleHint}`,
        detail: `目标频率 ${ch.code} · 主线进度 ${input.story.completedIslands.length}/${STORY_CHAPTERS.length}`,
        progressPct: done ? 100 : Math.round((input.story.completedIslands.length / STORY_CHAPTERS.length) * 100),
        shortcut: input.nav.receiverReady ? 'radar' : 'notebook',
        shortcutLabel: input.nav.receiverReady ? '查看雷达' : '航海笔记',
        rewardCoins: 3 + Math.floor(i / 2),
        rewardRep: 3,
        rewardItem: i >= 4 ? 'titaniumOre' : 'metalIngot',
        rewardItemQty: 2,
        storyId: ch.id,
        targetCode: ch.code,
      },
      reward: {
        stageId,
        title: `远征达成：${ch.name}`,
        coins: 3 + Math.floor(i / 2),
        rep: 3,
        item: i >= 4 ? 'titaniumOre' : 'metalIngot',
        itemQty: 2,
      },
    });
  }

  let current: VoyageObjectiveSummary | null = null;
  for (let i = 0; i < stages.length; i++) {
    if (stages[i].done) {
      satisfiedRewards.push(stages[i].reward);
    } else if (!current) {
      current = stages[i].summary;
    }
  }

  if (!current) {
    current = {
      stageId: 'endless_voyager',
      stageIndex: TOTAL_MAIN_STAGES,
      totalStages: TOTAL_MAIN_STAGES,
      title: '无尽远洋大师',
      hint: '全 8 章主线已通关！继续完成航海悬赏、升满贸易站 Tier 3 与全图鉴收集',
      detail: `贸易声望 Tier ${input.trading.tier} · 已访 ${input.stats.islandsVisited} 岛`,
      progressPct: 100,
      shortcut: 'notebook',
      shortcutLabel: '航海日志',
      rewardCoins: 0,
      rewardRep: 0,
    };
  }

  return { current, satisfiedRewards };
}
