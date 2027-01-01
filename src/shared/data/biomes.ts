import type { BiomeId, WeatherKind } from '../types.js';

export interface BiomeDef {
  id: BiomeId;
  name: string;
  subtitle: string;
  groundColor: string;
  reefColor: string;
  minRadius: number;
  maxRadius: number;
  trees: Array<'palm' | 'mango' | 'pine' | 'bananaTree'>;
  crops: Array<'watermelon' | 'pineapple' | 'redBerry' | 'strawberry' | 'mushroom' | 'turmeric' | 'chili'>;
  flowers: Array<'flowerRed' | 'flowerYellow' | 'flowerBlue' | 'flowerWhite' | 'flowerBlack'>;
  hasBees: boolean;
  hasLivestock: boolean;
  hasTradingPost: boolean;
  hasCave: boolean;
  hasReefPuffer: boolean;
  enemies: Array<'warthog' | 'screecher' | 'bear' | 'polarBear' | 'hyena'>;
}

export const BIOMES: Record<BiomeId, BiomeDef> = {
  ocean: {
    id: 'ocean',
    name: '无尽海域',
    subtitle: '漂浮残骸与补给箱',
    groundColor: '#1e3e46',
    reefColor: '#254a52',
    minRadius: 0,
    maxRadius: 0,
    trees: [],
    crops: [],
    flowers: [],
    hasBees: false,
    hasLivestock: false,
    hasTradingPost: false,
    hasCave: false,
    hasReefPuffer: false,
    enemies: [],
  },
  tropicalSmall: {
    id: 'tropicalSmall',
    name: '热带小岛',
    subtitle: '椰林浅滩 · 冲岸物资 · 浅海珊瑚礁',
    groundColor: '#b89f6e',
    reefColor: '#3f7d7d',
    minRadius: 8,
    maxRadius: 11,
    trees: ['palm', 'mango', 'bananaTree'],
    crops: ['watermelon', 'pineapple', 'turmeric'],
    flowers: ['flowerRed', 'flowerYellow', 'flowerBlue'],
    hasBees: false,
    hasLivestock: false,
    hasTradingPost: false,
    hasCave: false,
    hasReefPuffer: false,
    enemies: [],
  },
  tropicalLarge: {
    id: 'tropicalLarge',
    name: '热带大岛',
    subtitle: '贸易站 · 岩洞宝藏 · 野生牲畜 · 珊瑚礁河豚',
    groundColor: '#a6915e',
    reefColor: '#387575',
    minRadius: 14.5,
    maxRadius: 18.5,
    trees: ['palm', 'mango', 'bananaTree'],
    crops: ['watermelon', 'pineapple', 'strawberry', 'mushroom', 'turmeric', 'chili'],
    flowers: ['flowerRed', 'flowerYellow', 'flowerBlue', 'flowerWhite'],
    hasBees: true,
    hasLivestock: true,
    hasTradingPost: true,
    hasCave: true,
    hasReefPuffer: true,
    enemies: ['warthog', 'screecher'],
  },
  evergreen: {
    id: 'evergreen',
    name: '常青松林岛',
    subtitle: '松林营地 · 贸易站 · 岩洞蘑菇 · 棕熊领地',
    groundColor: '#5c704c',
    reefColor: '#305e66',
    minRadius: 15,
    maxRadius: 19,
    trees: ['pine'],
    crops: ['redBerry', 'strawberry', 'mushroom', 'turmeric'],
    flowers: ['flowerBlue', 'flowerWhite', 'flowerBlack'],
    hasBees: true,
    hasLivestock: true,
    hasTradingPost: true,
    hasCave: true,
    hasReefPuffer: true,
    enemies: ['bear'],
  },
  arctic: {
    id: 'arctic',
    name: '极地浮冰岛',
    subtitle: '冰川裂隙 · 深海钛矿 · 科考营地 · 北极熊',
    groundColor: '#c4ced4',
    reefColor: '#3c5d70',
    minRadius: 13.5,
    maxRadius: 17.5,
    trees: ['pine'],
    crops: ['redBerry', 'mushroom', 'chili'],
    flowers: ['flowerWhite', 'flowerBlue'],
    hasBees: false,
    hasLivestock: false,
    hasTradingPost: false,
    hasCave: true,
    hasReefPuffer: false,
    enemies: ['polarBear'],
  },
  story: {
    id: 'story',
    name: '剧情岛屿',
    subtitle: '主线遗迹 · 蓝图解密 · 贸易补给',
    groundColor: '#8c8675',
    reefColor: '#31616b',
    minRadius: 16,
    maxRadius: 22,
    trees: ['palm', 'pine'],
    crops: ['redBerry', 'pineapple', 'mushroom'],
    flowers: ['flowerRed', 'flowerWhite'],
    hasBees: true,
    hasLivestock: false,
    hasTradingPost: true,
    hasCave: false,
    hasReefPuffer: false,
    enemies: [],
  },
};

export const WEATHER_CONFIG: Record<
  WeatherKind,
  {
    name: string;
    windMult: number;
    waveAmp: number;
    rainRate: number;
    fogTarget: number;
    cropWaterFillPerSec: number;
    weight: number;
  }
> = {
  clear: {
    name: '晴空',
    windMult: 1.0,
    waveAmp: 1.0,
    rainRate: 0,
    fogTarget: 0.0,
    cropWaterFillPerSec: 0,
    weight: 0.48,
  },
  windy: {
    name: '强风',
    windMult: 1.65,
    waveAmp: 1.38,
    rainRate: 0,
    fogTarget: 0.12,
    cropWaterFillPerSec: 0,
    weight: 0.22,
  },
  rain: {
    name: '降雨',
    windMult: 1.15,
    waveAmp: 1.22,
    rainRate: 1.0,
    fogTarget: 0.28,
    cropWaterFillPerSec: 0.08,
    weight: 0.20,
  },
  fog: {
    name: '海雾',
    windMult: 0.72,
    waveAmp: 0.85,
    rainRate: 0,
    fogTarget: 0.72,
    cropWaterFillPerSec: 0.01,
    weight: 0.10,
  },
};
