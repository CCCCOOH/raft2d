import {
  ANTENNA_MIN_FLOOR,
  ANTENNA_MIN_SPACING_TILES,
  RECEIVER_MIN_ANTENNAS,
  oceanWorldToLocal,
} from '../constants.js';
import { STORY_BY_ID, STORY_CHAPTERS } from '../data/index.js';
import type {
  BlueprintId,
  IslandEntity,
  NavigationState,
  RadarBlip,
  StoryIslandId,
  StoryState,
  TileState,
} from '../types.js';

export function createInitialStoryState(): StoryState {
  return {
    currentChapter: 0,
    discoveredCodes: ['radioTower'],
    completedIslands: [],
    unlockedChars: [0, 1, 2, 3],
    collectedNotes: [],
    victoryAchieved: false,
  };
}

/**
 * Official Raft receiver/antenna validation:
 * - At least 1 powered `receiver`
 * - At least 3 `antenna` stations built on 2F elevated floor
 * - Every pair of antennas must be at least 4 tiles apart
 */
export function validateRadarSetup(tiles: Map<string, TileState>): {
  ready: boolean;
  antennaCount: number;
  antennaValid: boolean;
  error: string;
} {
  let hasReceiver = false;
  let receiverPowered = false;
  const antennas: TileState[] = [];

  for (const t of tiles.values()) {
    if (t.station === 'receiver') {
      hasReceiver = true;
      if (t.stationBattery > 0) receiverPowered = true;
    }
    if (t.station === 'antenna') {
      antennas.push(t);
    }
  }

  if (!hasReceiver) {
    return { ready: false, antennaCount: antennas.length, antennaValid: false, error: '未建造雷达接收器' };
  }
  if (!receiverPowered) {
    return { ready: false, antennaCount: antennas.length, antennaValid: false, error: '雷达接收器电量耗尽' };
  }

  const elevatedAntennas = antennas.filter((a) => a.floor >= ANTENNA_MIN_FLOOR);
  if (elevatedAntennas.length < RECEIVER_MIN_ANTENNAS) {
    return {
      ready: false,
      antennaCount: elevatedAntennas.length,
      antennaValid: false,
      error: `需在 2F 架设至少 ${RECEIVER_MIN_ANTENNAS} 根天线 (${elevatedAntennas.length}/${RECEIVER_MIN_ANTENNAS})`,
    };
  }

  for (let i = 0; i < elevatedAntennas.length; i++) {
    for (let j = i + 1; j < elevatedAntennas.length; j++) {
      const d = Math.hypot(
        elevatedAntennas[i].gx - elevatedAntennas[j].gx,
        elevatedAntennas[i].gz - elevatedAntennas[j].gz
      );
      if (d < ANTENNA_MIN_SPACING_TILES) {
        return {
          ready: false,
          antennaCount: elevatedAntennas.length,
          antennaValid: false,
          error: `天线间距过近，请保持至少 ${ANTENNA_MIN_SPACING_TILES} 格`,
        };
      }
    }
  }

  return { ready: true, antennaCount: elevatedAntennas.length, antennaValid: true, error: '' };
}

export function computeRadarBlips(
  nav: NavigationState,
  islands: IslandEntity[],
  story: StoryState
): RadarBlip[] {
  const blips: RadarBlip[] = [];
  for (const isl of islands) {
    const { lx, lz } = oceanWorldToLocal(isl.wx, isl.wz, nav.raftX, nav.raftZ, nav.raftHeading);
    const dist = Math.hypot(lx, lz);
    const chapter = isl.storyId ? STORY_BY_ID[isl.storyId] : null;
    const isTarget = Boolean(chapter && chapter.code === nav.targetFrequency);
    // Target story beacon matching frequency always appears;
    // Resource islands (large/evergreen/arctic/abandoned/small) appear within 320m radar sweep!
    if (!isTarget && dist > 320) continue;
    if (!isTarget && isl.biome === 'tropicalSmall' && dist > 200) continue;

    const bearingDeg = ((Math.atan2(lx, -lz) * 180) / Math.PI + 360) % 360;
    blips.push({
      id: isl.id,
      name: chapter && story.discoveredCodes.includes(chapter.id) ? chapter.name : isl.name,
      dx: Math.round(lx * 10) / 10,
      dz: Math.round(lz * 10) / 10,
      dist: Math.round(dist),
      bearingDeg: Math.round(bearingDeg),
      isStory: Boolean(chapter),
      isTarget,
      biome: isl.biome,
      storyId: isl.storyId,
      code: chapter?.code,
    });
  }
  return blips;
}

export function completeStoryIsland(
  story: StoryState,
  unlockedBlueprints: Set<BlueprintId>,
  storyId: StoryIslandId,
  nav: NavigationState
): {
  noteTitle: string;
  unlockedCharName?: string;
  newBlueprints: BlueprintId[];
  isVictory: boolean;
} {
  const ch = STORY_BY_ID[storyId];
  if (!story.completedIslands.includes(storyId)) {
    story.completedIslands.push(storyId);
  }
  if (!story.collectedNotes.includes(ch.noteTitle)) {
    story.collectedNotes.push(ch.noteTitle);
  }
  for (const bp of ch.unlockBlueprints) {
    unlockedBlueprints.add(bp);
  }
  if (ch.unlockCharIndex !== undefined && !story.unlockedChars.includes(ch.unlockCharIndex)) {
    story.unlockedChars.push(ch.unlockCharIndex);
  }
  if (ch.nextId && !story.discoveredCodes.includes(ch.nextId)) {
    story.discoveredCodes.push(ch.nextId);
    nav.targetFrequency = STORY_BY_ID[ch.nextId].code;
    story.currentChapter = Math.max(story.currentChapter, STORY_BY_ID[ch.nextId].chapter);
  }
  const isVictory = storyId === 'utopia';
  if (isVictory) {
    story.victoryAchieved = true;
    story.currentChapter = STORY_CHAPTERS.length - 1;
  }
  return {
    noteTitle: ch.noteTitle,
    unlockedCharName: ch.unlockCharName,
    newBlueprints: ch.unlockBlueprints,
    isVictory,
  };
}
