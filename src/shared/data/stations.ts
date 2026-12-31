import type { BlueprintId, StationKind } from '../types.js';

export type StationGroup = 'survival' | 'nav' | 'build' | 'farm' | 'power' | 'story';

export interface StationMetaEntry {
  name: string;
  short: string;
  desc: string;
  group: StationGroup;
  blueprint?: BlueprintId;
  walkable?: boolean;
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
  grill: { name: '简易烤架', short: '烤架', group: 'survival', desc: `耗 ${formatFuelOptionsText()} 燃料，8s 烤熟` },
  purifier: { name: '简易净水器', short: '净水', group: 'survival', desc: `耗 ${formatFuelOptionsText()} 燃料，8s 蒸馏海水` },
  storageSmall: { name: '小型储物箱', short: '小箱', group: 'survival', desc: '12 格共享储物箱，按 E 存取' },
  researchTable: { name: '研究台', short: '研究', group: 'survival', desc: '提交新材料解锁全队蓝图' },
  net: { name: '收集网', short: '集网', group: 'survival', desc: '拦截漂流物 (上限10)', blueprint: 'net', walkable: true },
  netAdv: { name: '高级收集网', short: '高网', group: 'survival', desc: '大容量拦截漂流物 (上限25)', blueprint: 'net', walkable: true },
  smelter: { name: '简易熔炉', short: '熔炉', group: 'survival', desc: '烧炼金属锭/铜锭/玻璃/藤蔓黏液', blueprint: 'smelter' },
  grillAdv: { name: '高级烤架', short: '高烤', group: 'survival', desc: '双倍容量，6s 烤熟', blueprint: 'grillAdv' },
  purifierAdv: { name: '太阳能净水器', short: '太净', group: 'survival', desc: '免燃料自动蒸馏海水', blueprint: 'purifierAdv' },
  storageMedium: { name: '中型储物箱', short: '中箱', group: 'survival', desc: '20 格共享储物箱' },
  locker: { name: '大型储物柜', short: '大柜', group: 'survival', desc: '32 格大型共享储物柜' },
  sign: { name: '木牌', short: '木牌', group: 'survival', desc: '自定义文字标记' },
  lantern: { name: '提灯', short: '提灯', group: 'survival', desc: '夜间柔和纸片风照明', isLight: true, lightRadius: 8 },
  fireplace: { name: '火盆', short: '火盆', group: 'survival', desc: '温暖照明与营火氛围', isLight: true, lightRadius: 11 },
  bedSimple: { name: '简易床', short: '木床', group: 'survival', desc: '夜晚跳过黑夜；可安置倒地队友复苏' },
  hammock: { name: '吊床', short: '吊床', group: 'survival', desc: '夜晚跳过黑夜与救助复苏' },
  paintMill: { name: '油漆磨坊', short: '磨坊', group: 'survival', desc: '借航行水车研磨花朵产出颜料' },

  // Navigation & Propulsion
  streamer: { name: '风向标', short: '风标', group: 'nav', desc: '实时指示当前世界风向' },
  sail: { name: '船帆', short: '船帆', group: 'nav', desc: '按 E 调整 360° 受风角度推进木筏' },
  anchorThrow: { name: '抛投石锚', short: '石锚', group: 'nav', desc: '放下锁定位置，起锚即消耗', blueprint: 'anchorThrow' },
  anchorStationary: { name: '固定锚', short: '固锚', group: 'nav', desc: '可反复升降锁定木筏', blueprint: 'anchorStationary' },
  anchorAdv: { name: '高级固定锚', short: '高锚', group: 'nav', desc: '支持引擎联动自动升降', blueprint: 'anchorAdv', needsPower: true },
  steeringWheel: { name: '舵轮', short: '舵轮', group: 'nav', desc: '旋转整个木筏朝向', blueprint: 'steeringWheel' },
  engine: { name: '引擎', short: '引擎', group: 'nav', desc: '每台承载100格地基，烧木板/燃油', blueprint: 'engine' },
  engineControls: { name: '引擎控制器', short: '控台', group: 'nav', desc: '统一开关/正反转/锁定航向', blueprint: 'engineControls' },

  // 2F Building & Architecture
  wallWood: { name: '木墙', short: '木墙', group: 'build', desc: '遮蔽与二层支撑墙体', isWall: true },
  wallWindow: { name: '带窗木墙', short: '窗墙', group: 'build', desc: '采光与观景墙体', isWall: true },
  wallDoor: { name: '木门', short: '木门', group: 'build', desc: '按 E 开关门', isWall: true, walkable: true },
  pillar: { name: '立柱', short: '立柱', group: 'build', desc: '支撑 2F 楼板的木立柱' },
  stairs: { name: '楼梯', short: '楼梯', group: 'build', desc: '上下往返 1F / 2F 楼层', walkable: true },
  ziplinePost: { name: '滑索柱', short: '滑索', group: 'build', desc: '2F 跨区域高速滑索', blueprint: 'ziplineTool', floorReq: 1 },
  fence: { name: '木围栏', short: '围栏', group: 'build', desc: '圈养牧场牲畜' },

  // Farming, Cooking & Beekeeping
  plotSmall: { name: '小型种植盆', short: '小盆', group: 'farm', desc: '种植土豆/甜菜/鲜花' },
  plotMedium: { name: '中型种植盆', short: '中盆', group: 'farm', desc: '种植西瓜/菠萝/草莓/香蕉' },
  plotLarge: { name: '大型种植盆', short: '大盆', group: 'farm', desc: '高产复合种植', blueprint: 'plotLarge' },
  plotTree: { name: '树木种植盆', short: '树盆', group: 'farm', desc: '种植棕榈/芒果/松树' },
  plotGrass: { name: '草地盆', short: '草盆', group: 'farm', desc: '牲畜牧草，需浇水或洒水器' },
  scarecrow: { name: '稻草人', short: '稻草', group: 'farm', desc: '吸引海鸥保护周边作物' },
  birdNest: { name: '鸟巢', short: '鸟巢', group: 'farm', desc: '吸引海鸥产下羽毛与鸟蛋' },
  beehive: { name: '蜂箱', short: '蜂箱', group: 'farm', desc: '周围有鲜花时定期产蜂巢' },
  cookingPot: { name: '烹饪锅', short: '煮锅', group: 'farm', desc: '4食材煮制黄金饱食料理' },
  juicer: { name: '榨汁机', short: '榨汁', group: 'farm', desc: '调配高水分黄金饮品' },
  biofuelRefiner: { name: '生物燃料精炼器', short: '精炼', group: 'farm', desc: '蜂蜜+生食/头骨提炼燃油', blueprint: 'biofuelRefiner' },
  biofuelRefinerAdv: { name: '高级精炼器', short: '高炼', group: 'farm', desc: '高效双倍生物燃料', blueprint: 'biofuelRefinerAdv', needsPower: true },

  // Pipes, Power & Economy
  fuelPipe: { name: '燃料管道', short: '油管', group: 'power', desc: '连接燃料罐→引擎/充电机', blueprint: 'fuelPipe', walkable: true },
  biofuelTank: { name: '生物燃料罐', short: '油罐', group: 'power', desc: '储存燃油并经管网自动供油', blueprint: 'biofuelTank' },
  waterPipe: { name: '淡水管道', short: '水管', group: 'power', desc: '连接储水箱→洒水器/净水器', blueprint: 'waterPipe', walkable: true },
  waterTank: { name: '储水箱', short: '水箱', group: 'power', desc: '蓄水并经管网自动灌溉', blueprint: 'waterTank' },
  sprinkler: { name: '洒水器', short: '洒水', group: 'power', desc: '耗电自动浇灌周边草地/种植盆', blueprint: 'sprinkler', needsPower: true },
  batteryCharger: { name: '燃料充电机', short: '充电', group: 'power', desc: '消耗生物燃料给电池充电', blueprint: 'batteryCharger' },
  windTurbine: { name: '风力发电机', short: '风机', group: 'power', desc: '2F 免费随风给电池充电', blueprint: 'windTurbine', floorReq: 1 },
  recycler: { name: '回收机', short: '回收', group: 'power', desc: '多余材料压制垃圾方块', blueprint: 'recycler', needsPower: true },
  electricPurifier: { name: '电动净水器', short: '电净', group: 'power', desc: '通电高速蒸馏并注水入管网', blueprint: 'electricPurifier', needsPower: true },
  electricSmelter: { name: '电动熔炉', short: '电炉', group: 'power', desc: '通电免木板快速熔炼', blueprint: 'electricSmelter', needsPower: true },
  electricGrill: { name: '电动烤架', short: '电烤', group: 'power', desc: '通电高速批量烤制', blueprint: 'electricGrill', needsPower: true },

  // Story Navigation
  receiver: { name: '雷达接收器', short: '雷达', group: 'story', desc: '通电+3根2F天线追踪主线岛', blueprint: 'receiver', needsPower: true },
  antenna: { name: '雷达天线', short: '天线', group: 'story', desc: '需建在 2F 且间隔 ≥4 格', blueprint: 'antenna', floorReq: 1 },
};
