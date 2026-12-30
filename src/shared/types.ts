export type ResourceKind =
  | 'wood'
  | 'plastic'
  | 'leaf'
  | 'barrel'
  | 'crate'
  | 'rawFish'
  | 'sharkMeat';

/** All physical items that can exist inside hotbar/backpack/chest slots. */
export type ItemId =
  // T0 Materials
  | 'wood'
  | 'plastic'
  | 'leaf'
  | 'rope'
  // T1 Materials
  | 'scrap'
  | 'nail'
  | 'stone'
  | 'sand'
  | 'clay'
  | 'brick'
  | 'metalOre'
  | 'copperOre'
  | 'metalIngot'
  | 'copperIngot'
  | 'glass'
  | 'circuit'
  // Food
  | 'rawMeat'
  | 'cookedMeat'
  // Tools & Weapons (non-stackable, durability)
  | 'hookPlastic'
  | 'hookScrap'
  | 'spearWood'
  | 'spearMetal';

export type ItemCategory = 'material' | 'food' | 'tool' | 'weapon';

export type ResourceCost = Partial<Record<ItemId, number>>;

export interface ItemSlot {
  itemId: ItemId;
  qty: number;
  durability?: number;
  maxDurability?: number;
}

export type ContainerSlot = ItemSlot | null;

export interface ContainerRef {
  kind: 'player' | 'chest';
  tileKey?: string;
}

export type StationKind =
  | 'grill'
  | 'purifier'
  | 'researchTable'
  | 'net'
  | 'smelter'
  | 'storageSmall'
  | 'grillAdv'
  | 'purifierAdv';

export type StationState = 'idle' | 'working' | 'ready';

export type BuildMode =
  | 'none'
  | 'tile'
  | 'demolish'
  | StationKind;

export type ResearchMaterial =
  | 'rope'
  | 'scrap'
  | 'nail'
  | 'stone'
  | 'brick'
  | 'metalIngot'
  | 'glass'
  | 'copperIngot';

export type SmelterRecipeId = 'metalIngot' | 'copperIngot' | 'glass';

export type CraftRecipeId =
  | 'rope'
  | 'nail'
  | 'brick'
  | 'hookPlastic'
  | 'hookScrap'
  | 'spearWood'
  | 'spearMetal'
  | 'circuit';

export type BlueprintId =
  | 'net'
  | 'smelter'
  | 'grillAdv'
  | 'purifierAdv'
  | 'hookScrap'
  | 'spearMetal'
  | 'circuit';

export type SharkPhase =
  | 'circling'
  | 'approaching'
  | 'windup'
  | 'biting'
  | 'recoil'
  | 'dead';

export type HookPhase = 'idle' | 'charging' | 'flying' | 'reeling';

export type GamePhase = 'lobby' | 'playing' | 'gameover';

export interface TileState {
  gx: number;
  gz: number;
  hp: number;
  maxHp: number;
  seed: number;
  hitFlash: number;
  shakeTimer: number; // jitter on shark windup / bite
  station: StationKind | null;
  stationState: StationState;
  stationProgress: number; // 0..1
  stationTimer: number;
  stationCount: number; // net stored count, grillAdv batch count
  stationRecipe: SmelterRecipeId | null;
  stationLoot: ResourceKind[]; // net captured raw items
  stationFuelType: 'wood' | 'leaf' | null;
  chestSlots: ContainerSlot[]; // non-empty for storageSmall
}

export interface DebrisItem {
  id: number;
  kind: ResourceKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  rot: number;
  swayPhase: number;
  scale: number;
  hookedBy: string | null;
  spawnBounce: number;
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
  flightT: number; // 0..1
  flightDuration: number;
  snaggedIds: number[];
}

export interface PlayerState {
  id: string;
  name: string;
  charIndex: number;
  connected: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  aimAngle: number;
  facingX: number; // -1 or 1
  inWater: boolean;
  hp: number;
  hunger: number;
  thirst: number;
  downed: boolean;
  reviveProgress: number; // 0..1
  inventory: ContainerSlot[]; // 0..9 hotbar (10 slots), 10..29 backpack (20 slots)
  selectedHotbar: number; // 0..9
  buildMode: BuildMode;
  openChestKey: string | null;
  hitFlash: number;
  spearSwing: number; // >0 while jabbing
  spearCooldown: number;
  caughtCount: number;
  sharkHits: number;
  hook: HookState;
  walkPhase: number;
  eatFlash: number;
  drinkFlash: number;
}

export interface SharkState {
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
  phaseTimer: number;
  biteTimer: number;
  hitFlash: number;
  biteAnim: number; // 0..1 lunge snap
  windupProgress: number; // 0..1 telegraph before biting
  staggerHits: number;
  deadY: number;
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
    | 'playerRevive';
  x: number;
  z: number;
  text?: string;
  color?: string;
  amount?: number;
  playerId?: string;
}

export interface GameSnapshot {
  roomCode: string;
  phase: GamePhase;
  time: number;
  elapsed: number;
  tick: number;
  researched: ResearchMaterial[];
  tiles: TileState[];
  debris: DebrisItem[];
  players: PlayerState[];
  shark: SharkState;
  events: GameEvent[];
  stats: {
    elapsed: number;
    maxTiles: number;
    totalCaught: number;
    sharksKilled: number;
  };
  gameoverReason: string;
}

export interface ClientInput {
  mx: number; // -1..1
  mz: number; // -1..1
  aimX: number;
  aimZ: number;
  selectedHotbar: number;
  buildMode: BuildMode;
  hookHeld: boolean;
  interactHeld: boolean;
}

export type ClientActionType =
  | 'primary'
  | 'cancelHook'
  | 'interact'
  | 'craft'
  | 'research'
  | 'selectSmelterRecipe'
  | 'build'
  | 'demolish'
  | 'eatFood'
  | 'selectHotbar'
  | 'setBuildMode'
  | 'openChest'
  | 'closeChest'
  | 'invMove'
  | 'invSplit'
  | 'invQuickTransfer';

export interface ClientActionMessage {
  type: 'action';
  action: ClientActionType;
  gx?: number;
  gz?: number;
  aimX?: number;
  aimZ?: number;
  buildMode?: BuildMode;
  slotIndex?: number;
  recipeId?: CraftRecipeId | SmelterRecipeId;
  researchItem?: ResearchMaterial;
  // Atomic inventory / chest operations
  from?: ContainerRef;
  fromIndex?: number;
  to?: ContainerRef;
  toIndex?: number;
  chestKey?: string;
}

export type ClientMessage =
  | { type: 'join'; roomCode: string; name: string; charIndex: number; startIfLobby?: boolean }
  | { type: 'updateProfile'; name: string; charIndex: number }
  | { type: 'startGame' }
  | { type: 'restartGame' }
  | { type: 'input'; input: ClientInput }
  | ClientActionMessage
  | { type: 'ping'; ts: number };

export type ServerMessage =
  | { type: 'welcome'; playerId: string; roomCode: string; maxPlayers: number }
  | { type: 'state'; state: GameSnapshot }
  | { type: 'error'; message: string }
  | { type: 'pong'; ts: number };
