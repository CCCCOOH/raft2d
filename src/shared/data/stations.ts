import type { BlueprintId, StationKind } from '../types.js';

export type StationGroup = 'survival' | 'nav' | 'build' | 'farm' | 'power' | 'story';

/** Player-intent secondary categories for the compact Handbook Build tab (4 intent buckets + 'all'). */
export type BuildSubCategory = 'all' | 'collect' | 'survival' | 'storage' | 'nav';

export const BUILD_SUB_CATEGORIES: ReadonlyArray<{ id: BuildSubCategory; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'collect', label: '收集自动化' },
  { id: 'survival', label: '生存加工' },
  { id: 'storage', label: '储物结构' },
  { id: 'nav', label: '功能导航' },
];

export interface StationMetaEntry {
  name: string;
  short: string;
  desc: string;
  group: StationGroup;
  uiCategory: Exclude<BuildSubCategory, 'all'>;
  searchKeywords?: string[];
  blueprint?: BlueprintId;
  walkable?: boolean;
  /**
   * Optional solid center-circle collision radius in meters (SSOT for server + client prediction).
   * Ignored when `walkable` or `isWall` is true (edge walls use WALL_BLOCK_MARGIN capsules).
   * By design, functional stations are freely walkable (0 / no collider) to keep deck movement
   * crisp and unobstructed; only edge walls/doors/fences (`isWall: true`) block movement.
   */
  colliderRadius?: number;
  isWall?: boolean;
  needsPower?: boolean;
  isLight?: boolean;
  lightRadius?: number;
  floorReq?: 0 | 1;
}

export const STATION_FUEL_OPTIONS: ReadonlyArray<{ type: 'wood' | 'leaf'; qty: number }> = [
  { type: 'wood', qty: 1 },
  { type: 'leaf', qty: 2 },
];

export function formatFuelOptionsText(): string {
  return STATION_FUEL_OPTIONS.map((o) => `${o.qty}${o.type === 'wood' ? '木板' : '棕榈叶'}`).join(' 或 ');
}

export const STATION_META: Record<StationKind, StationMetaEntry> = {
  // Core Survival
  grill: { name: '简易烤架', short: '烤架', group: 'survival', uiCategory: 'survival', searchKeywords: ['烤', '肉', '鱼', '食', 'grill'], desc: `耗 ${formatFuelOptionsText()} 燃料，8s 烤制肉/鱼/薯/甜菜`, walkable: true },
  purifier: { name: '简易净水器', short: '净水', group: 'survival', uiCategory: 'survival', searchKeywords: ['水', '净', '喝', 'purifier'], desc: `耗 ${formatFuelOptionsText()} 燃料，8s 蒸馏海水`, walkable: true },
  storageSmall: { name: '小型储物箱', short: '小箱', group: 'survival', uiCategory: 'storage', searchKeywords: ['箱', '储', '存', 'chest'], desc: '12 格共享储物箱，靠近交互存取', walkable: true },
  researchTable: { name: '研究台', short: '研究', group: 'survival', uiCategory: 'nav', searchKeywords: ['研', '蓝图', 'research'], desc: '提交新材料解锁全队蓝图', walkable: true },
  net: { name: '收集网', short: '集网', group: 'survival', uiCategory: 'collect', searchKeywords: ['网', '收', '漂', 'net'], desc: '拦截漂流物 (上限10)', blueprint: 'net', walkable: true },
  netAdv: { name: '高级收集网', short: '高网', group: 'survival', uiCategory: 'collect', searchKeywords: ['网', '收', '漂', 'net'], desc: '大容量拦截漂流物 (上限15)', blueprint: 'net', walkable: true },
  smelter: { name: '简易熔炉', short: '熔炉', group: 'survival', uiCategory: 'survival', searchKeywords: ['炉', '炼', '锭', '玻', 'smelter'], desc: '烧炼金属锭/铜锭/玻璃/藤蔓黏液', blueprint: 'smelter', walkable: true },
  grillAdv: { name: '高级烤架', short: '高烤', group: 'survival', uiCategory: 'survival', searchKeywords: ['烤', '肉', '鱼', 'grill'], desc: '3 倍容量，6s 烤熟肉/鱼/薯/甜菜', blueprint: 'grillAdv', walkable: true },
  purifierAdv: { name: '太阳能净水器', short: '太净', group: 'survival', uiCategory: 'survival', searchKeywords: ['水', '净', '太阳', 'purifier'], desc: '免燃料自动蒸馏海水', blueprint: 'purifierAdv', walkable: true },
  storageMedium: { name: '中型储物箱', short: '中箱', group: 'survival', uiCategory: 'storage', searchKeywords: ['箱', '储', '存', 'chest'], desc: '20 格共享储物箱', walkable: true },
  locker: { name: '大型储物柜', short: '大柜', group: 'survival', uiCategory: 'storage', searchKeywords: ['柜', '箱', '储', 'locker'], desc: '32 格大型共享储物柜', walkable: true },
  sign: { name: '木牌', short: '木牌', group: 'survival', uiCategory: 'storage', searchKeywords: ['牌', '字', 'sign'], desc: '自定义文字标记', walkable: true },
  lantern: { name: '提灯', short: '提灯', group: 'survival', uiCategory: 'storage', searchKeywords: ['灯', '光', '夜', 'lantern'], desc: '夜间柔和纸片风照明', isLight: true, lightRadius: 8, walkable: true },
  fireplace: { name: '火盆', short: '火盆', group: 'survival', uiCategory: 'storage', searchKeywords: ['火', '灯', '暖', 'fireplace'], desc: '温暖照明与营火氛围', isLight: true, lightRadius: 11, walkable: true },
  bedSimple: { name: '简易床', short: '木床', group: 'survival', uiCategory: 'storage', searchKeywords: ['床', '睡', '救', 'bed'], desc: '夜晚跳过黑夜；可安置倒地队友复苏', walkable: true },
  hammock: { name: '吊床', short: '吊床', group: 'survival', uiCategory: 'storage', searchKeywords: ['床', '睡', '救', 'hammock'], desc: '夜晚跳过黑夜与救助复苏', walkable: true },
  paintMill: { name: '油漆磨坊', short: '磨坊', group: 'survival', uiCategory: 'collect', searchKeywords: ['漆', '花', '磨', 'paint'], desc: '借航行水车研磨花朵产出颜料', walkable: true },

  // Navigation & Propulsion
  streamer: { name: '风向标', short: '风标', group: 'nav', uiCategory: 'nav', searchKeywords: ['风', '旗', 'streamer'], desc: '实时指示当前世界风向', walkable: true },
  sail: { name: '船帆', short: '船帆', group: 'nav', uiCategory: 'nav', searchKeywords: ['帆', '航', '风', 'sail'], desc: '靠近交互调整 360° 受风角度推进木筏', walkable: true },
  anchorThrow: { name: '抛投石锚', short: '石锚', group: 'nav', uiCategory: 'nav', searchKeywords: ['锚', '停', 'anchor'], desc: '放下锁定位置，起锚即消耗', blueprint: 'anchorThrow', walkable: true },
  anchorStationary: { name: '固定锚', short: '固锚', group: 'nav', uiCategory: 'nav', searchKeywords: ['锚', '停', 'anchor'], desc: '可反复升降锁定木筏', blueprint: 'anchorStationary', walkable: true },
  anchorAdv: { name: '高级固定锚', short: '高锚', group: 'nav', uiCategory: 'nav', searchKeywords: ['锚', '停', '电', 'anchor'], desc: '支持引擎联动自动升降', blueprint: 'anchorAdv', needsPower: true, walkable: true },
  steeringWheel: { name: '舵轮', short: '舵轮', group: 'nav', uiCategory: 'nav', searchKeywords: ['舵', '转', '方向', 'wheel'], desc: '旋转整个木筏朝向', blueprint: 'steeringWheel', walkable: true },
  engine: { name: '引擎', short: '引擎', group: 'nav', uiCategory: 'nav', searchKeywords: ['引', '擎', '动力', 'engine'], desc: '每台承载100格地基，烧木板/燃油', blueprint: 'engine', walkable: true },
  engineControls: { name: '引擎控制器', short: '控台', group: 'nav', uiCategory: 'nav', searchKeywords: ['控', '引', '擎', 'engine'], desc: '统一开关/正反转/锁定航向', blueprint: 'engineControls', walkable: true },

  // 2F Building & Architecture
  wallWood: { name: '木墙', short: '木墙', group: 'build', uiCategory: 'storage', searchKeywords: ['墙', '楼', 'wall'], desc: '遮蔽与二层支撑墙体', isWall: true },
  wallWindow: { name: '带窗木墙', short: '窗墙', group: 'build', uiCategory: 'storage', searchKeywords: ['窗', '墙', 'window'], desc: '采光与观景墙体', isWall: true },
  wallDoor: { name: '木门', short: '木门', group: 'build', uiCategory: 'storage', searchKeywords: ['门', '墙', 'door'], desc: '靠近交互开关门', isWall: true, walkable: true },
  pillar: { name: '立柱', short: '立柱', group: 'build', uiCategory: 'storage', searchKeywords: ['柱', '支撑', 'pillar'], desc: '支撑 2F 楼板的木立柱', walkable: true },
  stairs: { name: '楼梯', short: '楼梯', group: 'build', uiCategory: 'storage', searchKeywords: ['梯', '楼', 'stairs'], desc: '上下往返 1F / 2F 楼层', walkable: true },
  ziplinePost: { name: '滑索柱', short: '滑索', group: 'build', uiCategory: 'storage', searchKeywords: ['滑', '索', 'zipline'], desc: '2F 跨区域高速滑索', blueprint: 'ziplineTool', floorReq: 1, walkable: true },
  fence: { name: '木围栏', short: '围栏', group: 'build', uiCategory: 'storage', searchKeywords: ['栏', '围', 'fence'], desc: '圈养牧场牲畜（可按 R 旋转朝向）', isWall: true },

  // Farming, Cooking & Beekeeping
  plotSmall: { name: '小型种植盆', short: '小盆', group: 'farm', uiCategory: 'survival', searchKeywords: ['种', '菜', '花', 'plot'], desc: '种植土豆/甜菜/鲜花', walkable: true },
  plotMedium: { name: '中型种植盆', short: '中盆', group: 'farm', uiCategory: 'survival', searchKeywords: ['种', '瓜', '果', 'plot'], desc: '种植西瓜/菠萝/草莓/香蕉', walkable: true },
  plotLarge: { name: '大型种植盆', short: '大盆', group: 'farm', uiCategory: 'survival', searchKeywords: ['种', '大', 'plot'], desc: '高产复合种植', blueprint: 'plotLarge', walkable: true },
  plotTree: { name: '树木种植盆', short: '树盆', group: 'farm', uiCategory: 'survival', searchKeywords: ['种', '树', '椰', 'plot'], desc: '种植棕榈/芒果/松树', walkable: true },
  plotGrass: { name: '草地盆', short: '草盆', group: 'farm', uiCategory: 'survival', searchKeywords: ['草', '羊', '牧', 'grass'], desc: '牲畜牧草，需浇水或洒水器', walkable: true },
  scarecrow: { name: '稻草人', short: '稻草', group: 'farm', uiCategory: 'collect', searchKeywords: ['鸟', '草', '护', 'scarecrow'], desc: '吸引海鸥保护周边作物', walkable: true },
  birdNest: { name: '鸟巢', short: '鸟巢', group: 'farm', uiCategory: 'collect', searchKeywords: ['鸟', '蛋', '羽', 'nest'], desc: '吸引海鸥产下羽毛与鸟蛋', walkable: true },
  beehive: { name: '蜂箱', short: '蜂箱', group: 'farm', uiCategory: 'collect', searchKeywords: ['蜂', '蜜', 'hive'], desc: '周围有鲜花时定期产蜂巢', walkable: true },
  cookingPot: { name: '烹饪锅', short: '煮锅', group: 'farm', uiCategory: 'survival', searchKeywords: ['锅', '菜', '煮', 'pot'], desc: '4食材煮制黄金饱食料理', walkable: true },
  juicer: { name: '榨汁机', short: '榨汁', group: 'farm', uiCategory: 'survival', searchKeywords: ['汁', '水', '果', 'juicer'], desc: '调配高水分黄金饮品', walkable: true },
  biofuelRefiner: { name: '生物燃料精炼器', short: '精炼', group: 'farm', uiCategory: 'survival', searchKeywords: ['油', '燃', '炼', 'biofuel'], desc: '蜂蜜+生食/头骨提炼燃油', blueprint: 'biofuelRefiner', walkable: true },
  biofuelRefinerAdv: { name: '高级精炼器', short: '高炼', group: 'farm', uiCategory: 'survival', searchKeywords: ['油', '燃', '电', 'biofuel'], desc: '高效双倍生物燃料', blueprint: 'biofuelRefinerAdv', needsPower: true, walkable: true },

  // Pipes, Power & Economy
  fuelPipe: { name: '燃料管道', short: '油管', group: 'power', uiCategory: 'collect', searchKeywords: ['管', '油', 'pipe'], desc: '连接燃料罐->引擎/充电机', blueprint: 'fuelPipe', walkable: true },
  biofuelTank: { name: '生物燃料罐', short: '油罐', group: 'power', uiCategory: 'collect', searchKeywords: ['罐', '油', 'tank'], desc: '储存燃油并经管网自动供油', blueprint: 'biofuelTank', walkable: true },
  waterPipe: { name: '淡水管道', short: '水管', group: 'power', uiCategory: 'collect', searchKeywords: ['管', '水', 'pipe'], desc: '连接储水箱->洒水器/净水器', blueprint: 'waterPipe', walkable: true },
  waterTank: { name: '储水箱', short: '水箱', group: 'power', uiCategory: 'collect', searchKeywords: ['罐', '水', '箱', 'tank'], desc: '蓄水并经管网自动灌溉', blueprint: 'waterTank', walkable: true },
  sprinkler: { name: '洒水器', short: '洒水', group: 'power', uiCategory: 'collect', searchKeywords: ['水', '洒', '浇', '自动', 'sprinkler'], desc: '耗电自动浇灌周边草地/种植盆', blueprint: 'sprinkler', needsPower: true, walkable: true },
  batteryCharger: { name: '燃料充电机', short: '充电', group: 'power', uiCategory: 'nav', searchKeywords: ['电', '充', 'charger'], desc: '消耗生物燃料给电池充电', blueprint: 'batteryCharger', walkable: true },
  windTurbine: { name: '风力发电机', short: '风机', group: 'power', uiCategory: 'nav', searchKeywords: ['电', '风', '发电', 'turbine'], desc: '2F 免费随风给电池充电', blueprint: 'windTurbine', floorReq: 1, walkable: true },
  recycler: { name: '回收机', short: '回收', group: 'power', uiCategory: 'collect', searchKeywords: ['回', '收', '垃圾', 'recycler'], desc: '多余材料压制垃圾方块', blueprint: 'recycler', needsPower: true, walkable: true },
  electricPurifier: { name: '电动净水器', short: '电净', group: 'power', uiCategory: 'survival', searchKeywords: ['电', '水', '净', 'purifier'], desc: '通电高速蒸馏并注水入管网', blueprint: 'electricPurifier', needsPower: true, walkable: true },
  electricSmelter: { name: '电动熔炉', short: '电炉', group: 'power', uiCategory: 'survival', searchKeywords: ['电', '炉', '炼', 'smelter'], desc: '通电免木板快速熔炼', blueprint: 'electricSmelter', needsPower: true, walkable: true },
  electricGrill: { name: '电动烤架', short: '电烤', group: 'power', uiCategory: 'survival', searchKeywords: ['电', '烤', '肉', 'grill'], desc: '通电高速批量烤制', blueprint: 'electricGrill', needsPower: true, walkable: true },

  // Story Navigation
  receiver: { name: '雷达接收器', short: '雷达', group: 'story', uiCategory: 'nav', searchKeywords: ['雷', '达', '主线', 'receiver', 'radar'], desc: '通电+3根2F天线追踪主线岛', blueprint: 'receiver', needsPower: true, walkable: true },
  antenna: { name: '雷达天线', short: '天线', group: 'story', uiCategory: 'nav', searchKeywords: ['天', '线', '雷达', 'antenna'], desc: '需建在 2F 且间隔 ≥4 格', blueprint: 'antenna', floorReq: 1, walkable: true },
};
