import {
  BLUEPRINT_REQUIREMENTS,
  BUILD_COSTS,
  CHARACTER_NAMES,
  CONTAINER_CONFIG,
  COSTS,
  CRAFT_RECIPES,
  DEMOLISH_CONFIG,
  ECONOMY_CONFIG,
  ITEMS,
  RESEARCH_ITEMS,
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
  tileToWorld,
} from '../shared/constants';
import type {
  BuildMode,
  ContainerRef,
  ContainerSlot,
  CraftRecipeId,
  GameSnapshot,
  ItemId,
  PlayerState,
  ResearchMaterial,
  ResourceCost,
  SmelterRecipeId,
  StationKind,
} from '../shared/types';
import { PALETTE } from './palette';
import { sound } from './sound';
import type { IconKind, SpriteLibrary } from './sprites';

function cloneCanvas(src: HTMLCanvasElement, className = 'pixel-icon'): HTMLCanvasElement {
  const c = document.createElement('canvas');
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
  onInvMove: (from: ContainerRef, fromIdx: number, to: ContainerRef, toIdx: number) => void;
  onInvSplit: (from: ContainerRef, fromIdx: number) => void;
  onInvQuickTransfer: (from: ContainerRef, fromIdx: number) => void;
  onCloseChest: () => void;
  onRestart: () => void;
  onCopyInvite: (roomCode: string) => void;
}

type HandbookTab = 'craft' | 'build' | 'research';

const DEFAULT_NAMES = ['湿袜子', '灯塔工', '木筏匠', '铁钩手', '咸鱼王', '小海鸥', '断桨客'];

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

  private inventoryOpen = false;
  private handbookOpen = false;
  private handbookTab: HandbookTab = 'craft';

  // Drag / click-to-move state
  private dragSource: { ref: ContainerRef; index: number } | null = null;
  private pickedSource: { ref: ContainerRef; index: number } | null = null;

  private lastHotbarHash = '';
  private lastInvHash = '';
  private lastHandbookHash = '';
  private lastSmelterBarHash = '';

  // Lobby elements
  private lobbyOverlay!: HTMLDivElement;
  private nameInput!: HTMLInputElement;
  private roomInput!: HTMLInputElement;
  private charCards: HTMLButtonElement[] = [];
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
  private vitalRows!: Record<
    'hunger' | 'thirst' | 'hp',
    { row: HTMLDivElement; fill: HTMLDivElement; num: HTMLDivElement }
  >;
  private buildModePill!: HTMLDivElement;
  private toastEl!: HTMLDivElement;
  private toastHideTimer: number | null = null;
  private contextPill!: HTMLDivElement;
  private smelterQuickBar!: HTMLDivElement;
  private hotbarGrid!: HTMLDivElement;
  private invBtn!: HTMLButtonElement;
  private handbookBtn!: HTMLButtonElement;
  private handbookDot!: HTMLSpanElement;
  private quickTileBtn!: HTMLButtonElement;
  private quickDemolishBtn!: HTMLButtonElement;
  private lastBuildBarHash = '';

  // Inventory & Dual-pane Chest Modal
  private invOverlay!: HTMLDivElement;
  private invCard!: HTMLDivElement;
  private invTitle!: HTMLDivElement;
  private invPanes!: HTMLDivElement;
  private invPlayerPane!: HTMLDivElement;
  private invChestPane!: HTMLDivElement;
  private invBackpackGrid!: HTMLDivElement;
  private invHotbarGrid!: HTMLDivElement;
  private invChestGrid!: HTMLDivElement;

  // Handbook (Craft / Build / Research) Modal
  private handbookOverlay!: HTMLDivElement;
  private handbookBody!: HTMLDivElement;
  private hbTabBtns = new Map<HandbookTab, HTMLButtonElement>();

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
    this.buildDom();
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

  isModalOpen(snapshot: GameSnapshot | null, localPlayerId: string | null): boolean {
    const me = snapshot?.players.find((p) => p.id === localPlayerId);
    return this.inventoryOpen || this.handbookOpen || Boolean(me?.openChestKey);
  }

  toggleInventory(): void {
    this.handbookOpen = false;
    this.handbookOverlay.classList.add('hidden');
    this.inventoryOpen = !this.inventoryOpen;
    this.pickedSource = null;
    this.lastInvHash = '';
    if (!this.inventoryOpen) this.actions.onCloseChest();
  }

  toggleHandbook(): void {
    this.inventoryOpen = false;
    this.pickedSource = null;
    this.actions.onCloseChest();
    this.handbookOpen = !this.handbookOpen;
    this.lastHandbookHash = '';
    this.handbookOverlay.classList.toggle('hidden', !this.handbookOpen);
  }

  openHandbook(tab: HandbookTab): void {
    this.inventoryOpen = false;
    this.pickedSource = null;
    this.actions.onCloseChest();
    this.handbookTab = tab;
    this.handbookOpen = true;
    this.lastHandbookHash = '';
    this.hbTabBtns.forEach((b, t) => b.classList.toggle('active', t === tab));
    this.handbookOverlay.classList.remove('hidden');
  }

  closeAllModals(): void {
    this.inventoryOpen = false;
    this.handbookOpen = false;
    this.pickedSource = null;
    this.invOverlay.classList.add('hidden');
    this.handbookOverlay.classList.add('hidden');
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
    this.roomBadge = document.createElement('span');
    this.roomBadge.className = 'room-stat';
    this.playerCountBadge = document.createElement('span');
    this.playerCountBadge.className = 'room-stat';
    this.timerBadge = document.createElement('span');
    this.timerBadge.className = 'room-stat';

    const tileStat = document.createElement('span');
    tileStat.className = 'room-stat';
    tileStat.appendChild(cloneCanvas(this.sprites.iconCanvases.tile));
    this.tileBadge = document.createElement('span');
    this.tileBadge.textContent = '4';
    tileStat.appendChild(this.tileBadge);

    const sharkStat = document.createElement('span');
    sharkStat.className = 'room-stat';
    sharkStat.appendChild(cloneCanvas(this.sprites.iconCanvases.shark));
    this.sharkBadge = document.createElement('span');
    this.sharkBadge.textContent = '0';
    sharkStat.appendChild(this.sharkBadge);

    this.copyMiniBtn = document.createElement('button');
    this.copyMiniBtn.className = 'ink-btn copy-mini';
    this.copyMiniBtn.textContent = '复制链接';
    this.copyMiniBtn.addEventListener('click', () => {
      this.actions.onCopyInvite(this.getProfile().roomCode);
      this.flashCopyBtn(this.copyMiniBtn);
    });

    roomStrip.append(
      this.roomBadge,
      this.playerCountBadge,
      this.timerBadge,
      tileStat,
      sharkStat,
      this.copyMiniBtn
    );
    hudTop.appendChild(roomStrip);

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
      const num = document.createElement('div');
      num.className = 'vital-num';
      num.textContent = '100';
      outer.append(fill, num);
      row.appendChild(outer);
      vitalsBox.appendChild(row);
      this.vitalRows[v.key] = { row, fill, num };
    }

    // Bottom center: active build pill + smelter quickbar + context prompt + 10-slot REAL item hotbar
    const bottomCenter = document.createElement('div');
    bottomCenter.className = 'hud-bottom-center';

    this.buildModePill = document.createElement('div');
    this.buildModePill.className = 'build-mode-pill';

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'hud-toast hidden';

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
    this.invBtn.innerHTML = '<span>Tab</span><strong>背包</strong>';
    this.invBtn.addEventListener('click', () => {
      this.invBtn.blur();
      this.toggleInventory();
    });

    this.handbookBtn = document.createElement('button');
    this.handbookBtn.className = 'ink-btn side-mini-btn handbook-accent';
    this.handbookBtn.innerHTML = '<span>C</span><strong>制作</strong>';
    this.handbookDot = document.createElement('span');
    this.handbookDot.className = 'hb-dot hidden';
    this.handbookBtn.appendChild(this.handbookDot);
    this.handbookBtn.addEventListener('click', () => {
      this.handbookBtn.blur();
      this.toggleHandbook();
    });

    this.quickTileBtn = document.createElement('button');
    this.quickTileBtn.className = 'ink-btn side-mini-btn';
    this.quickTileBtn.innerHTML = '<span>造</span><strong>扩建</strong>';
    this.quickTileBtn.addEventListener('click', () => {
      this.quickTileBtn.blur();
      this.actions.onPickBuildMode('tile');
    });

    this.quickDemolishBtn = document.createElement('button');
    this.quickDemolishBtn.className = 'ink-btn side-mini-btn demolish-accent';
    this.quickDemolishBtn.innerHTML = '<span>拆</span><strong>拆除</strong>';
    this.quickDemolishBtn.addEventListener('click', () => {
      this.quickDemolishBtn.blur();
      this.actions.onPickBuildMode('demolish');
    });

    sideBtns.append(this.invBtn, this.handbookBtn, this.quickTileBtn, this.quickDemolishBtn);
    hotbarRow.append(hotbarWrap, sideBtns);
    bottomCenter.append(this.toastEl, this.buildModePill, this.smelterQuickBar, this.contextPill, hotbarRow);

    const hints = document.createElement('div');
    hints.className = 'ink-box hud-hints';
    hints.innerHTML =
      '1-9/0 切换快捷栏 · Tab 背包<br>C 制作/建造/研究 · E 交互·开箱<br>左键 甩钩/刺矛/放置 · F 吃肉<br>右键 取消建造/快收钩子';

    this.hudWrap.append(hudTop, vitalsBox, bottomCenter, hints);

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
    invHead.append(this.invTitle, invClose);

    const invHint = document.createElement('div');
    invHint.className = 'inv-hint';
    invHint.textContent = '左键点击/拖拽移动与交换 · 右键对半拆分 · Shift+点击 或 双击 快速转移';

    this.invPanes = document.createElement('div');
    this.invPanes.className = 'inv-panes';

    this.invPlayerPane = document.createElement('div');
    this.invPlayerPane.className = 'inv-pane';
    const bpLabel = document.createElement('div');
    bpLabel.className = 'inv-pane-label';
    bpLabel.textContent = '背包 (20格)';
    this.invBackpackGrid = document.createElement('div');
    this.invBackpackGrid.className = 'inv-grid grid-5';
    const hbLabel = document.createElement('div');
    hbLabel.className = 'inv-pane-label';
    hbLabel.style.marginTop = '8px';
    hbLabel.textContent = '快捷栏 (10格)';
    this.invHotbarGrid = document.createElement('div');
    this.invHotbarGrid.className = 'inv-grid grid-5';
    this.invPlayerPane.append(bpLabel, this.invBackpackGrid, hbLabel, this.invHotbarGrid);

    this.invChestPane = document.createElement('div');
    this.invChestPane.className = 'inv-pane inv-chest-pane';
    const chLabel = document.createElement('div');
    chLabel.className = 'inv-pane-label';
    chLabel.textContent = '小型储物箱 (12格 · 联机实时同步)';
    this.invChestGrid = document.createElement('div');
    this.invChestGrid.className = 'inv-grid grid-4';
    this.invChestPane.append(chLabel, this.invChestGrid);

    this.invPanes.append(this.invPlayerPane, this.invChestPane);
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
    ];
    for (const td of tabDefs) {
      const tb = document.createElement('button');
      tb.className = `ink-btn hb-tab${td.id === this.handbookTab ? ' active' : ''}`;
      tb.textContent = td.label;
      tb.addEventListener('click', () => {
        this.handbookTab = td.id;
        this.lastHandbookHash = '';
        this.hbTabBtns.forEach((b, t) => b.classList.toggle('active', t === td.id));
      });
      hbTabs.appendChild(tb);
      this.hbTabBtns.set(td.id, tb);
    }

    const hbClose = document.createElement('button');
    hbClose.className = 'ink-btn copy-mini';
    hbClose.textContent = '关闭 [Esc]';
    hbClose.addEventListener('click', () => this.closeAllModals());
    hbHead.append(hbTabs, hbClose);

    const scopeNote = document.createElement('div');
    scopeNote.className = 'hb-scope-note';
    scopeNote.textContent = '材料统计口径：当前玩家随身【背包 + 快捷栏】（不自动读取箱子） · 不足项标红并禁用按钮';

    this.handbookBody = document.createElement('div');
    this.handbookBody.className = 'hb-body';

    hbCard.append(hbHead, scopeNote, this.handbookBody);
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
    header.append(title, sub);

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
    this.charCards = [];
    for (let i = 0; i < 4; i++) {
      const cc = document.createElement('button');
      cc.className = `char-card${i === this.selectedChar ? ' selected' : ''}`;
      cc.type = 'button';
      cc.appendChild(cloneCanvas(this.sprites.characters[i].portraitCanvas));
      const nm = document.createElement('span');
      nm.textContent = CHARACTER_NAMES[i];
      cc.appendChild(nm);
      cc.addEventListener('click', () => {
        this.selectedChar = i;
        this.charCards.forEach((c, idx) => c.classList.toggle('selected', idx === i));
        const prof = this.getProfile();
        this.actions.onProfileChange(prof.name, prof.charIndex);
      });
      charGrid.appendChild(cc);
      this.charCards.push(cc);
    }

    this.lobbyCrew = document.createElement('div');
    this.lobbyCrew.className = 'crew-list';

    this.lobbyError = document.createElement('div');
    this.lobbyError.className = 'lobby-error';

    const btnRow = document.createElement('div');
    btnRow.className = 'lobby-actions';
    this.lobbyStartBtn = document.createElement('button');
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
    btnRow.append(this.lobbyStartBtn, this.lobbyCopyBtn);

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

    const goBtn = document.createElement('button');
    goBtn.className = 'ink-btn primary';
    goBtn.style.padding = '11px';
    goBtn.style.fontSize = '16px';
    goBtn.textContent = '重新起航';
    goBtn.addEventListener('click', () => this.actions.onRestart());

    goCard.append(goHead, this.goStatsEl, this.goCrewEl, goBtn);
    this.gameoverOverlay.appendChild(goCard);

    this.root.append(
      this.hudWrap,
      this.invOverlay,
      this.handbookOverlay,
      this.lobbyOverlay,
      this.gameoverOverlay
    );
  }

  private flashCopyBtn(btn: HTMLButtonElement): void {
    const prev = btn.textContent;
    btn.textContent = '已复制!';
    if (this.toastTimeout !== null) window.clearTimeout(this.toastTimeout);
    this.toastTimeout = window.setTimeout(() => {
      btn.textContent = prev || '复制链接';
    }, 1400);
  }

  showToast(message: string, kind: 'error' | 'info' = 'info'): void {
    this.toastEl.textContent = message;
    this.toastEl.className = `hud-toast kind-${kind}`;
    if (this.toastHideTimer !== null) window.clearTimeout(this.toastHideTimer);
    this.toastHideTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
    }, 2100);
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
    inLobbyModal: boolean
  ): void {
    if (snapshot.phase === 'gameover' && !inLobbyModal) {
      this.lobbyOverlay.classList.add('hidden');
      this.hudWrap.classList.add('hidden');
      this.invOverlay.classList.add('hidden');
      this.handbookOverlay.classList.add('hidden');
      this.gameoverOverlay.classList.remove('hidden');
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
      return;
    }

    this.gameoverOverlay.classList.add('hidden');

    if (inLobbyModal) {
      this.lobbyOverlay.classList.remove('hidden');
      this.hudWrap.classList.add('hidden');
      this.invOverlay.classList.add('hidden');
      this.handbookOverlay.classList.add('hidden');
      this.lobbyCrew.innerHTML = '';
      for (const p of snapshot.players) {
        const chip = document.createElement('span');
        chip.className = 'crew-chip';
        chip.style.borderColor = PALETTE.ink;
        chip.textContent = `${p.name} · ${CHARACTER_NAMES[p.charIndex % 4]}`;
        this.lobbyCrew.appendChild(chip);
      }
      this.lobbyStartBtn.textContent =
        snapshot.phase === 'playing' ? '加入正在进行的游戏' : '起航开捞';
      return;
    }

    this.lobbyOverlay.classList.add('hidden');
    this.hudWrap.classList.remove('hidden');

    this.roomBadge.textContent = `房间 ${snapshot.roomCode}`;
    this.playerCountBadge.textContent = `${snapshot.players.length}/4`;
    this.timerBadge.textContent = formatTime(snapshot.elapsed);
    this.tileBadge.textContent = String(snapshot.tiles.length);
    this.sharkBadge.textContent = String(snapshot.stats.sharksKilled);

    const me = snapshot.players.find((p) => p.id === localPlayerId);
    if (!me) return;

    this.updateVital('hunger', me.hunger);
    this.updateVital('thirst', me.thirst);
    this.updateVital('hp', me.hp);

    // Persistent Build / Expand / Repair / Demolish mode bar with live cost chips
    if (buildMode !== 'none') {
      const bHash = `${buildMode}|${this.slotHash(me.inventory)}`;
      if (bHash !== this.lastBuildBarHash) {
        this.lastBuildBarHash = bHash;
        this.buildModePill.innerHTML = '';

        const header = document.createElement('div');
        header.className = 'bmp-row';
        const title = document.createElement('strong');
        title.className = 'bmp-title';

        if (buildMode === 'tile') {
          title.textContent = '扩建 / 修复木筏';
          header.appendChild(title);
          const sub = document.createElement('div');
          sub.className = 'bmp-costs';
          const exLbl = document.createElement('span');
          exLbl.className = 'bmp-lbl';
          exLbl.textContent = '扩建:';
          sub.append(exLbl, this.renderCostChips(me.inventory, BUILD_COSTS.foundation_build));
          const rpLbl = document.createElement('span');
          rpLbl.className = 'bmp-lbl';
          rpLbl.textContent = '修复:';
          sub.append(rpLbl, this.renderCostChips(me.inventory, BUILD_COSTS.foundation_repair));
          this.buildModePill.append(header, sub);
        } else if (buildMode === 'demolish') {
          title.textContent = `拆除模式 · ${DEMOLISH_CONFIG.label}`;
          header.appendChild(title);
          const sub = document.createElement('div');
          sub.className = 'bmp-costs';
          const refText = document.createElement('span');
          refText.className = 'cost-chip warn-chip';
          refText.textContent = `地板返还: ${formatRefundText(computeDemolishRefund(BUILD_COSTS.foundation_build))}（空箱/空网方可拆）`;
          sub.appendChild(refText);
          this.buildModePill.append(header, sub);
        } else {
          const meta = STATION_META[buildMode];
          title.textContent = `放置: ${meta.name}`;
          header.appendChild(title);
          const sub = document.createElement('div');
          sub.className = 'bmp-costs';
          sub.appendChild(this.renderCostChips(me.inventory, COSTS[buildMode]));
          this.buildModePill.append(header, sub);
        }

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'ink-btn copy-mini';
        cancelBtn.textContent = '取消 [右键/Esc]';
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
    this.handbookDot.classList.toggle('hidden', !canResearchNew);

    this.renderHotbar(me, selectedHotbar, buildMode);
    this.updateContextPrompt(snapshot, me);

    // Open inventory / dual-pane chest modal if requested or server opened a chest
    const chestKey = me.openChestKey;
    const chestTile = chestKey
      ? snapshot.tiles.find((t) => `${t.gx},${t.gz}` === chestKey && t.station === 'storageSmall')
      : undefined;

    if (this.inventoryOpen || chestTile) {
      this.invOverlay.classList.remove('hidden');
      this.renderInventoryModal(me, chestTile ? { key: chestKey!, slots: chestTile.chestSlots } : null);
    } else {
      this.invOverlay.classList.add('hidden');
    }

    if (this.handbookOpen) {
      this.renderHandbook(snapshot, me);
    }
  }

  private updateVital(key: 'hunger' | 'thirst' | 'hp', value: number): void {
    const v = Math.max(0, Math.min(100, Math.round(value)));
    const entry = this.vitalRows[key];
    entry.fill.style.width = `${v}%`;
    entry.num.textContent = `${v}`;
    entry.row.classList.toggle('low', v < 28);
  }

  private slotHash(slots: ReadonlyArray<ContainerSlot>): string {
    return slots
      .map((s) => (s ? `${s.itemId}:${s.qty}:${s.durability ?? ''}` : '_'))
      .join(',');
  }

  private createSlotContents(slot: ContainerSlot): DocumentFragment {
    const frag = document.createDocumentFragment();
    if (!slot) return frag;
    const def = ITEMS[slot.itemId];
    frag.appendChild(cloneCanvas(this.sprites.iconCanvases[itemToIcon(slot.itemId)]));
    if (def.maxStack > 1 && slot.qty > 1) {
      const qtyEl = document.createElement('span');
      qtyEl.className = 'slot-qty';
      qtyEl.textContent = String(slot.qty);
      frag.appendChild(qtyEl);
    }
    if (slot.durability !== undefined && slot.maxDurability) {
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
      btn.title = slot
        ? `${ITEMS[slot.itemId].name}${
            slot.durability !== undefined ? ` (${slot.durability}/${slot.maxDurability})` : ` ×${slot.qty}`
          }`
        : `快捷栏 ${i === 9 ? '0' : i + 1}`;
      const keyEl = document.createElement('span');
      keyEl.className = 'slot-key';
      keyEl.textContent = i === 9 ? '0' : String(i + 1);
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
        keyEl.textContent = index === 9 ? '0' : String(index + 1);
        el.appendChild(keyEl);
      }
    }

    // Left-click: pick up / move / swap (Shift+click quick transfer!)
    el.addEventListener('click', (e) => {
      if (e.shiftKey && slot) {
        this.pickedSource = null;
        this.actions.onInvQuickTransfer(ref, index);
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

    // Double-click quick transfer
    el.addEventListener('dblclick', () => {
      if (!slot) return;
      this.pickedSource = null;
      this.actions.onInvQuickTransfer(ref, index);
      this.lastInvHash = '';
    });

    // Right-click split stack in half
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (!slot || slot.qty < 2) return;
      this.pickedSource = null;
      this.actions.onInvSplit(ref, index);
      this.lastInvHash = '';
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
    chest: { key: string; slots: ContainerSlot[] } | null
  ): void {
    const pHash = this.pickedSource
      ? `${this.pickedSource.ref.kind}:${this.pickedSource.ref.tileKey ?? ''}:${this.pickedSource.index}`
      : '';
    const hash = `${pHash}|${this.slotHash(me.inventory)}|CH:${chest ? chest.key + ':' + this.slotHash(chest.slots) : 'none'}`;
    if (hash === this.lastInvHash) return;
    this.lastInvHash = hash;

    this.invChestPane.classList.toggle('hidden', !chest);
    this.invCard.classList.toggle('dual-pane', Boolean(chest));
    this.invTitle.textContent = chest
      ? '储物箱双栏存取 (左侧背包 ↔ 右侧箱子)'
      : '随身背包 (20格 + 10格快捷栏)';

    const playerRef: ContainerRef = { kind: 'player' };
    this.invBackpackGrid.innerHTML = '';
    for (let i = CONTAINER_CONFIG.HOTBAR_SLOTS; i < CONTAINER_CONFIG.PLAYER_TOTAL_SLOTS; i++) {
      this.invBackpackGrid.appendChild(this.buildInteractiveSlotEl(me.inventory[i], playerRef, i, false));
    }

    this.invHotbarGrid.innerHTML = '';
    for (let i = 0; i < CONTAINER_CONFIG.HOTBAR_SLOTS; i++) {
      this.invHotbarGrid.appendChild(this.buildInteractiveSlotEl(me.inventory[i], playerRef, i, true));
    }

    if (chest) {
      const chestRef: ContainerRef = { kind: 'chest', tileKey: chest.key };
      this.invChestGrid.innerHTML = '';
      for (let i = 0; i < chest.slots.length; i++) {
        this.invChestGrid.appendChild(this.buildInteractiveSlotEl(chest.slots[i], chestRef, i, false));
      }
    }
  }

  private renderCostChips(slots: ReadonlyArray<ContainerSlot>, cost: ResourceCost): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'hb-cost-chips';
    for (const [id, need] of Object.entries(cost) as Array<[ItemId, number]>) {
      if (need <= 0) continue;
      const have = countItemInSlots(slots, id);
      const ok = have >= need;
      const chip = document.createElement('span');
      chip.className = `cost-chip${ok ? ' ok' : ' missing'}`;
      chip.textContent = `${ITEMS[id].name} ${have}/${need}`;
      wrap.appendChild(chip);
    }
    return wrap;
  }

  private updateContextPrompt(snapshot: GameSnapshot, me: PlayerState): void {
    let prompt = '';
    let smelterTile: { gx: number; gz: number } | null = null;
    const hasFuel = findAvailableFuel(me.inventory) !== null;
    const hasMeat = countItemInSlots(me.inventory, 'rawMeat') > 0;

    if (me.downed) {
      prompt = '你倒下了! 等待队友按住 [E] 救援';
    } else if (!me.openChestKey) {
      const downedAlly = snapshot.players.find(
        (p) => p.id !== me.id && p.downed && Math.hypot(p.x - me.x, p.z - me.z) <= 2.2
      );
      if (downedAlly) {
        prompt = `按住 [E] 救起 ${downedAlly.name}`;
      } else {
        let bestD = 2.65;
        for (const t of snapshot.tiles) {
          if (!t.station) continue;
          const wc = tileToWorld(t.gx, t.gz);
          const d = Math.hypot(wc.x - me.x, wc.z - me.z);
          if (d > bestD) continue;

          if (t.station === 'storageSmall') {
            prompt = '[E] 打开小型储物箱 (12格双栏)';
            bestD = d;
          } else if (t.station === 'researchTable') {
            prompt = '[E] 打开研究台 · 提交材料解锁蓝图';
            bestD = d;
          } else if (t.station === 'net' && t.stationCount > 0) {
            prompt = `[E] 收网 (${t.stationCount}/${ECONOMY_CONFIG.NET_CAPACITY})`;
            bestD = d;
          } else if (t.station === 'grill') {
            if (t.stationState === 'ready') {
              prompt = `[E] 吃烤肉 (+${SURVIVAL_CONFIG.COOKED_MEAT_HUNGER}饱食)`;
              bestD = d;
            } else if (t.stationState === 'idle') {
              prompt = !hasMeat
                ? '烤架空闲 · 缺少生肉'
                : !hasFuel
                  ? `烤架空闲 · 需燃料 (${formatFuelOptionsText()})`
                  : `[E] 放生肉开烤 (耗 ${formatFuelOptionsText()})`;
              bestD = d;
            }
          } else if (t.station === 'grillAdv') {
            if (t.stationState === 'ready') {
              prompt = `[E] 吃高级烤肉 (${t.stationCount}份)`;
              bestD = d;
            } else if (t.stationCount < 2) {
              prompt = !hasMeat
                ? '高级烤架 · 缺少生肉'
                : t.stationState === 'idle' && !hasFuel
                  ? `高级烤架 · 需燃料 (${formatFuelOptionsText()})`
                  : `[E] 加肉烤制 (${t.stationCount}/2)`;
              bestD = d;
            }
          } else if (t.station === 'purifier' || t.station === 'purifierAdv') {
            const isAdv = t.station === 'purifierAdv';
            if (t.stationState === 'ready') {
              prompt = `[E] 喝净水 (+${isAdv ? SURVIVAL_CONFIG.WATER_ADV_THIRST : SURVIVAL_CONFIG.WATER_THIRST}水分)`;
              bestD = d;
            } else if (t.stationState === 'idle') {
              prompt = !hasFuel
                ? `净水器 · 需燃料 (${formatFuelOptionsText()})`
                : `[E] 烧水蒸馏 (耗 ${formatFuelOptionsText()})`;
              bestD = d;
            }
          } else if (t.station === 'smelter') {
            if (t.stationState === 'ready') {
              const name = t.stationRecipe ? SMELTER_RECIPES[t.stationRecipe].name : '金属锭';
              prompt = `[E] 取出 ${name}`;
              bestD = d;
              smelterTile = null;
            } else if (t.stationState === 'idle') {
              prompt = '[E] 启动熔炉 或点击下方选择配方';
              bestD = d;
              smelterTile = { gx: t.gx, gz: t.gz };
            }
          }
        }
      }
      if (!prompt && me.hunger < 45 && hasMeat) {
        prompt = '[F] 吃生肉 (+12饱食)';
      }
    }

    if (prompt) {
      this.contextPill.textContent = prompt;
      this.contextPill.style.display = 'block';
    } else {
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

  private renderHandbook(snapshot: GameSnapshot, me: PlayerState): void {
    const hasRT = snapshot.tiles.some((t) => t.station === 'researchTable');
    const hash = `${this.handbookTab}|${hasRT ? '1' : '0'}|${snapshot.researched.join(',')}|${this.slotHash(me.inventory)}`;
    if (hash === this.lastHandbookHash) return;
    this.lastHandbookHash = hash;

    this.handbookBody.innerHTML = '';

    if (this.handbookTab === 'craft') {
      for (const rec of CRAFT_RECIPES) {
        const unlocked = isBlueprintUnlocked(rec.blueprint, snapshot.researched);
        const deficits = computeCostDeficits(me.inventory, rec.cost);
        const afford = deficits.length === 0;

        const card = document.createElement('div');
        card.className = `hb-item${!unlocked ? ' locked' : ''}`;
        card.appendChild(cloneCanvas(this.sprites.iconCanvases[itemToIcon(rec.outputItem)], 'pixel-icon hb-icon'));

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
        btn.textContent = !unlocked ? '🔒 未解锁' : afford ? '制作' : '缺材料';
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

        card.append(info, btn);
        this.handbookBody.appendChild(card);
      }
      return;
    }

    if (this.handbookTab === 'build') {
      for (const mode of BUILDABLE_LIST) {
        if (mode === 'none') continue;
        if (mode === 'demolish') {
          const card = document.createElement('div');
          card.className = 'hb-item';
          card.appendChild(cloneCanvas(this.sprites.iconCanvases.tile, 'pixel-icon hb-icon'));
          const info = document.createElement('div');
          info.className = 'hb-info';
          const nm = document.createElement('div');
          nm.className = 'hb-name';
          nm.textContent = '拆除木筏 / 设施';
          const desc = document.createElement('div');
          desc.className = 'hb-desc';
          desc.textContent = `${DEMOLISH_CONFIG.label} · 需先清空箱子/收集网；最后 ${DEMOLISH_CONFIG.minTileCount} 格地板不可拆`;
          const refundRow = document.createElement('div');
          refundRow.className = 'hb-cost-chips';
          const rc = document.createElement('span');
          rc.className = 'cost-chip warn-chip';
          rc.textContent = `地板返还: ${formatRefundText(computeDemolishRefund(BUILD_COSTS.foundation_build))}`;
          refundRow.appendChild(rc);
          info.append(nm, desc, refundRow);

          const btn = document.createElement('button');
          btn.className = 'ink-btn hb-action demolish-accent';
          btn.textContent = '进入拆除';
          btn.addEventListener('click', () => this.actions.onPickBuildMode('demolish'));
          card.append(info, btn);
          this.handbookBody.appendChild(card);
          continue;
        }

        const isTile = mode === 'tile';
        const meta = isTile
          ? {
              name: '木筏地基 (扩建 / 修复)',
              desc: `扩建紧贴现有边缘 · 修复仅消耗 ${formatCostCompact(BUILD_COSTS.foundation_repair)}`,
            }
          : STATION_META[mode as StationKind];
        const unlocked =
          isTile || isBlueprintUnlocked(STATION_META[mode as StationKind].blueprint, snapshot.researched);
        const cost = isTile ? BUILD_COSTS.foundation_build : COSTS[mode as StationKind];
        const deficits = computeCostDeficits(me.inventory, cost);
        const afford = deficits.length === 0;
        const canRepair = isTile && canAffordSlots(me.inventory, BUILD_COSTS.foundation_repair);

        const card = document.createElement('div');
        card.className = `hb-item${!unlocked ? ' locked' : ''}`;
        card.appendChild(cloneCanvas(this.sprites.iconCanvases[isTile ? 'tile' : (mode as IconKind)], 'pixel-icon hb-icon'));

        const info = document.createElement('div');
        info.className = 'hb-info';
        const nm = document.createElement('div');
        nm.className = 'hb-name';
        nm.textContent = meta.name;
        const desc = document.createElement('div');
        desc.className = 'hb-desc';
        desc.textContent = meta.desc;
        info.append(nm, desc);
        if (unlocked) {
          info.appendChild(this.renderCostChips(me.inventory, cost));
          if (isTile) {
            const rpWrap = document.createElement('div');
            rpWrap.className = 'hb-cost-chips';
            const rpLbl = document.createElement('span');
            rpLbl.className = 'bmp-lbl';
            rpLbl.textContent = '修复:';
            rpWrap.append(rpLbl, this.renderCostChips(me.inventory, BUILD_COSTS.foundation_repair));
            info.appendChild(rpWrap);
          }
        } else {
          const req = document.createElement('div');
          req.className = 'hb-cost';
          req.textContent = `需研究: ${BLUEPRINT_REQUIREMENTS[STATION_META[mode as StationKind].blueprint!].map((r) => ITEMS[r].name).join(' + ')}`;
          info.appendChild(req);
        }

        const btn = document.createElement('button');
        const allowEnter = unlocked && (afford || canRepair);
        btn.className = `ink-btn hb-action${allowEnter ? ' primary' : ' btn-disabled'}`;
        btn.setAttribute('aria-disabled', String(!allowEnter));
        btn.textContent = !unlocked ? '🔒 未解锁' : afford ? '放置' : canRepair ? '仅可修复' : '缺材料';
        btn.addEventListener('click', () => {
          if (!unlocked) {
            sound.playReject();
            this.showToast(`${meta.name} 尚未解锁，请先在研究台研究!`, 'error');
            return;
          }
          if (!allowEnter) {
            sound.playReject();
            this.replayShake(card);
            this.showToast(`无法建造${meta.name} · 缺 ${formatDeficitsShort(deficits)}`, 'error');
            return;
          }
          this.actions.onPickBuildMode(mode);
        });

        card.append(info, btn);
        this.handbookBody.appendChild(card);
      }
      return;
    }

    // Research tab
    if (!hasRT) {
      const notice = document.createElement('div');
      notice.className = 'hb-notice';
      notice.textContent = '尚未建造【研究台】！请先在【建造设施】页建造研究台。';
      this.handbookBody.appendChild(notice);
    }
    for (const ri of RESEARCH_ITEMS) {
      const done = snapshot.researched.includes(ri.id);
      const deficits = computeCostDeficits(me.inventory, { [ri.id]: 1 });
      const owned = countItemInSlots(me.inventory, ri.id);
      const canDo = hasRT && !done && owned >= 1;

      const card = document.createElement('div');
      card.className = `hb-item${done ? ' done' : ''}`;
      card.appendChild(cloneCanvas(this.sprites.iconCanvases[ri.id], 'pixel-icon hb-icon'));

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
      btn.textContent = done ? '✓ 已研究' : !hasRT ? '需研究台' : owned >= 1 ? '提交研究' : '缺材料';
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
