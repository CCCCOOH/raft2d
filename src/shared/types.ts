import type { AccountProfile } from './account.js';

export type DifficultyId = 'creative' | 'peaceful' | 'easy' | 'normal' | 'hard';

export type WeatherKind = 'clear' | 'windy' | 'rain' | 'fog';

export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night';

export type FloorLevel = 0 | 1; // 0 = 1F main deck, 1 = 2F elevated deck

export type SurfaceZone = 'deck' | 'island' | 'shallow' | 'deep';

export type ResourceKind =
  | 'wood'
  | 'plastic'
  | 'leaf'
  | 'barrel'
  | 'crate'
  | 'rawFish'
  | 'sharkMeat'
  | 'scrap'
  | 'stone'
  | 'sand'
  | 'clay'
  | 'metalOre'
  | 'copperOre'
  | 'seaweed'
  | 'pearl'
  | 'egg'
  | 'feather'
  | 'titaniumOre'
  | 'explosiveGoo';

export type EquipSlot = 'head' | 'body' | 'legs' | 'back' | 'feet' | 'accessory';

export type ItemId =
  // T0 Materials
  | 'wood'
  | 'plastic'
  | 'leaf'
  | 'rope'
  // T1/T2 Materials
  | 'scrap'
  | 'nail'
  | 'stone'
  | 'sand'
  | 'clay'
  | 'brick'
  | 'metalOre'
  | 'copperOre'
  | 'titaniumOre'
  | 'metalIngot'
  | 'copperIngot'
  | 'titaniumIngot'
  | 'glass'
  | 'circuit'
  | 'bolt'
  | 'hinge'
  | 'seaweed'
  | 'vineGoo'
  | 'explosiveGoo'
  | 'explosivePowder'
  | 'wool'
  | 'feather'
  | 'leather'
  | 'pearl'
  | 'trashCube'
  | 'tradeCoin'
  | 'vendingToken'
  | 'biofuel'
  | 'honeycomb'
  | 'honeyJar'
  | 'dirt'
  | 'ductTape'
  | 'mechanicalPart'
  // Paints & Flowers
  | 'flowerRed'
  | 'flowerYellow'
  | 'flowerBlue'
  | 'flowerWhite'
  | 'flowerBlack'
  | 'paintRed'
  | 'paintYellow'
  | 'paintBlue'
  | 'paintWhite'
  | 'paintBlack'
  | 'paintGreen'
  | 'paintGold'
  // Seeds
  | 'seedPotato'
  | 'seedBeet'
  | 'seedWatermelon'
  | 'seedPineapple'
  | 'seedStrawberry'
  | 'seedBanana'
  | 'seedPalm'
  | 'seedMango'
  | 'seedPine'
  | 'seedFlowerRed'
  | 'seedFlowerYellow'
  | 'seedFlowerBlue'
  | 'seedFlowerWhite'
  | 'seedFlowerBlack'
  // Produce & Ingredients
  | 'potato'
  | 'beet'
  | 'watermelon'
  | 'pineapple'
  | 'strawberry'
  | 'banana'
  | 'coconut'
  | 'mango'
  | 'redBerry'
  | 'mushroom'
  | 'turmeric'
  | 'chili'
  | 'egg'
  | 'milk'
  | 'rawMeat'
  | 'cookedMeat'
  | 'rawFish'
  | 'cookedFish'
  | 'rawDrumstick'
  | 'cookedDrumstick'
  | 'rawPomfret'
  | 'rawTilapia'
  | 'rawMackerel'
  | 'rawSalmon'
  | 'rawCatfish'
  | 'rawPuffer'
  | 'rareFishT1'
  | 'rareFishT2'
  | 'rareFishT3'
  | 'sharkHead'
  | 'boarHead'
  | 'pufferHead'
  | 'bearHead'
  | 'hyenaHead'
  // Cooked Dishes & Drinks (Bonus golden saturation!)
  | 'clayBowl'
  | 'vegetableSoup'
  | 'sharkDinner'
  | 'salmonSalad'
  | 'coconutChicken'
  | 'headBroth'
  | 'simpleSmoothie'
  | 'coconutBeat'
  | 'strawberrySmoothie'
  | 'redBerryDrink'
  | 'mangoSmoothie'
  // Containers (Water cycle)
  | 'cupEmpty'
  | 'cupSalt'
  | 'cupFresh'
  | 'bottleEmpty'
  | 'bottleSalt'
  | 'bottleFresh'
  | 'canteenEmpty'
  | 'canteenSalt'
  | 'canteenFresh'
  | 'bucketEmpty'
  | 'bucketMilk'
  // Fishing & Bait & Utility
  | 'fishingRodWood'
  | 'fishingRodMetal'
  | 'baitBasic'
  | 'baitAdvanced'
  | 'baitRareT1'
  | 'baitRareT2'
  | 'baitRareT3'
  | 'sharkBait'
  | 'nameTag'
  | 'paintBrush'
  | 'firework'
  | 'healingSalve'
  | 'goodSalve'
  | 'simpleBomb'
  | 'keycard'
  | 'boltCutter'
  | 'ziplineTool'
  | 'torch'
  | 'netCanister'
  // Tools & Weapons
  | 'hookPlastic'
  | 'hookScrap'
  | 'hookTitanium'
  | 'axeStone'
  | 'axeMetal'
  | 'axeTitanium'
  | 'spearWood'
  | 'spearMetal'
  | 'spearTitanium'
  | 'machete'
  | 'paddle'
  | 'bowWood'
  | 'bowTitanium'
  | 'arrowStone'
  | 'arrowMetal'
  | 'arrowTitanium'
  | 'shovel'
  | 'shears'
  | 'sweepNet'
  | 'netLauncher'
  | 'metalDetector'
  // Power
  | 'batterySimple'
  | 'batteryAdv'
  // Equipment & Armor
  | 'hatCaptain'
  | 'headlamp'
  | 'headlampAdv'
  | 'helmetLeather'
  | 'chestLeather'
  | 'greavesLeather'
  | 'backpackSmall'
  | 'backpackLarge'
  | 'flippers'
  | 'oxygenBottle'
  // Story Collectibles & Blueprints
  | 'recipeCard'
  | 'antennaBlueprint'
  | 'treasureSafe';

export type ItemCategory =
  | 'material'
  | 'food'
  | 'dish'
  | 'drink'
  | 'container'
  | 'tool'
  | 'weapon'
  | 'ammo'
  | 'armor'
  | 'seed'
  | 'paint'
  | 'power'
  | 'bait'
  | 'story';

export type ResourceCost = Partial<Record<ItemId, number>>;

export interface ItemSlot {
  itemId: ItemId;
  qty: number;
  durability?: number;
  maxDurability?: number;
  charge?: number; // 0..100 for batteries / headlamps / metal detector / sprinklers
  meta?: string; // e.g. recipe card id or painted label
}

export type ContainerSlot = ItemSlot | null;

export interface ContainerRef {
  kind: 'player' | 'chest' | 'equip';
  tileKey?: string;
}

export type TileShape = 'square' | 'triangle' | 'elevated';

export type StationKind =
  // Original core
  | 'grill'
  | 'purifier'
  | 'researchTable'
  | 'net'
  | 'smelter'
  | 'storageSmall'
  | 'grillAdv'
  | 'purifierAdv'
  // Navigation & Power Drive
  | 'streamer'
  | 'sail'
  | 'anchorThrow'
  | 'anchorStationary'
  | 'anchorAdv'
  | 'steeringWheel'
  | 'engine'
  | 'engineControls'
  // Building & 2F
  | 'wallWood'
  | 'wallWindow'
  | 'wallDoor'
  | 'pillar'
  | 'stairs'
  | 'ziplinePost'
  | 'fence'
  // Storage, Lighting, Living & Paint
  | 'storageMedium'
  | 'locker'
  | 'sign'
  | 'lantern'
  | 'fireplace'
  | 'bedSimple'
  | 'hammock'
  | 'netAdv'
  | 'paintMill'
  // Pipes & Tanks
  | 'fuelPipe'
  | 'biofuelTank'
  | 'waterPipe'
  | 'waterTank'
  // Farming, Cooking & Beekeeping
  | 'plotSmall'
  | 'plotMedium'
  | 'plotLarge'
  | 'plotTree'
  | 'plotGrass'
  | 'scarecrow'
  | 'birdNest'
  | 'beehive'
  | 'cookingPot'
  | 'juicer'
  | 'biofuelRefiner'
  | 'biofuelRefinerAdv'
  // Livestock, Power & Economy
  | 'sprinkler'
  | 'batteryCharger'
  | 'windTurbine'
  | 'recycler'
  | 'electricPurifier'
  | 'electricSmelter'
  | 'electricGrill'
  // Story Navigation
  | 'receiver'
  | 'antenna';

export type StationState = 'idle' | 'working' | 'ready';

export type BuildMode =
  | 'none'
  | 'tile'
  | 'triangleTile'
  | 'armor'
  | 'elevatedTile'
  | 'paint'
  | 'demolish'
  | StationKind;

export type ResearchMaterial =
  | 'rope'
  | 'scrap'
  | 'nail'
  | 'stone'
  | 'sand'
  | 'clay'
  | 'brick'
  | 'metalIngot'
  | 'copperIngot'
  | 'glass'
  | 'vineGoo'
  | 'explosivePowder'
  | 'wool'
  | 'leather'
  | 'bolt'
  | 'hinge'
  | 'circuit'
  | 'biofuel'
  | 'titaniumIngot'
  | 'trashCube';

export type SmelterRecipeId = 'metalIngot' | 'copperIngot' | 'glass' | 'vineGoo' | 'explosivePowder' | 'titaniumIngot';

export type CookingRecipeId =
  | 'vegetableSoup'
  | 'sharkDinner'
  | 'salmonSalad'
  | 'coconutChicken'
  | 'headBroth'
  | 'simpleSmoothie'
  | 'coconutBeat'
  | 'strawberrySmoothie'
  | 'redBerryDrink'
  | 'mangoSmoothie';

export type CraftRecipeId = string;

export type BlueprintId =
  | 'net'
  | 'smelter'
  | 'grillAdv'
  | 'purifierAdv'
  | 'hookScrap'
  | 'hookTitanium'
  | 'spearMetal'
  | 'spearTitanium'
  | 'axeMetal'
  | 'axeTitanium'
  | 'bowTitanium'
  | 'arrowMetal'
  | 'arrowTitanium'
  | 'circuit'
  | 'anchorThrow'
  | 'anchorStationary'
  | 'anchorAdv'
  | 'engine'
  | 'steeringWheel'
  | 'engineControls'
  | 'machete'
  | 'biofuelRefiner'
  | 'biofuelRefinerAdv'
  | 'fuelPipe'
  | 'biofuelTank'
  | 'waterPipe'
  | 'waterTank'
  | 'plotLarge'
  | 'recycler'
  | 'headlamp'
  | 'headlampAdv'
  | 'batteryCharger'
  | 'windTurbine'
  | 'metalDetector'
  | 'ziplineTool'
  | 'firework'
  | 'electricPurifier'
  | 'electricSmelter'
  | 'electricGrill'
  | 'batteryAdv'
  | 'backpackLarge'
  | 'armorSet'
  | 'netLauncher'
  | 'sprinkler'
  | 'receiver'
  | 'antenna';

export type StoryIslandId =
  | 'radioTower'
  | 'vasagatan'
  | 'balboa'
  | 'caravanTown'
  | 'tangaroa'
  | 'varunaPoint'
  | 'temperance'
  | 'utopia';

export type BiomeId = 'ocean' | 'tropicalSmall' | 'tropicalLarge' | 'evergreen' | 'arctic' | 'story';

export type EnemyKind =
  | 'shark'
  | 'puffer'
  | 'anglerfish'
  | 'rhinoShark'
  | 'seagull'
  | 'screecher'
  | 'warthog'
  | 'mudhog'
  | 'lurker'
  | 'bear'
  | 'mamaBear'
  | 'butlerBot'
  | 'polarBear'
  | 'hyena'
  | 'alphaHyena'
  | 'olof';

export type LivestockKind = 'llama' | 'goat' | 'clucker';

export type SharkPhase =
  | 'patrol'
  | 'approach'
  | 'telegraph'
  | 'bite'
  | 'retreat'
  | 'cooldown'
  | 'bait'
  | 'dead';

export type HookPhase = 'idle' | 'charging' | 'flying' | 'reeling';

export type GamePhase = 'lobby' | 'playing' | 'gameover' | 'victory';

export interface CropState {
  seedId: ItemId;
  cropId: ItemId;
  growth: number; // 0..1
  water: number; // 0..1
  isTree: boolean;
  isFlower: boolean;
  peckedByGull: boolean;
}

export type WallKind = 'wallWood' | 'wallWindow' | 'wallDoor' | 'fence';
/** Tile edge normal index: 0=+Z, 1=+X, 2=-Z, 3=-X. */
export type WallEdge = 0 | 1 | 2 | 3;

export interface EdgeWallState {
  kind: WallKind;
  toggle: boolean; // door open
}

export interface TileState {
  gx: number;
  gz: number;
  floor: FloorLevel; // 0 = 1F, 1 = 2F elevated
  shape: TileShape;
  /** Quantized yaw (radians: 0 / 90 / 180 / 270 deg) for triangle foundations. */
  shapeRotation?: number;
  armored: boolean; // Foundation armor makes outer tile immune to shark
  paintColor: string | null;
  wallPaintColor: string | null;
  hp: number;
  maxHp: number;
  seed: number;
  hitFlash: number;
  shakeTimer: number;
  station: StationKind | null;
  /** Per-edge walls (up to 4 per tile) so corners can hold continuous L-shaped walls. */
  edgeWalls?: Array<EdgeWallState | null>;
  stationState: StationState;
  stationProgress: number; // 0..1
  stationTimer: number;
  stationCount: number;
  stationRecipe: SmelterRecipeId | CookingRecipeId | 'cookedMeat' | 'cookedFish' | 'cookedDrumstick' | null;
  stationLoot: ResourceKind[];
  stationFuelType: 'wood' | 'leaf' | 'biofuel' | null;
  stationRotation: number; // radians (sail, wall, door, zipline, engine)
  stationToggle: boolean; // anchor dropped / engine on / door open / sprinkler on
  stationReverse: boolean; // engine reverse
  stationBattery: number; // 0..100
  stationWater: number; // 0..100 (for water tank, purifier, sprinkler)
  stationFuel: number; // 0..100 (for engine, biofuel tank, refiner)
  stationLabel: string; // sign text
  stationLinkKey: string | null; // zipline pair target key
  crop: CropState | null;
  chestSlots: ContainerSlot[];
  cookInputs: ItemId[];
}

export interface DebrisItem {
  id: number;
  kind: ResourceKind;
  x: number; // raft-local coordinates for smooth sync
  z: number;
  vx: number;
  vz: number;
  rot: number;
  swayPhase: number;
  scale: number;
  hookedBy: string | null;
  spawnBounce: number;
  strandedTime?: number;
  // --- Player-dropped item extension (all optional for save/network compatibility) ---
  itemId?: ItemId;
  qty?: number;
  durability?: number;
  maxDurability?: number;
  charge?: number;
  /** Simulation time (seconds) when this dropped item naturally despawns (180s). */
  expireAt?: number;
  /** Legacy auto-pickup grace timestamp (kept only for save/network compatibility; pickup is E-key driven). */
  pickupDelayUntil?: number;
  /** True when dropped on solid ground/deck (no ocean drift/hook snag). */
  grounded?: boolean;
  /** Ground floor for grounded drops (0 = 1F deck/island, 1 = 2F elevated deck). */
  floor?: FloorLevel;
  /** True when grounded drop is anchored in ocean-world space (island) instead of raft-local. */
  worldLocked?: boolean;
  /** Ocean-world coordinates for worldLocked grounded drops. */
  worldX?: number;
  worldZ?: number;
}

export interface HookState {
  phase: HookPhase;
  charge: number; // 0..1
  x: number;
  y: number;
  z: number;
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  flightT: number;
  flightDuration: number;
  snaggedIds: number[];
  /** Monotonic per-player cast identifier incremented on each new throw/charge (prevents stale snapshot hijack under RTT). */
  castId?: number;
}

export interface FishingState {
  active: boolean;
  phase: 'cast' | 'waiting' | 'bite' | 'none';
  bobberX: number;
  bobberZ: number;
  timer: number;
  biteWindow: number;
  baitId: ItemId | null;
}

export interface PlayerEquipment {
  head: ContainerSlot;
  body: ContainerSlot;
  legs: ContainerSlot;
  back: ContainerSlot;
  feet: ContainerSlot;
  accessory: ContainerSlot;
}

export interface PlayerState {
  id: string;
  name: string;
  charIndex: number;
  connected: boolean;
  x: number; // raft-local X
  z: number; // raft-local Z
  floor: FloorLevel;
  vx: number;
  vz: number;
  aimAngle: number;
  facingX: number; // -1 or 1
  inWater: boolean;
  diving: boolean;
  oxygen: number; // 0..100
  maxOxygen: number;
  hp: number;
  maxHp: number;
  hunger: number;
  bonusHunger: number; // golden saturation bar!
  thirst: number;
  bonusThirst: number; // golden hydration bar!
  downed: boolean;
  respawnTimer?: number;
  invulnTimer?: number;
  carryingPlayerId: string | null;
  carryingAnimalId: number | null;
  sleeping: boolean;
  reviveProgress: number;
  inventory: ContainerSlot[]; // 0..9 hotbar, 10..29 base backpack, 30..44 expanded backpack slots
  equipment: PlayerEquipment;
  selectedHotbar: number;
  buildMode: BuildMode;
  selectedPaint: ItemId | null;
  openChestKey: string | null;
  openPanel: 'none' | 'receiver' | 'cooking' | 'trading' | 'sign' | 'engine' | 'notebook';
  openStationKey: string | null;
  hitFlash: number;
  spearSwing: number;
  spearCooldown: number;
  caughtCount: number;
  sharkHits: number;
  hook: HookState;
  fishing: FishingState;
  walkPhase: number;
  eatFlash: number;
  drinkFlash: number;
  detectorSignal: number; // 0..1 (0 none, 0.3 green, 0.65 yellow, 1 red)
  detectorBeepTimer: number;
  ziplineRide: { fromKey: string; toKey: string; t: number } | null;
  lastProcessedInput?: number;
  lastAckSeq?: number;
  onIslandId?: string | null;
  worldX?: number;
  worldZ?: number;
  surface?: SurfaceZone;
}

export type BlueprintStatus = 'active' | 'completed' | 'cancelled';

export interface GhostBlueprint {
  blueprintId: string;
  itemId: BuildMode;
  gridX: number;
  gridY: number; // corresponds to raft tile gz
  floor: FloorLevel;
  rotation: number; // radians (0, π/2, π, 3π/2)
  required: ResourceCost;
  contributed: ResourceCost;
  status: BlueprintStatus;
  createdBy: string;
  createdAt: number;
}

export interface SharkState {
  id?: number;
  phase: SharkPhase;
  x: number;
  z: number;
  angle: number;
  orbitAngle: number;
  orbitRadius: number;
  orbitDir: 1 | -1;
  hp: number;
  maxHp: number;
  targetTileKey: string | null;
  targetPlayerId: string | null;
  attackAnchorX?: number;
  attackAnchorZ?: number;
  retreatDirX?: number;
  retreatDirZ?: number;
  phaseTimer: number;
  biteCooldown: number;
  /** Dedicated recovery cooldown after biting or being interrupted while chasing a swimmer. */
  playerAggroCooldown?: number;
  biteResolved: boolean;
  aggroSuppressed: boolean;
  biteTimer: number;
  /** Re-sample counter inside the single-bite hit-tolerance window (0 -> 1 retry). */
  biteSamples?: number;
  /** Whether the latest bite attempt connected (false = miss -> short retry cooldown). */
  biteHit?: boolean;
  /** Elapsed approach time for unreachable/shore-safe timeout recovery. */
  approachTimer?: number;
  hitFlash: number;
  biteAnim: number;
  windupProgress: number;
  staggerHits: number;
  deadY: number;
  /** True while a latched building attack is repeating bites on the same target tile. */
  chewLatched?: boolean;
  /** Anti-beaching progress watchdog (optional; reset on meaningful displacement). */
  stuckTimer?: number;
  stuckX?: number;
  stuckZ?: number;
}

export interface SharkBaitEntity {
  id: number;
  x: number;
  z: number;
  ttl: number;
}

export interface ProjectileEntity {
  id: number;
  kind: 'arrowStone' | 'arrowMetal' | 'arrowTitanium' | 'netCanister' | 'rock' | 'firework';
  ownerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
  ttl: number;
}

export type IslandPoiKind =
  | 'cairn'
  | 'campsite'
  | 'shipwreck'
  | 'outpost'
  | 'glacierCave'
  | 'ruins';

export interface WorldNode {
  id: number;
  kind:
    | 'palm'
    | 'mango'
    | 'pine'
    | 'bananaTree'
    | 'watermelon'
    | 'pineapple'
    | 'redBerry'
    | 'strawberry'
    | 'mushroom'
    | 'turmeric'
    | 'chili'
    | 'flowerRed'
    | 'flowerYellow'
    | 'flowerBlue'
    | 'flowerWhite'
    | 'flowerBlack'
    | 'dirt'
    | 'treasure'
    | 'beeSwarm'
    | 'crate'
    | 'driftwoodPile'
    | 'campfire'
    | 'caveEntrance'
    | 'sand'
    | 'clay'
    | 'stone'
    | 'scrap'
    | 'metalOre'
    | 'copperOre'
    | 'titaniumNode'
    | 'seaweed'
    | 'giantClam'
    | 'coral'
    | 'vineBarrier'
    | 'storyConsole'
    | 'storyLoot'
    | 'relayStation'
    | 'waterPump'
    | 'generator'
    | 'pillarTarget'
    | 'bridgeGear';
  localX: number; // relative to island center
  localZ: number;
  submerged: boolean;
  hp: number;
  maxHp: number;
  harvested: boolean;
  meta?: string;
  /** Supply crate loot slots (opened through the shared container UI, emptied on harvest). */
  containerSlots?: ContainerSlot[];
}

export interface IslandEntity {
  id: string;
  name: string;
  biome: BiomeId;
  storyId?: StoryIslandId;
  poiKind?: IslandPoiKind;
  wx: number; // absolute ocean world X
  wz: number; // absolute ocean world Z
  radius: number;
  seed: number;
  hasTradingPost: boolean;
  sinking?: boolean;
  sinkProgress?: number; // 0..1 for abandoned raft
  nodes: WorldNode[];
  puzzleProgress: number; // 0..100 for story islands
  completed: boolean;
  bossSpawned: boolean;
  visited: boolean;
}

export interface AnimalEntity {
  id: number;
  kind: LivestockKind;
  name: string;
  variant: 'common' | 'rare';
  x: number; // raft-local if onRaft, else world-relative or raft-local synced
  z: number;
  wx: number;
  wz: number;
  onRaft: boolean;
  captured: boolean; // netted awaiting pickup
  carriedBy: string | null;
  hunger: number; // 0..100
  produceTimer: number;
  readyProduce: ItemId | null;
  facingX: number;
  walkPhase: number;
  targetX: number;
  targetZ: number;
  idleTimer: number;
}

export interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  islandId: string | null;
  x: number; // raft-local
  z: number;
  hp: number;
  maxHp: number;
  phase: 'patrol' | 'chase' | 'windup' | 'attack' | 'distracted' | 'dead';
  timer: number;
  facingX: number;
  hitFlash: number;
  isBoss: boolean;
  targetPlayerId: string | null;
  submerged: boolean;
  chargeVx?: number;
  chargeVz?: number;
  targetX?: number;
  targetZ?: number;
  armorBroken?: boolean;
  /** Bird/flying AI state machine & world-anchored stuck recovery metadata */
  birdState?: 'cruise' | 'approach' | 'perch' | 'flyAway';
  wx?: number;
  wz?: number;
  orbitAngle?: number;
  perchTimer?: number;
  stuckTimer?: number;
  stuckAnchorX?: number;
  stuckAnchorZ?: number;
  stuckRecoveries?: number;
}

export interface NavigationState {
  raftX: number; // absolute world X
  raftZ: number; // absolute world Z
  raftHeading: number; // radians (0 = north / -Z)
  raftVx: number;
  raftVz: number;
  raftSpeed: number;
  windAngle: number; // radians (direction wind blows TO)
  windSpeed: number; // m/s factor
  anchored: boolean;
  anchorType: 'none' | 'throw' | 'stationary' | 'adv';
  engineCount: number;
  engineActiveCount: number;
  engineLoadRatio: number; // foundationCount / (engineCount * 100)
  engineOverloaded: boolean;
  engineLocked: boolean;
  engineDirection: -1 | 0 | 1;
  foundationCount: number;
  sailBoost: number;
  receiverReady: boolean;
  receiverError: string;
  targetFrequency: string; // 4-digit code
  antennaCount: number;
  antennaValid: boolean;
}

export interface WorldClockState {
  day: number;
  timeOfDay: number; // 0..1 (0.25 dawn, 0.5 noon, 0.75 dusk, 0/1 midnight)
  phase: DayPhase;
  weather: WeatherKind;
  weatherTimer: number;
  rainIntensity: number; // 0..1
  fogIntensity: number; // 0..1
}

export interface TradingState {
  reputation: number; // XP toward tier
  tier: 1 | 2 | 3;
}

export interface StoryState {
  currentChapter: number; // 0..7
  discoveredCodes: StoryIslandId[];
  completedIslands: StoryIslandId[];
  unlockedChars: number[]; // indices
  collectedNotes: string[];
  victoryAchieved: boolean;
}

export type VoyageBountyMetric =
  | 'salvage'
  | 'buildTiles'
  | 'sharkDefense'
  | 'islandExplore'
  | 'reefDive'
  | 'fishing'
  | 'cooking'
  | 'treasureHunt'
  | 'combatHunt'
  | 'tradeAction';

export interface VoyageBounty {
  id: string;
  metric: VoyageBountyMetric;
  title: string;
  desc: string;
  progress: number;
  target: number;
  rewardCoins: number;
  rewardRep: number;
  rewardItem?: ItemId;
  rewardItemQty?: number;
  tier: 1 | 2 | 3;
}

export type OceanEventKind = 'flotsamSurge' | 'messageBottle' | 'tailwindBoost';

export interface ActiveOceanEvent {
  kind: OceanEventKind;
  title: string;
  desc: string;
  remainingSec: number;
  durationSec: number;
}

export interface VoyageState {
  bounties: VoyageBounty[];
  completedBounties: number;
  claimedMilestones: string[];
  islandsCleared: number;
  bottlesOpened: number;
  activeEvent: ActiveOceanEvent | null;
  nextEventTimer: number;
}

export interface GameEvent {
  id: number;
  kind:
    | 'pickup'
    | 'invFull'
    | 'splash'
    | 'build'
    | 'repair'
    | 'demolish'
    | 'blueprintPlace'
    | 'blueprintContribute'
    | 'blueprintComplete'
    | 'blueprintCancel'
    | 'actionDenied'
    | 'break'
    | 'windup'
    | 'bite'
    | 'sharkHit'
    | 'sharkKill'
    | 'toolBreak'
    | 'cookStart'
    | 'cookDone'
    | 'eat'
    | 'purifyStart'
    | 'purifyDone'
    | 'drink'
    | 'smeltStart'
    | 'smeltDone'
    | 'netCatch'
    | 'netCollect'
    | 'research'
    | 'craft'
    | 'chestOpen'
    | 'playerHurt'
    | 'playerDown'
    | 'playerRevive'
    | 'dive'
    | 'surface'
    | 'fishCast'
    | 'fishBite'
    | 'fishCatch'
    | 'seagullSquawk'
    | 'animalCapture'
    | 'animalProduce'
    | 'bowShoot'
    | 'detectorBeep'
    | 'radarPing'
    | 'storyUnlock'
    | 'bossSpawn'
    | 'bossDefeat'
    | 'sleepSkip'
    | 'firework'
    | 'trade'
    | 'paint'
    | 'anchorToggle'
    | 'engineToggle'
    | 'bountyComplete'
    | 'milestoneComplete'
    | 'islandCleared'
    | 'oceanEvent'
    | 'bottleOpen';
  x: number;
  z: number;
  text?: string;
  color?: string;
  amount?: number;
  playerId?: string;
}

export interface RadarBlip {
  id: string;
  name: string;
  dx: number; // relative to raft
  dz: number;
  dist: number;
  bearingDeg: number;
  isStory: boolean;
  isTarget: boolean;
  biome?: BiomeId;
  storyId?: StoryIslandId;
  code?: string;
}

export interface ServerPerfMetrics {
  tickMsAvg: number;
  tickMsMax: number;
  lastPayloadBytes: number;
  fullPayloadBytes: number;
  deltaSavingsPct: number;
  tiles: number;
  debris: number;
  islands: number;
  animals: number;
  enemies: number;
}

export interface DebugFlags {
  godMode: boolean;
  lockVitals: boolean;
  freeBuild?: boolean;
  /** Disable shark attacks on raft foundations while keeping patrol & swimmer aggro. */
  sharkNoRaftAttack?: boolean;
  /** Disable shark attacks on swimming players while keeping patrol & raft attacks. */
  sharkNoPlayerAttack?: boolean;
  /** Freeze shark AI completely for inspection. */
  sharkFrozen?: boolean;
}

export interface ChatMessage {
  id: number;
  senderId: string;
  senderName: string;
  charIndex: number;
  text: string;
  ts: number;
  system?: boolean;
}

export interface DebugCommand {
  kind:
    | 'warpNearIsland'
    | 'toggleAnchor'
    | 'resetSharkCooldown'
    | 'triggerSharkAttack'
    | 'triggerSharkPlayerAttack'
    | 'toggleSharkNoRaftAttack'
    | 'toggleSharkNoPlayerAttack'
    | 'toggleSharkFrozen'
    | 'spawnShark'
    | 'clearSharks'
    | 'giveStarterMats'
    | 'unlockAllItems'
    | 'toggleGodMode'
    | 'toggleLockVitals'
    | 'toggleFreeBuild'
    | 'spawnDebrisWave'
    | 'setTimeOfDay'
    | 'setWeather'
    | 'setWind'
    | 'forceCloudSave';
  distance?: number;
  islandType?: 'nearest' | 'tropicalLarge' | 'abandonedRaft' | 'story';
  autoAnchor?: boolean;
  resetShark?: boolean;
  timeOfDay?: number;
  weather?: WeatherKind;
  windAngle?: number;
  windSpeed?: number;
}

export interface PlayerDeltaState {
  id: string;
  name: string;
  charIndex: number;
  connected: boolean;
  x: number;
  z: number;
  floor: FloorLevel;
  vx: number;
  vz: number;
  aimAngle: number;
  facingX: number;
  inWater: boolean;
  diving: boolean;
  oxygen: number;
  maxOxygen: number;
  hp: number;
  maxHp: number;
  hunger: number;
  bonusHunger: number;
  thirst: number;
  bonusThirst: number;
  downed: boolean;
  respawnTimer?: number;
  invulnTimer?: number;
  carryingPlayerId: string | null;
  carryingAnimalId: number | null;
  sleeping: boolean;
  reviveProgress: number;
  selectedHotbar: number;
  buildMode: BuildMode;
  selectedPaint: ItemId | null;
  openChestKey: string | null;
  openPanel: PlayerState['openPanel'];
  openStationKey: string | null;
  hitFlash: number;
  spearSwing: number;
  spearCooldown: number;
  caughtCount: number;
  sharkHits: number;
  hook?: HookState;
  fishing?: FishingState;
  walkPhase: number;
  eatFlash: number;
  drinkFlash: number;
  detectorSignal: number;
  detectorBeepTimer: number;
  ziplineRide: PlayerState['ziplineRide'];
  lastProcessedInput?: number;
  lastAckSeq?: number;
  onIslandId?: string | null;
  worldX?: number;
  worldZ?: number;
  surface?: SurfaceZone;
  inventory?: ContainerSlot[];
  equipment?: PlayerEquipment;
}

export interface StateDelta {
  phase: GamePhase;
  difficulty: DifficultyId;
  time: number;
  elapsed: number;
  tick: number;
  nav: NavigationState;
  clock: WorldClockState;
  shark: SharkState;
  extraSharks?: SharkState[];
  debris?: DebrisItem[];
  players: PlayerDeltaState[];
  sharkBaits?: SharkBaitEntity[];
  projectiles?: ProjectileEntity[];
  animals?: AnimalEntity[];
  enemies?: EnemyEntity[];
  events: GameEvent[];
  gameoverReason: string;
  wipeRespawnTimer?: number;
  // Dirty-gated heavy/static fields (omitted when unchanged!)
  tiles?: TileState[];
  tilePatches?: TileState[];
  removedTileKeys?: string[];
  blueprints?: GhostBlueprint[];
  islands?: IslandEntity[];
  researched?: ResearchMaterial[];
  unlockedBlueprints?: BlueprintId[];
  trading?: TradingState;
  story?: StoryState;
  voyage?: VoyageState;
  radarBlips?: RadarBlip[];
  stats?: GameSnapshot['stats'];
  perf?: ServerPerfMetrics;
  debug?: DebugFlags;
  paused?: boolean;
}

export interface GameSnapshot {
  roomCode: string;
  seed: number;
  difficulty: DifficultyId;
  phase: GamePhase;
  paused?: boolean;
  time: number;
  elapsed: number;
  tick: number;
  researched: ResearchMaterial[];
  unlockedBlueprints: BlueprintId[];
  tiles: TileState[];
  blueprints: GhostBlueprint[];
  debris: DebrisItem[];
  players: PlayerState[];
  shark: SharkState;
  extraSharks: SharkState[]; // Hard mode multi-shark
  sharkBaits: SharkBaitEntity[];
  projectiles: ProjectileEntity[];
  islands: IslandEntity[];
  animals: AnimalEntity[];
  enemies: EnemyEntity[];
  nav: NavigationState;
  clock: WorldClockState;
  trading: TradingState;
  story: StoryState;
  voyage?: VoyageState;
  radarBlips: RadarBlip[];
  events: GameEvent[];
  stats: {
    elapsed: number;
    maxTiles: number;
    totalCaught: number;
    sharksKilled: number;
    enemiesKilled: number;
    islandsVisited: number;
    distanceSailed: number;
  };
  gameoverReason: string;
  wipeRespawnTimer?: number;
  perf?: ServerPerfMetrics;
  debug?: DebugFlags;
}

export interface SavedIslandState {
  id: string;
  visited: boolean;
  completed: boolean;
  puzzleProgress: number;
  harvestedNodeIds: number[];
  sinkProgress?: number;
  /** Remaining supply crate contents keyed by WorldNode id. */
  crateSlots?: Record<string, ContainerSlot[]>;
}

export interface SaveFilePayload {
  version: 2;
  savedAt: string;
  roomCode: string;
  worldId?: string;
  worldName?: string;
  ownerToken?: string;
  seed: number;
  difficulty: DifficultyId;
  phase: GamePhase;
  elapsed: number;
  researched: ResearchMaterial[];
  unlockedBlueprints: BlueprintId[];
  tiles: TileState[];
  blueprints?: GhostBlueprint[];
  nav: NavigationState;
  clock: WorldClockState;
  trading: TradingState;
  story: StoryState;
  voyage?: VoyageState;
  animals: AnimalEntity[];
  visitedIslands: string[];
  completedIslands: StoryIslandId[];
  islandStates?: SavedIslandState[];
  playerInventories: Record<
    string,
    {
      name: string;
      charIndex: number;
      inventory: ContainerSlot[];
      equipment: PlayerEquipment;
      hp: number;
      hunger: number;
      bonusHunger: number;
      thirst: number;
      bonusThirst: number;
    }
  >;
  stats: GameSnapshot['stats'];
}

export interface PlayerWorldSave {
  version: 1;
  worldId: string;
  playerToken: string;
  name: string;
  charIndex: number;
  inventory: ContainerSlot[];
  equipment: PlayerEquipment;
  selectedHotbar: number;
  hp: number;
  maxHp: number;
  hunger: number;
  bonusHunger: number;
  thirst: number;
  bonusThirst: number;
  oxygen: number;
  maxOxygen: number;
  downed: boolean;
  floor: FloorLevel;
  x: number;
  z: number;
  onIslandId: string | null;
  worldX?: number;
  worldZ?: number;
  caughtCount: number;
  sharkHits: number;
  savedAt: string;
}

export interface CloudWorldMeta {
  version: 1;
  worldId: string;
  name: string;
  ownerToken: string;
  difficulty: DifficultyId;
  day: number;
  tileCount: number;
  createdAt: number;
  updatedAt: number;
  lastPlayedAt: number;
}

export interface CloudWorldSummary {
  worldId: string;
  name: string;
  ownerToken: string;
  isOwner: boolean;
  difficulty: DifficultyId;
  day: number;
  tileCount: number;
  createdAt: number;
  updatedAt: number;
  lastPlayedAt: number;
  activeRoomId: string | null;
  activePlayers: number;
  hasBackup: boolean;
}

export interface PlayerIdentityProfile {
  token: string;
  name: string;
  charIndex: number;
  createdAt: number;
  lastSeenAt: number;
}

export interface AccountProfileSnapshot {
  profile: AccountProfile;
  matchHistory?: Array<{
    id: number;
    roomCode: string;
    worldId: string;
    worldName: string;
    difficulty: string;
    outcome: string;
    dayReached: number;
    durationSec: number;
    endedAt: number;
  }>;
}

export type CloudSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface ClientInput {
  seq?: number;
  dt?: number; // seconds sampled by client for deterministic server replay (clamped server-side)
  mx: number; // -1..1
  mz: number; // -1..1
  aimX: number;
  aimZ: number;
  selectedHotbar: number;
  buildMode: BuildMode;
  hookHeld: boolean;
  interactHeld: boolean;
  diveHeld?: boolean;
}

export type ClientActionType =
  | 'primary'
  | 'cancelHook'
  | 'interact'
  | 'craft'
  | 'research'
  | 'selectSmelterRecipe'
  | 'selectCookingRecipe'
  | 'addCookInput'
  | 'build'
  | 'placeBlueprint'
  | 'contributeBlueprint'
  | 'cancelBlueprint'
  | 'demolish'
  | 'eatFood'
  | 'selectHotbar'
  | 'setBuildMode'
  | 'setPaint'
  | 'openChest'
  | 'closeChest'
  | 'openPanel'
  | 'closePanel'
  | 'invMove'
  | 'invSplit'
  | 'invQuickTransfer'
  | 'equipItem'
  | 'unequipItem'
  | 'toggleDive'
  | 'toggleFloor'
  | 'setSailAngle'
  | 'foldSail'
  | 'dropItem'
  | 'setEngineState'
  | 'setReceiverCode'
  | 'setSignText'
  | 'setDifficulty'
  | 'loadSave'
  | 'tradeBuy'
  | 'tradeSell'
  | 'dropCarrierOnBed'
  | 'giveUpRevive'
  | 'skipNight'
  | 'harvestNode'
  | 'fishReel';

export interface ClientActionMessage {
  type: 'action';
  action: ClientActionType;
  gx?: number;
  gz?: number;
  floor?: FloorLevel;
  rotation?: number;
  /** Targeted wall edge for demolish/interaction (0=+Z, 1=+X, 2=-Z, 3=-X). */
  edge?: number;
  blueprintId?: string;
  contributeMode?: 'all' | 'one';
  aimX?: number;
  aimZ?: number;
  buildMode?: BuildMode;
  slotIndex?: number;
  /** Drop quantity for dropItem; omitted or <=0 means the whole stack. */
  qty?: number;
  equipSlot?: EquipSlot;
  recipeId?: CraftRecipeId | SmelterRecipeId | CookingRecipeId;
  researchItem?: ResearchMaterial;
  from?: ContainerRef;
  fromIndex?: number;
  to?: ContainerRef;
  toIndex?: number;
  chestKey?: string;
  paintItem?: ItemId;
  panel?: PlayerState['openPanel'];
  stationKey?: string;
  angle?: number;
  engineOn?: boolean;
  engineDir?: -1 | 0 | 1;
  engineLock?: boolean;
  code?: string;
  text?: string;
  difficulty?: DifficultyId;
  saveData?: SaveFilePayload;
  tradeItemId?: ItemId;
  tradeQty?: number;
  islandId?: string;
  nodeId?: number;
}

export type RoomStatus = 'waiting' | 'sailing' | 'gameover' | 'victory';

export type RoomErrorCode =
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'PASSWORD_REQUIRED'
  | 'INVALID_PASSWORD'
  | 'ROOM_ALREADY_EXISTS'
  | 'INVALID_ROOM_CONFIG'
  | 'INVALID_SAVE_DATA'
  | 'WORLD_NOT_FOUND'
  | 'WORLD_FORBIDDEN'
  | 'WORLD_ALREADY_HOSTED'
  | 'WORLD_IN_USE'
  | 'INVALID_WORLD_NAME'
  | 'INVALID_PLAYER_TOKEN'
  | 'REPLACED_BY_NEW_SESSION'
  | 'AUTH_REQUIRED'
  | 'SESSION_INVALID'
  | 'EMAIL_NOT_VERIFIED'
  | 'DEBUG_FORBIDDEN'
  | 'BUILD_MISMATCH';

export interface RoomPublicSummary {
  roomId: string;
  worldId?: string;
  worldName?: string;
  title: string;
  description: string;
  hasPassword: boolean;
  maxPlayers: number;
  currentPlayers: number;
  day: number;
  difficulty: DifficultyId;
  status: RoomStatus;
  hostName: string;
  updatedAt: number;
  lastSavedAt?: number;
}

export interface CreateRoomRequest {
  roomId?: string;
  worldId?: string;
  worldName?: string;
  playerToken?: string;
  title?: string;
  description?: string;
  password?: string;
  maxPlayers?: number;
  difficulty?: DifficultyId;
  hostName?: string;
  saveData?: SaveFilePayload;
  startImmediately?: boolean;
}

export type ClientMessage =
  | {
      type: 'join';
      roomCode: string;
      name: string;
      charIndex: number;
      playerToken?: string;
      startIfLobby?: boolean;
      difficulty?: DifficultyId;
      password?: string;
      createIfMissing?: boolean;
      clientBuildId?: string;
    }
  | { type: 'leaveRoom' }
  | { type: 'saveAndLeave' }
  | { type: 'saveNow' }
  | { type: 'setPaused'; paused: boolean }
  | { type: 'listRooms' }
  | { type: 'updateProfile'; name: string; charIndex: number }
  | { type: 'setDifficulty'; difficulty: DifficultyId }
  | { type: 'startGame'; difficulty?: DifficultyId }
  | { type: 'restartGame'; difficulty?: DifficultyId }
  | { type: 'loadSave'; saveData: SaveFilePayload }
  | { type: 'requestSave' }
  | { type: 'input'; input: ClientInput }
  | ClientActionMessage
  | { type: 'chat'; text: string }
  | { type: 'friendAuth'; token: string }
  | { type: 'debug'; command: DebugCommand }
  | { type: 'ping'; ts: number };

export type ServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      playerToken?: string;
      roomCode: string;
      worldId?: string;
      worldName?: string;
      lastSavedAt?: number;
      maxPlayers: number;
      isHost?: boolean;
      isOp?: boolean;
      debugAllowed?: boolean;
      chatHistory?: ChatMessage[];
      roomInfo?: RoomPublicSummary;
      profile?: AccountProfile;
      serverBuildId?: string;
      minClientBuildId?: string;
      protocolVersion?: number;
    }
  | { type: 'profileSync'; profile: AccountProfile }
  | {
      type: 'friendEvent';
      event: 'presence' | 'request' | 'requestUpdated' | 'message' | 'invite' | 'inviteUpdated' | 'refresh';
      data?: Record<string, unknown>;
    }
  | { type: 'roomInfo'; room: RoomPublicSummary }
  | { type: 'roomList'; rooms: RoomPublicSummary[]; serverTime: number }
  | { type: 'leftRoom'; savedAt?: number }
  | {
      type: 'saveStatus';
      status: 'saving' | 'saved' | 'error';
      savedAt?: number;
      message?: string;
    }
  | { type: 'state'; state: GameSnapshot }
  | { type: 'delta'; delta: StateDelta }
  | { type: 'chat'; message: ChatMessage }
  | { type: 'saveExport'; data: SaveFilePayload }
  | { type: 'error'; message: string; code?: RoomErrorCode; roomId?: string; activeRoomId?: string }
  | { type: 'pong'; ts: number };
