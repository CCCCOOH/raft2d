import type { BlueprintId, EnemyKind, StoryIslandId } from '../types.js';

export interface StoryChapterDef {
  chapter: number;
  id: StoryIslandId;
  name: string;
  code: string; // 4-digit radar code
  wx: number; // fixed world coordinates (Balboa is upwind!)
  wz: number;
  radius: number;
  subtitle: string;
  puzzleHint: string;
  bossKind?: EnemyKind;
  enemies: EnemyKind[];
  unlockBlueprints: BlueprintId[];
  unlockCharIndex?: number;
  unlockCharName?: string;
  noteTitle: string;
  noteText: string;
  nextId?: StoryIslandId;
}

export const STORY_CHAPTERS: ReadonlyArray<StoryChapterDef> = [
  {
    chapter: 0,
    id: 'radioTower',
    name: '无线电塔',
    code: '2748',
    wx: 0,
    wz: -210,
    radius: 16,
    subtitle: '第 1 章 · 海上钢铁平台',
    puzzleHint: '登上控制室控制台拾取蓝图与下一站频率',
    enemies: ['seagull'],
    unlockBlueprints: ['recycler', 'headlamp'],
    unlockCharIndex: 4,
    unlockCharName: '塔拉 (Tala)',
    noteTitle: '来自塔顶的电波',
    noteText: '「幸存者都在向瓦萨加坦号汇集，但船长早已失踪。带上频率前往游轮。」',
    nextId: 'vasagatan',
  },
  {
    chapter: 1,
    id: 'vasagatan',
    name: '瓦萨加坦号',
    code: '5913',
    wx: 195,
    wz: -340,
    radius: 20,
    subtitle: '第 2 章 · 搁浅豪华游轮',
    puzzleHint: '搜集零件与门禁卡，击败潜伏者开启舰桥',
    enemies: ['lurker', 'lurker'],
    unlockBlueprints: ['engine', 'steeringWheel', 'anchorStationary'],
    noteTitle: '游轮航海日志',
    noteText: '「机械零件齐备，引擎与舵轮图纸已归档。下一站：逆风深处的巴尔博亚岛。」',
    nextId: 'balboa',
  },
  {
    chapter: 2,
    id: 'balboa',
    name: '巴尔博亚岛',
    code: '8426',
    wx: -180,
    wz: 190, // Deliberately upwind (+Z) to test engine/paddle navigation!
    radius: 22,
    subtitle: '第 3 章 · 逆风常青巨林',
    puzzleHint: '用砍刀劈开藤蔓，喂浆果引开母熊并激活 3 座中继站',
    bossKind: 'mamaBear',
    enemies: ['bear', 'mamaBear'],
    unlockBlueprints: ['machete', 'biofuelRefiner', 'fuelPipe', 'biofuelTank'],
    unlockCharIndex: 5,
    unlockCharName: '强尼 (Johnny)',
    noteTitle: '森林中继站记录',
    noteText: '「所有中继站重新通电。大篷车镇就在前方浮桶群落！」',
    nextId: 'caravanTown',
  },
  {
    chapter: 3,
    id: 'caravanTown',
    name: '大篷车镇',
    code: '3164',
    wx: 340,
    wz: -60,
    radius: 20,
    subtitle: '第 4 章 · 连环浮桶小镇',
    puzzleHint: '启动 3 处水泵并潜入水下医务室获取核心物资',
    enemies: ['mudhog', 'puffer'],
    unlockBlueprints: ['ziplineTool', 'batteryCharger', 'engineControls', 'metalDetector', 'firework'],
    unlockCharIndex: 6,
    unlockCharName: '伊莱恩 (Elaine)',
    noteTitle: '镇长便条',
    noteText: '「浮桶下的水流仍未干涸。顺着滑索方向驶向巨型圆顶生态城——坦加罗亚。」',
    nextId: 'tangaroa',
  },
  {
    chapter: 4,
    id: 'tangaroa',
    name: '坦加罗亚号',
    code: '7509',
    wx: -360,
    wz: -290,
    radius: 22,
    subtitle: '第 5 章 · 巨型圆顶生态城',
    puzzleHint: '击败管家机器人并修复发电机，发射逃生顶舱',
    enemies: ['butlerBot', 'butlerBot'],
    unlockBlueprints: ['electricPurifier', 'waterTank', 'waterPipe', 'plotLarge'],
    noteTitle: '生态城撤离令',
    noteText: '「反应堆稳态恢复。真正掌握钛合金秘密的地方在水下的瓦鲁纳点。」',
    nextId: 'varunaPoint',
  },
  {
    chapter: 5,
    id: 'varunaPoint',
    name: '瓦鲁纳点',
    code: '4821',
    wx: 260,
    wz: -560,
    radius: 20,
    subtitle: '第 6 章 · 半淹没深海工地',
    puzzleHint: '水下躲避安康鱼与水母，引导犀牛鲨冲撞爆破混凝土柱后击败它',
    bossKind: 'rhinoShark',
    enemies: ['anglerfish', 'puffer', 'rhinoShark'],
    unlockBlueprints: ['headlampAdv', 'windTurbine', 'anchorAdv', 'electricGrill'],
    noteTitle: '工地深潜报告',
    noteText: '「犀牛鲨防线已破！最后两站：极地节制岛与乌托邦。」',
    nextId: 'temperance',
  },
  {
    chapter: 6,
    id: 'temperance',
    name: '节制岛',
    code: '6295',
    wx: -420,
    wz: -540,
    radius: 22,
    subtitle: '第 7 章 · 极地冰雪群岛',
    puzzleHint: '在北极熊环伺下校准天文台电路与反应堆控制台',
    enemies: ['polarBear', 'polarBear'],
    unlockBlueprints: ['biofuelRefinerAdv', 'electricSmelter', 'batteryAdv'],
    unlockCharIndex: 7,
    unlockCharName: '翔吾 (Shogo)',
    noteTitle: '天文台终局坐标',
    noteText: '「反应堆重新发光。所有幸存者的希望——乌托邦，就在最终坐标等待着我们。」',
    nextId: 'utopia',
  },
  {
    chapter: 7,
    id: 'utopia',
    name: '乌托邦',
    code: '9042',
    wx: 0,
    wz: -740,
    radius: 24,
    subtitle: '第 8 章 · 海上农场都市（终章）',
    puzzleHint: '操作齿轮组吊桥，击败奥洛夫与阿尔法鬣狗，解救幸存者！',
    bossKind: 'alphaHyena',
    enemies: ['hyena', 'alphaHyena', 'olof'],
    unlockBlueprints: [
      'hookTitanium',
      'axeTitanium',
      'spearTitanium',
      'bowTitanium',
      'arrowTitanium',
      'backpackLarge',
    ],
    noteTitle: '新的黎明',
    noteText: '「风暴散去，农田重绿。你带领漂流者抵达了真正的乌托邦——自由航行永不止步！」',
  },
];

export const STORY_BY_ID: Record<StoryIslandId, StoryChapterDef> = STORY_CHAPTERS.reduce(
  (acc, ch) => {
    acc[ch.id] = ch;
    return acc;
  },
  {} as Record<StoryIslandId, StoryChapterDef>
);
