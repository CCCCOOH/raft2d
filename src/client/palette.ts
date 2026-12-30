/**
 * Hardcoded low-saturation weathered palette inspired by Don't Starve paper cutouts.
 * Zero neon colors; warm soot-charcoal ink outlines unify every sprite and UI icon.
 */
export const PALETTE = {
  // Core outlines & ink
  ink: '#151210',
  inkSoft: '#28231e',
  inkDeep: '#0d0c0a',
  paperWhite: '#e6deca',
  paperDim: '#c2b69e',
  flashWhite: '#f0eadb',

  // Ocean & atmosphere
  oceanDeep: '#13282e',
  oceanMid: '#1e3e46',
  oceanCrest: '#2c555d',
  foamLight: '#a9bab3',
  foamMid: '#77918e',
  fog: '#1e2c30',

  // Driftwood & raft
  woodDark: '#423325',
  woodMid: '#685139',
  woodLight: '#8a6f50',
  woodHi: '#ab8f6c',
  woodWet: '#2f2821',
  ropeDark: '#695637',
  ropeMid: '#9c8358',
  ropeHi: '#b89f72',
  nail: '#383838',

  // Plastic debris (sun-bleached muted teal & rust cap)
  plasticDark: '#3f636b',
  plasticMid: '#5e8b94',
  plasticLight: '#8eb6bc',
  plasticHi: '#b5d0d1',
  capRust: '#a35e46',
  capHi: '#c47c60',

  // Palm leaf
  leafDark: '#364729',
  leafMid: '#546e3c',
  leafLight: '#759153',
  leafHi: '#97b06f',

  // Barrel & iron
  ironDark: '#2b2d30',
  ironMid: '#45484c',
  ironHi: '#6b7075',

  // Meat & food
  meatDark: '#6e2e29',
  meatMid: '#9c4840',
  meatLight: '#c46c60',
  meatFat: '#d6c6ae',
  cookedDark: '#4d2718',
  cookedMid: '#804324',
  cookedLight: '#b36b3c',
  cookedHi: '#d49a5d',

  // Fish
  fishDark: '#40535e',
  fishMid: '#607985',
  fishBelly: '#b8b6a3',

  // Fresh water
  waterDark: '#416c7d',
  waterMid: '#699fb3',
  waterLight: '#9bc9d6',
  waterHi: '#d0e6e8',

  // Fire & embers
  fireCore: '#f0cf7d',
  fireMid: '#d97a38',
  fireDark: '#9e3e29',
  ash: '#403c39',
  stoneDark: '#474540',
  stoneMid: '#6b675f',
  stoneLight: '#8c867b',

  // Shark
  sharkDark: '#2c373c',
  sharkMid: '#425259',
  sharkLight: '#5c6f77',
  sharkBelly: '#9da39e',
  sharkScar: '#7f8a87',
  sharkMaw: '#572220',
  sharkMawDark: '#331211',
  sharkTooth: '#d9cfb6',

  // Character skin & hair
  skin: '#cfc0a3',
  skinShade: '#ab9a7d',
  hairDark: '#26201c',
  hairBrown: '#4a3525',
  hairAuburn: '#593026',

  // Character outfits
  chars: [
    { main: '#b88c42', dark: '#7d5c26', hi: '#d4ad64', accent: '#425461' }, // Captain ochre
    { main: '#a6483d', dark: '#6e2c25', hi: '#c96b5f', accent: '#c9b489' }, // Fisher brick
    { main: '#5d7a4f', dark: '#3e5434', hi: '#7fa16d', accent: '#755336' }, // Shipwright sage
    { main: '#4f6d8a', dark: '#32485e', hi: '#7292b0', accent: '#b88c42' }, // Lookout indigo
  ],

  // Semantic accents
  danger: '#c94c40',
  warn: '#d49a42',
  good: '#7ea859',
} as const;
