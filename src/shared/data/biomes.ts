import type { BiomeId, WeatherKind } from '../types.js';

export interface BiomeDef {
  id: BiomeId;
  name: string;
  groundColor: string;
  reefColor: string;
  minRadius: number;
  maxRadius: number;
  trees: Array<'palm' | 'mango' | 'pine'>;
  crops: Array<'watermelon' | 'pineapple' | 'redBerry'>;
  flowers: Array<'flowerRed' | 'flowerYellow' | 'flowerBlue' | 'flowerWhite' | 'flowerBlack'>;
  hasBees: boolean;
  hasLivestock: boolean;
  hasTradingPost: boolean;
  enemies: Array<'warthog' | 'screecher' | 'bear' | 'polarBear' | 'hyena'>;
}

export const BIOMES: Record<BiomeId, BiomeDef> = {
  ocean: {
    id: 'ocean',
    name: '无尽海域',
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
    enemies: [],
  },
  tropicalSmall: {
    id: 'tropicalSmall',
    name: '热带小岛',
    groundColor: '#b89f6e',
    reefColor: '#3f7d7d',
    minRadius: 7,
    maxRadius: 10,
    trees: ['palm', 'mango'],
    crops: ['watermelon', 'pineapple'],
    flowers: ['flowerRed', 'flowerYellow', 'flowerBlue'],
    hasBees: false,
    hasLivestock: false,
    hasTradingPost: false,
    enemies: [],
  },
  tropicalLarge: {
    id: 'tropicalLarge',
    name: '热带大岛',
    groundColor: '#a6915e',
    reefColor: '#387575',
    minRadius: 14,
    maxRadius: 18,
    trees: ['palm', 'mango'],
    crops: ['watermelon', 'pineapple', 'redBerry'],
    flowers: ['flowerRed', 'flowerYellow', 'flowerBlue', 'flowerWhite'],
    hasBees: true,
    hasLivestock: true,
    hasTradingPost: true,
    enemies: ['warthog', 'screecher'],
  },
  evergreen: {
    id: 'evergreen',
    name: '常青松林岛',
    groundColor: '#5c704c',
    reefColor: '#305e66',
    minRadius: 15,
    maxRadius: 19,
    trees: ['pine'],
    crops: ['redBerry'],
    flowers: ['flowerBlue', 'flowerWhite', 'flowerBlack'],
    hasBees: true,
    hasLivestock: true,
    hasTradingPost: true,
    enemies: ['bear'],
  },
  arctic: {
    id: 'arctic',
    name: '极地浮冰岛',
    groundColor: '#c4ced4',
    reefColor: '#3c5d70',
    minRadius: 13,
    maxRadius: 17,
    trees: ['pine'],
    crops: ['redBerry'],
    flowers: ['flowerWhite', 'flowerBlue'],
    hasBees: false,
    hasLivestock: false,
    hasTradingPost: false,
    enemies: ['polarBear'],
  },
  story: {
    id: 'story',
    name: '剧情岛屿',
    groundColor: '#8c8675',
    reefColor: '#31616b',
    minRadius: 16,
    maxRadius: 22,
    trees: ['palm', 'pine'],
    crops: ['redBerry', 'pineapple'],
    flowers: ['flowerRed', 'flowerWhite'],
    hasBees: true,
    hasLivestock: false,
    hasTradingPost: true,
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
