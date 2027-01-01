import {
  CHARACTER_NAMES,
  DT_FIXED,
  ISLAND_COLLISION_CONFIG,
  DEBRIS_PICKUP_RADIUS,
  MAX_RAFT_RADIUS,
  PLAYER_RADIUS,
  PLAYER_SPEED_DIVING,
  PLAYER_SPEED_FLIPPERS,
  PLAYER_SPEED_RAFT,
  PLAYER_SPEED_WATER,
  REVIVE_RADIUS,
  REVIVE_TIME,
  SPEAR_ARC_HALF_WIDTH,
  STARTER_TILES,
  TILE_ARMOR_BONUS_HP,
  TILE_MAX_HP,
  TILE_SIZE,
  crateChestKey,
  localToOceanWorld,
  oceanWorldToLocal,
  parseCrateChestKey,
  tileKey,
  tileToWorld,
  worldToTile,
} from './constants.js';
import { WEATHER_CONFIG } from './data/index.js';
import {
  ARROW_DAMAGE,
  BIOMES,
  BLUEPRINT_REQUIREMENTS,
  BOW_STATS,
  CONTAINER_CONFIG,
  COOKING_RECIPES,
  COSTS,
  CRAFT_RECIPES,
  DEMOLISH_CONFIG,
  DIFFICULTY_CONFIGS,
  ECONOMY_CONFIG,
  ENEMIES,
  HOOK_STATS,
  ITEMS,
  LIVESTOCK,
  PERF_CONFIG,
  RECYCLER_INPUTS,
  RESEARCH_ITEMS,
  SHARK_CONFIG,
  SMELTER_RECIPES,
  SPEAR_STATS,
  STATION_META,
  STORY_BY_ID,
  SURVIVAL_CONFIG,
  canAffordSlots,
  canFitAllItems,
  canFitInSlots,
  computeCostDeficits,
  computeDemolishRefund,
  consumeFromSlots,
  countItemInSlots,
  createEmptyEquipment,
  createStarterInventory,
  findAvailableFuel,
  advanceHookCharge,
  formatDeficitsShort,
  getHookArcHeight,
  getHookFlightDuration,
  getHookThrowDistance,
  getPlayerArmorReduction,
  getPlayerMaxOxygen,
  getPlayerMaxSlots,
  getPlayerSwimBonus,
  insertIntoSlots,
  isBlueprintUnlocked,
  sampleHookFlightHeight,
} from './gameConfig.js';
import {
  BIRD_PERCH_MIN_CLEARANCE,
  MAX_CLIENT_INPUT_DT,
  MAX_TICK_INPUT_DT_BUDGET,
  SEED_TO_CROP,
  addEdgeWall,
  applyConsumableEffect,
  applyPaddleImpulse,
  blueprintSlotKey,
  cloneEdgeWalls,
  distanceToWallSegment,
  findWallEdgeNearPoint,
  getEdgeWall,
  getEdgeWallEntries,
  getWallSegmentCenter,
  isEdgeWallOccupied,
  isWallKind,
  migrateLegacyWall,
  nearestTileEdge,
  removeEdgeWall,
  wallEdgeFromRotation,
  wallRotationFromEdge,
  collectNearbyIslandColliders,
  completeStoryIsland,
  computeContributionBatch,
  computeIslandExploration,
  computeMetalDetectorSignal,
  computeRadarBlips,
  SHARK_ISLAND_MARGIN,
  SHARK_RAFT_MARGIN,
  SharkNavCache,
  type SharkSteerParams,
  computeRaftOrbitParams,
  computeSailEfficiency,
  createInitialClock,
  createInitialNavState,
  createInitialStoryState,
  createStoryIslands,
  createSupplyCrateSlots,
  TREASURE_SAFE_LOOT,
  executeTradeBuy,
  executeTradeSell,
  findSafeIslandPerchPoint,
  formatBlueprintProgressText,
  generateProceduralIsland,
  getBlueprintLayer,
  getBlueprintProgress,
  getCaveDelveStageLoot,
  getDayPhase,
  getDryIslandAtLocal,
  getEmptiedContainer,
  getFilledContainer,
  getIslandCollider,
  getTradingPostOffset,
  getWorldNodeLoot,
  updateTradingTier,
  isBlueprintPlaceableMode,
  isPointInsideIslandCore,
  isTileSharkProof,
  matchCookingRecipe,
  normalizeBuildRotation,
  resolveDebrisIslandCollision,
  resolveGiveUpRespawn,
  resolvePlayerMovementShared,
  resolvePlayerMovementWorldShared,
  resolveRaftIslandCollisions,
  rotateRaftGrid90,
  spawnAnimalsForIsland,
  stepEnemies,
  isLandEnemyKind,
  stepFarmingAndBees,
  stepLivestock,
  stepNavigation,
  stepPlayerOxygen,
  stepPowerAndAutomation,
  stepProjectiles,
  stepSeagulls,
  stepWorldClock,
  hasFoundationBelow,
  hasElevatedSupport,
  isElevatedSupportStation,
  isSupportingWallKind,
  tileProvidesElevatedSupport,
  validateBuildPlacement,
  validateRadarSetup,
  validateSavePayload,
  wouldTileOverlapIsland,
} from './systems/index.js';
import type {
  AnimalEntity,
  BlueprintId,
  BuildMode,
  ClientActionMessage,
  ClientInput,
  ContainerRef,
  ContainerSlot,
  CookingRecipeId,
  DebrisItem,
  DebugCommand,
  DebugFlags,
  DifficultyId,
  EdgeWallState,
  EnemyEntity,
  EquipSlot,
  FloorLevel,
  GameEvent,
  GamePhase,
  GameSnapshot,
  GhostBlueprint,
  IslandEntity,
  ItemId,
  NavigationState,
  PlayerDeltaState,
  PlayerState,
  ProjectileEntity,
  ResearchMaterial,
  ResourceCost,
  ResourceKind,
  SaveFilePayload,
  ServerPerfMetrics,
  SharkBaitEntity,
  SharkState,
  SmelterRecipeId,
  StateDelta,
  StationKind,
  StoryState,
  TileShape,
  TileState,
  TradingState,
  WallEdge,
  WeatherKind,
  WorldClockState,
  WorldNode,
} from './types.js';

interface QueuedPlayerInput {
  seq: number;
  mx: number;
  mz: number;
  dt: number;
  diveHeld: boolean;
}

interface InternalPlayer extends PlayerState {
  input: ClientInput;
  inputQueue: QueuedPlayerInput[];
  usesInputSeq: boolean;
  lastProcessedMx: number;
  lastProcessedMz: number;
  lastReceivedSeq: number;
  diveToggleLockUntil: number;
  lastDeniedAt: number;
  diveMineCooldown: number;
  /** Latched rising-edge quick-tap throw so press+release within one 20Hz server tick is never dropped. */
  pendingHookCast: boolean;
  pendingHookAimX: number;
  pendingHookAimZ: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function randRange(lo: number, hi: number): number {
  return lo + Math.random() * (hi - lo);
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

const DROP_DEBRIS_KINDS: ReadonlySet<string> = new Set<ResourceKind>([
  'wood',
  'plastic',
  'leaf',
  'barrel',
  'crate',
  'rawFish',
  'sharkMeat',
  'scrap',
  'stone',
  'sand',
  'clay',
  'metalOre',
  'copperOre',
  'seaweed',
  'pearl',
  'egg',
  'feather',
  'titaniumOre',
  'explosiveGoo',
]);

const DROP_ITEM_TTL_SECONDS = 180;
const DROP_ITEM_COOLDOWN_SECONDS = 0.18;

function hypot2(dx: number, dz: number): number {
  return Math.sqrt(dx * dx + dz * dz);
}

function distToRect(
  px: number,
  pz: number,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number
): number {
  const cx = clamp(px, minX, maxX);
  const cz = clamp(pz, minZ, maxZ);
  return Math.hypot(px - cx, pz - cz);
}

export class RaftSimulation {
  readonly roomCode: string;
  seed: number;
  difficulty: DifficultyId = 'normal';
  phase: GamePhase = 'lobby';
  paused = false;
  time = 0;
  elapsed = 0;
  tick = 0;

  tiles = new Map<string, TileState>();
  blueprints = new Map<string, GhostBlueprint>();
  debris: DebrisItem[] = [];
  players = new Map<string, InternalPlayer>();
  researched = new Set<ResearchMaterial>();
  unlockedBlueprints = new Set<BlueprintId>();
  shark: SharkState;
  extraSharks: SharkState[] = [];
  sharkBaits: SharkBaitEntity[] = [];
  projectiles: ProjectileEntity[] = [];
  islands: IslandEntity[] = [];
  generatedChunks = new Set<string>();
  animals: AnimalEntity[] = [];
  enemies: EnemyEntity[] = [];
  nav: NavigationState;
  clock: WorldClockState;
  trading: TradingState = { reputation: 0, tier: 1 };
  story: StoryState;

  maxTiles = STARTER_TILES.length;
  totalCaught = 0;
  sharksKilled = 0;
  enemiesKilled = 0;
  distanceSailed = 0;
  gameoverReason = '';
  wipeRespawnTimer = 0;
  debugFlags: DebugFlags = {
    godMode: false,
    lockVitals: false,
    freeBuild: false,
    sharkNoRaftAttack: false,
    sharkNoPlayerAttack: false,
    sharkFrozen: false,
  };
  private debugAnchorOverride = false;
  private nearestIslandClearance = Infinity;

  // Shark subsystem reusable caches (zero steady-state allocations)
  private tilesVersion = 0;
  private sharkNav = new SharkNavCache();
  private sharkTileList: TileState[] = [];
  private sharkTileListVersion = -1;
  private sharkTileListSize = -1;
  private sharkOrbit = { cx: 0, cz: 0, outerR: 4.0 };
  private sharkOrbitVersion = -1;
  private sharkOrbitSize = -1;
  private sharkActivePlayers: InternalPlayer[] = [];
  private sharkValidSwimmers: InternalPlayer[] = [];
  private sharkAllPlayersAwayFromRaft = false;
  private sharkExposedEdges: TileState[] = [];
  private sharkExposedEdgesVersion = -1;
  private sharkExposedEdgesSize = -1;
  private sharkOnlyPlankBroken = false;
  private sharkTargetableKeys = new Set<string>();
  private sharkSafeHintAt = new Map<string, number>();
  private sharkSteerParams: SharkSteerParams = {
    x: 0,
    z: 0,
    angle: 0,
    targetX: 0,
    targetZ: 0,
    speed: 0,
    dt: 0,
    preferDir: 1,
    islands: [],
    nav: { raftX: 0, raftZ: 0, raftHeading: 0 },
    turnRate: 8,
  };
  private sharkPatrolTarget = { x: 0, z: 0 };

  private nextDebrisId = 1;
  private dropCooldowns = new Map<string, number>();
  private campfireHealCooldowns = new Map<string, number>();
  private nextEventId = 1;
  private nextProjId = 1;
  private nextBaitId = 1;
  private nextEnemyId = 1;
  private nextBlueprintSeq = 1;
  private debrisSpawnTimer = 0;
  private nextSpawnInterval = 3.0;
  private chunkCheckTimer = 0;
  private seagullSpawnTimer = 26;
  private eventsBuffer: GameEvent[] = [];

  // Dirty signatures for compact delta broadcast
  private deltaTickCounter = 0;
  private lastTileSigs = new Map<string, string>();
  private lastBlueprintsSig = '';
  private lastIslandsSig = '';
  private lastMetaSig = '';
  private lastStatsSig = '';
  private lastAnimalsSig = '';
  private lastEnemiesSig = '';
  private lastBaitsSig = '';
  private lastProjSig = '';
  private lastExtraSharksSig = '';
  private lastPlayerInvSigs = new Map<string, string>();
  private lastPlayerHookIdle = new Map<string, boolean>();
  private lastPlayerFishIdle = new Map<string, boolean>();

  constructor(roomCode: string, seed?: number, difficulty: DifficultyId = 'normal') {
    this.roomCode = roomCode;
    this.seed = seed ?? Math.floor(Math.random() * 1_000_000);
    this.difficulty = difficulty;
    this.nav = createInitialNavState();
    this.clock = createInitialClock();
    this.story = createInitialStoryState();
    this.shark = this.createInitialShark(1);
    this.resetWorld(false);
  }

  private rollRaftAttackCooldown(initial = false): number {
    const mult = DIFFICULTY_CONFIGS[this.difficulty].raftAttackCooldownMult || 1.0;
    const min = initial ? SHARK_CONFIG.PATROL_INITIAL_MIN : SHARK_CONFIG.BITE_COOLDOWN_MIN;
    const max = initial ? SHARK_CONFIG.PATROL_INITIAL_MAX : SHARK_CONFIG.BITE_COOLDOWN_MAX;
    return randRange(min, max) * mult;
  }

  private createInitialShark(playerCount: number, angleOffset = 0): SharkState {
    const maxHp = SHARK_CONFIG.getMaxHp(playerCount);
    const orbitAngle = Math.random() * Math.PI * 2 + angleOffset;
    const orbitRadius = 8.5;
    const initialCd = this.rollRaftAttackCooldown(true);
    return {
      phase: 'patrol',
      x: Math.cos(orbitAngle) * orbitRadius,
      z: Math.sin(orbitAngle) * orbitRadius,
      angle: orbitAngle + Math.PI * 0.5,
      orbitAngle,
      orbitRadius,
      orbitDir: Math.random() > 0.5 ? 1 : -1,
      hp: maxHp,
      maxHp,
      targetTileKey: null,
      targetPlayerId: null,
      phaseTimer: initialCd,
      biteCooldown: initialCd,
      playerAggroCooldown: 0,
      biteResolved: false,
      aggroSuppressed: false,
      biteTimer: 0,
      biteSamples: 0,
      biteHit: false,
      chewLatched: false,
      approachTimer: 0,
      hitFlash: 0,
      biteAnim: 0,
      windupProgress: 0,
      staggerHits: 0,
      deadY: 0,
      stuckTimer: 0,
      stuckX: undefined,
      stuckZ: undefined,
    };
  }

  private makeTile(
    gx: number,
    gz: number,
    floor: FloorLevel = 0,
    shape: TileShape = 'square',
    seedOffset = 0,
    rotation = 0
  ): TileState {
    return {
      gx,
      gz,
      floor,
      shape,
      shapeRotation: shape === 'triangle' ? normalizeBuildRotation(rotation) : 0,
      armored: false,
      paintColor: null,
      wallPaintColor: null,
      hp: TILE_MAX_HP,
      maxHp: TILE_MAX_HP,
      seed: Math.abs((gx * 73856093) ^ (gz * 19349663) ^ (seedOffset * 83492791)) % 1000,
      hitFlash: 0,
      shakeTimer: 0,
      station: null,
      edgeWalls: [null, null, null, null],
      stationState: 'idle',
      stationProgress: 0,
      stationTimer: 0,
      stationCount: 0,
      stationRecipe: null,
      stationLoot: [],
      stationFuelType: null,
      stationRotation: -Math.PI / 2,
      stationToggle: false,
      stationReverse: false,
      stationBattery: 100,
      stationWater: 0,
      stationFuel: 0,
      stationLabel: '',
      stationLinkKey: null,
      crop: null,
      chestSlots: [],
      cookInputs: [],
    };
  }

  resetWorld(keepPlayers = true): void {
    this.elapsed = 0;
    this.tick = 0;
    this.tiles.clear();
    this.tilesVersion += 1;
    this.blueprints.clear();
    this.nextBlueprintSeq = 1;
    this.debris = [];
    this.dropCooldowns.clear();
    this.campfireHealCooldowns.clear();
    this.researched.clear();
    this.unlockedBlueprints.clear();
    this.extraSharks = [];
    this.sharkBaits = [];
    this.projectiles = [];
    this.generatedChunks.clear();
    this.animals = [];
    this.enemies = [];
    this.eventsBuffer = [];
    this.maxTiles = STARTER_TILES.length;
    this.totalCaught = 0;
    this.sharksKilled = 0;
    this.enemiesKilled = 0;
    this.distanceSailed = 0;
    this.gameoverReason = '';
    this.wipeRespawnTimer = 0;
    this.debrisSpawnTimer = 0;
    this.nextSpawnInterval = randRange(
      ECONOMY_CONFIG.SPAWN_INTERVAL_MIN,
      ECONOMY_CONFIG.SPAWN_INTERVAL_MAX
    );
    this.nav = createInitialNavState();
    this.clock = createInitialClock();
    this.story = createInitialStoryState();
    this.trading = { reputation: 0, tier: 1 };

    for (let i = 0; i < STARTER_TILES.length; i++) {
      const [gx, gz] = STARTER_TILES[i];
      this.tiles.set(tileKey(gx, gz, 0), this.makeTile(gx, gz, 0, 'square', i + 1));
    }

    // Starter streamer on corner so players can immediately read wind!
    const cornerTile = this.tiles.get(tileKey(-1, -1, 0));
    if (cornerTile) {
      cornerTile.station = 'streamer';
    }

    // Story 8 islands at deterministic coordinates + 1 guaranteed nearby starter tropical small island
    this.islands = createStoryIslands();
    const starterIsl = generateProceduralIsland(this.seed, 0, -1);
    if (starterIsl) {
      starterIsl.id = 'isl_0_-1';
      starterIsl.biome = 'tropicalSmall';
      starterIsl.name = BIOMES.tropicalSmall.name;
      starterIsl.poiKind = 'cairn';
      starterIsl.wx = ((this.seed % 19) - 9) * 1.4;
      starterIsl.wz = -52;
      starterIsl.radius = 9.2;
      starterIsl.hasTradingPost = false;
      starterIsl.sinking = undefined;
      starterIsl.sinkProgress = undefined;
      this.islands.push(starterIsl);
      this.generatedChunks.add('0,-1');
    } else {
      const s = Math.abs(this.seed) % 9000 + 100;
      this.islands.push({
        id: 'isl_0_-1',
        name: BIOMES.tropicalSmall.name,
        biome: 'tropicalSmall',
        poiKind: 'cairn',
        wx: ((this.seed % 17) - 8) * 1.5,
        wz: -52,
        radius: 9.2,
        seed: s,
        hasTradingPost: false,
        nodes: [
          { id: s * 100 + 1, kind: 'palm', localX: -3.2, localZ: -2.4, submerged: false, hp: 4, maxHp: 4, harvested: false },
          { id: s * 100 + 2, kind: 'mango', localX: 3.4, localZ: -1.6, submerged: false, hp: 4, maxHp: 4, harvested: false },
          { id: s * 100 + 3, kind: 'bananaTree', localX: -4.2, localZ: 2.2, submerged: false, hp: 4, maxHp: 4, harvested: false },
          { id: s * 100 + 4, kind: 'watermelon', localX: -1.5, localZ: 3.2, submerged: false, hp: 1, maxHp: 1, harvested: false },
          { id: s * 100 + 5, kind: 'pineapple', localX: 2.6, localZ: 2.8, submerged: false, hp: 1, maxHp: 1, harvested: false },
          { id: s * 100 + 6, kind: 'crate', localX: 0.4, localZ: -4.2, submerged: false, hp: 1, maxHp: 1, harvested: false, containerSlots: createSupplyCrateSlots() },
          { id: s * 100 + 7, kind: 'driftwoodPile', localX: 6.4, localZ: 1.8, submerged: false, hp: 1, maxHp: 1, harvested: false },
          { id: s * 100 + 8, kind: 'treasure', localX: -5.4, localZ: -3.1, submerged: false, hp: 2, maxHp: 2, harvested: false },
          { id: s * 100 + 9, kind: 'flowerYellow', localX: -2.2, localZ: 5.2, submerged: false, hp: 1, maxHp: 1, harvested: false },
          { id: s * 100 + 10, kind: 'sand', localX: -11.8, localZ: 2.2, submerged: true, hp: 2, maxHp: 2, harvested: false },
          { id: s * 100 + 11, kind: 'clay', localX: 11.4, localZ: 3.6, submerged: true, hp: 2, maxHp: 2, harvested: false },
          { id: s * 100 + 12, kind: 'scrap', localX: -3.5, localZ: 12.2, submerged: true, hp: 2, maxHp: 2, harvested: false },
          { id: s * 100 + 13, kind: 'metalOre', localX: 4.5, localZ: 11.8, submerged: true, hp: 2, maxHp: 2, harvested: false },
          { id: s * 100 + 14, kind: 'seaweed', localX: 0.2, localZ: -12.4, submerged: true, hp: 2, maxHp: 2, harvested: false },
          { id: s * 100 + 15, kind: 'giantClam', localX: 9.8, localZ: -7.6, submerged: true, hp: 2, maxHp: 2, harvested: false },
          { id: s * 100 + 16, kind: 'coral', localX: -9.5, localZ: -7.8, submerged: true, hp: 2, maxHp: 2, harvested: false },
        ],
        puzzleProgress: 0,
        completed: false,
        bossSpawned: false,
        visited: false,
      });
      this.generatedChunks.add('0,-1');
    }
    this.ensureNearbyChunks(true);
    this.seedDebris();

    const pCount = Math.max(1, this.players.size);
    this.shark = this.createInitialShark(pCount);

    if (keepPlayers) {
      let idx = 0;
      for (const p of this.players.values()) {
        const spawn = STARTER_TILES[idx % STARTER_TILES.length];
        const pos = tileToWorld(spawn[0], spawn[1]);
        const eq = createEmptyEquipment();
        p.x = pos.x;
        p.z = pos.z;
        p.floor = 0;
        p.vx = 0;
        p.vz = 0;
        p.inWater = false;
        p.diving = false;
        p.oxygen = SURVIVAL_CONFIG.BASE_MAX_OXYGEN;
        p.maxOxygen = SURVIVAL_CONFIG.BASE_MAX_OXYGEN;
        p.hp = SURVIVAL_CONFIG.PLAYER_MAX_HP;
        p.maxHp = SURVIVAL_CONFIG.PLAYER_MAX_HP;
        p.hunger = SURVIVAL_CONFIG.PLAYER_MAX_HUNGER;
        p.bonusHunger = 0;
        p.thirst = SURVIVAL_CONFIG.PLAYER_MAX_THIRST;
        p.bonusThirst = 0;
        p.downed = false;
        p.carryingPlayerId = null;
        p.carryingAnimalId = null;
        p.sleeping = false;
        p.reviveProgress = 0;
        p.inventory = createStarterInventory();
        p.equipment = eq;
        p.selectedHotbar = 0;
        p.buildMode = 'none';
        p.selectedPaint = null;
        p.openChestKey = null;
        p.openPanel = 'none';
        p.openStationKey = null;
        p.hitFlash = 0;
        p.spearSwing = 0;
        p.spearCooldown = 0;
        p.caughtCount = 0;
        p.sharkHits = 0;
        p.eatFlash = 0;
        p.drinkFlash = 0;
        p.detectorSignal = 0;
        p.ziplineRide = null;
        p.hook = this.createIdleHook(pos.x, pos.z, (p.hook?.castId ?? 0));
        p.pendingHookCast = false;
        p.fishing = {
          active: false,
          phase: 'none',
          bobberX: pos.x,
          bobberZ: pos.z,
          timer: 0,
          biteWindow: 0,
          baitId: null,
        };
        idx++;
      }
    }
  }

  private ensureNearbyChunks(initial = false): void {
    const cx = Math.floor(this.nav.raftX / 130);
    const cz = Math.floor(this.nav.raftZ / 130);
    const range = initial ? 2 : 2;
    for (let dx = -range; dx <= range; dx++) {
      for (let dz = -range; dz <= range; dz++) {
        const key = `${cx + dx},${cz + dz}`;
        if (this.generatedChunks.has(key)) continue;
        this.generatedChunks.add(key);
        const isl = generateProceduralIsland(this.seed, cx + dx, cz + dz);
        if (isl) {
          this.islands.push(isl);
          // Never duplicate livestock when restoring a saved world that already has animals on this island
          const alreadyPopulated = this.animals.some(
            (a) => !a.onRaft && Math.hypot(a.wx - isl.wx, a.wz - isl.wz) <= isl.radius + 2.5
          );
          if (!alreadyPopulated) {
            this.animals.push(...spawnAnimalsForIsland(isl));
          }
        }
      }
    }
  }

  private seedDebris(): void {
    for (let i = 0; i < ECONOMY_CONFIG.INITIAL_SEED_DEBRIS; i++) {
      const kind = this.rollDebrisKind();
      const x = randRange(-ECONOMY_CONFIG.DRIFT_SPREAD_X * 0.9, ECONOMY_CONFIG.DRIFT_SPREAD_X * 0.9);
      const z = randRange(-14, 6);
      this.spawnDebrisAt(kind, x, z);
    }
  }

  private createIdleHook(x: number, z: number, castId = 0) {
    return {
      phase: 'idle' as const,
      charge: 0,
      x,
      y: 0.72,
      z,
      startX: x,
      startZ: z,
      targetX: x,
      targetZ: z,
      flightT: 0,
      flightDuration: 0.35,
      snaggedIds: [] as number[],
      castId,
    };
  }

  setDifficulty(diff: DifficultyId): void {
    this.difficulty = diff;
  }

  startGame(diff?: DifficultyId): void {
    if (diff) this.difficulty = diff;
    if (this.phase === 'lobby') {
      this.phase = 'playing';
      const maxHp = SHARK_CONFIG.getMaxHp(Math.max(1, this.players.size));
      this.shark.maxHp = maxHp;
      this.shark.hp = maxHp;
    }
  }

  restartGame(diff?: DifficultyId): void {
    if (diff) this.difficulty = diff;
    this.resetWorld(true);
    this.phase = 'playing';
  }

  addPlayer(id: string, name: string, charIndex: number): InternalPlayer {
    const existing = this.players.get(id);
    if (existing) {
      existing.connected = true;
      existing.name = name || existing.name;
      existing.charIndex = clamp(charIndex, 0, CHARACTER_NAMES.length - 1);
      return existing;
    }
    const idx = this.players.size;
    const spawnTile = STARTER_TILES[idx % STARTER_TILES.length];
    const pos = tileToWorld(spawnTile[0], spawnTile[1]);
    const p: InternalPlayer = {
      id,
      name: (name || CHARACTER_NAMES[charIndex % CHARACTER_NAMES.length]).slice(0, 12),
      charIndex: clamp(charIndex, 0, CHARACTER_NAMES.length - 1),
      connected: true,
      x: pos.x,
      z: pos.z,
      floor: 0,
      vx: 0,
      vz: 0,
      aimAngle: 0,
      facingX: 1,
      inWater: false,
      diving: false,
      oxygen: SURVIVAL_CONFIG.BASE_MAX_OXYGEN,
      maxOxygen: SURVIVAL_CONFIG.BASE_MAX_OXYGEN,
      hp: SURVIVAL_CONFIG.PLAYER_MAX_HP,
      maxHp: SURVIVAL_CONFIG.PLAYER_MAX_HP,
      hunger: SURVIVAL_CONFIG.PLAYER_MAX_HUNGER,
      bonusHunger: 0,
      thirst: SURVIVAL_CONFIG.PLAYER_MAX_THIRST,
      bonusThirst: 0,
      downed: false,
      carryingPlayerId: null,
      carryingAnimalId: null,
      sleeping: false,
      reviveProgress: 0,
      inventory: createStarterInventory(),
      equipment: createEmptyEquipment(),
      selectedHotbar: 0,
      buildMode: 'none',
      selectedPaint: null,
      openChestKey: null,
      openPanel: 'none',
      openStationKey: null,
      hitFlash: 0,
      spearSwing: 0,
      spearCooldown: 0,
      caughtCount: 0,
      sharkHits: 0,
      hook: this.createIdleHook(pos.x, pos.z),
      fishing: {
        active: false,
        phase: 'none',
        bobberX: pos.x,
        bobberZ: pos.z,
        timer: 0,
        biteWindow: 0,
        baitId: null,
      },
      walkPhase: 0,
      eatFlash: 0,
      drinkFlash: 0,
      detectorSignal: 0,
      detectorBeepTimer: 0,
      ziplineRide: null,
      lastProcessedInput: 0,
      lastAckSeq: 0,
      onIslandId: null,
      worldX: localToOceanWorld(pos.x, pos.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading).wx,
      worldZ: localToOceanWorld(pos.x, pos.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading).wz,
      surface: 'deck',
      inputQueue: [],
      usesInputSeq: false,
      lastProcessedMx: 0,
      lastProcessedMz: 0,
      lastReceivedSeq: 0,
      diveToggleLockUntil: 0,
      lastDeniedAt: 0,
      diveMineCooldown: 0,
      pendingHookCast: false,
      pendingHookAimX: pos.x + 2,
      pendingHookAimZ: pos.z,
      input: {
        mx: 0,
        mz: 0,
        aimX: pos.x + 2,
        aimZ: pos.z,
        selectedHotbar: 0,
        buildMode: 'none',
        hookHeld: false,
        interactHeld: false,
      },
    };
    this.players.set(id, p);
    return p;
  }

  updateProfile(id: string, name: string, charIndex: number): void {
    const p = this.players.get(id);
    if (!p) return;
    p.name = name.trim().slice(0, 12) || CHARACTER_NAMES[charIndex % CHARACTER_NAMES.length];
    p.charIndex = clamp(charIndex, 0, CHARACTER_NAMES.length - 1);
  }

  removePlayer(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    this.releaseHookItems(p);
    this.players.delete(id);
    this.lastPlayerInvSigs.delete(id);
    this.lastPlayerHookIdle.delete(id);
    this.lastPlayerFishIdle.delete(id);
  }

  setInput(id: string, input: ClientInput): void {
    const p = this.players.get(id);
    if (!p) return;
    const seq = typeof input.seq === 'number' && Number.isFinite(input.seq) ? Math.floor(input.seq) : undefined;
    // Strictly reject stale/out-of-order packets so delayed movement packets NEVER override key-release stops!
    if (seq !== undefined) {
      if (seq <= p.lastReceivedSeq) return;
      p.lastReceivedSeq = seq;
      p.usesInputSeq = true;
    }
    const mx = clamp(Number(input.mx) || 0, -1, 1);
    const mz = clamp(Number(input.mz) || 0, -1, 1);
    const rawDt = typeof input.dt === 'number' && Number.isFinite(input.dt) ? input.dt : DT_FIXED;
    const clampedDt = clamp(rawDt, 0, MAX_CLIENT_INPUT_DT);
    const diveHeld = Boolean(input.diveHeld);

    const prevHookHeld = p.input.hookHeld;
    const nextHookHeld = Boolean(input.hookHeld);
    const nextAimX = Number(input.aimX) || 0;
    const nextAimZ = Number(input.aimZ) || 0;
    const nextHotbar = clamp(
      Math.floor(Number(input.selectedHotbar) || 0),
      0,
      CONTAINER_CONFIG.HOTBAR_SLOTS - 1
    );
    const nextBuildMode = input.buildMode || 'none';

    p.input = {
      seq,
      dt: clampedDt,
      mx,
      mz,
      aimX: nextAimX,
      aimZ: nextAimZ,
      selectedHotbar: nextHotbar,
      buildMode: nextBuildMode,
      hookHeld: nextHookHeld,
      interactHeld: Boolean(input.interactHeld),
      diveHeld,
    };
    if (seq !== undefined) {
      p.inputQueue.push({ seq, mx, mz, dt: clampedDt, diveHeld });
      if (p.inputQueue.length > 20) {
        p.inputQueue.splice(0, p.inputQueue.length - 20);
      }
    }
    p.selectedHotbar = p.input.selectedHotbar;
    p.buildMode = p.input.buildMode;
    // Latch rising-edge hook press while idle so rapid tap-and-release inside one 50ms tick still casts
    if (
      nextHookHeld &&
      !prevHookHeld &&
      p.hook.phase === 'idle' &&
      this.getHeldHookId(p) &&
      p.buildMode === 'none' &&
      !p.diving &&
      !p.downed &&
      !p.openChestKey
    ) {
      p.pendingHookCast = true;
      p.pendingHookAimX = nextAimX;
      p.pendingHookAimZ = nextAimZ;
    } else if (p.buildMode !== 'none' || p.diving || p.downed || p.openChestKey || !this.getHeldHookId(p)) {
      p.pendingHookCast = false;
    }
    p.aimAngle = Math.atan2(p.input.aimZ - p.z, p.input.aimX - p.x);
    if (Math.abs(p.input.aimX - p.x) > 0.15) {
      p.facingX = p.input.aimX >= p.x ? 1 : -1;
    }
  }

  // -------------------------------------------------------------------------
  // Save / Load World Persistence + Per-Player Cloud Save Separation
  // -------------------------------------------------------------------------
  exportPlayerSave(
    playerId: string,
    worldId: string,
    playerToken: string
  ): import('./types.js').PlayerWorldSave | null {
    const p = this.players.get(playerId);
    if (!p) return null;
    return {
      version: 1,
      worldId,
      playerToken,
      name: p.name,
      charIndex: p.charIndex,
      inventory: p.inventory.map((s) => (s ? { ...s } : null)),
      equipment: {
        head: p.equipment.head ? { ...p.equipment.head } : null,
        body: p.equipment.body ? { ...p.equipment.body } : null,
        legs: p.equipment.legs ? { ...p.equipment.legs } : null,
        back: p.equipment.back ? { ...p.equipment.back } : null,
        feet: p.equipment.feet ? { ...p.equipment.feet } : null,
        accessory: p.equipment.accessory ? { ...p.equipment.accessory } : null,
      },
      selectedHotbar: clamp(Math.floor(p.selectedHotbar || 0), 0, CONTAINER_CONFIG.HOTBAR_SLOTS - 1),
      hp: p.hp,
      maxHp: p.maxHp,
      hunger: p.hunger,
      bonusHunger: p.bonusHunger,
      thirst: p.thirst,
      bonusThirst: p.bonusThirst,
      oxygen: p.oxygen,
      maxOxygen: p.maxOxygen,
      downed: p.downed,
      floor: p.floor === 1 ? 1 : 0,
      x: p.x,
      z: p.z,
      onIslandId: p.onIslandId ?? null,
      worldX: p.worldX,
      worldZ: p.worldZ,
      caughtCount: p.caughtCount,
      sharkHits: p.sharkHits,
      savedAt: new Date().toISOString(),
    };
  }

  private findSafeRaftSpawnNear(targetX: number, targetZ: number): { x: number; z: number; floor: FloorLevel } {
    let bestTile: TileState | null = null;
    let bestDistSq = Infinity;
    for (const t of this.tiles.values()) {
      if (t.floor !== 0) continue;
      const pos = tileToWorld(t.gx, t.gz);
      const dx = pos.x - targetX;
      const dz = pos.z - targetZ;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestTile = t;
      }
    }
    if (bestTile) {
      const pos = tileToWorld(bestTile.gx, bestTile.gz);
      return { x: pos.x, z: pos.z, floor: 0 };
    }
    const fallback = tileToWorld(STARTER_TILES[0][0], STARTER_TILES[0][1]);
    return { x: fallback.x, z: fallback.z, floor: 0 };
  }

  /**
   * Shared 1F/2F stair transition (E on stairs / V floor toggle).
   * Requires standing on a valid supported deck tile (never swimming/diving) and a nearby stairs,
   * and ascending only when a supported 2F slab exists directly above the player's current tile.
   */
  private tryTogglePlayerFloor(p: InternalPlayer, maxStairsDist: number): boolean {
    if (p.downed) {
      this.emitDenied(p, '倒地状态无法切换楼层');
      return false;
    }
    if (p.inWater || p.diving) {
      this.emitDenied(p, '请先站上木筏甲板再使用楼梯');
      return false;
    }
    const { gx, gz } = worldToTile(p.x, p.z);
    const hasLower = this.tiles.has(tileKey(gx, gz, 0));
    const hasUpper = this.tiles.has(tileKey(gx, gz, 1));
    const onValidDeck = p.floor === 1 ? hasLower && hasUpper : hasLower;
    if (!onValidDeck) {
      this.emitDenied(p, '需站在木筏甲板上才能使用楼梯');
      return false;
    }
    let nearStairs = false;
    for (const t of this.tiles.values()) {
      if (t.station !== 'stairs') continue;
      const wc = tileToWorld(t.gx, t.gz);
      if (Math.hypot(wc.x - p.x, wc.z - p.z) <= maxStairsDist) {
        nearStairs = true;
        break;
      }
    }
    if (!nearStairs) {
      this.emitDenied(p, '请靠近楼梯才能切换 1F / 2F');
      return false;
    }
    if (p.floor === 0) {
      if (!hasUpper || !hasLower) {
        this.emitDenied(p, '上方无 2F 楼板可登临');
        return false;
      }
      p.floor = 1;
    } else {
      if (!hasLower) {
        this.emitDenied(p, '下方缺少 1F 地基');
        return false;
      }
      p.floor = 0;
    }
    p.vx = 0;
    p.vz = 0;
    p.inWater = false;
    p.diving = false;
    p.surface = 'deck';
    p.onIslandId = null;
    const wp = localToOceanWorld(p.x, p.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
    p.worldX = wp.wx;
    p.worldZ = wp.wz;
    return true;
  }

  applyPlayerSave(playerId: string, save: import('./types.js').PlayerWorldSave): boolean {
    const p = this.players.get(playerId);
    if (!p) return false;

    const slots = save.inventory.map((s) => (s ? { ...s } : null));
    while (slots.length < CONTAINER_CONFIG.PLAYER_TOTAL_SLOTS) {
      slots.push(null);
    }
    p.inventory = slots.slice(0, CONTAINER_CONFIG.PLAYER_TOTAL_SLOTS);
    p.equipment = {
      head: save.equipment.head ? { ...save.equipment.head } : null,
      body: save.equipment.body ? { ...save.equipment.body } : null,
      legs: save.equipment.legs ? { ...save.equipment.legs } : null,
      back: save.equipment.back ? { ...save.equipment.back } : null,
      feet: save.equipment.feet ? { ...save.equipment.feet } : null,
      accessory: save.equipment.accessory ? { ...save.equipment.accessory } : null,
    };
    p.selectedHotbar = clamp(Math.floor(save.selectedHotbar || 0), 0, CONTAINER_CONFIG.HOTBAR_SLOTS - 1);
    p.input.selectedHotbar = p.selectedHotbar;
    p.maxHp = Math.max(50, Number(save.maxHp) || SURVIVAL_CONFIG.PLAYER_MAX_HP);
    p.downed = Boolean(save.downed);
    p.hp = p.downed
      ? 0
      : clamp(Number(save.hp) || p.maxHp, 1, p.maxHp);
    p.hunger = clamp(Number(save.hunger) || 0, 0, SURVIVAL_CONFIG.PLAYER_MAX_HUNGER);
    p.bonusHunger = clamp(Number(save.bonusHunger) || 0, 0, 100);
    p.thirst = clamp(Number(save.thirst) || 0, 0, SURVIVAL_CONFIG.PLAYER_MAX_THIRST);
    p.bonusThirst = clamp(Number(save.bonusThirst) || 0, 0, 100);
    p.maxOxygen = Math.max(SURVIVAL_CONFIG.BASE_MAX_OXYGEN, Number(save.maxOxygen) || SURVIVAL_CONFIG.BASE_MAX_OXYGEN);
    p.oxygen = clamp(Number(save.oxygen) || p.maxOxygen, 25, p.maxOxygen);
    p.caughtCount = Math.max(0, Math.floor(Number(save.caughtCount) || 0));
    p.sharkHits = Math.max(0, Math.floor(Number(save.sharkHits) || 0));

    // Safe position recovery: preserve exact raft/island position when valid, else fallback to nearest safe 1F tile
    const sx = Number(save.x);
    const sz = Number(save.z);
    const desiredFloor: FloorLevel = save.floor === 1 ? 1 : 0;
    let restoredSafe = false;

    if (Number.isFinite(sx) && Number.isFinite(sz)) {
      const { gx, gz } = worldToTile(sx, sz);
      if (desiredFloor === 1 && this.tiles.has(tileKey(gx, gz, 1)) && this.tiles.has(tileKey(gx, gz, 0))) {
        p.x = sx;
        p.z = sz;
        p.floor = 1;
        p.inWater = false;
        p.diving = false;
        p.onIslandId = null;
        p.surface = 'deck';
        restoredSafe = true;
      } else if (this.tiles.has(tileKey(gx, gz, 0))) {
        p.x = sx;
        p.z = sz;
        p.floor = 0;
        p.inWater = false;
        p.diving = false;
        p.onIslandId = null;
        p.surface = 'deck';
        restoredSafe = true;
      } else if (
        save.onIslandId &&
        Number.isFinite(save.worldX) &&
        Number.isFinite(save.worldZ)
      ) {
        const isl = this.islands.find((i) => i.id === save.onIslandId);
        if (isl) {
          const dIsl = Math.hypot((save.worldX as number) - isl.wx, (save.worldZ as number) - isl.wz);
          const raftToIsl = Math.hypot(isl.wx - this.nav.raftX, isl.wz - this.nav.raftZ);
          if (dIsl <= isl.radius + 1.5 && raftToIsl <= 80) {
            const loc = oceanWorldToLocal(
              save.worldX as number,
              save.worldZ as number,
              this.nav.raftX,
              this.nav.raftZ,
              this.nav.raftHeading
            );
            p.x = loc.lx;
            p.z = loc.lz;
            p.worldX = save.worldX;
            p.worldZ = save.worldZ;
            p.floor = 0;
            p.inWater = false;
            p.diving = false;
            p.onIslandId = isl.id;
            p.surface = 'island';
            restoredSafe = true;
          }
        }
      }
    }

    if (!restoredSafe) {
      const safe = this.findSafeRaftSpawnNear(Number.isFinite(sx) ? sx : 0, Number.isFinite(sz) ? sz : 0);
      p.x = safe.x;
      p.z = safe.z;
      p.floor = safe.floor;
      p.inWater = false;
      p.diving = false;
      p.onIslandId = null;
      p.surface = 'deck';
    }

    if (!p.onIslandId) {
      const wp = localToOceanWorld(p.x, p.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
      p.worldX = wp.wx;
      p.worldZ = wp.wz;
    }
    p.vx = 0;
    p.vz = 0;
    p.hook = this.createIdleHook(p.x, p.z, p.hook.castId ?? 0);
    p.pendingHookCast = false;
    this.lastPlayerInvSigs.delete(playerId);
    return true;
  }

  exportSave(): SaveFilePayload {
    const playerInventories: SaveFilePayload['playerInventories'] = {};
    for (const p of this.players.values()) {
      playerInventories[p.name] = {
        name: p.name,
        charIndex: p.charIndex,
        inventory: p.inventory.map((s) => (s ? { ...s } : null)),
        equipment: {
          head: p.equipment.head ? { ...p.equipment.head } : null,
          body: p.equipment.body ? { ...p.equipment.body } : null,
          legs: p.equipment.legs ? { ...p.equipment.legs } : null,
          back: p.equipment.back ? { ...p.equipment.back } : null,
          feet: p.equipment.feet ? { ...p.equipment.feet } : null,
          accessory: p.equipment.accessory ? { ...p.equipment.accessory } : null,
        },
        hp: p.hp,
        hunger: p.hunger,
        bonusHunger: p.bonusHunger,
        thirst: p.thirst,
        bonusThirst: p.bonusThirst,
      };
    }

    const islandStates = this.islands
      .filter(
        (isl) =>
          isl.visited ||
          isl.completed ||
          isl.puzzleProgress > 0 ||
          (isl.sinkProgress ?? 0) > 0 ||
          isl.nodes.some((n) => n.harvested) ||
          isl.nodes.some(
            (n) =>
              n.kind === 'crate' &&
              Array.isArray(n.containerSlots) &&
              n.containerSlots.some((slot) => slot === null) &&
              n.containerSlots.some((slot) => slot !== null)
          )
      )
      .map((isl) => {
        const crateSlots: Record<string, ContainerSlot[]> = {};
        for (const node of isl.nodes) {
          if (node.kind !== 'crate' || node.harvested || !Array.isArray(node.containerSlots)) continue;
          crateSlots[String(node.id)] = node.containerSlots.map((slot) => (slot ? { ...slot } : null));
        }
        return {
          id: isl.id,
          visited: isl.visited,
          completed: isl.completed,
          puzzleProgress: isl.puzzleProgress,
          harvestedNodeIds: isl.nodes.filter((n) => n.harvested).map((n) => n.id),
          sinkProgress: isl.sinkProgress,
          crateSlots,
        };
      });

    return {
      version: 2,
      savedAt: new Date().toISOString(),
      roomCode: this.roomCode,
      seed: this.seed,
      difficulty: this.difficulty,
      phase: this.phase,
      elapsed: this.elapsed,
      researched: Array.from(this.researched),
      unlockedBlueprints: Array.from(this.unlockedBlueprints),
      tiles: Array.from(this.tiles.values()).map((t) => ({
        ...t,
        edgeWalls: cloneEdgeWalls(t),
        stationLoot: [...t.stationLoot],
        chestSlots: t.chestSlots.map((s) => (s ? { ...s } : null)),
        cookInputs: [...t.cookInputs],
        crop: t.crop ? { ...t.crop } : null,
      })),
      blueprints: Array.from(this.blueprints.values()).map((bp) => ({
        ...bp,
        required: { ...bp.required },
        contributed: { ...bp.contributed },
      })),
      nav: { ...this.nav },
      clock: { ...this.clock },
      trading: { ...this.trading },
      story: {
        currentChapter: this.story.currentChapter,
        discoveredCodes: [...this.story.discoveredCodes],
        completedIslands: [...this.story.completedIslands],
        unlockedChars: [...this.story.unlockedChars],
        collectedNotes: [...this.story.collectedNotes],
        victoryAchieved: this.story.victoryAchieved,
      },
      animals: this.animals.map((a) => ({ ...a })),
      visitedIslands: this.islands.filter((i) => i.visited).map((i) => i.id),
      completedIslands: [...this.story.completedIslands],
      islandStates,
      playerInventories,
      stats: {
        elapsed: this.elapsed,
        maxTiles: this.maxTiles,
        totalCaught: this.totalCaught,
        sharksKilled: this.sharksKilled,
        enemiesKilled: this.enemiesKilled,
        islandsVisited: this.islands.filter((i) => i.visited).length,
        distanceSailed: Math.round(this.distanceSailed),
      },
    };
  }

  loadSave(data: SaveFilePayload): boolean {
    if (!validateSavePayload(data)) return false;
    this.seed = data.seed;
    this.difficulty = data.difficulty || 'normal';
    this.phase = data.phase === 'gameover' ? 'playing' : data.phase;
    this.elapsed = data.elapsed || 0;
    this.researched = new Set(data.researched || []);
    this.unlockedBlueprints = new Set(data.unlockedBlueprints || []);
    this.tiles.clear();
    this.tilesVersion += 1;
    for (const t of data.tiles) {
      const tile: TileState = {
        ...t,
        floor: t.floor || 0,
        shape: t.shape || 'square',
        shapeRotation:
          typeof t.shapeRotation === 'number' && Number.isFinite(t.shapeRotation)
            ? normalizeBuildRotation(t.shapeRotation)
            : 0,
        armored: Boolean(t.armored),
        edgeWalls: cloneEdgeWalls(t),
        stationLoot: [...(t.stationLoot || [])],
        chestSlots: (t.chestSlots || []).map((s) => (s ? { ...s } : null)),
        cookInputs: [...(t.cookInputs || [])],
        crop: t.crop ? { ...t.crop } : null,
      };
      migrateLegacyWall(tile);
      this.tiles.set(tileKey(tile.gx, tile.gz, tile.floor || 0), tile);
    }
    // Sanitize legacy saves: remove orphan/unsupported 2F slabs (no 1F below or no
    // direct pillar/wall/stairs support beneath). Adjacent slabs alone are not support.
    for (const [key, tile] of Array.from(this.tiles.entries())) {
      if (
        tile.floor === 1 &&
        (!hasFoundationBelow(this.tiles, tile.gx, tile.gz) ||
          !hasElevatedSupport(this.tiles, tile.gx, tile.gz))
      ) {
        this.tiles.delete(key);
      }
    }
    this.blueprints.clear();
    let maxBpSeq = 0;
    for (const bp of data.blueprints || []) {
      if (!bp || bp.status !== 'active' || !isBlueprintPlaceableMode(bp.itemId)) continue;
      if (
        bp.floor === 1 &&
        (!this.tiles.has(tileKey(bp.gridX, bp.gridY, 0)) ||
          !hasElevatedSupport(this.tiles, bp.gridX, bp.gridY))
      ) {
        continue;
      }
      const sanitizedReq: ResourceCost = {};
      const sanitizedCont: ResourceCost = {};
      for (const [k, v] of Object.entries(bp.required || {}) as Array<[ItemId, number]>) {
        const need = Math.max(0, Math.floor(v || 0));
        if (need <= 0) continue;
        sanitizedReq[k] = need;
        const got = Math.min(need, Math.max(0, Math.floor(bp.contributed?.[k] ?? 0)));
        if (got > 0) sanitizedCont[k] = got;
      }
      const idNum = Number(String(bp.blueprintId || '').replace(/[^0-9]/g, ''));
      if (Number.isFinite(idNum) && idNum > maxBpSeq) maxBpSeq = idNum;
      this.blueprints.set(bp.blueprintId, {
        blueprintId: bp.blueprintId,
        itemId: bp.itemId,
        gridX: bp.gridX,
        gridY: bp.gridY,
        floor: bp.floor === 1 ? 1 : 0,
        rotation: normalizeBuildRotation(bp.rotation ?? 0),
        required: sanitizedReq,
        contributed: sanitizedCont,
        status: 'active',
        createdBy: bp.createdBy || '',
        createdAt: Number(bp.createdAt) || 0,
      });
    }
    this.nextBlueprintSeq = maxBpSeq + 1;
    this.nav = {
      ...data.nav,
      raftX: Number.isFinite(data.nav?.raftX) ? data.nav.raftX : 0,
      raftZ: Number.isFinite(data.nav?.raftZ) ? data.nav.raftZ : 0,
      raftHeading: Number.isFinite(data.nav?.raftHeading) ? data.nav.raftHeading : 0,
      raftVx: Number.isFinite(data.nav?.raftVx) ? data.nav.raftVx : 0,
      raftVz: Number.isFinite(data.nav?.raftVz) ? data.nav.raftVz : 0,
      raftSpeed: Number.isFinite(data.nav?.raftSpeed) ? data.nav.raftSpeed : 0,
      windAngle: Number.isFinite(data.nav?.windAngle) ? data.nav.windAngle : -Math.PI / 2,
      windSpeed: Number.isFinite(data.nav?.windSpeed) && data.nav.windSpeed > 0 ? data.nav.windSpeed : 1.8,
    };
    this.gameoverReason = '';
    this.wipeRespawnTimer = 0;
    this.clock = { ...data.clock };
    this.trading = { ...(data.trading || { reputation: 0, tier: 1 }) };
    this.story = {
      ...createInitialStoryState(),
      ...data.story,
    };
    this.animals = (data.animals || []).map((a) => ({ ...a }));
    this.islands = createStoryIslands();
    this.generatedChunks.clear();
    this.ensureNearbyChunks(true);

    const islandStateMap = new Map(
      (data.islandStates || []).map((st) => [st.id, st])
    );
    for (const isl of this.islands) {
      if (data.visitedIslands?.includes(isl.id)) isl.visited = true;
      if (isl.storyId && data.completedIslands?.includes(isl.storyId)) isl.completed = true;
      const savedIsl = islandStateMap.get(isl.id);
      if (savedIsl) {
        isl.visited = savedIsl.visited || isl.visited;
        isl.completed = savedIsl.completed || isl.completed;
        isl.puzzleProgress = Math.max(isl.puzzleProgress, savedIsl.puzzleProgress || 0);
        if (typeof savedIsl.sinkProgress === 'number') {
          isl.sinkProgress = savedIsl.sinkProgress;
        }
        if (savedIsl.crateSlots) {
          for (const node of isl.nodes) {
            if (node.kind !== 'crate') continue;
            const savedSlots = savedIsl.crateSlots[String(node.id)];
            if (Array.isArray(savedSlots)) {
              node.containerSlots = savedSlots.map((slot) => (slot ? { ...slot } : null));
            }
          }
        }
        if (Array.isArray(savedIsl.harvestedNodeIds) && savedIsl.harvestedNodeIds.length > 0) {
          const hSet = new Set(savedIsl.harvestedNodeIds);
          for (const node of isl.nodes) {
            if (hSet.has(node.id)) {
              node.harvested = true;
              node.hp = 0;
            }
          }
        }
        for (const node of isl.nodes) {
          if (node.kind !== 'crate') continue;
          if (node.harvested) {
            node.containerSlots = [];
            continue;
          }
          if (!Array.isArray(node.containerSlots)) node.containerSlots = createSupplyCrateSlots();
          if (node.containerSlots.length > 0 && node.containerSlots.every((slot) => slot === null)) {
            node.harvested = true;
            node.hp = 0;
            node.containerSlots = [];
          }
        }
      }
    }

    this.maxTiles = Math.max(data.stats?.maxTiles ?? 0, this.tiles.size);
    this.totalCaught = data.stats?.totalCaught ?? 0;
    this.sharksKilled = data.stats?.sharksKilled ?? 0;
    this.enemiesKilled = data.stats?.enemiesKilled ?? 0;
    this.distanceSailed = data.stats?.distanceSailed ?? 0;

    // Restore player inventories if matching by name (fallback for legacy saveData payloads)
    for (const p of this.players.values()) {
      const saved = data.playerInventories?.[p.name];
      if (!saved) continue;
      p.inventory = saved.inventory.map((s) => (s ? { ...s } : null));
      p.equipment = { ...saved.equipment };
      p.hp = saved.hp;
      p.hunger = saved.hunger;
      p.bonusHunger = saved.bonusHunger || 0;
      p.thirst = saved.thirst;
      p.bonusThirst = saved.bonusThirst || 0;
    }

    // Re-hydrate floating debris & player hook pools so loaded saves never freeze debris
    let maxDebId = 0;
    const flow = this.computeDebrisFlowLocal();
    const cleanedDebris: DebrisItem[] = [];
    const loadNow = this.time;
    for (const d of this.debris) {
      if (!d || typeof d.id !== 'number' || !Number.isFinite(d.x) || !Number.isFinite(d.z)) continue;
      // Dropped items all share a strict 180s lifetime; purge already-expired ones on load.
      if (typeof d.expireAt === 'number' && Number.isFinite(d.expireAt) && d.expireAt <= loadNow) continue;
      if (d.id > maxDebId) maxDebId = d.id;
      const isCustomDrop = d.itemId !== undefined;
      const grounded = Boolean(d.grounded) || isCustomDrop && (d.vx === 0 && d.vz === 0 && d.itemId !== undefined && d.floor !== undefined);
      let lx = d.x;
      let lz = d.z;
      if (d.worldLocked && Number.isFinite(d.worldX) && Number.isFinite(d.worldZ)) {
        const loc = oceanWorldToLocal(d.worldX as number, d.worldZ as number, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
        lx = loc.lx;
        lz = loc.lz;
      }
      cleanedDebris.push({
        ...d,
        x: lx,
        z: lz,
        vx: !grounded && Number.isFinite(d.vx) && Math.hypot(d.vx, d.vz) > 0.05 ? d.vx : grounded ? 0 : flow.fx,
        vz: !grounded && Number.isFinite(d.vz) && Math.hypot(d.vx, d.vz) > 0.05 ? d.vz : grounded ? 0 : flow.fz,
        rot: Number.isFinite(d.rot) ? d.rot : 0,
        swayPhase: Number.isFinite(d.swayPhase) ? d.swayPhase : 0,
        scale: Number.isFinite(d.scale) && d.scale > 0.1 ? d.scale : 1,
        hookedBy: null,
        spawnBounce: 0,
        strandedTime: 0,
      });
    }
    this.dropCooldowns.clear();
    this.campfireHealCooldowns.clear();
    this.debris = cleanedDebris;
    this.nextDebrisId = Math.max(this.nextDebrisId, maxDebId + 1);
    this.debrisSpawnTimer = 0;
    this.nextSpawnInterval = randRange(
      ECONOMY_CONFIG.SPAWN_INTERVAL_MIN,
      ECONOMY_CONFIG.SPAWN_INTERVAL_MAX
    );
    if (this.debris.length === 0) {
      this.seedDebris();
    }
    for (const p of this.players.values()) {
      p.hook = this.createIdleHook(p.x, p.z, p.hook.castId ?? 0);
      p.pendingHookCast = false;
    }
    this.invalidateDeltaCache();
    console.info(
      `[SaveHydrate] room=${this.roomCode} phase=${this.phase} debris=${this.debris.length} nextDebrisId=${this.nextDebrisId} wind=(${this.nav.windAngle.toFixed(2)}, ${this.nav.windSpeed.toFixed(2)})`
    );
    return true;
  }

  // -------------------------------------------------------------------------
  // Action Handler
  // -------------------------------------------------------------------------
  handleAction(id: string, msg: ClientActionMessage): void {
    const p = this.players.get(id);
    if (!p) return;

    if (msg.action === 'setDifficulty' && msg.difficulty) {
      this.setDifficulty(msg.difficulty);
      return;
    }
    if (msg.action === 'loadSave' && msg.saveData) {
      this.loadSave(msg.saveData);
      return;
    }
    if (msg.action === 'selectHotbar' && msg.slotIndex !== undefined) {
      p.selectedHotbar = clamp(Math.floor(msg.slotIndex), 0, CONTAINER_CONFIG.HOTBAR_SLOTS - 1);
      p.input.selectedHotbar = p.selectedHotbar;
      p.buildMode = 'none';
      p.input.buildMode = 'none';
      return;
    }
    if (msg.action === 'setBuildMode' && msg.buildMode) {
      p.buildMode = msg.buildMode;
      p.input.buildMode = msg.buildMode;
      if (msg.buildMode !== 'none') {
        p.pendingHookCast = false;
        if (p.hook.phase !== 'idle') {
          this.releaseHookItems(p);
          p.hook.phase = 'idle';
          p.hook.charge = 0;
        }
      }
      return;
    }
    if (msg.action === 'setPaint' && msg.paintItem) {
      p.selectedPaint = msg.paintItem;
      return;
    }
    if (msg.action === 'closeChest') {
      p.openChestKey = null;
      return;
    }
    if (msg.action === 'closePanel') {
      p.openPanel = 'none';
      p.openStationKey = null;
      return;
    }
    if (msg.action === 'openPanel' && msg.panel) {
      p.openPanel = msg.panel;
      p.openStationKey = msg.stationKey ?? null;
      return;
    }
    if (msg.action === 'openChest' && msg.chestKey) {
      if (this.isChestKeyUsable(msg.chestKey)) {
        const crateRef = parseCrateChestKey(msg.chestKey);
        if (crateRef) {
          const found = this.findSupplyCrateNode(crateRef.islandId, crateRef.nodeId);
          if (!found) return;
          const { lx, lz } = oceanWorldToLocal(
            found.isl.wx,
            found.isl.wz,
            this.nav.raftX,
            this.nav.raftZ,
            this.nav.raftHeading
          );
          if (Math.hypot(lx + found.node.localX - p.x, lz + found.node.localZ - p.z) > 4.5) return;
        } else {
          const tile = this.tiles.get(msg.chestKey);
          if (!tile || tile.floor !== p.floor) return;
        }
        p.openChestKey = msg.chestKey;
        p.openPanel = 'none';
        p.openStationKey = null;
      }
      return;
    }
    if (msg.action === 'giveUpRevive' && p.downed) {
      const res = resolveGiveUpRespawn(p, this.difficulty);
      if (!res.ok) {
        this.emitDenied(p, res.reason);
      } else {
        this.emitEvent({
          kind: 'playerRevive',
          x: p.x,
          z: p.z,
          text: res.keptInventory ? '已复活（保留物品）' : '已复活（背包清空）',
          color: '#d4ab6a',
          playerId: p.id,
        });
      }
      return;
    }

    if (this.phase !== 'playing' || p.downed) return;

    if (msg.action === 'dropItem') {
      this.handleDropItem(p, msg);
      return;
    }

    if (msg.action === 'toggleDive') {
      // Debounce + mutual exclusion: only toggle when in water and outside 180ms cooldown
      if (this.time < p.diveToggleLockUntil) return;
      if (p.inWater) {
        p.diveToggleLockUntil = this.time + 0.18;
        p.diving = !p.diving;
        this.emitEvent({
          kind: p.diving ? 'dive' : 'surface',
          x: p.x,
          z: p.z,
          text: p.diving ? '下潜' : '浮出水面',
          color: '#8bc4d4',
          playerId: p.id,
        });
      } else {
        // Honest non-blocking guidance (no screen-shake error, no nonexistent "jump" wording!)
        p.diveToggleLockUntil = this.time + 0.65;
        this.emitEvent({
          kind: 'dive',
          x: p.x,
          z: p.z,
          text: '走到木筏或岸边入水后再按 Shift 下潜',
          color: '#a8cad4',
          playerId: p.id,
        });
      }
      return;
    }

    if (msg.action === 'toggleFloor') {
      this.tryTogglePlayerFloor(p, 1.85);
      return;
    }

    if (msg.action === 'setSailAngle' && msg.stationKey && msg.angle !== undefined) {
      const tile = this.tiles.get(msg.stationKey);
      if (tile && tile.station === 'sail') {
        tile.stationRotation = msg.angle;
        tile.stationToggle = true;
      }
      return;
    }

    if (msg.action === 'foldSail') {
      let target: TileState | undefined;
      if (msg.stationKey) {
        const candidate = this.tiles.get(msg.stationKey);
        if (candidate && candidate.station === 'sail') {
          const wc = tileToWorld(candidate.gx, candidate.gz);
          if (Math.hypot(wc.x - p.x, wc.z - p.z) <= 3.0) target = candidate;
        }
      } else {
        let bestD = Infinity;
        for (const t of this.tiles.values()) {
          if (t.station !== 'sail' || !t.stationToggle) continue;
          const wc = tileToWorld(t.gx, t.gz);
          const d = Math.hypot(wc.x - p.x, wc.z - p.z);
          if (d <= 3.0 && d < bestD) {
            bestD = d;
            target = t;
          }
        }
      }
      if (target) {
        target.stationToggle = false;
        this.emitEvent({
          kind: 'splash',
          x: p.x,
          z: p.z,
          text: '船帆已收起（顺风推力暂停）',
          color: '#c9b889',
          playerId: p.id,
        });
      }
      return;
    }

    if (msg.action === 'setEngineState') {
      if (msg.engineDir !== undefined) this.nav.engineDirection = msg.engineDir;
      if (msg.engineLock !== undefined) this.nav.engineLocked = msg.engineLock;
      if (msg.engineOn !== undefined) {
        for (const t of this.tiles.values()) {
          if (t.station === 'engine') t.stationToggle = msg.engineOn;
          if (t.station === 'anchorAdv' && msg.engineOn) t.stationToggle = false;
        }
        this.emitEvent({
          kind: 'engineToggle',
          x: p.x,
          z: p.z,
          text: msg.engineOn ? '引擎启动' : '引擎关闭',
          color: '#d4b56a',
          playerId: p.id,
        });
      }
      return;
    }

    if (msg.action === 'setReceiverCode' && msg.code) {
      const clean = msg.code.replace(/[^0-9]/g, '').slice(0, 4);
      if (clean.length === 4) {
        this.nav.targetFrequency = clean;
        this.emitEvent({
          kind: 'radarPing',
          x: p.x,
          z: p.z,
          text: `雷达锁定频率 ${clean}`,
          color: '#7dbbd4',
          playerId: p.id,
        });
      }
      return;
    }

    if (msg.action === 'setSignText' && msg.stationKey && typeof msg.text === 'string') {
      if (msg.stationKey.startsWith('animal:')) {
        const animId = Number(msg.stationKey.slice('animal:'.length));
        const animal = this.animals.find((a) => a.id === animId);
        if (animal) {
          const clean = msg.text.trim().slice(0, 12);
          if (clean && countItemInSlots(p.inventory, 'nameTag') > 0) {
            consumeFromSlots(p.inventory, { nameTag: 1 });
            animal.name = clean;
            this.emitEvent({
              kind: 'pickup',
              x: animal.x,
              z: animal.z,
              text: `已命名为「${clean}」`,
              color: '#f0cf7d',
              playerId: p.id,
            });
          } else if (clean) {
            this.emitDenied(p, '缺少名牌');
          }
        }
        return;
      }
      const tile = this.tiles.get(msg.stationKey);
      if (tile && tile.station === 'sign') {
        tile.stationLabel = msg.text.slice(0, 18);
      }
      return;
    }

    if (msg.action === 'dropCarrierOnBed') {
      this.tryDropCarriedPlayerOnBed(p);
      return;
    }

    if (msg.action === 'skipNight') {
      this.skipNightIfAllowed(p);
      return;
    }

    if (msg.action === 'tradeBuy' && msg.tradeItemId) {
      const res = executeTradeBuy(this.trading, p.inventory, msg.tradeItemId);
      if (!res.ok) this.emitDenied(p, res.reason);
      else
        this.emitEvent({
          kind: 'trade',
          x: p.x,
          z: p.z,
          text: `兑换 ${ITEMS[msg.tradeItemId].name} ×${res.qty}`,
          color: '#d4ab4e',
          playerId: p.id,
        });
      return;
    }

    if (msg.action === 'tradeSell' && msg.tradeItemId) {
      const res = executeTradeSell(this.trading, p.inventory, msg.tradeItemId, msg.tradeQty ?? 1);
      if (!res.ok) this.emitDenied(p, res.reason);
      else
        this.emitEvent({
          kind: 'trade',
          x: p.x,
          z: p.z,
          text: `售出 +${res.coinsEarned} 贸易币 (声望 ${this.trading.reputation})`,
          color: '#d4ab4e',
          playerId: p.id,
        });
      return;
    }

    if (msg.action === 'invMove' && msg.from && msg.to && msg.fromIndex !== undefined && msg.toIndex !== undefined) {
      this.atomicInvMove(p, msg.from, msg.fromIndex, msg.to, msg.toIndex);
      this.finalizeEmptiedSupplyCrates(p);
      return;
    }
    if (msg.action === 'invSplit' && msg.from && msg.fromIndex !== undefined) {
      this.atomicInvSplit(p, msg.from, msg.fromIndex);
      this.finalizeEmptiedSupplyCrates(p);
      return;
    }
    if (msg.action === 'invQuickTransfer' && msg.from && msg.fromIndex !== undefined) {
      this.atomicInvQuickTransfer(p, msg.from, msg.fromIndex);
      this.finalizeEmptiedSupplyCrates(p);
      return;
    }
    if (msg.action === 'equipItem' && msg.slotIndex !== undefined) {
      this.tryEquipFromSlot(p, msg.slotIndex);
      return;
    }
    if (msg.action === 'unequipItem' && msg.equipSlot) {
      this.tryUnequip(p, msg.equipSlot);
      return;
    }

    if (msg.action === 'craft' && msg.recipeId) {
      this.tryCraft(p, msg.recipeId);
      return;
    }
    if (msg.action === 'research' && msg.researchItem) {
      this.tryResearch(p, msg.researchItem);
      return;
    }
    if (msg.action === 'selectSmelterRecipe' && msg.gx !== undefined && msg.gz !== undefined && msg.recipeId) {
      const tile = this.tiles.get(tileKey(msg.gx, msg.gz, msg.floor ?? p.floor));
      if (tile && (tile.station === 'smelter' || tile.station === 'electricSmelter')) {
        this.tryStartSmelter(p, tile, msg.recipeId as SmelterRecipeId);
      }
      return;
    }
    if (msg.action === 'selectCookingRecipe' && msg.stationKey && msg.recipeId) {
      const tile = this.tiles.get(msg.stationKey);
      if (tile && (tile.station === 'cookingPot' || tile.station === 'juicer')) {
        this.tryStartCooking(p, tile, msg.recipeId as CookingRecipeId);
      }
      return;
    }
    if (msg.action === 'cancelHook') {
      p.pendingHookCast = false;
      if (p.hook.phase !== 'idle') {
        this.releaseHookItems(p);
        p.hook.phase = 'idle';
        p.hook.charge = 0;
        p.hook.x = p.x;
        p.hook.z = p.z;
      }
      if (p.fishing.active) {
        p.fishing.active = false;
        p.fishing.phase = 'none';
      }
      return;
    }
    if (msg.action === 'eatFood') {
      this.tryEatHeldOrAnyFood(p);
      return;
    }
    if (msg.action === 'build' && msg.gx !== undefined && msg.gz !== undefined) {
      this.tryBuildOrRepair(p, msg.gx, msg.gz, msg.buildMode || p.buildMode, msg.floor ?? p.floor, msg.rotation ?? 0, false);
      return;
    }
    if (msg.action === 'placeBlueprint' && msg.gx !== undefined && msg.gz !== undefined) {
      this.tryBuildOrRepair(p, msg.gx, msg.gz, msg.buildMode || p.buildMode, msg.floor ?? p.floor, msg.rotation ?? 0, true);
      return;
    }
    if (msg.action === 'contributeBlueprint') {
      const bp = msg.blueprintId
        ? this.blueprints.get(msg.blueprintId)
        : msg.gx !== undefined && msg.gz !== undefined
          ? this.findActiveBlueprintAt(msg.gx, msg.gz, msg.floor ?? p.floor)
          : this.findNearestActiveBlueprint(p.x, p.z, 3.2, p.floor);
      if (!bp) {
        this.emitDenied(p, '附近没有可填充材料的蓝图');
        return;
      }
      this.tryContributeBlueprint(p, bp, msg.contributeMode ?? 'all');
      return;
    }
    if (msg.action === 'cancelBlueprint') {
      const bp = msg.blueprintId
        ? this.blueprints.get(msg.blueprintId)
        : msg.gx !== undefined && msg.gz !== undefined
          ? this.findActiveBlueprintAt(msg.gx, msg.gz, msg.floor ?? p.floor)
          : this.findNearestActiveBlueprint(p.x, p.z, 3.4, p.floor);
      if (!bp) {
        this.emitDenied(p, '未找到可取消的蓝图');
        return;
      }
      this.tryCancelBlueprint(p, bp);
      return;
    }
    if (msg.action === 'demolish' && msg.gx !== undefined && msg.gz !== undefined) {
      const edge =
        msg.edge !== undefined ? (((Math.floor(msg.edge) % 4) + 4) % 4) as WallEdge : undefined;
      this.tryDemolish(p, msg.gx, msg.gz, msg.floor ?? p.floor, edge);
      return;
    }
    if (msg.action === 'harvestNode' && msg.islandId && msg.nodeId !== undefined) {
      this.tryHarvestIslandNode(p, msg.islandId, msg.nodeId);
      return;
    }
    if (msg.action === 'interact') {
      this.tryInteract(p);
      return;
    }
    if (msg.action === 'fishReel') {
      this.tryReelFishingRod(p);
      return;
    }
    if (msg.action === 'primary') {
      const aimX = msg.aimX ?? p.input.aimX;
      const aimZ = msg.aimZ ?? p.input.aimZ;
      if (p.buildMode === 'demolish') {
        const { gx, gz } = worldToTile(aimX, aimZ);
        const targetTile = this.tiles.get(tileKey(gx, gz, p.floor));
        const edge = targetTile ? findWallEdgeNearPoint(targetTile, aimX, aimZ) : null;
        this.tryDemolish(p, gx, gz, p.floor, edge ?? undefined);
        return;
      }
      if (p.buildMode !== 'none') {
        const { gx, gz } = worldToTile(aimX, aimZ);
        this.tryBuildOrRepair(p, gx, gz, p.buildMode, p.floor);
        return;
      }

      const held = this.getHeldItem(p);
      if (!held) return;

      if (held.itemId === 'paddle') {
        applyPaddleImpulse(this.nav, aimX - p.x, aimZ - p.z);
        this.damageToolInSlot(p, p.selectedHotbar, 1);
        this.emitEvent({ kind: 'splash', x: p.x, z: p.z, text: '划桨推进!', color: '#8ab8c4', playerId: p.id });
        return;
      }
      if (held.itemId === 'sharkBait') {
        this.sharkBaits.push({
          id: this.nextBaitId++,
          x: aimX,
          z: aimZ,
          ttl: SURVIVAL_CONFIG.SHARK_BAIT_DURATION,
        });
        this.consumeOneFromSlot(p, p.selectedHotbar);
        this.emitEvent({ kind: 'splash', x: aimX, z: aimZ, text: '投入鲨鱼饵 (60s)', color: '#d48e6a', playerId: p.id });
        return;
      }
      if (held.itemId === 'fishingRodWood' || held.itemId === 'fishingRodMetal') {
        if (p.diving) {
          this.emitDenied(p, '水下无法垂钓，请先上浮至水面或甲板');
          return;
        }
        if (!p.fishing.active) {
          const bait = countItemInSlots(p.inventory, 'baitRareT3') > 0 ? 'baitRareT3'
            : countItemInSlots(p.inventory, 'baitRareT2') > 0 ? 'baitRareT2'
            : countItemInSlots(p.inventory, 'baitRareT1') > 0 ? 'baitRareT1'
            : countItemInSlots(p.inventory, 'baitAdvanced') > 0 ? 'baitAdvanced'
            : countItemInSlots(p.inventory, 'baitBasic') > 0 ? 'baitBasic' : null;
          if (bait) consumeFromSlots(p.inventory, { [bait]: 1 });
          const speed = held.itemId === 'fishingRodMetal' ? 0.72 : 1.0;
          p.fishing = {
            active: true,
            phase: 'waiting',
            bobberX: aimX,
            bobberZ: aimZ,
            timer: randRange(3.2, 6.2) * speed,
            biteWindow: 0,
            baitId: bait,
          };
          this.emitEvent({ kind: 'fishCast', x: aimX, z: aimZ, playerId: p.id });
        } else {
          this.tryReelFishingRod(p);
        }
        return;
      }
      if (held.itemId === 'bowWood' || held.itemId === 'bowTitanium') {
        if (p.diving) {
          this.emitDenied(p, '水下无法拉弓射箭！');
          return;
        }
        this.tryShootBow(p, aimX, aimZ, held.itemId);
        return;
      }
      if (held.itemId === 'torch') {
        if (p.diving) {
          this.emitDenied(p, '水下无法点燃火把！');
        }
        return;
      }
      if (held.itemId === 'netLauncher') {
        if (p.diving) {
          this.emitDenied(p, '水下无法发射网枪！');
          return;
        }
        if (countItemInSlots(p.inventory, 'netCanister') <= 0) {
          this.emitDenied(p, '缺少网弹！');
          return;
        }
        consumeFromSlots(p.inventory, { netCanister: 1 });
        const dx = aimX - p.x;
        const dz = aimZ - p.z;
        const len = Math.hypot(dx, dz) || 1;
        this.projectiles.push({
          id: this.nextProjId++,
          kind: 'netCanister',
          ownerId: p.id,
          x: p.x,
          y: 1.0,
          z: p.z,
          vx: (dx / len) * 16,
          vy: 2.8,
          vz: (dz / len) * 16,
          damage: 0,
          ttl: 1.6,
        });
        this.damageToolInSlot(p, p.selectedHotbar, 1);
        this.emitEvent({ kind: 'bowShoot', x: p.x, z: p.z, text: '发射网弹!', playerId: p.id });
        return;
      }
      if (held.itemId === 'firework') {
        if (p.diving) {
          this.emitDenied(p, '水下无法燃放烟花！');
          return;
        }
        this.consumeOneFromSlot(p, p.selectedHotbar);
        this.projectiles.push({
          id: this.nextProjId++,
          kind: 'firework',
          ownerId: p.id,
          x: p.x,
          y: 1.0,
          z: p.z,
          vx: (aimX - p.x) * 0.4,
          vy: 14,
          vz: (aimZ - p.z) * 0.4,
          damage: 0,
          ttl: 1.4,
        });
        this.emitEvent({ kind: 'firework', x: p.x, z: p.z, playerId: p.id });
        return;
      }
      // Toss redBerry to distract Mama Bear on Balboa Island!
      if (held.itemId === 'redBerry') {
        const mama = this.enemies.find(
          (e) =>
            e.kind === 'mamaBear' &&
            e.phase !== 'dead' &&
            Math.hypot(e.x - p.x, e.z - p.z) <= 12
        );
        if (mama) {
          this.consumeOneFromSlot(p, p.selectedHotbar);
          mama.phase = 'distracted';
          mama.timer = 16;
          this.emitEvent({
            kind: 'pickup',
            x: mama.x,
            z: mama.z,
            text: '向母熊投放红莓 · 母熊进入进食状态 (16s)',
            color: '#a3d17d',
            playerId: p.id,
          });
          return;
        }
      }
      if (
        held.itemId === 'cupEmpty' ||
        held.itemId === 'bottleEmpty' ||
        held.itemId === 'canteenEmpty'
      ) {
        if (this.isNearOceanEdge(p)) {
          const salt = getFilledContainer(held.itemId, 'salt');
          if (salt) {
            p.inventory[p.selectedHotbar] = { itemId: salt, qty: 1 };
            this.emitEvent({
              kind: 'splash',
              x: p.x,
              z: p.z,
              text: `装满${ITEMS[salt].name}`,
              color: '#70a4b8',
              playerId: p.id,
            });
          }
        } else {
          this.emitDenied(p, '请走到木筏边缘或海中汲取海水');
        }
        return;
      }
      if (
        held.itemId === 'axeStone' ||
        held.itemId === 'axeMetal' ||
        held.itemId === 'axeTitanium' ||
        held.itemId === 'shovel' ||
        held.itemId === 'sweepNet'
      ) {
        this.tryToolHarvestNearbyNode(p, aimX, aimZ);
        return;
      }
      if (this.getHeldSpearId(p)) {
        if (held.itemId === 'machete' && this.tryToolHarvestNearbyNode(p, aimX, aimZ, true)) {
          return;
        }
        this.trySpearAttack(p, aimX, aimZ);
        return;
      }
      // Underwater hook mining on submerged seabed nodes
      if (p.diving && this.getHeldHookId(p)) {
        this.tryDiveHookHarvest(p);
        return;
      }
      // Crack open dug-up Treasure Safe (保险箱)
      if (held.itemId === 'treasureSafe') {
        if (!canFitAllItems(p.inventory, TREASURE_SAFE_LOOT)) {
          this.emitInvFull(p);
          return;
        }
        this.consumeOneFromSlot(p, p.selectedHotbar);
        for (const [itemId, qty] of TREASURE_SAFE_LOOT) {
          insertIntoSlots(p.inventory, itemId, qty);
        }
        this.emitEvent({
          kind: 'pickup',
          x: p.x,
          z: p.z,
          text: `撬开保险箱! ${TREASURE_SAFE_LOOT.map(([id, q]) => `${ITEMS[id].name}+${q}`).join(' ')}`,
          color: '#f0cf6e',
          playerId: p.id,
        });
        return;
      }
      if (
        held.itemId === 'cookedMeat' ||
        held.itemId === 'rawMeat' ||
        ITEMS[held.itemId].category === 'dish' ||
        ITEMS[held.itemId].category === 'drink' ||
        ITEMS[held.itemId].category === 'food' ||
        held.itemId === 'cupFresh' ||
        held.itemId === 'bottleFresh' ||
        held.itemId === 'canteenFresh'
      ) {
        this.eatFromSlot(p, p.selectedHotbar);
        return;
      }
      // Note: reeling hook acceleration is driven smoothly by `hookHeld` (fastReelSpeed)
      // instead of a raw 1.65m server-only teleport snap that caused visual rubberbanding.
    }
  }

  private getHeldItem(p: InternalPlayer): ContainerSlot {
    return p.inventory[p.selectedHotbar] ?? null;
  }

  private getHeldHookId(p: InternalPlayer): 'hookPlastic' | 'hookScrap' | 'hookTitanium' | null {
    const item = this.getHeldItem(p);
    if (item && (item.itemId === 'hookPlastic' || item.itemId === 'hookScrap' || item.itemId === 'hookTitanium')) {
      return item.itemId;
    }
    return null;
  }

  private getHeldSpearId(p: InternalPlayer): 'spearWood' | 'spearMetal' | 'spearTitanium' | 'machete' | null {
    const item = this.getHeldItem(p);
    if (
      item &&
      (item.itemId === 'spearWood' ||
        item.itemId === 'spearMetal' ||
        item.itemId === 'spearTitanium' ||
        item.itemId === 'machete')
    ) {
      return item.itemId;
    }
    return null;
  }

  private consumeOneFromSlot(p: InternalPlayer, slotIdx: number): void {
    const s = p.inventory[slotIdx];
    if (!s) return;
    s.qty -= 1;
    if (s.qty <= 0) p.inventory[slotIdx] = null;
  }

  private isFreeBuildEnabled(): boolean {
    return DIFFICULTY_CONFIGS[this.difficulty].freeBuild || Boolean(this.debugFlags.freeBuild);
  }

  private damageToolInSlot(p: InternalPlayer, slotIdx: number, amount = 1): void {
    if (this.isFreeBuildEnabled()) return;
    const slot = p.inventory[slotIdx];
    if (!slot || slot.durability === undefined) return;
    slot.durability -= amount;
    if (slot.durability <= 0) {
      const brokenName = ITEMS[slot.itemId].name;
      p.inventory[slotIdx] = null;
      this.emitEvent({
        kind: 'toolBreak',
        x: p.x,
        z: p.z,
        text: `${brokenName}碎裂!`,
        color: '#e06c5c',
        playerId: p.id,
      });
    }
  }

  private tryEquipFromSlot(p: InternalPlayer, slotIndex: number): void {
    const item = p.inventory[slotIndex];
    if (!item) return;
    const eqSlot = ITEMS[item.itemId].equipSlot;
    if (!eqSlot) return;
    const prev = p.equipment[eqSlot];
    p.equipment[eqSlot] = item;
    p.inventory[slotIndex] = prev;
    // Grow/adjust backpack slots safely
    const maxSlots = getPlayerMaxSlots(p.equipment);
    while (p.inventory.length < maxSlots) p.inventory.push(null);
    p.maxOxygen = getPlayerMaxOxygen(p.equipment);
  }

  private tryUnequip(p: InternalPlayer, eqSlot: EquipSlot): void {
    const cur = p.equipment[eqSlot];
    if (!cur) return;
    // Check if unequipping a backpack would overflow occupied extra slots
    const simulatedEq = { ...p.equipment, [eqSlot]: null };
    const nextMax = getPlayerMaxSlots(simulatedEq);
    // Count free slots inside [0..nextMax-1]
    const extraItems: number[] = [];
    for (let i = nextMax; i < p.inventory.length; i++) {
      if (p.inventory[i] !== null) extraItems.push(i);
    }
    const freeBaseSlots: number[] = [];
    for (let i = 0; i < nextMax; i++) {
      if (p.inventory[i] === null) freeBaseSlots.push(i);
    }
    if (freeBaseSlots.length < extraItems.length + 1) {
      this.emitDenied(p, '背包已满，请先清空扩展格再卸下装备');
      return;
    }
    // Relocate any items in extra slots back into base slots
    for (const srcIdx of extraItems) {
      const dstIdx = freeBaseSlots.shift()!;
      p.inventory[dstIdx] = p.inventory[srcIdx];
      p.inventory[srcIdx] = null;
    }
    const putIdx = freeBaseSlots.shift()!;
    p.inventory[putIdx] = cur;
    p.equipment[eqSlot] = null;
    p.inventory.length = nextMax;
    p.maxOxygen = getPlayerMaxOxygen(p.equipment);
  }

  private emitInvFull(p: InternalPlayer): void {
    this.emitEvent({
      kind: 'invFull',
      x: p.x,
      z: p.z,
      text: '背包已满!',
      color: '#e0895c',
      playerId: p.id,
    });
  }

  private ensureSupplyCrateSlots(node: WorldNode): ContainerSlot[] {
    if (node.harvested) return [];
    if (!Array.isArray(node.containerSlots)) {
      node.containerSlots = createSupplyCrateSlots();
    }
    return node.containerSlots;
  }

  private findSupplyCrateNode(
    islandId: string,
    nodeId: number
  ): { isl: IslandEntity; node: WorldNode } | null {
    const isl = this.islands.find((i) => i.id === islandId);
    if (!isl) return null;
    const node = isl.nodes.find((n) => n.id === nodeId && n.kind === 'crate');
    if (!node) return null;
    return { isl, node };
  }

  private findSupplyCrateByKey(key: string): { isl: IslandEntity; node: WorldNode } | null {
    const ref = parseCrateChestKey(key);
    if (!ref) return null;
    return this.findSupplyCrateNode(ref.islandId, ref.nodeId);
  }

  private isChestKeyUsable(key: string): boolean {
    const crateRef = parseCrateChestKey(key);
    if (crateRef) {
      const found = this.findSupplyCrateNode(crateRef.islandId, crateRef.nodeId);
      if (!found || found.node.harvested) return false;
      return this.ensureSupplyCrateSlots(found.node).some((slot) => slot !== null);
    }
    const tile = this.tiles.get(key);
    return Boolean(
      tile &&
        (tile.station === 'storageSmall' ||
          tile.station === 'storageMedium' ||
          tile.station === 'locker')
    );
  }

  private finalizeEmptiedSupplyCrates(actor?: InternalPlayer): void {
    for (const isl of this.islands) {
      for (const node of isl.nodes) {
        if (node.kind !== 'crate' || node.harvested || !Array.isArray(node.containerSlots)) continue;
        if (node.containerSlots.length === 0 || node.containerSlots.some((slot) => slot !== null)) continue;
        node.harvested = true;
        node.hp = 0;
        node.containerSlots = [];
        const key = crateChestKey(isl.id, node.id);
        for (const pl of this.players.values()) {
          if (pl.openChestKey === key) pl.openChestKey = null;
        }
        if (actor) {
          const { lx, lz } = oceanWorldToLocal(
            isl.wx,
            isl.wz,
            this.nav.raftX,
            this.nav.raftZ,
            this.nav.raftHeading
          );
          this.emitEvent({
            kind: 'pickup',
            x: lx + node.localX,
            z: lz + node.localZ,
            text: '补给箱已搜空',
            color: '#a3d17d',
            playerId: actor.id,
          });
          this.checkIslandExplorationReward(isl, actor);
        }
      }
    }
  }

  private checkIslandExplorationReward(isl: IslandEntity, actor?: InternalPlayer): void {
    if (isl.storyId || isl.completed) return;
    const stats = computeIslandExploration(isl);
    if (!stats.cleared) return;
    isl.completed = true;
    this.trading.reputation += 2;
    updateTradingTier(this.trading);
    if (actor) {
      insertIntoSlots(actor.inventory, 'tradeCoin', 2);
    }
    const { lx, lz } = oceanWorldToLocal(
      isl.wx,
      isl.wz,
      this.nav.raftX,
      this.nav.raftZ,
      this.nav.raftHeading
    );
    this.emitEvent({
      kind: 'islandCleared',
      x: actor ? actor.x : lx,
      z: actor ? actor.z : lz,
      text: `探索完成 ${isl.name}! 奖励 贸易币+2 · 声望+2`,
      color: '#f0cf6e',
      playerId: actor?.id,
    });
  }

  private resolveContainer(p: InternalPlayer, ref?: ContainerRef): ContainerSlot[] | null {
    if (!ref) return null;
    if (ref.kind === 'player') return p.inventory;
    if (ref.kind === 'chest' && ref.tileKey) {
      const crateRef = parseCrateChestKey(ref.tileKey);
      if (crateRef) {
        if (p.openChestKey !== ref.tileKey) return null;
        const found = this.findSupplyCrateNode(crateRef.islandId, crateRef.nodeId);
        if (!found || found.node.harvested) return null;
        return this.ensureSupplyCrateSlots(found.node);
      }
      const tile = this.tiles.get(ref.tileKey);
      if (
        tile &&
        (tile.station === 'storageSmall' ||
          tile.station === 'storageMedium' ||
          tile.station === 'locker')
      ) {
        return tile.chestSlots;
      }
    }
    return null;
  }

  private atomicInvMove(
    p: InternalPlayer,
    fromRef: ContainerRef,
    fromIndex: number,
    toRef: ContainerRef,
    toIndex: number
  ): void {
    const fromSlots = this.resolveContainer(p, fromRef);
    const toSlots = this.resolveContainer(p, toRef);
    if (!fromSlots || !toSlots) return;
    if (fromIndex < 0 || fromIndex >= fromSlots.length || toIndex < 0 || toIndex >= toSlots.length) return;
    if (fromSlots === toSlots && fromIndex === toIndex) return;

    const src = fromSlots[fromIndex];
    if (!src) return;
    const dst = toSlots[toIndex];
    const def = ITEMS[src.itemId];

    if (!dst) {
      toSlots[toIndex] = src;
      fromSlots[fromIndex] = null;
      return;
    }
    if (dst.itemId === src.itemId && def.maxStack > 1) {
      const space = def.maxStack - dst.qty;
      if (space > 0) {
        const move = Math.min(space, src.qty);
        dst.qty += move;
        src.qty -= move;
        if (src.qty <= 0) fromSlots[fromIndex] = null;
        return;
      }
    }
    toSlots[toIndex] = src;
    fromSlots[fromIndex] = dst;
  }

  private atomicInvSplit(p: InternalPlayer, fromRef: ContainerRef, fromIndex: number): void {
    const slots = this.resolveContainer(p, fromRef);
    if (!slots || fromIndex < 0 || fromIndex >= slots.length) return;
    const src = slots[fromIndex];
    if (!src || src.qty < 2) return;
    const emptyIdx = slots.findIndex((s) => s === null);
    if (emptyIdx === -1) return;
    const half = Math.floor(src.qty / 2);
    src.qty -= half;
    slots[emptyIdx] = { itemId: src.itemId, qty: half };
  }

  private atomicInvQuickTransfer(p: InternalPlayer, fromRef: ContainerRef, fromIndex: number): void {
    const fromSlots = this.resolveContainer(p, fromRef);
    if (!fromSlots || fromIndex < 0 || fromIndex >= fromSlots.length) return;
    const src = fromSlots[fromIndex];
    if (!src) return;
    const openChestSlots = p.openChestKey
      ? this.resolveContainer(p, { kind: 'chest', tileKey: p.openChestKey })
      : null;
    if (fromRef.kind === 'player' && openChestSlots && openChestSlots.length > 0) {
      const moved = this.transferSlotToContainer(src, openChestSlots);
      if (moved > 0) {
        src.qty -= moved;
        if (src.qty <= 0) fromSlots[fromIndex] = null;
      }
      return;
    }
    if (fromRef.kind === 'chest') {
      const moved = this.transferSlotToContainer(src, p.inventory);
      if (moved > 0) {
        src.qty -= moved;
        if (src.qty <= 0) fromSlots[fromIndex] = null;
      }
      return;
    }
    // Hotbar <-> Backpack swap
    const targetStart = fromIndex < CONTAINER_CONFIG.HOTBAR_SLOTS ? CONTAINER_CONFIG.HOTBAR_SLOTS : 0;
    const targetEnd =
      fromIndex < CONTAINER_CONFIG.HOTBAR_SLOTS ? p.inventory.length : CONTAINER_CONFIG.HOTBAR_SLOTS;
    for (let i = targetStart; i < targetEnd; i++) {
      if (p.inventory[i] === null) {
        p.inventory[i] = src;
        p.inventory[fromIndex] = null;
        return;
      }
    }
  }

  private transferSlotToContainer(
    src: NonNullable<ContainerSlot>,
    dst: ContainerSlot[]
  ): number {
    const def = ITEMS[src.itemId];
    let remain = src.qty;
    if (def.maxStack > 1) {
      for (const s of dst) {
        if (s && s.itemId === src.itemId && s.qty < def.maxStack) {
          const take = Math.min(remain, def.maxStack - s.qty);
          s.qty += take;
          remain -= take;
          if (remain <= 0) return src.qty;
        }
      }
    }
    for (let i = 0; i < dst.length && remain > 0; i++) {
      if (dst[i] !== null) continue;
      const take = Math.min(remain, def.maxStack);
      dst[i] = def.maxDurability !== undefined ? { ...src, qty: 1 } : { itemId: src.itemId, qty: take };
      remain -= take;
    }
    return src.qty - remain;
  }

  private eatFromSlot(p: InternalPlayer, slotIdx: number): void {
    const s = p.inventory[slotIdx];
    if (!s) return;
    const id = s.itemId;
    if (id === 'cupFresh' || id === 'bottleFresh' || id === 'canteenFresh' || id === 'bucketMilk') {
      applyConsumableEffect(p, id);
      p.drinkFlash = 0.55;
      if (s.durability !== undefined && s.durability > 1) {
        s.durability -= 1;
      } else {
        const empty = getEmptiedContainer(id);
        p.inventory[slotIdx] = empty ? { itemId: empty, qty: 1 } : null;
      }
      this.emitEvent({
        kind: 'drink',
        x: p.x,
        z: p.z,
        text: `饮用${ITEMS[id].name}`,
        color: '#8bc9d9',
        playerId: p.id,
      });
      return;
    }

    const def = ITEMS[id];
    if (!def.hunger && !def.thirst && !def.hp && !def.bonusHunger && !def.bonusThirst) return;
    applyConsumableEffect(p, id);
    p.eatFlash = 0.55;
    s.qty -= 1;
    if (s.qty <= 0) p.inventory[slotIdx] = null;
    this.emitEvent({
      kind: 'eat',
      x: p.x,
      z: p.z,
      text: `${ITEMS[id].name}${def.bonusHunger ? ' (黄金饱食)' : def.bonusThirst ? ' (黄金水分)' : ''}`,
      color: def.bonusHunger || def.bonusThirst ? '#f0cf6e' : '#e0b86c',
      playerId: p.id,
    });
  }

  private tryEatHeldOrAnyFood(p: InternalPlayer): void {
    const held = this.getHeldItem(p);
    if (held && (ITEMS[held.itemId].category === 'food' || ITEMS[held.itemId].category === 'dish')) {
      this.eatFromSlot(p, p.selectedHotbar);
      return;
    }
    const order: ItemId[] = [
      'headBroth',
      'sharkDinner',
      'coconutChicken',
      'salmonSalad',
      'vegetableSoup',
      'cookedMeat',
      'cookedFish',
      'cookedDrumstick',
      'watermelon',
      'pineapple',
      'mango',
      'banana',
      'strawberry',
      'rawMeat',
    ];
    for (const id of order) {
      const idx = p.inventory.findIndex((s) => s && s.itemId === id);
      if (idx !== -1) {
        this.eatFromSlot(p, idx);
        return;
      }
    }
  }

  private tryShootBow(
    p: InternalPlayer,
    aimX: number,
    aimZ: number,
    bowId: 'bowWood' | 'bowTitanium'
  ): void {
    const ammoOrder: Array<'arrowTitanium' | 'arrowMetal' | 'arrowStone'> = [
      'arrowTitanium',
      'arrowMetal',
      'arrowStone',
    ];
    const arrowId = ammoOrder.find((a) => countItemInSlots(p.inventory, a) > 0);
    if (!arrowId) {
      this.emitDenied(p, '缺少箭矢！');
      return;
    }
    consumeFromSlots(p.inventory, { [arrowId]: 1 });
    const stat = BOW_STATS[bowId];
    const dx = aimX - p.x;
    const dz = aimZ - p.z;
    const len = Math.hypot(dx, dz) || 1;
    this.projectiles.push({
      id: this.nextProjId++,
      kind: arrowId,
      ownerId: p.id,
      x: p.x,
      y: 1.0,
      z: p.z,
      vx: (dx / len) * stat.speed,
      vy: 3.4,
      vz: (dz / len) * stat.speed,
      damage: Math.round(ARROW_DAMAGE[arrowId] * stat.damageMult),
      ttl: 1.8,
    });
    this.damageToolInSlot(p, p.selectedHotbar, 1);
    this.emitEvent({ kind: 'bowShoot', x: p.x, z: p.z, playerId: p.id });
  }

  private tryReelFishingRod(p: InternalPlayer): void {
    if (!p.fishing.active) return;
    if (p.fishing.phase === 'bite') {
      const bait = p.fishing.baitId;
      let catchItem: ItemId = 'rawPomfret';
      if (bait === 'baitRareT3') catchItem = Math.random() < 0.7 ? 'rareFishT3' : 'rawCatfish';
      else if (bait === 'baitRareT2') catchItem = Math.random() < 0.7 ? 'rareFishT2' : 'rawSalmon';
      else if (bait === 'baitRareT1') catchItem = Math.random() < 0.75 ? 'rareFishT1' : 'rawMackerel';
      else {
        const pool: ItemId[] = ['rawPomfret', 'rawTilapia', 'rawMackerel', 'rawSalmon', 'rawCatfish', 'rawFish'];
        catchItem = pool[Math.floor(Math.random() * pool.length)];
      }
      insertIntoSlots(p.inventory, catchItem, 1);
      p.caughtCount += 1;
      this.totalCaught += 1;
      this.damageToolInSlot(p, p.selectedHotbar, 1);
      this.emitEvent({
        kind: 'fishCatch',
        x: p.x,
        z: p.z,
        text: `钓获 ${ITEMS[catchItem].name}!`,
        color: '#8fd4c4',
        playerId: p.id,
      });
    }
    p.fishing.active = false;
    p.fishing.phase = 'none';
  }

  private hasStation(kind: StationKind): boolean {
    for (const t of this.tiles.values()) {
      if (t.station === kind) return true;
    }
    return false;
  }

  private tryResearch(p: InternalPlayer, item: ResearchMaterial): void {
    if (this.researched.has(item)) return;
    if (!this.isFreeBuildEnabled() && !this.hasStation('researchTable')) {
      this.emitDenied(p, '请先建造研究台');
      return;
    }
    if (countItemInSlots(p.inventory, item) < 1) {
      this.emitDenied(p, `需要 ${ITEMS[item].name} x1`);
      return;
    }
    consumeFromSlots(p.inventory, { [item]: 1 });
    this.researched.add(item);
    this.emitEvent({
      kind: 'research',
      x: p.x,
      z: p.z,
      text: `已研究: ${ITEMS[item].name}`,
      color: '#a3d17d',
      playerId: p.id,
    });
  }

  private emitDenied(p: InternalPlayer, text: string, x = p.x, z = p.z): void {
    if (this.time - p.lastDeniedAt < 0.16) return;
    p.lastDeniedAt = this.time;
    this.emitEvent({
      kind: 'actionDenied',
      x,
      z,
      text,
      color: '#e07a68',
      playerId: p.id,
    });
  }

  private tryCraft(p: InternalPlayer, recipeId: string): void {
    const rec = CRAFT_RECIPES.find((r) => r.id === recipeId);
    if (!rec) return;
    const isCreative = this.isFreeBuildEnabled();
    if (
      !isCreative &&
      !isBlueprintUnlocked(rec.blueprint, this.researched, this.unlockedBlueprints)
    ) {
      this.emitDenied(p, `蓝图未解锁: ${rec.name}`);
      return;
    }
    if (!isCreative && !canAffordSlots(p.inventory, rec.cost)) {
      const deficits = computeCostDeficits(p.inventory, rec.cost);
      this.emitDenied(p, `材料不足，还缺 ${formatDeficitsShort(deficits)}`);
      return;
    }
    if (!canFitInSlots(p.inventory, rec.outputItem, rec.outputQty)) {
      this.emitDenied(p, '背包已满，请先腾出空位');
      return;
    }
    if (!isCreative) consumeFromSlots(p.inventory, rec.cost);
    insertIntoSlots(p.inventory, rec.outputItem, rec.outputQty);
    this.emitEvent({
      kind: 'craft',
      x: p.x,
      z: p.z,
      text: `制作 ${rec.name}`,
      color: '#d4be8a',
      playerId: p.id,
    });
  }

  private emitEvent(ev: Omit<GameEvent, 'id'>): void {
    this.eventsBuffer.push({ ...ev, id: this.nextEventId++ });
  }

  private getTileAtWorld(x: number, z: number, floor: FloorLevel = 0): TileState | undefined {
    const { gx, gz } = worldToTile(x, z);
    return this.tiles.get(tileKey(gx, gz, floor));
  }

  private getRaftOuterRadius(): number {
    let maxR = 2.5;
    for (const t of this.tiles.values()) {
      const wc = tileToWorld(t.gx, t.gz);
      const d = Math.hypot(wc.x, wc.z) + TILE_SIZE * 0.72;
      if (d > maxR) maxR = d;
    }
    return maxR;
  }

  private getSharkTileList(): TileState[] {
    if (
      this.sharkTileListVersion !== this.tilesVersion ||
      this.sharkTileListSize !== this.tiles.size
    ) {
      this.sharkTileListVersion = this.tilesVersion;
      this.sharkTileListSize = this.tiles.size;
      this.sharkTileList.length = 0;
      for (const t of this.tiles.values()) this.sharkTileList.push(t);
    }
    return this.sharkTileList;
  }

  private getSharkOrbit(): { cx: number; cz: number; outerR: number } {
    if (
      this.sharkOrbitVersion !== this.tilesVersion ||
      this.sharkOrbitSize !== this.tiles.size
    ) {
      this.sharkOrbitVersion = this.tilesVersion;
      this.sharkOrbitSize = this.tiles.size;
      const orbit = computeRaftOrbitParams(this.getSharkTileList());
      this.sharkOrbit.cx = orbit.cx;
      this.sharkOrbit.cz = orbit.cz;
      this.sharkOrbit.outerR = orbit.outerR;
    }
    return this.sharkOrbit;
  }

  /**
   * Rebuild the cached list of shark-biteable 1F foundation tiles.
   * A tile qualifies only when it is:
   *  - a 1F non-armored foundation (not shark-proof),
   *  - an exposed outer edge (at least one empty cardinal neighbor), AND
   *  - NOT an articulation point of the 1F raft graph, so destroying it can never
   *    split the raft into disconnected chunks that still drift as one rigid body.
   */
  private ensureSharkTargetableCache(): void {
    if (
      this.sharkExposedEdgesVersion === this.tilesVersion &&
      this.sharkExposedEdgesSize === this.tiles.size
    ) {
      return;
    }
    this.sharkExposedEdgesVersion = this.tilesVersion;
    this.sharkExposedEdgesSize = this.tiles.size;
    const out = this.sharkExposedEdges;
    out.length = 0;
    this.sharkTargetableKeys.clear();

    const dirs: ReadonlyArray<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    const floor0: TileState[] = [];
    for (const t of this.tiles.values()) {
      if (t.floor === 0) floor0.push(t);
    }

    // Iterative Tarjan articulation-point pass over the 4-connected 1F raft graph.
    const disc = new Map<string, number>();
    const low = new Map<string, number>();
    const articulation = new Set<string>();
    let timer = 0;
    interface DfsFrame {
      tile: TileState;
      key: string;
      parentKey: string | null;
      dirIdx: number;
      children: number;
    }
    for (const root of floor0) {
      const rootKey = tileKey(root.gx, root.gz, 0);
      if (disc.has(rootKey)) continue;
      disc.set(rootKey, timer);
      low.set(rootKey, timer);
      timer += 1;
      const stack: DfsFrame[] = [
        { tile: root, key: rootKey, parentKey: null, dirIdx: 0, children: 0 },
      ];
      while (stack.length > 0) {
        const frame = stack[stack.length - 1];
        if (frame.dirIdx < dirs.length) {
          const [dx, dz] = dirs[frame.dirIdx];
          frame.dirIdx += 1;
          const nk = tileKey(frame.tile.gx + dx, frame.tile.gz + dz, 0);
          const nt = this.tiles.get(nk);
          if (!nt || nt.floor !== 0) continue;
          if (!disc.has(nk)) {
            frame.children += 1;
            disc.set(nk, timer);
            low.set(nk, timer);
            timer += 1;
            stack.push({ tile: nt, key: nk, parentKey: frame.key, dirIdx: 0, children: 0 });
          } else if (nk !== frame.parentKey) {
            const nd = disc.get(nk)!;
            if (nd < low.get(frame.key)!) low.set(frame.key, nd);
          }
        } else {
          stack.pop();
          const pKey = frame.parentKey;
          if (pKey !== null) {
            const fl = low.get(frame.key)!;
            if (fl < low.get(pKey)!) low.set(pKey, fl);
            if (pKey !== rootKey && fl >= disc.get(pKey)!) articulation.add(pKey);
          } else if (frame.children > 1) {
            articulation.add(frame.key);
          }
        }
      }
    }

    this.sharkOnlyPlankBroken = floor0.length === 1 && floor0[0].hp <= 0;

    for (const t of floor0) {
      const key = tileKey(t.gx, t.gz, 0);
      if (isTileSharkProof(t) || t.hp <= 0 || articulation.has(key)) continue;
      const exposed = dirs.some(([dx, dz]) => !this.tiles.has(tileKey(t.gx + dx, t.gz + dz, 0)));
      if (!exposed) continue;
      out.push(t);
      this.sharkTargetableKeys.add(key);
    }
  }

  private isOnlyPlankBroken(): boolean {
    this.ensureSharkTargetableCache();
    return this.sharkOnlyPlankBroken;
  }

  private isTileSharkTargetable(tile: TileState | undefined): tile is TileState {
    if (!tile || isTileSharkProof(tile) || tile.hp <= 0) return false;
    this.ensureSharkTargetableCache();
    return this.sharkTargetableKeys.has(tileKey(tile.gx, tile.gz, tile.floor));
  }

  private getExposedEdgeTiles(): TileState[] {
    this.ensureSharkTargetableCache();
    return this.sharkExposedEdges;
  }

  private steerShark(
    s: SharkState,
    targetX: number,
    targetZ: number,
    speed: number,
    dt: number,
    turnRate: number,
    raftMargin?: number,
    islandMargin?: number
  ) {
    const params = this.sharkSteerParams;
    params.x = s.x;
    params.z = s.z;
    params.angle = s.angle;
    params.targetX = targetX;
    params.targetZ = targetZ;
    params.speed = speed;
    params.dt = dt;
    params.preferDir = s.orbitDir;
    params.turnRate = turnRate;
    params.raftMargin = raftMargin;
    params.islandMargin = islandMargin;
    return this.sharkNav.steer(params);
  }

  /**
   * Whether some open-water point exists within bite reach of the swimmer.
   * Open-water swimmers short-circuit on a single cached clear check.
   */
  private isPlayerReachableByShark(p: InternalPlayer): boolean {
    if (this.sharkNav.isClear(p.x, p.z)) return true;
    const dirs = 12;
    for (let ring = 0; ring < 3; ring++) {
      const r =
        ring === 0 ? 1.2 : ring === 1 ? 2.2 : Math.max(1.4, SHARK_CONFIG.PLAYER_BITE_RANGE - 0.35);
      for (let i = 0; i < dirs; i++) {
        const ang = (i / dirs) * Math.PI * 2;
        if (this.sharkNav.isClear(p.x + Math.cos(ang) * r, p.z + Math.sin(ang) * r)) {
          return true;
        }
      }
    }
    return false;
  }

  private emitShoreSafeHint(p: InternalPlayer): void {
    const last = this.sharkSafeHintAt.get(p.id) ?? -999;
    if (this.time - last < 4.0) return;
    this.sharkSafeHintAt.set(p.id, this.time);
    this.emitEvent({
      kind: 'windup',
      x: p.x,
      z: p.z,
      text: '浅滩安全区 · 鲨鱼无法下口',
      color: '#8fd4e8',
      playerId: p.id,
    });
  }

  /** Allocation-free island dry-core check in raft-local coordinates. */
  private isLocalPointInIslandCore(lx: number, lz: number, extraMargin: number): boolean {
    if (this.islands.length === 0) return false;
    const nav = this.nav;
    const cosH = Math.cos(nav.raftHeading);
    const sinH = Math.sin(nav.raftHeading);
    const wx = nav.raftX + lx * cosH - lz * sinH;
    const wz = nav.raftZ + lx * sinH + lz * cosH;
    const scale = ISLAND_COLLISION_CONFIG.LAND_CORE_SCALE;
    for (let i = 0; i < this.islands.length; i++) {
      const isl = this.islands[i];
      const sink = isl.sinkProgress ?? 0;
      if (sink >= 0.85) continue;
      const coreRadius = Math.max(2.2, isl.radius * scale);
      const lim = coreRadius + extraMargin;
      const dx = wx - isl.wx;
      const dz = wz - isl.wz;
      if (dx * dx + dz * dz < lim * lim) return true;
    }
    return false;
  }

  /**
   * Rebuild all per-tick shark caches ONCE and share them across every shark:
   * tile boxes (dirty by tilesVersion), island circles, active players, valid swimmers.
   */
  private prepareSharkTick(): void {
    const list = this.getSharkTileList();
    this.sharkNav.prepare(list, this.islands, this.nav, this.tilesVersion, this.tiles.size);
    const orbit = this.getSharkOrbit();
    const raftOuterR = orbit.outerR;

    const active = this.sharkActivePlayers;
    active.length = 0;
    for (const p of this.players.values()) {
      if (!p.downed) active.push(p);
    }

    // No active (awake) players at the raft => treat as away so the shark never chews an unattended raft.
    let allAway = true;
    for (let i = 0; i < active.length; i++) {
      const p = active[i];
      const onDeck =
        p.floor === 0
          ? this.sharkNav.hasFoundationAt(p.x, p.z)
          : Boolean(this.getTileAtWorld(p.x, p.z, 1)) && Boolean(this.getTileAtWorld(p.x, p.z, 0));
      if (!onDeck) {
        if (this.isLocalPointInIslandCore(p.x, p.z, 0)) continue;
        if (hypot2(p.x - orbit.cx, p.z - orbit.cz) > raftOuterR + 14) continue;
      }
      allAway = false;
      break;
    }
    this.sharkAllPlayersAwayFromRaft = allAway;

    const swimmers = this.sharkValidSwimmers;
    swimmers.length = 0;
    if (!this.debugFlags.sharkNoPlayerAttack) {
      for (let i = 0; i < active.length; i++) {
        const p = active[i];
        if (!p.inWater || this.debugFlags.godMode || (p.invulnTimer ?? 0) > 0) continue;
        if (
          hypot2(p.x - orbit.cx, p.z - orbit.cz) >
          raftOuterR + SHARK_CONFIG.PLAYER_AGGRO_MAX_DIST
        ) {
          continue;
        }
        if (!this.isPlayerReachableByShark(p)) {
          this.emitShoreSafeHint(p);
          continue;
        }
        swimmers.push(p);
      }
    }
  }

  /** Select nearest currently-biteable swimmer from the shared tick candidate list (no allocations). */
  private findNearestValidSwimmer(s: SharkState): InternalPlayer | undefined {
    let best: InternalPlayer | undefined;
    let bestD = Infinity;
    const swimmers = this.sharkValidSwimmers;
    for (let i = 0; i < swimmers.length; i++) {
      const p = swimmers[i];
      if (!p.inWater || p.downed || this.debugFlags.godMode || (p.invulnTimer ?? 0) > 0) continue;
      const d = hypot2(p.x - s.x, p.z - s.z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private rollDebrisKind(): ResourceKind {
    const w = ECONOMY_CONFIG.WEIGHTS;
    const r = Math.random();
    if (r < w.wood) return 'wood';
    if (r < w.wood + w.plastic) return 'plastic';
    if (r < w.wood + w.plastic + w.leaf) return 'leaf';
    return 'barrel';
  }

  private getDryIslandUnder(x: number, z: number): IslandEntity | null {
    return getDryIslandAtLocal(x, z, this.nav, this.islands)?.island ?? null;
  }

  /**
   * Compute debris relative drift velocity in raft-local space from world wind/current
   * minus the raft's own velocity vector, rotated by -raftHeading.
   * When anchored (raftVx=0, raftVz=0), debris still drifts with ocean current/wind!
   */
  private computeDebrisFlowLocal(): { fx: number; fz: number } {
    const currentSpeed = Math.max(0.95, this.nav.windSpeed * 0.82);
    const curWx = Math.cos(this.nav.windAngle) * currentSpeed;
    const curWz = Math.sin(this.nav.windAngle) * currentSpeed;
    let relWx = curWx - this.nav.raftVx;
    let relWz = curWz - this.nav.raftVz;
    // Ensure gentle relative flow when drifting passively at exact current speed
    if (hypot2(relWx, relWz) < 0.55) {
      relWx += Math.cos(this.nav.windAngle) * 0.75;
      relWz += Math.sin(this.nav.windAngle) * 0.75;
    }
    const cosH = Math.cos(-this.nav.raftHeading);
    const sinH = Math.sin(-this.nav.raftHeading);
    return {
      fx: relWx * cosH - relWz * sinH,
      fz: relWx * sinH + relWz * cosH,
    };
  }

  private spawnDebrisAt(kind: ResourceKind, x: number, z: number): DebrisItem {
    const flow = this.computeDebrisFlowLocal();
    const jitter = randRange(0.88, 1.15);
    const item: DebrisItem = {
      id: this.nextDebrisId++,
      kind,
      x,
      z,
      vx: flow.fx * jitter + randRange(-0.12, 0.12),
      vz: flow.fz * jitter + randRange(-0.12, 0.12),
      rot: randRange(0, Math.PI * 2),
      swayPhase: randRange(0, Math.PI * 2),
      scale: kind === 'barrel' ? 1.05 : randRange(0.92, 1.08),
      hookedBy: null,
      spawnBounce: 0.45,
    };
    this.debris.push(item);
    return item;
  }

  private rollBarrelLoot(): Array<[ItemId, number]> {
    const loot: Array<[ItemId, number]> = [];
    if (Math.random() < 0.78) loot.push(['scrap', Math.random() < 0.4 ? 2 : 1]);
    else loot.push(['wood', 2]);
    if (Math.random() < 0.65) loot.push(['plastic', 1 + (Math.random() < 0.45 ? 1 : 0)]);
    const roll = Math.random();
    if (roll < 0.25) loot.push(['sand', 2]);
    else if (roll < 0.46) loot.push(['clay', 2]);
    else if (roll < 0.64) loot.push(['stone', 2]);
    else if (roll < 0.76) loot.push(['metalOre', 1]);
    else if (roll < 0.86) loot.push(['copperOre', 1]);
    else if (roll < 0.93) loot.push(['seedPotato', 1]);
    else loot.push(['potato', 1]);
    return loot;
  }

  private debrisToItems(kind: ResourceKind): Array<[ItemId, number]> {
    switch (kind) {
      case 'wood':
        return [['wood', 1]];
      case 'plastic':
        return [['plastic', 1]];
      case 'leaf':
        return [['leaf', 1]];
      case 'barrel':
      case 'crate':
        return this.rollBarrelLoot();
      case 'rawFish':
      case 'sharkMeat':
        return [['rawMeat', 1]];
      default:
        return [[kind as ItemId, 1]];
    }
  }

  private handleDropItem(p: InternalPlayer, msg: ClientActionMessage): void {
    if (p.openChestKey || p.openPanel !== 'none') {
      this.emitDenied(p, '请先关闭储物箱/交互面板再丢弃物品');
      return;
    }
    if (msg.slotIndex === undefined || !Number.isFinite(msg.slotIndex)) {
      this.emitDenied(p, '无效的丢弃槽位');
      return;
    }
    const idx = Math.floor(msg.slotIndex);
    if (idx < 0 || idx >= p.inventory.length) {
      this.emitDenied(p, '无效的丢弃槽位');
      return;
    }
    const now = this.time;
    if (now < (this.dropCooldowns.get(p.id) ?? 0)) return;
    const slot = p.inventory[idx];
    if (!slot || slot.qty <= 0) {
      this.emitDenied(p, '该槽位没有可丢弃的物品');
      return;
    }
    const requested =
      msg.qty !== undefined && Number.isFinite(msg.qty) && msg.qty > 0
        ? Math.floor(msg.qty)
        : slot.qty;
    const qty = clamp(requested, 1, slot.qty);
    if (qty <= 0) return;
    this.dropCooldowns.set(p.id, now + DROP_ITEM_COOLDOWN_SECONDS);

    const { gx, gz } = worldToTile(p.x, p.z);
    const onUpper =
      p.floor === 1 &&
      this.tiles.has(tileKey(gx, gz, 1)) &&
      this.tiles.has(tileKey(gx, gz, 0));
    const onDeck = p.floor === 1 ? onUpper : this.tiles.has(tileKey(gx, gz, 0));
    const dryIsland = !onDeck && p.floor === 0 ? this.getDryIslandUnder(p.x, p.z) : null;
    const inWaterDrop = p.inWater || (!onDeck && !dryIsland);

    // Drop slightly in front of the player when the target spot remains on the same walkable surface.
    let dropX = p.x;
    let dropZ = p.z;
    if (!inWaterDrop) {
      const tx = p.x + Math.cos(p.aimAngle) * 0.72;
      const tz = p.z + Math.sin(p.aimAngle) * 0.72;
      if (onDeck) {
        const tc = worldToTile(tx, tz);
        if (this.tiles.has(tileKey(tc.gx, tc.gz, p.floor))) {
          dropX = tx;
          dropZ = tz;
        }
      } else if (dryIsland) {
        if (this.getDryIslandUnder(tx, tz)) {
          dropX = tx;
          dropZ = tz;
        }
      }
    } else {
      // Floating drop: toss ahead into open water (never onto deck/island, never instant re-pickup).
      const ax = Math.cos(p.aimAngle);
      const az = Math.sin(p.aimAngle);
      for (const sign of [1, -1]) {
        const tx = p.x + ax * 1.35 * sign;
        const tz = p.z + az * 1.35 * sign;
        const tc = worldToTile(tx, tz);
        const overSolid =
          this.tiles.has(tileKey(tc.gx, tc.gz, 0)) ||
          this.tiles.has(tileKey(tc.gx, tc.gz, 1)) ||
          Boolean(this.getDryIslandUnder(tx, tz));
        if (!overSolid) {
          dropX = tx;
          dropZ = tz;
          break;
        }
      }
    }

    // Consume from authoritative inventory without ever losing or duplicating quantity.
    if (qty >= slot.qty) {
      p.inventory[idx] = null;
    } else {
      slot.qty -= qty;
      if (slot.qty <= 0) p.inventory[idx] = null;
    }

    const flow = this.computeDebrisFlowLocal();
    const kind: ResourceKind = DROP_DEBRIS_KINDS.has(slot.itemId)
      ? (slot.itemId as ResourceKind)
      : 'crate';
    const item: DebrisItem = {
      id: this.nextDebrisId++,
      kind,
      x: dropX,
      z: dropZ,
      vx: inWaterDrop ? flow.fx * 0.55 + randRange(-0.08, 0.08) : 0,
      vz: inWaterDrop ? flow.fz * 0.55 + randRange(-0.08, 0.08) : 0,
      rot: randRange(0, Math.PI * 2),
      swayPhase: randRange(0, Math.PI * 2),
      scale: inWaterDrop ? 0.92 : 0.82,
      hookedBy: null,
      spawnBounce: inWaterDrop ? 0.35 : 0.22,
      itemId: slot.itemId,
      qty,
      durability: slot.durability,
      maxDurability: slot.maxDurability,
      charge: slot.charge,
      expireAt: this.time + DROP_ITEM_TTL_SECONDS,
      grounded: !inWaterDrop,
      floor: onUpper ? 1 : 0,
    };
    if (!inWaterDrop && dryIsland && !onDeck) {
      item.worldLocked = true;
      const wp = localToOceanWorld(dropX, dropZ, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
      item.worldX = wp.wx;
      item.worldZ = wp.wz;
    }
    this.debris.push(item);
    this.emitEvent({
      kind: inWaterDrop ? 'splash' : 'pickup',
      x: dropX,
      z: dropZ,
      text: `丢弃 ${ITEMS[slot.itemId]?.name ?? slot.itemId}×${qty}`,
      color: inWaterDrop ? '#9bc9d6' : '#d4be8a',
      playerId: p.id,
    });
    this.invalidateDeltaCache();
  }

  private removeDebrisHookRefs(debrisId: number): void {
    for (const pl of this.players.values()) {
      const idx = pl.hook.snaggedIds.indexOf(debrisId);
      if (idx !== -1) pl.hook.snaggedIds.splice(idx, 1);
    }
  }

  private tryCollectDebris(p: InternalPlayer, item: DebrisItem): boolean {
    if (item.itemId !== undefined && (item.qty ?? 0) > 0) {
      const itemId = item.itemId;
      const qty = Math.max(1, Math.floor(item.qty ?? 1));
      const hasMeta =
        item.durability !== undefined || item.maxDurability !== undefined || item.charge !== undefined;
      if (hasMeta) {
        const emptyIdx = p.inventory.findIndex((s) => s === null);
        if (emptyIdx === -1) {
          this.emitInvFull(p);
          return false;
        }
        const slot: ContainerSlot = { itemId, qty };
        if (item.durability !== undefined) slot.durability = item.durability;
        if (item.maxDurability !== undefined) slot.maxDurability = item.maxDurability;
        if (item.charge !== undefined) slot.charge = item.charge;
        p.inventory[emptyIdx] = slot;
      } else {
        if (!canFitAllItems(p.inventory, [[itemId, qty]])) {
          this.emitInvFull(p);
          return false;
        }
        insertIntoSlots(p.inventory, itemId, qty);
      }
      this.emitEvent({
        kind: 'pickup',
        x: p.x,
        z: p.z,
        text: `${ITEMS[itemId]?.name ?? itemId}+${qty}`,
        color: '#e0d6be',
        playerId: p.id,
      });
      return true;
    }
    const loot = this.debrisToItems(item.kind);
    if (!canFitAllItems(p.inventory, loot)) {
      this.emitInvFull(p);
      return false;
    }
    for (const [id, qty] of loot) {
      insertIntoSlots(p.inventory, id, qty);
    }
    p.caughtCount += 1;
    this.totalCaught += 1;
    this.emitEvent({
      kind: 'pickup',
      x: p.x,
      z: p.z,
      text: loot.map(([id, q]) => `${ITEMS[id].name}+${q}`).join(' '),
      color: item.kind === 'barrel' ? '#e8d08e' : '#e0d6be',
      playerId: p.id,
    });
    return true;
  }

  /** Find nearest debris/dropped item within E-key pickup reach (authoritative). */
  private findPickableDebris(p: InternalPlayer): { item: DebrisItem; dist: number } | null {
    if (p.downed || p.diving) return null;
    let best: DebrisItem | null = null;
    let bestDist = DEBRIS_PICKUP_RADIUS;
    for (const d of this.debris) {
      if (d.hookedBy) continue;
      if (d.grounded && (d.floor ?? 0) !== (p.floor ?? 0)) continue;
      const dist = hypot2(d.x - p.x, d.z - p.z);
      if (dist <= bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    return best ? { item: best, dist: bestDist } : null;
  }

  private tryPickupNearbyDebris(p: InternalPlayer): boolean {
    const pick = this.findPickableDebris(p);
    if (!pick) return false;
    const target = pick.item;
    if (this.tryCollectDebris(p, target)) {
      const idx = this.debris.findIndex((d) => d.id === target.id);
      if (idx !== -1) this.debris.splice(idx, 1);
      this.removeDebrisHookRefs(target.id);
    }
    return true;
  }

  private tryHarvestIslandNode(p: InternalPlayer, islandId: string, nodeId: number): void {
    const isl = this.islands.find((i) => i.id === islandId);
    if (!isl) return;
    const node = isl.nodes.find((n) => n.id === nodeId);
    if (!node || node.harvested) return;
    const { lx, lz } = oceanWorldToLocal(isl.wx, isl.wz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
    const d = hypot2(lx + node.localX - p.x, lz + node.localZ - p.z);
    if (d > 4.5) {
      this.emitDenied(p, '距离过远，请靠近再交互');
      return;
    }

    // Abandoned island campfire: roast held raw meat/fish or warm up & recover HP (never destroyed!)
    if (node.kind === 'campfire') {
      const held = this.getHeldItem(p);
      const roastMap: Partial<Record<ItemId, ItemId>> = {
        rawMeat: 'cookedMeat',
        rawFish: 'cookedFish',
        rawDrumstick: 'cookedDrumstick',
        rawPomfret: 'cookedFish',
        rawTilapia: 'cookedFish',
        rawMackerel: 'cookedFish',
        rawSalmon: 'cookedFish',
        rawCatfish: 'cookedFish',
      };
      const cookedId = held ? roastMap[held.itemId] : undefined;
      if (cookedId) {
        if (!canFitAllItems(p.inventory, [[cookedId, 1]])) {
          this.emitInvFull(p);
          return;
        }
        this.consumeOneFromSlot(p, p.selectedHotbar);
        insertIntoSlots(p.inventory, cookedId, 1);
        this.emitEvent({
          kind: 'cookDone',
          x: lx + node.localX,
          z: lz + node.localZ,
          text: `篝火烤熟了 ${ITEMS[cookedId].name}!`,
          color: '#f0cf7d',
          playerId: p.id,
        });
        return;
      }
      const lastHealAt = this.campfireHealCooldowns.get(p.id) ?? -999;
      if (p.hp < p.maxHp && this.time - lastHealAt >= 6.0) {
        const prevHp = p.hp;
        p.hp = Math.min(p.maxHp, p.hp + 12);
        this.campfireHealCooldowns.set(p.id, this.time);
        const gained = Math.round(p.hp - prevHp);
        this.emitEvent({
          kind: 'pickup',
          x: lx + node.localX,
          z: lz + node.localZ,
          text: `篝火取暖休息 (+${gained}生命)`,
          color: '#f0cf7d',
          playerId: p.id,
        });
      } else {
        const remain = Math.max(1, Math.ceil(6.0 - (this.time - lastHealAt)));
        this.emitEvent({
          kind: 'pickup',
          x: lx + node.localX,
          z: lz + node.localZ,
          text:
            p.hp < p.maxHp
              ? `篝火余温尚在 (${remain}秒后可再次恢复) · 手持生肉/生鱼可烤熟`
              : '温暖的营地篝火 · 手持生肉/生鱼可烤熟',
          color: '#f0cf7d',
          playerId: p.id,
        });
      }
      return;
    }

    // Multi-stage Raft cave delving: yields progressive mineral/mushroom/coin caches (Torch/Headlamp boosts yield!)
    if (node.kind === 'caveEntrance') {
      const held = this.getHeldItem(p);
      const illuminated =
        held?.itemId === 'torch' ||
        p.equipment.head?.itemId === 'headlamp' ||
        p.equipment.head?.itemId === 'headlampAdv';
      const delve = getCaveDelveStageLoot(node, illuminated);
      if (!canFitAllItems(p.inventory, delve.loot)) {
        this.emitInvFull(p);
        return;
      }
      for (const [itemId, qty] of delve.loot) {
        insertIntoSlots(p.inventory, itemId, qty);
      }
      node.hp = Math.max(0, node.hp - 1);
      if (node.hp <= 0) node.harvested = true;
      const bonusTag = illuminated ? ' [照明加成]' : '';
      this.emitEvent({
        kind: 'pickup',
        x: lx + node.localX,
        z: lz + node.localZ,
        text: `探索岩洞 (${delve.stage}/${delve.totalStages})${bonusTag} ${delve.loot.map(([id, q]) => `${ITEMS[id].name}+${q}`).join(' ')}`,
        color: illuminated ? '#f0cf6e' : '#8fd4c9',
        playerId: p.id,
      });
      if (node.harvested) {
        this.checkIslandExplorationReward(isl, p);
      }
      return;
    }

    // Supply crates open the shared container UI instead of auto-looting into the backpack.
    if (node.kind === 'crate') {
      const slots = this.ensureSupplyCrateSlots(node);
      if (!slots.some((slot) => slot !== null)) {
        node.harvested = true;
        node.hp = 0;
        node.containerSlots = [];
        return;
      }
      p.openChestKey = crateChestKey(isl.id, node.id);
      p.openPanel = 'none';
      p.openStationKey = null;
      this.emitEvent({
        kind: 'chestOpen',
        x: lx + node.localX,
        z: lz + node.localZ,
        playerId: p.id,
      });
      return;
    }

    // Story interactive nodes with strict per-chapter puzzle & boss prerequisites!
    if (
      isl.storyId &&
      (node.kind === 'storyConsole' ||
        node.kind === 'storyLoot' ||
        node.kind === 'relayStation' ||
        node.kind === 'waterPump' ||
        node.kind === 'generator' ||
        node.kind === 'bridgeGear')
    ) {
      if (node.kind === 'storyLoot') {
        node.harvested = true;
        if (isl.storyId === 'vasagatan') {
          insertIntoSlots(p.inventory, 'keycard', 1);
          insertIntoSlots(p.inventory, 'mechanicalPart', 1);
          this.emitEvent({
            kind: 'pickup',
            x: p.x,
            z: p.z,
            text: '获得门禁钥匙卡 + 机械零件!',
            color: '#7dbbd4',
            playerId: p.id,
          });
        } else {
          insertIntoSlots(p.inventory, 'mechanicalPart', 1);
          insertIntoSlots(p.inventory, 'recipeCard', 1);
          this.emitEvent({
            kind: 'pickup',
            x: p.x,
            z: p.z,
            text: '搜获主线物资与菜谱卡!',
            color: '#f0cf6e',
            playerId: p.id,
          });
        }
        isl.puzzleProgress = Math.min(90, isl.puzzleProgress + 30);
        return;
      }

      if (node.kind !== 'storyConsole') {
        node.harvested = true;
        const mechKinds: WorldNode['kind'][] = ['relayStation', 'waterPump', 'generator', 'bridgeGear'];
        const totalMechs = isl.nodes.filter((n) => mechKinds.includes(n.kind)).length;
        const doneMechs = isl.nodes.filter((n) => mechKinds.includes(n.kind) && n.harvested).length;
        isl.puzzleProgress = totalMechs > 0 ? Math.round((doneMechs / totalMechs) * 90) : 50;
        this.emitEvent({
          kind: 'pickup',
          x: p.x,
          z: p.z,
          text: `已激活机关 (${doneMechs}/${Math.max(1, totalMechs)})`,
          color: '#8fd4a0',
          playerId: p.id,
        });
        return;
      }

      // storyConsole: enforce exact chapter puzzle / boss gate!
      const gateErr = this.checkStoryConsoleGate(p, isl);
      if (gateErr) {
        this.emitDenied(p, gateErr);
        return;
      }

      // Consume Vasagatan breach item if used
      if (isl.storyId === 'vasagatan') {
        if (countItemInSlots(p.inventory, 'keycard') > 0) {
          consumeFromSlots(p.inventory, { keycard: 1 });
        } else if (countItemInSlots(p.inventory, 'simpleBomb') > 0) {
          consumeFromSlots(p.inventory, { simpleBomb: 1 });
        }
      }

      node.harvested = true;
      isl.puzzleProgress = 100;
      if (!isl.completed) {
        isl.completed = true;
        const res = completeStoryIsland(this.story, this.unlockedBlueprints, isl.storyId, this.nav);
        if (res.isVictory) {
          this.phase = 'victory';
        }
        this.emitEvent({
          kind: 'storyUnlock',
          x: p.x,
          z: p.z,
          text: `完成 ${isl.name}! 解锁${res.unlockedCharName ? ` ${res.unlockedCharName} 与` : ''}新蓝图`,
          color: '#f0cf6e',
          playerId: p.id,
        });
      }
      return;
    }

    const held = this.getHeldItem(p);
    const res = getWorldNodeLoot(node, held?.itemId ?? null);
    if (res.requiredToolHint) {
      this.emitDenied(p, res.requiredToolHint);
      return;
    }
    const willFinish = node.hp - Math.max(1, res.damage) <= 0;
    if (willFinish && res.loot.length > 0 && !canFitAllItems(p.inventory, res.loot)) {
      this.emitInvFull(p);
      return;
    }
    node.hp -= Math.max(1, res.damage);
    if (held?.durability !== undefined) {
      this.damageToolInSlot(p, p.selectedHotbar, 1);
    }
    if (node.hp <= 0) {
      node.harvested = true;
      for (const [itemId, qty] of res.loot) {
        insertIntoSlots(p.inventory, itemId, qty);
      }
      this.emitEvent({
        kind: 'pickup',
        x: p.x,
        z: p.z,
        text: res.loot.map(([id, q]) => `${ITEMS[id].name}+${q}`).join(' '),
        color: '#a3d17d',
        playerId: p.id,
      });
      this.checkIslandExplorationReward(isl, p);
    } else {
      this.emitEvent({
        kind: 'break',
        x: p.x,
        z: p.z,
        text: `采集 (${node.hp}/${node.maxHp})`,
        color: '#c9b898',
        playerId: p.id,
      });
    }
  }

  private tryToolHarvestNearbyNode(
    p: InternalPlayer,
    aimX: number,
    aimZ: number,
    onlyVine = false
  ): boolean {
    let best: { islId: string; nodeId: number; score: number } | null = null;
    for (const isl of this.islands) {
      const { lx, lz } = oceanWorldToLocal(isl.wx, isl.wz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
      if (hypot2(lx - p.x, lz - p.z) > isl.radius + 10) continue;
      for (const node of isl.nodes) {
        if (node.harvested) continue;
        if (node.submerged !== p.diving) continue;
        if (onlyVine && node.kind !== 'vineBarrier') continue;
        const nx = lx + node.localX;
        const nz = lz + node.localZ;
        const dp = hypot2(nx - p.x, nz - p.z);
        if (dp > 3.6) continue;
        const da = hypot2(nx - aimX, nz - aimZ);
        const score = dp * 0.65 + da * 0.35;
        if (!best || score < best.score) {
          best = { islId: isl.id, nodeId: node.id, score };
        }
      }
    }
    if (best) {
      this.tryHarvestIslandNode(p, best.islId, best.nodeId);
      return true;
    }
    return false;
  }

  private checkStoryConsoleGate(p: InternalPlayer, isl: IslandEntity): string | null {
    if (!isl.storyId) return null;
    switch (isl.storyId) {
      case 'radioTower':
        return null;
      case 'vasagatan': {
        const hasKey = countItemInSlots(p.inventory, 'keycard') > 0;
        const hasBomb = countItemInSlots(p.inventory, 'simpleBomb') > 0;
        const hasPart = countItemInSlots(p.inventory, 'mechanicalPart') > 0;
        if (!hasKey && !hasBomb && !hasPart) {
          return '舰桥门已锁！请先搜集机械零件/门禁钥匙卡，或携带简易炸弹爆破';
        }
        return null;
      }
      case 'balboa': {
        const vinesCut = isl.nodes.some((n) => n.kind === 'vineBarrier' && n.harvested);
        if (!vinesCut) {
          return '请先使用砍刀劈开巴尔博亚岛的藤蔓屏障！';
        }
        const remRelays = isl.nodes.filter((n) => n.kind === 'relayStation' && !n.harvested).length;
        if (remRelays > 0) {
          return `尚有 ${remRelays} 座森林中继站未激活！`;
        }
        return null;
      }
      case 'caravanTown': {
        const remPumps = isl.nodes.filter((n) => n.kind === 'waterPump' && !n.harvested).length;
        if (remPumps > 0) {
          return `尚有 ${remPumps} 处水泵未启动！`;
        }
        return null;
      }
      case 'tangaroa': {
        const remGens = isl.nodes.filter((n) => n.kind === 'generator' && !n.harvested).length;
        if (remGens > 0) {
          return `尚有 ${remGens} 台发电机未修复！`;
        }
        return null;
      }
      case 'varunaPoint': {
        const aliveBoss = this.enemies.some(
          (e) => e.kind === 'rhinoShark' && e.phase !== 'dead'
        );
        if (!isl.bossSpawned || aliveBoss) {
          return '必须先击败水下的犀牛鲨 Boss 才能解锁控制台！';
        }
        return null;
      }
      case 'temperance': {
        const remLoot = isl.nodes.filter((n) => n.kind === 'storyLoot' && !n.harvested).length;
        if (remLoot > 0) {
          return '请先在天文台校准并拾取观测记录！';
        }
        return null;
      }
      case 'utopia': {
        const remGears = isl.nodes.filter((n) => n.kind === 'bridgeGear' && !n.harvested).length;
        if (remGears > 0) {
          return `尚有 ${remGears} 处吊桥齿轮组未启动！`;
        }
        const aliveOlof = this.enemies.some((e) => e.kind === 'olof' && e.phase !== 'dead');
        const aliveAlpha = this.enemies.some((e) => e.kind === 'alphaHyena' && e.phase !== 'dead');
        if (!isl.bossSpawned || aliveOlof || aliveAlpha) {
          return '必须击败奥洛夫与阿尔法鬣狗 Boss 才能解救幸存者！';
        }
        return null;
      }
      default:
        return null;
    }
  }

  private tryDiveHookHarvest(p: InternalPlayer): boolean {
    for (const isl of this.islands) {
      const { lx, lz } = oceanWorldToLocal(isl.wx, isl.wz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
      if (hypot2(lx - p.x, lz - p.z) > isl.radius + 14) continue;
      for (const node of isl.nodes) {
        if (node.harvested || !node.submerged) continue;
        if (node.kind === 'pillarTarget') continue;
        if (hypot2(lx + node.localX - p.x, lz + node.localZ - p.z) <= 3.6) {
          this.tryHarvestIslandNode(p, isl.id, node.id);
          return true;
        }
      }
    }
    return false;
  }

  private skipNightIfAllowed(p: InternalPlayer): void {
    if (this.clock.phase !== 'night' && this.clock.phase !== 'dusk') {
      this.emitDenied(p, '只有黄昏或夜晚才能睡觉跳过黑夜');
      return;
    }
    this.clock.day += 1;
    this.clock.timeOfDay = 0.28; // fresh dawn
    this.clock.phase = 'dawn';
    for (const pl of this.players.values()) {
      pl.sleeping = false;
      pl.hp = Math.min(pl.maxHp, pl.hp + 15);
    }
    this.emitEvent({
      kind: 'sleepSkip',
      x: p.x,
      z: p.z,
      text: `第 ${this.clock.day} 天到来`,
      color: '#f0cf7d',
      playerId: p.id,
    });
  }

  // -------------------------------------------------------------------------
  // Main 20 Hz Simulation Step
  // -------------------------------------------------------------------------
  step(dt: number): void {
    if (this.paused && this.phase === 'playing') return;
    this.time += dt;
    this.tick += 1;

    if (this.phase === 'lobby') {
      this.updateSharkLobby(dt);
      return;
    }
    if (this.phase === 'gameover') return;

    this.elapsed += dt;

    // 1. World Clock & Weather
    stepWorldClock(this.clock, dt);

    // 2. Snapshot world coordinates of players anchored on dry island land BEFORE raft moves
    const islandPinned = new Map<string, { wx: number; wz: number; islandId: string }>();
    for (const p of this.players.values()) {
      if (p.floor === 0 && !this.getTileAtWorld(p.x, p.z, 0)) {
        const dryIsl = this.getDryIslandUnder(p.x, p.z);
        if (dryIsl) {
          let wp = localToOceanWorld(p.x, p.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
          if (
            p.onIslandId === dryIsl.id &&
            p.worldX !== undefined &&
            p.worldZ !== undefined
          ) {
            const locCheck = oceanWorldToLocal(p.worldX, p.worldZ, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
            if (hypot2(locCheck.lx - p.x, locCheck.lz - p.z) < 0.25) {
              wp = { wx: p.worldX, wz: p.worldZ };
            }
          }
          islandPinned.set(p.id, { wx: wp.wx, wz: wp.wz, islandId: dryIsl.id });
        }
      }
    }

    // Navigation physics (sails, wind, anchors, engines)
    const sailed = stepNavigation(this.nav, this.tiles, this.clock.weather, dt);
    if (this.debugAnchorOverride) {
      this.nav.anchored = true;
      this.nav.anchorType = 'adv';
      this.nav.raftVx = 0;
      this.nav.raftVz = 0;
      this.nav.raftSpeed = 0;
    }

    // Authoritative raft vs. island collision (normal push-out + tangential slide + anchored velocity lock)
    const raftPreX = this.nav.raftX;
    const raftPreZ = this.nav.raftZ;
    const colRes = resolveRaftIslandCollisions(this.nav, this.tiles, this.islands, dt);
    this.nearestIslandClearance = colRes.nearestIslandClearance;
    const actualSailed = colRes.collided
      ? Math.max(0, sailed - hypot2(this.nav.raftX - raftPreX, this.nav.raftZ - raftPreZ))
      : sailed;
    this.distanceSailed += actualSailed;

    // Decouple players standing on island land so drifting raft does NOT drag them off the island!
    for (const [pid, wpos] of islandPinned.entries()) {
      const p = this.players.get(pid);
      if (!p) continue;
      p.onIslandId = wpos.islandId;
      p.worldX = wpos.wx;
      p.worldZ = wpos.wz;
      const loc = oceanWorldToLocal(wpos.wx, wpos.wz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
      p.x = loc.lx;
      p.z = loc.lz;
    }

    // 3. Validate radar setup
    const radar = validateRadarSetup(this.tiles);
    this.nav.receiverReady = radar.ready;
    this.nav.antennaCount = radar.antennaCount;
    this.nav.antennaValid = radar.antennaValid;
    this.nav.receiverError = radar.error;

    // 4. Chunk island generation + far-entity culling + sinking abandoned rafts + island enemy spawn
    this.chunkCheckTimer += dt;
    if (this.chunkCheckTimer >= 2.5) {
      this.chunkCheckTimer = 0;
      this.ensureNearbyChunks(false);
      this.cullDistantWorldEntities();
    }
    this.updateIslandsAndAnimals(dt);

    // 5. Farming, Beekeeping, Power, Pipe Networks & Livestock
    stepFarmingAndBees(this.tiles, this.clock.weather, dt);
    stepPowerAndAutomation(this.tiles, this.nav.raftSpeed, this.nav.windSpeed, dt);
    stepLivestock(this.animals, this.tiles, dt, this.islands);
    this.updateSeagulls(dt);

    // 6. Stations (grill, purifier, smelter, cooking, recycler, nets)
    this.updateStations(dt);

    // 7. Debris, players, shark baits, projectiles, enemies & sharks
    this.updateDebris(dt);
    this.updatePlayers(dt);
    this.updateSharkBaits(dt);
    const projEvents = stepProjectiles(
      this.projectiles,
      this.enemies,
      this.animals,
      this.players,
      this.difficulty,
      dt
    );
    for (const ev of projEvents) {
      if (ev.kind === 'enemyKill' && ev.enemy) {
        this.enemiesKilled += 1;
        this.emitEvent({
          kind: 'bossDefeat',
          x: ev.x,
          z: ev.z,
          text: `击败 ${ENEMIES[ev.enemy.kind].name}!`,
          color: '#f0cf6e',
        });
      } else if (ev.kind === 'animalCapture' || ev.kind === 'fireworkBurst') {
        this.emitEvent({ kind: 'animalCapture', x: ev.x, z: ev.z, text: ev.text, color: '#a3d17d' });
      }
    }
    const enemyEvents = stepEnemies(this.enemies, this.players, this.difficulty, dt, {
      projectiles: this.projectiles,
      nextProjId: () => this.nextProjId++,
      islands: this.islands,
      nav: this.nav,
    });
    for (const ev of enemyEvents) {
      if (ev.kind === 'pillarSmash') {
        this.emitEvent({ kind: 'break', x: ev.x, z: ev.z, text: ev.text, color: '#f0cf6e' });
      } else if (ev.kind === 'pufferExplode') {
        this.emitEvent({ kind: 'break', x: ev.x, z: ev.z, text: ev.text, color: '#a3d159' });
      } else if (ev.kind === 'rockDrop') {
        this.emitEvent({ kind: 'windup', x: ev.x, z: ev.z, text: ev.text, color: '#e0895c' });
      } else if (ev.kind === 'playerHurt') {
        this.emitEvent({ kind: 'playerHurt', x: ev.x, z: ev.z, text: ev.text, color: '#e05a4c' });
      }
    }
    this.updateSharkSubsystem(dt);

    this.checkGameOver(dt);
  }

  private cullDistantWorldEntities(): void {
    const cullR = PERF_CONFIG.ISLAND_CULL_RADIUS;
    const cullR2 = cullR * cullR;
    // Remove fully sunk abandoned rafts and distant procedural islands (never touch story islands!)
    for (let i = this.islands.length - 1; i >= 0; i--) {
      const isl = this.islands[i];
      if (isl.storyId) continue;
      const sunkDone = isl.sinking === true && (isl.sinkProgress ?? 0) >= 1.0;
      const dx = isl.wx - this.nav.raftX;
      const dz = isl.wz - this.nav.raftZ;
      const farAway = dx * dx + dz * dz > cullR2;
      if (!sunkDone && !farAway) continue;
      // Never unload an island while any player is still near/on it
      const playerNear = Array.from(this.players.values()).some((pl) => {
        const wp = localToOceanWorld(pl.x, pl.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
        return hypot2(wp.wx - isl.wx, wp.wz - isl.wz) < isl.radius + 45;
      });
      if (playerNear && !sunkDone) continue;
      this.islands.splice(i, 1);
      // Clean up enemies tied to unloaded island
      for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
        if (this.enemies[ei].islandId === isl.id) {
          this.enemies.splice(ei, 1);
        }
      }
      const match = /^isl_(-?\d+)_(-?\d+)$|^raft_(-?\d+)_(-?\d+)$/.exec(isl.id);
      if (match) {
        const cx = match[1] ?? match[3];
        const cz = match[2] ?? match[4];
        this.generatedChunks.delete(`${cx},${cz}`);
      }
    }
    // Remove distant wild animals not on raft / not captured
    for (let i = this.animals.length - 1; i >= 0; i--) {
      const a = this.animals[i];
      if (a.onRaft || a.captured || a.carriedBy !== null) continue;
      const dx = a.wx - this.nav.raftX;
      const dz = a.wz - this.nav.raftZ;
      if (dx * dx + dz * dz > cullR2) {
        this.animals.splice(i, 1);
      }
    }
    // Remove dead or stranded far enemies
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e.isBoss && hypot2(e.x, e.z) > 130) {
        this.enemies.splice(i, 1);
      }
    }
  }

  private updateIslandsAndAnimals(dt: number): void {
    for (const isl of this.islands) {
      const { lx, lz } = oceanWorldToLocal(isl.wx, isl.wz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
      const dist = hypot2(lx, lz);
      const anyPlayerNear = Array.from(this.players.values()).some((pl) => {
        if (pl.downed) return false;
        const pwp = localToOceanWorld(pl.x, pl.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
        return hypot2(pwp.wx - isl.wx, pwp.wz - isl.wz) < isl.radius + 14;
      });
      if (dist < isl.radius + 12 || anyPlayerNear) {
        if (!isl.visited) {
          isl.visited = true;
          const subtitle = isl.storyId
            ? STORY_BY_ID[isl.storyId].subtitle
            : BIOMES[isl.biome].subtitle;
          this.emitEvent({
            kind: 'radarPing',
            x: lx,
            z: lz,
            text: `发现 ${isl.name} · ${subtitle}`,
            color: '#f0cf7d',
          });
        }
        if (isl.sinking !== undefined) {
          // Abandoned raft only starts sinking once a player boards or loots it
          if (!isl.sinking) {
            const boarded = Array.from(this.players.values()).some(
              (p) =>
                !p.downed &&
                !this.getTileAtWorld(p.x, p.z, 0) &&
                hypot2(lx - p.x, lz - p.z) < isl.radius * 0.95
            );
            const looted = isl.nodes.some((n) => n.harvested);
            if (boarded || looted) {
              isl.sinking = true;
              this.emitEvent({
                kind: 'splash',
                x: lx,
                z: lz,
                text: '废弃木筏正在下沉！抓紧搜刮',
                color: '#d49a42',
              });
            }
          }
          if (isl.sinking) {
            isl.sinkProgress = Math.min(1, (isl.sinkProgress ?? 0) + dt * 0.035);
          }
        }
        if (isl.storyId && !isl.bossSpawned) {
          isl.bossSpawned = true;
          const ch = STORY_BY_ID[isl.storyId];
          for (let ei = 0; ei < ch.enemies.length; ei++) {
            const ek = ch.enemies[ei];
            const ed = ENEMIES[ek];
            const isBird = ek === 'seagull' || ek === 'screecher';
            const isLand = isLandEnemyKind(ek);
            let ex = lx + randRange(-5, 5);
            let ez = lz + randRange(-5, 5);
            let ewx: number | undefined;
            let ewz: number | undefined;
            if (isBird) {
              // Spawn flying birds on a clear outer orbit or validated clear perch — NEVER inside radar tower base!
              const ang = (ei + 0.35) * 2.1;
              const perch = findSafeIslandPerchPoint(isl, BIRD_PERCH_MIN_CLEARANCE, ang);
              const orbitR = getIslandCollider(isl).coreRadius + 4.5;
              ewx = perch ? perch.wx : isl.wx + Math.cos(ang) * orbitR;
              ewz = perch ? perch.wz : isl.wz + Math.sin(ang) * orbitR;
              const eloc = oceanWorldToLocal(ewx, ewz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
              ex = eloc.lx;
              ez = eloc.lz;
            } else if (isLand) {
              // Land animals spawn deterministically INSIDE the island dry-land core (never in surf/ocean)
              const col = getIslandCollider(isl);
              const ang = (ei + 0.35) * 2.1;
              const rr = Math.max(0.9, col.coreRadius * 0.48);
              ewx = isl.wx + Math.cos(ang) * rr;
              ewz = isl.wz + Math.sin(ang) * rr;
              const eloc = oceanWorldToLocal(ewx, ewz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
              ex = eloc.lx;
              ez = eloc.lz;
            }
            this.enemies.push({
              id: this.nextEnemyId++,
              kind: ek,
              islandId: isl.id,
              x: ex,
              z: ez,
              wx: ewx,
              wz: ewz,
              birdState: isBird ? 'cruise' : undefined,
              orbitAngle: isBird ? (ei + 0.35) * 2.1 : undefined,
              hp: ed.hp,
              maxHp: ed.hp,
              phase: 'patrol',
              timer: isBird ? 4.5 : 1,
              facingX: 1,
              hitFlash: 0,
              isBoss: Boolean(ed.isBoss),
              targetPlayerId: null,
              submerged: Boolean(ed.submerged),
            });
          }
          if (ch.bossKind) {
            this.emitEvent({
              kind: 'bossSpawn',
              x: lx,
              z: lz,
              text: `警告：${ENEMIES[ch.bossKind].name} 现身!`,
              color: '#e06c5c',
            });
          }
        } else if (
          !isl.storyId &&
          !isl.bossSpawned &&
          (BIOMES[isl.biome].enemies.length > 0 || BIOMES[isl.biome].hasReefPuffer)
        ) {
          isl.bossSpawned = true;
          const biomeEnemies = BIOMES[isl.biome].enemies;
          for (let ei = 0; ei < biomeEnemies.length; ei++) {
            const ek = biomeEnemies[ei];
            const ed = ENEMIES[ek];
            const isBird = ek === 'screecher';
            const isLand = isLandEnemyKind(ek);
            const ang = (ei / Math.max(1, biomeEnemies.length)) * Math.PI * 2 + 0.8;
            const er = isBird
              ? getIslandCollider(isl).coreRadius + 4.5
              : isl.radius * (isLand ? 0.42 : 0.48);
            const ewx = isl.wx + Math.cos(ang) * er;
            const ewz = isl.wz + Math.sin(ang) * er;
            const eloc = oceanWorldToLocal(ewx, ewz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
            this.enemies.push({
              id: this.nextEnemyId++,
              kind: ek,
              islandId: isl.id,
              x: eloc.lx,
              z: eloc.lz,
              wx: isBird || isLand ? ewx : undefined,
              wz: isBird || isLand ? ewz : undefined,
              birdState: isBird ? 'cruise' : undefined,
              orbitAngle: isBird ? ang : undefined,
              hp: ed.hp,
              maxHp: ed.hp,
              phase: 'patrol',
              timer: isBird ? 4.0 : 1.2,
              facingX: 1,
              hitFlash: 0,
              isBoss: false,
              targetPlayerId: null,
              submerged: Boolean(ed.submerged),
            });
          }
          // Spawn reef Pufferfish in underwater diving zone on large tropical & evergreen islands!
          if (BIOMES[isl.biome].hasReefPuffer) {
            const ed = ENEMIES.puffer;
            const pAng = ((isl.seed % 360) * Math.PI) / 180 + Math.PI * 0.75;
            const pr = isl.radius + 4.8;
            const ewx = isl.wx + Math.cos(pAng) * pr;
            const ewz = isl.wz + Math.sin(pAng) * pr;
            const eloc = oceanWorldToLocal(ewx, ewz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
            this.enemies.push({
              id: this.nextEnemyId++,
              kind: 'puffer',
              islandId: isl.id,
              x: eloc.lx,
              z: eloc.lz,
              hp: ed.hp,
              maxHp: ed.hp,
              phase: 'patrol',
              timer: 1.4,
              facingX: 1,
              hitFlash: 0,
              isBoss: false,
              targetPlayerId: null,
              submerged: true,
            });
          }
        }
      }
    }

    // Sync world animals to raft-local display coordinates when not yet on raft
    for (const a of this.animals) {
      if (!a.onRaft && !a.carriedBy) {
        const loc = oceanWorldToLocal(a.wx, a.wz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
        a.x = loc.lx;
        a.z = loc.lz;
      }
    }
  }

  private updateSharkBaits(dt: number): void {
    for (let i = this.sharkBaits.length - 1; i >= 0; i--) {
      this.sharkBaits[i].ttl -= dt;
      if (this.sharkBaits[i].ttl <= 0) {
        this.sharkBaits.splice(i, 1);
      }
    }
  }

  private updateDebris(dt: number): void {
    const activePlayers = Math.max(1, this.players.size);
    const rateScale = ECONOMY_CONFIG.getSpawnRateScale(activePlayers);
    this.debrisSpawnTimer += dt * rateScale;

    const flow = this.computeDebrisFlowLocal();
    const flowMag = hypot2(flow.fx, flow.fz) || 1;
    const ux = flow.fx / flowMag;
    const uz = flow.fz / flowMag;
    const perpX = -uz;
    const perpZ = ux;

    // Broadphase nearby islands once per tick for debris spawn & deflection
    const nearbyColliders = collectNearbyIslandColliders(this.nav, this.islands, 55);

    if (this.debrisSpawnTimer >= this.nextSpawnInterval) {
      this.debrisSpawnTimer = 0;
      this.nextSpawnInterval = randRange(
        ECONOMY_CONFIG.SPAWN_INTERVAL_MIN,
        ECONOMY_CONFIG.SPAWN_INTERVAL_MAX
      );
      if (this.debris.length < ECONOMY_CONFIG.MAX_DEBRIS_ON_SCREEN) {
        const batch =
          Math.random() < 0.35 ? ECONOMY_CONFIG.SPAWN_BATCH_MAX : ECONOMY_CONFIG.SPAWN_BATCH_MIN;
        for (let i = 0; i < batch && this.debris.length < ECONOMY_CONFIG.MAX_DEBRIS_ON_SCREEN; i++) {
          for (let attempt = 0; attempt < 4; attempt++) {
            const spawnDist = 22 + randRange(-2.5, 2.5);
            const spread = randRange(-ECONOMY_CONFIG.DRIFT_SPREAD_X, ECONOMY_CONFIG.DRIFT_SPREAD_X);
            const sx = -ux * spawnDist + perpX * spread;
            const sz = -uz * spawnDist + perpZ * spread;
            const wp = localToOceanWorld(sx, sz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
            if (!isPointInsideIslandCore(wp.wx, wp.wz, this.islands, 1.5)) {
              this.spawnDebrisAt(this.rollDebrisKind(), sx, sz);
              break;
            }
          }
        }
      }
    }

    // Cache open collection nets once per tick (reduces O(D*T) to O(T + D*N))
    const openNets: Array<{ tile: TileState; wx: number; wz: number; cap: number }> = [];
    for (const t of this.tiles.values()) {
      if (t.station !== 'net' && t.station !== 'netAdv') continue;
      const cap = t.station === 'netAdv' ? ECONOMY_CONFIG.NET_ADV_CAPACITY : ECONOMY_CONFIG.NET_CAPACITY;
      if (t.stationLoot.length < cap) {
        const wc = tileToWorld(t.gx, t.gz);
        openNets.push({ tile: t, wx: wc.x, wz: wc.z, cap });
      }
    }

    const blend = Math.min(1, dt * 2.2);
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      // Unified 180s natural lifetime for all player-dropped items (preserves quantity conservation).
      if (typeof d.expireAt === 'number' && Number.isFinite(d.expireAt) && this.time >= d.expireAt) {
        this.removeDebrisHookRefs(d.id);
        this.debris.splice(i, 1);
        continue;
      }
      if (d.grounded) {
        d.vx = 0;
        d.vz = 0;
        if (d.worldLocked && Number.isFinite(d.worldX) && Number.isFinite(d.worldZ)) {
          const loc = oceanWorldToLocal(d.worldX as number, d.worldZ as number, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
          d.x = loc.lx;
          d.z = loc.lz;
        }
        if (d.spawnBounce > 0) d.spawnBounce = Math.max(0, d.spawnBounce - dt * 1.4);
        continue;
      }
      if (d.hookedBy) {
        const holder = this.players.get(d.hookedBy);
        if (
          !holder ||
          holder.downed ||
          holder.hook.phase !== 'reeling' ||
          !holder.hook.snaggedIds.includes(d.id)
        ) {
          d.hookedBy = null;
        }
      }
      if (d.spawnBounce > 0) d.spawnBounce = Math.max(0, d.spawnBounce - dt * 1.4);
      if (!d.hookedBy) {
        // Continuously couple debris velocity to wind/current & raft speed (even while anchored!)
        d.vx += (flow.fx - d.vx) * blend;
        d.vz += (flow.fz - d.vz) * blend;
        d.x += d.vx * dt;
        d.z += d.vz * dt;
        d.rot += dt * 0.16 * Math.sin(this.time + d.swayPhase);

        // Enforce island boundary deflection / shore ejection / stranded recycling (never clip through islands!)
        const islandOutcome = resolveDebrisIslandCollision(d, this.nav, nearbyColliders, flow, dt);
        if (islandOutcome === 'recycle' && d.itemId === undefined) {
          this.debris.splice(i, 1);
          continue;
        }

        // Nets (regular & advanced) intercept wild ocean debris only; dropped items remain hook/body pickup!
        let caughtByNet = false;
        if (d.itemId === undefined) for (let ni = 0; ni < openNets.length; ni++) {
          const net = openNets[ni];
          if (net.tile.stationLoot.length >= net.cap) continue;
          if (hypot2(d.x - net.wx, d.z - net.wz) <= ECONOMY_CONFIG.NET_INTERCEPT_RADIUS) {
            net.tile.stationLoot.push(d.kind);
            net.tile.stationCount = net.tile.stationLoot.length;
            net.tile.stationState = 'ready';
            this.emitEvent({ kind: 'netCatch', x: net.wx, z: net.wz, text: '收集网+1', color: '#9ab09e' });
            this.debris.splice(i, 1);
            caughtByNet = true;
            break;
          }
        }
        if (caughtByNet) continue;

      }
      const downstreamDot = d.x * ux + d.z * uz;
      if (
        i < this.debris.length &&
        this.debris[i]?.id === d.id &&
        d.itemId === undefined &&
        (downstreamDot > 26 || hypot2(d.x, d.z) > 42)
      ) {
        this.debris.splice(i, 1);
      }
    }
  }

  private updateStations(dt: number): void {
    for (const t of this.tiles.values()) {
      if (t.hitFlash > 0) t.hitFlash = Math.max(0, t.hitFlash - dt);
      if (t.shakeTimer > 0) t.shakeTimer = Math.max(0, t.shakeTimer - dt);

      // Solar advanced purifier auto-distills without fuel
      if (t.station === 'purifierAdv' && t.stationState === 'idle' && t.stationWater < 100) {
        t.stationState = 'working';
        t.stationTimer = SURVIVAL_CONFIG.PURIFIER_ADV_DISTILL_TIME;
      }

      if (t.stationState !== 'working') continue;

      if (t.station === 'grill' || t.station === 'grillAdv' || t.station === 'electricGrill') {
        const isElec = t.station === 'electricGrill';
        if (isElec) {
          if (t.stationBattery <= 0) continue;
          const drainScale = t.stationLabel === 'batteryAdv' ? 0.35 : 1.0;
          t.stationBattery = Math.max(0, t.stationBattery - dt * 0.65 * drainScale);
        }
        const dur =
          t.station === 'electricGrill'
            ? SURVIVAL_CONFIG.GRILL_ELECTRIC_COOK_TIME
            : t.station === 'grillAdv'
              ? SURVIVAL_CONFIG.GRILL_ADV_COOK_TIME
              : SURVIVAL_CONFIG.GRILL_COOK_TIME;
        t.stationTimer -= dt;
        t.stationProgress = clamp(1 - t.stationTimer / dur, 0, 1);
        if (t.stationTimer <= 0) {
          t.stationTimer = 0;
          t.stationProgress = 1;
          t.stationState = 'ready';
          const wc = tileToWorld(t.gx, t.gz);
          this.emitEvent({ kind: 'cookDone', x: wc.x, z: wc.z, text: '烤熟了!', color: '#e8b45c' });
        }
      } else if (t.station === 'purifier' || t.station === 'purifierAdv') {
        const dur =
          t.station === 'purifierAdv'
            ? SURVIVAL_CONFIG.PURIFIER_ADV_DISTILL_TIME
            : SURVIVAL_CONFIG.PURIFIER_DISTILL_TIME;
        t.stationTimer -= dt;
        t.stationProgress = clamp(1 - t.stationTimer / dur, 0, 1);
        if (t.stationTimer <= 0) {
          t.stationTimer = 0;
          t.stationProgress = 1;
          t.stationState = 'ready';
          t.stationWater = Math.min(100, t.stationWater + 34);
          const wc = tileToWorld(t.gx, t.gz);
          this.emitEvent({ kind: 'purifyDone', x: wc.x, z: wc.z, text: '淡水就绪!', color: '#8ac2d4' });
        }
      } else if (t.station === 'smelter' || t.station === 'electricSmelter') {
        const isElec = t.station === 'electricSmelter';
        if (isElec) {
          if (t.stationBattery <= 0) continue;
          const drainScale = t.stationLabel === 'batteryAdv' ? 0.35 : 1.0;
          t.stationBattery = Math.max(0, t.stationBattery - dt * 0.75 * drainScale);
        }
        const rec = t.stationRecipe ? SMELTER_RECIPES[t.stationRecipe as SmelterRecipeId] : null;
        if (!rec) {
          t.stationState = 'idle';
          continue;
        }
        const mult = isElec ? 1.8 : 1.0;
        t.stationTimer -= dt * mult;
        t.stationProgress = clamp(1 - t.stationTimer / rec.duration, 0, 1);
        if (t.stationTimer <= 0) {
          t.stationTimer = 0;
          t.stationProgress = 1;
          t.stationState = 'ready';
          const wc = tileToWorld(t.gx, t.gz);
          this.emitEvent({ kind: 'smeltDone', x: wc.x, z: wc.z, text: `${rec.name}就绪!`, color: '#d9e3eb' });
        }
      } else if (t.station === 'cookingPot' || t.station === 'juicer') {
        const rec = COOKING_RECIPES.find((r) => r.id === t.stationRecipe);
        if (!rec) {
          t.stationState = 'idle';
          continue;
        }
        t.stationTimer -= dt;
        t.stationProgress = clamp(1 - t.stationTimer / rec.duration, 0, 1);
        if (t.stationTimer <= 0) {
          t.stationTimer = 0;
          t.stationProgress = 1;
          t.stationState = 'ready';
          const wc = tileToWorld(t.gx, t.gz);
          this.emitEvent({ kind: 'cookDone', x: wc.x, z: wc.z, text: `${rec.name}完成!`, color: '#f0cf6e' });
        }
      } else if (t.station === 'biofuelRefiner' || t.station === 'biofuelRefinerAdv') {
        const isAdv = t.station === 'biofuelRefinerAdv';
        if (isAdv) {
          if (t.stationBattery <= 0) continue;
          const drainScale = t.stationLabel === 'batteryAdv' ? 0.35 : 1.0;
          t.stationBattery = Math.max(0, t.stationBattery - dt * 0.55 * drainScale);
        }
        t.stationTimer -= dt * (isAdv ? 1.8 : 1.0);
        t.stationProgress = clamp(1 - t.stationTimer / 14, 0, 1);
        if (t.stationTimer <= 0) {
          t.stationTimer = 0;
          t.stationProgress = 1;
          t.stationState = 'ready';
          t.stationCount = Math.max(1, t.stationCount);
        }
      }
    }
  }

  private updatePlayers(dt: number): void {
    const diff = DIFFICULTY_CONFIGS[this.difficulty];
    for (const p of this.players.values()) {
      if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);
      if (p.spearSwing > 0) p.spearSwing = Math.max(0, p.spearSwing - dt);
      if (p.spearCooldown > 0) p.spearCooldown = Math.max(0, p.spearCooldown - dt);
      if (p.eatFlash > 0) p.eatFlash = Math.max(0, p.eatFlash - dt);
      if (p.drinkFlash > 0) p.drinkFlash = Math.max(0, p.drinkFlash - dt);

      if (p.openChestKey && !this.isChestKeyUsable(p.openChestKey)) {
        p.openChestKey = null;
      }

      // Fishing bobber timer
      if (p.fishing.active) {
        if (p.fishing.phase === 'waiting') {
          p.fishing.timer -= dt;
          if (p.fishing.timer <= 0) {
            p.fishing.phase = 'bite';
            p.fishing.biteWindow = 2.6;
            this.emitEvent({ kind: 'fishBite', x: p.fishing.bobberX, z: p.fishing.bobberZ, text: '咬钩了! 左键收竿', color: '#f0cf6e', playerId: p.id });
          }
        } else if (p.fishing.phase === 'bite') {
          p.fishing.biteWindow -= dt;
          if (p.fishing.biteWindow <= 0) {
            p.fishing.active = false;
            p.fishing.phase = 'none';
          }
        }
      }

      // Zipline traversal
      if (p.ziplineRide) {
        const from = this.tiles.get(p.ziplineRide.fromKey);
        const to = this.tiles.get(p.ziplineRide.toKey);
        if (!from || !to) {
          p.ziplineRide = null;
        } else {
          p.ziplineRide.t += dt * 1.6;
          const a = tileToWorld(from.gx, from.gz);
          const b = tileToWorld(to.gx, to.gz);
          p.x = a.x + (b.x - a.x) * Math.min(1, p.ziplineRide.t);
          p.z = a.z + (b.z - a.z) * Math.min(1, p.ziplineRide.t);
          if (p.ziplineRide.t >= 1) {
            p.ziplineRide = null;
          }
        }
      }

      // Downed rescue & fixed-countdown raft respawn progress
      if ((p.invulnTimer ?? 0) > 0) {
        p.invulnTimer = Math.max(0, (p.invulnTimer ?? 0) - dt);
      }
      if (p.downed) {
        p.vx = 0;
        p.vz = 0;
        p.diving = false;
        let beingRevived = false;
        for (const other of this.players.values()) {
          if (other.id === p.id || other.downed) continue;
          if (hypot2(other.x - p.x, other.z - p.z) <= REVIVE_RADIUS && other.input.interactHeld) {
            beingRevived = true;
            break;
          }
        }
        if (beingRevived) {
          p.reviveProgress = Math.min(1, p.reviveProgress + dt / REVIVE_TIME);
          if (p.reviveProgress >= 1) {
            p.downed = false;
            p.reviveProgress = 0;
            p.respawnTimer = 0;
            p.invulnTimer = SURVIVAL_CONFIG.RESPAWN_INVULN_SECONDS;
            p.hp = 50;
            p.hunger = Math.max(40, p.hunger);
            p.thirst = Math.max(40, p.thirst);
            this.emitEvent({ kind: 'playerRevive', x: p.x, z: p.z, text: `${p.name} 已获救!`, color: '#8ac46c', playerId: p.id });
          }
        } else {
          p.reviveProgress = Math.max(0, p.reviveProgress - dt * 0.4);
        }
        // Individual fixed-countdown respawn (when not in collective team-wipe countdown)
        if (p.downed && this.wipeRespawnTimer <= 0) {
          p.respawnTimer = Math.max(0, (p.respawnTimer ?? SURVIVAL_CONFIG.RESPAWN_COUNTDOWN_SECONDS) - dt);
          if (p.respawnTimer <= 0) {
            this.respawnPlayerOnRaft(p, true);
          }
        }
        continue;
      }

      // Unified shared movement + collision solver (identical to client-side prediction!)
      // Players on dry islands move strictly in stationary ocean-world space so raft drift never leaks in.
      const blockedMove = Boolean(p.openChestKey || p.openPanel !== 'none' || p.ziplineRide);
      const getTileFn = (gx: number, gz: number, fl: FloorLevel) => this.tiles.get(tileKey(gx, gz, fl));

      const applySingleMoveStep = (mx: number, mz: number, stepDt: number): boolean => {
        const curTile = this.getTileAtWorld(p.x, p.z, p.floor);
        const dryIsl =
          !curTile && p.floor === 0 && !p.diving
            ? getDryIslandAtLocal(p.x, p.z, this.nav, this.islands)
            : null;

        if (dryIsl !== null) {
          let curWx: number;
          let curWz: number;
          if (p.onIslandId === dryIsl.island.id && p.worldX !== undefined && p.worldZ !== undefined) {
            const checkLoc = oceanWorldToLocal(p.worldX, p.worldZ, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
            if (hypot2(checkLoc.lx - p.x, checkLoc.lz - p.z) < 0.25) {
              curWx = p.worldX;
              curWz = p.worldZ;
            } else {
              const wp = localToOceanWorld(p.x, p.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
              curWx = wp.wx;
              curWz = wp.wz;
            }
          } else {
            const wp = localToOceanWorld(p.x, p.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
            curWx = wp.wx;
            curWz = wp.wz;
          }

          const wres = resolvePlayerMovementWorldShared({
            wx: curWx,
            wz: curWz,
            mx: blockedMove ? 0 : mx,
            mz: blockedMove ? 0 : mz,
            raftHeading: this.nav.raftHeading,
            dt: stepDt,
            nav: this.nav,
            islands: this.islands,
            getTile: getTileFn,
          });
          p.x = wres.x;
          p.z = wres.z;
          p.vx = wres.vx;
          p.vz = wres.vz;
          p.floor = wres.floor;
          p.inWater = wres.inWater;
          p.diving = wres.diving;
          p.surface = wres.surface;
          p.onIslandId = wres.onIsland ? wres.onIsland.island.id : null;
          p.worldX = wres.wx;
          p.worldZ = wres.wz;
          return wres.moved;
        }

        const moveRes = resolvePlayerMovementShared({
          x: p.x,
          z: p.z,
          floor: p.floor,
          diving: p.diving,
          mx: blockedMove ? 0 : mx,
          mz: blockedMove ? 0 : mz,
          diveHeld: false,
          equipment: p.equipment,
          dt: stepDt,
          nav: this.nav,
          islands: this.islands,
          getTile: getTileFn,
        });
        p.x = moveRes.x;
        p.z = moveRes.z;
        p.vx = moveRes.vx;
        p.vz = moveRes.vz;
        p.floor = moveRes.floor;
        p.inWater = moveRes.inWater;
        p.diving = moveRes.diving;
        p.surface = moveRes.surface;
        p.onIslandId = moveRes.onIsland ? moveRes.onIsland.island.id : null;
        const wp = localToOceanWorld(p.x, p.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
        p.worldX = wp.wx;
        p.worldZ = wp.wz;
        return moveRes.moved;
      };

      if (p.usesInputSeq) {
        if (p.inputQueue.length > 0) {
          let budgetLeft = MAX_TICK_INPUT_DT_BUDGET;
          let processedAny = false;
          while (p.inputQueue.length > 0) {
            const next = p.inputQueue[0];
            if (next.dt > 0 && processedAny && next.dt > budgetLeft + 1e-4) {
              break;
            }
            p.inputQueue.shift();
            processedAny = true;
            const effDt = Math.min(next.dt, Math.max(0, budgetLeft));
            const prevAck = p.lastProcessedInput ?? 0;
            const seqGap = prevAck > 0 ? next.seq - prevAck - 1 : 0;
            const wasMovingPrev = hypot2(p.lastProcessedMx, p.lastProcessedMz) > 0.01;
            const isMovingNow = hypot2(next.mx, next.mz) > 0.01;

            if (effDt > 0 && isMovingNow) {
              // If a single moving packet was dropped in transit while holding identical direction,
              // conceal up to 1 lost frame cleanly within the anti-cheat tick dt budget!
              let simDt = effDt;
              if (
                seqGap >= 1 &&
                Math.abs(next.mx - p.lastProcessedMx) < 0.05 &&
                Math.abs(next.mz - p.lastProcessedMz) < 0.05
              ) {
                const concealDt = Math.min(next.dt, Math.max(0, budgetLeft - effDt));
                simDt = effDt + concealDt;
              }
              budgetLeft -= simDt;
              const moved = applySingleMoveStep(next.mx, next.mz, simDt);
              if (moved) {
                p.walkPhase += simDt * (p.inWater ? 5.5 : 8.5);
                if (Math.abs(next.mx) > 0.1) p.facingX = next.mx >= 0 ? 1 : -1;
              }
              p.lastProcessedMx = next.mx;
              p.lastProcessedMz = next.mz;
            } else {
              // Stop packet (mx=0, mz=0) or dt=0 edge notify:
              // If jitter caused this packet to overtake the previous moving packet (seqGap >= 1),
              // apply at most 1 final moving frame before applying the edge state so position matches client!
              if (seqGap >= 1 && wasMovingPrev && budgetLeft >= DT_FIXED - 1e-4) {
                const concealDt = Math.min(DT_FIXED, budgetLeft);
                budgetLeft -= concealDt;
                applySingleMoveStep(p.lastProcessedMx, p.lastProcessedMz, concealDt);
              }
              applySingleMoveStep(0, 0, 0);
              if (!isMovingNow) {
                p.vx = 0;
                p.vz = 0;
              }
              p.lastProcessedMx = next.mx;
              p.lastProcessedMz = next.mz;
            }
            // Truthfully acknowledge this exact seq ONLY after simulating it!
            if (next.seq > (p.lastProcessedInput ?? 0)) {
              p.lastProcessedInput = next.seq;
              p.lastAckSeq = next.seq;
            }
          }
        } else {
          // No queued input arrived this tick: keep surface state fresh without fabricating phantom steps!
          applySingleMoveStep(0, 0, 0);
          if (hypot2(p.input.mx, p.input.mz) <= 0.01) {
            p.vx = 0;
            p.vz = 0;
          }
        }
      } else {
        const moved = applySingleMoveStep(p.input.mx, p.input.mz, dt);
        if (moved) {
          p.walkPhase += dt * (p.inWater ? 5.5 : 8.5);
          if (Math.abs(p.input.mx) > 0.1) p.facingX = p.input.mx >= 0 ? 1 : -1;
        }
      }

      // Diving oxygen
      stepPlayerOxygen(p, dt);

      // Carry animal & downed teammate sync
      if (p.carryingAnimalId !== null) {
        const anim = this.animals.find((a) => a.id === p.carryingAnimalId);
        if (anim) {
          anim.x = p.x + p.facingX * 0.7;
          anim.z = p.z - 0.1;
        }
      }
      if (p.carryingPlayerId !== null) {
        const carried = this.players.get(p.carryingPlayerId);
        if (!carried || !carried.downed) {
          p.carryingPlayerId = null;
        } else {
          carried.x = p.x;
          carried.z = p.z;
          carried.floor = p.floor;
        }
      }

      // Golden bonus saturation absorbs hunger/thirst drain first!
      if (this.debugFlags.lockVitals) {
        p.hunger = SURVIVAL_CONFIG.PLAYER_MAX_HUNGER;
        p.thirst = SURVIVAL_CONFIG.PLAYER_MAX_THIRST;
        p.oxygen = p.maxOxygen;
        p.hp = p.maxHp;
        p.downed = false;
      } else {
        const hDrain = SURVIVAL_CONFIG.HUNGER_DRAIN_PER_SEC * diff.hungerDrainMult * dt;
        if (p.bonusHunger > 0) p.bonusHunger = Math.max(0, p.bonusHunger - hDrain);
        else p.hunger = Math.max(0, p.hunger - hDrain);

        const tDrain = SURVIVAL_CONFIG.THIRST_DRAIN_PER_SEC * diff.thirstDrainMult * dt;
        if (p.bonusThirst > 0) p.bonusThirst = Math.max(0, p.bonusThirst - tDrain);
        else p.thirst = Math.max(0, p.thirst - tDrain);

        if (diff.hungerDrainMult > 0 && (p.invulnTimer ?? 0) <= 0) {
          if (p.hunger <= 0) p.hp -= SURVIVAL_CONFIG.STARVE_HP_DRAIN_PER_SEC * dt;
          if (p.thirst <= 0) p.hp -= SURVIVAL_CONFIG.DEHYDRATE_HP_DRAIN_PER_SEC * dt;
        }
      }
      if (this.debugFlags.godMode) {
        p.hp = p.maxHp;
      } else if (
        p.hp > 0 &&
        p.hunger >= SURVIVAL_CONFIG.REGEN_THRESHOLD &&
        p.thirst >= SURVIVAL_CONFIG.REGEN_THRESHOLD
      ) {
        p.hp = Math.min(p.maxHp, p.hp + SURVIVAL_CONFIG.REGEN_HP_PER_SEC * dt);
      }

      if (p.hp <= 0) {
        p.hp = 0;
        p.downed = true;
        p.reviveProgress = 0;
        p.respawnTimer = SURVIVAL_CONFIG.RESPAWN_COUNTDOWN_SECONDS;
        p.pendingHookCast = false;
        this.releaseHookItems(p);
        p.hook.phase = 'idle';
        p.hook.charge = 0;
        this.emitEvent({
          kind: 'playerDown',
          x: p.x,
          z: p.z,
          text: `${p.name} 倒下了! ${Math.ceil(p.respawnTimer)} 秒后于木筏复活`,
          color: '#d45a4c',
          playerId: p.id,
        });
      }

      // Metal detector signal
      p.detectorSignal = computeMetalDetectorSignal(p, this.islands, this.nav);
      if (p.detectorSignal > 0) {
        p.detectorBeepTimer -= dt;
        const interval = p.detectorSignal >= 1 ? 0.25 : p.detectorSignal >= 0.65 ? 0.55 : 1.0;
        if (p.detectorBeepTimer <= 0) {
          p.detectorBeepTimer = interval;
          this.emitEvent({ kind: 'detectorBeep', x: p.x, z: p.z, playerId: p.id });
        }
      }

      // Hook update
      this.updatePlayerHook(p, dt);
    }
  }

  private releaseHookItems(p: InternalPlayer): void {
    for (const d of this.debris) {
      if (d.hookedBy === p.id) d.hookedBy = null;
    }
    p.hook.snaggedIds = [];
  }

  private launchPlayerHook(
    p: InternalPlayer,
    heldHookId: 'hookPlastic' | 'hookScrap' | 'hookTitanium',
    aimX: number,
    aimZ: number
  ): void {
    const h = p.hook;
    const dist = getHookThrowDistance(heldHookId, h.charge);
    const ang = Math.atan2(aimZ - p.z, aimX - p.x);
    h.startX = p.x;
    h.startZ = p.z;
    h.targetX = p.x + Math.cos(ang) * dist;
    h.targetZ = p.z + Math.sin(ang) * dist;
    h.flightT = 0;
    h.flightDuration = getHookFlightDuration(heldHookId, dist);
    h.x = p.x;
    h.y = 0.72;
    h.z = p.z;
    h.phase = 'flying';
    h.snaggedIds = [];
  }

  private updatePlayerHook(p: InternalPlayer, dt: number): void {
    const h = p.hook;
    const heldHookId = this.getHeldHookId(p);
    const holding = Boolean(heldHookId) && p.buildMode === 'none' && p.input.hookHeld && !p.downed && !p.openChestKey;
    const stat = HOOK_STATS[heldHookId ?? 'hookPlastic'];

    if (p.diveMineCooldown > 0) p.diveMineCooldown = Math.max(0, p.diveMineCooldown - dt);

    // Underwater hook hold: harvest submerged reef resources directly!
    if (p.diving && holding) {
      p.pendingHookCast = false;
      if (h.phase !== 'idle') {
        this.releaseHookItems(p);
        h.phase = 'idle';
        h.charge = 0;
      }
      if (p.diveMineCooldown <= 0) {
        if (this.tryDiveHookHarvest(p)) {
          p.diveMineCooldown = 0.55;
        }
      }
      return;
    }

    if (h.phase === 'idle') {
      h.x = p.x;
      h.y = 0.72;
      h.z = p.z;
      if (holding) {
        p.pendingHookCast = false;
        h.castId = (h.castId ?? 0) + 1;
        h.phase = 'charging';
        h.charge = 0.08;
      } else if (
        p.pendingHookCast &&
        heldHookId &&
        p.buildMode === 'none' &&
        !p.downed &&
        !p.openChestKey &&
        !p.diving
      ) {
        // Consume quick-tap latch (press + release inside a single 50ms tick)
        const ax = p.pendingHookAimX;
        const az = p.pendingHookAimZ;
        p.pendingHookCast = false;
        h.castId = (h.castId ?? 0) + 1;
        h.charge = 0.08;
        this.launchPlayerHook(p, heldHookId, ax, az);
      } else {
        p.pendingHookCast = false;
      }
      return;
    }

    if (h.phase === 'charging') {
      if (!heldHookId || p.buildMode !== 'none') {
        p.pendingHookCast = false;
        h.phase = 'idle';
        h.charge = 0;
        return;
      }
      h.x = p.x;
      h.z = p.z;
      if (holding) {
        h.charge = advanceHookCharge(heldHookId, h.charge, dt);
      } else {
        this.launchPlayerHook(p, heldHookId, p.input.aimX, p.input.aimZ);
      }
      return;
    }

    if (h.phase === 'flying') {
      h.flightT += dt / h.flightDuration;
      const t = Math.min(1, h.flightT);
      h.x = h.startX + (h.targetX - h.startX) * t;
      h.z = h.startZ + (h.targetZ - h.startZ) * t;
      const flightDist = hypot2(h.targetX - h.startX, h.targetZ - h.startZ);
      h.y = sampleHookFlightHeight(t, getHookArcHeight(flightDist), 0.72, 0.1);
      if (t >= 1) {
        h.y = 0.1;
        h.phase = 'reeling';
        this.emitEvent({ kind: 'splash', x: h.x, z: h.z, playerId: p.id });
      }
      return;
    }

    if (h.phase === 'reeling') {
      const dx = p.x - h.x;
      const dz = p.z - h.z;
      const dist = hypot2(dx, dz) || 1;
      const reelSpeed = holding ? stat.fastReelSpeed : stat.reelSpeed;
      const move = Math.min(dist, reelSpeed * dt);
      h.x += (dx / dist) * move;
      h.z += (dz / dist) * move;
      h.y = 0.15;

      // Snag ocean debris
      if (h.snaggedIds.length < stat.maxSnag) {
        for (const d of this.debris) {
          if (d.hookedBy || d.grounded) continue;
          if (hypot2(d.x - h.x, d.z - h.z) <= stat.snagRadius) {
            d.hookedBy = p.id;
            h.snaggedIds.push(d.id);
            if (h.snaggedIds.length >= stat.maxSnag) break;
          }
        }
      }

      for (const sid of h.snaggedIds) {
        const d = this.debris.find((it) => it.id === sid);
        if (d) {
          d.x = h.x;
          d.z = h.z;
          // Keep reeled debris outside solid island cores if player is not standing on that island
          const wp = localToOceanWorld(d.x, d.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
          const hitIsl = isPointInsideIslandCore(wp.wx, wp.wz, this.islands, 0.35);
          if (hitIsl && this.getDryIslandUnder(p.x, p.z)?.id !== hitIsl.id) {
            const col = getIslandCollider(hitIsl);
            const ox = wp.wx - col.wx;
            const oz = wp.wz - col.wz;
            const od = hypot2(ox, oz) || 1;
            const outR = Math.max(col.coreRadius, col.visualRadius) + 0.55;
            const loc = oceanWorldToLocal(
              col.wx + (ox / od) * outR,
              col.wz + (oz / od) * outR,
              this.nav.raftX,
              this.nav.raftZ,
              this.nav.raftHeading
            );
            d.x = loc.lx;
            d.z = loc.lz;
            h.x = loc.lx;
            h.z = loc.lz;
          }
        }
      }

      if (dist <= 1.25) {
        const collectedAny = h.snaggedIds.length > 0;
        for (const sid of h.snaggedIds) {
          const idx = this.debris.findIndex((it) => it.id === sid);
          if (idx !== -1) {
            const item = this.debris[idx];
            if (this.tryCollectDebris(p, item)) {
              this.debris.splice(idx, 1);
            } else {
              item.hookedBy = null;
            }
          }
        }
        h.snaggedIds = [];
        h.phase = 'idle';
        h.charge = 0;
        if (collectedAny && heldHookId) {
          this.damageToolInSlot(p, p.selectedHotbar, 1);
        }
        // Zero-gap seamless auto-chain: if player is still holding LMB with a valid hook, start next cast immediately
        const remainingHookId = this.getHeldHookId(p);
        if (
          remainingHookId &&
          p.buildMode === 'none' &&
          p.input.hookHeld &&
          !p.downed &&
          !p.openChestKey &&
          !p.diving
        ) {
          p.pendingHookCast = false;
          h.castId = (h.castId ?? 0) + 1;
          h.phase = 'charging';
          h.charge = 0.08;
          h.x = p.x;
          h.y = 0.72;
          h.z = p.z;
        }
      }
    }
  }

  private tryDemolish(
    p: InternalPlayer,
    gx: number,
    gz: number,
    floor: FloorLevel = 0,
    edge?: WallEdge
  ): void {
    const key = tileKey(gx, gz, floor);
    const tile = this.tiles.get(key);
    const existingWalls = tile ? getEdgeWallEntries(tile) : [];
    // Cancel active blueprint sitting at this grid slot first (full 100% refund!)
    const bpHere = this.findActiveBlueprintAt(gx, gz, floor);
    if (
      bpHere &&
      (!tile ||
        (!tile.station && existingWalls.length === 0) ||
        getBlueprintLayer(bpHere.itemId) === 'foundation')
    ) {
      this.tryCancelBlueprint(p, bpHere);
      return;
    }
    if (!tile) {
      this.emitDenied(p, '这里没有可拆除的建筑');
      return;
    }
    const wc = tileToWorld(gx, gz);
    const targetedWall = edge !== undefined ? getEdgeWall(tile, edge) : null;
    if (edge !== undefined && targetedWall) {
      if (
        isSupportingWallKind(targetedWall.kind) &&
        tile.floor === 0 &&
        this.tiles.has(tileKey(gx, gz, 1)) &&
        !tileProvidesElevatedSupport(tile, { ignoreEdge: edge })
      ) {
        this.emitDenied(p, '上方 2F 楼板依赖此支撑，请先拆除 2F 楼板', wc.x, wc.z);
        return;
      }
      const removed = removeEdgeWall(tile, edge);
      if (removed) {
        const refund = computeDemolishRefund(COSTS[removed.kind]);
        for (const [id, qty] of Object.entries(refund) as Array<[ItemId, number]>) {
          insertIntoSlots(p.inventory, id, qty);
        }
        this.tilesVersion += 1;
        this.emitEvent({
          kind: 'demolish',
          x: wc.x,
          z: wc.z,
          text: `已拆除${STATION_META[removed.kind].name} (返50%)`,
          color: '#d4ab6a',
          playerId: p.id,
        });
        return;
      }
    }
    if (tile.station) {
      if (
        isElevatedSupportStation(tile.station) &&
        tile.floor === 0 &&
        this.tiles.has(tileKey(gx, gz, 1)) &&
        !tileProvidesElevatedSupport(tile, { ignoreStation: true })
      ) {
        this.emitDenied(p, '上方 2F 楼板依赖此支撑，请先拆除 2F 楼板', wc.x, wc.z);
        return;
      }
      if (
        (tile.station === 'storageSmall' ||
          tile.station === 'storageMedium' ||
          tile.station === 'locker') &&
        tile.chestSlots.some((s) => s !== null)
      ) {
        this.emitDenied(p, '储物箱内仍有物品，请先清空后再拆除', wc.x, wc.z);
        return;
      }
      if ((tile.station === 'net' || tile.station === 'netAdv') && tile.stationLoot.length > 0) {
        this.emitDenied(p, '收集网内有漂流物，请先收网后再拆除', wc.x, wc.z);
        return;
      }
      // Eject any inserted battery back to the player before demolishing powered/charger stations.
      if (tile.stationLabel === 'batterySimple' || tile.stationLabel === 'batteryAdv') {
        const batId = tile.stationLabel as 'batterySimple' | 'batteryAdv';
        const batCharge = Math.round(tile.stationBattery);
        const freeIdx = p.inventory.findIndex((s) => s === null);
        if (freeIdx !== -1) {
          p.inventory[freeIdx] = { itemId: batId, qty: 1, charge: batCharge };
        } else {
          this.debris.push({
            id: this.nextDebrisId++,
            kind: 'crate',
            x: wc.x,
            z: wc.z,
            vx: 0,
            vz: 0,
            rot: 0,
            swayPhase: 0,
            scale: 0.82,
            hookedBy: null,
            spawnBounce: 0.22,
            itemId: batId,
            qty: 1,
            charge: batCharge,
            expireAt: this.time + DROP_ITEM_TTL_SECONDS,
            grounded: true,
            floor: tile.floor,
          });
        }
      }
      const refund = computeDemolishRefund(COSTS[tile.station]);
      for (const [id, qty] of Object.entries(refund) as Array<[ItemId, number]>) {
        insertIntoSlots(p.inventory, id, qty);
      }
      tile.station = null;
      tile.stationState = 'idle';
      tile.stationProgress = 0;
      tile.stationTimer = 0;
      tile.stationCount = 0;
      tile.stationRecipe = null;
      tile.stationLoot = [];
      tile.stationFuelType = null;
      tile.stationToggle = false;
      tile.stationReverse = false;
      tile.stationBattery = 100;
      tile.stationWater = 0;
      tile.stationFuel = 0;
      tile.stationLabel = '';
      tile.stationLinkKey = null;
      tile.chestSlots = [];
      tile.crop = null;
      this.tilesVersion += 1;
      this.emitEvent({ kind: 'demolish', x: wc.x, z: wc.z, text: '已拆除设施 (返50%)', color: '#d4ab6a', playerId: p.id });
      return;
    }
    if (existingWalls.length > 0) {
      const chosenEdge =
        edge !== undefined && getEdgeWall(tile, edge)
          ? edge
          : (findWallEdgeNearPoint(tile, p.x, p.z) ?? existingWalls[0].edge);
      const chosenWall = getEdgeWall(tile, chosenEdge);
      if (
        chosenWall &&
        isSupportingWallKind(chosenWall.kind) &&
        tile.floor === 0 &&
        this.tiles.has(tileKey(gx, gz, 1)) &&
        !tileProvidesElevatedSupport(tile, { ignoreEdge: chosenEdge })
      ) {
        this.emitDenied(p, '上方 2F 楼板依赖此支撑，请先拆除 2F 楼板', wc.x, wc.z);
        return;
      }
      const removed = removeEdgeWall(tile, chosenEdge);
      if (removed) {
        const refund = computeDemolishRefund(COSTS[removed.kind]);
        for (const [id, qty] of Object.entries(refund) as Array<[ItemId, number]>) {
          insertIntoSlots(p.inventory, id, qty);
        }
        this.tilesVersion += 1;
        this.emitEvent({
          kind: 'demolish',
          x: wc.x,
          z: wc.z,
          text: `已拆除${STATION_META[removed.kind].name} (返50%)`,
          color: '#d4ab6a',
          playerId: p.id,
        });
        return;
      }
    }
    if (floor === 0 && this.tiles.has(tileKey(gx, gz, 1))) {
      this.emitDenied(p, '请先拆除上方 2F 楼板', wc.x, wc.z);
      return;
    }
    if (floor === 0 && Array.from(this.tiles.values()).filter((t) => t.floor === 0).length <= DEMOLISH_CONFIG.minTileCount) {
      this.emitDenied(p, '无法拆除最后一块主甲板地基');
      return;
    }
    this.refundOrphanBlueprintsOnTile(gx, gz, floor, p);
    const refund = computeDemolishRefund(floor === 1 ? COSTS.elevatedTile : COSTS.tile);
    for (const [id, qty] of Object.entries(refund) as Array<[ItemId, number]>) {
      insertIntoSlots(p.inventory, id, qty);
    }
    if (floor === 0 && tile.armored) {
      const armorRefund = computeDemolishRefund(COSTS.armor);
      for (const [id, qty] of Object.entries(armorRefund) as Array<[ItemId, number]>) {
        insertIntoSlots(p.inventory, id, qty);
      }
    }
    this.tiles.delete(key);
    this.tilesVersion += 1;
    this.emitEvent({ kind: 'demolish', x: wc.x, z: wc.z, text: '已拆除地基 (返50%)', color: '#d4ab6a', playerId: p.id });
  }

  private findActiveBlueprintAt(gx: number, gz: number, floor: FloorLevel): GhostBlueprint | undefined {
    for (const bp of this.blueprints.values()) {
      if (bp.status === 'active' && bp.gridX === gx && bp.gridY === gz && bp.floor === floor) {
        return bp;
      }
    }
    return undefined;
  }

  private hasConflictingBlueprint(
    gx: number,
    gz: number,
    floor: FloorLevel,
    mode: BuildMode,
    rotation = 0
  ): boolean {
    const slotKey = blueprintSlotKey(gx, gz, floor, mode, rotation);
    for (const bp of this.blueprints.values()) {
      if (bp.status !== 'active') continue;
      if (blueprintSlotKey(bp.gridX, bp.gridY, bp.floor, bp.itemId, bp.rotation) === slotKey) return true;
    }
    return false;
  }

  private findNearestActiveBlueprint(
    x: number,
    z: number,
    maxDist: number,
    floor?: FloorLevel
  ): GhostBlueprint | undefined {
    let best: GhostBlueprint | undefined;
    let bestD = maxDist;
    for (const bp of this.blueprints.values()) {
      if (bp.status !== 'active') continue;
      if (floor !== undefined && bp.floor !== floor) continue;
      const wc = tileToWorld(bp.gridX, bp.gridY);
      const d = hypot2(wc.x - x, wc.z - z);
      if (d <= bestD) {
        bestD = d;
        best = bp;
      }
    }
    return best;
  }

  private getBlueprintDisplayName(mode: BuildMode): string {
    if (mode === 'tile') return '木筏地基';
    if (mode === 'triangleTile') return '三角地基';
    if (mode === 'elevatedTile') return '2F 二层楼板';
    if (mode === 'armor') return '防鲨加固镶边';
    if (mode !== 'none' && mode !== 'demolish' && mode !== 'paint') {
      return STATION_META[mode as StationKind]?.name ?? mode;
    }
    return mode;
  }

  private spawnRefundToPlayerOrDrop(
    items: ResourceCost,
    p: InternalPlayer | null,
    wx: number,
    wz: number
  ): void {
    for (const [id, rawQty] of Object.entries(items) as Array<[ItemId, number]>) {
      let qty = Math.max(0, Math.floor(rawQty || 0));
      if (qty <= 0) continue;
      if (p) {
        const added = insertIntoSlots(p.inventory, id, qty);
        qty -= added;
      }
      // Drop any overflow right next to the blueprint as collectible debris (zero item loss, zero duplication!)
      for (let i = 0; i < qty; i++) {
        const kindMap: Partial<Record<ItemId, ResourceKind>> = {
          wood: 'wood',
          plastic: 'plastic',
          leaf: 'leaf',
          scrap: 'scrap',
          stone: 'stone',
          sand: 'sand',
          clay: 'clay',
          metalOre: 'metalOre',
          copperOre: 'copperOre',
          titaniumOre: 'titaniumOre',
          seaweed: 'seaweed',
          pearl: 'pearl',
          egg: 'egg',
          feather: 'feather',
        };
        const rk = kindMap[id];
        if (rk) {
          this.spawnDebrisAt(rk, wx + randRange(-0.5, 0.5), wz + randRange(-0.5, 0.5));
        } else if (p) {
          // Non-debris refined materials: try first available teammate before falling back to crate
          const other = Array.from(this.players.values()).find(
            (pl) => pl.connected && canFitInSlots(pl.inventory, id, 1)
          );
          if (other) {
            insertIntoSlots(other.inventory, id, 1);
          } else {
            this.spawnDebrisAt('crate', wx + randRange(-0.4, 0.4), wz + randRange(-0.4, 0.4));
          }
        }
      }
    }
  }

  private refundOrphanBlueprintsOnTile(
    gx: number,
    gz: number,
    floor: FloorLevel,
    actor: InternalPlayer | null
  ): void {
    const orphans: GhostBlueprint[] = [];
    for (const bp of this.blueprints.values()) {
      if (bp.status !== 'active') continue;
      if (bp.gridX === gx && bp.gridY === gz && bp.floor === floor && getBlueprintLayer(bp.itemId) !== 'foundation') {
        orphans.push(bp);
      }
    }
    for (const bp of orphans) {
      this.tryCancelBlueprint(actor, bp, '地基消失，蓝图材料已全额返还');
    }
  }

  private createBlueprint(
    p: InternalPlayer,
    gx: number,
    gz: number,
    floor: FloorLevel,
    mode: BuildMode,
    cost: ResourceCost,
    rotation = 0
  ): GhostBlueprint {
    const required: ResourceCost = {};
    for (const [k, v] of Object.entries(cost) as Array<[ItemId, number]>) {
      const qty = Math.max(0, Math.floor(v || 0));
      if (qty > 0) required[k] = qty;
    }
    const blueprintId = `bp_${this.nextBlueprintSeq++}`;
    const bp: GhostBlueprint = {
      blueprintId,
      itemId: mode,
      gridX: gx,
      gridY: gz,
      floor,
      rotation: normalizeBuildRotation(rotation),
      required,
      contributed: {},
      status: 'active',
      createdBy: p.id,
      createdAt: this.time,
    };
    this.blueprints.set(blueprintId, bp);
    const wc = tileToWorld(gx, gz);
    this.emitEvent({
      kind: 'blueprintPlace',
      x: wc.x,
      z: wc.z,
      text: `放置蓝图 · ${this.getBlueprintDisplayName(mode)} (${formatBlueprintProgressText(bp)})`,
      color: '#7cd4ff',
      playerId: p.id,
    });
    return bp;
  }

  private materializeCompletedBuild(
    p: InternalPlayer,
    gx: number,
    gz: number,
    targetFloor: FloorLevel,
    mode: BuildMode,
    rotation: number,
    isCreative: boolean
  ): boolean {
    const wc = tileToWorld(gx, gz);
    if (mode === 'armor') {
      const target = this.tiles.get(tileKey(gx, gz, 0));
      if (!target || target.armored) return false;
      target.armored = true;
      target.maxHp = TILE_MAX_HP + TILE_ARMOR_BONUS_HP;
      target.hp = target.maxHp;
      this.tilesVersion += 1;
      return true;
    }

    if (mode === 'tile' || mode === 'triangleTile' || mode === 'elevatedTile') {
      if (this.tiles.has(tileKey(gx, gz, targetFloor))) return false;
      // Re-validate 2F structural support at completion time (a blueprint may have lost
      // its pillar/wall/stairs while waiting for materials).
      if (
        mode === 'elevatedTile' &&
        (!hasFoundationBelow(this.tiles, gx, gz) || !hasElevatedSupport(this.tiles, gx, gz))
      ) {
        return false;
      }
      if (
        (mode === 'tile' || mode === 'triangleTile') &&
        wouldTileOverlapIsland(gx, gz, this.nav, this.islands)
      ) {
        return false;
      }
      const shape: TileShape = mode === 'triangleTile' ? 'triangle' : mode === 'elevatedTile' ? 'elevated' : 'square';
      const created = this.makeTile(gx, gz, targetFloor, shape, this.tiles.size + 1, rotation);
      this.tiles.set(tileKey(gx, gz, targetFloor), created);
      this.tilesVersion += 1;
      if (this.tiles.size > this.maxTiles) this.maxTiles = this.tiles.size;
      return true;
    }

    const st = mode as StationKind;
    const meta = STATION_META[st];
    const host = this.tiles.get(tileKey(gx, gz, targetFloor));
    if (!host) return false;
    if (isWallKind(st)) {
      const edge = wallEdgeFromRotation(rotation);
      if (isEdgeWallOccupied(this.tiles, gx, gz, targetFloor, edge)) return false;
      if (!addEdgeWall(host, edge, st)) return false;
      this.tilesVersion += 1;
      return true;
    }
    if (host.station !== null) return false;

    host.station = st;
    host.stationState = 'idle';
    host.stationProgress = 0;
    host.stationTimer = 0;
    host.stationCount = 0;
    host.stationLoot = [];
    host.stationRotation = st === 'sail' && rotation === 0 ? -Math.PI / 2 : normalizeBuildRotation(rotation);
    host.stationToggle = st === 'sail';
    host.stationBattery = isCreative && meta.needsPower ? 100 : 0;
    host.stationLabel = isCreative && meta.needsPower ? 'batterySimple' : '';
    host.stationWater = st === 'plotGrass' ? 60 : 0;
    host.stationFuel = st === 'engine' || st === 'biofuelTank' ? 40 : 0;
    if (st === 'storageSmall') host.chestSlots = Array(CONTAINER_CONFIG.CHEST_SMALL_SLOTS).fill(null);
    else if (st === 'storageMedium') host.chestSlots = Array(CONTAINER_CONFIG.CHEST_MEDIUM_SLOTS).fill(null);
    else if (st === 'locker') host.chestSlots = Array(CONTAINER_CONFIG.LOCKER_SLOTS).fill(null);
    else host.chestSlots = [];

    if (st === 'ziplinePost') {
      const other = Array.from(this.tiles.values()).find(
        (t) => t !== host && t.station === 'ziplinePost' && !t.stationLinkKey
      );
      if (other) {
        const hk = tileKey(host.gx, host.gz, host.floor);
        const ok = tileKey(other.gx, other.gz, other.floor);
        host.stationLinkKey = ok;
        other.stationLinkKey = hk;
      }
    }
    return wc !== null;
  }

  private tryContributeBlueprint(
    p: InternalPlayer,
    bp: GhostBlueprint,
    mode: 'all' | 'one' = 'all'
  ): boolean {
    // Atomic status check: prevent duplicate contribution on completed/cancelled blueprints
    if (bp.status !== 'active' || !this.blueprints.has(bp.blueprintId)) return false;
    if (p.diving) {
      this.emitDenied(p, '水下无法向蓝图填入材料');
      return false;
    }
    if (bp.floor !== p.floor) {
      this.emitDenied(p, '请站在对应楼层再填入蓝图材料');
      return false;
    }
    const wc = tileToWorld(bp.gridX, bp.gridY);
    if (hypot2(wc.x - p.x, wc.z - p.z) > 3.6) {
      this.emitDenied(p, '请靠近蓝图再填入材料', wc.x, wc.z);
      return false;
    }

    // Re-validate legality before accepting more materials
    const check = validateBuildPlacement(this.tiles, bp.gridX, bp.gridY, bp.itemId, bp.floor, bp.rotation);
    if (!check.ok) {
      this.tryCancelBlueprint(p, bp, `蓝图位置已失效(${check.reason})，已全额返还材料`);
      return false;
    }

    const batch = computeContributionBatch(p.inventory, bp, mode);
    const entries = Object.entries(batch) as Array<[ItemId, number]>;
    if (entries.length === 0) {
      this.emitDenied(p, `缺少蓝图材料 · ${formatBlueprintProgressText(bp)}`, wc.x, wc.z);
      return false;
    }

    // Atomic deduct & record (double-checks exact inventory counts)
    for (const [itemId, qty] of entries) {
      const need = Math.max(0, Math.floor((bp.required[itemId] ?? 0) - (bp.contributed[itemId] ?? 0)));
      const owned = countItemInSlots(p.inventory, itemId);
      const take = Math.min(qty, need, owned);
      if (take <= 0) continue;
      if (!consumeFromSlots(p.inventory, { [itemId]: take })) continue;
      bp.contributed[itemId] = (bp.contributed[itemId] ?? 0) + take;
    }

    const prog = getBlueprintProgress(bp);
    if (prog.complete) {
      // Remove atomically BEFORE building so no concurrent action can double-complete or refund!
      bp.status = 'completed';
      this.blueprints.delete(bp.blueprintId);
      const ok = this.materializeCompletedBuild(
        p,
        bp.gridX,
        bp.gridY,
        check.targetFloor,
        bp.itemId,
        bp.rotation,
        this.isFreeBuildEnabled()
      );
      if (!ok) {
        this.spawnRefundToPlayerOrDrop(bp.contributed, p, wc.x, wc.z);
        this.emitEvent({
          kind: 'blueprintCancel',
          x: wc.x,
          z: wc.z,
          text: '建造位置被占用，已全额返还蓝图材料',
          color: '#e0a96a',
          playerId: p.id,
        });
        return false;
      }
      this.emitEvent({
        kind: 'blueprintComplete',
        x: wc.x,
        z: wc.z,
        text: `${this.getBlueprintDisplayName(bp.itemId)} 完工!`,
        color: '#8ee8a4',
        playerId: p.id,
      });
      return true;
    }

    this.emitEvent({
      kind: 'blueprintContribute',
      x: wc.x,
      z: wc.z,
      text: `已投入 · ${formatBlueprintProgressText(bp)}`,
      color: '#7cd4ff',
      playerId: p.id,
    });
    return true;
  }

  private tryCancelBlueprint(
    p: InternalPlayer | null,
    bp: GhostBlueprint,
    customText?: string
  ): boolean {
    // Atomic claim: immediately mark cancelled and remove so concurrent cancels CANNOT double-refund!
    if (bp.status !== 'active' || !this.blueprints.delete(bp.blueprintId)) return false;
    bp.status = 'cancelled';

    const wc = tileToWorld(bp.gridX, bp.gridY);
    const hasRefund = Object.values(bp.contributed).some((v) => (v ?? 0) > 0);
    if (hasRefund) {
      this.spawnRefundToPlayerOrDrop(bp.contributed, p, wc.x, wc.z);
    }
    this.emitEvent({
      kind: 'blueprintCancel',
      x: wc.x,
      z: wc.z,
      text: customText ?? (hasRefund ? '已取消蓝图（全额返还已投材料）' : '已取消蓝图'),
      color: '#d4ab6a',
      playerId: p?.id,
    });
    return true;
  }

  private tryBuildOrRepair(
    p: InternalPlayer,
    gx: number,
    gz: number,
    mode: BuildMode,
    floor: FloorLevel = 0,
    rotation = 0,
    forceBlueprint = false
  ): void {
    if (mode === 'none' || mode === 'demolish') return;
    if (p.diving) {
      this.emitDenied(p, '水下无法建造或生火！');
      return;
    }
    const isCreative = this.isFreeBuildEnabled();
    const wc = tileToWorld(gx, gz);

    // Repair damaged tile in tile mode (Raft 1:1: 1 Plank repairs 50% foundation durability)
    if (mode === 'tile' && !forceBlueprint) {
      const existing = this.tiles.get(tileKey(gx, gz, 0));
      if (existing && existing.hp < existing.maxHp) {
        if (!isCreative && !canAffordSlots(p.inventory, COSTS.repair)) {
          this.emitDenied(p, '木板不足，无法修复', wc.x, wc.z);
          return;
        }
        if (!isCreative) consumeFromSlots(p.inventory, COSTS.repair);
        const healAmt = isCreative ? existing.maxHp : SURVIVAL_CONFIG.FOUNDATION_REPAIR_HP;
        const prevHp = existing.hp;
        existing.hp = Math.min(existing.maxHp, existing.hp + healAmt);
        const gained = Math.round(existing.hp - prevHp);
        this.tilesVersion += 1;
        this.emitEvent({
          kind: 'repair',
          x: wc.x,
          z: wc.z,
          text:
            existing.hp >= existing.maxHp
              ? '已完全修复地基'
              : `已修复地基 +${gained} (${Math.round(existing.hp)}/${existing.maxHp})`,
          color: '#a3d17d',
          playerId: p.id,
        });
        return;
      }
    }

    const check = validateBuildPlacement(this.tiles, gx, gz, mode, floor, rotation);
    if (!check.ok) {
      this.emitDenied(p, check.reason, wc.x, wc.z);
      return;
    }

    if (mode === 'paint') {
      const paintId = p.selectedPaint;
      const paintDef = paintId ? ITEMS[paintId] : null;
      if (!paintId || !paintDef?.paintHex) {
        this.emitDenied(p, '请先在颜料栏选择颜料');
        return;
      }
      if (!isCreative && countItemInSlots(p.inventory, paintId) <= 0) {
        this.emitDenied(p, `缺少${paintDef.name}`);
        return;
      }
      const target = this.tiles.get(tileKey(gx, gz, check.targetFloor));
      if (!target) return;
      target.paintColor = paintDef.paintHex;
      if (!isCreative) consumeFromSlots(p.inventory, { [paintId]: 1 });
      this.emitEvent({ kind: 'paint', x: wc.x, z: wc.z, text: `已刷上${paintDef.name}`, color: paintDef.paintHex, playerId: p.id });
      return;
    }

    if (this.hasConflictingBlueprint(gx, gz, check.targetFloor, mode, rotation)) {
      this.emitDenied(p, '该格已有规划蓝图，靠近交互填入材料或进入拆除模式取消', wc.x, wc.z);
      return;
    }

    if (mode === 'armor') {
      const target = this.tiles.get(tileKey(gx, gz, 0));
      if (!target) return;
      if (forceBlueprint || (!isCreative && !canAffordSlots(p.inventory, COSTS.armor))) {
        this.createBlueprint(p, gx, gz, 0, mode, COSTS.armor, rotation);
        return;
      }
      if (!isCreative) consumeFromSlots(p.inventory, COSTS.armor);
      this.materializeCompletedBuild(p, gx, gz, 0, mode, rotation, isCreative);
      this.emitEvent({ kind: 'build', x: wc.x, z: wc.z, text: '已加固防鲨镶边!', color: '#c4d4e0', playerId: p.id });
      return;
    }

    if (mode === 'tile' || mode === 'triangleTile' || mode === 'elevatedTile') {
      if (
        (mode === 'tile' || mode === 'triangleTile') &&
        wouldTileOverlapIsland(gx, gz, this.nav, this.islands)
      ) {
        this.emitDenied(p, '不可穿入岛屿陆地扩建木筏', wc.x, wc.z);
        return;
      }
      const costKey = mode === 'triangleTile' ? 'triangleTile' : mode === 'elevatedTile' ? 'elevatedTile' : 'tile';
      const cost = COSTS[costKey];
      if (forceBlueprint || (!isCreative && !canAffordSlots(p.inventory, cost))) {
        this.createBlueprint(p, gx, gz, check.targetFloor, mode, cost, rotation);
        return;
      }
      if (!isCreative) consumeFromSlots(p.inventory, cost);
      this.materializeCompletedBuild(p, gx, gz, check.targetFloor, mode, rotation, isCreative);
      this.emitEvent({
        kind: 'build',
        x: wc.x,
        z: wc.z,
        text: mode === 'elevatedTile' ? '建成 2F 楼板' : '建成地基',
        color: '#d4be8a',
        playerId: p.id,
      });
      return;
    }

    // Station build (supports Ghost Blueprint when materials are insufficient!)
    const st = mode as StationKind;
    const meta = STATION_META[st];
    if (!isCreative && !isBlueprintUnlocked(meta.blueprint, this.researched, this.unlockedBlueprints)) {
      this.emitDenied(p, `未解锁蓝图: ${meta.name}`);
      return;
    }
    const cost = COSTS[st];
    const host = this.tiles.get(tileKey(gx, gz, check.targetFloor));
    if (!host) return;
    if (forceBlueprint || (!isCreative && !canAffordSlots(p.inventory, cost))) {
      this.createBlueprint(p, gx, gz, check.targetFloor, mode, cost, rotation);
      return;
    }
    if (!isCreative) consumeFromSlots(p.inventory, cost);
    this.materializeCompletedBuild(p, gx, gz, check.targetFloor, mode, rotation, isCreative);

    this.emitEvent({
      kind: 'build',
      x: wc.x,
      z: wc.z,
      text: `建成 ${meta.name}`,
      color: '#d4be8a',
      playerId: p.id,
    });
  }

  private tryStartSmelter(p: InternalPlayer, tile: TileState, preferred?: SmelterRecipeId): boolean {
    const isElec = tile.station === 'electricSmelter';
    if (isElec && tile.stationBattery <= 0) {
      this.emitDenied(p, '电动熔炉缺电，请先手持电池靠近交互装入');
      return false;
    }
    const candidates = preferred
      ? [preferred]
      : (['metalIngot', 'copperIngot', 'glass', 'vineGoo', 'explosivePowder', 'titaniumIngot'] as SmelterRecipeId[]);
    for (const rid of candidates) {
      const rec = SMELTER_RECIPES[rid];
      const cost: ResourceCost = isElec
        ? Object.fromEntries(Object.entries(rec.input).filter(([k]) => k !== 'wood'))
        : rec.input;
      if (canAffordSlots(p.inventory, cost)) {
        consumeFromSlots(p.inventory, cost);
        tile.stationRecipe = rid;
        tile.stationState = 'working';
        tile.stationTimer = rec.duration;
        tile.stationProgress = 0;
        const wc = tileToWorld(tile.gx, tile.gz);
        this.emitEvent({ kind: 'smeltStart', x: wc.x, z: wc.z, text: `熔炼 ${rec.name}`, color: '#e09a58', playerId: p.id });
        return true;
      }
    }
    this.emitDenied(p, isElec ? '缺少可熔炼矿石/原料' : '缺少矿石或木材燃料');
    return false;
  }

  private tryStartCooking(p: InternalPlayer, tile: TileState, recipeId: CookingRecipeId): boolean {
    const rec = COOKING_RECIPES.find((r) => r.id === recipeId);
    if (!rec) return false;
    if (rec.station !== tile.station) {
      this.emitDenied(
        p,
        tile.station === 'juicer' ? '榨汁机只能调制饮品！' : '烹饪锅只能煮制料理！'
      );
      return false;
    }
    const cost: ResourceCost = {};
    for (const id of rec.ingredients) cost[id] = (cost[id] ?? 0) + 1;
    if (rec.needsBowl) cost.clayBowl = (cost.clayBowl ?? 0) + 1;
    if (!canAffordSlots(p.inventory, cost)) {
      this.emitDenied(p, `缺少食材: ${formatDeficitsShort(computeCostDeficits(p.inventory, cost))}`);
      return false;
    }
    consumeFromSlots(p.inventory, cost);
    tile.stationRecipe = recipeId;
    tile.stationState = 'working';
    tile.stationTimer = rec.duration;
    tile.stationProgress = 0;
    this.emitEvent({ kind: 'cookStart', x: p.x, z: p.z, text: `开始烹制 ${rec.name}`, color: '#e8c46c', playerId: p.id });
    return true;
  }

  private consumeWaterContainerUse(p: InternalPlayer, slotIdx: number): boolean {
    const s = p.inventory[slotIdx];
    if (!s) return false;
    if (s.itemId !== 'cupFresh' && s.itemId !== 'bottleFresh' && s.itemId !== 'canteenFresh') {
      return false;
    }
    if (s.durability !== undefined && s.durability > 1) {
      s.durability -= 1;
    } else {
      const empty = getEmptiedContainer(s.itemId);
      p.inventory[slotIdx] = empty ? { itemId: empty, qty: 1 } : null;
    }
    return true;
  }

  private isNearOceanEdge(p: InternalPlayer): boolean {
    if (p.inWater) return true;
    const { gx, gz } = worldToTile(p.x, p.z);
    const dirs: ReadonlyArray<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    return dirs.some(([dx, dz]) => !this.tiles.has(tileKey(gx + dx, gz + dz, 0)));
  }

  private tryDropCarriedPlayerOnBed(p: InternalPlayer): boolean {
    if (!p.carryingPlayerId) return false;
    const ally = this.players.get(p.carryingPlayerId);
    if (!ally) {
      p.carryingPlayerId = null;
      return false;
    }
    // Check if near any bedSimple or hammock
    for (const t of this.tiles.values()) {
      if (t.station !== 'bedSimple' && t.station !== 'hammock') continue;
      const wc = tileToWorld(t.gx, t.gz);
      if (hypot2(wc.x - p.x, wc.z - p.z) <= 2.65) {
        ally.x = wc.x;
        ally.z = wc.z;
        ally.floor = t.floor;
        ally.downed = false;
        ally.reviveProgress = 0;
        ally.hp = 65;
        ally.hunger = Math.max(45, ally.hunger);
        ally.thirst = Math.max(45, ally.thirst);
        p.carryingPlayerId = null;
        this.emitEvent({
          kind: 'playerRevive',
          x: wc.x,
          z: wc.z,
          text: `${ally.name} 在床上无损获救!`,
          color: '#8ac46c',
          playerId: ally.id,
        });
        return true;
      }
    }
    // Not near a bed: put down gently at current location
    ally.x = p.x;
    ally.z = p.z;
    ally.floor = p.floor;
    p.carryingPlayerId = null;
    this.emitEvent({
      kind: 'pickup',
      x: p.x,
      z: p.z,
      text: `已放下 ${ally.name}（需搬到床上救援）`,
      color: '#e0c98a',
      playerId: p.id,
    });
    return true;
  }

  private tryHandleBatterySwap(p: InternalPlayer, tile: TileState): boolean {
    const st = tile.station;
    if (!st) return false;
    const meta = STATION_META[st];
    const isCharger = st === 'batteryCharger' || st === 'windTurbine';
    const isPowered = Boolean(meta.needsPower);
    if (!isCharger && !isPowered) return false;

    const held = this.getHeldItem(p);
    const heldIsBat = held && (held.itemId === 'batterySimple' || held.itemId === 'batteryAdv');
    const currentBatId =
      tile.stationLabel === 'batterySimple' || tile.stationLabel === 'batteryAdv'
        ? (tile.stationLabel as 'batterySimple' | 'batteryAdv')
        : null;
    const wc = tileToWorld(tile.gx, tile.gz);

    // 1. Battery charger biofuel refill when holding biofuel
    if (st === 'batteryCharger' && held?.itemId === 'biofuel' && tile.stationFuel < 95) {
      consumeFromSlots(p.inventory, { biofuel: 1 });
      tile.stationFuel = Math.min(100, tile.stationFuel + 50);
      this.emitEvent({
        kind: 'pickup',
        x: wc.x,
        z: wc.z,
        text: `充电机加注燃料 (${Math.round(tile.stationFuel)}%)`,
        color: '#c4a641',
        playerId: p.id,
      });
      return true;
    }

    // 2. Insert or swap battery when holding a battery
    if (heldIsBat) {
      const heldCharge = held.charge ?? 100;
      if (isPowered && heldCharge <= 0) {
        this.emitDenied(p, '该电池已耗尽，请先放入充电机或风力发电机充电');
        return true;
      }
      if (isCharger && currentBatId) {
        // Swap batteries in charger
        const prevSlot = { itemId: currentBatId, qty: 1, charge: Math.round(tile.stationBattery) };
        this.consumeOneFromSlot(p, p.selectedHotbar);
        tile.stationLabel = held.itemId;
        tile.stationBattery = heldCharge;
        tile.stationState = tile.stationBattery >= 100 ? 'ready' : 'working';
        const emptyIdx = p.inventory.findIndex((s) => s === null);
        if (emptyIdx !== -1) p.inventory[emptyIdx] = prevSlot;
        this.emitEvent({
          kind: 'pickup',
          x: wc.x,
          z: wc.z,
          text: `更换充电电池 (${Math.round(heldCharge)}%)`,
          color: '#7ed498',
          playerId: p.id,
        });
        return true;
      }
      // Put held battery into empty or powered station
      const prevCharge = Math.round(tile.stationBattery);
      const prevBat = currentBatId;
      this.consumeOneFromSlot(p, p.selectedHotbar);
      tile.stationLabel = held.itemId;
      tile.stationBattery = heldCharge;
      if (isCharger) tile.stationState = heldCharge >= 100 ? 'ready' : 'working';
      if (prevBat) {
        const emptyIdx = p.inventory.findIndex((s) => s === null);
        if (emptyIdx !== -1) {
          p.inventory[emptyIdx] = { itemId: prevBat, qty: 1, charge: prevCharge };
        }
      }
      this.emitEvent({
        kind: 'pickup',
        x: wc.x,
        z: wc.z,
        text: isCharger
          ? `放入电池充电 (${Math.round(heldCharge)}%)`
          : `已装入${ITEMS[held.itemId].name} (${Math.round(heldCharge)}%)`,
        color: '#7ed498',
        playerId: p.id,
      });
      return true;
    }

    // 3. Eject battery from charger/windTurbine, OR eject depleted battery from powered station
    if (isCharger && currentBatId) {
      const freeIdx = p.inventory.findIndex((s) => s === null);
      if (freeIdx === -1) {
        this.emitInvFull(p);
        return true;
      }
      const chg = Math.round(tile.stationBattery);
      p.inventory[freeIdx] = { itemId: currentBatId, qty: 1, charge: chg };
      tile.stationLabel = '';
      tile.stationBattery = 0;
      tile.stationState = 'idle';
      tile.stationProgress = 0;
      this.emitEvent({
        kind: 'pickup',
        x: wc.x,
        z: wc.z,
        text: `取出${ITEMS[currentBatId].name} (${chg}%)`,
        color: '#8fd4a0',
        playerId: p.id,
      });
      return true;
    }

    if (isPowered && currentBatId && tile.stationBattery <= 1) {
      const freeIdx = p.inventory.findIndex((s) => s === null);
      if (freeIdx === -1) {
        this.emitInvFull(p);
        return true;
      }
      p.inventory[freeIdx] = { itemId: currentBatId, qty: 1, charge: 0 };
      tile.stationLabel = '';
      tile.stationBattery = 0;
      tile.stationState = 'idle';
      this.emitEvent({
        kind: 'pickup',
        x: wc.x,
        z: wc.z,
        text: `取出空电池 (${ITEMS[currentBatId].name})`,
        color: '#d4ab6a',
        playerId: p.id,
      });
      return true;
    }

    if (isCharger) {
      this.emitDenied(
        p,
        st === 'batteryCharger'
          ? '请手持电池放入充电（或手持生物燃料加注）'
          : '请手持电池放入风力发电机充电'
      );
      return true;
    }

    return false;
  }

  private updateSeagulls(dt: number): void {
    // Collect active crop plots on raft for periodic seagull raid spawns
    let hasCrops = false;
    for (const t of this.tiles.values()) {
      if (
        (t.station === 'plotSmall' ||
          t.station === 'plotMedium' ||
          t.station === 'plotLarge' ||
          t.station === 'plotTree') &&
        t.crop
      ) {
        hasCrops = true;
        break;
      }
    }

    // Spawn periodic seagull when crops exist on raft
    const activeRaftGulls = this.enemies.filter(
      (e) => e.kind === 'seagull' && e.phase !== 'dead' && e.islandId === null
    );
    if (hasCrops && activeRaftGulls.length < 2) {
      this.seagullSpawnTimer -= dt;
      if (this.seagullSpawnTimer <= 0) {
        this.seagullSpawnTimer = randRange(24, 38);
        const ang = Math.random() * Math.PI * 2;
        const ed = ENEMIES.seagull;
        const sx = Math.cos(ang) * 16;
        const sz = Math.sin(ang) * 16;
        const swp = localToOceanWorld(sx, sz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
        this.enemies.push({
          id: this.nextEnemyId++,
          kind: 'seagull',
          islandId: null,
          x: sx,
          z: sz,
          wx: swp.wx,
          wz: swp.wz,
          birdState: 'cruise',
          orbitAngle: ang,
          hp: ed.hp,
          maxHp: ed.hp,
          phase: 'chase',
          timer: 2.5,
          facingX: Math.cos(ang) > 0 ? -1 : 1,
          hitFlash: 0,
          isBoss: false,
          targetPlayerId: null,
          submerged: false,
        });
        this.emitEvent({
          kind: 'seagullSquawk',
          x: Math.cos(ang) * 8,
          z: Math.sin(ang) * 8,
          text: '海鸥盘旋接近作物!',
          color: '#e0d6be',
        });
      }
    }

    // Unified seagull AI (cruising, minClearance perching, obstacle-free flight, 1.5s stuck recovery)
    const gullEvents = stepSeagulls(
      this.enemies,
      this.tiles,
      this.islands,
      this.players,
      this.nav,
      this.difficulty,
      dt
    );
    for (const ev of gullEvents) {
      if (ev.kind === 'seagullSquawk') {
        this.emitEvent({
          kind: 'seagullSquawk',
          x: ev.x,
          z: ev.z,
          text: ev.text,
          color: ev.color,
        });
      }
    }
  }

  private consumeFuelForStation(p: InternalPlayer): 'wood' | 'leaf' | null {
    const fuel = findAvailableFuel(p.inventory);
    if (!fuel) return null;
    consumeFromSlots(p.inventory, { [fuel.type]: fuel.qty });
    return fuel.type;
  }

  private tryInteract(p: InternalPlayer): void {
    // 0. If carrying a downed teammate, place them on nearby bed/hammock to revive (or set down)
    if (p.carryingPlayerId !== null) {
      this.tryDropCarriedPlayerOnBed(p);
      return;
    }

    // 0b. Pick up nearby downed teammate (essential for zero-loss Hard mode bed rescue!)
    for (const ally of this.players.values()) {
      if (ally.id === p.id || !ally.downed) continue;
      const alreadyCarried = Array.from(this.players.values()).some((o) => o.carryingPlayerId === ally.id);
      if (!alreadyCarried && hypot2(ally.x - p.x, ally.z - p.z) <= 2.4) {
        p.carryingPlayerId = ally.id;
        ally.x = p.x;
        ally.z = p.z;
        ally.floor = p.floor;
        this.emitEvent({
          kind: 'pickup',
          x: p.x,
          z: p.z,
          text: `抱起 ${ally.name} · 快搬到床上救援!`,
          color: '#f0cf7d',
          playerId: p.id,
        });
        return;
      }
    }

    // 1. Drop carried animal onto raft deck or island dry land (never into open water!)
    if (p.carryingAnimalId !== null) {
      const a = this.animals.find((it) => it.id === p.carryingAnimalId);
      const onDeck = p.floor === 0 && Boolean(this.getTileAtWorld(p.x, p.z, 0));
      const dryIsland = !onDeck && p.floor === 0 ? this.getDryIslandUnder(p.x, p.z) : null;
      if (!a || p.inWater || (!onDeck && !dryIsland)) {
        this.emitDenied(p, '水面无法放下牲畜，请回到木筏甲板或岛屿干地');
        return;
      }
      a.carriedBy = null;
      if (onDeck) {
        a.onRaft = true;
        a.x = p.x;
        a.z = p.z;
        a.targetX = p.x;
        a.targetZ = p.z;
      } else if (dryIsland) {
        a.onRaft = false;
        const col = getIslandCollider(dryIsland);
        const wp = localToOceanWorld(p.x, p.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
        const maxR = Math.max(0.8, col.coreRadius - 0.72);
        const dx = wp.wx - col.wx;
        const dz = wp.wz - col.wz;
        const d = Math.hypot(dx, dz);
        if (d <= maxR || d < 1e-4) {
          a.wx = wp.wx;
          a.wz = wp.wz;
        } else {
          a.wx = col.wx + (dx / d) * maxR;
          a.wz = col.wz + (dz / d) * maxR;
        }
        const loc = oceanWorldToLocal(a.wx, a.wz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
        a.x = loc.lx;
        a.z = loc.lz;
        a.targetX = a.x;
        a.targetZ = a.z;
      }
      p.carryingAnimalId = null;
      this.emitEvent({ kind: 'pickup', x: a.x, z: a.z, text: '已放下牲畜', color: '#a3d17d', playerId: p.id });
      return;
    }

    const held = this.getHeldItem(p);

    // 1b. Feed redBerry near Mama Bear via E to distract her!
    if (held?.itemId === 'redBerry') {
      const mama = this.enemies.find(
        (e) =>
          e.kind === 'mamaBear' &&
          e.phase !== 'dead' &&
          hypot2(e.x - p.x, e.z - p.z) <= 12
      );
      if (mama) {
        this.consumeOneFromSlot(p, p.selectedHotbar);
        mama.phase = 'distracted';
        mama.timer = 16;
        this.emitEvent({
          kind: 'pickup',
          x: mama.x,
          z: mama.z,
          text: '投放红莓引开母熊 (16s)',
          color: '#a3d17d',
          playerId: p.id,
        });
        return;
      }
    }

    // 2. Interact with nearby animal (pickup captured, rename with nameTag, shear, milk, collect egg)
    for (const a of this.animals) {
      if (hypot2(a.x - p.x, a.z - p.z) > 2.3) continue;
      if (a.captured && !a.carriedBy) {
        a.captured = false;
        a.carriedBy = p.id;
        p.carryingAnimalId = a.id;
        this.emitEvent({ kind: 'pickup', x: a.x, z: a.z, text: `抱起${a.name}`, color: '#e0c98a', playerId: p.id });
        return;
      }
      if (held?.itemId === 'nameTag') {
        p.openPanel = 'sign';
        p.openStationKey = `animal:${a.id}`;
        return;
      }
      if (a.readyProduce) {
        const def = LIVESTOCK[a.kind];
        if (def.harvestTool && held?.itemId !== def.harvestTool) {
          this.emitDenied(p, `需要手持${ITEMS[def.harvestTool].name}`);
          return;
        }
        if (def.harvestTool === 'bucketEmpty') {
          p.inventory[p.selectedHotbar] = { itemId: 'bucketMilk', qty: 1, durability: 3, maxDurability: 3 };
        } else {
          if (def.harvestTool === 'shears') {
            this.damageToolInSlot(p, p.selectedHotbar, 1);
          }
          insertIntoSlots(p.inventory, a.readyProduce, 1);
        }
        a.readyProduce = null;
        this.emitEvent({ kind: 'animalProduce', x: a.x, z: a.z, text: `收获 ${ITEMS[def.produceItem].name}`, color: '#a3d17d', playerId: p.id });
        return;
      }
    }

    // 3. Scoop saltwater in water or at raft edge (unless standing beside a ready purifier to collect fresh water!)
    if (held && this.isNearOceanEdge(p)) {
      const nearReadyPurifier =
        !p.inWater &&
        Array.from(this.tiles.values()).some((t) => {
          if (t.station !== 'purifier' && t.station !== 'purifierAdv' && t.station !== 'electricPurifier') {
            return false;
          }
          if (t.stationState !== 'ready' && t.stationWater < 30) return false;
          const twc = tileToWorld(t.gx, t.gz);
          return hypot2(twc.x - p.x, twc.z - p.z) <= 2.6;
        });
      if (!nearReadyPurifier) {
        const salt = getFilledContainer(held.itemId, 'salt');
        if (salt) {
          p.inventory[p.selectedHotbar] = { itemId: salt, qty: 1 };
          this.emitEvent({ kind: 'splash', x: p.x, z: p.z, text: `装满${ITEMS[salt].name}`, color: '#70a4b8', playerId: p.id });
          return;
        }
      }
    }

    // 4. Interact with nearest island node OR Trading Post kiosk (fair distance competition!)
    let bestIslAction:
      | { kind: 'trading'; isl: IslandEntity; dist: number }
      | { kind: 'node'; isl: IslandEntity; node: WorldNode; dist: number }
      | null = null;
    for (const isl of this.islands) {
      const { lx, lz } = oceanWorldToLocal(isl.wx, isl.wz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
      if (hypot2(lx - p.x, lz - p.z) > isl.radius + 11) continue;
      if (isl.hasTradingPost && !p.diving) {
        const tpOff = getTradingPostOffset(isl);
        const td = hypot2(lx + tpOff.localX - p.x, lz + tpOff.localZ - p.z);
        if (td <= 2.9 && (!bestIslAction || td < bestIslAction.dist)) {
          bestIslAction = { kind: 'trading', isl, dist: td };
        }
      }
      for (const node of isl.nodes) {
        if (node.harvested) continue;
        if (node.submerged && !p.diving) continue;
        if (!node.submerged && p.diving) continue;
        const nd = hypot2(lx + node.localX - p.x, lz + node.localZ - p.z);
        if (nd <= 3.1 && (!bestIslAction || nd < bestIslAction.dist)) {
          bestIslAction = { kind: 'node', isl, node, dist: nd };
        }
      }
    }
    if (bestIslAction) {
      if (bestIslAction.kind === 'trading') {
        p.openPanel = 'trading';
        p.openStationKey = bestIslAction.isl.id;
      } else {
        this.tryHarvestIslandNode(p, bestIslAction.isl.id, bestIslAction.node.id);
      }
      return;
    }

    // 5. Interact with nearest Ghost Blueprint OR raft station (fair distance competition!)
    let bestBp: GhostBlueprint | null = null;
    let bestBpD = 2.9;
    if (!p.diving) {
      for (const bp of this.blueprints.values()) {
        if (bp.status !== 'active' || bp.floor !== p.floor) continue;
        const bwc = tileToWorld(bp.gridX, bp.gridY);
        const bd = hypot2(bwc.x - p.x, bwc.z - p.z);
        if (bd < bestBpD) {
          bestBpD = bd;
          bestBp = bp;
        }
      }
    }

    let bestTile: TileState | null = null;
    let bestD = 2.6;
    for (const t of this.tiles.values()) {
      if (!t.station || isWallKind(t.station)) continue;
      // Station interaction is floor-scoped; stairs are the only cross-floor fixture.
      if (t.station === 'stairs') {
        if (p.inWater || p.diving || p.downed) continue;
      } else if (t.floor !== p.floor) {
        continue;
      }
      const wc = tileToWorld(t.gx, t.gz);
      const d = hypot2(wc.x - p.x, wc.z - p.z);
      if (d < bestD) {
        bestD = d;
        bestTile = t;
      }
    }

    // 5a. Edge-based wall doors: nearest closed/open door competes with stations & blueprints.
    let bestDoor: { tile: TileState; edge: WallEdge; wall: EdgeWallState; dist: number } | null = null;
    for (const t of this.tiles.values()) {
      if (t.floor !== p.floor) continue;
      for (const entry of getEdgeWallEntries(t)) {
        if (entry.wall.kind !== 'wallDoor') continue;
        const seg = getWallSegmentCenter(t.gx, t.gz, entry.edge);
        const d = hypot2(seg.cx - p.x, seg.cz - p.z);
        if (d < 2.5 && (!bestDoor || d < bestDoor.dist)) {
          bestDoor = { tile: t, edge: entry.edge, wall: entry.wall, dist: d };
        }
      }
    }

    // 5b. E-key debris / dropped-item pickup competes fairly with nearby stations, doors & blueprints
    const debrisPick = this.findPickableDebris(p);
    const bestStructure = !bestTile
      ? bestDoor
        ? { kind: 'door' as const, dist: bestDoor.dist }
        : null
      : !bestDoor || bestD <= bestDoor.dist + 0.05
        ? { kind: 'station' as const, dist: bestD }
        : { kind: 'door' as const, dist: bestDoor.dist };
    const structureDist =
      bestBp && (!bestStructure || bestBpD <= bestStructure.dist + 0.05)
        ? bestBpD
        : bestStructure
          ? bestStructure.dist
          : Infinity;
    if (debrisPick && debrisPick.dist <= structureDist) {
      this.tryPickupNearbyDebris(p);
      return;
    }

    if (bestBp && (!bestStructure || bestBpD <= bestStructure.dist + 0.05)) {
      this.tryContributeBlueprint(p, bestBp, 'all');
      return;
    }
    if (bestStructure?.kind === 'door' && bestDoor) {
      migrateLegacyWall(bestDoor.tile);
      const live = getEdgeWall(bestDoor.tile, bestDoor.edge);
      if (live && live.kind === 'wallDoor') {
        live.toggle = !live.toggle;
        const seg = getWallSegmentCenter(bestDoor.tile.gx, bestDoor.tile.gz, bestDoor.edge);
        this.emitEvent({
          kind: 'splash',
          x: seg.cx,
          z: seg.cz,
          text: live.toggle ? '已打开木门' : '已关闭木门',
          color: '#e0c98a',
          playerId: p.id,
        });
        return;
      }
    }
    if (!bestTile || !bestTile.station) {
      this.tryPickupNearbyDebris(p);
      return;
    }
    const key = tileKey(bestTile.gx, bestTile.gz, bestTile.floor);
    const wc = tileToWorld(bestTile.gx, bestTile.gz);
    const st = bestTile.station;

    // Handle battery insert / swap / recharge / eject on any powered station or charger
    if (this.tryHandleBatterySwap(p, bestTile)) {
      return;
    }

    if (st === 'storageSmall' || st === 'storageMedium' || st === 'locker') {
      p.openChestKey = key;
      this.emitEvent({ kind: 'chestOpen', x: wc.x, z: wc.z, playerId: p.id });
      return;
    }
    if (st === 'researchTable') {
      // Client intercepts F on researchTable to open the Handbook Research tab;
      // handle server-side cleanly so F never falls through to unrelated debris pickup.
      return;
    }
    if (st === 'receiver') {
      p.openPanel = 'receiver';
      p.openStationKey = key;
      return;
    }
    if (st === 'cookingPot' || st === 'juicer') {
      if (bestTile.stationState === 'ready' && bestTile.stationRecipe) {
        const rec = COOKING_RECIPES.find((r) => r.id === bestTile.stationRecipe);
        if (rec) {
          insertIntoSlots(p.inventory, rec.output, 1);
          this.emitEvent({ kind: 'eat', x: wc.x, z: wc.z, text: `盛出 ${rec.name}!`, color: '#f0cf6e', playerId: p.id });
        }
        bestTile.stationState = 'idle';
        bestTile.stationRecipe = null;
        bestTile.stationProgress = 0;
        return;
      }
      p.openPanel = 'cooking';
      p.openStationKey = key;
      return;
    }
    if (st === 'engineControls') {
      p.openPanel = 'engine';
      p.openStationKey = key;
      return;
    }
    if (st === 'sign') {
      p.openPanel = 'sign';
      p.openStationKey = key;
      return;
    }
    if (st === 'sail') {
      const wasFolded = !bestTile.stationToggle;
      if (wasFolded) {
        bestTile.stationToggle = true;
      } else {
        bestTile.stationRotation = (bestTile.stationRotation + Math.PI / 4) % (Math.PI * 2);
      }
      const eff = computeSailEfficiency(this.nav.windAngle, bestTile.stationRotation);
      const windLabel = eff >= 0.78 ? '顺风' : eff >= 0.42 ? '侧风' : '逆风';
      const deg = Math.round(((bestTile.stationRotation * 180) / Math.PI + 360) % 360);
      const pct = Math.round(eff * 100);
      const headingDeg = Math.round(((this.nav.raftHeading * 180) / Math.PI + 360) % 360);
      this.emitEvent({
        kind: 'splash',
        x: wc.x,
        z: wc.z,
        text: wasFolded
          ? `展开船帆 · ${windLabel} ${pct}% · 帆向 ${deg}° · 航向 ${headingDeg}°`
          : `调整船帆 · ${windLabel} ${pct}% · 帆向 ${deg}° · 航向 ${headingDeg}°`,
        color: eff >= 0.78 ? '#9fe08a' : eff >= 0.42 ? '#e6cf8a' : '#e09a8a',
        playerId: p.id,
      });
      return;
    }
    if (st === 'steeringWheel') {
      const islandPlayerIds = new Set<string>();
      for (const pl of this.players.values()) {
        if (pl.floor === 0 && !this.getTileAtWorld(pl.x, pl.z, 0) && this.getDryIslandUnder(pl.x, pl.z)) {
          islandPlayerIds.add(pl.id);
        }
      }
      this.tilesVersion += 1;
      rotateRaftGrid90(this.tiles, this.players, this.animals, this.nav, true, {
        debris: this.debris,
        sharks: [this.shark, ...this.extraSharks],
        sharkBaits: this.sharkBaits,
        projectiles: this.projectiles,
        enemies: this.enemies,
        blueprints: this.blueprints,
        islandPlayerIds,
      });
      for (const pl of this.players.values()) {
        pl.inputQueue.length = 0;
        const wp = localToOceanWorld(pl.x, pl.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
        pl.worldX = wp.wx;
        pl.worldZ = wp.wz;
        if (!islandPlayerIds.has(pl.id)) pl.onIslandId = null;
      }
      // Immediately resolve any island intersection after rotating an asymmetric raft near shore
      resolveRaftIslandCollisions(this.nav, this.tiles, this.islands, 0.05);
      this.emitEvent({ kind: 'splash', x: p.x, z: p.z, text: '转动舵轮 · 整船转向 90°', color: '#e0c98a', playerId: p.id });
      return;
    }
    if (st === 'anchorThrow') {
      if (!bestTile.stationToggle) {
        bestTile.stationToggle = true;
        this.emitEvent({ kind: 'anchorToggle', x: wc.x, z: wc.z, text: '抛下石锚', color: '#c4b898', playerId: p.id });
      } else {
        bestTile.station = null;
        bestTile.stationToggle = false;
        this.emitEvent({ kind: 'anchorToggle', x: wc.x, z: wc.z, text: '起锚（石锚消耗）', color: '#c4b898', playerId: p.id });
      }
      return;
    }
    if (st === 'anchorStationary' || st === 'anchorAdv') {
      bestTile.stationToggle = !bestTile.stationToggle;
      this.emitEvent({ kind: 'anchorToggle', x: wc.x, z: wc.z, text: bestTile.stationToggle ? '已下锚锁定' : '已起锚启航', color: '#a3d1c4', playerId: p.id });
      return;
    }
    if (st === 'engine') {
      // Raft 1:1: holding biofuel/wood refuels the engine without accidentally shutting it off.
      const holdingFuel = held && (held.itemId === 'biofuel' || held.itemId === 'wood');
      if (holdingFuel && bestTile.stationFuel < 98) {
        if (held.itemId === 'biofuel') {
          consumeFromSlots(p.inventory, { biofuel: 1 });
          bestTile.stationFuel = Math.min(100, bestTile.stationFuel + 60);
        } else {
          consumeFromSlots(p.inventory, { wood: 1 });
          bestTile.stationFuel = Math.min(100, bestTile.stationFuel + 20);
        }
        this.emitEvent({
          kind: 'engineToggle',
          x: wc.x,
          z: wc.z,
          text: `引擎加注燃料 (${Math.round(bestTile.stationFuel)}%)`,
          color: '#d4b56a',
          playerId: p.id,
        });
        return;
      }
      if (!bestTile.stationToggle && bestTile.stationFuel < 1) {
        if (countItemInSlots(p.inventory, 'biofuel') > 0) {
          consumeFromSlots(p.inventory, { biofuel: 1 });
          bestTile.stationFuel = Math.min(100, bestTile.stationFuel + 60);
        } else if (countItemInSlots(p.inventory, 'wood') > 0) {
          consumeFromSlots(p.inventory, { wood: 1 });
          bestTile.stationFuel = Math.min(100, bestTile.stationFuel + 20);
        } else {
          this.emitDenied(p, '引擎燃料不足，请投入木板或生物燃料');
          return;
        }
      }
      bestTile.stationToggle = !bestTile.stationToggle;
      this.emitEvent({
        kind: 'engineToggle',
        x: wc.x,
        z: wc.z,
        text: bestTile.stationToggle ? `引擎启动 (${Math.round(bestTile.stationFuel)}%)` : '引擎关闭',
        color: '#d4b56a',
        playerId: p.id,
      });
      return;
    }
    if (st === 'stairs') {
      this.tryTogglePlayerFloor(p, 2.6);
      return;
    }
    if (st === 'wallDoor') {
      bestTile.stationToggle = !bestTile.stationToggle;
      return;
    }
    if (st === 'ziplinePost' && bestTile.stationLinkKey) {
      p.ziplineRide = { fromKey: key, toKey: bestTile.stationLinkKey, t: 0 };
      return;
    }
    if (st === 'bedSimple' || st === 'hammock') {
      this.skipNightIfAllowed(p);
      return;
    }
    if (st === 'net' || st === 'netAdv') {
      if (bestTile.stationLoot.length === 0) return;
      let count = 0;
      while (bestTile.stationLoot.length > 0) {
        const rk = bestTile.stationLoot.shift()!;
        for (const [id, q] of this.debrisToItems(rk)) {
          insertIntoSlots(p.inventory, id, q);
        }
        count++;
      }
      bestTile.stationCount = 0;
      bestTile.stationState = 'idle';
      this.emitEvent({ kind: 'netCollect', x: wc.x, z: wc.z, text: `收取收集网 ×${count}`, color: '#a3d17d', playerId: p.id });
      return;
    }
    if (st === 'grill' || st === 'grillAdv' || st === 'electricGrill') {
      const GRILL_OUTPUT: Partial<Record<ItemId, 'cookedMeat' | 'cookedFish' | 'cookedDrumstick'>> = {
        rawMeat: 'cookedMeat',
        rawFish: 'cookedFish',
        rawPomfret: 'cookedFish',
        rawTilapia: 'cookedFish',
        rawMackerel: 'cookedFish',
        rawSalmon: 'cookedFish',
        rawCatfish: 'cookedFish',
        rawDrumstick: 'cookedDrumstick',
      };
      const maxSlots = st === 'grill' ? 1 : SURVIVAL_CONFIG.GRILL_ADV_CAPACITY;
      if (bestTile.stationState === 'ready') {
        const outQty = Math.max(1, bestTile.stationCount);
        const outItem: ItemId =
          bestTile.stationRecipe && bestTile.stationRecipe in ITEMS
            ? (bestTile.stationRecipe as ItemId)
            : 'cookedMeat';
        insertIntoSlots(p.inventory, outItem, outQty);
        bestTile.stationState = 'idle';
        bestTile.stationCount = 0;
        bestTile.stationProgress = 0;
        bestTile.stationRecipe = null;
        this.emitEvent({
          kind: 'eat',
          x: wc.x,
          z: wc.z,
          text: `取走${ITEMS[outItem].name} ×${outQty}!`,
          color: '#e8b45c',
          playerId: p.id,
        });
      } else if (bestTile.stationState === 'idle' || (bestTile.stationState === 'working' && bestTile.stationCount < maxSlots)) {
        if (st === 'electricGrill' && bestTile.stationBattery <= 0) {
          this.emitDenied(p, '电动烤架缺电，请先装入电池');
          return;
        }
        const activeOut =
          bestTile.stationState === 'working' &&
          (bestTile.stationRecipe === 'cookedMeat' ||
            bestTile.stationRecipe === 'cookedFish' ||
            bestTile.stationRecipe === 'cookedDrumstick')
            ? bestTile.stationRecipe
            : null;
        const rawCandidates = (Object.keys(GRILL_OUTPUT) as ItemId[]).filter((rid) =>
          activeOut ? GRILL_OUTPUT[rid] === activeOut : true
        );
        const heldRaw = held && rawCandidates.includes(held.itemId) ? held.itemId : null;
        const chosenRaw = heldRaw ?? rawCandidates.find((rid) => countItemInSlots(p.inventory, rid) > 0);
        if (!chosenRaw) {
          this.emitDenied(
            p,
            activeOut
              ? `当前正在烤制${ITEMS[activeOut].name}，需同类生食才能追加`
              : '缺少可烤生食（生肉/鱼类/生鸡腿）'
          );
          return;
        }
        if (bestTile.stationState === 'idle' && st !== 'electricGrill' && !this.consumeFuelForStation(p)) {
          this.emitDenied(p, '缺少木板/棕榈叶燃料');
          return;
        }
        const targetOut = GRILL_OUTPUT[chosenRaw]!;
        // Strictly 1 raw food -> +1 cooked food (zero duplication!)
        consumeFromSlots(p.inventory, { [chosenRaw]: 1 });
        bestTile.stationRecipe = targetOut;
        bestTile.stationCount = Math.min(maxSlots, bestTile.stationCount + 1);
        if (bestTile.stationState === 'idle') {
          bestTile.stationState = 'working';
          bestTile.stationTimer =
            st === 'electricGrill'
              ? SURVIVAL_CONFIG.GRILL_ELECTRIC_COOK_TIME
              : st === 'grillAdv'
                ? SURVIVAL_CONFIG.GRILL_ADV_COOK_TIME
                : SURVIVAL_CONFIG.GRILL_COOK_TIME;
        }
        this.emitEvent({
          kind: 'cookStart',
          x: wc.x,
          z: wc.z,
          text:
            maxSlots > 1
              ? `放入${ITEMS[chosenRaw].name}烤制 (${bestTile.stationCount}/${maxSlots})`
              : `开始烤制${ITEMS[chosenRaw].name}`,
          color: '#e09a58',
          playerId: p.id,
        });
      }
      return;
    }
    if (st === 'purifier' || st === 'purifierAdv' || st === 'electricPurifier') {
      if (bestTile.stationState === 'ready' || bestTile.stationWater >= 30) {
        if (held) {
          const fresh = getFilledContainer(held.itemId, 'fresh');
          if (fresh) {
            p.inventory[p.selectedHotbar] = {
              itemId: fresh,
              qty: 1,
              durability: ITEMS[fresh].maxDurability,
              maxDurability: ITEMS[fresh].maxDurability,
            };
            bestTile.stationWater = Math.max(0, bestTile.stationWater - 34);
            if (bestTile.stationWater < 10) bestTile.stationState = 'idle';
            this.emitEvent({ kind: 'drink', x: wc.x, z: wc.z, text: `装满${ITEMS[fresh].name}!`, color: '#8ac2d4', playerId: p.id });
            return;
          }
        }
        p.thirst = Math.min(SURVIVAL_CONFIG.PLAYER_MAX_THIRST, p.thirst + SURVIVAL_CONFIG.WATER_THIRST);
        bestTile.stationWater = Math.max(0, bestTile.stationWater - 34);
        if (bestTile.stationWater < 10) {
          bestTile.stationState = 'idle';
          bestTile.stationProgress = 0;
        }
        p.drinkFlash = 0.55;
        this.emitEvent({ kind: 'drink', x: wc.x, z: wc.z, text: '直接饮用淡水 +28', color: '#8ac2d4', playerId: p.id });
      } else if (bestTile.stationState === 'idle' && st === 'purifier') {
        // Basic purifier requires pouring seawater from a saltwater container + fuel!
        const isSaltHeld =
          held && (held.itemId === 'cupSalt' || held.itemId === 'bottleSalt' || held.itemId === 'canteenSalt');
        const saltSlotIdx = isSaltHeld
          ? p.selectedHotbar
          : p.inventory.findIndex(
              (s) => s && (s.itemId === 'cupSalt' || s.itemId === 'bottleSalt' || s.itemId === 'canteenSalt')
            );
        if (saltSlotIdx === -1) {
          this.emitDenied(p, '请先用空杯/水瓶/水壶到海边装满海水再倒入净水器');
          return;
        }
        if (!this.consumeFuelForStation(p)) {
          this.emitDenied(p, '缺少燃料 (1木板/2叶)');
          return;
        }
        const saltItem = p.inventory[saltSlotIdx]!;
        const emptyId = getEmptiedContainer(saltItem.itemId);
        p.inventory[saltSlotIdx] = emptyId ? { itemId: emptyId, qty: 1 } : null;
        bestTile.stationState = 'working';
        bestTile.stationTimer = SURVIVAL_CONFIG.PURIFIER_DISTILL_TIME;
        this.emitEvent({ kind: 'purifyStart', x: wc.x, z: wc.z, text: '倒入海水 · 开始蒸馏', color: '#7dbbd4', playerId: p.id });
      } else if (st === 'electricPurifier' && bestTile.stationBattery <= 0) {
        this.emitDenied(p, '电动净水器缺电，请先手持电池靠近交互装入');
      }
      return;
    }
    if (st === 'paintMill') {
      const FLOWER_TO_PAINT: Partial<Record<ItemId, ItemId>> = {
        flowerRed: 'paintRed',
        flowerYellow: 'paintYellow',
        flowerBlue: 'paintBlue',
        flowerWhite: 'paintWhite',
        flowerBlack: 'paintBlack',
      };
      if (bestTile.stationState === 'ready' && bestTile.stationLabel) {
        const paintId = bestTile.stationLabel as ItemId;
        const qty = Math.max(1, bestTile.stationCount);
        insertIntoSlots(p.inventory, paintId, qty);
        bestTile.stationState = 'idle';
        bestTile.stationProgress = 0;
        bestTile.stationCount = 0;
        bestTile.stationLabel = '';
        this.emitEvent({ kind: 'paint', x: wc.x, z: wc.z, text: `取出 ${ITEMS[paintId].name} ×${qty}`, color: ITEMS[paintId].color, playerId: p.id });
        return;
      }
      if (bestTile.stationState === 'idle') {
        const heldFlower = held && FLOWER_TO_PAINT[held.itemId] ? held.itemId : null;
        const flowerId =
          heldFlower ??
          (['flowerRed', 'flowerYellow', 'flowerBlue', 'flowerWhite', 'flowerBlack'] as ItemId[]).find(
            (fid) => countItemInSlots(p.inventory, fid) >= 1
          );
        if (!flowerId) {
          this.emitDenied(p, '需要任意鲜花才能研磨颜料');
          return;
        }
        consumeFromSlots(p.inventory, { [flowerId]: 1 });
        bestTile.stationLabel = FLOWER_TO_PAINT[flowerId]!;
        bestTile.stationCount = 3;
        bestTile.stationState = 'working';
        bestTile.stationTimer = 10;
        bestTile.stationProgress = 0;
        this.emitEvent({
          kind: 'paint',
          x: wc.x,
          z: wc.z,
          text: `投入${ITEMS[flowerId].name}研磨颜料（航行中加速）`,
          color: ITEMS[flowerId].color,
          playerId: p.id,
        });
      }
      return;
    }
    if (st === 'smelter' || st === 'electricSmelter') {
      if (bestTile.stationState === 'ready' && bestTile.stationRecipe) {
        const rec = SMELTER_RECIPES[bestTile.stationRecipe as SmelterRecipeId];
        if (rec) {
          insertIntoSlots(p.inventory, rec.outputKey, 1);
          this.emitEvent({ kind: 'smeltDone', x: wc.x, z: wc.z, text: `取出 ${rec.name}`, color: '#d9e3eb', playerId: p.id });
        }
        bestTile.stationState = 'idle';
        bestTile.stationRecipe = null;
        bestTile.stationProgress = 0;
      } else if (bestTile.stationState === 'idle') {
        this.tryStartSmelter(p, bestTile);
      }
      return;
    }
    if (st === 'beehive' && bestTile.stationCount > 0) {
      insertIntoSlots(p.inventory, 'honeycomb', bestTile.stationCount);
      this.emitEvent({ kind: 'pickup', x: wc.x, z: wc.z, text: `收获蜂巢 ×${bestTile.stationCount}`, color: '#e0b84c', playerId: p.id });
      bestTile.stationCount = 0;
      bestTile.stationState = 'idle';
      return;
    }
    if (st === 'birdNest' && bestTile.stationCount > 0) {
      insertIntoSlots(p.inventory, 'feather', bestTile.stationCount);
      insertIntoSlots(p.inventory, 'egg', Math.max(1, Math.floor(bestTile.stationCount / 2)));
      bestTile.stationCount = 0;
      bestTile.stationState = 'idle';
      this.emitEvent({ kind: 'pickup', x: wc.x, z: wc.z, text: '收获鸟蛋与羽毛', color: '#d9d0be', playerId: p.id });
      return;
    }
    if (st === 'biofuelRefiner' || st === 'biofuelRefinerAdv') {
      const isAdv = st === 'biofuelRefinerAdv';
      if (bestTile.stationState === 'ready') {
        const outQty = Math.max(1, bestTile.stationCount);
        insertIntoSlots(p.inventory, 'biofuel', outQty);
        bestTile.stationCount = 0;
        bestTile.stationState = 'idle';
        this.emitEvent({ kind: 'pickup', x: wc.x, z: wc.z, text: `取出生物燃料 ×${outQty}!`, color: '#c4a641', playerId: p.id });
      } else if (bestTile.stationState === 'idle') {
        if (isAdv && bestTile.stationBattery <= 0) {
          this.emitDenied(p, '高级精炼器缺电，请先装入电池');
          return;
        }
        if (countItemInSlots(p.inventory, 'honeyJar') <= 0) {
          this.emitDenied(p, '需要 蜂蜜罐×1 + 任意生肉/鱼类/动物头骨');
          return;
        }
        const RAW_FEEDSTOCK: ReadonlyArray<{ id: ItemId; yield: number }> = [
          { id: 'sharkHead', yield: 2 },
          { id: 'bearHead', yield: 2 },
          { id: 'boarHead', yield: 2 },
          { id: 'hyenaHead', yield: 2 },
          { id: 'pufferHead', yield: 2 },
          { id: 'rawMeat', yield: 1 },
          { id: 'rawSalmon', yield: 1 },
          { id: 'rawCatfish', yield: 1 },
          { id: 'rawFish', yield: 1 },
          { id: 'rawDrumstick', yield: 1 },
          { id: 'rawPomfret', yield: 1 },
          { id: 'rawTilapia', yield: 1 },
          { id: 'rawMackerel', yield: 1 },
          { id: 'rawPuffer', yield: 1 },
          { id: 'rareFishT1', yield: 2 },
          { id: 'rareFishT2', yield: 2 },
          { id: 'rareFishT3', yield: 3 },
        ];
        const heldMatch = held ? RAW_FEEDSTOCK.find((f) => f.id === held.itemId) : undefined;
        const chosen = heldMatch ?? RAW_FEEDSTOCK.find((f) => countItemInSlots(p.inventory, f.id) > 0);
        if (!chosen) {
          this.emitDenied(p, '需要任意生肉/鱼类/动物头骨作为原料');
          return;
        }
        consumeFromSlots(p.inventory, { honeyJar: 1, [chosen.id]: 1 });
        bestTile.stationCount = chosen.yield * (isAdv ? 2 : 1);
        bestTile.stationState = 'working';
        bestTile.stationTimer = 14;
        this.emitEvent({
          kind: 'cookStart',
          x: wc.x,
          z: wc.z,
          text: `投入${ITEMS[chosen.id].name}提炼燃油 (预计 ×${bestTile.stationCount})`,
          color: '#c4a641',
          playerId: p.id,
        });
      }
      return;
    }
    if (st === 'biofuelTank' && countItemInSlots(p.inventory, 'biofuel') > 0) {
      consumeFromSlots(p.inventory, { biofuel: 1 });
      bestTile.stationFuel = Math.min(100, bestTile.stationFuel + 50);
      this.emitEvent({ kind: 'pickup', x: wc.x, z: wc.z, text: `注入燃料 (${Math.round(bestTile.stationFuel)}%)`, color: '#c4a641', playerId: p.id });
      return;
    }
    if (st === 'waterTank' && held && (held.itemId === 'cupFresh' || held.itemId === 'bottleFresh' || held.itemId === 'canteenFresh')) {
      if (this.consumeWaterContainerUse(p, p.selectedHotbar)) {
        bestTile.stationWater = Math.min(100, bestTile.stationWater + 34);
        this.emitEvent({ kind: 'drink', x: wc.x, z: wc.z, text: `注入淡水 (${Math.round(bestTile.stationWater)}%)`, color: '#8ac2d4', playerId: p.id });
      }
      return;
    }
    if (st === 'recycler') {
      if (bestTile.stationState === 'ready' && bestTile.stationCount > 0) {
        insertIntoSlots(p.inventory, 'trashCube', bestTile.stationCount);
        bestTile.stationCount = 0;
        bestTile.stationState = 'idle';
        this.emitEvent({ kind: 'pickup', x: wc.x, z: wc.z, text: '取出垃圾方块!', color: '#9c9689', playerId: p.id });
      } else if (bestTile.stationState === 'idle') {
        if (bestTile.stationBattery <= 0) {
          this.emitDenied(p, '回收机缺电，请先手持电池靠近交互装入');
          return;
        }
        const input = RECYCLER_INPUTS.find((id) => countItemInSlots(p.inventory, id) >= 5);
        if (!input) {
          this.emitDenied(p, '需要至少 5 份可回收材料');
          return;
        }
        consumeFromSlots(p.inventory, { [input]: 5 });
        bestTile.stationState = 'working';
        bestTile.stationTimer = 12;
      }
      return;
    }
    if (st === 'plotSmall' || st === 'plotMedium' || st === 'plotLarge' || st === 'plotTree') {
      if (bestTile.crop && bestTile.crop.growth >= 1) {
        insertIntoSlots(p.inventory, bestTile.crop.cropId, bestTile.station === 'plotLarge' ? 3 : 2);
        insertIntoSlots(p.inventory, bestTile.crop.seedId, 1);
        bestTile.crop = null;
        this.emitEvent({ kind: 'pickup', x: wc.x, z: wc.z, text: '收获作物!', color: '#a3d17d', playerId: p.id });
        return;
      }
      if (bestTile.crop && held && (held.itemId === 'cupFresh' || held.itemId === 'bottleFresh' || held.itemId === 'canteenFresh')) {
        if (this.consumeWaterContainerUse(p, p.selectedHotbar)) {
          bestTile.crop.water = 1;
          this.emitEvent({ kind: 'drink', x: wc.x, z: wc.z, text: '已浇水', color: '#8ac2d4', playerId: p.id });
        }
        return;
      }
      if (!bestTile.crop && held && SEED_TO_CROP[held.itemId]) {
        const info = SEED_TO_CROP[held.itemId]!;
        consumeFromSlots(p.inventory, { [held.itemId]: 1 });
        bestTile.crop = {
          seedId: held.itemId,
          cropId: info.cropId,
          growth: 0,
          water: this.clock.weather === 'rain' ? 1 : 0.65,
          isTree: info.isTree,
          isFlower: info.isFlower,
          peckedByGull: false,
        };
        this.emitEvent({ kind: 'build', x: wc.x, z: wc.z, text: '已播种', color: '#8cc46c', playerId: p.id });
        return;
      }
    }
    if (st === 'plotGrass' && held && (held.itemId === 'cupFresh' || held.itemId === 'bottleFresh' || held.itemId === 'canteenFresh')) {
      if (this.consumeWaterContainerUse(p, p.selectedHotbar)) {
        bestTile.stationWater = 100;
        this.emitEvent({ kind: 'drink', x: wc.x, z: wc.z, text: '草地已浇水', color: '#8ac2d4', playerId: p.id });
      }
      return;
    }
    // Unhandled/decorative station (e.g. streamer/windsock): fall back to E pickup of nearby debris
    this.tryPickupNearbyDebris(p);
  }

  private trySpearAttack(p: InternalPlayer, aimX: number, aimZ: number): void {
    const spearId = this.getHeldSpearId(p);
    if (!spearId || p.spearCooldown > 0) return;
    const spec = SPEAR_STATS[spearId];
    p.spearCooldown = spec.cooldown;
    p.spearSwing = 0.24;
    const ang = Math.atan2(aimZ - p.z, aimX - p.x);
    p.aimAngle = ang;
    const hitX = p.x + Math.cos(ang) * Math.min(spec.range, 2.5);
    const hitZ = p.z + Math.sin(ang) * Math.min(spec.range, 2.5);

    // Guarantee hitting an attacking/telegraphing/biting shark over distant unrelated enemies.
    const sharks = [this.shark, ...this.extraSharks];
    let hitShark: SharkState | null = null;
    let bestSharkDist = Infinity;
    for (const s of sharks) {
      if (s.phase === 'dead') continue;
      const dAim = hypot2(s.x - hitX, s.z - hitZ);
      const dPlayer = hypot2(s.x - p.x, s.z - p.z);
      const raftThreatReach =
        Boolean(s.targetTileKey) && (s.phase === 'telegraph' || s.phase === 'bite');
      const withinHit =
        dAim <= SPEAR_ARC_HALF_WIDTH + 0.7 ||
        dPlayer <= spec.range + (raftThreatReach ? 0.85 : 0.6);
      if (withinHit && dPlayer < bestSharkDist) {
        bestSharkDist = dPlayer;
        hitShark = s;
      }
    }

    let hitEnemy: (typeof this.enemies)[number] | null = null;
    let bestEnemyDist = Infinity;
    for (const e of this.enemies) {
      if (e.phase === 'dead') continue;
      const dAim = hypot2(e.x - hitX, e.z - hitZ);
      if (dAim <= (e.isBoss ? 2.6 : 1.9)) {
        const dPlayer = hypot2(e.x - p.x, e.z - p.z);
        if (dPlayer < bestEnemyDist) {
          bestEnemyDist = dPlayer;
          hitEnemy = e;
        }
      }
    }

    // Prioritize an actively attacking shark on the raft/player, otherwise hit the closer target.
    const sharkIsActivelyAttacking = Boolean(
      hitShark && (hitShark.phase === 'telegraph' || hitShark.phase === 'bite')
    );
    if (hitEnemy && (!hitShark || (!sharkIsActivelyAttacking && bestEnemyDist < bestSharkDist))) {
      const e = hitEnemy;
      const rawDmg = spec.damage;
      const dealt =
        e.kind === 'rhinoShark' && !e.armorBroken
          ? Math.max(1, Math.round(rawDmg * 0.4))
          : rawDmg;
      e.hp -= dealt;
      e.hitFlash = 0.2;
      this.damageToolInSlot(p, p.selectedHotbar, 1);
      if (e.hp <= 0) {
        e.phase = 'dead';
        this.enemiesKilled += 1;
        for (const l of ENEMIES[e.kind].loot) {
          if (Math.random() <= l.chance) insertIntoSlots(p.inventory, l.itemId, l.qty);
        }
        this.emitEvent({ kind: 'bossDefeat', x: e.x, z: e.z, text: `击败 ${ENEMIES[e.kind].name}!`, color: '#f0cf6e', playerId: p.id });
      } else {
        this.emitEvent({
          kind: 'sharkHit',
          x: e.x,
          z: e.z,
          text: e.kind === 'rhinoShark' && !e.armorBroken ? `-${dealt} (重甲!引去撞柱)` : `-${dealt}`,
          color: '#e8c48e',
          playerId: p.id,
        });
      }
      return;
    }

    // Hit shark(s): Official Raft chase-off rule (15 dmg = 3 Wood / 2 Metal / 1 Titanium or Machete)
    // + timed swimmer lunge parry cancels an incoming underwater bite immediately.
    if (hitShark) {
      const s = hitShark;
      s.hp -= spec.damage;
      s.hitFlash = SHARK_CONFIG.HIT_FLASH_TIME;
      p.sharkHits += 1;
      this.damageToolInSlot(p, p.selectedHotbar, 1);

      let chasedOff = false;
      const inChaseableState =
        s.phase === 'approach' || s.phase === 'telegraph' || s.phase === 'bite';
      if (s.hp > 0 && inChaseableState) {
        const isSwimmerParry =
          Boolean(s.targetPlayerId) && (s.phase === 'telegraph' || s.phase === 'bite');
        s.staggerHits += spec.damage;
        if (isSwimmerParry || s.staggerHits >= SHARK_CONFIG.INTERRUPT_DAMAGE) {
          s.staggerHits = 0;
          const wasPlayerTarget = Boolean(s.targetPlayerId);
          this.enterSharkRetreat(s, wasPlayerTarget, s.retreatDirX, s.retreatDirZ);
          chasedOff = true;
          this.emitEvent({
            kind: 'sharkHit',
            x: s.x,
            z: s.z,
            text: wasPlayerTarget ? `-${spec.damage} 打断扑咬!` : `-${spec.damage} 驱离鲨鱼!`,
            color: '#a3d17d',
            playerId: p.id,
          });
        } else {
          this.emitEvent({
            kind: 'sharkHit',
            x: s.x,
            z: s.z,
            text: `-${spec.damage} (驱离 ${Math.min(SHARK_CONFIG.INTERRUPT_DAMAGE, s.staggerHits)}/${SHARK_CONFIG.INTERRUPT_DAMAGE})`,
            color: '#f0d8a8',
            playerId: p.id,
          });
        }
      }
      if (!chasedOff && s.hp > 0) {
        this.emitEvent({ kind: 'sharkHit', x: s.x, z: s.z, text: `-${spec.damage}`, color: '#f0d8a8', playerId: p.id });
      }
      if (s.hp <= 0) {
        s.hp = 0;
        s.phase = 'dead';
        s.phaseTimer = randRange(SHARK_CONFIG.RESPAWN_MIN, SHARK_CONFIG.RESPAWN_MAX);
        s.chewLatched = false;
        s.staggerHits = 0;
        this.sharksKilled += 1;
        insertIntoSlots(p.inventory, 'rawMeat', 3);
        if (Math.random() < 0.6) insertIntoSlots(p.inventory, 'sharkHead', 1);
        this.emitEvent({ kind: 'sharkKill', x: s.x, z: s.z, text: '击杀鲨鱼! 生肉+3', color: '#f0cf6e', playerId: p.id });
        // Hard mode multi-shark spawn chance
        const diff = DIFFICULTY_CONFIGS[this.difficulty];
        if (diff.multiSharkChance > 0 && this.extraSharks.length < 1 && Math.random() < diff.multiSharkChance) {
          this.extraSharks.push(this.createInitialShark(this.players.size, Math.PI));
        }
      }
    }
  }

  /** Prepare shared caches once per tick, then update main + hard-mode extra sharks. */
  private updateSharkSubsystem(dt: number): void {
    this.prepareSharkTick();
    this.updateShark(this.shark, dt);
    for (let i = 0; i < this.extraSharks.length; i++) {
      this.updateShark(this.extraSharks[i], dt);
    }
  }

  /**
   * Clamp patrol targets away from island shorelines and narrow raft-island channels.
   * When the raft is anchored near land, the shark is kept on an outer open-water orbit.
   * Writes into a reusable scratch object (no per-tick allocations).
   */
  private clampSharkPatrolTarget(
    targetX: number,
    targetZ: number,
    orbit: { cx: number; cz: number; outerR: number },
    nearIsland: boolean,
    baseRadius: number
  ): { x: number; z: number } {
    const islandMargin = nearIsland ? 2.75 : 1.75;
    const proj = this.sharkNav.project(targetX, targetZ, 1.15, islandMargin);
    let tx = proj.x;
    let tz = proj.z;
    const pnx = proj.normalX;
    const pnz = proj.normalZ;
    if (proj.pushed) {
      const push = nearIsland ? 2.8 : 1.4;
      tx += pnx * push;
      tz += pnz * push;
    }
    if (!this.sharkNav.isClear(tx, tz, 1.15, islandMargin)) {
      const ang = Math.atan2(tz - orbit.cz, tx - orbit.cx);
      const r = Math.max(baseRadius, orbit.outerR + (nearIsland ? 4.8 : 3.8));
      tx = orbit.cx + Math.cos(ang) * r;
      tz = orbit.cz + Math.sin(ang) * r;
      if (!this.sharkNav.isClear(tx, tz, 1.05, islandMargin)) {
        tx = orbit.cx + Math.cos(ang + Math.PI) * r;
        tz = orbit.cz + Math.sin(ang + Math.PI) * r;
      }
    }
    const out = this.sharkPatrolTarget;
    out.x = tx;
    out.z = tz;
    return out;
  }

  /** Progress watchdog: if the shark is pinched/jittering near a shore for too long, force RETREAT. */
  private updateSharkStuckRecovery(
    s: SharkState,
    dt: number,
    orbit: { cx: number; cz: number; outerR: number }
  ): void {
    const active =
      s.phase === 'patrol' ||
      s.phase === 'cooldown' ||
      s.phase === 'approach' ||
      s.phase === 'retreat';
    if (!active) {
      s.stuckTimer = 0;
      s.stuckX = s.x;
      s.stuckZ = s.z;
      return;
    }
    if (s.stuckX === undefined || s.stuckZ === undefined) {
      s.stuckX = s.x;
      s.stuckZ = s.z;
      s.stuckTimer = 0;
      return;
    }
    const moved = hypot2(s.x - s.stuckX, s.z - s.stuckZ);
    if (moved < Math.max(0.012, dt * 0.22)) {
      s.stuckTimer = (s.stuckTimer ?? 0) + dt;
    } else {
      s.stuckTimer = 0;
      s.stuckX = s.x;
      s.stuckZ = s.z;
    }
    if ((s.stuckTimer ?? 0) < 1.35) return;

    // Choose a safe outward direction strongly repelled from the nearest island shoreline.
    let rx = s.x - orbit.cx;
    let rz = s.z - orbit.cz;
    const rl = hypot2(rx, rz) || 1;
    rx /= rl;
    rz /= rl;
    let nearestD = Infinity;
    let ax = 0;
    let az = 0;
    for (const isl of this.islands) {
      const { lx, lz } = oceanWorldToLocal(isl.wx, isl.wz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
      const d = hypot2(s.x - lx, s.z - lz);
      if (d < nearestD) {
        nearestD = d;
        const dd = d || 1;
        ax = (s.x - lx) / dd;
        az = (s.z - lz) / dd;
      }
    }
    if (nearestD < 28) {
      rx = rx * 0.28 + ax * 0.72;
      rz = rz * 0.28 + az * 0.72;
      const cl = hypot2(rx, rz) || 1;
      rx /= cl;
      rz /= cl;
    }
    s.stuckTimer = 0;
    s.stuckX = s.x;
    s.stuckZ = s.z;
    if (s.phase === 'retreat') {
      s.orbitDir = s.orbitDir === 1 ? -1 : 1;
      s.retreatDirX = rx;
      s.retreatDirZ = rz;
    } else {
      this.enterSharkRetreat(s, Boolean(s.targetPlayerId), rx, rz);
    }
  }

  private updateSharkLobby(dt: number): void {
    const s = this.shark;
    this.sharkNav.prepare(
      this.getSharkTileList(),
      this.islands,
      this.nav,
      this.tilesVersion,
      this.tiles.size
    );
    const orbit = this.getSharkOrbit();
    const r = Math.max(7.8, orbit.outerR + 3.6);
    s.orbitAngle += dt * 0.45 * s.orbitDir;
    const target = this.clampSharkPatrolTarget(
      orbit.cx + Math.cos(s.orbitAngle) * r,
      orbit.cz + Math.sin(s.orbitAngle) * r,
      orbit,
      this.islands.length > 0,
      r
    );
    const steered = this.steerShark(s, target.x, target.z, 4.0, dt, 6.0);
    s.x = steered.x;
    s.z = steered.z;
    s.angle = steered.angle;
    if (steered.pushed) {
      s.orbitAngle = Math.atan2(s.z - orbit.cz, s.x - orbit.cx);
    }
  }

  private keepSharkOutOfNoSwimZones(s: SharkState): void {
    const proj = this.sharkNav.project(s.x, s.z);
    s.x = proj.x;
    s.z = proj.z;
    if (proj.pushed) {
      const orbit = this.getSharkOrbit();
      s.orbitAngle = Math.atan2(s.z - orbit.cz, s.x - orbit.cx);
    }
  }

  private enterSharkRetreat(
    s: SharkState,
    wasPlayerTarget: boolean,
    awayX?: number,
    awayZ?: number,
    missed = false
  ): void {
    let rx = awayX ?? 0;
    let rz = awayZ ?? 0;
    if (hypot2(rx, rz) < 1e-4) {
      if (s.retreatDirX !== undefined && s.retreatDirZ !== undefined && hypot2(s.retreatDirX, s.retreatDirZ) > 1e-4) {
        rx = s.retreatDirX;
        rz = s.retreatDirZ;
      } else {
        const orbit = this.getSharkOrbit();
        const dx = s.x - orbit.cx;
        const dz = s.z - orbit.cz;
        const d = hypot2(dx, dz) || 1;
        rx = dx / d;
        rz = dz / d;
      }
    } else {
      const rl = hypot2(rx, rz);
      rx /= rl;
      rz /= rl;
    }

    s.phase = 'retreat';
    s.phaseTimer = SHARK_CONFIG.RETREAT_DURATION;
    if (wasPlayerTarget) {
      const playerCd = missed
        ? randRange(
            SHARK_CONFIG.PLAYER_BITE_MISS_COOLDOWN_MIN,
            SHARK_CONFIG.PLAYER_BITE_MISS_COOLDOWN_MAX
          )
        : randRange(
            SHARK_CONFIG.PLAYER_BITE_COOLDOWN_MIN,
            SHARK_CONFIG.PLAYER_BITE_COOLDOWN_MAX
          );
      s.playerAggroCooldown = playerCd;
      s.biteCooldown = Math.max(s.biteCooldown, playerCd);
    } else {
      s.biteCooldown = this.rollRaftAttackCooldown(false);
    }
    s.retreatDirX = rx;
    s.retreatDirZ = rz;
    s.attackAnchorX = undefined;
    s.attackAnchorZ = undefined;
    s.targetTileKey = null;
    s.targetPlayerId = null;
    s.windupProgress = 0;
    s.staggerHits = 0;
    s.biteResolved = true;
    s.biteSamples = 0;
    s.biteHit = false;
    s.chewLatched = false;
    s.approachTimer = 0;
    s.phaseTimer = SHARK_CONFIG.RETREAT_DURATION;
  }

  private startSwimmerChase(s: SharkState, swimmer: InternalPlayer): void {
    s.targetPlayerId = swimmer.id;
    s.targetTileKey = null;
    s.attackAnchorX = undefined;
    s.attackAnchorZ = undefined;
    s.biteResolved = false;
    s.biteSamples = 0;
    s.biteHit = false;
    s.chewLatched = false;
    s.staggerHits = 0;
    s.windupProgress = 0;
    s.approachTimer = 0;
    s.phaseTimer = 0;
    s.phase = 'approach';
  }

  private isBiteInReach(s: SharkState, tp: InternalPlayer): boolean {
    const dx = tp.x - s.x;
    const dz = tp.z - s.z;
    const dist = hypot2(dx, dz);
    if (dist > SHARK_CONFIG.PLAYER_BITE_RANGE) return false;
    if (dist <= SHARK_CONFIG.PLAYER_BITE_CLOSE_SNAP_DIST) return true;
    let diff = Math.atan2(dz, dx) - s.angle;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    return Math.abs(diff) <= SHARK_CONFIG.PLAYER_BITE_CONE_HALF_ANGLE;
  }

  private applySwimmerBite(s: SharkState, tp: InternalPlayer, diffMult: number): void {
    const dmg =
      SHARK_CONFIG.PLAYER_BITE_DAMAGE *
      diffMult *
      (1 - getPlayerArmorReduction(tp.equipment));
    tp.hp = Math.max(0, tp.hp - dmg);
    tp.hitFlash = 0.35;
    tp.invulnTimer = Math.max(tp.invulnTimer ?? 0, SHARK_CONFIG.PLAYER_BITE_INVULN_DURATION);
    // Apply underwater knockback away from the shark lunge (clamped out of solid island cores)
    const kdx = tp.x - s.x;
    const kdz = tp.z - s.z;
    const kLen = hypot2(kdx, kdz) || 1;
    const nx = kdx / kLen;
    const nz = kdz / kLen;
    const targetPx = tp.x + nx * SHARK_CONFIG.PLAYER_BITE_KNOCKBACK;
    const targetPz = tp.z + nz * SHARK_CONFIG.PLAYER_BITE_KNOCKBACK;
    const targetWp = localToOceanWorld(
      targetPx,
      targetPz,
      this.nav.raftX,
      this.nav.raftZ,
      this.nav.raftHeading
    );
    if (!isPointInsideIslandCore(targetWp.wx, targetWp.wz, this.islands, 0.35)) {
      tp.x = targetPx;
      tp.z = targetPz;
    }
    tp.vx = nx * 4.2;
    tp.vz = nz * 4.2;
    // Lock swimmer aggro cooldown immediately at bite settlement so a single bite
    // can never chain into an instant second lunge during the bite/retreat window.
    const playerCd = randRange(
      SHARK_CONFIG.PLAYER_BITE_COOLDOWN_MIN,
      SHARK_CONFIG.PLAYER_BITE_COOLDOWN_MAX
    );
    s.playerAggroCooldown = Math.max(s.playerAggroCooldown ?? 0, playerCd);
    s.biteCooldown = Math.max(s.biteCooldown, playerCd);
    // Set retreat direction opposite player so shark peels back naturally after biting
    s.retreatDirX = -nx;
    s.retreatDirZ = -nz;
    s.biteHit = true;
    this.emitEvent({
      kind: 'playerHurt',
      x: tp.x,
      z: tp.z,
      text: tp.hp <= 0 ? `致命撕咬 -${Math.round(dmg)}` : `鲨鱼撕咬 -${Math.round(dmg)}`,
      color: '#e05a4c',
      playerId: tp.id,
    });
  }

  /**
   * Explicit Raft-like Shark State Machine with Unified Raft/Island No-Swim Zone Enforcement:
   * PATROL -> APPROACH (to exterior Attack Anchor!) -> TELEGRAPH -> BITE (single hit) -> RETREAT (outward!) -> COOLDOWN -> PATROL
   */
  private updateShark(s: SharkState, dt: number): void {
    const diff = DIFFICULTY_CONFIGS[this.difficulty];
    if (s.hitFlash > 0) s.hitFlash = Math.max(0, s.hitFlash - dt);
    if (s.biteAnim > 0) s.biteAnim = Math.max(0, s.biteAnim - dt * 2.6);
    if ((s.playerAggroCooldown ?? 0) > 0) {
      s.playerAggroCooldown = Math.max(0, (s.playerAggroCooldown ?? 0) - dt);
    }

    if (this.debugFlags.sharkFrozen) {
      return;
    }

    if (s.phase === 'dead') {
      s.phaseTimer -= dt;
      s.deadY = Math.max(-1.6, s.deadY - dt * 0.9);
      if (s.phaseTimer <= 0) {
        const next = this.createInitialShark(Math.max(1, this.players.size));
        Object.assign(s, next);
      }
      return;
    }

    const orbit = this.getSharkOrbit();

    // Always ensure shark starts each step strictly outside raft hull & island core
    const preEv = this.sharkNav.evaluate(s.x, s.z, 0, 0);
    if (preEv.insideRaft || preEv.insideIsland) {
      this.keepSharkOutOfNoSwimZones(s);
    }

    // Shark bait overrides aggression for 60s (steers around raft & islands!)
    if (this.sharkBaits.length > 0) {
      const bait = this.sharkBaits[0];
      s.phase = 'bait';
      s.targetTileKey = null;
      s.targetPlayerId = null;
      s.attackAnchorX = undefined;
      s.attackAnchorZ = undefined;
      s.chewLatched = false;
      s.aggroSuppressed = true;
      const steered = this.steerShark(s, bait.x, bait.z, 4.5, dt, 8.0);
      s.x = steered.x;
      s.z = steered.z;
      s.angle = steered.angle;
      return;
    }
    if (s.phase === 'bait') {
      s.phase = 'cooldown';
      s.biteCooldown = Math.max(s.biteCooldown, 12);
      s.phaseTimer = s.biteCooldown;
    }

    // Anti-jitter / anti-beaching watchdog: escape pinched channels with an outward RETREAT.
    this.updateSharkStuckRecovery(s, dt, orbit);

    if (!diff.hostileEnemies) {
      s.phase = 'patrol';
      s.aggroSuppressed = true;
      s.orbitAngle += dt * 0.4 * s.orbitDir;
      const nearIsl = this.nearestIslandClearance < SHARK_CONFIG.ISLAND_SAFE_DIST + 1.5;
      const r = orbit.outerR + (nearIsl ? 4.5 : 3.6);
      const target = this.clampSharkPatrolTarget(
        orbit.cx + Math.cos(s.orbitAngle) * r,
        orbit.cz + Math.sin(s.orbitAngle) * r,
        orbit,
        nearIsl,
        r
      );
      const steered = this.steerShark(s, target.x, target.z, 4.2, dt, nearIsl ? 5.0 : 8.0);
      s.x = steered.x;
      s.z = steered.z;
      s.angle = steered.angle;
      if (steered.pushed) {
        s.orbitAngle = Math.atan2(s.z - orbit.cz, s.x - orbit.cx);
      }
      return;
    }

    const raftOuterR = orbit.outerR;
    const allPlayersAwayFromRaft = this.sharkAllPlayersAwayFromRaft;
    const nearIslandOrAnchored =
      this.nav.anchored || this.nearestIslandClearance < SHARK_CONFIG.ISLAND_SAFE_DIST;
    s.aggroSuppressed = allPlayersAwayFromRaft;
    const swimmer = this.debugFlags.sharkNoPlayerAttack
      ? undefined
      : this.findNearestValidSwimmer(s);

    // Abort in-flight targets if corresponding debug suppression flag was turned on.
    if (this.debugFlags.sharkNoPlayerAttack && s.targetPlayerId) {
      s.targetPlayerId = null;
      s.windupProgress = 0;
      s.biteResolved = true;
      s.phase = 'patrol';
    }
    if (this.debugFlags.sharkNoRaftAttack && s.targetTileKey) {
      s.targetTileKey = null;
      s.attackAnchorX = undefined;
      s.attackAnchorZ = undefined;
      s.chewLatched = false;
      s.windupProgress = 0;
      s.biteResolved = true;
      s.phase = 'patrol';
    }

    // 1. RETREAT: actively swim outward away from raft/player using obstacle-avoiding steering
    // (retreat always plays out naturally; no mid-retreat retargeting)
    if (s.phase === 'retreat') {
      s.phaseTimer -= dt;
      let rx = s.retreatDirX ?? 0;
      let rz = s.retreatDirZ ?? 0;
      if (hypot2(rx, rz) < 1e-4) {
        const dx = s.x - orbit.cx;
        const dz = s.z - orbit.cz;
        const d = hypot2(dx, dz) || 1;
        rx = dx / d;
        rz = dz / d;
        s.retreatDirX = rx;
        s.retreatDirZ = rz;
      }
      const steered = this.steerShark(s, s.x + rx * 10, s.z + rz * 10, SHARK_CONFIG.RETREAT_SPEED, dt, 6.0);
      s.x = steered.x;
      s.z = steered.z;
      s.angle = steered.angle;
      if (steered.blocked) {
        s.orbitDir = s.orbitDir === 1 ? -1 : 1;
      }
      if (s.phaseTimer <= 0) {
        s.orbitAngle = Math.atan2(s.z - orbit.cz, s.x - orbit.cx);
        s.retreatDirX = undefined;
        s.retreatDirZ = undefined;
        s.phase = this.isOnlyPlankBroken() ? 'patrol' : 'cooldown';
        s.phaseTimer = Math.max(1, s.biteCooldown);
      }
      return;
    }

    // High-priority close swimmer preempts raft approach regardless of raft biteCooldown.
    // Once committed to a single raft telegraph/bite, finish that single strike & retreat.
    if (!s.targetPlayerId && (!s.targetTileKey || s.phase === 'approach') && swimmer) {
      const distToShark = hypot2(swimmer.x - s.x, swimmer.z - s.z);
      if (
        distToShark <= SHARK_CONFIG.PLAYER_HIGH_PRIORITY_DIST &&
        (s.phase === 'approach' || s.phase === 'telegraph' || s.phase === 'bite')
      ) {
        this.startSwimmerChase(s, swimmer);
        return;
      }
    }

    // 2. COOLDOWN / PATROL: steer cleanly around raft hull & islands while ticking biteCooldown
    if (s.phase === 'cooldown' || s.phase === 'patrol') {
      const cdRate =
        allPlayersAwayFromRaft || this.debugFlags.sharkNoRaftAttack
          ? 0
          : nearIslandOrAnchored
            ? SHARK_CONFIG.ANCHORED_COOLDOWN_RATE
            : 1.0;

      if (s.biteCooldown > 0 && cdRate > 0) {
        s.biteCooldown = Math.max(0, s.biteCooldown - dt * cdRate);
      }
      s.phaseTimer = s.biteCooldown;
      if (s.phase === 'cooldown' && (s.biteCooldown <= 6 || this.isOnlyPlankBroken())) {
        s.phase = 'patrol';
      }

      const nearIsl = this.nearestIslandClearance < SHARK_CONFIG.ISLAND_SAFE_DIST + 1.5;
      const r = raftOuterR + (nearIsl ? 4.5 : 3.5);
      s.orbitAngle += dt * 0.44 * s.orbitDir;
      const target = this.clampSharkPatrolTarget(
        orbit.cx + Math.cos(s.orbitAngle) * r,
        orbit.cz + Math.sin(s.orbitAngle) * r,
        orbit,
        nearIsl,
        r
      );
      const steered = this.steerShark(
        s,
        target.x,
        target.z,
        Math.max(3.8, r * 0.46),
        dt,
        nearIsl ? 5.0 : 8.0
      );
      s.x = steered.x;
      s.z = steered.z;
      s.angle = steered.angle;
      if (steered.blocked || steered.hitIsland) {
        // Flip orbit direction smoothly when blocked by a shoreline so shark patrols the open arc!
        s.orbitAngle = Math.atan2(s.z - orbit.cz, s.x - orbit.cx);
        if (steered.hitIsland) {
          s.orbitDir = s.orbitDir === 1 ? -1 : 1;
        }
      }

      if (swimmer) {
        const distToShark = hypot2(swimmer.x - s.x, swimmer.z - s.z);
        const closeThreat = distToShark <= SHARK_CONFIG.PLAYER_HIGH_PRIORITY_DIST;
        // Player aggro frequency is independent of the longer raft bite cooldown!
        const recoveryBlocked = (s.playerAggroCooldown ?? 0) > 0 && !closeThreat;
        if (!recoveryBlocked) {
          this.startSwimmerChase(s, swimmer);
          return;
        }
      }

      // Pick an exposed edge tile that has a VALID exterior Attack Anchor clear of islands!
      if (s.biteCooldown <= 0 && !allPlayersAwayFromRaft && !this.debugFlags.sharkNoRaftAttack) {
        const edges = this.getExposedEdgeTiles();
        const anchoredCandidates = edges
          .map((t) => ({
            tile: t,
            anchor: this.sharkNav.computeAttackAnchor(t, this.tiles, s.x, s.z),
          }))
          .filter((c): c is { tile: TileState; anchor: NonNullable<typeof c.anchor> } => c.anchor !== null);
        if (anchoredCandidates.length > 0) {
          // Prefer closer exposed edges; avoid core stations & freshly-respawned players when alternatives exist
          const isProtectedEdge = (tile: TileState): boolean => {
            if (
              tile.station === 'storageSmall' ||
              tile.station === 'storageMedium' ||
              tile.station === 'researchTable' ||
              tile.station === 'receiver'
            ) {
              return true;
            }
            const tw = tileToWorld(tile.gx, tile.gz);
            for (const pl of this.players.values()) {
              if ((pl.invulnTimer ?? 0) > 0 && hypot2(pl.x - tw.x, pl.z - tw.z) < 2.2) {
                return true;
              }
            }
            return false;
          };
          const unprotected = anchoredCandidates.filter((c) => !isProtectedEdge(c.tile));
          const poolSource = unprotected.length > 0 ? unprotected : anchoredCandidates;
          poolSource.sort(
            (a, b) => hypot2(a.anchor.x - s.x, a.anchor.z - s.z) - hypot2(b.anchor.x - s.x, b.anchor.z - s.z)
          );
          const pickPool = poolSource.slice(0, Math.min(3, poolSource.length));
          const picked = pickPool[Math.floor(Math.random() * pickPool.length)];
          s.targetTileKey = picked.anchor.tileKey;
          s.attackAnchorX = picked.anchor.x;
          s.attackAnchorZ = picked.anchor.z;
          s.retreatDirX = picked.anchor.nx;
          s.retreatDirZ = picked.anchor.nz;
          s.targetPlayerId = null;
          s.biteResolved = false;
          s.biteSamples = 0;
          s.biteHit = false;
          s.chewLatched = false;
          s.staggerHits = 0;
          s.approachTimer = 0;
          s.phaseTimer = 0;
          s.phase = 'approach';
        } else {
          s.biteCooldown = 14;
          s.phaseTimer = 14;
        }
      }
      return;
    }

    // 3. APPROACH: steer around raft & islands to exterior ATTACK ANCHOR (never straight through hull!)
    if (s.phase === 'approach') {
      let tx = 0;
      let tz = 0;
      let faceAngle = s.angle;
      let stopDist = 0.55;

      if (s.targetPlayerId) {
        const tp = this.players.get(s.targetPlayerId);
        if (
          !tp ||
          !tp.inWater ||
          tp.downed ||
          this.debugFlags.godMode ||
          hypot2(tp.x - orbit.cx, tp.z - orbit.cz) > raftOuterR + SHARK_CONFIG.PLAYER_AGGRO_MAX_DIST
        ) {
          s.targetPlayerId = null;
          s.phase = 'patrol';
          s.phaseTimer = 0;
          const missCd = randRange(
            SHARK_CONFIG.PLAYER_BITE_MISS_COOLDOWN_MIN,
            SHARK_CONFIG.PLAYER_BITE_MISS_COOLDOWN_MAX
          );
          s.playerAggroCooldown = Math.max(s.playerAggroCooldown ?? 0, missCd);
          s.biteCooldown = Math.max(s.biteCooldown, missCd);
          return;
        }
        s.phaseTimer += dt;
        s.approachTimer = (s.approachTimer ?? 0) + dt;
        if ((s.approachTimer ?? 0) >= 0.5) {
          s.approachTimer = 0;
          if (!this.isPlayerReachableByShark(tp)) {
            this.emitShoreSafeHint(tp);
            this.enterSharkRetreat(s, true, s.x - tp.x, s.z - tp.z, true);
            return;
          }
        }
        if (s.phaseTimer > SHARK_CONFIG.PLAYER_APPROACH_TIMEOUT) {
          this.emitShoreSafeHint(tp);
          this.enterSharkRetreat(s, true, s.x - tp.x, s.z - tp.z, true);
          return;
        }
        tx = tp.x;
        tz = tp.z;
        faceAngle = Math.atan2(tz - s.z, tx - s.x);
        stopDist = 1.9;
      } else if (s.targetTileKey) {
        // Once latched, never release the building target because players left the deck.
        const t = this.tiles.get(s.targetTileKey);
        if (!this.isTileSharkTargetable(t)) {
          s.targetTileKey = null;
          s.attackAnchorX = undefined;
          s.attackAnchorZ = undefined;
          s.phase = 'patrol';
          s.biteCooldown = Math.max(s.biteCooldown, 10);
          return;
        }
        let ax = s.attackAnchorX;
        let az = s.attackAnchorZ;
        let anx = s.retreatDirX;
        let anz = s.retreatDirZ;
        let anchorFace = s.angle;
        const anchorValid =
          ax !== undefined &&
          az !== undefined &&
          anx !== undefined &&
          anz !== undefined &&
          this.sharkNav.isClear(
            ax,
            az,
            SHARK_RAFT_MARGIN * 0.9,
            SHARK_ISLAND_MARGIN * 0.85
          );
        if (!anchorValid) {
          const anchor = this.sharkNav.computeAttackAnchor(t, this.tiles, s.x, s.z);
          if (!anchor) {
            s.targetTileKey = null;
            s.attackAnchorX = undefined;
            s.attackAnchorZ = undefined;
            s.phase = 'patrol';
            s.biteCooldown = Math.max(s.biteCooldown, 8);
            return;
          }
          ax = anchor.x;
          az = anchor.z;
          anx = anchor.nx;
          anz = anchor.nz;
          anchorFace = anchor.faceAngle;
          s.attackAnchorX = anchor.x;
          s.attackAnchorZ = anchor.z;
          s.retreatDirX = anchor.nx;
          s.retreatDirZ = anchor.nz;
        }
        tx = ax!;
        tz = az!;
        faceAngle = anchorFace;
        if (anchorValid) {
          // Reuse stored anchor facing derived from retreat normal.
          faceAngle = Math.atan2(-anz!, -anx!);
        }
        stopDist = 0.58;
      } else {
        s.phase = 'patrol';
        return;
      }

      const d = hypot2(tx - s.x, tz - s.z);
      if (d > stopDist) {
        const steered = this.steerShark(
          s,
          tx,
          tz,
          s.targetPlayerId ? SHARK_CONFIG.SWIMMER_APPROACH_SPEED : SHARK_CONFIG.APPROACH_SPEED,
          dt,
          s.targetPlayerId ? 10.5 : 8.0
        );
        s.x = steered.x;
        s.z = steered.z;
        s.angle = steered.angle;
      } else {
        if (s.targetPlayerId) {
          const tp = this.players.get(s.targetPlayerId);
          if (tp && !this.isPlayerReachableByShark(tp)) {
            this.emitShoreSafeHint(tp);
            this.enterSharkRetreat(s, true, s.x - tp.x, s.z - tp.z, true);
            return;
          }
        } else if (s.attackAnchorX !== undefined && s.attackAnchorZ !== undefined) {
          s.x = s.attackAnchorX;
          s.z = s.attackAnchorZ;
          this.keepSharkOutOfNoSwimZones(s);
        }
        s.angle = faceAngle;
        s.phase = 'telegraph';
        s.windupProgress = 0;
        s.staggerHits = 0;
        s.biteResolved = false;
        s.biteSamples = 0;
        s.biteHit = false;
        s.phaseTimer = 0;
        this.emitEvent({
          kind: 'windup',
          x: tx,
          z: tz,
          text: s.targetPlayerId ? '警告：鲨鱼扑咬!' : '警告：鲨鱼准备啃船!',
          color: '#e0895c',
        });
      }
      return;
    }

    // 4. TELEGRAPH: hold strictly outside Attack Anchor (interruptible by spear!)
    if (s.phase === 'telegraph') {
      if (s.targetPlayerId) {
        const tp = this.players.get(s.targetPlayerId);
        if (!tp || !tp.inWater || tp.downed || hypot2(tp.x - s.x, tp.z - s.z) > 4.8) {
          s.targetPlayerId = null;
          s.phase = 'patrol';
          s.windupProgress = 0;
          const missCd = randRange(
            SHARK_CONFIG.PLAYER_BITE_MISS_COOLDOWN_MIN,
            SHARK_CONFIG.PLAYER_BITE_MISS_COOLDOWN_MAX
          );
          s.playerAggroCooldown = Math.max(s.playerAggroCooldown ?? 0, missCd);
          s.biteCooldown = Math.max(s.biteCooldown, missCd);
          return;
        }
        s.angle = Math.atan2(tp.z - s.z, tp.x - s.x);
      } else if (s.targetTileKey) {
        const t = this.tiles.get(s.targetTileKey);
        if (!this.isTileSharkTargetable(t)) {
          s.targetTileKey = null;
          s.attackAnchorX = undefined;
          s.attackAnchorZ = undefined;
          s.phase = 'patrol';
          s.windupProgress = 0;
          s.biteCooldown = Math.max(s.biteCooldown, 12);
          return;
        }
        this.keepSharkOutOfNoSwimZones(s);
      }

      const windupDur = s.targetPlayerId
        ? SHARK_CONFIG.SWIMMER_TELEGRAPH_DURATION
        : s.chewLatched
          ? SHARK_CONFIG.CHEW_TELEGRAPH_DURATION
          : SHARK_CONFIG.TELEGRAPH_DURATION;
      s.windupProgress = Math.min(1, s.windupProgress + dt / windupDur);
      if (s.windupProgress >= 1) {
        s.phase = 'bite';
        s.biteTimer = SHARK_CONFIG.BITE_ANIM_DURATION;
        s.biteAnim = 1;
        s.biteResolved = false;
        s.biteSamples = 0;
        s.biteHit = false;
      }
      return;
    }

    // 5. BITE: single-settlement strike with forgiving cone + one mid-window re-sample
    if (s.phase === 'bite') {
      if (!s.biteResolved) {
        if (s.targetPlayerId) {
          const samples = s.biteSamples ?? 0;
          const canSample =
            samples === 0 ||
            (samples === 1 && s.biteTimer <= SHARK_CONFIG.BITE_ANIM_DURATION * 0.5);
          if (canSample) {
            s.biteSamples = samples + 1;
            const tp = this.players.get(s.targetPlayerId);
            const inReach =
              tp &&
              !tp.downed &&
              tp.inWater &&
              !this.debugFlags.godMode &&
              (tp.invulnTimer ?? 0) <= 0 &&
              this.isBiteInReach(s, tp);
            if (inReach && tp) {
              s.biteResolved = true;
              this.applySwimmerBite(s, tp, diff.enemyDamageMult);
            } else if ((s.biteSamples ?? 0) >= 2) {
              // Final miss: short retry cooldown, never full raft/player cooldown.
              s.biteResolved = true;
              s.biteHit = false;
              const missCd = randRange(
                SHARK_CONFIG.PLAYER_BITE_MISS_COOLDOWN_MIN,
                SHARK_CONFIG.PLAYER_BITE_MISS_COOLDOWN_MAX
              );
              s.playerAggroCooldown = missCd;
              s.biteCooldown = Math.max(s.biteCooldown, missCd);
            }
          }
        } else {
          s.biteResolved = true;
          s.biteHit = true;
          if (s.targetTileKey) {
            const t = this.tiles.get(s.targetTileKey);
            if (this.isTileSharkTargetable(t)) {
              // Cap each shark attack to at most 1 durability tier (never multi-tier one-shot).
              const rawDmg = SHARK_CONFIG.BITE_DAMAGE * diff.enemyDamageMult;
              const tileDmg = diff.enemyDamageMult <= 0 ? 0 : Math.min(SHARK_CONFIG.BITE_DAMAGE, rawDmg);
              t.hp -= tileDmg;
              t.hitFlash = 0.25;
              t.shakeTimer = 0.35;
              const wc = tileToWorld(t.gx, t.gz);
              this.emitEvent({ kind: 'bite', x: wc.x, z: wc.z, text: '鲨鱼啃咬!', color: '#e07a68' });
              if (t.hp <= 0) {
                let floor0Count = 0;
                for (const tile of this.tiles.values()) {
                  if (tile.floor === 0) floor0Count += 1;
                }
                if (t.floor === 0 && floor0Count <= 1) {
                  // Only one foundation left: damage it to broken (hp = 0) instead of deleting it.
                  t.hp = 0;
                  this.tilesVersion += 1;
                  this.emitEvent({ kind: 'break', x: wc.x, z: wc.z, text: '最后一块地基被咬坏!' });
                } else {
                  this.refundOrphanBlueprintsOnTile(t.gx, t.gz, t.floor, null);
                  this.tiles.delete(s.targetTileKey);
                  if (t.floor === 0) {
                    const upperKey = tileKey(t.gx, t.gz, 1);
                    if (this.tiles.has(upperKey)) {
                      this.refundOrphanBlueprintsOnTile(t.gx, t.gz, 1, null);
                      this.tiles.delete(upperKey);
                    }
                  }
                  this.tilesVersion += 1;
                  this.emitEvent({ kind: 'break', x: wc.x, z: wc.z, text: '地基被咬碎!' });
                }
              }
            } else {
              // Topology changed (built over / became a bridge tile): abort latch instead of
              // damaging a middle tile that would split the raft.
              s.targetTileKey = null;
              s.attackAnchorX = undefined;
              s.attackAnchorZ = undefined;
              s.biteHit = false;
            }
          }
        }
      }

      this.keepSharkOutOfNoSwimZones(s);
      s.biteTimer -= dt;
      if (s.biteTimer <= 0) {
        const wasPlayer = Boolean(s.targetPlayerId);
        const missed = wasPlayer && !s.biteHit;
        if (!wasPlayer && s.targetTileKey) {
          const targetTile = this.tiles.get(s.targetTileKey);
          // Official Raft: Bruce stays latched chewing until the tile breaks (hp <= 0)
          // or the player chases him off with 15 cumulative spear damage (3 Wood / 2 Metal / 1 Titanium).
          if (this.isTileSharkTargetable(targetTile) && targetTile.hp > 0 && s.biteHit) {
            s.chewLatched = true;
            s.phase = 'telegraph';
            s.windupProgress = 0;
            s.biteResolved = false;
            s.biteSamples = 0;
            s.biteHit = false;
            s.phaseTimer = 0;
            return;
          }
        }
        s.chewLatched = false;
        this.enterSharkRetreat(s, wasPlayer, s.retreatDirX, s.retreatDirZ, missed);
      }
    }
  }
  // -------------------------------------------------------------------------
  // Built-in Debug Modifier Commands (guarded by server env / dev / host gate)
  // -------------------------------------------------------------------------
  handleDebugCommand(playerId: string, cmd: DebugCommand): { ok: boolean; message: string } {
    const p = this.players.get(playerId);
    const px = p?.x ?? 0;
    const pz = p?.z ?? 0;

    if (cmd.kind === 'toggleGodMode') {
      this.debugFlags.godMode = !this.debugFlags.godMode;
      if (this.debugFlags.godMode) {
        for (const pl of this.players.values()) {
          pl.hp = pl.maxHp;
          pl.downed = false;
        }
      }
      this.invalidateDeltaCache();
      return { ok: true, message: `无敌模式已${this.debugFlags.godMode ? '开启' : '关闭'}` };
    }

    if (cmd.kind === 'toggleLockVitals') {
      this.debugFlags.lockVitals = !this.debugFlags.lockVitals;
      if (this.debugFlags.lockVitals) {
        for (const pl of this.players.values()) {
          pl.hunger = SURVIVAL_CONFIG.PLAYER_MAX_HUNGER;
          pl.thirst = SURVIVAL_CONFIG.PLAYER_MAX_THIRST;
          pl.oxygen = pl.maxOxygen;
          pl.hp = pl.maxHp;
          pl.downed = false;
        }
      }
      this.invalidateDeltaCache();
      return {
        ok: true,
        message: `锁饥饿/口渴/血量已${this.debugFlags.lockVitals ? '开启' : '关闭'}`,
      };
    }

    if (cmd.kind === 'toggleFreeBuild') {
      this.debugFlags.freeBuild = !this.debugFlags.freeBuild;
      this.invalidateDeltaCache();
      return {
        ok: true,
        message: `建造不消耗材料已${this.debugFlags.freeBuild ? '开启（制作/扩建/建造免耗材）' : '关闭（恢复正常扣材）'}`,
      };
    }

    if (cmd.kind === 'toggleAnchor') {
      let existingAnchor: TileState | undefined;
      for (const t of this.tiles.values()) {
        if (
          t.station === 'anchorThrow' ||
          t.station === 'anchorStationary' ||
          t.station === 'anchorAdv'
        ) {
          existingAnchor = t;
          break;
        }
      }
      if (existingAnchor) {
        existingAnchor.stationToggle = !existingAnchor.stationToggle;
        this.debugAnchorOverride = false;
        if (existingAnchor.stationToggle) {
          this.nav.anchored = true;
          this.nav.raftVx = 0;
          this.nav.raftVz = 0;
          this.nav.raftSpeed = 0;
        }
        this.invalidateDeltaCache();
        return { ok: true, message: existingAnchor.stationToggle ? '已一键抛锚锁定' : '已起锚启航' };
      }
      this.debugAnchorOverride = !this.debugAnchorOverride;
      this.nav.anchored = this.debugAnchorOverride;
      if (this.debugAnchorOverride) {
        this.nav.raftVx = 0;
        this.nav.raftVz = 0;
        this.nav.raftSpeed = 0;
      }
      this.invalidateDeltaCache();
      return { ok: true, message: this.debugAnchorOverride ? '已一键抛锚锁定' : '已解除调试抛锚' };
    }

    if (cmd.kind === 'resetSharkCooldown') {
      const sharks = [this.shark, ...this.extraSharks];
      for (const s of sharks) {
        if (s.phase === 'dead') {
          Object.assign(s, this.createInitialShark(Math.max(1, this.players.size)));
        }
        const cd = this.rollRaftAttackCooldown(false);
        s.phase = 'cooldown';
        s.biteCooldown = cd;
        s.phaseTimer = cd;
        s.targetTileKey = null;
        s.targetPlayerId = null;
        s.windupProgress = 0;
        s.biteResolved = true;
      }
      return { ok: true, message: `已重置鲨鱼冷却 (${Math.round(this.shark.biteCooldown)}s)` };
    }

    if (cmd.kind === 'triggerSharkAttack') {
      if (this.shark.phase === 'dead') {
        Object.assign(this.shark, this.createInitialShark(Math.max(1, this.players.size)));
      }
      this.debugFlags.sharkFrozen = false;
      this.debugFlags.sharkNoRaftAttack = false;
      this.shark.phase = 'patrol';
      this.shark.biteCooldown = 0;
      this.shark.phaseTimer = 0;
      this.shark.biteResolved = false;
      this.shark.targetPlayerId = null;
      this.shark.targetTileKey = null;
      this.invalidateDeltaCache();
      return { ok: true, message: '已触发鲨鱼立即发起一次靠近/前摇/单次啃咬（仅扣 1 格耐久）' };
    }

    if (cmd.kind === 'triggerSharkPlayerAttack') {
      if (this.shark.phase === 'dead') {
        Object.assign(this.shark, this.createInitialShark(Math.max(1, this.players.size)));
      }
      this.debugFlags.sharkFrozen = false;
      this.debugFlags.sharkNoPlayerAttack = false;
      let target: InternalPlayer | undefined;
      let bestD = Infinity;
      for (const pl of this.players.values()) {
        if (!pl.inWater || pl.downed) continue;
        const d = hypot2(pl.x - this.shark.x, pl.z - this.shark.z);
        if (d < bestD) {
          bestD = d;
          target = pl;
        }
      }
      if (!target) {
        this.invalidateDeltaCache();
        return { ok: false, message: '当前没有在水中活动的玩家，请先入水后再测试咬人' };
      }
      this.shark.playerAggroCooldown = 0;
      this.startSwimmerChase(this.shark, target);
      this.invalidateDeltaCache();
      return { ok: true, message: `已触发鲨鱼追击玩家「${target.name}」` };
    }

    if (cmd.kind === 'toggleSharkNoRaftAttack') {
      this.debugFlags.sharkNoRaftAttack = !this.debugFlags.sharkNoRaftAttack;
      if (this.debugFlags.sharkNoRaftAttack && this.shark.targetTileKey) {
        this.shark.targetTileKey = null;
        this.shark.attackAnchorX = undefined;
        this.shark.attackAnchorZ = undefined;
        this.shark.chewLatched = false;
        this.shark.phase = 'patrol';
      }
      this.invalidateDeltaCache();
      return {
        ok: true,
        message: `鲨鱼禁止咬船已${this.debugFlags.sharkNoRaftAttack ? '开启（仅巡逻/咬人）' : '关闭'}`,
      };
    }

    if (cmd.kind === 'toggleSharkNoPlayerAttack') {
      this.debugFlags.sharkNoPlayerAttack = !this.debugFlags.sharkNoPlayerAttack;
      if (this.debugFlags.sharkNoPlayerAttack && this.shark.targetPlayerId) {
        this.shark.targetPlayerId = null;
        this.shark.phase = 'patrol';
      }
      this.invalidateDeltaCache();
      return {
        ok: true,
        message: `鲨鱼禁止咬人已${this.debugFlags.sharkNoPlayerAttack ? '开启（仅巡逻/咬船）' : '关闭'}`,
      };
    }

    if (cmd.kind === 'toggleSharkFrozen') {
      this.debugFlags.sharkFrozen = !this.debugFlags.sharkFrozen;
      this.invalidateDeltaCache();
      return {
        ok: true,
        message: `冻结鲨鱼 AI 已${this.debugFlags.sharkFrozen ? '开启' : '关闭'}`,
      };
    }

    if (cmd.kind === 'unlockAllItems') {
      let researchAdded = 0;
      for (const ri of RESEARCH_ITEMS) {
        if (!this.researched.has(ri.id)) {
          this.researched.add(ri.id);
          researchAdded += 1;
        }
      }
      let blueprintsAdded = 0;
      for (const bp of Object.keys(BLUEPRINT_REQUIREMENTS) as BlueprintId[]) {
        if (!this.unlockedBlueprints.has(bp)) {
          this.unlockedBlueprints.add(bp);
          blueprintsAdded += 1;
        }
      }
      this.invalidateDeltaCache();
      if (p) {
        this.emitEvent({
          kind: 'research',
          x: px,
          z: pz,
          text: '已一键解锁全部物品/蓝图',
          color: '#a3d17d',
          playerId: p.id,
        });
      }
      return {
        ok: true,
        message: `已一键解锁全部物品/蓝图（新增研究 ${researchAdded} 项 · 新增蓝图 ${blueprintsAdded} 项，现共 ${this.researched.size}/${RESEARCH_ITEMS.length} 研究 · ${this.unlockedBlueprints.size}/${Object.keys(BLUEPRINT_REQUIREMENTS).length} 蓝图）`,
      };
    }

    if (cmd.kind === 'giveStarterMats') {
      if (!p) return { ok: false, message: '未找到玩家' };
      const kit: Array<[ItemId, number]> = [
        ['wood', 20],
        ['plastic', 20],
        ['leaf', 15],
        ['rope', 10],
        ['scrap', 10],
        ['stone', 10],
        ['metalIngot', 6],
        ['spearMetal', 1],
        ['hookPlastic', 1],
        ['torch', 1],
        ['cupFresh', 1],
        ['cookedMeat', 4],
      ];
      for (const [itemId, qty] of kit) {
        insertIntoSlots(p.inventory, itemId, qty);
      }
      this.emitEvent({
        kind: 'pickup',
        x: px,
        z: pz,
        text: '已发放测试物资包',
        color: '#f0cf6e',
        playerId: p.id,
      });
      this.invalidateDeltaCache();
      return { ok: true, message: '已发放基础测试材料与金属矛' };
    }

    if (cmd.kind === 'spawnDebrisWave') {
      const flow = this.computeDebrisFlowLocal();
      const mag = Math.hypot(flow.fx, flow.fz) || 1;
      const ux = flow.fx / mag;
      const uz = flow.fz / mag;
      const perpX = -uz;
      const perpZ = ux;
      let spawned = 0;
      for (let i = 0; i < 8; i++) {
        const spread = (i - 3.5) * 2.2;
        const sx = -ux * 14 + perpX * spread;
        const sz = -uz * 14 + perpZ * spread;
        const wp = localToOceanWorld(sx, sz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
        if (!isPointInsideIslandCore(wp.wx, wp.wz, this.islands, 1.2)) {
          this.spawnDebrisAt(this.rollDebrisKind(), sx, sz);
          spawned++;
        }
      }
      return { ok: true, message: `已生成 ${spawned} 个上游漂浮物用于碰撞/绕流测试` };
    }

    if (cmd.kind === 'spawnShark') {
      if (this.extraSharks.length >= 3) {
        return { ok: false, message: '额外鲨鱼数量已达上限 (3)' };
      }
      const s = this.createInitialShark(Math.max(1, this.players.size), Math.PI * 0.5 * (this.extraSharks.length + 1));
      this.extraSharks.push(s);
      this.invalidateDeltaCache();
      return { ok: true, message: `已生成鲨鱼（当前共 ${1 + this.extraSharks.length} 条）` };
    }

    if (cmd.kind === 'clearSharks') {
      this.extraSharks = [];
      const all = [this.shark];
      for (const s of all) {
        s.phase = 'dead';
        s.phaseTimer = 99999;
        s.deadY = -1.6;
        s.biteCooldown = 99999;
        s.targetTileKey = null;
        s.targetPlayerId = null;
        s.windupProgress = 0;
        s.biteResolved = true;
      }
      this.sharkBaits = [];
      this.invalidateDeltaCache();
      return { ok: true, message: '已清理全部鲨鱼' };
    }

    if (cmd.kind === 'setTimeOfDay') {
      const presets = [0.25, 0.5, 0.75, 0.92];
      let next = Number(cmd.timeOfDay);
      if (!Number.isFinite(next)) {
        next = presets.find((p) => p > this.clock.timeOfDay + 0.04) ?? presets[0];
      }
      next = ((next % 1) + 1) % 1;
      this.clock.timeOfDay = next;
      this.clock.phase = getDayPhase(next);
      this.invalidateDeltaCache();
      const phaseLabel =
        this.clock.phase === 'dawn'
          ? '黎明'
          : this.clock.phase === 'day'
            ? '白天'
            : this.clock.phase === 'dusk'
              ? '黄昏'
              : '夜晚';
      return { ok: true, message: `已切换时间至${phaseLabel} (${next.toFixed(2)})` };
    }

    if (cmd.kind === 'setWeather') {
      const order: WeatherKind[] = ['clear', 'windy', 'rain', 'fog'];
      let next = cmd.weather;
      if (!next || !order.includes(next)) {
        const idx = order.indexOf(this.clock.weather);
        next = order[(idx + 1) % order.length];
      }
      this.clock.weather = next;
      this.clock.weatherTimer = 120;
      const cfg = WEATHER_CONFIG[next];
      this.clock.rainIntensity = cfg.rainRate;
      this.clock.fogIntensity = cfg.fogTarget;
      this.invalidateDeltaCache();
      return { ok: true, message: `已切换天气为${cfg.name}` };
    }

    if (cmd.kind === 'setWind') {
      const presets = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
      let next = Number(cmd.windAngle);
      if (!Number.isFinite(next)) {
        // Advance to next cardinal wind direction (90 deg steps)
        const step = Math.PI / 2;
        next = Math.round((this.nav.windAngle + step) / step) * step;
      }
      this.nav.windAngle = next;
      if (Number.isFinite(Number(cmd.windSpeed))) {
        this.nav.windSpeed = clamp(Number(cmd.windSpeed), 0.4, 4.0);
      }
      this.invalidateDeltaCache();
      const deg = Math.round((((next * 180) / Math.PI) % 360 + 360) % 360);
      return { ok: true, message: `已切换风向为 ${deg}° (风速 ${this.nav.windSpeed.toFixed(1)})` };
    }

    if (cmd.kind === 'forceCloudSave') {
      return { ok: false, message: '云存档快照需由服务端房间会话处理' };
    }

    if (cmd.kind === 'warpNearIsland') {
      const dist = clamp(Number(cmd.distance ?? 35) || 35, 16, 80);
      const islandType = cmd.islandType ?? 'nearest';

      // Align heading straight North (-Z) and wind blowing North (-Z) directly toward target island
      this.nav.raftHeading = 0;
      this.nav.windAngle = -Math.PI / 2;
      this.nav.windSpeed = 2.4;

      let target: IslandEntity | undefined;
      if (islandType === 'story') {
        target =
          this.islands.find((i) => i.storyId && !i.completed) ??
          this.islands.find((i) => Boolean(i.storyId));
      } else if (islandType === 'nearest') {
        let bestD = Infinity;
        for (const isl of this.islands) {
          if ((isl.sinkProgress ?? 0) >= 0.85) continue;
          const d = Math.hypot(isl.wx - this.nav.raftX, isl.wz - this.nav.raftZ);
          if (d < bestD) {
            bestD = d;
            target = isl;
          }
        }
      }

      const forwardX = Math.sin(this.nav.raftHeading);
      const forwardZ = -Math.cos(this.nav.raftHeading);

      if (target && (islandType === 'nearest' || islandType === 'story')) {
        // Position raft strictly `dist` meters upstream of the island shore along heading
        const col = getIslandCollider(target);
        const raftR = this.getRaftOuterRadius();
        const centerDist = col.coreRadius + raftR + dist;
        this.nav.raftX = target.wx - forwardX * centerDist;
        this.nav.raftZ = target.wz - forwardZ * centerDist;
      } else {
        // Spawn a fresh aligned debug island directly ahead of the raft at exact shore distance `dist`
        const isRaft = islandType === 'abandonedRaft';
        const rad = isRaft ? 5.5 : 14;
        const coreR = rad * 0.92;
        const raftR = this.getRaftOuterRadius();
        const centerDist = coreR + raftR + dist;
        const wx = this.nav.raftX + forwardX * centerDist;
        const wz = this.nav.raftZ + forwardZ * centerDist;
        const dbgId = `dbg_isl_${this.tick}`;
        const isl: IslandEntity = {
          id: dbgId,
          name: isRaft ? '调试废弃木筏' : '调试热带大岛',
          biome: isRaft ? 'ocean' : 'tropicalLarge',
          wx,
          wz,
          radius: rad,
          seed: this.tick + 777,
          hasTradingPost: !isRaft,
          sinking: isRaft ? false : undefined,
          sinkProgress: isRaft ? 0 : undefined,
          nodes: [
            { id: this.tick * 100 + 1, kind: isRaft ? 'crate' : 'palm', localX: -3, localZ: -2, submerged: false, hp: 3, maxHp: 3, harvested: false, containerSlots: isRaft ? createSupplyCrateSlots() : undefined },
            { id: this.tick * 100 + 2, kind: isRaft ? 'scrap' : 'mango', localX: 3.5, localZ: 1.5, submerged: false, hp: 3, maxHp: 3, harvested: false },
            { id: this.tick * 100 + 3, kind: isRaft ? 'crate' : 'pineapple', localX: 0, localZ: 3.2, submerged: false, hp: 2, maxHp: 2, harvested: false, containerSlots: isRaft ? createSupplyCrateSlots() : undefined },
            { id: this.tick * 100 + 4, kind: 'sand', localX: 0, localZ: rad + 3.2, submerged: true, hp: 2, maxHp: 2, harvested: false },
          ],
          puzzleProgress: 0,
          completed: false,
          bossSpawned: false,
          visited: false,
        };
        this.islands.push(isl);
        target = isl;
      }

      // Snap any off-raft players cleanly back onto the raft deck during warp
      const deckPos = tileToWorld(0, 0);
      for (const pl of this.players.values()) {
        if (!this.getTileAtWorld(pl.x, pl.z, pl.floor)) {
          pl.x = deckPos.x;
          pl.z = deckPos.z;
          pl.floor = 0;
          pl.inWater = false;
          pl.diving = false;
          pl.surface = 'deck';
          pl.onIslandId = null;
          pl.inputQueue.length = 0;
        }
        const wp = localToOceanWorld(pl.x, pl.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
        pl.worldX = wp.wx;
        pl.worldZ = wp.wz;
      }

      // Optional anchor or forward drift calibration
      if (cmd.autoAnchor) {
        this.debugAnchorOverride = true;
        this.nav.anchored = true;
        this.nav.raftVx = 0;
        this.nav.raftVz = 0;
        this.nav.raftSpeed = 0;
      } else {
        this.debugAnchorOverride = false;
        for (const t of this.tiles.values()) {
          if (t.station === 'anchorThrow' || t.station === 'anchorStationary' || t.station === 'anchorAdv') {
            t.stationToggle = false;
          }
        }
        this.nav.anchored = false;
        this.nav.raftVx = forwardX * 2.4;
        this.nav.raftVz = forwardZ * 2.4;
        this.nav.raftSpeed = 2.4;
      }

      // Clear any debris overlapping the target island
      for (let i = this.debris.length - 1; i >= 0; i--) {
        const d = this.debris[i];
        const wp = localToOceanWorld(d.x, d.z, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
        if (isPointInsideIslandCore(wp.wx, wp.wz, this.islands, 1.5)) {
          this.debris.splice(i, 1);
        }
      }

      if (cmd.resetShark) {
        const cd = this.rollRaftAttackCooldown(false);
        this.shark.phase = 'cooldown';
        this.shark.biteCooldown = cd;
        this.shark.phaseTimer = cd;
        this.shark.targetTileKey = null;
        this.shark.targetPlayerId = null;
      }

      this.ensureNearbyChunks(false);
      this.invalidateDeltaCache();
      this.emitEvent({
        kind: 'radarPing',
        x: px,
        z: pz,
        text: `已对齐「${target?.name ?? '目标岛屿'}」(${dist}m 前方)`,
        color: '#8fd4c4',
        playerId,
      });
      return {
        ok: true,
        message: `已跳至「${target?.name ?? '目标岛屿'}」前方 ${dist}m${cmd.autoAnchor ? '（已抛锚）' : '（顺流接近中）'}`,
      };
    }

    return { ok: false, message: '未知调试指令' };
  }

  invalidateDeltaCache(): void {
    this.lastTileSigs.clear();
    this.lastBlueprintsSig = '';
    this.lastIslandsSig = '';
    this.lastMetaSig = '';
    this.lastStatsSig = '';
    this.lastAnimalsSig = '';
    this.lastEnemiesSig = '';
    this.lastBaitsSig = '';
    this.lastProjSig = '';
    this.lastExtraSharksSig = '';
    this.lastPlayerInvSigs.clear();
    this.lastPlayerHookIdle.clear();
    this.lastPlayerFishIdle.clear();
  }

  private getVisibleIslands(): IslandEntity[] {
    const out: IslandEntity[] = [];
    for (let i = 0; i < this.islands.length; i++) {
      const isl = this.islands[i];
      const { lx, lz } = oceanWorldToLocal(isl.wx, isl.wz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
      const d = Math.hypot(lx, lz);
      if (d < 120 || (isl.storyId && d < 155)) {
        out.push(d - isl.radius < 85 ? isl : { ...isl, nodes: [] });
      }
    }
    return out;
  }

  private getVisibleAnimals(): AnimalEntity[] {
    const out: AnimalEntity[] = [];
    for (let i = 0; i < this.animals.length; i++) {
      const a = this.animals[i];
      if (a.onRaft || a.captured || a.carriedBy !== null) {
        out.push(a);
        continue;
      }
      const { lx, lz } = oceanWorldToLocal(a.wx, a.wz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
      if (Math.hypot(lx, lz) < 85) out.push(a);
    }
    return out;
  }

  /**
   * Compact dirty-gated delta state for 10Hz online broadcast.
   * - Per-tile incremental patches (tilePatches + removedTileKeys) avoid re-sending whole rafts
   * - Quantizes hot floats directly (eliminates slow JSON.stringify replacer!)
   * - Omits unchanged static islands, inventories, idle hooks/fishing, and stationary/empty collections
   */
  buildDelta(perf?: ServerPerfMetrics): StateDelta {
    this.deltaTickCounter++;
    const forcePeriodicSync = this.deltaTickCounter % 50 === 0; // safety heartbeat every 5s
    const events = this.eventsBuffer.splice(0, this.eventsBuffer.length);

    // 1. Per-tile dirty signature diffing
    const firstTileSync = this.lastTileSigs.size === 0 || forcePeriodicSync;
    const tilePatches: TileState[] = [];
    const removedTileKeys: string[] = [];
    const seenTileKeys = new Set<string>();

    for (const [k, t] of this.tiles.entries()) {
      seenTileKeys.add(k);
      const chestSig =
        t.chestSlots.length > 0
          ? t.chestSlots
              .map((s, idx) => (s ? `${idx}:${s.itemId}:${s.qty}:${s.durability ?? ''}:${s.charge ?? ''}` : ''))
              .join('.')
          : '';
      const wallSig = getEdgeWallEntries(t)
        .map((e) => `${e.edge}:${e.wall.kind}:${e.wall.toggle ? 1 : 0}`)
        .join('|');
      const sig = `${t.gx},${t.gz},${t.floor},${t.shape},${(t.shapeRotation ?? 0).toFixed(3)},${t.hp},${t.armored ? 1 : 0},${t.paintColor ?? ''},${t.station ?? ''},${t.stationRotation.toFixed(3)},${wallSig},${t.stationState},${Math.round(t.stationProgress * 20)},${t.stationCount},${t.stationToggle ? 1 : 0},${Math.round(t.stationFuel)},${Math.round(t.stationWater)},${Math.round(t.stationBattery)},${t.stationLabel},${t.crop ? Math.round(t.crop.growth * 20) + ':' + Math.round(t.crop.water * 10) : ''},${t.hitFlash > 0 ? 1 : 0},${t.shakeTimer > 0 ? 1 : 0},${chestSig}`;
      if (this.lastTileSigs.get(k) !== sig) {
        this.lastTileSigs.set(k, sig);
        if (!firstTileSync) {
          tilePatches.push(t);
        }
      }
    }
    for (const oldKey of this.lastTileSigs.keys()) {
      if (!seenTileKeys.has(oldKey)) {
        this.lastTileSigs.delete(oldKey);
        if (!firstTileSync) removedTileKeys.push(oldKey);
      }
    }

    // 2. Check active blueprints dirty signature
    const bpList = Array.from(this.blueprints.values());
    let bpSig = `${bpList.length}|`;
    for (let i = 0; i < bpList.length; i++) {
      const bp = bpList[i];
      const cSig = Object.entries(bp.contributed)
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([k, v]) => `${k}:${v}`)
        .join(',');
      bpSig += `${bp.blueprintId}:${bp.gridX},${bp.gridY}@${bp.floor}:${bp.itemId}:${bp.rotation.toFixed(2)}:${cSig};`;
    }
    const blueprintsDirty = forcePeriodicSync || bpSig !== this.lastBlueprintsSig;
    if (blueprintsDirty) this.lastBlueprintsSig = bpSig;

    // 3. Check visible islands dirty signature
    const visibleIslands = this.getVisibleIslands();
    let islSig = `${visibleIslands.length}|`;
    for (const isl of visibleIslands) {
      let harvestedCount = 0;
      let crateSig = '';
      for (let i = 0; i < isl.nodes.length; i++) {
        const node = isl.nodes[i];
        if (node.harvested) harvestedCount++;
        if (node.kind === 'crate' && Array.isArray(node.containerSlots)) {
          crateSig += `${node.id}:`;
          for (const slot of node.containerSlots) {
            crateSig += slot
              ? `${slot.itemId}:${slot.qty}:${slot.durability ?? ''}:${slot.charge ?? ''},`
              : ',';
          }
          crateSig += ';';
        }
      }
      islSig += `${isl.id}:${isl.nodes.length}:${harvestedCount}:${Math.round((isl.sinkProgress ?? 0) * 50)}:${isl.puzzleProgress}:${isl.completed ? 1 : 0}:${isl.visited ? 1 : 0}:${crateSig};`;
    }
    const islandsDirty = forcePeriodicSync || islSig !== this.lastIslandsSig;
    if (islandsDirty) this.lastIslandsSig = islSig;

    // 3. Check meta (researched, blueprints, trading, story, radar) dirty signature
    const metaSig = `${this.researched.size}|${this.unlockedBlueprints.size}|${this.trading.reputation}|${this.trading.tier}|${this.story.currentChapter}|${this.story.completedIslands.length}|${this.story.victoryAchieved ? 1 : 0}|${this.nav.receiverReady ? 1 : 0}|${this.nav.targetFrequency}|${Math.round(this.nav.raftX / 4)}|${Math.round(this.nav.raftZ / 4)}|${Math.round(this.nav.raftHeading * 10)}|${this.debugFlags.godMode ? 1 : 0}|${this.debugFlags.lockVitals ? 1 : 0}|${this.debugFlags.freeBuild ? 1 : 0}|${this.debugFlags.sharkNoRaftAttack ? 1 : 0}|${this.debugFlags.sharkNoPlayerAttack ? 1 : 0}|${this.debugFlags.sharkFrozen ? 1 : 0}|${this.paused ? 1 : 0}`;
    const metaDirty = forcePeriodicSync || metaSig !== this.lastMetaSig;
    if (metaDirty) this.lastMetaSig = metaSig;

    const statsObj = {
      elapsed: r2(this.elapsed),
      maxTiles: this.maxTiles,
      totalCaught: this.totalCaught,
      sharksKilled: this.sharksKilled,
      enemiesKilled: this.enemiesKilled,
      islandsVisited: this.islands.filter((i) => i.visited).length,
      distanceSailed: Math.round(this.distanceSailed),
    };
    const statsSig = `${statsObj.maxTiles}|${statsObj.totalCaught}|${statsObj.sharksKilled}|${statsObj.enemiesKilled}|${statsObj.islandsVisited}|${statsObj.distanceSailed}`;
    const statsDirty = forcePeriodicSync || statsSig !== this.lastStatsSig;
    if (statsDirty) this.lastStatsSig = statsSig;

    // 4. Compact rounded players (inventory, equipment, idle hook & idle fishing omitted when unchanged!)
    const playersDelta: PlayerDeltaState[] = [];
    for (const p of this.players.values()) {
      let invSig = `${p.inventory.length}|`;
      for (let i = 0; i < p.inventory.length; i++) {
        const s = p.inventory[i];
        if (s) invSig += `${i}:${s.itemId}:${s.qty}:${s.durability ?? ''}:${s.charge ?? ''},`;
      }
      invSig += `|${p.equipment.head?.itemId ?? ''},${p.equipment.body?.itemId ?? ''},${p.equipment.legs?.itemId ?? ''},${p.equipment.back?.itemId ?? ''},${p.equipment.feet?.itemId ?? ''},${p.equipment.accessory?.itemId ?? ''}`;
      const invDirty = forcePeriodicSync || this.lastPlayerInvSigs.get(p.id) !== invSig;
      if (invDirty) this.lastPlayerInvSigs.set(p.id, invSig);

      const hookIsIdle = p.hook.phase === 'idle';
      const sendHook = forcePeriodicSync || !hookIsIdle || this.lastPlayerHookIdle.get(p.id) !== true;
      this.lastPlayerHookIdle.set(p.id, hookIsIdle);

      const fishIsIdle = !p.fishing.active;
      const sendFish = forcePeriodicSync || !fishIsIdle || this.lastPlayerFishIdle.get(p.id) !== true;
      this.lastPlayerFishIdle.set(p.id, fishIsIdle);

      const pd: PlayerDeltaState = {
        id: p.id,
        name: p.name,
        charIndex: p.charIndex,
        connected: p.connected,
        x: r2(p.x),
        z: r2(p.z),
        floor: p.floor,
        vx: r2(p.vx),
        vz: r2(p.vz),
        aimAngle: r2(p.aimAngle),
        facingX: p.facingX,
        inWater: p.inWater,
        diving: p.diving,
        oxygen: r2(p.oxygen),
        maxOxygen: p.maxOxygen,
        hp: r2(p.hp),
        maxHp: p.maxHp,
        hunger: r2(p.hunger),
        bonusHunger: r2(p.bonusHunger),
        thirst: r2(p.thirst),
        bonusThirst: r2(p.bonusThirst),
        downed: p.downed,
        respawnTimer: r2(p.respawnTimer ?? 0),
        invulnTimer: r2(p.invulnTimer ?? 0),
        carryingPlayerId: p.carryingPlayerId,
        carryingAnimalId: p.carryingAnimalId,
        sleeping: p.sleeping,
        reviveProgress: r2(p.reviveProgress),
        selectedHotbar: p.selectedHotbar,
        buildMode: p.buildMode,
        selectedPaint: p.selectedPaint,
        openChestKey: p.openChestKey,
        openPanel: p.openPanel,
        openStationKey: p.openStationKey,
        hitFlash: r2(p.hitFlash),
        spearSwing: r2(p.spearSwing),
        spearCooldown: r2(p.spearCooldown),
        caughtCount: p.caughtCount,
        sharkHits: p.sharkHits,
        walkPhase: r2(p.walkPhase),
        eatFlash: r2(p.eatFlash),
        drinkFlash: r2(p.drinkFlash),
        detectorSignal: r2(p.detectorSignal),
        detectorBeepTimer: r2(p.detectorBeepTimer),
        ziplineRide: p.ziplineRide,
        lastProcessedInput: p.lastProcessedInput ?? 0,
        lastAckSeq: p.lastProcessedInput ?? 0,
        onIslandId: p.onIslandId ?? null,
        worldX: p.worldX !== undefined ? Math.round(p.worldX * 1000) / 1000 : undefined,
        worldZ: p.worldZ !== undefined ? Math.round(p.worldZ * 1000) / 1000 : undefined,
        surface: p.surface,
      };
      if (sendHook) {
        pd.hook = {
          ...p.hook,
          charge: r2(p.hook.charge),
          x: r2(p.hook.x),
          y: r2(p.hook.y),
          z: r2(p.hook.z),
          flightT: r2(p.hook.flightT),
        };
      }
      if (sendFish) {
        pd.fishing = {
          ...p.fishing,
          bobberX: r2(p.fishing.bobberX),
          bobberZ: r2(p.fishing.bobberZ),
          timer: r2(p.fishing.timer),
          biteWindow: r2(p.fishing.biteWindow),
        };
      }
      if (invDirty) {
        pd.inventory = p.inventory;
        pd.equipment = p.equipment;
      }
      playersDelta.push(pd);
    }

    const roundShark = (sh: SharkState): SharkState => ({
      ...sh,
      x: r2(sh.x),
      z: r2(sh.z),
      angle: r2(sh.angle),
      orbitAngle: r2(sh.orbitAngle),
      orbitRadius: r2(sh.orbitRadius),
      phaseTimer: r2(sh.phaseTimer),
      biteCooldown: r2(sh.biteCooldown),
      biteTimer: r2(sh.biteTimer),
      hitFlash: r2(sh.hitFlash),
      biteAnim: r2(sh.biteAnim),
      windupProgress: r2(sh.windupProgress),
      deadY: r2(sh.deadY),
    });

    const delta: StateDelta = {
      phase: this.phase,
      paused: this.paused,
      difficulty: this.difficulty,
      time: r2(this.time),
      elapsed: r2(this.elapsed),
      tick: this.tick,
      nav: {
        ...this.nav,
        raftX: r2(this.nav.raftX),
        raftZ: r2(this.nav.raftZ),
        raftHeading: r2(this.nav.raftHeading),
        raftVx: r2(this.nav.raftVx),
        raftVz: r2(this.nav.raftVz),
        raftSpeed: r2(this.nav.raftSpeed),
        windAngle: r2(this.nav.windAngle),
        windSpeed: r2(this.nav.windSpeed),
        engineLoadRatio: r2(this.nav.engineLoadRatio),
        sailBoost: r2(this.nav.sailBoost),
      },
      clock: {
        ...this.clock,
        timeOfDay: Math.round(this.clock.timeOfDay * 1000) / 1000,
        weatherTimer: r2(this.clock.weatherTimer),
        rainIntensity: r2(this.clock.rainIntensity),
        fogIntensity: r2(this.clock.fogIntensity),
      },
      shark: roundShark(this.shark),
      debris: this.debris.map((d) => ({
        ...d,
        x: r2(d.x),
        z: r2(d.z),
        vx: r2(d.vx),
        vz: r2(d.vz),
        rot: r2(d.rot),
        swayPhase: r2(d.swayPhase),
        scale: r2(d.scale),
        spawnBounce: r2(d.spawnBounce),
      })),
      players: playersDelta,
      events,
      gameoverReason: this.gameoverReason,
      wipeRespawnTimer: r2(this.wipeRespawnTimer),
      perf,
      debug: { ...this.debugFlags },
    };

    // Dirty-gated collections (omit when empty & unchanged)
    const extraSharksSig = this.extraSharks.length > 0 ? `${this.extraSharks.length}:${this.tick}` : '0';
    if (forcePeriodicSync || extraSharksSig !== this.lastExtraSharksSig) {
      this.lastExtraSharksSig = extraSharksSig;
      delta.extraSharks = this.extraSharks.map(roundShark);
    }

    const baitsSig = this.sharkBaits.length > 0 ? `${this.sharkBaits.length}:${this.tick}` : '0';
    if (forcePeriodicSync || baitsSig !== this.lastBaitsSig) {
      this.lastBaitsSig = baitsSig;
      delta.sharkBaits = this.sharkBaits.map((b) => ({ ...b, x: r2(b.x), z: r2(b.z), ttl: r2(b.ttl) }));
    }

    const projSig = this.projectiles.length > 0 ? `${this.projectiles.length}:${this.tick}` : '0';
    if (forcePeriodicSync || projSig !== this.lastProjSig) {
      this.lastProjSig = projSig;
      delta.projectiles = this.projectiles.map((pr) => ({
        ...pr,
        x: r2(pr.x),
        y: r2(pr.y),
        z: r2(pr.z),
        vx: r2(pr.vx),
        vy: r2(pr.vy),
        vz: r2(pr.vz),
        ttl: r2(pr.ttl),
      }));
    }

    const visAnimals = this.getVisibleAnimals();
    const animalsSig =
      visAnimals.length > 0
        ? visAnimals.map((a) => `${a.id}:${Math.round(a.x * 10)},${Math.round(a.z * 10)},${a.captured ? 1 : 0},${a.carriedBy ?? ''},${a.readyProduce ?? ''}`).join(';')
        : '0';
    if (forcePeriodicSync || animalsSig !== this.lastAnimalsSig) {
      this.lastAnimalsSig = animalsSig;
      delta.animals = visAnimals.map((a) => ({
        ...a,
        x: r2(a.x),
        z: r2(a.z),
        wx: r2(a.wx),
        wz: r2(a.wz),
        hunger: r2(a.hunger),
        produceTimer: r2(a.produceTimer),
        walkPhase: r2(a.walkPhase),
        targetX: r2(a.targetX),
        targetZ: r2(a.targetZ),
        idleTimer: r2(a.idleTimer),
      }));
    }

    const enemiesSig =
      this.enemies.length > 0
        ? this.enemies.map((e) => `${e.id}:${Math.round(e.x * 10)},${Math.round(e.z * 10)},${e.hp},${e.phase},${e.birdState ?? ''}`).join(';')
        : '0';
    if (forcePeriodicSync || enemiesSig !== this.lastEnemiesSig) {
      this.lastEnemiesSig = enemiesSig;
      delta.enemies = this.enemies.map((e) => ({
        ...e,
        x: r2(e.x),
        z: r2(e.z),
        wx: e.wx !== undefined ? r2(e.wx) : undefined,
        wz: e.wz !== undefined ? r2(e.wz) : undefined,
        timer: r2(e.timer),
        hitFlash: r2(e.hitFlash),
      }));
    }

    if (firstTileSync) {
      delta.tiles = Array.from(this.tiles.values());
    } else {
      if (tilePatches.length > 0) delta.tilePatches = tilePatches;
      if (removedTileKeys.length > 0) delta.removedTileKeys = removedTileKeys;
    }

    if (blueprintsDirty) {
      delta.blueprints = bpList.map((bp) => ({
        ...bp,
        required: { ...bp.required },
        contributed: { ...bp.contributed },
      }));
    }
    if (islandsDirty) delta.islands = visibleIslands;
    if (metaDirty) {
      delta.researched = Array.from(this.researched);
      delta.unlockedBlueprints = Array.from(this.unlockedBlueprints);
      delta.trading = this.trading;
      delta.story = this.story;
      // Original Raft rule: NEVER leak radar blips before receiver + antennas are powered and ready!
      delta.radarBlips = this.nav.receiverReady
        ? computeRadarBlips(this.nav, this.islands, this.story)
        : [];
    }
    if (statsDirty) delta.stats = statsObj;

    return delta;
  }

  private findSafeRaftRespawnPoint(): { x: number; z: number } {
    const baseTiles: TileState[] = [];
    for (const t of this.tiles.values()) {
      if (t.floor === 0) baseTiles.push(t);
    }
    if (baseTiles.length === 0) {
      this.tiles.set(tileKey(0, 0, 0), this.makeTile(0, 0, 0, 'square', 1));
      this.tilesVersion += 1;
      return tileToWorld(0, 0);
    }
    const open = baseTiles.filter((t) => t.station === null);
    const candidates = open.length > 0 ? open : baseTiles;
    candidates.sort((a, b) => Math.hypot(a.gx, a.gz) - Math.hypot(b.gx, b.gz));
    return tileToWorld(candidates[0].gx, candidates[0].gz);
  }

  private respawnPlayerOnRaft(p: InternalPlayer, applyPenalty: boolean): void {
    const safe = this.findSafeRaftRespawnPoint();
    const diffCfg = DIFFICULTY_CONFIGS[this.difficulty];
    let lostItems = 0;
    if (applyPenalty && !diffCfg.keepInvOnGiveUp && !this.debugFlags.godMode) {
      // Raft-style penalty: clear loose non-hotbar backpack slots; keep hotbar tools, raft, chests & save intact
      for (let i = CONTAINER_CONFIG.HOTBAR_SLOTS; i < p.inventory.length; i++) {
        if (p.inventory[i]) {
          lostItems += p.inventory[i]!.qty;
          p.inventory[i] = null;
        }
      }
    }
    p.downed = false;
    p.reviveProgress = 0;
    p.respawnTimer = 0;
    p.invulnTimer = SURVIVAL_CONFIG.RESPAWN_INVULN_SECONDS;
    p.hp = SURVIVAL_CONFIG.RESPAWN_HP;
    p.hunger = Math.max(SURVIVAL_CONFIG.RESPAWN_HUNGER_FLOOR, p.hunger);
    p.thirst = Math.max(SURVIVAL_CONFIG.RESPAWN_THIRST_FLOOR, p.thirst);
    p.oxygen = p.maxOxygen;
    p.diving = false;
    p.inWater = false;
    p.floor = 0;
    p.x = safe.x;
    p.z = safe.z;
    p.vx = 0;
    p.vz = 0;
    p.onIslandId = null;
    p.worldX = undefined;
    p.worldZ = undefined;
    p.hook = this.createIdleHook(safe.x, safe.z);
    this.lastPlayerInvSigs.delete(p.id);
    this.emitEvent({
      kind: 'playerRevive',
      x: safe.x,
      z: safe.z,
      text:
        lostItems > 0
          ? `${p.name} 已在木筏复活（丢失背包 ${lostItems} 件）`
          : `${p.name} 已在木筏安全复活`,
      color: '#8ac46c',
      playerId: p.id,
    });
  }

  private checkGameOver(dt: number): void {
    // Never delete save, destroy room, or reset raft on player death or team wipe!
    const aliveTiles = Array.from(this.tiles.values()).filter((t) => t.floor === 0).length;
    if (aliveTiles === 0) {
      this.tiles.set(tileKey(0, 0, 0), this.makeTile(0, 0, 0, 'square', 1));
      this.tilesVersion += 1;
    }

    const allDowned =
      this.players.size > 0 && Array.from(this.players.values()).every((p) => p.downed);
    if (allDowned) {
      if (this.wipeRespawnTimer <= 0) {
        this.wipeRespawnTimer = SURVIVAL_CONFIG.WIPE_RESPAWN_COUNTDOWN_SECONDS;
        this.emitEvent({
          kind: 'playerDown',
          x: 0,
          z: 0,
          text: `全员倒地！${Math.ceil(this.wipeRespawnTimer)} 秒后集体在木筏复活（木筏与存档保留）`,
          color: '#e0895c',
        });
      }
      this.gameoverReason = '';
      this.wipeRespawnTimer = Math.max(0, this.wipeRespawnTimer - dt);
      if (this.wipeRespawnTimer <= 0) {
        for (const p of this.players.values()) {
          this.respawnPlayerOnRaft(p, true);
        }
        this.emitEvent({
          kind: 'playerRevive',
          x: 0,
          z: 0,
          text: '全员已在木筏安全复活！',
          color: '#8ee8a4',
        });
      }
    } else {
      this.wipeRespawnTimer = 0;
      this.gameoverReason = '';
    }
  }

  snapshot(): GameSnapshot {
    const events = this.eventsBuffer.splice(0, this.eventsBuffer.length);
    const radarBlips = this.nav.receiverReady
      ? computeRadarBlips(this.nav, this.islands, this.story)
      : [];

    // Filter islands to camera-visible set for lean bandwidth (camera far=160)
    const visibleIslands = this.islands
      .map((isl) => {
        const { lx, lz } = oceanWorldToLocal(isl.wx, isl.wz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
        return { isl, d: Math.hypot(lx, lz) };
      })
      .filter(({ isl, d }) => d < 120 || Boolean(isl.storyId && d < 155))
      .map(({ isl, d }) => (d - isl.radius < 85 ? isl : { ...isl, nodes: [] }));

    // Only transmit animals on/near the raft or being carried
    const visibleAnimals = this.animals.filter((a) => {
      if (a.onRaft || a.captured || a.carriedBy !== null) return true;
      const { lx, lz } = oceanWorldToLocal(a.wx, a.wz, this.nav.raftX, this.nav.raftZ, this.nav.raftHeading);
      return Math.hypot(lx, lz) < 85;
    });

    const players: PlayerState[] = Array.from(this.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      charIndex: p.charIndex,
      connected: p.connected,
      x: p.x,
      z: p.z,
      floor: p.floor,
      vx: p.vx,
      vz: p.vz,
      aimAngle: p.aimAngle,
      facingX: p.facingX,
      inWater: p.inWater,
      diving: p.diving,
      oxygen: p.oxygen,
      maxOxygen: p.maxOxygen,
      hp: p.hp,
      maxHp: p.maxHp,
      hunger: p.hunger,
      bonusHunger: p.bonusHunger,
      thirst: p.thirst,
      bonusThirst: p.bonusThirst,
      downed: p.downed,
      respawnTimer: p.respawnTimer ?? 0,
      invulnTimer: p.invulnTimer ?? 0,
      carryingPlayerId: p.carryingPlayerId,
      carryingAnimalId: p.carryingAnimalId,
      sleeping: p.sleeping,
      reviveProgress: p.reviveProgress,
      inventory: p.inventory,
      equipment: p.equipment,
      selectedHotbar: p.selectedHotbar,
      buildMode: p.buildMode,
      selectedPaint: p.selectedPaint,
      openChestKey: p.openChestKey,
      openPanel: p.openPanel,
      openStationKey: p.openStationKey,
      hitFlash: p.hitFlash,
      spearSwing: p.spearSwing,
      spearCooldown: p.spearCooldown,
      caughtCount: p.caughtCount,
      sharkHits: p.sharkHits,
      hook: p.hook,
      fishing: p.fishing,
      walkPhase: p.walkPhase,
      eatFlash: p.eatFlash,
      drinkFlash: p.drinkFlash,
      detectorSignal: p.detectorSignal,
      detectorBeepTimer: p.detectorBeepTimer,
      ziplineRide: p.ziplineRide,
      lastProcessedInput: p.lastProcessedInput ?? 0,
      lastAckSeq: p.lastProcessedInput ?? 0,
      onIslandId: p.onIslandId ?? null,
      worldX: p.worldX,
      worldZ: p.worldZ,
      surface: p.surface,
    }));

    return {
      roomCode: this.roomCode,
      seed: this.seed,
      difficulty: this.difficulty,
      phase: this.phase,
      paused: this.paused,
      time: this.time,
      elapsed: this.elapsed,
      tick: this.tick,
      researched: Array.from(this.researched),
      unlockedBlueprints: Array.from(this.unlockedBlueprints),
      tiles: Array.from(this.tiles.values()),
      blueprints: Array.from(this.blueprints.values()).map((bp) => ({
        ...bp,
        required: { ...bp.required },
        contributed: { ...bp.contributed },
      })),
      debris: this.debris,
      players,
      shark: this.shark,
      extraSharks: this.extraSharks,
      sharkBaits: this.sharkBaits,
      projectiles: this.projectiles,
      islands: visibleIslands,
      animals: visibleAnimals,
      enemies: this.enemies,
      nav: this.nav,
      clock: this.clock,
      trading: this.trading,
      story: this.story,
      radarBlips,
      events,
      stats: {
        elapsed: this.elapsed,
        maxTiles: this.maxTiles,
        totalCaught: this.totalCaught,
        sharksKilled: this.sharksKilled,
        enemiesKilled: this.enemiesKilled,
        islandsVisited: this.islands.filter((i) => i.visited).length,
        distanceSailed: Math.round(this.distanceSailed),
      },
      gameoverReason: this.gameoverReason,
      wipeRespawnTimer: this.wipeRespawnTimer,
      debug: { ...this.debugFlags },
    };
  }
}

export { distToRect, localToOceanWorld, oceanWorldToLocal, PLAYER_RADIUS, MAX_RAFT_RADIUS };
