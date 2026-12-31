import {
  BLUEPRINT_REQUIREMENTS,
  BUILD_COSTS,
  BUILD_SUB_CATEGORIES,
  CHARACTER_NAMES,
  CONTAINER_CONFIG,
  COSTS,
  CRAFT_RECIPES,
  CRAFT_SUB_CATEGORIES,
  DEMOLISH_CONFIG,
  DIFFICULTY_CONFIGS,
  ECONOMY_CONFIG,
  ITEMS,
  RESEARCH_ITEMS,
  RESEARCH_SUB_CATEGORIES,
  SMELTER_RECIPES,
  SMELTER_RECIPE_ORDER,
  STATION_META,
  SURVIVAL_CONFIG,
  canAffordSlots,
  computeCostDeficits,
  computeDemolishRefund,
  countItemInSlots,
  findAvailableFuel,
  formatCostCompact,
  formatDeficitsShort,
  formatFuelOptionsText,
  formatRefundText,
  isBlueprintUnlocked,
  oceanWorldToLocal,
  tileToWorld,
  worldToTile,
  type BuildSubCategory,
  type CraftSubCategory,
  type ResearchSubCategory,
} from '../../shared/constants';
import type { ActiveTransientHintInfo } from '../../shared/diagnostics/invariants';
import {
  addCraftQueueEntry,
  computeCraftQueuePlan,
  formatCraftQueueSummary,
  parseCraftQueue,
  removeCraftQueueEntry,
  resolveCraftDependency,
  setCraftQueueQty,
  type CraftQueueEntry,
  type CraftQueueRequirement,
} from '../../shared/systems/craftQueue';
import { buildFacingLabel, buildRotationQuarter } from '../../shared/systems/blueprints';
import { getEdgeWallEntries, getWallSegmentCenter } from '../../shared/systems/walls';
import type {
  BuildMode,
  ContainerRef,
  ContainerSlot,
  CraftRecipeId,
  EquipSlot,
  GameSnapshot,
  ItemId,
  PlayerState,
  ResearchMaterial,
  ResourceCost,
  RoomPublicSummary,
  SmelterRecipeId,
  StationKind,
} from '../../shared/types';
import {
  HOTBAR_ACTION_IDS,
  KEY_ACTIONS,
  KEY_ACTION_GROUP_LABELS,
  KEY_ACTION_MAP,
  formatKeyLabel,
  isModifierOnlyKey,
  keybindings,
  normalizeKeyToken,
  type KeyActionGroup,
  type KeyActionId,
} from '../../shared/keybindings';
import { PALETTE } from '../palette';
import { sound } from '../sound';
import { getItemIconCanvas, renderStationBuffer, type IconKind, type SpriteLibrary } from '../sprites';
import { createProceduralIcon, type ProceduralIconName } from './proceduralIcons';
import {
  CODEX_SUB_CATEGORIES,
  GUIDE_SUB_CATEGORIES,
  renderCodexEntries,
  renderGuideEntries,
  type CodexCategory,
} from './codexGuide';

function cloneCanvas(src: HTMLCanvasElement | undefined, className = 'pixel-icon'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  if (!src) {
    c.width = 24;
    c.height = 24;
    c.className = className;
    return c;
  }
  c.width = src.width;
  c.height = src.height;
  c.className = className;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0);
  return c;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function itemToIcon(itemId: ItemId): IconKind {
  if (itemId === 'hookPlastic' || itemId === 'hookScrap') return 'hook';
  if (itemId === 'spearWood' || itemId === 'spearMetal') return 'spear';
  return itemId as IconKind;
}

export interface UIActions {
  onJoinOrStart: (roomCode: string, name: string, charIndex: number) => void;
  onProfileChange: (name: string, charIndex: number) => void;
  onSelectHotbar: (slotIndex: number) => void;
  onCraft: (recipeId: CraftRecipeId) => void;
  onResearch: (item: ResearchMaterial) => void;
  onSelectSmelterRecipe: (gx: number, gz: number, recipeId: SmelterRecipeId) => void;
  onPickBuildMode: (mode: BuildMode) => void;
  onCancelBuildMode: () => void;
  onRotateBuild?: () => void;
  onInvMove: (from: ContainerRef, fromIdx: number, to: ContainerRef, toIdx: number) => void;
  onInvSplit: (from: ContainerRef, fromIdx: number) => void;
  onInvQuickTransfer: (from: ContainerRef, fromIdx: number) => void;
  onInvDrop?: (slotIndex: number, qty: number | 'all') => void;
  onEquipItem: (slotIndex: number) => void;
  onUnequipItem: (equipSlot: EquipSlot) => void;
  onCloseChest: () => void;
  onGiveUpRevive: () => void;
  onOpenFullBuildDrawer: () => void;
  onToggleNotebook: () => void;
  onOpenServerBrowser: () => void;
  onOpenPauseMenu: () => void;
  onOpenAnnouncements: () => void;
  onOpenFriends?: () => void;
  onOpenSettings: () => void;
  onRestart: () => void;
  onCopyInvite: (roomCode: string) => void;
}

type HandbookTab = 'craft' | 'build' | 'research' | 'codex' | 'guide';

const DEFAULT_NAMES = ['湿袜子', '灯塔工', '木筏匠', '铁钩手', '咸鱼王', '小海鸥', '断桨客'];

const CRAFT_QUEUE_STORAGE_KEY = 'raft2d.craftQueue.v1';

const BUILDABLE_LIST: ReadonlyArray<BuildMode> = [
  'tile',
  'demolish',
  'storageSmall',
  'grill',
  'purifier',
  'researchTable',
  'net',
  'smelter',
  'grillAdv',
  'purifierAdv',
];

export class GameUI {
  private root: HTMLDivElement;
  private sprites: SpriteLibrary;
  private actions: UIActions;

  private selectedChar = Math.floor(Math.random() * 4);
  private currentRoom = '';
  private currentName = DEFAULT_NAMES[Math.floor(Math.random() * DEFAULT_NAMES.length)];
  private currentRoomInfo: RoomPublicSummary | null = null;
  private lobbyRoomMetaEl!: HTMLDivElement;
  private lobbyBackBrowserBtn!: HTMLButtonElement;
  private hudMenuMiniBtn!: HTMLButtonElement;

  private inventoryOpen = false;
  private handbookOpen = false;
  private handbookTab: HandbookTab = 'craft';
  // Session-persisted handbook filter state per top-level tab
  private hbSubCat: Record<HandbookTab, string> = { craft: 'all', build: 'all', research: 'all', codex: 'all', guide: 'all' };
  private hbOnlyCraftable: Record<HandbookTab, boolean> = { craft: false, build: false, research: false, codex: false, guide: false };
  private hbSearchQuery: Record<HandbookTab, string> = { craft: '', build: '', research: '', codex: '', guide: '' };
  private craftQueue: CraftQueueEntry[] = [];
  private hbHighlightKey: string | null = null;
  private hbStationThumbCache = new Map<StationKind, HTMLCanvasElement>();
  private settingsOpen = false;
  private helpOpen = false;
  private capturingAction: KeyActionId | null = null;
  private pendingConflict: {
    action: KeyActionId;
    conflictAction: KeyActionId;
    key: string;
  } | null = null;
  private unsubscribeKeys: (() => void) | null = null;

  // Drag / click-to-move state
  private dragSource: { ref: ContainerRef; index: number } | null = null;
  private pickedSource: { ref: ContainerRef; index: number } | null = null;
  private slotMenuEl: HTMLDivElement | null = null;

  private lastHotbarHash = '';
  private lastInvHash = '';
  private lastHandbookHash = '';
  private lastSmelterBarHash = '';
  private lastTopStatsHash = '';
  private lastLobbyHash = '';
  private lastGameoverHash = '';
  private lastContextText = '';
  private lastContextVisible = false;
  private lastCanResearch = false;
  private lastVitalVals: Record<'hunger' | 'thirst' | 'hp', number> = {
    hunger: -1,
    thirst: -1,
    hp: -1,
  };
  private lastVitalBonus: Record<'hunger' | 'thirst' | 'hp', number> = {
    hunger: -1,
    thirst: -1,
    hp: -1,
  };
  private lastVitalLow: Record<'hunger' | 'thirst' | 'hp', boolean> = {
    hunger: false,
    thirst: false,
    hp: false,
  };

  // Lobby elements
  private lobbyOverlay!: HTMLDivElement;
  private nameInput!: HTMLInputElement;
  private roomInput!: HTMLInputElement;
  private charGridEl!: HTMLDivElement;
  private charCards: HTMLButtonElement[] = [];
  private lastUnlockedCharsHash = '';
  private lobbyStatus!: HTMLDivElement;
  private lobbyError!: HTMLDivElement;
  private lobbyStartBtn!: HTMLButtonElement;
  private lobbyCopyBtn!: HTMLButtonElement;
  private lobbyCrew!: HTMLDivElement;

  // Game HUD elements (TOP RESOURCE BAR COMPLETELY REMOVED!)
  private hudWrap!: HTMLDivElement;
  private roomBadge!: HTMLSpanElement;
  private playerCountBadge!: HTMLSpanElement;
  private copyMiniBtn!: HTMLButtonElement;
  private timerBadge!: HTMLSpanElement;
  private tileBadge!: HTMLSpanElement;
  private sharkBadge!: HTMLSpanElement;
  private fpsBadge!: HTMLSpanElement;
  private pingBadge!: HTMLSpanElement;
  private lastFpsText = '';
  private lastPingText = '';
  private netMetricsVisible = true;
  private vitalRows!: Record<
    'hunger' | 'thirst' | 'hp',
    { row: HTMLDivElement; fill: HTMLDivElement; bonusFill: HTMLDivElement; num: HTMLDivElement }
  >;
  private buildModePill!: HTMLDivElement;
  private toastEl!: HTMLDivElement;
  private toastHideTimer: number | null = null;
  private toastActiveText = '';
  private toastShownAtMs = 0;
  private downedBarEl!: HTMLDivElement;
  private lastDownedHash = '';
  private contextPill!: HTMLDivElement;
  private smelterQuickBar!: HTMLDivElement;
  private hotbarGrid!: HTMLDivElement;
  private invBtn!: HTMLButtonElement;
  private handbookBtn!: HTMLButtonElement;
  private handbookDot!: HTMLSpanElement;
  private quickTileBtn!: HTMLButtonElement;
  private quickDemolishBtn!: HTMLButtonElement;
  private settingsBtn!: HTMLButtonElement;
  private helpBtn!: HTMLButtonElement;
  private topBookBtn!: HTMLButtonElement;
  private topNoteBtn!: HTMLButtonElement;
  private topAnnBtn!: HTMLButtonElement;
  private topAnnDot!: HTMLSpanElement;
  private topFriendsBtn!: HTMLButtonElement;
  private topFriendsDot!: HTMLSpanElement;
  private helpPopover!: HTMLDivElement;
  private helpBody!: HTMLDivElement;
  private invCloseBtn!: HTMLButtonElement;
  private hbCloseBtn!: HTMLButtonElement;
  private settingsCloseBtn!: HTMLButtonElement;
  private lastBuildBarHash = '';

  // Keybinding Settings Modal
  private settingsOverlay!: HTMLDivElement;
  private settingsBody!: HTMLDivElement;
  private conflictBanner!: HTMLDivElement;

  // Inventory, Equipment & Dual-pane Chest Modal
  private invOverlay!: HTMLDivElement;
  private invCard!: HTMLDivElement;
  private invTitle!: HTMLDivElement;
  private invPanes!: HTMLDivElement;
  private invPlayerPane!: HTMLDivElement;
  private invBpLabel!: HTMLDivElement;
  private invEquipPane!: HTMLDivElement;
  private invEquipGrid!: HTMLDivElement;
  private invChestPane!: HTMLDivElement;
  private invChestLabel!: HTMLDivElement;
  private invBackpackGrid!: HTMLDivElement;
  private invHotbarGrid!: HTMLDivElement;
  private invChestGrid!: HTMLDivElement;

  // Handbook (Craft / Build / Research) Modal
  private handbookOverlay!: HTMLDivElement;
  private handbookBody!: HTMLDivElement;
  private hbSubCatRow!: HTMLDivElement;
  private hbSearchInput!: HTMLInputElement;
  private hbSearchClearBtn!: HTMLButtonElement;
  private hbOnlyCraftableInput!: HTMLInputElement;
  private hbOnlyCraftableLabel!: HTMLLabelElement;
  private hbTabBtns = new Map<HandbookTab, HTMLButtonElement>();
  private lastHbToolbarTab: HandbookTab | '' = '';

  // Gameover elements
  private gameoverOverlay!: HTMLDivElement;
  private gameoverReasonEl!: HTMLDivElement;
  private goStatsEl!: HTMLDivElement;
  private goCrewEl!: HTMLDivElement;

  private toastTimeout: number | null = null;

  constructor(root: HTMLDivElement, sprites: SpriteLibrary, actions: UIActions, initialRoom: string) {
    this.root = root;
    this.sprites = sprites;
    this.actions = actions;
    this.currentRoom = initialRoom;
    try {
      this.craftQueue = parseCraftQueue(window.localStorage?.getItem(CRAFT_QUEUE_STORAGE_KEY));
    } catch {
      this.craftQueue = [];
    }
    this.buildDom();
    this.refreshKeyLabels();
    this.unsubscribeKeys = keybindings.subscribe(() => {
      this.refreshKeyLabels();
      this.lastHotbarHash = '';
      this.lastInvHash = '';
      this.lastBuildBarHash = '';
      this.lastContextText = '';
      if (this.settingsOpen) this.renderSettingsBody();
      if (this.helpOpen) this.renderHelpPopover();
    });
  }

  dispose(): void {
    this.unsubscribeKeys?.();
    this.unsubscribeKeys = null;
    if (this.toastHideTimer !== null) window.clearTimeout(this.toastHideTimer);
    if (this.toastTimeout !== null) window.clearTimeout(this.toastTimeout);
  }

  getProfile(): { name: string; charIndex: number; roomCode: string } {
    return {
      name: this.nameInput.value.trim() || this.currentName,
      charIndex: this.selectedChar,
      roomCode: (
        this.roomInput.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || this.currentRoom
      ).slice(0, 6),
    };
  }

  setProfile(name: string, charIndex: number): void {
    this.currentName = name;
    this.selectedChar = charIndex;
    if (this.nameInput.value !== name) {
      this.nameInput.value = name;
    }
    this.charCards.forEach((c) => c.classList.toggle('selected', Number(c.dataset.charIndex) === charIndex));
  }

  setRoomCode(code: string): void {
    this.currentRoom = code;
    if (this.roomInput.value !== code) {
      this.roomInput.value = code;
    }
  }

  setRoomInfo(info: RoomPublicSummary | null): void {
    this.currentRoomInfo = info;
    if (info?.roomId) {
      this.setRoomCode(info.roomId);
    }
    this.lastTopStatsHash = '';
    this.lastLobbyHash = '';
    this.updateLobbyRoomMeta();
  }

  setLobbyHidden(hidden: boolean): void {
    this.lobbyOverlay.classList.toggle('hidden', hidden);
    if (hidden) {
      this.lobbyError.style.display = 'none';
    }
  }

  setHudHidden(hidden: boolean): void {
    this.hudWrap.classList.toggle('hidden', hidden);
  }

  private updateLobbyRoomMeta(): void {
    if (!this.lobbyRoomMetaEl) return;
    const info = this.currentRoomInfo;
    if (!info) {
      this.lobbyRoomMetaEl.classList.add('hidden');
      this.lobbyRoomMetaEl.textContent = '';
      return;
    }
    const lockTxt = info.hasPassword ? '加密房' : '公开房';
    const diffTxt = DIFFICULTY_CONFIGS[info.difficulty]?.label ?? info.difficulty;
    const descPart = info.description ? ` · ${info.description}` : '';
    this.lobbyRoomMetaEl.textContent = `${info.title}（${lockTxt} · ${info.currentPlayers}/${info.maxPlayers}人 · ${diffTxt}）${descPart}`;
    this.lobbyRoomMetaEl.title = `房间标题：${info.title}\n房间号：${info.roomId}\n描述：${info.description || '无'}\n加密状态：${lockTxt}`;
    this.lobbyRoomMetaEl.classList.remove('hidden');
  }

  isCapturingKey(): boolean {
    return this.settingsOpen && this.capturingAction !== null;
  }

  handleKeyCapture(e: KeyboardEvent): boolean {
    if (!this.settingsOpen || !this.capturingAction) return false;
    e.preventDefault();
    e.stopPropagation();

    const token = normalizeKeyToken(e.key);
    if (token === 'escape') {
      this.capturingAction = null;
      this.renderSettingsBody();
      return true;
    }
    if (isModifierOnlyKey(token)) return true;

    const action = this.capturingAction;
    const res = keybindings.setBinding(action, token, 'reject');
    if (res.ok) {
      this.capturingAction = null;
      this.pendingConflict = null;
      this.showToast(`已将「${KEY_ACTION_MAP[action].label}」设为 ${formatKeyLabel(token)}`, 'info');
    } else {
      this.capturingAction = null;
      this.pendingConflict = {
        action,
        conflictAction: res.conflictAction,
        key: res.key,
      };
      sound.playReject();
    }
    this.renderSettingsBody();
    return true;
  }

  isModalOpen(snapshot: GameSnapshot | null, localPlayerId: string | null): boolean {
    const me = snapshot?.players.find((p) => p.id === localPlayerId);
    return (
      this.inventoryOpen ||
      this.handbookOpen ||
      this.settingsOpen ||
      Boolean(me?.openChestKey)
    );
  }

  isHelpOpen(): boolean {
    return this.helpOpen;
  }

  toggleInventory(): void {
    this.closeSlotMenu();
    this.handbookOpen = false;
    this.settingsOpen = false;
    this.helpOpen = false;
    this.capturingAction = null;
    this.pendingConflict = null;
    this.handbookOverlay.classList.add('hidden');
    this.settingsOverlay.classList.add('hidden');
    this.helpPopover.classList.add('hidden');
    this.inventoryOpen = !this.inventoryOpen;
    this.pickedSource = null;
    this.lastInvHash = '';
    if (!this.inventoryOpen) this.actions.onCloseChest();
  }

  toggleHandbook(): void {
    this.inventoryOpen = false;
    this.settingsOpen = false;
    this.helpOpen = false;
    this.capturingAction = null;
    this.pendingConflict = null;
    this.pickedSource = null;
    this.actions.onCloseChest();
    this.handbookOpen = !this.handbookOpen;
    this.lastHandbookHash = '';
    this.settingsOverlay.classList.add('hidden');
    this.helpPopover.classList.add('hidden');
    this.handbookOverlay.classList.toggle('hidden', !this.handbookOpen);
  }

  openHandbook(tab: HandbookTab): void {
    this.inventoryOpen = false;
    this.settingsOpen = false;
    this.helpOpen = false;
    this.capturingAction = null;
    this.pendingConflict = null;
    this.pickedSource = null;
    this.actions.onCloseChest();
    this.handbookTab = tab;
    this.handbookOpen = true;
    this.lastHandbookHash = '';
    this.hbTabBtns.forEach((b, t) => b.classList.toggle('active', t === tab));
    this.settingsOverlay.classList.add('hidden');
    this.helpPopover.classList.add('hidden');
    this.handbookOverlay.classList.remove('hidden');
  }

  toggleSettings(): void {
    this.inventoryOpen = false;
    this.handbookOpen = false;
    this.helpOpen = false;
    this.pickedSource = null;
    this.actions.onCloseChest();
    this.settingsOpen = !this.settingsOpen;
    this.capturingAction = null;
    this.pendingConflict = null;
    this.invOverlay.classList.add('hidden');
    this.handbookOverlay.classList.add('hidden');
    this.helpPopover.classList.add('hidden');
    this.settingsOverlay.classList.toggle('hidden', !this.settingsOpen);
    if (this.settingsOpen) this.renderSettingsBody();
  }

  toggleHelp(): void {
    this.helpOpen = !this.helpOpen;
    if (this.helpOpen) this.renderHelpPopover();
    this.helpPopover.classList.toggle('hidden', !this.helpOpen);
  }

  closeHelp(): void {
    this.helpOpen = false;
    this.helpPopover.classList.add('hidden');
  }

  closeAllModals(): void {
    this.closeSlotMenu();
    this.inventoryOpen = false;
    this.handbookOpen = false;
    this.settingsOpen = false;
    this.helpOpen = false;
    this.capturingAction = null;
    this.pendingConflict = null;
    this.pickedSource = null;
    this.invOverlay.classList.add('hidden');
    this.handbookOverlay.classList.add('hidden');
    this.settingsOverlay.classList.add('hidden');
    this.helpPopover.classList.add('hidden');
  }

  private closeSlotMenu = (): void => {
    if (!this.slotMenuEl) return;
    window.removeEventListener('pointerdown', this.handleSlotMenuOutside, true);
    this.slotMenuEl.remove();
    this.slotMenuEl = null;
  };

  private handleSlotMenuOutside = (e: PointerEvent): void => {
    if (!this.slotMenuEl) return;
    const target = e.target as Node | null;
    if (target && this.slotMenuEl.contains(target)) return;
    this.closeSlotMenu();
  };

  private openSlotContextMenu(
    e: MouseEvent,
    slot: NonNullable<ContainerSlot>,
    ref: ContainerRef,
    index: number
  ): void {
    this.closeSlotMenu();
    const menu = document.createElement('div');
    menu.className = 'inv-context-menu';
    menu.style.left = `${Math.min(window.innerWidth - 148, Math.max(6, e.clientX))}px`;
    menu.style.top = `${Math.min(window.innerHeight - 120, Math.max(6, e.clientY))}px`;

    const addBtn = (label: string, handler: () => void): void => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'inv-context-item';
      btn.textContent = label;
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this.closeSlotMenu();
        handler();
      });
      menu.appendChild(btn);
    };

    if (slot.qty >= 2) {
      addBtn('拆分一半', () => {
        this.actions.onInvSplit(ref, index);
        this.lastInvHash = '';
      });
    }
    if (ref.kind === 'player' && this.actions.onInvDrop) {
      addBtn('丢弃整堆', () => {
        this.pickedSource = null;
        this.actions.onInvDrop?.(index, 'all');
        this.lastInvHash = '';
      });
      addBtn('丢弃 1 个', () => {
        this.pickedSource = null;
        this.actions.onInvDrop?.(index, 1);
        this.lastInvHash = '';
      });
    }
    if (!menu.childElementCount) return;
    document.body.appendChild(menu);
    this.slotMenuEl = menu;
    window.addEventListener('pointerdown', this.handleSlotMenuOutside, true);
  }

  private setSideBtnContent(btn: HTMLButtonElement, keyLabel: string, text: string, extra?: Node): void {
    const keySpan = btn.querySelector('.side-key-cap') as HTMLSpanElement | null;
    const textEl = btn.querySelector('strong') as HTMLElement | null;
    if (keySpan && textEl) {
      if (keySpan.textContent !== keyLabel) keySpan.textContent = keyLabel;
      if (textEl.textContent !== text) textEl.textContent = text;
      return;
    }
    btn.innerHTML = '';
    const ks = document.createElement('span');
    ks.className = 'side-key-cap';
    ks.textContent = keyLabel;
    const st = document.createElement('strong');
    st.textContent = text;
    btn.append(ks, st);
    if (extra) btn.appendChild(extra);
  }

  private refreshKeyLabels(): void {
    const invKey = keybindings.getLabel('inventory');
    const hbKey = keybindings.getLabel('handbook');
    const tileKey = keybindings.getLabel('buildTile');
    const demKey = keybindings.getLabel('demolish');
    const cancelKey = keybindings.getLabel('cancel');
    const setKey = keybindings.getLabel('settings');
    const helpKey = keybindings.getLabel('help');

    this.setSideBtnContent(this.invBtn, invKey, '背包');
    this.invBtn.title = `背包 [${invKey}]`;

    this.setSideBtnContent(this.handbookBtn, hbKey, '制作', this.handbookDot);
    this.handbookBtn.title = `制作 / 建造 / 研究 [${hbKey}]`;

    this.setSideBtnContent(this.quickTileBtn, tileKey, '扩建');
    this.quickTileBtn.title = `扩建 / 修复木筏 [${tileKey}]`;

    this.setSideBtnContent(this.quickDemolishBtn, demKey, '拆除');
    this.quickDemolishBtn.title = `拆除模式 [${demKey}]`;

    this.settingsBtn.title = `游戏设置 / 键位 [${setKey}]`;
    this.helpBtn.title = `按键帮助 [${helpKey}]`;
    this.copyMiniBtn.title = '复制房间邀请链接';
    this.hudMenuMiniBtn.title = '打开房间菜单（保存 / 设置 / 退出房间）[Esc]';
    this.topBookBtn.title = `图鉴 / 教程 · 建造 / 配方 [${hbKey}]`;
    this.topNoteBtn.title = `航海笔记 / 主线日志 [${keybindings.getLabel('notebook')}]`;
    this.updateAnnouncementButtonTitle();

    this.invCloseBtn.textContent = `关闭 [${cancelKey}]`;
    this.hbCloseBtn.textContent = `关闭 [${cancelKey}]`;
    this.settingsCloseBtn.textContent = `关闭 [${cancelKey}]`;
  }

  private makeTopIconButton(
    icon: ProceduralIconName,
    label: string,
    title: string,
    onClick: () => void,
    id?: string
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ink-btn top-icon-btn icon-mini-btn shrink-0';
    if (id) btn.id = id;
    btn.setAttribute('aria-label', label);
    btn.title = title;
    btn.appendChild(createProceduralIcon(icon, { size: 16, title: label }));
    btn.addEventListener('click', () => {
      btn.blur();
      onClick();
    });
    return btn;
  }

  private buildDom(): void {
    this.root.innerHTML = '';

    // 1. Active HUD (Zero top resource summary ledger!)
    this.hudWrap = document.createElement('div');
    this.hudWrap.className = 'hidden';

    const hudTop = document.createElement('div');
    hudTop.className = 'hud-top hud-top-right-only';

    const roomStrip = document.createElement('div');
    roomStrip.className = 'ink-box room-strip';

    const roomStats = document.createElement('div');
    roomStats.className = 'room-strip-stats';

    this.roomBadge = document.createElement('span');
    this.roomBadge.className = 'room-stat room-title-badge';
    this.playerCountBadge = document.createElement('span');
    this.playerCountBadge.className = 'room-stat';
    this.timerBadge = document.createElement('span');
    this.timerBadge.className = 'room-stat optional-stat';

    const tileStat = document.createElement('span');
    tileStat.className = 'room-stat optional-stat';
    tileStat.appendChild(cloneCanvas(this.sprites.iconCanvases.tile));
    this.tileBadge = document.createElement('span');
    this.tileBadge.textContent = '4';
    tileStat.appendChild(this.tileBadge);

    const sharkStat = document.createElement('span');
    sharkStat.className = 'room-stat optional-stat';
    sharkStat.appendChild(cloneCanvas(this.sprites.iconCanvases.shark));
    this.sharkBadge = document.createElement('span');
    this.sharkBadge.textContent = '0';
    sharkStat.appendChild(this.sharkBadge);

    this.fpsBadge = document.createElement('span');
    this.fpsBadge.className = 'net-stat-badge optional-stat fps-good';
    this.fpsBadge.textContent = '60 FPS';

    this.pingBadge = document.createElement('span');
    this.pingBadge.className = 'net-stat-badge optional-stat ping-good';
    this.pingBadge.textContent = '--ms';

    const topActions = document.createElement('div');
    topActions.className = 'top-action-group';

    this.copyMiniBtn = this.makeTopIconButton(
      'link',
      '复制房间链接',
      '复制房间邀请链接',
      () => {
        this.actions.onCopyInvite(this.currentRoomInfo?.roomId || this.getProfile().roomCode);
        this.flashCopyBtn(this.copyMiniBtn);
      }
    );

    this.topAnnBtn = this.makeTopIconButton(
      'bell',
      '全服公告',
      '全服公告与版本更新',
      () => {
        this.actions.onOpenAnnouncements();
      },
      'hud-announcements-btn'
    );
    this.topAnnDot = document.createElement('span');
    this.topAnnDot.className = 'top-icon-dot hidden';
    this.topAnnBtn.appendChild(this.topAnnDot);

    this.topFriendsBtn = this.makeTopIconButton(
      'users',
      '好友',
      '好友列表 / 私聊 / 房间邀请',
      () => {
        this.actions.onOpenFriends?.();
      },
      'hud-friends-btn'
    );
    this.topFriendsDot = document.createElement('span');
    this.topFriendsDot.className = 'top-icon-dot hidden';
    this.topFriendsBtn.appendChild(this.topFriendsDot);

    this.topBookBtn = this.makeTopIconButton('book', '图鉴', '图鉴 / 教程 · 建造 / 配方', () => {
      this.actions.onOpenFullBuildDrawer();
    });

    this.topNoteBtn = this.makeTopIconButton('note', '笔记', '航海笔记 / 主线日志', () => {
      this.actions.onToggleNotebook();
    });

    this.hudMenuMiniBtn = this.makeTopIconButton(
      'menu',
      '房间菜单',
      '打开房间菜单（保存 / 设置 / 退出房间）[Esc]',
      () => this.actions.onOpenPauseMenu(),
      'hud-menu-btn'
    );

    this.settingsBtn = this.makeTopIconButton('settings', '游戏设置', '游戏设置 / 键位', () => {
      this.actions.onOpenSettings();
    });

    this.helpBtn = this.makeTopIconButton('help', '按键帮助', '按键帮助', () => {
      this.toggleHelp();
    });

    topActions.append(
      this.copyMiniBtn,
      this.topFriendsBtn,
      this.topAnnBtn,
      this.topBookBtn,
      this.topNoteBtn,
      this.hudMenuMiniBtn,
      this.settingsBtn,
      this.helpBtn
    );
    roomStats.append(
      this.roomBadge,
      this.playerCountBadge,
      this.timerBadge,
      tileStat,
      sharkStat,
      this.fpsBadge,
      this.pingBadge
    );
    roomStrip.append(roomStats, topActions);
    hudTop.appendChild(roomStrip);

    // Collapsible help popover (hidden by default, never permanently occupies screen!)
    this.helpPopover = document.createElement('div');
    this.helpPopover.className = 'ink-box help-popover custom-scrollbar hidden';
    const helpHead = document.createElement('div');
    helpHead.className = 'help-popover-head';
    const helpTitle = document.createElement('strong');
    helpTitle.textContent = '当前键位速查';
    const helpClose = document.createElement('button');
    helpClose.type = 'button';
    helpClose.className = 'ink-btn copy-mini help-close-btn';
    helpClose.textContent = '关闭 [Esc]';
    helpClose.title = '关闭键位速查 [Esc]';
    helpClose.setAttribute('aria-label', '关闭键位速查');
    helpClose.addEventListener('click', () => this.closeHelp());
    helpHead.append(helpTitle, helpClose);
    this.helpBody = document.createElement('div');
    this.helpBody.className = 'help-popover-body';
    this.helpPopover.append(helpHead, this.helpBody);

    // Vitals bottom-left
    const vitalsBox = document.createElement('div');
    vitalsBox.className = 'ink-box hud-vitals';
    this.vitalRows = {} as typeof this.vitalRows;
    const vitalDefs: Array<{ key: 'hunger' | 'thirst' | 'hp'; icon: IconKind; color: string }> = [
      { key: 'hunger', icon: 'hunger', color: '#cf8c3c' },
      { key: 'thirst', icon: 'thirst', color: '#64a3bd' },
      { key: 'hp', icon: 'heart', color: '#c44b41' },
    ];
    for (const v of vitalDefs) {
      const row = document.createElement('div');
      row.className = 'vital-row';
      row.appendChild(cloneCanvas(this.sprites.iconCanvases[v.icon]));
      const outer = document.createElement('div');
      outer.className = 'vital-bar-outer';
      const fill = document.createElement('div');
      fill.className = 'vital-bar-fill';
      fill.style.background = v.color;
      fill.style.width = '100%';
      const bonusFill = document.createElement('div');
      bonusFill.className = 'vital-bonus-fill';
      bonusFill.style.width = '0%';
      const num = document.createElement('div');
      num.className = 'vital-num';
      num.textContent = '100';
      outer.append(fill, bonusFill, num);
      row.appendChild(outer);
      vitalsBox.appendChild(row);
      this.vitalRows[v.key] = { row, fill, bonusFill, num };
    }

    // Bottom center: active build pill + smelter quickbar + context prompt + 10-slot REAL item hotbar
    const bottomCenter = document.createElement('div');
    bottomCenter.className = 'hud-bottom-center';

    this.buildModePill = document.createElement('div');
    this.buildModePill.className = 'build-mode-pill';

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'hud-toast hidden';

    this.downedBarEl = document.createElement('div');
    this.downedBarEl.className = 'ink-box downed-action-bar hidden';
    this.downedBarEl.style.cssText =
      'display:none;align-items:center;gap:10px;padding:7px 12px;margin-bottom:6px;' +
      'background:rgba(56,24,20,0.95);border:2px solid #151210;border-radius:6px;color:#f5d6c6;font-size:12px;';

    this.smelterQuickBar = document.createElement('div');
    this.smelterQuickBar.className = 'smelter-quickbar';

    this.contextPill = document.createElement('div');
    this.contextPill.className = 'context-pill';

    const hotbarRow = document.createElement('div');
    hotbarRow.className = 'hotbar-row';

    const hotbarWrap = document.createElement('div');
    hotbarWrap.className = 'ink-box hotbar hotbar-10';
    this.hotbarGrid = hotbarWrap;

    const sideBtns = document.createElement('div');
    sideBtns.className = 'hotbar-side-btns';

    this.invBtn = document.createElement('button');
    this.invBtn.className = 'ink-btn side-mini-btn';
    this.invBtn.addEventListener('click', () => {
      this.invBtn.blur();
      this.toggleInventory();
    });

    this.handbookBtn = document.createElement('button');
    this.handbookBtn.className = 'ink-btn side-mini-btn handbook-accent';
    this.handbookDot = document.createElement('span');
    this.handbookDot.className = 'hb-dot hidden';
    this.handbookBtn.addEventListener('click', () => {
      this.handbookBtn.blur();
      this.toggleHandbook();
    });

    this.quickTileBtn = document.createElement('button');
    this.quickTileBtn.className = 'ink-btn side-mini-btn';
    this.quickTileBtn.addEventListener('click', () => {
      this.quickTileBtn.blur();
      this.actions.onPickBuildMode('tile');
    });

    this.quickDemolishBtn = document.createElement('button');
    this.quickDemolishBtn.className = 'ink-btn side-mini-btn demolish-accent';
    this.quickDemolishBtn.addEventListener('click', () => {
      this.quickDemolishBtn.blur();
      this.actions.onPickBuildMode('demolish');
    });

    sideBtns.append(this.invBtn, this.handbookBtn, this.quickTileBtn, this.quickDemolishBtn);
    hotbarRow.append(hotbarWrap, sideBtns);
    bottomCenter.append(
      this.toastEl,
      this.downedBarEl,
      this.buildModePill,
      this.smelterQuickBar,
      this.contextPill,
      hotbarRow
    );

    this.hudWrap.append(hudTop, this.helpPopover, vitalsBox, bottomCenter);

    // 2. Inventory & Dual-pane Storage Chest Modal
    this.invOverlay = document.createElement('div');
    this.invOverlay.className = 'overlay-backdrop hidden';
    this.invOverlay.addEventListener('click', (e) => {
      if (e.target === this.invOverlay) {
        this.closeAllModals();
        this.actions.onCloseChest();
      }
    });

    this.invCard = document.createElement('div');
    this.invCard.className = 'inv-card';

    const invHead = document.createElement('div');
    invHead.className = 'hb-header';
    this.invTitle = document.createElement('div');
    this.invTitle.className = 'inv-title';
    this.invTitle.textContent = '随身背包 (20格 + 10格快捷栏)';
    const invClose = document.createElement('button');
    invClose.className = 'ink-btn copy-mini';
    invClose.textContent = '关闭 [Esc]';
    invClose.addEventListener('click', () => {
      this.closeAllModals();
      this.actions.onCloseChest();
    });
    this.invCloseBtn = invClose;
    invHead.append(this.invTitle, invClose);

    const invHint = document.createElement('div');
    invHint.className = 'inv-hint';
    invHint.textContent = '左键点击/拖拽移动与交换 · 右键拆分 · Shift+点击或双击快速转移/穿戴装备 · 点击装备槽卸下';

    this.invPanes = document.createElement('div');
    this.invPanes.className = 'inv-panes';

    this.invPlayerPane = document.createElement('div');
    this.invPlayerPane.className = 'inv-pane inv-player-pane';
    this.invBpLabel = document.createElement('div');
    this.invBpLabel.className = 'inv-pane-label';
    this.invBpLabel.textContent = '背包 (20格)';
    this.invBackpackGrid = document.createElement('div');
    this.invBackpackGrid.className = 'inv-grid grid-5';
    const hbLabel = document.createElement('div');
    hbLabel.className = 'inv-pane-label';
    hbLabel.style.marginTop = '8px';
    hbLabel.textContent = '快捷栏 (10格)';
    this.invHotbarGrid = document.createElement('div');
    this.invHotbarGrid.className = 'inv-grid grid-5';
    this.invPlayerPane.append(this.invBpLabel, this.invBackpackGrid, hbLabel, this.invHotbarGrid);

    this.invEquipPane = document.createElement('div');
    this.invEquipPane.className = 'inv-pane inv-equip-pane';
    const eqLabel = document.createElement('div');
    eqLabel.className = 'inv-pane-label';
    eqLabel.textContent = '装备栏 (6格 · 点击卸下)';
    this.invEquipGrid = document.createElement('div');
    this.invEquipGrid.className = 'equip-grid';
    this.invEquipPane.append(eqLabel, this.invEquipGrid);

    this.invChestPane = document.createElement('div');
    this.invChestPane.className = 'inv-pane inv-chest-pane';
    this.invChestLabel = document.createElement('div');
    this.invChestLabel.className = 'inv-pane-label';
    this.invChestLabel.textContent = '储物箱 (联机实时同步)';
    this.invChestGrid = document.createElement('div');
    this.invChestGrid.className = 'inv-grid grid-4';
    this.invChestPane.append(this.invChestLabel, this.invChestGrid);

    this.invPanes.append(this.invPlayerPane, this.invEquipPane, this.invChestPane);
    this.invCard.append(invHead, invHint, this.invPanes);
    this.invOverlay.appendChild(this.invCard);

    // 3. Handbook (Craft / Build / Research) Modal
    this.handbookOverlay = document.createElement('div');
    this.handbookOverlay.className = 'overlay-backdrop hidden';
    this.handbookOverlay.addEventListener('click', (e) => {
      if (e.target === this.handbookOverlay) this.closeAllModals();
    });

    const hbCard = document.createElement('div');
    hbCard.className = 'handbook-card';

    const hbHead = document.createElement('div');
    hbHead.className = 'hb-header';
    const hbTabs = document.createElement('div');
    hbTabs.className = 'hb-tabs';
    const tabDefs: Array<{ id: HandbookTab; label: string }> = [
      { id: 'craft', label: '制作合成' },
      { id: 'build', label: '建造设施' },
      { id: 'research', label: '研究蓝图' },
      { id: 'codex', label: '物品图鉴' },
      { id: 'guide', label: '玩法教程' },
    ];
    for (const td of tabDefs) {
      const tb = document.createElement('button');
      tb.className = `ink-btn hb-tab${td.id === this.handbookTab ? ' active' : ''}`;
      tb.textContent = td.label;
      tb.addEventListener('click', () => {
        this.handbookTab = td.id;
        this.hbHighlightKey = null;
        this.lastHandbookHash = '';
        this.syncHbToolbarFromState();
        this.hbTabBtns.forEach((b, t) => b.classList.toggle('active', t === td.id));
      });
      hbTabs.appendChild(tb);
      this.hbTabBtns.set(td.id, tb);
    }

    const scopeInfo = document.createElement('span');
    scopeInfo.className = 'hb-scope-tip';
    scopeInfo.textContent = '仅计随身背包+快捷栏';
    scopeInfo.title = '材料统计口径：当前玩家随身【背包 + 快捷栏】，不自动读取储物箱；建造缺料可先放蓝图，制作缺料保持禁用。';

    const hbClose = document.createElement('button');
    hbClose.className = 'ink-btn copy-mini';
    hbClose.textContent = '关闭 [Esc]';
    hbClose.addEventListener('click', () => this.closeAllModals());
    this.hbCloseBtn = hbClose;
    hbHead.append(hbTabs, scopeInfo, hbClose);

    // Compact filter toolbar: Row 1 secondary category pills, Row 2 search + "仅看可做"
    const hbToolbar = document.createElement('div');
    hbToolbar.className = 'hb-toolbar';

    this.hbSubCatRow = document.createElement('div');
    this.hbSubCatRow.className = 'hb-subcats';

    const hbFilterRow = document.createElement('div');
    hbFilterRow.className = 'hb-filter-row';

    const searchWrap = document.createElement('div');
    searchWrap.className = 'hb-search-wrap';
    this.hbSearchInput = document.createElement('input');
    this.hbSearchInput.type = 'text';
    this.hbSearchInput.className = 'hb-search-input';
    this.hbSearchInput.placeholder = '搜索名称 / 别名（如 钉、网、水、anchor）...';
    this.hbSearchInput.addEventListener('input', () => {
      this.hbSearchQuery[this.handbookTab] = this.hbSearchInput.value;
      this.hbSearchClearBtn.style.display = this.hbSearchInput.value ? 'inline-flex' : 'none';
      this.lastHandbookHash = '';
    });
    this.hbSearchInput.addEventListener('keydown', (e) => {
      // Prevent game movement/hotkey triggers while typing in search box
      if (e.key !== 'Escape') e.stopPropagation();
    });
    this.hbSearchClearBtn = document.createElement('button');
    this.hbSearchClearBtn.type = 'button';
    this.hbSearchClearBtn.className = 'hb-search-clear';
    this.hbSearchClearBtn.textContent = '×';
    this.hbSearchClearBtn.title = '清空搜索';
    this.hbSearchClearBtn.style.display = 'none';
    this.hbSearchClearBtn.addEventListener('click', () => {
      this.hbSearchQuery[this.handbookTab] = '';
      this.hbSearchInput.value = '';
      this.hbSearchClearBtn.style.display = 'none';
      this.lastHandbookHash = '';
      this.hbSearchInput.focus();
    });
    searchWrap.append(this.hbSearchInput, this.hbSearchClearBtn);

    this.hbOnlyCraftableLabel = document.createElement('label');
    this.hbOnlyCraftableLabel.className = 'hb-only-toggle';
    this.hbOnlyCraftableInput = document.createElement('input');
    this.hbOnlyCraftableInput.type = 'checkbox';
    this.hbOnlyCraftableInput.addEventListener('change', () => {
      this.hbOnlyCraftable[this.handbookTab] = this.hbOnlyCraftableInput.checked;
      this.hbOnlyCraftableLabel.classList.toggle('checked', this.hbOnlyCraftableInput.checked);
      this.lastHandbookHash = '';
    });
    const toggleTxt = document.createElement('span');
    toggleTxt.textContent = '仅看可做';
    this.hbOnlyCraftableLabel.append(this.hbOnlyCraftableInput, toggleTxt);

    hbFilterRow.append(searchWrap, this.hbOnlyCraftableLabel);
    hbToolbar.append(this.hbSubCatRow, hbFilterRow);

    this.handbookBody = document.createElement('div');
    this.handbookBody.className = 'hb-body';

    hbCard.append(hbHead, hbToolbar, this.handbookBody);
    this.handbookOverlay.appendChild(hbCard);

    // 4. Lobby / Title overlay
    this.lobbyOverlay = document.createElement('div');
    this.lobbyOverlay.className = 'overlay-backdrop';

    const card = document.createElement('div');
    card.className = 'lobby-card';

    const header = document.createElement('div');
    header.className = 'lobby-header';
    const title = document.createElement('div');
    title.className = 'lobby-title';
    title.textContent = '纸片漂流';
    const sub = document.createElement('div');
    sub.className = 'lobby-sub';
    sub.textContent = '实体背包 · 双栏储物箱 · 工具耐久碎裂 · 硬核经济重构';
    this.lobbyRoomMetaEl = document.createElement('div');
    this.lobbyRoomMetaEl.className = 'lobby-room-meta hidden';
    header.append(title, sub, this.lobbyRoomMetaEl);

    const fieldRow = document.createElement('div');
    fieldRow.className = 'field-row';

    const nameGroup = document.createElement('div');
    nameGroup.className = 'field-group';
    const nameLabel = document.createElement('label');
    nameLabel.className = 'field-label';
    nameLabel.textContent = '幸存者昵称';
    this.nameInput = document.createElement('input');
    this.nameInput.className = 'ink-input';
    this.nameInput.maxLength = 10;
    this.nameInput.value = this.currentName;
    this.nameInput.addEventListener('input', () => {
      const prof = this.getProfile();
      this.actions.onProfileChange(prof.name, prof.charIndex);
    });
    nameGroup.append(nameLabel, this.nameInput);

    const roomGroup = document.createElement('div');
    roomGroup.className = 'field-group';
    const roomLabel = document.createElement('label');
    roomLabel.className = 'field-label';
    roomLabel.textContent = '房间号';
    this.roomInput = document.createElement('input');
    this.roomInput.className = 'ink-input';
    this.roomInput.maxLength = 6;
    this.roomInput.value = this.currentRoom;
    roomGroup.append(roomLabel, this.roomInput);
    fieldRow.append(nameGroup, roomGroup);

    const charLabel = document.createElement('div');
    charLabel.className = 'field-label';
    charLabel.textContent = '选择你的纸片人';
    const charGrid = document.createElement('div');
    charGrid.className = 'char-grid';
    this.charGridEl = charGrid;
    this.rebuildLobbyChars([0, 1, 2, 3]);

    this.lobbyCrew = document.createElement('div');
    this.lobbyCrew.className = 'crew-list';

    this.lobbyError = document.createElement('div');
    this.lobbyError.className = 'lobby-error';

    const btnRow = document.createElement('div');
    btnRow.className = 'lobby-actions';
    this.lobbyStartBtn = document.createElement('button');
    this.lobbyStartBtn.id = 'lobby-start-btn';
    this.lobbyStartBtn.className = 'ink-btn primary';
    this.lobbyStartBtn.textContent = '起航开捞';
    this.lobbyStartBtn.addEventListener('click', () => {
      const p = this.getProfile();
      this.lobbyError.style.display = 'none';
      this.actions.onJoinOrStart(p.roomCode, p.name, p.charIndex);
    });

    this.lobbyCopyBtn = document.createElement('button');
    this.lobbyCopyBtn.className = 'ink-btn secondary';
    this.lobbyCopyBtn.textContent = '复制联机链接';
    this.lobbyCopyBtn.addEventListener('click', () => {
      this.actions.onCopyInvite(this.getProfile().roomCode);
      this.flashCopyBtn(this.lobbyCopyBtn);
    });

    this.lobbyBackBrowserBtn = document.createElement('button');
    this.lobbyBackBrowserBtn.type = 'button';
    this.lobbyBackBrowserBtn.className = 'ink-btn secondary';
    this.lobbyBackBrowserBtn.textContent = '联机大厅';
    this.lobbyBackBrowserBtn.addEventListener('click', () => {
      this.actions.onOpenServerBrowser();
    });
    btnRow.append(this.lobbyStartBtn, this.lobbyCopyBtn, this.lobbyBackBrowserBtn);

    const meta = document.createElement('div');
    meta.className = 'lobby-meta';
    this.lobbyStatus = document.createElement('div');
    this.lobbyStatus.textContent = '正在连接海面...';
    const note = document.createElement('div');
    note.textContent = '打开同链接即可中途加入开黑';
    meta.append(this.lobbyStatus, note);

    card.append(header, fieldRow, charLabel, charGrid, this.lobbyCrew, this.lobbyError, btnRow, meta);
    this.lobbyOverlay.appendChild(card);

    // 5. Game over overlay
    this.gameoverOverlay = document.createElement('div');
    this.gameoverOverlay.className = 'overlay-backdrop hidden';
    const goCard = document.createElement('div');
    goCard.className = 'lobby-card';
    const goHead = document.createElement('div');
    goHead.className = 'lobby-header';
    const goTitle = document.createElement('div');
    goTitle.className = 'lobby-title';
    goTitle.textContent = '木筏失事';
    this.gameoverReasonEl = document.createElement('div');
    this.gameoverReasonEl.className = 'lobby-sub';
    goHead.append(goTitle, this.gameoverReasonEl);

    this.goStatsEl = document.createElement('div');
    this.goStatsEl.className = 'gameover-stats';

    this.goCrewEl = document.createElement('div');
    this.goCrewEl.className = 'crew-list';

    const goBtnRow = document.createElement('div');
    goBtnRow.className = 'lobby-actions';
    const goBtn = document.createElement('button');
    goBtn.className = 'ink-btn primary';
    goBtn.style.padding = '11px';
    goBtn.style.fontSize = '16px';
    goBtn.textContent = '重新起航';
    goBtn.addEventListener('click', () => this.actions.onRestart());

    const goLobbyBtn = document.createElement('button');
    goLobbyBtn.type = 'button';
    goLobbyBtn.className = 'ink-btn secondary';
    goLobbyBtn.style.padding = '11px';
    goLobbyBtn.style.fontSize = '15px';
    goLobbyBtn.textContent = '返回联机大厅';
    goLobbyBtn.addEventListener('click', () => this.actions.onOpenServerBrowser());
    goBtnRow.append(goBtn, goLobbyBtn);

    goCard.append(goHead, this.goStatsEl, this.goCrewEl, goBtnRow);
    this.gameoverOverlay.appendChild(goCard);

    this.root.append(
      this.hudWrap,
      this.invOverlay,
      this.handbookOverlay,
      this.buildSettingsOverlay(),
      this.lobbyOverlay,
      this.gameoverOverlay
    );
  }

  private rebuildLobbyChars(unlockedChars: ReadonlyArray<number>): void {
    const validIndices = unlockedChars.filter((i) => i >= 0 && i < CHARACTER_NAMES.length);
    const list = validIndices.length > 0 ? validIndices : [0, 1, 2, 3];
    const hash = list.join(',');
    if (hash === this.lastUnlockedCharsHash) return;
    this.lastUnlockedCharsHash = hash;
    this.charGridEl.innerHTML = '';
    this.charCards = [];
    for (const charIdx of list) {
      const cc = document.createElement('button');
      cc.className = `char-card${charIdx === this.selectedChar ? ' selected' : ''}`;
      cc.type = 'button';
      cc.dataset.charIndex = String(charIdx);
      const sp = this.sprites.characters[charIdx % this.sprites.characters.length];
      cc.appendChild(cloneCanvas(sp.portraitCanvas));
      const nm = document.createElement('span');
      nm.textContent = CHARACTER_NAMES[charIdx];
      cc.appendChild(nm);
      cc.addEventListener('click', () => {
        this.selectedChar = charIdx;
        this.charCards.forEach((c) => c.classList.toggle('selected', Number(c.dataset.charIndex) === charIdx));
        const prof = this.getProfile();
        this.actions.onProfileChange(prof.name, prof.charIndex);
      });
      this.charGridEl.appendChild(cc);
      this.charCards.push(cc);
    }
  }

  private buildSettingsOverlay(): HTMLDivElement {
    this.settingsOverlay = document.createElement('div');
    this.settingsOverlay.className = 'overlay-backdrop hidden';
    this.settingsOverlay.addEventListener('click', (e) => {
      if (e.target === this.settingsOverlay) this.closeAllModals();
    });

    const card = document.createElement('div');
    card.className = 'handbook-card settings-card';

    const head = document.createElement('div');
    head.className = 'hb-header';
    const title = document.createElement('div');
    title.className = 'inv-title';
    title.textContent = '键位设置 · 自定义映射';

    const headBtns = document.createElement('div');
    headBtns.className = 'settings-head-btns';
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'ink-btn copy-mini demolish-accent';
    resetBtn.textContent = '恢复默认';
    resetBtn.addEventListener('click', () => {
      this.capturingAction = null;
      this.pendingConflict = null;
      keybindings.resetAll();
      this.showToast('已恢复默认键位', 'info');
      this.renderSettingsBody();
    });
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ink-btn copy-mini';
    closeBtn.textContent = '关闭 [Esc]';
    closeBtn.addEventListener('click', () => this.closeAllModals());
    this.settingsCloseBtn = closeBtn;
    headBtns.append(resetBtn, closeBtn);
    head.append(title, headBtns);

    const note = document.createElement('div');
    note.className = 'hb-scope-note';
    note.textContent =
      '点击任意按键录入新键（Esc 取消录入）· 自动检测冲突并保存至本地浏览器，底部角标与悬浮提示实时同步。';

    this.conflictBanner = document.createElement('div');
    this.conflictBanner.className = 'kb-conflict-banner hidden';

    this.settingsBody = document.createElement('div');
    this.settingsBody.className = 'settings-body';

    card.append(head, note, this.conflictBanner, this.settingsBody);
    this.settingsOverlay.appendChild(card);
    return this.settingsOverlay;
  }

  private renderSettingsBody(): void {
    // Conflict banner
    if (this.pendingConflict) {
      const c = this.pendingConflict;
      this.conflictBanner.innerHTML = '';
      this.conflictBanner.classList.remove('hidden');

      const msg = document.createElement('span');
      msg.className = 'kb-conflict-text';
      msg.textContent = `键位 [${formatKeyLabel(c.key)}] 已被「${KEY_ACTION_MAP[c.conflictAction].label}」占用：`;

      const btns = document.createElement('div');
      btns.className = 'kb-conflict-btns';

      const swapBtn = document.createElement('button');
      swapBtn.type = 'button';
      swapBtn.className = 'ink-btn copy-mini primary';
      swapBtn.textContent = '交换';
      swapBtn.addEventListener('click', () => {
        keybindings.setBinding(c.action, c.key, 'swap');
        this.pendingConflict = null;
        this.showToast(`已交换「${KEY_ACTION_MAP[c.action].label}」与「${KEY_ACTION_MAP[c.conflictAction].label}」`, 'info');
        this.renderSettingsBody();
      });

      const overwriteBtn = document.createElement('button');
      overwriteBtn.type = 'button';
      overwriteBtn.className = 'ink-btn copy-mini demolish-accent';
      overwriteBtn.textContent = '覆盖';
      overwriteBtn.addEventListener('click', () => {
        keybindings.setBinding(c.action, c.key, 'overwrite');
        this.pendingConflict = null;
        this.showToast(`已覆盖，「${KEY_ACTION_MAP[c.conflictAction].label}」现为未绑定`, 'info');
        this.renderSettingsBody();
      });

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'ink-btn copy-mini';
      cancelBtn.textContent = '取消';
      cancelBtn.addEventListener('click', () => {
        this.pendingConflict = null;
        this.renderSettingsBody();
      });

      btns.append(swapBtn, overwriteBtn, cancelBtn);
      this.conflictBanner.append(msg, btns);
    } else {
      this.conflictBanner.classList.add('hidden');
    }

    this.settingsBody.innerHTML = '';
    const groups: KeyActionGroup[] = ['movement', 'actions', 'hotbar'];
    for (const grp of groups) {
      const section = document.createElement('div');
      section.className = 'kb-section';
      const secTitle = document.createElement('div');
      secTitle.className = 'kb-section-title';
      secTitle.textContent = KEY_ACTION_GROUP_LABELS[grp];
      section.appendChild(secTitle);

      const grid = document.createElement('div');
      grid.className = 'kb-grid';
      for (const def of KEY_ACTIONS) {
        if (def.group !== grp) continue;
        const row = document.createElement('div');
        row.className = 'kb-row';

        const lblWrap = document.createElement('div');
        lblWrap.className = 'kb-label-wrap';
        const lbl = document.createElement('span');
        lbl.className = 'kb-label';
        lbl.textContent = def.label;
        lblWrap.appendChild(lbl);
        if (def.secondaryHint) {
          const hint = document.createElement('span');
          hint.className = 'kb-secondary';
          hint.textContent = `(${def.secondaryHint})`;
          lblWrap.appendChild(hint);
        }

        const keyBtn = document.createElement('button');
        keyBtn.type = 'button';
        const isCap = this.capturingAction === def.id;
        const curKey = keybindings.get(def.id);
        keyBtn.className = `ink-btn kb-key-btn${isCap ? ' capturing' : ''}${!curKey ? ' unbound' : ''}`;
        keyBtn.textContent = isCap ? '请按键…' : curKey ? formatKeyLabel(curKey) : '未绑定';
        keyBtn.addEventListener('click', () => {
          keyBtn.blur();
          this.pendingConflict = null;
          this.capturingAction = this.capturingAction === def.id ? null : def.id;
          this.renderSettingsBody();
        });

        row.append(lblWrap, keyBtn);
        grid.appendChild(row);
      }
      section.appendChild(grid);
      this.settingsBody.appendChild(section);
    }
  }

  private renderHelpPopover(): void {
    this.helpBody.innerHTML = '';
    const rows: Array<[string, string]> = [
      [
        `${keybindings.getLabel('moveUp')}${keybindings.getLabel('moveLeft')}${keybindings.getLabel('moveDown')}${keybindings.getLabel('moveRight')}`,
        '移动',
      ],
      [`滚轮 / ${keybindings.getLabel('zoomIn')}${keybindings.getLabel('zoomOut')}`, '视角缩放'],
      [`${keybindings.getLabel('hotbar1')}–${keybindings.getLabel('hotbar0')}`, '切换快捷栏'],
      [keybindings.getLabel('dive'), '入水后下潜 / 上浮'],
      [keybindings.getLabel('floorToggle'), '楼梯旁切换 1F / 2F'],
      [keybindings.getLabel('interact'), '交互 / 开箱 / 采集 / 拾取 / 救援'],
      [keybindings.getLabel('eatFood'), '快捷进食'],
      [keybindings.getLabel('dropItem'), '丢弃当前选中物品'],
      [keybindings.getLabel('inventory'), '背包与装备'],
      [keybindings.getLabel('handbook'), '制作 / 建造 / 研究'],
      [keybindings.getLabel('notebook'), '航海笔记本 (主线频率)'],
      [keybindings.getLabel('buildTile'), '扩建 / 修复模式'],
      [keybindings.getLabel('rotateBuild'), '旋转蓝图 / 建筑'],
      [keybindings.getLabel('demolish'), '拆除 / 取消蓝图'],
      ['Enter', '房间联机聊天'],
      ['Shift+E', '收起船帆（靠近帆时）'],
      [`左键 / 右键`, '使用工具·放置 / 取消·快收'],
      [keybindings.getLabel('settings'), '自定义改键'],
    ];
    for (const [k, desc] of rows) {
      const r = document.createElement('div');
      r.className = 'help-row';
      const kEl = document.createElement('span');
      kEl.className = 'help-key';
      kEl.textContent = k;
      const dEl = document.createElement('span');
      dEl.className = 'help-desc';
      dEl.textContent = desc;
      r.append(kEl, dEl);
      this.helpBody.appendChild(r);
    }
  }

  private flashCopyBtn(btn: HTMLButtonElement): void {
    const prevTitle = btn.title;
    btn.classList.add('is-copied');
    btn.title = '已复制房间邀请链接';
    if (this.toastTimeout !== null) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      btn.classList.remove('is-copied');
      btn.title = prevTitle || '复制房间邀请链接';
    }, 1400);
  }

  showToast(message: string, kind: 'error' | 'info' = 'info', durationMs = 1500): void {
    this.toastActiveText = message;
    this.toastShownAtMs = performance.now();
    this.toastEl.textContent = message;
    this.toastEl.className = `hud-toast kind-${kind}`;
    if (this.toastHideTimer !== null) window.clearTimeout(this.toastHideTimer);
    this.toastHideTimer = window.setTimeout(() => {
      this.clearToast();
    }, durationMs);
  }

  clearToast(): void {
    if (this.toastHideTimer !== null) {
      window.clearTimeout(this.toastHideTimer);
      this.toastHideTimer = null;
    }
    this.toastActiveText = '';
    this.toastShownAtMs = 0;
    this.toastEl.classList.add('hidden');
  }

  getActiveToastHint(nowMs = performance.now()): ActiveTransientHintInfo | null {
    if (!this.toastActiveText || this.toastEl.classList.contains('hidden')) return null;
    return {
      id: 'hud_toast',
      text: this.toastActiveText,
      ageMs: Math.max(0, nowMs - this.toastShownAtMs),
      maxLifeMs: 1500,
      kind: 'toast',
    };
  }

  triggerBuildBarShake(): void {
    const missingChips = this.buildModePill.querySelectorAll('.cost-chip.missing');
    missingChips.forEach((chip) => {
      chip.classList.remove('shake-missing');
      void (chip as HTMLElement).offsetWidth;
      chip.classList.add('shake-missing');
    });
    this.buildModePill.classList.remove('shake-missing');
    void this.buildModePill.offsetWidth;
    this.buildModePill.classList.add('shake-missing');
  }

  private replayShake(container: HTMLElement): void {
    const chips = container.querySelectorAll('.cost-chip.missing');
    chips.forEach((chip) => {
      chip.classList.remove('shake-missing');
      void (chip as HTMLElement).offsetWidth;
      chip.classList.add('shake-missing');
    });
  }

  setConnectionStatus(connected: boolean): void {
    this.lobbyStatus.textContent = connected ? '已连接 · 随时起航' : '正在重连服务器...';
    if (!connected) {
      this.updateNetTelemetry(null, null);
    }
  }

  setNetMetricsVisible(visible: boolean): void {
    this.netMetricsVisible = visible;
    this.fpsBadge.classList.toggle('hidden', !visible);
    this.pingBadge.classList.toggle('hidden', !visible);
  }

  setAnnouncementsUnread(count: number): void {
    const n = Math.max(0, Math.floor(count));
    if (this.topAnnDot) {
      this.topAnnDot.textContent = n > 9 ? '9+' : String(n);
      this.topAnnDot.classList.toggle('hidden', n <= 0);
    }
    this.updateAnnouncementButtonTitle(n);
  }

  setFriendsBadge(count: number): void {
    const n = Math.max(0, Math.floor(count));
    if (this.topFriendsDot) {
      this.topFriendsDot.textContent = n > 9 ? '9+' : String(n);
      this.topFriendsDot.classList.toggle('hidden', n <= 0);
    }
    if (this.topFriendsBtn) {
      this.topFriendsBtn.title = n > 0 ? `好友 / 私聊 / 邀请（${n} 条未读或待处理）` : '好友列表 / 私聊 / 房间邀请';
      this.topFriendsBtn.setAttribute('aria-label', n > 0 ? `好友，${n} 条待处理` : '好友');
    }
  }

  private updateAnnouncementButtonTitle(count?: number): void {
    if (!this.topAnnBtn) return;
    const unread = count ?? this.getAnnouncementUnreadFromDom();
    this.topAnnBtn.title = unread > 0 ? `全服公告与版本更新（${unread} 条未读）` : '全服公告与版本更新';
    this.topAnnBtn.setAttribute('aria-label', unread > 0 ? `全服公告，${unread} 条未读` : '全服公告');
  }

  private getAnnouncementUnreadFromDom(): number {
    if (!this.topAnnDot || this.topAnnDot.classList.contains('hidden')) return 0;
    const raw = this.topAnnDot.textContent || '';
    if (raw === '9+') return 9;
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  }

  updateNetTelemetry(fps: number | null, pingMs: number | null): void {
    if (fps !== null) {
      const fTxt = `${fps} FPS`;
      if (fTxt !== this.lastFpsText) {
        this.lastFpsText = fTxt;
        this.fpsBadge.textContent = fTxt;
        this.fpsBadge.className =
          (fps >= 48
            ? 'net-stat-badge optional-stat fps-good'
            : fps >= 28
              ? 'net-stat-badge optional-stat fps-warn'
              : 'net-stat-badge optional-stat fps-bad') + (this.netMetricsVisible ? '' : ' hidden');
      }
    }
    const pTxt = pingMs === null ? '--ms' : `${pingMs}ms`;
    if (pTxt !== this.lastPingText) {
      this.lastPingText = pTxt;
      this.pingBadge.textContent = pTxt;
      this.pingBadge.className =
        pingMs === null
          ? 'net-stat-badge ping-warn'
          : pingMs <= 80
            ? 'net-stat-badge ping-good'
            : pingMs <= 160
              ? 'net-stat-badge ping-warn'
              : 'net-stat-badge ping-bad';
    }
  }

  showError(message: string): void {
    this.lobbyError.textContent = message;
    this.lobbyError.style.display = 'block';
  }

  enterPlayMode(): void {
    this.lobbyOverlay.classList.add('hidden');
    this.hudWrap.classList.remove('hidden');
  }

  update(
    snapshot: GameSnapshot,
    localPlayerId: string | null,
    selectedHotbar: number,
    buildMode: BuildMode,
    inLobbyModal: boolean,
    suppressLobbyCard = false,
    buildRotation = 0
  ): void {
    if (snapshot.phase === 'gameover' && !inLobbyModal && !suppressLobbyCard) {
      this.lobbyOverlay.classList.add('hidden');
      this.hudWrap.classList.add('hidden');
      this.invOverlay.classList.add('hidden');
      this.handbookOverlay.classList.add('hidden');
      this.settingsOverlay.classList.add('hidden');
      this.helpPopover.classList.add('hidden');
      this.gameoverOverlay.classList.remove('hidden');
      const goHash = `${snapshot.gameoverReason}|${Math.floor(snapshot.stats.elapsed)}|${snapshot.stats.maxTiles}|${snapshot.stats.totalCaught}|${snapshot.stats.sharksKilled}|${snapshot.players.map((p) => `${p.name}:${p.caughtCount}:${p.sharkHits}`).join(',')}`;
      if (goHash !== this.lastGameoverHash) {
        this.lastGameoverHash = goHash;
        this.gameoverReasonEl.textContent = snapshot.gameoverReason;
        this.goStatsEl.innerHTML = '';
        const entries: Array<[string, string]> = [
          ['漂流时长', formatTime(snapshot.stats.elapsed)],
          ['最大木筏格数', `${snapshot.stats.maxTiles}`],
          ['累计捞货', `${snapshot.stats.totalCaught}`],
          ['击杀鲨鱼', `${snapshot.stats.sharksKilled}`],
        ];
        for (const [k, v] of entries) {
          const box = document.createElement('div');
          box.className = 'stat-tile';
          const st = document.createElement('strong');
          st.textContent = v;
          const sp = document.createElement('span');
          sp.textContent = k;
          box.append(st, sp);
          this.goStatsEl.appendChild(box);
        }
        this.goCrewEl.innerHTML = '';
        for (const p of snapshot.players) {
          const chip = document.createElement('span');
          chip.className = 'crew-chip';
          chip.textContent = `${p.name}: 捞${p.caughtCount} · 刺鲨${p.sharkHits}`;
          this.goCrewEl.appendChild(chip);
        }
      }
      return;
    }

    this.gameoverOverlay.classList.add('hidden');
    this.lastGameoverHash = '';

    if (inLobbyModal) {
      this.lobbyOverlay.classList.toggle('hidden', suppressLobbyCard);
      this.hudWrap.classList.add('hidden');
      this.invOverlay.classList.add('hidden');
      this.handbookOverlay.classList.add('hidden');
      this.settingsOverlay.classList.add('hidden');
      this.helpPopover.classList.add('hidden');
      this.rebuildLobbyChars(snapshot.story.unlockedChars);
      const lobbyHash = `${snapshot.phase}|${snapshot.story.unlockedChars.join(',')}|${snapshot.players.map((p) => `${p.id}:${p.name}:${p.charIndex}`).join(',')}`;
      if (lobbyHash !== this.lastLobbyHash) {
        this.lastLobbyHash = lobbyHash;
        this.lobbyCrew.innerHTML = '';
        for (const p of snapshot.players) {
          const chip = document.createElement('span');
          chip.className = 'crew-chip';
          chip.style.borderColor = PALETTE.ink;
          chip.textContent = `${p.name} · ${CHARACTER_NAMES[p.charIndex % CHARACTER_NAMES.length]}`;
          this.lobbyCrew.appendChild(chip);
        }
        this.lobbyStartBtn.textContent =
          snapshot.phase === 'playing' ? '加入正在进行的游戏' : '起航开捞';
      }
      return;
    }

    this.lastLobbyHash = '';
    this.lobbyOverlay.classList.add('hidden');
    this.hudWrap.classList.remove('hidden');

    const timeStr = formatTime(snapshot.elapsed);
    const rInfo = this.currentRoomInfo;
    const maxPlayers = rInfo?.maxPlayers ?? 4;
    const rTitle = rInfo?.title || '';
    const rDesc = rInfo?.description || '';
    const rLock = rInfo?.hasPassword ? 1 : 0;
    const rHost = rInfo?.hostName || '';
    const topHash = `${snapshot.roomCode}|${rTitle}|${rDesc}|${rLock}|${rHost}|${snapshot.players.length}|${maxPlayers}|${timeStr}|${snapshot.tiles.length}|${snapshot.stats.sharksKilled}`;
    if (topHash !== this.lastTopStatsHash) {
      this.lastTopStatsHash = topHash;
      const lockPrefix = rLock ? '加密 ' : '';
      const shortTitle = rTitle.length > 14 ? `${rTitle.slice(0, 14)}…` : rTitle;
      this.roomBadge.className = 'room-stat room-title-badge';
      this.roomBadge.textContent = shortTitle
        ? `${lockPrefix}${shortTitle} · #${snapshot.roomCode}`
        : `${lockPrefix}房间 ${snapshot.roomCode}`;
      const diffLabel = DIFFICULTY_CONFIGS[snapshot.difficulty]?.label ?? snapshot.difficulty;
      this.roomBadge.title = [
        `房间标题：${rTitle || `漂流木筏 #${snapshot.roomCode}`}`,
        `房间号：${snapshot.roomCode}`,
        `描述：${rDesc || '无'}`,
        `加密状态：${rLock ? '已加密' : '公开房间'}`,
        `房主：${rHost || '船长'} · 人数：${snapshot.players.length}/${maxPlayers} · 难度：${diffLabel}`,
      ].join('\n');
      this.playerCountBadge.textContent = `${snapshot.players.length}/${maxPlayers}`;
      this.timerBadge.textContent = timeStr;
      this.tileBadge.textContent = String(snapshot.tiles.length);
      this.sharkBadge.textContent = String(snapshot.stats.sharksKilled);
    }

    const me = snapshot.players.find((p) => p.id === localPlayerId);
    if (!me) return;

    // Honest Downed / Wipe Fixed-Countdown Respawn Bar (never deletes save or destroys room!)
    if (me.downed && snapshot.phase === 'playing') {
      const wipeSec = snapshot.wipeRespawnTimer ?? 0;
      const soloSec = me.respawnTimer ?? 0;
      const displaySec = wipeSec > 0 ? Math.ceil(wipeSec) : Math.ceil(soloSec);
      const isWipe = wipeSec > 0;
      const dHash = `${isWipe ? 'W' : 'S'}|${displaySec}|${snapshot.difficulty}`;
      if (dHash !== this.lastDownedHash) {
        this.lastDownedHash = dHash;
        this.downedBarEl.innerHTML = '';
        const msg = document.createElement('span');
        if (isWipe) {
          msg.textContent = `全员倒地 · ${displaySec} 秒后集体在木筏复活（木筏与云存档完全保留）`;
        } else {
          msg.textContent = `你已倒地 · ${displaySec} 秒后自动在木筏复活（队友可按 [${keybindings.getLabel('interact')}] 救援）`;
        }
        this.downedBarEl.appendChild(msg);
      }
      this.downedBarEl.style.display = 'flex';
      this.downedBarEl.classList.remove('hidden');
    } else if (this.lastDownedHash !== '') {
      this.lastDownedHash = '';
      this.downedBarEl.style.display = 'none';
      this.downedBarEl.classList.add('hidden');
    }

    this.updateVital('hunger', me.hunger, me.bonusHunger);
    this.updateVital('thirst', me.thirst, me.bonusThirst);
    this.updateVital('hp', me.hp, 0);

    // Persistent Build / Expand / Repair / Demolish mode bar with live cost chips
    if (buildMode !== 'none') {
      const isCreative = snapshot.difficulty === 'creative' || Boolean(snapshot.debug?.freeBuild);
      const rotQ = buildRotationQuarter(buildRotation);
      const bHash = `${buildMode}|${snapshot.difficulty}|${isCreative ? 1 : 0}|${rotQ}|${this.slotHash(me.inventory)}`;
      if (bHash !== this.lastBuildBarHash) {
        this.lastBuildBarHash = bHash;
        this.buildModePill.innerHTML = '';

        const header = document.createElement('div');
        header.className = 'bmp-row';
        const title = document.createElement('strong');
        title.className = 'bmp-title';

        const makeFreeChip = () => {
          const sp = document.createElement('span');
          sp.className = 'cost-chip ok';
          sp.textContent = '创意模式 · 免费建造';
          return sp;
        };

        if (buildMode === 'tile') {
          title.textContent = '扩建 / 修复木筏';
          header.appendChild(title);
          const sub = document.createElement('div');
          sub.className = 'bmp-costs';
          if (isCreative) {
            sub.appendChild(makeFreeChip());
          } else {
            const exLbl = document.createElement('span');
            exLbl.className = 'bmp-lbl';
            exLbl.textContent = '扩建:';
            sub.append(exLbl, this.renderCostChips(me.inventory, BUILD_COSTS.foundation_build));
            const rpLbl = document.createElement('span');
            rpLbl.className = 'bmp-lbl';
            rpLbl.textContent = '修复:';
            sub.append(rpLbl, this.renderCostChips(me.inventory, BUILD_COSTS.foundation_repair));
          }
          this.buildModePill.append(header, sub);
        } else if (buildMode === 'demolish') {
          title.textContent = `拆除 / 取消蓝图 · ${DEMOLISH_CONFIG.label}`;
          header.appendChild(title);
          const sub = document.createElement('div');
          sub.className = 'bmp-costs';
          const refText = document.createElement('span');
          refText.className = 'cost-chip warn-chip';
          refText.textContent = `蓝图返还100% · 建筑返还50%（空箱/空网方可拆）`;
          sub.appendChild(refText);
          this.buildModePill.append(header, sub);
        } else if (buildMode === 'triangleTile' || buildMode === 'elevatedTile' || buildMode === 'armor' || buildMode === 'paint') {
          const specialNames: Record<'triangleTile' | 'elevatedTile' | 'armor' | 'paint', string> = {
            triangleTile: '三角地基',
            elevatedTile: '2F 二层楼板',
            armor: '防鲨加固镶边',
            paint: '粉刷地基',
          };
          title.textContent = `建造: ${specialNames[buildMode]}`;
          header.appendChild(title);
          if (buildMode !== 'paint') {
            const sub = document.createElement('div');
            sub.className = 'bmp-costs';
            sub.appendChild(isCreative ? makeFreeChip() : this.renderCostChips(me.inventory, COSTS[buildMode]));
            this.buildModePill.append(header, sub);
          } else {
            this.buildModePill.appendChild(header);
          }
        } else {
          const meta = STATION_META[buildMode];
          title.textContent = `放置: ${meta.name}`;
          header.appendChild(title);
          const sub = document.createElement('div');
          sub.className = 'bmp-costs';
          sub.appendChild(isCreative ? makeFreeChip() : this.renderCostChips(me.inventory, COSTS[buildMode]));
          this.buildModePill.append(header, sub);
        }

        const isRotatableMode =
          buildMode !== 'tile' &&
          buildMode !== 'demolish' &&
          buildMode !== 'triangleTile' &&
          buildMode !== 'elevatedTile' &&
          buildMode !== 'armor' &&
          buildMode !== 'paint';
        if (isRotatableMode && STATION_META[buildMode as StationKind]?.isWall) {
          const hint = document.createElement('span');
          hint.className = 'bmp-lbl';
          hint.textContent = '自动贴齐鼠标所指格边 · 同格四边可连续围角';
          header.appendChild(hint);
        } else if (isRotatableMode) {
          const rotateBtn = document.createElement('button');
          rotateBtn.type = 'button';
          rotateBtn.className = 'ink-btn copy-mini rotate-build-btn';
          rotateBtn.textContent = `旋转 [${keybindings.getLabel('rotateBuild')}] · ${buildFacingLabel(buildRotation)}`;
          rotateBtn.addEventListener('click', () => this.actions.onRotateBuild?.());
          header.appendChild(rotateBtn);
        }

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'ink-btn copy-mini';
        cancelBtn.textContent = `取消 [右键/${keybindings.getLabel('cancel')}]`;
        cancelBtn.addEventListener('click', () => this.actions.onCancelBuildMode());
        header.appendChild(cancelBtn);
      }
      this.buildModePill.style.display = 'flex';
    } else {
      this.buildModePill.style.display = 'none';
      this.lastBuildBarHash = '';
    }

    // Highlight handbook button dot if new research material is in player's bag
    const hasRT = snapshot.tiles.some((t) => t.station === 'researchTable');
    const canResearchNew =
      hasRT &&
      RESEARCH_ITEMS.some(
        (ri) => !snapshot.researched.includes(ri.id) && countItemInSlots(me.inventory, ri.id) >= 1
      );
    if (canResearchNew !== this.lastCanResearch) {
      this.lastCanResearch = canResearchNew;
      this.handbookDot.classList.toggle('hidden', !canResearchNew);
    }

    this.renderHotbar(me, selectedHotbar, buildMode);
    this.updateContextPrompt(snapshot, me);

    // Open inventory / dual-pane chest modal if requested or server opened a chest (small, medium, locker!)
    const chestKey = me.openChestKey;
    const chestTile = chestKey
      ? snapshot.tiles.find(
          (t) =>
            (t.floor === 0 ? `${t.gx},${t.gz}` : `${t.gx},${t.gz}@${t.floor}`) === chestKey &&
            (t.station === 'storageSmall' || t.station === 'storageMedium' || t.station === 'locker')
        )
      : undefined;

    if (this.inventoryOpen || chestTile) {
      this.invOverlay.classList.remove('hidden');
      this.renderInventoryModal(
        me,
        chestTile ? { key: chestKey!, name: STATION_META[chestTile.station!].name, slots: chestTile.chestSlots } : null
      );
    } else {
      this.invOverlay.classList.add('hidden');
    }

    if (this.handbookOpen) {
      this.renderHandbook(snapshot, me);
    }
  }

  private updateVital(key: 'hunger' | 'thirst' | 'hp', value: number, bonus = 0): void {
    const v = Math.max(0, Math.min(100, Math.round(value)));
    const b = Math.max(0, Math.min(100, Math.round(bonus)));
    const isLow = v < 28 && b <= 0;
    const entry = this.vitalRows[key];
    if (this.lastVitalVals[key] !== v || this.lastVitalBonus[key] !== b) {
      this.lastVitalVals[key] = v;
      this.lastVitalBonus[key] = b;
      entry.fill.style.width = `${v}%`;
      entry.bonusFill.style.width = `${b}%`;
      entry.num.textContent = b > 0 ? `${v} +${b}` : `${v}`;
      entry.num.classList.toggle('has-bonus', b > 0);
    }
    if (this.lastVitalLow[key] !== isLow) {
      this.lastVitalLow[key] = isLow;
      entry.row.classList.toggle('low', isLow);
    }
  }

  private slotHash(slots: ReadonlyArray<ContainerSlot>): string {
    return slots
      .map((s) => (s ? `${s.itemId}:${s.qty}:${s.durability ?? ''}:${s.charge ?? ''}` : '_'))
      .join(',');
  }

  private createSlotContents(slot: ContainerSlot): DocumentFragment {
    const frag = document.createDocumentFragment();
    if (!slot) return frag;
    const def = ITEMS[slot.itemId];
    frag.appendChild(cloneCanvas(getItemIconCanvas(slot.itemId)));
    if (def.maxStack > 1 && slot.qty > 1) {
      const qtyEl = document.createElement('span');
      qtyEl.className = 'slot-qty';
      qtyEl.textContent = String(slot.qty);
      frag.appendChild(qtyEl);
    }
    if (slot.charge !== undefined && (slot.itemId === 'batterySimple' || slot.itemId === 'batteryAdv')) {
      const pct = Math.max(0, Math.min(100, slot.charge));
      const wrap = document.createElement('div');
      wrap.className = 'slot-dur';
      const fill = document.createElement('div');
      fill.className = 'slot-dur-fill';
      fill.style.width = `${pct}%`;
      fill.style.background = pct > 40 ? '#7fe0a3' : '#e0895c';
      wrap.appendChild(fill);
      frag.appendChild(wrap);
    } else if (slot.durability !== undefined && slot.maxDurability) {
      const pct = Math.max(0, Math.min(100, (slot.durability / slot.maxDurability) * 100));
      const wrap = document.createElement('div');
      wrap.className = 'slot-dur';
      const fill = document.createElement('div');
      fill.className = 'slot-dur-fill';
      fill.style.width = `${pct}%`;
      fill.style.background =
        pct > 55 ? '#7ea859' : pct > 25 ? '#d9a441' : '#cf4c40';
      wrap.appendChild(fill);
      frag.appendChild(wrap);
    }
    return frag;
  }

  private renderHotbar(me: PlayerState, selectedHotbar: number, buildMode: BuildMode): void {
    const hash = `${selectedHotbar}|${buildMode}|${this.slotHash(
      me.inventory.slice(0, CONTAINER_CONFIG.HOTBAR_SLOTS)
    )}`;
    if (hash === this.lastHotbarHash) return;
    this.lastHotbarHash = hash;

    this.hotbarGrid.innerHTML = '';
    for (let i = 0; i < CONTAINER_CONFIG.HOTBAR_SLOTS; i++) {
      const slot = me.inventory[i];
      const btn = document.createElement('button');
      btn.className = `slot-btn slot-item${i === selectedHotbar && buildMode === 'none' ? ' active' : ''}`;
      const keyLbl = keybindings.getLabel(HOTBAR_ACTION_IDS[i]);
      btn.title = slot
        ? `${ITEMS[slot.itemId].name}${
            slot.durability !== undefined ? ` (${slot.durability}/${slot.maxDurability})` : ` ×${slot.qty}`
          }`
        : `快捷栏 ${keyLbl}`;
      const keyEl = document.createElement('span');
      keyEl.className = 'slot-key';
      keyEl.textContent = keyLbl;
      btn.appendChild(keyEl);
      if (slot) btn.appendChild(this.createSlotContents(slot));
      btn.addEventListener('click', () => {
        btn.blur();
        this.actions.onSelectHotbar(i);
      });
      this.hotbarGrid.appendChild(btn);
    }
  }

  private buildInteractiveSlotEl(
    slot: ContainerSlot,
    ref: ContainerRef,
    index: number,
    isHotbar = false
  ): HTMLButtonElement {
    const el = document.createElement('button');
    el.type = 'button';
    const isPicked =
      this.pickedSource &&
      this.pickedSource.ref.kind === ref.kind &&
      this.pickedSource.ref.tileKey === ref.tileKey &&
      this.pickedSource.index === index;
    el.className = `inv-slot${isPicked ? ' picked' : ''}${isHotbar ? ' is-hotbar' : ''}`;
    el.draggable = Boolean(slot);
    if (slot) {
      el.title = `${ITEMS[slot.itemId].name}${
        slot.durability !== undefined
          ? ` · 耐久 ${slot.durability}/${slot.maxDurability}`
          : ` ×${slot.qty}/${ITEMS[slot.itemId].maxStack}`
      }`;
      el.appendChild(this.createSlotContents(slot));
      if (isHotbar) {
        const keyEl = document.createElement('span');
        keyEl.className = 'slot-key';
        keyEl.textContent = keybindings.getLabel(HOTBAR_ACTION_IDS[index]);
        el.appendChild(keyEl);
      }
    }

    // Left-click: pick up / move / swap (Shift+click equips armor/backpack if no chest open, else quick transfer!)
    el.addEventListener('click', (e) => {
      if (e.shiftKey && slot) {
        this.pickedSource = null;
        if (ref.kind === 'player' && ITEMS[slot.itemId].equipSlot && this.invChestPane.classList.contains('hidden')) {
          this.actions.onEquipItem(index);
        } else {
          this.actions.onInvQuickTransfer(ref, index);
        }
        this.lastInvHash = '';
        return;
      }
      if (!this.pickedSource) {
        if (slot) {
          this.pickedSource = { ref, index };
          this.lastInvHash = '';
        }
      } else {
        const src = this.pickedSource;
        this.pickedSource = null;
        if (!(src.ref.kind === ref.kind && src.ref.tileKey === ref.tileKey && src.index === index)) {
          this.actions.onInvMove(src.ref, src.index, ref, index);
        }
        this.lastInvHash = '';
      }
    });

    // Double-click equips armor/backpack when no chest is open, else quick transfer
    el.addEventListener('dblclick', () => {
      if (!slot) return;
      this.pickedSource = null;
      if (ref.kind === 'player' && ITEMS[slot.itemId].equipSlot && this.invChestPane.classList.contains('hidden')) {
        this.actions.onEquipItem(index);
      } else {
        this.actions.onInvQuickTransfer(ref, index);
      }
      this.lastInvHash = '';
    });

    // Right-click opens slot action menu (split / drop whole stack / drop 1)
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!slot) return;
      this.pickedSource = null;
      this.openSlotContextMenu(e, slot, ref, index);
    });

    // HTML5 drag-and-drop
    el.addEventListener('dragstart', (e) => {
      if (!slot) {
        e.preventDefault();
        return;
      }
      this.dragSource = { ref, index };
      e.dataTransfer?.setData('text/plain', String(index));
    });
    el.addEventListener('dragover', (e) => {
      e.preventDefault();
      el.classList.add('drag-over');
    });
    el.addEventListener('dragleave', () => {
      el.classList.remove('drag-over');
    });
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      el.classList.remove('drag-over');
      if (!this.dragSource) return;
      const src = this.dragSource;
      this.dragSource = null;
      this.pickedSource = null;
      if (!(src.ref.kind === ref.kind && src.ref.tileKey === ref.tileKey && src.index === index)) {
        this.actions.onInvMove(src.ref, src.index, ref, index);
      }
      this.lastInvHash = '';
    });
    el.addEventListener('dragend', () => {
      this.dragSource = null;
    });

    return el;
  }

  private renderInventoryModal(
    me: PlayerState,
    chest: { key: string; name: string; slots: ContainerSlot[] } | null
  ): void {
    const eqOrder: ReadonlyArray<{ slot: EquipSlot; label: string }> = [
      { slot: 'head', label: '头部' },
      { slot: 'body', label: '身体' },
      { slot: 'legs', label: '腿部' },
      { slot: 'back', label: '背部' },
      { slot: 'feet', label: '脚部' },
      { slot: 'accessory', label: '饰品' },
    ];
    const eqHash = eqOrder.map((e) => me.equipment[e.slot]?.itemId ?? '_').join(',');
    const pHash = this.pickedSource
      ? `${this.pickedSource.ref.kind}:${this.pickedSource.ref.tileKey ?? ''}:${this.pickedSource.index}`
      : '';
    const hash = `${pHash}|EQ:${eqHash}|LEN:${me.inventory.length}|${this.slotHash(me.inventory)}|CH:${chest ? chest.key + ':' + this.slotHash(chest.slots) : 'none'}`;
    if (hash === this.lastInvHash) return;
    this.lastInvHash = hash;

    const backpackCount = Math.max(CONTAINER_CONFIG.BACKPACK_SLOTS, me.inventory.length - CONTAINER_CONFIG.HOTBAR_SLOTS);
    this.invBpLabel.textContent = `背包 (${backpackCount}格)`;
    this.invChestPane.classList.toggle('hidden', !chest);
    this.invCard.classList.toggle('dual-pane', Boolean(chest));
    this.invTitle.textContent = chest
      ? `${chest.name} (${chest.slots.length}格) · 左侧背包与装备 / 右侧储物`
      : `随身背包 (${backpackCount}格 + 10格快捷栏 + 6装备槽)`;

    const playerRef: ContainerRef = { kind: 'player' };
    this.invBackpackGrid.innerHTML = '';
    for (let i = CONTAINER_CONFIG.HOTBAR_SLOTS; i < me.inventory.length; i++) {
      this.invBackpackGrid.appendChild(this.buildInteractiveSlotEl(me.inventory[i], playerRef, i, false));
    }

    this.invHotbarGrid.innerHTML = '';
    for (let i = 0; i < CONTAINER_CONFIG.HOTBAR_SLOTS; i++) {
      this.invHotbarGrid.appendChild(this.buildInteractiveSlotEl(me.inventory[i], playerRef, i, true));
    }

    // 6 Clickable Equipment Slots (click to equip picked item or unequip existing!)
    this.invEquipGrid.innerHTML = '';
    for (const { slot, label } of eqOrder) {
      const item = me.equipment[slot];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `equip-slot${item ? ' equipped' : ''}`;
      btn.dataset.equipSlot = slot;
      btn.title = item
        ? `${label}: ${ITEMS[item.itemId].name} (点击卸下)`
        : `${label}: 空槽位 (双击/Shift点击装备，或先选中背包装备再点此槽位)`;

      if (item) {
        btn.appendChild(cloneCanvas(getItemIconCanvas(item.itemId)));
        const nm = document.createElement('span');
        nm.className = 'equip-slot-name';
        nm.textContent = ITEMS[item.itemId].shortName;
        btn.appendChild(nm);
      } else {
        const lbl = document.createElement('span');
        lbl.className = 'equip-slot-lbl';
        lbl.textContent = label;
        btn.appendChild(lbl);
      }

      btn.addEventListener('click', () => {
        if (this.pickedSource && this.pickedSource.ref.kind === 'player') {
          const picked = me.inventory[this.pickedSource.index];
          if (picked && ITEMS[picked.itemId].equipSlot === slot) {
            this.actions.onEquipItem(this.pickedSource.index);
            this.pickedSource = null;
            this.lastInvHash = '';
            return;
          }
        }
        if (item) {
          this.actions.onUnequipItem(slot);
          this.lastInvHash = '';
        }
      });
      this.invEquipGrid.appendChild(btn);
    }

    if (chest) {
      this.invChestLabel.textContent = `${chest.name} (${chest.slots.length}格 · 联机同步)`;
      // 按格数选择列数：12 格 4 列 / 20 格 5 列 / 32 格 8 列，避免大柜竖排撑爆弹窗
      const chestCols = chest.slots.length > 20 ? 'grid-8' : chest.slots.length > 12 ? 'grid-5' : 'grid-4';
      this.invChestGrid.className = `inv-grid ${chestCols}`;
      const chestRef: ContainerRef = { kind: 'chest', tileKey: chest.key };
      this.invChestGrid.innerHTML = '';
      for (let i = 0; i < chest.slots.length; i++) {
        this.invChestGrid.appendChild(this.buildInteractiveSlotEl(chest.slots[i], chestRef, i, false));
      }
    }
  }

  private renderCostChips(
    slots: ReadonlyArray<ContainerSlot>,
    cost: ResourceCost,
    dependencyJump = true
  ): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'hb-cost-chips';
    for (const [id, need] of Object.entries(cost) as Array<[ItemId, number]>) {
      if (need <= 0) continue;
      const have = countItemInSlots(slots, id);
      wrap.appendChild(this.makeCostChipElement(id, have, need, dependencyJump));
    }
    return wrap;
  }

  private renderRequirementChips(
    requirements: ReadonlyArray<CraftQueueRequirement>,
    dependencyJump = true
  ): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'hb-cost-chips';
    for (const req of requirements) {
      wrap.appendChild(this.makeCostChipElement(req.itemId, req.have, req.need, dependencyJump));
    }
    return wrap;
  }

  private makeCostChipElement(
    itemId: ItemId,
    have: number,
    need: number,
    dependencyJump: boolean
  ): HTMLElement {
    const ok = have >= need;
    const chip = document.createElement('span');
    chip.className = `cost-chip${ok ? ' ok' : ' missing'}`;
    chip.textContent = `${ITEMS[itemId].name} ${have}/${need}`;
    const target = dependencyJump ? resolveCraftDependency(itemId) : null;
    if (target) {
      chip.classList.add('dep-chip');
      chip.title =
        target.kind === 'craft'
          ? `点击跳转到制作「${target.name}」的配方按钮`
          : `点击跳转到建造「${STATION_META[target.stationKind].name}」${target.kind === 'smelter' ? '炼制' : '制作'}该材料`;
      chip.setAttribute('role', 'button');
      chip.tabIndex = 0;
      chip.dataset.depItem = itemId;
      const activate = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        this.jumpToDependency(itemId);
      };
      chip.addEventListener('click', activate);
      chip.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') activate(e);
      });
    }
    return chip;
  }

  private saveCraftQueue(): void {
    try {
      window.localStorage?.setItem(CRAFT_QUEUE_STORAGE_KEY, JSON.stringify(this.craftQueue));
    } catch {
      // Storage may be unavailable (private mode); queue still works in-memory.
    }
  }

  private updateCraftQueue(next: CraftQueueEntry[]): void {
    this.craftQueue = next;
    this.saveCraftQueue();
    this.lastHandbookHash = '';
  }

  private syncHandbookTabButtons(): void {
    this.hbTabBtns.forEach((btn, id) => btn.classList.toggle('active', id === this.handbookTab));
  }

  private prepareHandbookJump(tab: HandbookTab): void {
    if (!this.handbookOpen) {
      this.openHandbook(tab);
    } else {
      this.handbookTab = tab;
      this.syncHandbookTabButtons();
      this.handbookOverlay.classList.remove('hidden');
    }
    this.hbSubCat[tab] = 'all';
    this.hbOnlyCraftable[tab] = false;
    this.hbSearchQuery[tab] = '';
    this.syncHbToolbarFromState();
    this.lastHandbookHash = '';
  }

  private jumpToCraftRecipe(recipeId: string, label?: string): void {
    const rec = CRAFT_RECIPES.find((r) => r.id === recipeId);
    if (!rec) return;
    this.prepareHandbookJump('craft');
    this.hbHighlightKey = `craft:${rec.id}`;
    this.lastHandbookHash = '';
    this.showToast(`已跳转到「${label ?? rec.name}」的制作配方`, 'info');
  }

  private jumpToDependency(itemId: ItemId): void {
    const target = resolveCraftDependency(itemId);
    if (!target) return;
    if (target.kind === 'craft') {
      this.jumpToCraftRecipe(target.recipeId, target.name);
      return;
    }
    this.prepareHandbookJump('build');
    this.hbHighlightKey = `build:${target.stationKind}`;
    this.lastHandbookHash = '';
    const actionText = target.kind === 'smelter' ? '炼制' : '制作';
    this.showToast(
      `「${ITEMS[itemId].name}」需在${STATION_META[target.stationKind].name}${actionText}，已跳转到建造设施`,
      'info'
    );
  }

  private applyHandbookHighlight(tab: HandbookTab): void {
    const key = this.hbHighlightKey;
    if (!key || !key.startsWith(`${tab}:`)) return;
    const want = key.slice(tab.length + 1);
    const nodes = this.handbookBody.querySelectorAll<HTMLElement>('[data-hb-highlight]');
    for (const el of nodes) {
      if (el.dataset.hbHighlight !== want) continue;
      el.classList.add('hb-jump-target');
      try {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch {
        // Older browsers / headless DOM may not implement scrollIntoView options.
      }
    }
  }

  private updateContextPrompt(snapshot: GameSnapshot, me: PlayerState): void {
    let prompt = '';
    let smelterTile: { gx: number; gz: number } | null = null;
    const hasFuel = findAvailableFuel(me.inventory) !== null;
    const hasMeat = countItemInSlots(me.inventory, 'rawMeat') > 0;
    const eKey = keybindings.getLabel('interact');
    const fKey = keybindings.getLabel('eatFood');
    const pTile = worldToTile(me.x, me.z);
    let hasBaseHere = false;
    let hasUpperHere = false;
    for (const t of snapshot.tiles) {
      if (t.gx !== pTile.gx || t.gz !== pTile.gz) continue;
      if (t.floor === 0) hasBaseHere = true;
      else hasUpperHere = true;
    }
    const canUseStairs = !me.inWater && !me.diving && !me.downed && hasBaseHere && hasUpperHere;

    if (me.downed) {
      prompt = `你倒下了! 等待队友按 [${eKey}] 抱起搬到床上救援`;
    } else if (me.carryingPlayerId) {
      const nearBed = snapshot.tiles.some(
        (t) =>
          t.floor === (me.floor ?? 0) &&
          (t.station === 'bedSimple' || t.station === 'hammock') &&
          Math.hypot(tileToWorld(t.gx, t.gz).x - me.x, tileToWorld(t.gx, t.gz).z - me.z) <= 2.65
      );
      prompt = nearBed
        ? `[${eKey}] 将倒地队友放到床上无损救起！`
        : `正抱着倒地队友 · 靠近简易床/吊床按 [${eKey}] 救援`;
    } else if (!me.openChestKey) {
      const downedAlly = snapshot.players.find(
        (p) => p.id !== me.id && p.downed && Math.hypot(p.x - me.x, p.z - me.z) <= 2.4
      );
      if (downedAlly) {
        prompt = `[${eKey}] 抱起倒地队友 ${downedAlly.name}（搬到床上救援）`;
      } else {
        let bestD = 2.65;
        for (const t of snapshot.tiles) {
          if (!t.station) continue;
          if (t.station === 'stairs') {
            if (!canUseStairs) continue;
          } else if (t.floor !== (me.floor ?? 0)) {
            continue;
          }
          const wc = tileToWorld(t.gx, t.gz);
          const d = Math.hypot(wc.x - me.x, wc.z - me.z);
          if (d > bestD) continue;

          if (t.station === 'storageSmall' || t.station === 'storageMedium' || t.station === 'locker') {
            prompt = `[${eKey}] 打开${STATION_META[t.station].name} (${t.chestSlots.length}格双栏)`;
            bestD = d;
          } else if (t.station === 'researchTable') {
            prompt = `[${eKey}] 打开研究台 · 提交材料解锁蓝图`;
            bestD = d;
          } else if ((t.station === 'net' || t.station === 'netAdv') && t.stationCount > 0) {
            const cap = t.station === 'netAdv' ? ECONOMY_CONFIG.NET_ADV_CAPACITY : ECONOMY_CONFIG.NET_CAPACITY;
            prompt = `[${eKey}] 收网 (${t.stationCount}/${cap})`;
            bestD = d;
          } else if (t.station === 'grill') {
            if (t.stationState === 'ready') {
              prompt = `[${eKey}] 取出烤肉`;
              bestD = d;
            } else if (t.stationState === 'idle') {
              prompt = !hasMeat
                ? '烤架空闲 · 缺少生肉'
                : !hasFuel
                  ? `烤架空闲 · 需燃料 (${formatFuelOptionsText()})`
                  : `[${eKey}] 放生肉开烤 (耗 ${formatFuelOptionsText()})`;
              bestD = d;
            }
          } else if (t.station === 'grillAdv' || t.station === 'electricGrill') {
            if (t.stationState === 'ready') {
              prompt = `[${eKey}] 取出烤肉 (${t.stationCount}份)`;
              bestD = d;
            } else if (t.stationCount < 2) {
              prompt =
                t.station === 'electricGrill' && t.stationBattery <= 0
                  ? `[${eKey}] 手持电池装入电动烤架`
                  : !hasMeat
                    ? `${STATION_META[t.station].name} · 缺少生肉`
                    : t.station === 'grillAdv' && t.stationState === 'idle' && !hasFuel
                      ? `高级烤架 · 需燃料 (${formatFuelOptionsText()})`
                      : `[${eKey}] 加肉烤制 (${t.stationCount}/2)`;
              bestD = d;
            }
          } else if (t.station === 'purifier' || t.station === 'purifierAdv' || t.station === 'electricPurifier') {
            if (t.stationState === 'ready' || t.stationWater >= 30) {
              prompt = `[${eKey}] 接取或饮用淡水`;
              bestD = d;
            } else if (t.station === 'electricPurifier' && t.stationBattery <= 0) {
              prompt = `[${eKey}] 手持电池装入电动净水器`;
              bestD = d;
            } else if (t.stationState === 'idle' && t.station === 'purifier') {
              const hasSalt = me.inventory.some(
                (s) => s && (s.itemId === 'cupSalt' || s.itemId === 'bottleSalt' || s.itemId === 'canteenSalt')
              );
              prompt = !hasSalt
                ? '净水器 · 请先到海边装满海水再倒入'
                : !hasFuel
                  ? `净水器 · 需燃料 (${formatFuelOptionsText()})`
                  : `[${eKey}] 倒入海水开始蒸馏 (耗 ${formatFuelOptionsText()})`;
              bestD = d;
            }
          } else if (t.station === 'smelter' || t.station === 'electricSmelter') {
            if (t.stationState === 'ready') {
              const recId = t.stationRecipe;
              const name =
                recId && recId in SMELTER_RECIPES
                  ? SMELTER_RECIPES[recId as keyof typeof SMELTER_RECIPES].name
                  : '金属锭';
              prompt = `[${eKey}] 取出 ${name}`;
              bestD = d;
              smelterTile = null;
            } else if (t.station === 'electricSmelter' && t.stationBattery <= 0) {
              prompt = `[${eKey}] 手持电池装入电动熔炉`;
              bestD = d;
            } else if (t.stationState === 'idle') {
              prompt = `[${eKey}] 启动熔炉 或点击下方选择配方`;
              bestD = d;
              smelterTile = { gx: t.gx, gz: t.gz };
            }
          } else if (t.station === 'sail') {
            prompt = `[${eKey}] 调整船帆受风角度`;
            bestD = d;
          } else if (t.station === 'steeringWheel') {
            prompt = `[${eKey}] 转动舵轮 · 整船转向 90°`;
            bestD = d;
          } else if (t.station === 'anchorThrow' || t.station === 'anchorStationary' || t.station === 'anchorAdv') {
            prompt = `[${eKey}] ${t.stationToggle ? '起锚启航' : '抛锚锁定位置'}`;
            bestD = d;
          } else if (t.station === 'engine') {
            prompt = `[${eKey}] ${t.stationToggle ? '关闭引擎' : '加油并启动引擎'} (燃料 ${Math.round(t.stationFuel)}%)`;
            bestD = d;
          } else if (t.station === 'engineControls') {
            prompt = `[${eKey}] 打开引擎控制器`;
            bestD = d;
          } else if (t.station === 'receiver') {
            prompt = t.stationBattery <= 0 ? `[${eKey}] 手持电池装入雷达接收器` : `[${eKey}] 打开雷达接收器`;
            bestD = d;
          } else if (t.station === 'cookingPot') {
            prompt = t.stationState === 'ready' ? `[${eKey}] 盛出黄金料理` : `[${eKey}] 打开烹饪锅`;
            bestD = d;
          } else if (t.station === 'juicer') {
            prompt = t.stationState === 'ready' ? `[${eKey}] 取出黄金饮品` : `[${eKey}] 打开榨汁机`;
            bestD = d;
          } else if (t.station === 'paintMill') {
            prompt =
              t.stationState === 'ready'
                ? `[${eKey}] 取出研磨颜料`
                : t.stationState === 'idle'
                  ? `[${eKey}] 投入鲜花研磨颜料`
                  : '油漆磨坊 · 航行中自动研磨';
            bestD = d;
          } else if (t.station === 'biofuelRefiner' || t.station === 'biofuelRefinerAdv') {
            prompt =
              t.stationState === 'ready'
                ? `[${eKey}] 取出生物燃料`
                : `[${eKey}] 投入蜂蜜罐+生食/头骨提炼燃油`;
            bestD = d;
          } else if (t.station === 'biofuelTank') {
            prompt = `[${eKey}] 注入生物燃料 (${Math.round(t.stationFuel)}%)`;
            bestD = d;
          } else if (t.station === 'waterTank') {
            prompt = `[${eKey}] 倒入淡水储水 (${Math.round(t.stationWater)}%)`;
            bestD = d;
          } else if (t.station === 'batteryCharger' || t.station === 'windTurbine') {
            const hasBat = t.stationLabel === 'batterySimple' || t.stationLabel === 'batteryAdv';
            prompt = hasBat
              ? `[${eKey}] 取出充电电池 (${Math.round(t.stationBattery)}%)`
              : `[${eKey}] 手持电池放入${STATION_META[t.station].name}充电`;
            bestD = d;
          } else if (t.station === 'recycler') {
            prompt =
              t.stationState === 'ready'
                ? `[${eKey}] 取出垃圾方块`
                : t.stationBattery <= 0
                  ? `[${eKey}] 手持电池装入回收机`
                  : `[${eKey}] 投入 5 份废料压制垃圾方块`;
            bestD = d;
          } else if (t.station === 'sprinkler') {
            prompt = t.stationBattery <= 0 ? `[${eKey}] 手持电池装入洒水器` : `洒水器运转中 (电量 ${Math.round(t.stationBattery)}%)`;
            bestD = d;
          } else if (t.station === 'plotSmall' || t.station === 'plotMedium' || t.station === 'plotLarge' || t.station === 'plotTree') {
            prompt =
              t.crop && t.crop.growth >= 1
                ? `[${eKey}] 采摘收获作物`
                : t.crop
                  ? `[${eKey}] 手持淡水容器浇水 (成长 ${Math.round(t.crop.growth * 100)}%)`
                  : `[${eKey}] 手持种子播种`;
            bestD = d;
          } else if (t.station === 'plotGrass') {
            prompt = `[${eKey}] 手持淡水容器浇灌草地 (湿度 ${Math.round(t.stationWater)}%)`;
            bestD = d;
          } else if (t.station === 'beehive' && t.stationCount > 0) {
            prompt = `[${eKey}] 收获蜂巢 ×${t.stationCount}`;
            bestD = d;
          } else if (t.station === 'birdNest' && t.stationCount > 0) {
            prompt = `[${eKey}] 收获鸟蛋与羽毛`;
            bestD = d;
          } else if (t.station === 'stairs') {
            prompt = `[${eKey}] 或 [V] ${me.floor === 0 ? '上 2F 楼板' : '下 1F 主甲板'}`;
            bestD = d;
          } else if (t.station === 'wallDoor') {
            prompt = `[${eKey}] ${t.stationToggle ? '关闭木门' : '打开木门'}`;
            bestD = d;
          } else if (t.station === 'ziplinePost' && t.stationLinkKey) {
            prompt = `[${eKey}] 乘滑索穿梭`;
            bestD = d;
          } else if (t.station === 'bedSimple' || t.station === 'hammock') {
            prompt = `[${eKey}] 夜晚睡觉跳过黑夜`;
            bestD = d;
          } else if (t.station === 'sign') {
            prompt = `[${eKey}] 编辑木牌文字`;
            bestD = d;
          }
        }
        // Edge-based wall doors
        for (const t of snapshot.tiles) {
          if (t.floor !== (me.floor ?? 0)) continue;
          for (const entry of getEdgeWallEntries(t)) {
            if (entry.wall.kind !== 'wallDoor') continue;
            const seg = getWallSegmentCenter(t.gx, t.gz, entry.edge);
            const d = Math.hypot(seg.cx - me.x, seg.cz - me.z);
            if (d > bestD) continue;
            prompt = `[${eKey}] ${entry.wall.toggle ? '关闭木门' : '打开木门'}`;
            bestD = d;
          }
        }
      }
      if (!prompt && me.inWater) {
        const diveKey = keybindings.getLabel('dive');
        const nearReef = snapshot.islands.some((isl) => {
          const { lx, lz } = oceanWorldToLocal(
            isl.wx,
            isl.wz,
            snapshot.nav.raftX,
            snapshot.nav.raftZ,
            snapshot.nav.raftHeading
          );
          return Math.hypot(lx - me.x, lz - me.z) <= isl.radius + 14;
        });
        if (me.diving) {
          prompt =
            me.oxygen < 35
              ? `[${diveKey}] 氧气不足！立即上浮换气`
              : nearReef
                ? `[${eKey}] 或持钩左键采集海底资源 · [${diveKey}] 上浮`
                : `[${diveKey}] 浮出水面`;
        } else if (nearReef) {
          prompt = `[${diveKey}] 下潜探索海底礁石资源`;
        }
      }
      if (!prompt && me.hunger < 45 && hasMeat) {
        prompt = `[${fKey}] 吃生肉 (+12饱食)`;
      }
    }

    if (prompt) {
      if (this.lastContextText !== prompt) {
        this.lastContextText = prompt;
        this.contextPill.textContent = prompt;
      }
      if (!this.lastContextVisible) {
        this.lastContextVisible = true;
        this.contextPill.style.display = 'block';
      }
    } else if (this.lastContextVisible) {
      this.lastContextVisible = false;
      this.lastContextText = '';
      this.contextPill.style.display = 'none';
    }

    if (smelterTile) {
      const hash = `${smelterTile.gx},${smelterTile.gz}:${countItemInSlots(me.inventory, 'metalOre')},${countItemInSlots(me.inventory, 'copperOre')},${countItemInSlots(me.inventory, 'sand')},${countItemInSlots(me.inventory, 'wood')}`;
      if (hash !== this.lastSmelterBarHash) {
        this.lastSmelterBarHash = hash;
        this.smelterQuickBar.innerHTML = '';
        for (const rid of SMELTER_RECIPE_ORDER) {
          const rec = SMELTER_RECIPES[rid];
          const afford = canAffordSlots(me.inventory, rec.input);
          const b = document.createElement('button');
          b.className = `ink-btn smelter-btn${afford ? '' : ' disabled'}`;
          b.disabled = !afford;
          b.textContent = `${rec.name} (${formatCostCompact(rec.input)} · ${rec.duration}s)`;
          const gx = smelterTile.gx;
          const gz = smelterTile.gz;
          b.addEventListener('click', () => {
            this.actions.onSelectSmelterRecipe(gx, gz, rid);
          });
          this.smelterQuickBar.appendChild(b);
        }
      }
      this.smelterQuickBar.style.display = 'flex';
    } else {
      this.smelterQuickBar.style.display = 'none';
      this.lastSmelterBarHash = '';
    }
  }

  private getStationThumbCanvas(kind: StationKind): HTMLCanvasElement {
    let base = this.hbStationThumbCache.get(kind);
    if (!base) {
      base = renderStationBuffer(kind, { phase: 'idle', frame: 0, toggle: kind === 'sail' }).toCanvas(1);
      this.hbStationThumbCache.set(kind, base);
    }
    return cloneCanvas(base, 'pixel-icon hb-icon');
  }

  private syncHbToolbarFromState(): void {
    const tab = this.handbookTab;
    const activeSub = this.hbSubCat[tab];
    const cats: ReadonlyArray<{ id: string; label: string }> =
      tab === 'craft'
        ? CRAFT_SUB_CATEGORIES
        : tab === 'build'
          ? BUILD_SUB_CATEGORIES
          : tab === 'research'
            ? RESEARCH_SUB_CATEGORIES
            : tab === 'codex'
              ? CODEX_SUB_CATEGORIES
              : GUIDE_SUB_CATEGORIES;

    this.hbSubCatRow.innerHTML = '';
    for (const cat of cats) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `hb-subcat-pill${activeSub === cat.id ? ' active' : ''}`;
      btn.textContent = cat.label;
      btn.addEventListener('click', () => {
        this.hbSubCat[tab] = cat.id;
        this.lastHandbookHash = '';
        this.syncHbToolbarFromState();
      });
      this.hbSubCatRow.appendChild(btn);
    }

    const q = this.hbSearchQuery[tab];
    if (this.hbSearchInput.value !== q) this.hbSearchInput.value = q;
    this.hbSearchClearBtn.style.display = q ? 'inline-flex' : 'none';
    const only = this.hbOnlyCraftable[tab];
    this.hbOnlyCraftableInput.checked = only;
    this.hbOnlyCraftableLabel.classList.toggle('checked', only);
    this.hbOnlyCraftableLabel.style.display =
      tab === 'research' || tab === 'codex' || tab === 'guide' ? 'none' : 'inline-flex';
    this.hbSearchInput.style.display = tab === 'guide' ? 'none' : '';
    this.hbSearchClearBtn.style.display = tab !== 'guide' && q ? 'inline-flex' : 'none';
    this.lastHbToolbarTab = tab;
  }

  private matchesHandbookSearch(query: string, fields: ReadonlyArray<string | undefined>): boolean {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      if (f && f.toLowerCase().includes(q)) return true;
    }
    return false;
  }

  private appendHandbookEmptyState(tab: HandbookTab): void {
    const empty = document.createElement('div');
    empty.className = 'hb-empty';
    const txt = document.createElement('span');
    txt.textContent = '没有匹配的配方，试试清空搜索或切换分类';
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'ink-btn copy-mini';
    reset.textContent = '重置筛选';
    reset.addEventListener('click', () => {
      this.hbSubCat[tab] = 'all';
      this.hbOnlyCraftable[tab] = false;
      this.hbSearchQuery[tab] = '';
      this.syncHbToolbarFromState();
      this.lastHandbookHash = '';
    });
    empty.append(txt, reset);
    this.handbookBody.appendChild(empty);
  }

  private renderCraftQueuePanel(
    me: PlayerState,
    snapshot: GameSnapshot,
    isCreative: boolean
  ): void {
    const plan = computeCraftQueuePlan(this.craftQueue, me.inventory, {
      isCreative,
      researched: snapshot.researched,
      unlockedBlueprints: snapshot.unlockedBlueprints,
    });
    const panel = document.createElement('div');
    panel.className = 'hb-craft-queue hb-full-span';

    const head = document.createElement('div');
    head.className = 'hb-queue-head';
    const title = document.createElement('strong');
    title.className = 'hb-queue-title';
    title.textContent = `制造缓冲队列（${plan.totalQty} 件）`;
    const summary = document.createElement('span');
    summary.className = `hb-queue-summary${plan.totalQty > 0 && plan.deficits.length === 0 ? ' ready' : ''}`;
    summary.textContent = formatCraftQueueSummary(plan);
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'ink-btn copy-mini';
    clearBtn.textContent = '清空队列';
    clearBtn.disabled = plan.entries.length === 0;
    clearBtn.addEventListener('click', () => {
      this.updateCraftQueue([]);
    });
    head.append(title, summary, clearBtn);
    panel.appendChild(head);

    if (plan.entries.length > 0) {
      const totalRow = document.createElement('div');
      totalRow.className = 'hb-queue-total';
      const totalLbl = document.createElement('span');
      totalLbl.className = 'hb-queue-total-label';
      totalLbl.textContent = '队列合计材料:';
      totalRow.append(totalLbl, this.renderCostChips(me.inventory, plan.totalCost, true));
      panel.appendChild(totalRow);

      const list = document.createElement('div');
      list.className = 'hb-queue-list';
      for (const entry of plan.entries) {
        const rec = entry.recipe;
        const row = document.createElement('div');
        row.className = `hb-queue-row${entry.craftable ? ' ready' : entry.unlocked ? '' : ' locked'}`;
        row.dataset.queueRecipeId = rec.id;
        row.appendChild(cloneCanvas(getItemIconCanvas(rec.outputItem), 'pixel-icon hb-icon hb-queue-icon'));

        const info = document.createElement('div');
        info.className = 'hb-info hb-queue-info';
        const nameBtn = document.createElement('button');
        nameBtn.type = 'button';
        nameBtn.className = 'hb-queue-name';
        nameBtn.textContent = `${rec.name} ×${entry.qty}`;
        nameBtn.title = '点击定位到该配方卡片';
        nameBtn.addEventListener('click', () => this.jumpToCraftRecipe(rec.id, rec.name));
        const status = document.createElement('div');
        status.className = `hb-queue-status${entry.craftable ? ' ready' : ''}`;
        status.textContent = !entry.unlocked
          ? '需先研究解锁蓝图'
          : entry.craftable
            ? '材料齐备 · 可制作'
            : `还差 ${formatDeficitsShort(entry.deficits)}`;
        info.append(nameBtn, status, this.renderRequirementChips(entry.requirements, true));
        row.appendChild(info);

        const actions = document.createElement('div');
        actions.className = 'hb-queue-actions';
        const decBtn = document.createElement('button');
        decBtn.type = 'button';
        decBtn.className = 'ink-btn copy-mini hb-queue-step';
        decBtn.textContent = '−';
        decBtn.title = '减少 1 个';
        decBtn.addEventListener('click', () => {
          this.updateCraftQueue(setCraftQueueQty(this.craftQueue, rec.id, entry.qty - 1));
        });
        const incBtn = document.createElement('button');
        incBtn.type = 'button';
        incBtn.className = 'ink-btn copy-mini hb-queue-step';
        incBtn.textContent = '+';
        incBtn.title = '增加 1 个';
        incBtn.addEventListener('click', () => {
          this.updateCraftQueue(addCraftQueueEntry(this.craftQueue, rec.id, 1));
        });
        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'ink-btn copy-mini';
        rmBtn.textContent = '移除';
        rmBtn.title = '从缓冲队列移除';
        rmBtn.addEventListener('click', () => {
          this.updateCraftQueue(removeCraftQueueEntry(this.craftQueue, rec.id));
        });
        const craftBtn = document.createElement('button');
        craftBtn.type = 'button';
        craftBtn.className = `ink-btn copy-mini hb-queue-craft${entry.craftable ? ' primary' : ' btn-disabled'}`;
        craftBtn.textContent = entry.craftable ? '制作 1' : '缺料';
        craftBtn.setAttribute('aria-disabled', String(!entry.craftable));
        craftBtn.addEventListener('click', () => {
          if (!entry.unlocked) {
            sound.playReject();
            this.showToast(`${rec.name} 尚未解锁，请先在研究台研究!`, 'error');
            return;
          }
          if (!entry.craftable) {
            sound.playReject();
            this.replayShake(row);
            this.showToast(`无法制作 ${rec.name} · 还差 ${formatDeficitsShort(entry.deficits)}`, 'error');
            return;
          }
          this.actions.onCraft(rec.id);
          this.updateCraftQueue(setCraftQueueQty(this.craftQueue, rec.id, entry.qty - 1));
        });
        actions.append(decBtn, incBtn, rmBtn, craftBtn);
        row.appendChild(actions);
        list.appendChild(row);
      }
      panel.appendChild(list);
    }

    this.handbookBody.appendChild(panel);
  }

  private renderHandbook(snapshot: GameSnapshot, me: PlayerState): void {
    const tab = this.handbookTab;
    if (this.lastHbToolbarTab !== tab) {
      this.syncHbToolbarFromState();
    }
    const subCat = this.hbSubCat[tab];
    const onlyCraftable = this.hbOnlyCraftable[tab];
    const query = this.hbSearchQuery[tab];
    const isCreative = snapshot.difficulty === 'creative' || Boolean(snapshot.debug?.freeBuild);
    const hasRT = snapshot.tiles.some((t) => t.station === 'researchTable');
    const queueSig = this.craftQueue.map((e) => `${e.recipeId}:${e.qty}`).join(',');
    const hash = `${tab}|${subCat}|${onlyCraftable ? '1' : '0'}|${query}|${snapshot.difficulty}|${isCreative ? 1 : 0}|${hasRT ? '1' : '0'}|${snapshot.researched.join(',')}|${snapshot.unlockedBlueprints.join(',')}|${this.slotHash(me.inventory)}|q:${queueSig}|hl:${this.hbHighlightKey ?? ''}`;
    if (hash === this.lastHandbookHash) return;
    this.lastHandbookHash = hash;

    this.handbookBody.innerHTML = '';

    if (tab === 'codex') {
      renderCodexEntries(this.handbookBody, subCat as CodexCategory, query, () => {
        this.hbSubCat[tab] = 'all';
        this.hbSearchQuery[tab] = '';
        this.syncHbToolbarFromState();
        this.lastHandbookHash = '';
      });
      return;
    }

    if (tab === 'guide') {
      renderGuideEntries(this.handbookBody, snapshot);
      return;
    }

    if (tab === 'craft') {
      const cat = subCat as CraftSubCategory;
      this.renderCraftQueuePanel(me, snapshot, isCreative);
      const items = CRAFT_RECIPES.map((rec, idx) => {
        const unlocked =
          isCreative || isBlueprintUnlocked(rec.blueprint, snapshot.researched, snapshot.unlockedBlueprints);
        const deficits = isCreative ? [] : computeCostDeficits(me.inventory, rec.cost);
        const afford = deficits.length === 0;
        const rank = unlocked && afford ? 0 : unlocked ? 1 : 2;
        return { rec, idx, unlocked, deficits, afford, rank };
      })
        .filter(({ rec, unlocked, afford }) => {
          if (cat !== 'all' && rec.uiCategory !== cat) return false;
          if (onlyCraftable && !(unlocked && afford)) return false;
          return this.matchesHandbookSearch(query, [rec.name, rec.desc, rec.outputItem, rec.id, ...(rec.searchKeywords ?? [])]);
        })
        .sort((a, b) => a.rank - b.rank || a.idx - b.idx);

      if (items.length === 0) {
        this.appendHandbookEmptyState(tab);
        this.applyHandbookHighlight(tab);
        return;
      }

      for (const { rec, unlocked, deficits, afford } of items) {
        const card = document.createElement('div');
        card.className = `hb-item${!unlocked ? ' locked' : afford ? ' ready' : ''}`;
        card.dataset.hbHighlight = rec.id;
        card.appendChild(cloneCanvas(getItemIconCanvas(rec.outputItem), 'pixel-icon hb-icon'));

        const info = document.createElement('div');
        info.className = 'hb-info';
        const nm = document.createElement('div');
        nm.className = 'hb-name';
        nm.textContent = rec.name;
        const desc = document.createElement('div');
        desc.className = 'hb-desc';
        desc.textContent = rec.desc;
        info.append(nm, desc);
        if (unlocked) {
          info.appendChild(this.renderCostChips(me.inventory, rec.cost));
        } else {
          const req = document.createElement('div');
          req.className = 'hb-cost';
          req.textContent = `需研究: ${BLUEPRINT_REQUIREMENTS[rec.blueprint!].map((r) => ITEMS[r].name).join(' + ')}`;
          info.appendChild(req);
        }

        const btn = document.createElement('button');
        btn.className = `ink-btn hb-action${unlocked && afford ? ' primary' : ' btn-disabled'}`;
        btn.setAttribute('aria-disabled', String(!unlocked || !afford));
        btn.textContent = !unlocked ? '未解锁' : afford ? '制作' : '缺材料';
        btn.addEventListener('click', () => {
          if (!unlocked) {
            sound.playReject();
            this.showToast(`${rec.name} 尚未解锁，请先在研究台研究!`, 'error');
            return;
          }
          if (!afford) {
            sound.playReject();
            this.replayShake(card);
            this.showToast(`无法制作 ${rec.name} · 缺 ${formatDeficitsShort(deficits)}`, 'error');
            return;
          }
          this.actions.onCraft(rec.id);
        });

        const queueQty = this.craftQueue.find((e) => e.recipeId === rec.id)?.qty ?? 0;
        const queueBtn = document.createElement('button');
        queueBtn.type = 'button';
        queueBtn.className = `ink-btn copy-mini hb-queue-btn${queueQty > 0 ? ' in-queue' : ''}`;
        queueBtn.textContent = queueQty > 0 ? `入队 ×${queueQty}` : '入队';
        queueBtn.title =
          queueQty > 0
            ? `已在缓冲队列 ×${queueQty}，再次点击 +1（缺料也可提前加入）`
            : '加入制造缓冲队列，提前规划并查看总缺料';
        queueBtn.addEventListener('click', () => {
          this.updateCraftQueue(addCraftQueueEntry(this.craftQueue, rec.id, 1));
        });

        const actionWrap = document.createElement('div');
        actionWrap.className = 'hb-actions';
        actionWrap.append(btn, queueBtn);
        card.append(info, actionWrap);
        this.handbookBody.appendChild(card);
      }
      this.applyHandbookHighlight(tab);
      return;
    }

    if (tab === 'build') {
      const cat = subCat as BuildSubCategory;
      const topBar = document.createElement('div');
      topBar.className = 'hb-build-strip';
      const demBtn = document.createElement('button');
      demBtn.type = 'button';
      demBtn.className = 'ink-btn copy-mini demolish-accent';
      demBtn.textContent = `拆除 / 取消蓝图 [${keybindings.getLabel('demolish')}]`;
      demBtn.addEventListener('click', () => this.actions.onPickBuildMode('demolish'));
      const bpNote = document.createElement('span');
      bpNote.className = 'hb-build-note';
      bpNote.textContent = '缺材料可点「放蓝图」占位 · 靠近按 E 补料 · R 旋转';
      topBar.append(bpNote, demBtn);
      this.handbookBody.appendChild(topBar);

      type BuildEntry = {
        mode: BuildMode;
        name: string;
        desc: string;
        uiCategory: Exclude<BuildSubCategory, 'all'>;
        keywords: string[];
        cost: ResourceCost;
        unlocked: boolean;
        blueprintReqText?: string;
        isSpecialTile?: boolean;
        floorReq?: 0 | 1;
        idx: number;
      };

      const specialDefs: Array<{
        mode: 'tile' | 'triangleTile' | 'elevatedTile' | 'armor';
        name: string;
        desc: string;
        keywords: string[];
      }> = [
        { mode: 'tile', name: '方形地基', desc: `1F 主甲板扩展 · 修复 ${formatCostCompact(BUILD_COSTS.foundation_repair)}`, keywords: ['地板', '地基', '扩建', '修复', 'tile'] },
        { mode: 'triangleTile', name: '三角地基', desc: '1F 斜边甲板扩展', keywords: ['三角', '地板', '地基', 'triangle'] },
        { mode: 'elevatedTile', name: '2F 二层楼板', desc: '需立柱/墙体/楼梯或相邻支撑', keywords: ['二层', '楼板', '2F', 'floor'] },
        { mode: 'armor', name: '防鲨加固镶边', desc: '使外圈地基免疫鲨鱼啃咬', keywords: ['防鲨', '加固', '铁边', 'armor'] },
      ];

      const entries: BuildEntry[] = [];
      let idx = 0;
      for (const sd of specialDefs) {
        entries.push({
          mode: sd.mode,
          name: sd.name,
          desc: sd.desc,
          uiCategory: 'storage',
          keywords: sd.keywords,
          cost: COSTS[sd.mode],
          unlocked: true,
          isSpecialTile: true,
          idx: idx++,
        });
      }

      for (const [stKey, meta] of Object.entries(STATION_META) as Array<[StationKind, (typeof STATION_META)[StationKind]]>) {
        const unlocked =
          isCreative || isBlueprintUnlocked(meta.blueprint, snapshot.researched, snapshot.unlockedBlueprints);
        entries.push({
          mode: stKey,
          name: meta.name,
          desc: meta.desc,
          uiCategory: meta.uiCategory,
          keywords: [meta.short, stKey, ...(meta.searchKeywords ?? [])],
          cost: COSTS[stKey],
          unlocked,
          blueprintReqText:
            !unlocked && meta.blueprint
              ? BLUEPRINT_REQUIREMENTS[meta.blueprint].map((r) => ITEMS[r].name).join(' + ')
              : undefined,
          floorReq: meta.floorReq,
          idx: idx++,
        });
      }

      const filtered = entries
        .map((e) => {
          const deficits = isCreative ? [] : computeCostDeficits(me.inventory, e.cost);
          const afford = deficits.length === 0;
          const rank = e.unlocked && afford ? 0 : e.unlocked ? 1 : 2;
          return { e, deficits, afford, rank };
        })
        .filter(({ e, afford }) => {
          if (cat !== 'all' && e.uiCategory !== cat) return false;
          if (onlyCraftable && !(e.unlocked && afford)) return false;
          return this.matchesHandbookSearch(query, [e.name, e.desc, ...e.keywords]);
        })
        .sort((a, b) => a.rank - b.rank || a.e.idx - b.e.idx);

      if (filtered.length === 0) {
        this.appendHandbookEmptyState(tab);
        return;
      }

      for (const { e, afford } of filtered) {
        const card = document.createElement('div');
        card.className = `hb-item${!e.unlocked ? ' locked' : afford ? ' ready' : ''}`;
        card.dataset.hbHighlight = e.mode;
        if (e.isSpecialTile) {
          card.appendChild(cloneCanvas(this.sprites.iconCanvases.tile, 'pixel-icon hb-icon'));
        } else {
          card.appendChild(this.getStationThumbCanvas(e.mode as StationKind));
        }

        const info = document.createElement('div');
        info.className = 'hb-info';
        const nm = document.createElement('div');
        nm.className = 'hb-name';
        nm.textContent = `${e.name}${e.floorReq === 1 ? ' [2F]' : ''}`;
        const desc = document.createElement('div');
        desc.className = 'hb-desc';
        desc.textContent = e.desc;
        info.append(nm, desc);
        if (e.unlocked) {
          info.appendChild(this.renderCostChips(me.inventory, e.cost));
        } else {
          const req = document.createElement('div');
          req.className = 'hb-cost';
          req.textContent = `需研究: ${e.blueprintReqText ?? '主线解锁'}`;
          info.appendChild(req);
        }

        const canRepair = e.mode === 'tile' && canAffordSlots(me.inventory, BUILD_COSTS.foundation_repair);
        const btn = document.createElement('button');
        btn.className = `ink-btn hb-action${
          !e.unlocked ? ' btn-disabled' : afford ? ' primary' : ' blueprint-accent'
        }`;
        btn.setAttribute('aria-disabled', String(!e.unlocked));
        btn.textContent = !e.unlocked ? '未解锁' : afford ? '放置' : canRepair ? '修/蓝图' : '放蓝图';
        btn.addEventListener('click', () => {
          if (!e.unlocked) {
            sound.playReject();
            this.showToast(`${e.name} 尚未解锁，请先在研究台研究!`, 'error');
            return;
          }
          if (!afford) {
            this.showToast(`材料不足 · 已进入「${e.name}」蓝图规划模式（R 旋转，靠近按 E 补料）`, 'info');
          }
          this.actions.onPickBuildMode(e.mode);
        });

        card.append(info, btn);
        this.handbookBody.appendChild(card);
      }
      this.applyHandbookHighlight(tab);
      return;
    }

    // Research tab: 全部 / 可研究 / 已解锁
    if (!hasRT) {
      const notice = document.createElement('div');
      notice.className = 'hb-notice hb-full-span';
      notice.textContent = '尚未建造【研究台】！请先在【建造设施】页建造研究台。';
      this.handbookBody.appendChild(notice);
    }

    const rCat = subCat as ResearchSubCategory;
    const researchList = RESEARCH_ITEMS.map((ri, idx) => {
      const done = snapshot.researched.includes(ri.id);
      const deficits = computeCostDeficits(me.inventory, { [ri.id]: 1 });
      const owned = countItemInSlots(me.inventory, ri.id);
      const available = !done && owned >= 1;
      const canDo = hasRT && available;
      const rank = available ? 0 : !done ? 1 : 2;
      return { ri, idx, done, deficits, owned, available, canDo, rank };
    })
      .filter(({ ri, done, available }) => {
        if (rCat === 'available' && !available) return false;
        if (rCat === 'unlocked' && !done) return false;
        return this.matchesHandbookSearch(query, [
          ITEMS[ri.id].name,
          ri.unlocksText,
          ri.id,
          ...(ri.searchKeywords ?? []),
        ]);
      })
      .sort((a, b) => a.rank - b.rank || a.idx - b.idx);

    if (researchList.length === 0) {
      this.appendHandbookEmptyState(tab);
      return;
    }

    for (const { ri, done, deficits, owned, canDo } of researchList) {
      const card = document.createElement('div');
      card.className = `hb-item${done ? ' done' : canDo ? ' ready' : ''}`;
      card.appendChild(cloneCanvas(getItemIconCanvas(ri.id), 'pixel-icon hb-icon'));

      const info = document.createElement('div');
      info.className = 'hb-info';
      const nm = document.createElement('div');
      nm.className = 'hb-name';
      nm.textContent = `${ITEMS[ri.id].name}`;
      const desc = document.createElement('div');
      desc.className = 'hb-desc';
      desc.textContent = `解锁: ${ri.unlocksText}`;
      info.append(nm, desc);
      if (!done) {
        info.appendChild(this.renderCostChips(me.inventory, { [ri.id]: 1 }));
      }

      const btn = document.createElement('button');
      btn.className = `ink-btn hb-action${canDo ? ' primary' : ' btn-disabled'}`;
      btn.setAttribute('aria-disabled', String(!canDo));
      btn.textContent = done ? '已研究' : !hasRT ? '需研究台' : owned >= 1 ? '提交研究' : '缺材料';
      btn.addEventListener('click', () => {
        if (done) return;
        if (!hasRT) {
          sound.playReject();
          this.showToast('请先建造【研究台】再提交研究!', 'error');
          return;
        }
        if (deficits.length > 0) {
          sound.playReject();
          this.replayShake(card);
          this.showToast(`无法研究 ${ITEMS[ri.id].name} · 缺 ${formatDeficitsShort(deficits)}`, 'error');
          return;
        }
        this.actions.onResearch(ri.id);
      });

      card.append(info, btn);
      this.handbookBody.appendChild(card);
    }
  }
}
