import {
  BUILD_COSTS,
  CONTAINER_CONFIG,
  COSTS,
  CRAFT_RECIPES,
  DEMOLISH_CONFIG,
  ECONOMY_CONFIG,
  HOOK_STATS,
  HOOK_SWIM_PICKUP_RADIUS,
  ITEMS,
  MAX_RAFT_RADIUS,
  PLAYER_RADIUS,
  PLAYER_SPEED_RAFT,
  PLAYER_SPEED_WATER,
  RAFT_EDGE_PICKUP_RADIUS,
  REVIVE_RADIUS,
  REVIVE_TIME,
  SHARK_CONFIG,
  SMELTER_RECIPES,
  SMELTER_RECIPE_ORDER,
  SPEAR_ARC_HALF_WIDTH,
  SPEAR_STATS,
  STARTER_TILES,
  STATION_META,
  SURVIVAL_CONFIG,
  TILE_MAX_HP,
  TILE_SIZE,
  canAffordSlots,
  canFitAllItems,
  canFitInSlots,
  computeCostDeficits,
  computeDemolishRefund,
  consumeFromSlots,
  countItemInSlots,
  createStarterInventory,
  findAvailableFuel,
  formatDeficitsShort,
  formatFuelOptionsText,
  formatRefundText,
  insertIntoSlots,
  isBlueprintUnlocked,
  tileKey,
  tileToWorld,
  worldToTile,
} from './constants.js';
import type {
  BuildMode,
  ClientActionMessage,
  ClientInput,
  ContainerRef,
  ContainerSlot,
  CraftRecipeId,
  DebrisItem,
  GameEvent,
  GamePhase,
  GameSnapshot,
  ItemId,
  PlayerState,
  ResearchMaterial,
  ResourceKind,
  SharkState,
  SmelterRecipeId,
  StationKind,
  TileState,
} from './types.js';

interface InternalPlayer extends PlayerState {
  input: ClientInput;
  prevHookHeld: boolean;
  prevInteractHeld: boolean;
  fastReel: boolean;
  sharkPlayerBiteCd: number;
  invFullWarnCd: number;
  hookActiveSlotIdx: number; // slot that fired the current hook
}

function randInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function shuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export class RaftSimulation {
  roomCode: string;
  phase: GamePhase = 'lobby';
  time = 0;
  elapsed = 0;
  tick = 0;
  researched = new Set<ResearchMaterial>();
  tiles = new Map<string, TileState>();
  debris: DebrisItem[] = [];
  players = new Map<string, InternalPlayer>();
  shark: SharkState;
  events: GameEvent[] = [];
  stats = {
    elapsed: 0,
    maxTiles: 4,
    totalCaught: 0,
    sharksKilled: 0,
  };
  gameoverReason = '';

  private nextDebrisId = 1;
  private nextEventId = 1;
  private debrisSpawnTimer = 0;
  private nextSpawnInterval = 3.0;
  private eventsBuffer: GameEvent[] = [];

  constructor(roomCode: string) {
    this.roomCode = roomCode;
    this.shark = this.createInitialShark(1);
    this.resetWorld('lobby');
  }

  private createInitialShark(playerCount: number): SharkState {
    const maxHp = SHARK_CONFIG.getMaxHp(playerCount);
    return {
      phase: 'circling',
      x: 7.5,
      z: 0,
      angle: Math.PI / 2,
      orbitAngle: 0,
      orbitRadius: 7.6,
      orbitDir: 1,
      hp: maxHp,
      maxHp,
      targetTileKey: null,
      targetPlayerId: null,
      phaseTimer: randRange(SHARK_CONFIG.CIRCLE_DURATION_MIN, SHARK_CONFIG.CIRCLE_DURATION_MAX),
      biteTimer: 0,
      hitFlash: 0,
      biteAnim: 0,
      windupProgress: 0,
      staggerHits: 0,
      deadY: 0,
    };
  }

  private makeTile(gx: number, gz: number, seedOffset = 0): TileState {
    return {
      gx,
      gz,
      hp: TILE_MAX_HP,
      maxHp: TILE_MAX_HP,
      seed: Math.abs(gx * 73 + gz * 131 + 17 + seedOffset) % 997,
      hitFlash: 0,
      shakeTimer: 0,
      station: null,
      stationState: 'idle',
      stationProgress: 0,
      stationTimer: 0,
      stationCount: 0,
      stationRecipe: null,
      stationLoot: [],
      stationFuelType: null,
      chestSlots: [],
    };
  }

  resetWorld(targetPhase: GamePhase): void {
    this.phase = targetPhase;
    this.elapsed = 0;
    this.researched.clear();
    this.tiles.clear();
    this.debris = [];
    this.eventsBuffer = [];
    this.gameoverReason = '';
    this.debrisSpawnTimer = 0;
    this.nextSpawnInterval = randRange(
      ECONOMY_CONFIG.SPAWN_INTERVAL_MIN,
      ECONOMY_CONFIG.SPAWN_INTERVAL_MAX
    );

    for (const [gx, gz] of STARTER_TILES) {
      this.tiles.set(tileKey(gx, gz), this.makeTile(gx, gz));
    }

    this.stats = {
      elapsed: 0,
      maxTiles: this.tiles.size,
      totalCaught: 0,
      sharksKilled: 0,
    };

    const pCount = Math.max(1, this.players.size);
    this.shark = this.createInitialShark(pCount);

    const spawns: Array<[number, number]> = [
      [-0.8, -0.7],
      [0.8, -0.7],
      [-0.8, 0.7],
      [0.8, 0.7],
    ];
    let idx = 0;
    for (const p of this.players.values()) {
      const [sx, sz] = spawns[idx % spawns.length];
      idx++;
      p.x = sx;
      p.z = sz;
      p.vx = 0;
      p.vz = 0;
      p.hp = SURVIVAL_CONFIG.PLAYER_MAX_HP;
      p.hunger = SURVIVAL_CONFIG.PLAYER_MAX_HUNGER;
      p.thirst = SURVIVAL_CONFIG.PLAYER_MAX_THIRST;
      p.downed = false;
      p.reviveProgress = 0;
      p.inventory = createStarterInventory();
      p.selectedHotbar = 0;
      p.buildMode = 'none';
      p.openChestKey = null;
      p.hitFlash = 0;
      p.spearSwing = 0;
      p.spearCooldown = 0;
      p.caughtCount = 0;
      p.sharkHits = 0;
      p.inWater = false;
      p.eatFlash = 0;
      p.drinkFlash = 0;
      p.sharkPlayerBiteCd = 0;
      p.invFullWarnCd = 0;
      p.hookActiveSlotIdx = 0;
      p.hook = this.createIdleHook(p.x, p.z);
    }

    this.seedDebris();
  }

  private seedDebris(): void {
    // Scarce, readable 6–8 starter items drifting toward raft
    const starter: Array<{ kind: ResourceKind; x: number; z: number }> = [
      { kind: 'wood', x: -3.5, z: -3.4 },
      { kind: 'plastic', x: 3.1, z: -3.0 },
      { kind: 'leaf', x: -0.9, z: -5.5 },
      { kind: 'barrel', x: 1.6, z: -8.0 },
      { kind: 'wood', x: 4.8, z: -6.8 },
      { kind: 'plastic', x: -4.8, z: -8.6 },
      { kind: 'leaf', x: 0.4, z: -11.5 },
    ];
    for (const s of starter) {
      this.spawnDebrisAt(s.kind, s.x, s.z);
    }
  }

  private createIdleHook(x: number, z: number) {
    return {
      phase: 'idle' as const,
      charge: 0,
      x,
      y: 0.5,
      z,
      startX: x,
      startZ: z,
      targetX: x,
      targetZ: z,
      flightT: 0,
      flightDuration: 0.4,
      snaggedIds: [] as number[],
    };
  }

  addPlayer(id: string, name: string, charIndex: number): PlayerState {
    const spawns: Array<[number, number]> = [
      [-0.75, -0.75],
      [0.75, -0.75],
      [-0.75, 0.75],
      [0.75, 0.75],
    ];
    const spawnIdx = this.players.size % spawns.length;
    let [sx, sz] = spawns[spawnIdx];

    if (!this.getTileAtWorld(sx, sz) && this.tiles.size > 0) {
      const firstTile = this.tiles.values().next().value!;
      const wc = tileToWorld(firstTile.gx, firstTile.gz);
      sx = wc.x + (Math.random() - 0.5) * 0.6;
      sz = wc.z + (Math.random() - 0.5) * 0.6;
    }

    const player: InternalPlayer = {
      id,
      name: name.trim().slice(0, 10) || '漂流者',
      charIndex: ((charIndex % 4) + 4) % 4,
      connected: true,
      x: sx,
      z: sz,
      vx: 0,
      vz: 0,
      aimAngle: -Math.PI / 2,
      facingX: 1,
      inWater: false,
      hp: SURVIVAL_CONFIG.PLAYER_MAX_HP,
      hunger: SURVIVAL_CONFIG.PLAYER_MAX_HUNGER,
      thirst: SURVIVAL_CONFIG.PLAYER_MAX_THIRST,
      downed: false,
      reviveProgress: 0,
      inventory: createStarterInventory(),
      selectedHotbar: 0,
      buildMode: 'none',
      openChestKey: null,
      hitFlash: 0,
      spearSwing: 0,
      spearCooldown: 0,
      caughtCount: 0,
      sharkHits: 0,
      hook: this.createIdleHook(sx, sz),
      walkPhase: Math.random() * Math.PI * 2,
      eatFlash: 0,
      drinkFlash: 0,
      prevHookHeld: false,
      prevInteractHeld: false,
      fastReel: false,
      sharkPlayerBiteCd: 0,
      invFullWarnCd: 0,
      hookActiveSlotIdx: 0,
      input: {
        mx: 0,
        mz: 0,
        aimX: sx,
        aimZ: sz - 5,
        selectedHotbar: 0,
        buildMode: 'none',
        hookHeld: false,
        interactHeld: false,
      },
    };
    this.players.set(id, player);
    if (this.phase === 'lobby' || this.shark.phase === 'circling') {
      const newMax = SHARK_CONFIG.getMaxHp(this.players.size);
      if (newMax > this.shark.maxHp) {
        this.shark.hp += newMax - this.shark.maxHp;
        this.shark.maxHp = newMax;
      }
    }
    return player;
  }

  removePlayer(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    for (const d of this.debris) {
      if (d.hookedBy === id) d.hookedBy = null;
    }
    this.players.delete(id);
  }

  updateProfile(id: string, name: string, charIndex: number): void {
    const p = this.players.get(id);
    if (!p) return;
    p.name = name.trim().slice(0, 10) || p.name;
    p.charIndex = ((charIndex % 4) + 4) % 4;
  }

  setInput(id: string, input: ClientInput): void {
    const p = this.players.get(id);
    if (!p) return;
    const len = Math.hypot(input.mx, input.mz);
    const clampedHotbar = Math.max(
      0,
      Math.min(CONTAINER_CONFIG.HOTBAR_SLOTS - 1, Math.floor(input.selectedHotbar || 0))
    );
    p.input = {
      mx: len > 1 ? input.mx / len : input.mx,
      mz: len > 1 ? input.mz / len : input.mz,
      aimX: Number.isFinite(input.aimX) ? input.aimX : p.x,
      aimZ: Number.isFinite(input.aimZ) ? input.aimZ : p.z - 4,
      selectedHotbar: clampedHotbar,
      buildMode: input.buildMode ?? 'none',
      hookHeld: Boolean(input.hookHeld),
      interactHeld: Boolean(input.interactHeld),
    };
    if (p.hook.phase === 'idle') {
      p.selectedHotbar = clampedHotbar;
      p.buildMode = p.input.buildMode;
    }
    const dx = p.input.aimX - p.x;
    const dz = p.input.aimZ - p.z;
    if (dx * dx + dz * dz > 0.01) {
      p.aimAngle = Math.atan2(dz, dx);
      if (Math.abs(dx) > 0.12) {
        p.facingX = dx >= 0 ? 1 : -1;
      }
    }
  }

  private getHeldItem(p: InternalPlayer): ContainerSlot {
    return p.inventory[p.selectedHotbar] ?? null;
  }

  private getHeldHookId(p: InternalPlayer): 'hookPlastic' | 'hookScrap' | null {
    if (p.buildMode !== 'none') return null;
    const held = this.getHeldItem(p);
    if (held && (held.itemId === 'hookPlastic' || held.itemId === 'hookScrap')) {
      return held.itemId;
    }
    return null;
  }

  private getHeldSpearId(p: InternalPlayer): 'spearWood' | 'spearMetal' | null {
    if (p.buildMode !== 'none') return null;
    const held = this.getHeldItem(p);
    if (held && (held.itemId === 'spearWood' || held.itemId === 'spearMetal')) {
      return held.itemId;
    }
    return null;
  }

  private damageToolInSlot(p: InternalPlayer, slotIdx: number, amount = 1): void {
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
        text: `${brokenName}碎裂了!`,
        color: '#e07a6e',
        playerId: p.id,
      });
    }
  }

  private emitInvFull(p: InternalPlayer): void {
    if (p.invFullWarnCd > 0) return;
    p.invFullWarnCd = 1.6;
    this.emitEvent({
      kind: 'invFull',
      x: p.x,
      z: p.z,
      text: '背包已满!',
      color: '#e6786a',
      playerId: p.id,
    });
  }

  private resolveContainer(p: InternalPlayer, ref?: ContainerRef): ContainerSlot[] | null {
    if (!ref) return null;
    if (ref.kind === 'player') return p.inventory;
    if (ref.kind === 'chest' && ref.tileKey) {
      const tile = this.tiles.get(ref.tileKey);
      if (!tile || tile.station !== 'storageSmall') return null;
      return tile.chestSlots;
    }
    return null;
  }

  private hasStation(kind: StationKind): boolean {
    for (const tile of this.tiles.values()) {
      if (tile.station === kind) return true;
    }
    return false;
  }

  handleAction(id: string, msg: ClientActionMessage): void {
    const p = this.players.get(id);
    if (!p || this.phase !== 'playing') return;

    // Allow closing chest even if downed
    if (msg.action === 'closeChest') {
      p.openChestKey = null;
      return;
    }
    if (p.downed) return;

    if (typeof msg.aimX === 'number' && typeof msg.aimZ === 'number') {
      const dx = msg.aimX - p.x;
      const dz = msg.aimZ - p.z;
      if (dx * dx + dz * dz > 0.01) {
        p.aimAngle = Math.atan2(dz, dx);
        if (Math.abs(dx) > 0.1) p.facingX = dx >= 0 ? 1 : -1;
      }
    }

    switch (msg.action) {
      case 'selectHotbar': {
        if (typeof msg.slotIndex === 'number') {
          const idx = Math.max(0, Math.min(CONTAINER_CONFIG.HOTBAR_SLOTS - 1, msg.slotIndex));
          p.selectedHotbar = idx;
          p.buildMode = 'none';
          if (p.hook.phase === 'charging') {
            p.hook.phase = 'idle';
            p.hook.charge = 0;
          }
        }
        return;
      }
      case 'setBuildMode': {
        p.buildMode = msg.buildMode ?? 'none';
        if (p.buildMode !== 'none' && p.hook.phase === 'charging') {
          p.hook.phase = 'idle';
          p.hook.charge = 0;
        }
        return;
      }
      case 'openChest': {
        if (msg.chestKey) {
          const tile = this.tiles.get(msg.chestKey);
          if (tile && tile.station === 'storageSmall') {
            const wc = tileToWorld(tile.gx, tile.gz);
            if (Math.hypot(wc.x - p.x, wc.z - p.z) <= 3.2) {
              p.openChestKey = msg.chestKey;
              this.emitEvent({ kind: 'chestOpen', x: wc.x, z: wc.z, playerId: p.id });
            }
          }
        }
        return;
      }
      case 'invMove': {
        this.atomicInvMove(p, msg.from, msg.fromIndex, msg.to, msg.toIndex);
        return;
      }
      case 'invSplit': {
        this.atomicInvSplit(p, msg.from, msg.fromIndex);
        return;
      }
      case 'invQuickTransfer': {
        this.atomicInvQuickTransfer(p, msg.from, msg.fromIndex);
        return;
      }
      case 'cancelHook': {
        if (p.hook.phase === 'charging') {
          p.hook.phase = 'idle';
          p.hook.charge = 0;
        } else if (p.hook.phase === 'flying') {
          p.hook.phase = 'reeling';
          p.fastReel = true;
        } else if (p.hook.phase === 'reeling') {
          p.fastReel = true;
        }
        return;
      }
      case 'craft': {
        if (msg.recipeId) {
          this.tryCraft(p, msg.recipeId as CraftRecipeId);
        }
        return;
      }
      case 'research': {
        if (msg.researchItem) {
          this.tryResearch(p, msg.researchItem);
        }
        return;
      }
      case 'selectSmelterRecipe': {
        if (typeof msg.gx === 'number' && typeof msg.gz === 'number' && msg.recipeId) {
          const tile = this.tiles.get(tileKey(msg.gx, msg.gz));
          if (tile && tile.station === 'smelter' && tile.stationState === 'idle') {
            const rid = msg.recipeId as SmelterRecipeId;
            if (rid in SMELTER_RECIPES) {
              tile.stationRecipe = rid;
              this.tryStartSmelter(p, tile, rid);
            }
          }
        }
        return;
      }
      case 'eatFood': {
        this.tryEatHeldOrAnyFood(p);
        return;
      }
      case 'interact': {
        this.tryInteract(p);
        return;
      }
      case 'build': {
        if (typeof msg.gx === 'number' && typeof msg.gz === 'number') {
          const mode: BuildMode = msg.buildMode ?? p.buildMode;
          if (mode === 'demolish') {
            this.tryDemolish(p, msg.gx, msg.gz);
          } else {
            this.tryBuildOrRepair(p, msg.gx, msg.gz, mode);
          }
        }
        return;
      }
      case 'demolish': {
        if (typeof msg.gx === 'number' && typeof msg.gz === 'number') {
          this.tryDemolish(p, msg.gx, msg.gz);
        }
        return;
      }
      case 'primary': {
        if (p.buildMode !== 'none' && typeof msg.gx === 'number' && typeof msg.gz === 'number') {
          if (p.buildMode === 'demolish') {
            this.tryDemolish(p, msg.gx, msg.gz);
          } else {
            this.tryBuildOrRepair(p, msg.gx, msg.gz, p.buildMode);
          }
          return;
        }
        const held = this.getHeldItem(p);
        if (held && (held.itemId === 'spearWood' || held.itemId === 'spearMetal')) {
          this.trySpearAttack(p, held.itemId, p.selectedHotbar);
        } else if (held && (held.itemId === 'cookedMeat' || held.itemId === 'rawMeat')) {
          this.eatFromSlot(p, p.selectedHotbar);
        } else if (p.hook.phase === 'reeling') {
          p.fastReel = true;
        }
        return;
      }
    }
  }

  /** Atomic server-side slot move / merge / swap (prevents duping & item loss). */
  private atomicInvMove(
    p: InternalPlayer,
    fromRef?: ContainerRef,
    fromIdx?: number,
    toRef?: ContainerRef,
    toIdx?: number
  ): void {
    if (typeof fromIdx !== 'number' || typeof toIdx !== 'number') return;
    const fromArr = this.resolveContainer(p, fromRef);
    const toArr = this.resolveContainer(p, toRef);
    if (!fromArr || !toArr) return;
    if (fromIdx < 0 || fromIdx >= fromArr.length || toIdx < 0 || toIdx >= toArr.length) return;
    if (fromArr === toArr && fromIdx === toIdx) return;

    const src = fromArr[fromIdx];
    if (!src) return;
    const dst = toArr[toIdx];

    if (!dst) {
      toArr[toIdx] = src;
      fromArr[fromIdx] = null;
      return;
    }

    const def = ITEMS[src.itemId];
    if (dst.itemId === src.itemId && def.maxStack > 1 && dst.qty < def.maxStack) {
      const moveQty = Math.min(src.qty, def.maxStack - dst.qty);
      dst.qty += moveQty;
      src.qty -= moveQty;
      if (src.qty <= 0) fromArr[fromIdx] = null;
      return;
    }

    // Swap slots atomically
    toArr[toIdx] = src;
    fromArr[fromIdx] = dst;
  }

  /** Atomic right-click stack split into first empty slot of same container. */
  private atomicInvSplit(
    p: InternalPlayer,
    fromRef?: ContainerRef,
    fromIdx?: number
  ): void {
    if (typeof fromIdx !== 'number') return;
    const arr = this.resolveContainer(p, fromRef);
    if (!arr || fromIdx < 0 || fromIdx >= arr.length) return;
    const src = arr[fromIdx];
    if (!src || src.qty < 2 || ITEMS[src.itemId].maxStack <= 1) return;

    const emptyIdx = arr.findIndex((s) => s === null);
    if (emptyIdx === -1) {
      this.emitInvFull(p);
      return;
    }
    const splitQty = Math.ceil(src.qty / 2);
    src.qty -= splitQty;
    arr[emptyIdx] = { itemId: src.itemId, qty: splitQty };
  }

  /** Atomic quick transfer: if chest open, player <-> chest; otherwise hotbar <-> backpack. */
  private atomicInvQuickTransfer(
    p: InternalPlayer,
    fromRef?: ContainerRef,
    fromIdx?: number
  ): void {
    if (typeof fromIdx !== 'number' || !fromRef) return;
    const srcArr = this.resolveContainer(p, fromRef);
    if (!srcArr || fromIdx < 0 || fromIdx >= srcArr.length) return;
    const src = srcArr[fromIdx];
    if (!src) return;

    if (fromRef.kind === 'player' && p.openChestKey) {
      const chestTile = this.tiles.get(p.openChestKey);
      if (chestTile && chestTile.station === 'storageSmall') {
        const moved = this.transferSlotToContainer(src, chestTile.chestSlots);
        if (moved >= src.qty) srcArr[fromIdx] = null;
        else src.qty -= moved;
        if (moved === 0) {
          this.emitEvent({
            kind: 'invFull',
            x: p.x,
            z: p.z,
            text: '储物箱已满!',
            color: '#e6786a',
            playerId: p.id,
          });
        }
        return;
      }
    }

    if (fromRef.kind === 'chest') {
      const moved = this.transferSlotToContainer(src, p.inventory);
      if (moved >= src.qty) srcArr[fromIdx] = null;
      else src.qty -= moved;
      if (moved === 0) this.emitInvFull(p);
      return;
    }

    // No chest open: swap between hotbar (0..9) and backpack (10..29)
    const targetStart = fromIdx < CONTAINER_CONFIG.HOTBAR_SLOTS ? CONTAINER_CONFIG.HOTBAR_SLOTS : 0;
    const targetEnd =
      fromIdx < CONTAINER_CONFIG.HOTBAR_SLOTS
        ? CONTAINER_CONFIG.PLAYER_TOTAL_SLOTS
        : CONTAINER_CONFIG.HOTBAR_SLOTS;
    const def = ITEMS[src.itemId];
    let remain = src.qty;

    if (def.maxStack > 1) {
      for (let i = targetStart; i < targetEnd && remain > 0; i++) {
        const d = p.inventory[i];
        if (d && d.itemId === src.itemId && d.qty < def.maxStack) {
          const take = Math.min(remain, def.maxStack - d.qty);
          d.qty += take;
          remain -= take;
        }
      }
    }
    for (let i = targetStart; i < targetEnd && remain > 0; i++) {
      if (p.inventory[i] === null) {
        p.inventory[i] =
          def.maxDurability !== undefined
            ? { ...src, qty: 1 }
            : { itemId: src.itemId, qty: Math.min(remain, def.maxStack) };
        remain -= p.inventory[i]!.qty;
      }
    }
    if (remain <= 0) srcArr[fromIdx] = null;
    else src.qty = remain;
  }

  private transferSlotToContainer(src: ContainerSlot & NonNullable<ContainerSlot>, dst: ContainerSlot[]): number {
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
      if (def.maxDurability !== undefined) {
        dst[i] = { ...src, qty: 1 };
        remain -= 1;
      } else {
        const take = Math.min(remain, def.maxStack);
        dst[i] = { itemId: src.itemId, qty: take };
        remain -= take;
      }
    }
    return src.qty - remain;
  }

  private eatFromSlot(p: InternalPlayer, slotIdx: number): void {
    const slot = p.inventory[slotIdx];
    if (!slot) return;
    if (slot.itemId === 'cookedMeat') {
      if (p.hunger >= SURVIVAL_CONFIG.PLAYER_MAX_HUNGER) return;
      slot.qty -= 1;
      if (slot.qty <= 0) p.inventory[slotIdx] = null;
      p.hunger = Math.min(
        SURVIVAL_CONFIG.PLAYER_MAX_HUNGER,
        p.hunger + SURVIVAL_CONFIG.COOKED_MEAT_HUNGER
      );
      p.hp = Math.min(SURVIVAL_CONFIG.PLAYER_MAX_HP, p.hp + SURVIVAL_CONFIG.COOKED_MEAT_HP);
      p.eatFlash = 0.6;
      this.emitEvent({
        kind: 'eat',
        x: p.x,
        z: p.z,
        text: `+${SURVIVAL_CONFIG.COOKED_MEAT_HUNGER} 饱食`,
        color: '#e6b15c',
        playerId: p.id,
      });
    } else if (slot.itemId === 'rawMeat') {
      if (p.hunger >= SURVIVAL_CONFIG.PLAYER_MAX_HUNGER) return;
      slot.qty -= 1;
      if (slot.qty <= 0) p.inventory[slotIdx] = null;
      p.hunger = Math.min(
        SURVIVAL_CONFIG.PLAYER_MAX_HUNGER,
        p.hunger + SURVIVAL_CONFIG.RAW_FOOD_HUNGER
      );
      p.eatFlash = 0.45;
      this.emitEvent({
        kind: 'eat',
        x: p.x,
        z: p.z,
        text: `+${SURVIVAL_CONFIG.RAW_FOOD_HUNGER} 饱食`,
        color: '#c9786b',
        playerId: p.id,
      });
    }
  }

  private tryEatHeldOrAnyFood(p: InternalPlayer): void {
    const held = p.inventory[p.selectedHotbar];
    if (held && (held.itemId === 'cookedMeat' || held.itemId === 'rawMeat')) {
      this.eatFromSlot(p, p.selectedHotbar);
      return;
    }
    const cookedIdx = p.inventory.findIndex((s) => s?.itemId === 'cookedMeat');
    if (cookedIdx >= 0) {
      this.eatFromSlot(p, cookedIdx);
      return;
    }
    const rawIdx = p.inventory.findIndex((s) => s?.itemId === 'rawMeat');
    if (rawIdx >= 0) {
      this.eatFromSlot(p, rawIdx);
    }
  }

  private tryResearch(p: InternalPlayer, item: ResearchMaterial): void {
    if (!this.hasStation('researchTable')) {
      this.emitEvent({
        kind: 'research',
        x: p.x,
        z: p.z,
        text: '请先建造研究台!',
        color: '#d96f62',
        playerId: p.id,
      });
      return;
    }
    if (this.researched.has(item)) return;
    if (!consumeFromSlots(p.inventory, { [item]: 1 })) {
      this.emitEvent({
        kind: 'research',
        x: p.x,
        z: p.z,
        text: `缺少 ${ITEMS[item].name}`,
        color: '#d99364',
        playerId: p.id,
      });
      return;
    }
    this.researched.add(item);
    this.emitEvent({
      kind: 'research',
      x: p.x,
      z: p.z,
      text: `已研究: ${ITEMS[item].name}!`,
      color: '#e6c56d',
      playerId: p.id,
    });
  }

  private emitDenied(p: InternalPlayer, text: string, x = p.x, z = p.z): void {
    this.emitEvent({
      kind: 'actionDenied',
      x,
      z,
      text,
      color: '#e8796b',
      playerId: p.id,
    });
  }

  private tryCraft(p: InternalPlayer, recipeId: CraftRecipeId): void {
    const recipe = CRAFT_RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return;
    if (!isBlueprintUnlocked(recipe.blueprint, this.researched)) {
      this.emitDenied(p, '蓝图尚未解锁，请先在研究台研究!');
      return;
    }
    const deficits = computeCostDeficits(p.inventory, recipe.cost);
    if (deficits.length > 0) {
      this.emitDenied(p, `无法制作 ${recipe.name} · 缺 ${formatDeficitsShort(deficits)}`);
      return;
    }

    // Check output space BEFORE consuming ingredients (prevents losing crafted items!)
    const temp: ContainerSlot[] = p.inventory.map((s) => (s ? { ...s } : null));
    consumeFromSlots(temp, recipe.cost);
    if (!canFitInSlots(temp, recipe.outputItem, recipe.outputQty)) {
      this.emitInvFull(p);
      return;
    }

    consumeFromSlots(p.inventory, recipe.cost);
    insertIntoSlots(p.inventory, recipe.outputItem, recipe.outputQty);
    this.emitEvent({
      kind: 'craft',
      x: p.x,
      z: p.z,
      text: `合成 ${recipe.name}`,
      color: '#e6c56d',
      playerId: p.id,
    });
  }

  startGame(): void {
    if (this.phase === 'lobby' || this.phase === 'gameover') {
      this.resetWorld('playing');
    }
  }

  restartGame(): void {
    this.resetWorld('playing');
  }

  step(dt: number): void {
    this.time += dt;
    this.tick++;

    if (this.phase === 'playing') {
      this.elapsed += dt;
      this.stats.elapsed = this.elapsed;
    }

    this.updateDebris(dt);

    if (this.phase === 'playing') {
      this.updateStations(dt);
      this.updatePlayers(dt);
      this.updateShark(dt);
      this.checkGameOver();
    } else if (this.phase === 'lobby') {
      this.updateSharkLobby(dt);
      for (const p of this.players.values()) {
        p.hook.x = p.x;
        p.hook.z = p.z;
      }
    }

    for (const tile of this.tiles.values()) {
      if (tile.hitFlash > 0) tile.hitFlash = Math.max(0, tile.hitFlash - dt);
      if (tile.shakeTimer > 0) tile.shakeTimer = Math.max(0, tile.shakeTimer - dt);
    }

    this.events = this.eventsBuffer;
    this.eventsBuffer = [];
  }

  private emitEvent(ev: Omit<GameEvent, 'id'>): void {
    this.eventsBuffer.push({ ...ev, id: this.nextEventId++ });
  }

  private getTileAtWorld(x: number, z: number): TileState | undefined {
    const { gx, gz } = worldToTile(x, z);
    return this.tiles.get(tileKey(gx, gz));
  }

  private isAdjacentToRaft(gx: number, gz: number): boolean {
    return (
      this.tiles.has(tileKey(gx + 1, gz)) ||
      this.tiles.has(tileKey(gx - 1, gz)) ||
      this.tiles.has(tileKey(gx, gz + 1)) ||
      this.tiles.has(tileKey(gx, gz - 1))
    );
  }

  private getRaftOuterRadius(): number {
    let maxR = 2.0;
    for (const tile of this.tiles.values()) {
      const wc = tileToWorld(tile.gx, tile.gz);
      const r = Math.hypot(wc.x, wc.z) + TILE_SIZE * 0.65;
      if (r > maxR) maxR = r;
    }
    return maxR;
  }

  private getExposedEdgeTiles(): TileState[] {
    const exposed: TileState[] = [];
    for (const tile of this.tiles.values()) {
      const neighbors =
        (this.tiles.has(tileKey(tile.gx + 1, tile.gz)) ? 1 : 0) +
        (this.tiles.has(tileKey(tile.gx - 1, tile.gz)) ? 1 : 0) +
        (this.tiles.has(tileKey(tile.gx, tile.gz + 1)) ? 1 : 0) +
        (this.tiles.has(tileKey(tile.gx, tile.gz - 1)) ? 1 : 0);
      if (neighbors < 4) exposed.push(tile);
    }
    return exposed.length > 0 ? exposed : Array.from(this.tiles.values());
  }

  private rollDebrisKind(): ResourceKind {
    const w = ECONOMY_CONFIG.WEIGHTS;
    const r = Math.random();
    if (r < w.wood) return 'wood';
    if (r < w.wood + w.plastic) return 'plastic';
    if (r < w.wood + w.plastic + w.leaf) return 'leaf';
    return 'barrel';
  }

  private spawnDebrisAt(kind: ResourceKind, x: number, z: number): DebrisItem {
    const item: DebrisItem = {
      id: this.nextDebrisId++,
      kind,
      x,
      z,
      vx: (Math.random() - 0.5) * 0.1,
      vz: randRange(ECONOMY_CONFIG.DRIFT_SPEED_MIN, ECONOMY_CONFIG.DRIFT_SPEED_MAX),
      rot: (Math.random() - 0.5) * 0.6,
      swayPhase: Math.random() * Math.PI * 2,
      scale: kind === 'barrel' ? 1.15 : kind === 'sharkMeat' ? 1.05 : 0.94 + Math.random() * 0.14,
      hookedBy: null,
      spawnBounce: 1,
    };
    this.debris.push(item);
    return item;
  }

  /** Barrel loot: 2–3 distinct kinds, 1–2 each (strict Raft scarcity!). */
  private rollBarrelLoot(): Array<[ItemId, number]> {
    const pool: ItemId[] = [
      'wood',
      'plastic',
      'leaf',
      'scrap',
      'stone',
      'sand',
      'clay',
      'rawMeat',
      'rope',
      'metalOre',
      'copperOre',
    ];
    const kindCount = randInt(2, 3);
    const chosen = shuffle(pool).slice(0, kindCount);
    return chosen.map((id) => [id, randInt(1, 2)]);
  }

  private updateDebris(dt: number): void {
    const scale = ECONOMY_CONFIG.getSpawnRateScale(this.players.size);
    this.debrisSpawnTimer += dt;
    const effectiveInterval = this.nextSpawnInterval / scale;

    if (
      this.debrisSpawnTimer >= effectiveInterval &&
      this.debris.length < ECONOMY_CONFIG.MAX_DEBRIS_ON_SCREEN
    ) {
      this.debrisSpawnTimer = 0;
      this.nextSpawnInterval = randRange(
        ECONOMY_CONFIG.SPAWN_INTERVAL_MIN,
        ECONOMY_CONFIG.SPAWN_INTERVAL_MAX
      );
      const batch = randInt(ECONOMY_CONFIG.SPAWN_BATCH_MIN, ECONOMY_CONFIG.SPAWN_BATCH_MAX);
      for (let b = 0; b < batch; b++) {
        if (this.debris.length >= ECONOMY_CONFIG.MAX_DEBRIS_ON_SCREEN) break;
        const nearLane = Math.random() < 0.65;
        const spread = nearLane ? 7.2 : ECONOMY_CONFIG.DRIFT_SPREAD_X;
        const x = (Math.random() * 2 - 1) * spread;
        this.spawnDebrisAt(this.rollDebrisKind(), x, ECONOMY_CONFIG.DRIFT_SPAWN_Z - b * 1.4);
      }
    }

    const nets: Array<{ tile: TileState; wx: number; wz: number }> = [];
    if (this.phase === 'playing') {
      for (const tile of this.tiles.values()) {
        if (tile.station === 'net' && tile.stationLoot.length < ECONOMY_CONFIG.NET_CAPACITY) {
          const wc = tileToWorld(tile.gx, tile.gz);
          nets.push({ tile, wx: wc.x, wz: wc.z });
        }
      }
    }

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      if (d.spawnBounce > 0) d.spawnBounce = Math.max(0, d.spawnBounce - dt * 2.5);
      if (d.hookedBy !== null) continue;

      d.swayPhase += dt * 1.25;
      d.x += (d.vx + Math.sin(d.swayPhase) * 0.2) * dt;
      d.z += d.vz * dt;

      if (nets.length > 0 && d.kind !== 'sharkMeat') {
        let caught = false;
        for (const n of nets) {
          if (n.tile.stationLoot.length >= ECONOMY_CONFIG.NET_CAPACITY) continue;
          if (Math.hypot(d.x - n.wx, d.z - n.wz) <= ECONOMY_CONFIG.NET_INTERCEPT_RADIUS) {
            n.tile.stationLoot.push(d.kind);
            n.tile.stationCount = n.tile.stationLoot.length;
            n.tile.stationState =
              n.tile.stationCount >= ECONOMY_CONFIG.NET_CAPACITY ? 'ready' : 'idle';
            this.debris.splice(i, 1);
            this.stats.totalCaught += 1;
            this.emitEvent({ kind: 'netCatch', x: n.wx, z: n.wz });
            caught = true;
            break;
          }
        }
        if (caught) continue;
      }

      const onTile = this.getTileAtWorld(d.x, d.z);
      if (onTile && this.phase === 'playing' && onTile.station !== 'net') {
        const wc = tileToWorld(onTile.gx, onTile.gz);
        const dx = d.x - wc.x;
        const dz = d.z - wc.z;
        if (Math.abs(dx) > Math.abs(dz)) d.x += Math.sign(dx || 1) * 1.1 * dt;
        else d.z += Math.sign(dz || 1) * 1.1 * dt;
      }

      if (d.z > ECONOMY_CONFIG.DRIFT_DESPAWN_Z) {
        this.debris.splice(i, 1);
      }
    }
  }

  private debrisToItems(kind: ResourceKind): Array<[ItemId, number]> {
    switch (kind) {
      case 'wood':
        return [['wood', 1]];
      case 'plastic':
        return [['plastic', 1]];
      case 'leaf':
        return [['leaf', 1]];
      case 'rawFish':
      case 'sharkMeat':
        return [['rawMeat', 1]];
      case 'barrel':
      case 'crate':
        return this.rollBarrelLoot();
    }
  }

  /**
   * Attempts to pick up a floating debris item into player's inventory.
   * Returns true if picked up, false if inventory full (item stays untouched in sea!).
   */
  private tryCollectDebris(p: InternalPlayer, item: DebrisItem): boolean {
    const items = this.debrisToItems(item.kind);
    if (!canFitAllItems(p.inventory, items)) {
      this.emitInvFull(p);
      return false;
    }

    for (const [id, qty] of items) {
      insertIntoSlots(p.inventory, id, qty);
    }

    let label = '';
    let color = '#d6caa8';
    if (item.kind === 'barrel' || item.kind === 'crate') {
      label = '木桶 ' + items.map(([id, qty]) => `+${qty}${ITEMS[id].shortName}`).join(' ');
      color = '#e0be6e';
    } else {
      const [id, qty] = items[0];
      label = `+${qty} ${ITEMS[id].name}`;
      color = ITEMS[id].color;
    }

    p.caughtCount += 1;
    this.stats.totalCaught += 1;
    this.emitEvent({
      kind: 'pickup',
      x: p.x,
      z: p.z,
      text: label,
      color,
      playerId: p.id,
    });
    return true;
  }

  private updateStations(dt: number): void {
    for (const tile of this.tiles.values()) {
      if (!tile.station || tile.stationState !== 'working') continue;

      let duration = 8.0;
      let doneKind: GameEvent['kind'] = 'cookDone';
      let doneText = '烤好了!';
      let doneColor = '#e0a958';

      if (tile.station === 'grill') {
        duration = SURVIVAL_CONFIG.GRILL_COOK_TIME;
      } else if (tile.station === 'grillAdv') {
        duration = SURVIVAL_CONFIG.GRILL_ADV_COOK_TIME;
        doneText = tile.stationCount > 1 ? `烤好了 ×${tile.stationCount}!` : '烤好了!';
      } else if (tile.station === 'purifier') {
        duration = SURVIVAL_CONFIG.PURIFIER_DISTILL_TIME;
        doneKind = 'purifyDone';
        doneText = '净水满了!';
        doneColor = '#85c4d6';
      } else if (tile.station === 'purifierAdv') {
        duration = SURVIVAL_CONFIG.PURIFIER_ADV_DISTILL_TIME;
        doneKind = 'purifyDone';
        doneText = '高级净水好了!';
        doneColor = '#9bd4e3';
      } else if (tile.station === 'smelter') {
        const rec = tile.stationRecipe
          ? SMELTER_RECIPES[tile.stationRecipe]
          : SMELTER_RECIPES.metalIngot;
        duration = rec.duration;
        doneKind = 'smeltDone';
        doneText = `${rec.name}出炉!`;
        doneColor = '#cfd6db';
      } else {
        continue;
      }

      tile.stationTimer += dt;
      tile.stationProgress = Math.min(1, tile.stationTimer / duration);
      if (tile.stationTimer >= duration) {
        tile.stationState = 'ready';
        tile.stationProgress = 1;
        const wc = tileToWorld(tile.gx, tile.gz);
        this.emitEvent({
          kind: doneKind,
          x: wc.x,
          z: wc.z,
          text: doneText,
          color: doneColor,
        });
      }
    }
  }

  private updatePlayers(dt: number): void {
    const playerArr = Array.from(this.players.values());
    const outerRadius = this.getRaftOuterRadius();

    for (const p of playerArr) {
      if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);
      if (p.eatFlash > 0) p.eatFlash = Math.max(0, p.eatFlash - dt);
      if (p.drinkFlash > 0) p.drinkFlash = Math.max(0, p.drinkFlash - dt);
      if (p.spearCooldown > 0) p.spearCooldown = Math.max(0, p.spearCooldown - dt);
      if (p.spearSwing > 0) p.spearSwing = Math.max(0, p.spearSwing - dt);
      if (p.sharkPlayerBiteCd > 0) p.sharkPlayerBiteCd = Math.max(0, p.sharkPlayerBiteCd - dt);
      if (p.invFullWarnCd > 0) p.invFullWarnCd = Math.max(0, p.invFullWarnCd - dt);

      // Auto-close chest if player walks away
      if (p.openChestKey) {
        const ct = this.tiles.get(p.openChestKey);
        if (!ct || ct.station !== 'storageSmall') {
          p.openChestKey = null;
        } else {
          const wc = tileToWorld(ct.gx, ct.gz);
          if (Math.hypot(wc.x - p.x, wc.z - p.z) > 3.8) p.openChestKey = null;
        }
      }

      if (p.downed) {
        p.vx = 0;
        p.vz = 0;
        p.openChestKey = null;
        this.releaseHookItems(p);
        p.hook.phase = 'idle';
        continue;
      }

      // Authentic slow Raft survival drains (Thirst ~7m, Hunger ~11m)
      p.hunger = Math.max(0, p.hunger - SURVIVAL_CONFIG.HUNGER_DRAIN_PER_SEC * dt);
      p.thirst = Math.max(0, p.thirst - SURVIVAL_CONFIG.THIRST_DRAIN_PER_SEC * dt);

      let hpDelta = 0;
      if (p.hunger <= 0) hpDelta -= SURVIVAL_CONFIG.STARVE_HP_DRAIN_PER_SEC;
      if (p.thirst <= 0) hpDelta -= SURVIVAL_CONFIG.DEHYDRATE_HP_DRAIN_PER_SEC;
      if (
        p.hunger >= SURVIVAL_CONFIG.REGEN_THRESHOLD &&
        p.thirst >= SURVIVAL_CONFIG.REGEN_THRESHOLD &&
        p.hp < SURVIVAL_CONFIG.PLAYER_MAX_HP
      ) {
        hpDelta += SURVIVAL_CONFIG.REGEN_HP_PER_SEC;
      }
      p.hp = Math.max(0, Math.min(SURVIVAL_CONFIG.PLAYER_MAX_HP, p.hp + hpDelta * dt));

      if (p.hp <= 0) {
        p.downed = true;
        p.reviveProgress = 0;
        this.releaseHookItems(p);
        this.emitEvent({
          kind: 'playerDown',
          x: p.x,
          z: p.z,
          text: `${p.name} 倒下了!`,
          color: '#d9574a',
          playerId: p.id,
        });
        continue;
      }

      const onTile = this.getTileAtWorld(p.x, p.z);
      p.inWater = !onTile;
      const moveSpeed = p.inWater ? PLAYER_SPEED_WATER : PLAYER_SPEED_RAFT;
      const slowCharge = p.hook.phase === 'charging' ? 0.65 : 1.0;

      p.vx = p.input.mx * moveSpeed * slowCharge;
      p.vz = p.input.mz * moveSpeed * slowCharge;
      p.x += p.vx * dt;
      p.z += p.vz * dt;

      if (Math.hypot(p.vx, p.vz) > 0.25) {
        p.walkPhase += dt * (p.inWater ? 6.5 : 10.5);
        if (Math.abs(p.input.aimX - p.x) < 0.05 && Math.abs(p.vx) > 0.2) {
          p.facingX = p.vx >= 0 ? 1 : -1;
        }
      }

      const maxDist = outerRadius + 4.0;
      const distOrigin = Math.hypot(p.x, p.z);
      if (distOrigin > maxDist) {
        const pull = maxDist / distOrigin;
        p.x *= pull;
        p.z *= pull;
      }

      const pickupR = p.inWater ? HOOK_SWIM_PICKUP_RADIUS : RAFT_EDGE_PICKUP_RADIUS;
      for (let i = this.debris.length - 1; i >= 0; i--) {
        const d = this.debris[i];
        if (d.hookedBy !== null) continue;
        if (Math.hypot(d.x - p.x, d.z - p.z) <= pickupR) {
          if (this.tryCollectDebris(p, d)) {
            this.debris.splice(i, 1);
          }
        }
      }

      this.updatePlayerHook(p, dt);

      if (p.input.interactHeld && !p.prevInteractHeld) {
        this.tryInteract(p);
      }

      p.prevHookHeld = p.input.hookHeld;
      p.prevInteractHeld = p.input.interactHeld;
    }

    // Soft player-player push separation
    for (let i = 0; i < playerArr.length; i++) {
      for (let j = i + 1; j < playerArr.length; j++) {
        const a = playerArr[i];
        const b = playerArr[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        const minD = PLAYER_RADIUS * 1.9;
        if (d > 0.001 && d < minD) {
          const push = (minD - d) * 0.5;
          const nx = dx / d;
          const nz = dz / d;
          a.x -= nx * push;
          a.z -= nz * push;
          b.x += nx * push;
          b.z += nz * push;
        }
      }
    }

    // Revive downed teammates
    for (const target of playerArr) {
      if (!target.downed) {
        target.reviveProgress = 0;
        continue;
      }
      let beingRevived = false;
      for (const helper of playerArr) {
        if (helper.id === target.id || helper.downed) continue;
        if (
          helper.input.interactHeld &&
          Math.hypot(helper.x - target.x, helper.z - target.z) <= REVIVE_RADIUS
        ) {
          beingRevived = true;
          target.reviveProgress = Math.min(1, target.reviveProgress + dt / REVIVE_TIME);
          if (target.reviveProgress >= 1) {
            target.downed = false;
            target.reviveProgress = 0;
            target.hp = 52;
            target.hunger = Math.max(target.hunger, 40);
            target.thirst = Math.max(target.thirst, 40);
            this.emitEvent({
              kind: 'playerRevive',
              x: target.x,
              z: target.z,
              text: '救起来了!',
              color: '#8cc97b',
              playerId: target.id,
            });
          }
          break;
        }
      }
      if (!beingRevived && target.reviveProgress > 0) {
        target.reviveProgress = Math.max(0, target.reviveProgress - dt * 0.35);
      }
    }
  }

  private releaseHookItems(p: InternalPlayer): void {
    for (const d of this.debris) {
      if (d.hookedBy === p.id) d.hookedBy = null;
    }
    p.hook.snaggedIds = [];
  }

  private updatePlayerHook(p: InternalPlayer, dt: number): void {
    const h = p.hook;
    const heldHookId = this.getHeldHookId(p);

    if (!heldHookId && h.phase === 'charging') {
      h.phase = 'idle';
      h.charge = 0;
    }

    const activeSlot = p.inventory[p.hookActiveSlotIdx];
    const statsHookId: 'hookPlastic' | 'hookScrap' =
      heldHookId ??
      (activeSlot && (activeSlot.itemId === 'hookPlastic' || activeSlot.itemId === 'hookScrap')
        ? activeSlot.itemId
        : 'hookPlastic');
    const stats = HOOK_STATS[statsHookId];

    if (h.phase === 'idle') {
      h.x = p.x;
      h.z = p.z;
      h.y = 0.65;
      h.charge = 0;
      p.fastReel = false;
      if (heldHookId && p.input.hookHeld && !p.downed) {
        h.phase = 'charging';
        h.charge = 0.08;
        p.hookActiveSlotIdx = p.selectedHotbar;
      }
      return;
    }

    if (h.phase === 'charging') {
      h.x = p.x;
      h.z = p.z;
      h.y = 0.85;
      if (p.input.hookHeld && heldHookId) {
        const range = stats.maxDist - stats.minDist;
        h.charge = Math.min(1, h.charge + (stats.chargeRate / range) * dt);
      } else {
        const dist = stats.minDist + (stats.maxDist - stats.minDist) * Math.max(0.14, h.charge);
        h.startX = p.x;
        h.startZ = p.z;
        h.targetX = p.x + Math.cos(p.aimAngle) * dist;
        h.targetZ = p.z + Math.sin(p.aimAngle) * dist;
        h.flightT = 0;
        h.flightDuration = Math.max(0.22, dist / stats.flySpeed);
        h.phase = 'flying';
        h.snaggedIds = [];
        p.fastReel = false;
      }
      return;
    }

    if (h.phase === 'flying') {
      h.flightT += dt / h.flightDuration;
      const t = Math.min(1, h.flightT);
      h.x = h.startX + (h.targetX - h.startX) * t;
      h.z = h.startZ + (h.targetZ - h.startZ) * t;
      const dist = Math.hypot(h.targetX - h.startX, h.targetZ - h.startZ);
      const arcH = Math.min(3.4, 0.9 + dist * 0.16);
      h.y = 0.65 * (1 - t) + Math.sin(t * Math.PI) * arcH;

      if (t >= 1) {
        h.y = 0.05;
        h.phase = 'reeling';
        this.emitEvent({ kind: 'splash', x: h.x, z: h.z });
      }
      return;
    }

    if (h.phase === 'reeling') {
      const dx = p.x - h.x;
      const dz = p.z - h.z;
      const dist = Math.hypot(dx, dz);
      const speed = p.fastReel || p.input.hookHeld ? stats.fastReelSpeed : stats.reelSpeed;
      const step = speed * dt;
      h.y = 0.08;

      if (dist <= Math.max(0.75, step)) {
        let collectedAny = false;
        let rejectedAny = false;
        for (let i = this.debris.length - 1; i >= 0; i--) {
          const d = this.debris[i];
          if (d.hookedBy !== p.id) continue;
          if (this.tryCollectDebris(p, d)) {
            this.debris.splice(i, 1);
            collectedAny = true;
          } else {
            // Reject back into the sea cleanly (never lose items!)
            d.hookedBy = null;
            rejectedAny = true;
          }
        }
        if (collectedAny) {
          this.damageToolInSlot(p, p.hookActiveSlotIdx, 1);
        } else if (rejectedAny) {
          this.emitInvFull(p);
        }

        h.snaggedIds = [];
        h.phase = 'idle';
        h.x = p.x;
        h.z = p.z;
        h.y = 0.65;
        p.fastReel = false;
        return;
      }

      h.x += (dx / dist) * step;
      h.z += (dz / dist) * step;

      if (h.snaggedIds.length < stats.maxSnag) {
        for (const d of this.debris) {
          if (d.hookedBy !== null) continue;
          if (Math.hypot(d.x - h.x, d.z - h.z) <= stats.snagRadius) {
            d.hookedBy = p.id;
            h.snaggedIds.push(d.id);
            if (h.snaggedIds.length >= stats.maxSnag) break;
          }
        }
      }

      let sIdx = 0;
      for (const d of this.debris) {
        if (d.hookedBy !== p.id) continue;
        const offAngle = Math.atan2(dz, dx) + Math.PI + (sIdx - 0.5) * 0.36;
        const offR = 0.25 + sIdx * 0.13;
        d.x = h.x + Math.cos(offAngle) * offR;
        d.z = h.z + Math.sin(offAngle) * offR;
        sIdx++;
      }
    }
  }

  private tryDemolish(p: InternalPlayer, gx: number, gz: number): void {
    const key = tileKey(gx, gz);
    const tile = this.tiles.get(key);
    if (!tile) {
      this.emitDenied(p, '这里没有可拆除的目标');
      return;
    }
    const wc = tileToWorld(gx, gz);
    if (Math.hypot(wc.x - p.x, wc.z - p.z) > 6.8) {
      this.emitDenied(p, '距离太远，无法拆除', wc.x, wc.z);
      return;
    }

    if (tile.station) {
      if (tile.station === 'storageSmall' && tile.chestSlots.some((s) => s !== null)) {
        this.emitDenied(p, '储物箱内还有物品，请先清空!', wc.x, wc.z);
        return;
      }
      if (tile.station === 'net' && tile.stationLoot.length > 0) {
        this.emitDenied(p, '收集网内还有漂流物，请先按 E 收网!', wc.x, wc.z);
        return;
      }
      const stName = STATION_META[tile.station].name;
      const refund = computeDemolishRefund(COSTS[tile.station]);
      const entries = (Object.entries(refund) as Array<[ItemId, number]>).filter(([, v]) => v > 0);
      if (!canFitAllItems(p.inventory, entries)) {
        this.emitInvFull(p);
        return;
      }
      for (const [id, qty] of entries) insertIntoSlots(p.inventory, id, qty);
      tile.station = null;
      tile.stationState = 'idle';
      tile.stationProgress = 0;
      tile.stationTimer = 0;
      tile.stationCount = 0;
      tile.stationRecipe = null;
      tile.stationLoot = [];
      tile.stationFuelType = null;
      tile.chestSlots = [];
      // Close any player currently viewing this chest
      for (const other of this.players.values()) {
        if (other.openChestKey === key) other.openChestKey = null;
      }
      this.emitEvent({
        kind: 'demolish',
        x: wc.x,
        z: wc.z,
        text: `拆除${stName} · ${formatRefundText(refund)}`,
        color: '#e6c56d',
        playerId: p.id,
      });
      return;
    }

    // Demolish bare raft foundation tile
    if (this.tiles.size <= DEMOLISH_CONFIG.minTileCount) {
      this.emitDenied(p, `最后 ${DEMOLISH_CONFIG.minTileCount} 格木筏不可拆除!`, wc.x, wc.z);
      return;
    }
    const refund = computeDemolishRefund(BUILD_COSTS.foundation_build);
    const entries = (Object.entries(refund) as Array<[ItemId, number]>).filter(([, v]) => v > 0);
    if (!canFitAllItems(p.inventory, entries)) {
      this.emitInvFull(p);
      return;
    }
    for (const [id, qty] of entries) insertIntoSlots(p.inventory, id, qty);
    this.tiles.delete(key);
    this.emitEvent({
      kind: 'demolish',
      x: wc.x,
      z: wc.z,
      text: `拆除木筏 · ${formatRefundText(refund)}`,
      color: '#e6c56d',
      playerId: p.id,
    });
  }

  private tryBuildOrRepair(p: InternalPlayer, gx: number, gz: number, mode: BuildMode): void {
    if (mode === 'none' || mode === 'demolish') return;
    if (Math.abs(gx) > MAX_RAFT_RADIUS || Math.abs(gz) > MAX_RAFT_RADIUS) return;
    const key = tileKey(gx, gz);
    const existing = this.tiles.get(key);
    const wc = tileToWorld(gx, gz);

    if (Math.hypot(wc.x - p.x, wc.z - p.z) > 6.8) {
      this.emitDenied(p, '距离太远，无法建造', wc.x, wc.z);
      return;
    }

    if (mode === 'tile') {
      if (existing) {
        if (existing.hp >= existing.maxHp) {
          this.emitDenied(p, '该木筏满血无需修复', wc.x, wc.z);
          return;
        }
        const deficits = computeCostDeficits(p.inventory, BUILD_COSTS.foundation_repair);
        if (deficits.length > 0) {
          this.emitDenied(p, `修复木筏 · 缺 ${formatDeficitsShort(deficits)}`, wc.x, wc.z);
          return;
        }
        consumeFromSlots(p.inventory, BUILD_COSTS.foundation_repair);
        existing.hp = existing.maxHp;
        this.emitEvent({
          kind: 'repair',
          x: wc.x,
          z: wc.z,
          text: '修复完成',
          color: '#a3c97b',
          playerId: p.id,
        });
      } else {
        if (!this.isAdjacentToRaft(gx, gz)) {
          this.emitDenied(p, '扩建必须紧贴现有木筏边缘!', wc.x, wc.z);
          return;
        }
        const deficits = computeCostDeficits(p.inventory, BUILD_COSTS.foundation_build);
        if (deficits.length > 0) {
          this.emitDenied(p, `扩建木筏 · 缺 ${formatDeficitsShort(deficits)}`, wc.x, wc.z);
          return;
        }
        consumeFromSlots(p.inventory, BUILD_COSTS.foundation_build);
        const tile = this.makeTile(gx, gz, this.tick);
        tile.hitFlash = 0.15;
        this.tiles.set(key, tile);
        if (this.tiles.size > this.stats.maxTiles) this.stats.maxTiles = this.tiles.size;
        this.emitEvent({
          kind: 'build',
          x: wc.x,
          z: wc.z,
          text: '+1 木筏',
          color: '#c49d64',
          playerId: p.id,
        });
      }
      return;
    }

    if (!existing) {
      this.emitDenied(p, '设施必须放置在木筏地板上!', wc.x, wc.z);
      return;
    }
    if (existing.station) {
      this.emitDenied(p, '该格已有设施!', wc.x, wc.z);
      return;
    }
    const meta = STATION_META[mode];
    if (!isBlueprintUnlocked(meta.blueprint, this.researched)) {
      this.emitDenied(p, `${meta.name} 尚未解锁!`, wc.x, wc.z);
      return;
    }
    const deficits = computeCostDeficits(p.inventory, COSTS[mode]);
    if (deficits.length > 0) {
      this.emitDenied(p, `建造${meta.short} · 缺 ${formatDeficitsShort(deficits)}`, wc.x, wc.z);
      return;
    }
    consumeFromSlots(p.inventory, COSTS[mode]);

    existing.station = mode;
    existing.stationState = 'idle';
    existing.stationProgress = 0;
    existing.stationTimer = 0;
    existing.stationCount = 0;
    existing.stationRecipe = mode === 'smelter' ? 'metalIngot' : null;
    existing.stationLoot = [];
    existing.stationFuelType = null;
    existing.chestSlots =
      mode === 'storageSmall' ? Array(CONTAINER_CONFIG.CHEST_SMALL_SLOTS).fill(null) : [];

    this.emitEvent({
      kind: 'build',
      x: wc.x,
      z: wc.z,
      text: `建好${meta.short}!`,
      color: '#e0b868',
      playerId: p.id,
    });
  }

  private tryStartSmelter(p: InternalPlayer, tile: TileState, preferred?: SmelterRecipeId): boolean {
    const candidates = preferred
      ? [preferred, ...SMELTER_RECIPE_ORDER.filter((r) => r !== preferred)]
      : SMELTER_RECIPE_ORDER;
    for (const rid of candidates) {
      const rec = SMELTER_RECIPES[rid];
      if (consumeFromSlots(p.inventory, rec.input)) {
        tile.stationRecipe = rid;
        tile.stationState = 'working';
        tile.stationProgress = 0;
        tile.stationTimer = 0;
        const wc = tileToWorld(tile.gx, tile.gz);
        this.emitEvent({
          kind: 'smeltStart',
          x: wc.x,
          z: wc.z,
          text: `烧炼${rec.name}`,
          color: '#e09a52',
          playerId: p.id,
        });
        return true;
      }
    }
    return false;
  }

  private consumeFuelForStation(p: InternalPlayer): 'wood' | 'leaf' | null {
    const fuel = findAvailableFuel(p.inventory);
    if (!fuel) return null;
    consumeFromSlots(p.inventory, { [fuel.type]: fuel.qty });
    return fuel.type;
  }

  private tryInteract(p: InternalPlayer): void {
    let bestTile: TileState | null = null;
    let bestDist = 2.65;
    let bestPriority = -1;

    for (const tile of this.tiles.values()) {
      if (!tile.station || tile.station === 'researchTable') continue;
      const wc = tileToWorld(tile.gx, tile.gz);
      const d = Math.hypot(wc.x - p.x, wc.z - p.z);
      if (d > bestDist) continue;

      let priority = 0;
      if (tile.station === 'storageSmall') {
        priority = 3;
      } else if (tile.station === 'net' && tile.stationLoot.length > 0) {
        priority = tile.stationLoot.length >= ECONOMY_CONFIG.NET_CAPACITY ? 4 : 3;
      } else if (tile.stationState === 'ready') {
        priority = 4;
      } else if (
        tile.station === 'grillAdv' &&
        tile.stationState === 'working' &&
        tile.stationCount < SURVIVAL_CONFIG.GRILL_ADV_CAPACITY &&
        countItemInSlots(p.inventory, 'rawMeat') > 0
      ) {
        priority = 2;
      } else if (
        (tile.station === 'purifier' || tile.station === 'purifierAdv') &&
        tile.stationState === 'idle' &&
        findAvailableFuel(p.inventory) !== null
      ) {
        priority = 2;
      } else if (
        (tile.station === 'grill' || tile.station === 'grillAdv') &&
        tile.stationState === 'idle' &&
        countItemInSlots(p.inventory, 'rawMeat') > 0 &&
        findAvailableFuel(p.inventory) !== null
      ) {
        priority = 2;
      } else if (tile.station === 'smelter' && tile.stationState === 'idle') {
        if (SMELTER_RECIPE_ORDER.some((rid) => canAffordSlots(p.inventory, SMELTER_RECIPES[rid].input))) {
          priority = 2;
        } else continue;
      } else {
        continue;
      }

      if (priority > bestPriority || (priority === bestPriority && d < bestDist)) {
        bestPriority = priority;
        bestTile = tile;
        bestDist = d;
      }
    }

    if (!bestTile) return;
    const wc = tileToWorld(bestTile.gx, bestTile.gz);
    const key = tileKey(bestTile.gx, bestTile.gz);

    switch (bestTile.station) {
      case 'storageSmall': {
        p.openChestKey = p.openChestKey === key ? null : key;
        if (p.openChestKey) {
          this.emitEvent({ kind: 'chestOpen', x: wc.x, z: wc.z, playerId: p.id });
        }
        break;
      }
      case 'net': {
        const remaining: ResourceKind[] = [];
        let collectedCount = 0;
        for (const kind of bestTile.stationLoot) {
          const items = this.debrisToItems(kind);
          if (!canFitAllItems(p.inventory, items)) {
            remaining.push(kind);
            continue;
          }
          for (const [id, qty] of items) insertIntoSlots(p.inventory, id, qty);
          collectedCount += 1;
        }
        bestTile.stationLoot = remaining;
        bestTile.stationCount = remaining.length;
        bestTile.stationState = remaining.length >= ECONOMY_CONFIG.NET_CAPACITY ? 'ready' : 'idle';
        if (collectedCount > 0) {
          this.emitEvent({
            kind: 'netCollect',
            x: wc.x,
            z: wc.z,
            text: `收网 ×${collectedCount}`,
            color: '#a8d48c',
            playerId: p.id,
          });
        } else if (remaining.length > 0) {
          this.emitInvFull(p);
        }
        break;
      }
      case 'grill': {
        if (bestTile.stationState === 'ready') {
          bestTile.stationState = 'idle';
          bestTile.stationProgress = 0;
          bestTile.stationTimer = 0;
          bestTile.stationFuelType = null;
          p.hunger = Math.min(
            SURVIVAL_CONFIG.PLAYER_MAX_HUNGER,
            p.hunger + SURVIVAL_CONFIG.COOKED_MEAT_HUNGER
          );
          p.hp = Math.min(SURVIVAL_CONFIG.PLAYER_MAX_HP, p.hp + SURVIVAL_CONFIG.COOKED_MEAT_HP);
          p.eatFlash = 0.6;
          this.emitEvent({
            kind: 'eat',
            x: wc.x,
            z: wc.z,
            text: `+${SURVIVAL_CONFIG.COOKED_MEAT_HUNGER} 饱食`,
            color: '#e6b15c',
            playerId: p.id,
          });
        } else if (bestTile.stationState === 'idle') {
          if (countItemInSlots(p.inventory, 'rawMeat') < 1) {
            this.emitDenied(p, '缺少生肉!', wc.x, wc.z);
            return;
          }
          const fuel = findAvailableFuel(p.inventory);
          if (!fuel) {
            this.emitDenied(p, `缺少燃料 (${formatFuelOptionsText()})!`, wc.x, wc.z);
            return;
          }
          consumeFromSlots(p.inventory, { rawMeat: 1, [fuel.type]: fuel.qty });
          bestTile.stationFuelType = fuel.type;
          bestTile.stationState = 'working';
          bestTile.stationProgress = 0;
          bestTile.stationTimer = 0;
          this.emitEvent({
            kind: 'cookStart',
            x: wc.x,
            z: wc.z,
            text: `生火烤肉 (-${fuel.qty}${ITEMS[fuel.type].shortName})`,
            color: '#e08f4c',
            playerId: p.id,
          });
        }
        break;
      }
      case 'grillAdv': {
        if (bestTile.stationState === 'ready') {
          p.hunger = Math.min(
            SURVIVAL_CONFIG.PLAYER_MAX_HUNGER,
            p.hunger + SURVIVAL_CONFIG.COOKED_MEAT_ADV_HUNGER
          );
          p.hp = Math.min(SURVIVAL_CONFIG.PLAYER_MAX_HP, p.hp + SURVIVAL_CONFIG.COOKED_MEAT_ADV_HP);
          p.eatFlash = 0.65;
          bestTile.stationCount = Math.max(0, bestTile.stationCount - 1);
          if (bestTile.stationCount <= 0) {
            bestTile.stationState = 'idle';
            bestTile.stationProgress = 0;
            bestTile.stationTimer = 0;
            bestTile.stationFuelType = null;
          }
          this.emitEvent({
            kind: 'eat',
            x: wc.x,
            z: wc.z,
            text: `+${SURVIVAL_CONFIG.COOKED_MEAT_ADV_HUNGER} 饱食`,
            color: '#f0c46c',
            playerId: p.id,
          });
        } else if (bestTile.stationCount < SURVIVAL_CONFIG.GRILL_ADV_CAPACITY) {
          if (countItemInSlots(p.inventory, 'rawMeat') < 1) return;
          if (bestTile.stationState === 'idle') {
            const fuel = this.consumeFuelForStation(p);
            if (!fuel) return;
            bestTile.stationFuelType = fuel;
          }
          consumeFromSlots(p.inventory, { rawMeat: 1 });
          bestTile.stationCount += 1;
          if (bestTile.stationState === 'idle') {
            bestTile.stationState = 'working';
            bestTile.stationProgress = 0;
            bestTile.stationTimer = 0;
          }
          this.emitEvent({
            kind: 'cookStart',
            x: wc.x,
            z: wc.z,
            text: `加肉烤制 (${bestTile.stationCount}/2)`,
            color: '#e08f4c',
            playerId: p.id,
          });
        }
        break;
      }
      case 'purifier':
      case 'purifierAdv': {
        const isAdv = bestTile.station === 'purifierAdv';
        if (bestTile.stationState === 'ready') {
          bestTile.stationState = 'idle';
          bestTile.stationProgress = 0;
          bestTile.stationTimer = 0;
          bestTile.stationFuelType = null;
          const thGain = isAdv ? SURVIVAL_CONFIG.WATER_ADV_THIRST : SURVIVAL_CONFIG.WATER_THIRST;
          const hpGain = isAdv ? SURVIVAL_CONFIG.WATER_ADV_HP : SURVIVAL_CONFIG.WATER_HP;
          p.thirst = Math.min(SURVIVAL_CONFIG.PLAYER_MAX_THIRST, p.thirst + thGain);
          p.hp = Math.min(SURVIVAL_CONFIG.PLAYER_MAX_HP, p.hp + hpGain);
          p.drinkFlash = 0.6;
          this.emitEvent({
            kind: 'drink',
            x: wc.x,
            z: wc.z,
            text: `+${thGain} 水分`,
            color: '#82c5db',
            playerId: p.id,
          });
        } else if (bestTile.stationState === 'idle') {
          const fuel = this.consumeFuelForStation(p);
          if (!fuel) {
            this.emitDenied(p, `缺少燃料 (${formatFuelOptionsText()})!`, wc.x, wc.z);
            return;
          }
          bestTile.stationFuelType = fuel;
          bestTile.stationState = 'working';
          bestTile.stationProgress = 0;
          bestTile.stationTimer = 0;
          this.emitEvent({
            kind: 'purifyStart',
            x: wc.x,
            z: wc.z,
            text: `生火蒸馏 (-${fuel === 'wood' ? '1木' : '2叶'})`,
            color: '#7dbad1',
            playerId: p.id,
          });
        }
        break;
      }
      case 'smelter': {
        if (bestTile.stationState === 'ready') {
          const rec = bestTile.stationRecipe
            ? SMELTER_RECIPES[bestTile.stationRecipe]
            : SMELTER_RECIPES.metalIngot;
          if (!canFitInSlots(p.inventory, rec.outputKey, 1)) {
            this.emitInvFull(p);
            return;
          }
          insertIntoSlots(p.inventory, rec.outputKey, 1);
          bestTile.stationState = 'idle';
          bestTile.stationProgress = 0;
          bestTile.stationTimer = 0;
          this.emitEvent({
            kind: 'pickup',
            x: wc.x,
            z: wc.z,
            text: `+1 ${rec.name}`,
            color: '#e6deca',
            playerId: p.id,
          });
        } else if (bestTile.stationState === 'idle') {
          this.tryStartSmelter(p, bestTile, bestTile.stationRecipe ?? undefined);
        }
        break;
      }
    }
  }

  private trySpearAttack(
    p: InternalPlayer,
    spearId: 'spearWood' | 'spearMetal',
    slotIdx: number
  ): void {
    const spStats = SPEAR_STATS[spearId];
    if (p.spearCooldown > 0) return;
    p.spearCooldown = spStats.cooldown;
    p.spearSwing = 0.24;

    const s = this.shark;
    if (s.phase === 'dead') return;

    const fwdX = Math.cos(p.aimAngle);
    const fwdZ = Math.sin(p.aimAngle);
    const rx = s.x - p.x;
    const rz = s.z - p.z;
    const along = rx * fwdX + rz * fwdZ;
    const perp = Math.abs(rx * -fwdZ + rz * fwdX);

    const hitRadiusBonus =
      s.phase === 'biting' || s.phase === 'windup' || s.phase === 'approaching' ? 1.15 : 0.75;
    if (
      along >= -0.4 &&
      along <= spStats.range + hitRadiusBonus &&
      perp <= SPEAR_ARC_HALF_WIDTH + 0.65
    ) {
      s.hp -= spStats.damage;
      s.hitFlash = SHARK_CONFIG.HIT_FLASH_TIME;
      s.staggerHits += 1;
      p.sharkHits += 1;

      // Deduct durability ONLY on valid hit!
      this.damageToolInSlot(p, slotIdx, 1);

      if (s.hp <= 0) {
        s.phase = 'dead';
        s.deadY = 0;
        s.targetTileKey = null;
        s.targetPlayerId = null;
        s.phaseTimer = randRange(SHARK_CONFIG.RESPAWN_MIN, SHARK_CONFIG.RESPAWN_MAX);
        this.stats.sharksKilled += 1;

        const drops = 3 + (Math.random() < 0.5 ? 1 : 0);
        for (let i = 0; i < drops; i++) {
          const ang = (i / drops) * Math.PI * 2 + Math.random() * 0.4;
          const distToOrigin = Math.hypot(s.x, s.z) || 1;
          const mx = s.x + (-s.x / distToOrigin) * 0.8 + Math.cos(ang) * 0.6;
          const mz = s.z + (-s.z / distToOrigin) * 0.8 + Math.sin(ang) * 0.6;
          const meat = this.spawnDebrisAt('sharkMeat', mx, mz);
          meat.vz = 0.22 + Math.random() * 0.22;
        }

        this.emitEvent({
          kind: 'sharkKill',
          x: s.x,
          z: s.z,
          text: `击杀鲨鱼! +${drops}鲨鱼肉`,
          color: '#e8c476',
          playerId: p.id,
        });
      } else {
        this.emitEvent({
          kind: 'sharkHit',
          x: s.x,
          z: s.z,
          text: `-${spStats.damage}`,
          color: spearId === 'spearMetal' ? '#f0cf7d' : '#f2ece1',
          playerId: p.id,
        });
        // Strong knockback recoil when interrupting windup or biting!
        if ((s.phase === 'biting' || s.phase === 'windup') && s.staggerHits >= spStats.staggerHits) {
          s.staggerHits = 0;
          s.phase = 'recoil';
          s.phaseTimer = SHARK_CONFIG.RECOIL_TIME;
          s.biteAnim = 0;
          s.windupProgress = 0;
        }
      }
    }
  }

  private updateSharkLobby(dt: number): void {
    const s = this.shark;
    s.orbitRadius = 6.2;
    s.orbitAngle += dt * 0.42 * s.orbitDir;
    const targetX = Math.cos(s.orbitAngle) * s.orbitRadius;
    const targetZ = Math.sin(s.orbitAngle) * s.orbitRadius;
    s.angle = Math.atan2(targetZ - s.z, targetX - s.x);
    s.x = targetX;
    s.z = targetZ;
  }

  private updateShark(dt: number): void {
    const s = this.shark;
    if (s.hitFlash > 0) s.hitFlash = Math.max(0, s.hitFlash - dt);
    if (s.biteAnim > 0) s.biteAnim = Math.max(0, s.biteAnim - dt * 2.8);

    if (s.phase === 'dead') {
      s.deadY = Math.max(-1.6, s.deadY - dt * 0.7);
      s.phaseTimer -= dt;
      if (s.phaseTimer <= 0) {
        const outerR = this.getRaftOuterRadius() + 3.2;
        const maxHp = SHARK_CONFIG.getMaxHp(this.players.size);
        s.phase = 'circling';
        s.hp = maxHp;
        s.maxHp = maxHp;
        s.deadY = 0;
        s.staggerHits = 0;
        s.windupProgress = 0;
        s.orbitAngle = Math.random() * Math.PI * 2;
        s.orbitDir = Math.random() < 0.5 ? 1 : -1;
        s.orbitRadius = outerR;
        s.x = Math.cos(s.orbitAngle) * outerR;
        s.z = Math.sin(s.orbitAngle) * outerR;
        s.phaseTimer = randRange(SHARK_CONFIG.CIRCLE_DURATION_MIN, SHARK_CONFIG.CIRCLE_DURATION_MAX);
      }
      return;
    }

    for (const p of this.players.values()) {
      if (p.inWater && !p.downed && p.sharkPlayerBiteCd <= 0) {
        if (Math.hypot(p.x - s.x, p.z - s.z) < 1.55) {
          p.hp = Math.max(0, p.hp - SHARK_CONFIG.PLAYER_BITE_DAMAGE);
          p.hitFlash = 0.25;
          p.sharkPlayerBiteCd = 1.9;
          s.biteAnim = 1;
          this.emitEvent({
            kind: 'playerHurt',
            x: p.x,
            z: p.z,
            text: `-${SHARK_CONFIG.PLAYER_BITE_DAMAGE}`,
            color: '#d9574a',
            playerId: p.id,
          });
        }
      }
    }

    if (s.phase === 'circling') {
      s.windupProgress = 0;
      const targetR = this.getRaftOuterRadius() + 2.55;
      s.orbitRadius += (targetR - s.orbitRadius) * dt * 1.5;
      const wobble = Math.sin(this.time * 1.4) * 0.45;
      s.orbitAngle += (2.5 / Math.max(3, s.orbitRadius)) * dt * s.orbitDir;
      const nx = Math.cos(s.orbitAngle) * (s.orbitRadius + wobble);
      const nz = Math.sin(s.orbitAngle) * (s.orbitRadius + wobble);
      s.angle = Math.atan2(nz - s.z, nx - s.x);
      s.x = nx;
      s.z = nz;

      s.phaseTimer -= dt;
      if (s.phaseTimer <= 0 && this.tiles.size > 0) {
        const exposed = this.getExposedEdgeTiles();
        const chosen = exposed[Math.floor(Math.random() * exposed.length)];
        s.targetTileKey = tileKey(chosen.gx, chosen.gz);
        s.phase = 'approaching';
        s.staggerHits = 0;
      }
      return;
    }

    const targetTile = s.targetTileKey ? this.tiles.get(s.targetTileKey) : undefined;
    if (!targetTile) {
      s.phase = 'circling';
      s.targetTileKey = null;
      s.windupProgress = 0;
      s.phaseTimer = 10 + Math.random() * 6;
      return;
    }

    const wc = tileToWorld(targetTile.gx, targetTile.gz);
    const dirLen = Math.hypot(wc.x, wc.z) || 1;
    let outX = wc.x / dirLen;
    let outZ = wc.z / dirLen;
    const dirs: Array<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    let bestDot = -2;
    for (const [dx, dz] of dirs) {
      if (this.tiles.has(tileKey(targetTile.gx + dx, targetTile.gz + dz))) continue;
      const dot = dx * outX + dz * outZ;
      if (dot > bestDot) {
        bestDot = dot;
        outX = dx;
        outZ = dz;
      }
    }
    const biteX = wc.x + outX * (TILE_SIZE * 0.56);
    const biteZ = wc.z + outZ * (TILE_SIZE * 0.56);

    if (s.phase === 'approaching') {
      const dx = biteX - s.x;
      const dz = biteZ - s.z;
      const d = Math.hypot(dx, dz);
      s.angle = Math.atan2(dz, dx);
      if (d <= SHARK_CONFIG.APPROACH_SPEED * dt + 0.25) {
        s.x = biteX + outX * 0.4;
        s.z = biteZ + outZ * 0.4;
        s.phase = 'windup';
        s.phaseTimer = SHARK_CONFIG.WINDUP_DURATION;
        s.windupProgress = 0;
        targetTile.shakeTimer = SHARK_CONFIG.WINDUP_DURATION;
        this.emitEvent({
          kind: 'windup',
          x: biteX,
          z: biteZ,
          text: '鲨鱼扑咬前摇!',
          color: '#e8a84e',
        });
      } else {
        s.x += (dx / d) * SHARK_CONFIG.APPROACH_SPEED * dt;
        s.z += (dz / d) * SHARK_CONFIG.APPROACH_SPEED * dt;
      }
      return;
    }

    if (s.phase === 'windup') {
      s.phaseTimer -= dt;
      s.windupProgress = Math.max(0, Math.min(1, 1 - s.phaseTimer / SHARK_CONFIG.WINDUP_DURATION));
      s.angle = Math.atan2(wc.z - s.z, wc.x - s.x);
      // Slight tense pull-back before chomping
      s.x = biteX + outX * (0.45 * (1 - s.windupProgress * 0.5));
      s.z = biteZ + outZ * (0.45 * (1 - s.windupProgress * 0.5));
      targetTile.shakeTimer = Math.max(targetTile.shakeTimer, 0.2);

      if (s.phaseTimer <= 0) {
        s.phase = 'biting';
        s.biteTimer = 0.05;
        s.windupProgress = 1;
      }
      return;
    }

    if (s.phase === 'recoil') {
      s.phaseTimer -= dt;
      s.x += outX * SHARK_CONFIG.RECOIL_SPEED * dt;
      s.z += outZ * SHARK_CONFIG.RECOIL_SPEED * dt;
      if (s.phaseTimer <= 0) {
        s.phase = 'approaching';
      }
      return;
    }

    if (s.phase === 'biting') {
      s.x = biteX;
      s.z = biteZ;
      s.angle = Math.atan2(wc.z - s.z, wc.x - s.x);
      s.biteTimer -= dt;
      if (s.biteTimer <= 0) {
        s.biteTimer = SHARK_CONFIG.BITE_INTERVAL;
        s.biteAnim = 1.0;
        targetTile.hp -= SHARK_CONFIG.BITE_DAMAGE;
        targetTile.hitFlash = 0.28;
        targetTile.shakeTimer = 0.4;
        this.emitEvent({
          kind: 'bite',
          x: biteX,
          z: biteZ,
          text: `-${SHARK_CONFIG.BITE_DAMAGE}`,
          color: '#d96357',
        });

        if (targetTile.hp <= 0) {
          this.tiles.delete(s.targetTileKey!);
          this.emitEvent({
            kind: 'break',
            x: wc.x,
            z: wc.z,
            text: '木板被咬碎!',
            color: '#c94c40',
          });
          s.targetTileKey = null;
          s.phase = 'circling';
          s.phaseTimer = 10 + Math.random() * 6;
          s.orbitAngle = Math.atan2(s.z, s.x);
        }
      }
    }
  }

  private checkGameOver(): void {
    if (this.tiles.size === 0) {
      this.phase = 'gameover';
      this.gameoverReason = '木筏被鲨鱼啃碎，沉入深海了！';
      return;
    }
    if (this.players.size > 0) {
      let anyAlive = false;
      for (const p of this.players.values()) {
        if (!p.downed) {
          anyAlive = true;
          break;
        }
      }
      if (!anyAlive) {
        this.phase = 'gameover';
        this.gameoverReason = '全体幸存者筋疲力尽，倒在木筏上了！';
      }
    }
  }

  snapshot(): GameSnapshot {
    const players: PlayerState[] = [];
    for (const p of this.players.values()) {
      players.push({
        id: p.id,
        name: p.name,
        charIndex: p.charIndex,
        connected: p.connected,
        x: p.x,
        z: p.z,
        vx: p.vx,
        vz: p.vz,
        aimAngle: p.aimAngle,
        facingX: p.facingX,
        inWater: p.inWater,
        hp: p.hp,
        hunger: p.hunger,
        thirst: p.thirst,
        downed: p.downed,
        reviveProgress: p.reviveProgress,
        inventory: p.inventory.map((s) => (s ? { ...s } : null)),
        selectedHotbar: p.selectedHotbar,
        buildMode: p.buildMode,
        openChestKey: p.openChestKey,
        hitFlash: p.hitFlash,
        spearSwing: p.spearSwing,
        spearCooldown: p.spearCooldown,
        caughtCount: p.caughtCount,
        sharkHits: p.sharkHits,
        hook: {
          ...p.hook,
          snaggedIds: [...p.hook.snaggedIds],
        },
        walkPhase: p.walkPhase,
        eatFlash: p.eatFlash,
        drinkFlash: p.drinkFlash,
      });
    }

    return {
      roomCode: this.roomCode,
      phase: this.phase,
      time: this.time,
      elapsed: this.elapsed,
      tick: this.tick,
      researched: Array.from(this.researched),
      tiles: Array.from(this.tiles.values()).map((t) => ({
        ...t,
        stationLoot: [...t.stationLoot],
        chestSlots: t.chestSlots.map((s) => (s ? { ...s } : null)),
      })),
      debris: this.debris.map((d) => ({ ...d })),
      players,
      shark: { ...this.shark },
      events: this.events,
      stats: { ...this.stats },
      gameoverReason: this.gameoverReason,
    };
  }
}
