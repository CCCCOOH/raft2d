import {
  CHARACTER_NAMES,
  DIFFICULTY_CONFIGS,
  DIFFICULTY_ORDER,
  ROOM_DESC_MAX_LEN,
  ROOM_PASSWORD_MAX_LEN,
  ROOM_TITLE_MAX_LEN,
  WORLD_NAME_MAX_LEN,
  getRoomStatusLabel,
  sanitizeRoomCode,
} from '../../shared/constants';
import type {
  CloudWorldSummary,
  CreateRoomRequest,
  DifficultyId,
  RoomErrorCode,
  RoomPublicSummary,
} from '../../shared/types';
import type { SpriteLibrary } from '../sprites';
import { formatLastPlayed } from './navigationOverlays';

function clonePortraitCanvas(src: HTMLCanvasElement | undefined): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src?.width ?? 32;
  c.height = src?.height ?? 32;
  c.className = 'pixel-icon';
  if (src) {
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, 0, 0);
  }
  return c;
}

function formatUpdatedAgo(updatedAt: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - updatedAt) / 1000));
  if (diffSec < 15) return '刚刚活跃';
  if (diffSec < 60) return `${diffSec}秒前`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}分钟前`;
  return `${Math.floor(min / 60)}小时前`;
}

export interface ServerBrowserCallbacks {
  onRefreshRooms: () => Promise<
    | { ok: true; rooms: RoomPublicSummary[]; latencyMs: number }
    | { ok: false; error: string }
  >;
  onRefreshWorlds: () => Promise<
    | { ok: true; worlds: CloudWorldSummary[] }
    | { ok: false; error: string }
  >;
  onRenameWorld: (
    worldId: string,
    name: string
  ) => Promise<{ ok: true; world?: CloudWorldSummary } | { ok: false; error: string }>;
  onDeleteWorld: (
    worldId: string
  ) => Promise<{ ok: true; worldId: string } | { ok: false; error: string }>;
  onCreateRoom: (
    req: CreateRoomRequest
  ) => Promise<
    | { ok: true; room: RoomPublicSummary }
    | { ok: false; code?: RoomErrorCode; error: string; activeRoomId?: string }
  >;
  onJoinRoom: (room: RoomPublicSummary, password?: string) => void;
  onQuickJoinCode: (roomCode: string) => void;
  onProfileChange: (name: string, charIndex: number) => void;
  onReturnToCurrentRoom: () => void;
  onLeaveCurrentRoom: () => void;
  onBackToTitle: () => void;
  onOpenSettings: () => void;
  onCancelPasswordPrompt: () => void;
}

type CreateModalMode = 'new' | 'continue';

export class ServerBrowserUI {
  private sprites: SpriteLibrary;
  private cb: ServerBrowserCallbacks;

  private rootOverlay: HTMLDivElement;
  private backTitleBtn!: HTMLButtonElement;
  private returnBtn!: HTMLButtonElement;
  private leaveBtn!: HTMLButtonElement;
  private nameInput!: HTMLInputElement;
  private charBtns: HTMLButtonElement[] = [];
  private quickCodeInput!: HTMLInputElement;
  private searchInput!: HTMLInputElement;
  private searchClearBtn!: HTMLButtonElement;
  private hideFullChk!: HTMLInputElement;
  private publicOnlyChk!: HTMLInputElement;
  private refreshBtn!: HTMLButtonElement;
  private metaSummaryEl!: HTMLSpanElement;
  private latencyBadgeEl!: HTMLSpanElement;
  private bannerEl!: HTMLDivElement;
  private roomListEl!: HTMLDivElement;

  // Create Room / Cloud World Slot Sub-modal
  private createOverlay!: HTMLDivElement;
  private createModeBtns = new Map<CreateModalMode, HTMLButtonElement>();
  private createNewFieldsWrap!: HTMLDivElement;
  private createWorldNameInput!: HTMLInputElement;
  private createWorldNameCount!: HTMLSpanElement;
  private createContinueWrap!: HTMLDivElement;
  private cloudWorldListEl!: HTMLDivElement;
  private createTitleInput!: HTMLInputElement;
  private createTitleCount!: HTMLSpanElement;
  private createDescInput!: HTMLTextAreaElement;
  private createDescCount!: HTMLSpanElement;
  private createPwdInput!: HTMLInputElement;
  private createPwdToggleBtn!: HTMLButtonElement;
  private createMaxBtns = new Map<number, HTMLButtonElement>();
  private createDiffGroup!: HTMLDivElement;
  private createDiffBtns = new Map<DifficultyId, HTMLButtonElement>();
  private createDiffDescEl!: HTMLDivElement;
  private createStartBtns = new Map<'now' | 'wait', HTMLButtonElement>();
  private createErrorEl!: HTMLDivElement;
  private createSubmitBtn!: HTMLButtonElement;

  // Password Sub-modal
  private pwdOverlay!: HTMLDivElement;
  private pwdRoomMetaEl!: HTMLDivElement;
  private pwdInput!: HTMLInputElement;
  private pwdToggleBtn!: HTMLButtonElement;
  private pwdErrorEl!: HTMLDivElement;
  private pwdSubmitBtn!: HTMLButtonElement;

  // State
  private visible = false;
  private inActiveRoom = false;
  private activeRoomId: string | null = null;
  private playerName = '';
  private charIndex = 0;
  private rooms: RoomPublicSummary[] = [];
  private cloudWorlds: CloudWorldSummary[] = [];
  private worldsLoading = false;
  private latencyMs: number | null = null;
  private loading = false;
  private searchQuery = '';
  private hideFull = false;
  private publicOnly = false;
  private autoRefreshTimer: number | null = null;

  // Create / Cloud World modal state
  private createMode: CreateModalMode = 'new';
  private selectedWorldId: string | null = null;
  private renamingWorldId: string | null = null;
  private deletingWorldId: string | null = null;
  private createMaxPlayers = 4;
  private createDifficulty: DifficultyId = 'normal';
  private createStartImmediately = true;
  private creating = false;
  private closeBackToTitleOnModalClose = false;

  // Password modal state
  private pwdTargetRoom: RoomPublicSummary | null = null;

  constructor(
    sprites: SpriteLibrary,
    cb: ServerBrowserCallbacks,
    initialName: string,
    initialChar: number
  ) {
    this.sprites = sprites;
    this.cb = cb;
    this.playerName = initialName;
    this.charIndex = initialChar;

    this.rootOverlay = document.createElement('div');
    this.rootOverlay.className = 'overlay-backdrop sb-overlay hidden';
    this.rootOverlay.id = 'raft-server-browser';

    this.buildDom();
    document.body.appendChild(this.rootOverlay);
  }

  dispose(): void {
    this.stopAutoRefresh();
    this.rootOverlay.remove();
  }

  isOpen(): boolean {
    return this.visible;
  }

  isSubModalOpen(): boolean {
    return (
      !this.createOverlay.classList.contains('hidden') ||
      !this.pwdOverlay.classList.contains('hidden')
    );
  }

  syncProfile(name: string, charIndex: number): void {
    this.playerName = name;
    this.charIndex = charIndex;
    if (this.nameInput.value !== name) {
      this.nameInput.value = name;
    }
    this.charBtns.forEach((btn, idx) => {
      btn.classList.toggle('selected', idx === charIndex % 4);
    });
  }

  getProfile(): { name: string; charIndex: number } {
    return {
      name: this.nameInput.value.trim() || this.playerName || '幸存者',
      charIndex: this.charIndex,
    };
  }

  open(opts: {
    inActiveRoom: boolean;
    activeRoomId?: string | null;
    bannerError?: string;
    openCreateMode?: CreateModalMode;
    returnToTitleOnCreateClose?: boolean;
  }): void {
    this.visible = true;
    this.inActiveRoom = opts.inActiveRoom;
    this.activeRoomId = opts.activeRoomId ?? null;
    this.closeBackToTitleOnModalClose = Boolean(opts.returnToTitleOnCreateClose);
    this.returnBtn.classList.toggle('hidden', !this.inActiveRoom);
    this.leaveBtn.classList.toggle('hidden', !this.inActiveRoom);
    this.backTitleBtn.classList.toggle('hidden', this.inActiveRoom);
    this.rootOverlay.classList.remove('hidden');
    if (opts.bannerError) {
      this.showBanner(opts.bannerError, 'error');
    } else {
      this.clearBanner();
    }
    this.refresh();
    this.startAutoRefresh();
    if (opts.openCreateMode) {
      this.openCreateModal(opts.openCreateMode);
    }
  }

  close(): void {
    this.visible = false;
    this.closeBackToTitleOnModalClose = false;
    this.closeCreateModal(false);
    this.closePasswordModal(false);
    this.rootOverlay.classList.add('hidden');
    this.stopAutoRefresh();
  }

  /** Clear account-scoped caches (cloud worlds) and public room caches on account switch. */
  resetAccountCache(): void {
    this.rooms = [];
    this.cloudWorlds = [];
    this.selectedWorldId = null;
    this.latencyMs = 0;
    this.clearBanner();
    this.renderRoomList();
    this.renderCloudWorlds();
  }

  setActiveRoomState(inActiveRoom: boolean, activeRoomId: string | null): void {
    this.inActiveRoom = inActiveRoom;
    this.activeRoomId = activeRoomId;
    this.returnBtn.classList.toggle('hidden', !this.inActiveRoom);
    this.leaveBtn.classList.toggle('hidden', !this.inActiveRoom);
    this.backTitleBtn.classList.toggle('hidden', this.inActiveRoom);
    if (this.visible) {
      this.renderRoomList();
    }
  }

  showBanner(message: string, kind: 'error' | 'info' = 'error'): void {
    this.bannerEl.textContent = message;
    this.bannerEl.className = `sb-banner kind-${kind}`;
  }

  clearBanner(): void {
    this.bannerEl.className = 'sb-banner hidden';
    this.bannerEl.textContent = '';
  }

  openPasswordPrompt(room: RoomPublicSummary, errorMessage?: string): void {
    this.pwdTargetRoom = room;
    this.pwdRoomMetaEl.innerHTML = '';

    const titleRow = document.createElement('div');
    titleRow.className = 'sb-pwd-room-title';
    titleRow.textContent = `加密 ${room.title} (#${room.roomId})`;

    const metaRow = document.createElement('div');
    metaRow.className = 'sb-pwd-room-meta';
    metaRow.textContent = `${room.currentPlayers}/${room.maxPlayers} 人 · 第 ${room.day} 天 · ${DIFFICULTY_CONFIGS[room.difficulty].label} · ${getRoomStatusLabel(room.status)}`;

    this.pwdRoomMetaEl.append(titleRow, metaRow);
    if (room.description) {
      const descRow = document.createElement('div');
      descRow.className = 'sb-pwd-room-desc';
      descRow.textContent = room.description;
      this.pwdRoomMetaEl.appendChild(descRow);
    }

    this.pwdInput.value = '';
    this.pwdInput.type = 'password';
    this.pwdToggleBtn.textContent = '显示';
    this.pwdSubmitBtn.disabled = false;
    this.pwdSubmitBtn.textContent = '验证并加入';
    if (errorMessage) {
      this.showPasswordError(errorMessage);
    } else {
      this.pwdErrorEl.classList.add('hidden');
      this.pwdErrorEl.textContent = '';
    }
    this.pwdOverlay.classList.remove('hidden');
    window.setTimeout(() => this.pwdInput.focus(), 20);
  }

  showPasswordError(message: string): void {
    this.pwdSubmitBtn.disabled = false;
    this.pwdSubmitBtn.textContent = '验证并加入';
    this.pwdErrorEl.textContent = message;
    this.pwdErrorEl.classList.remove('hidden');
    this.pwdInput.focus();
    this.pwdInput.select();
  }

  isPasswordModalOpen(): boolean {
    return !this.pwdOverlay.classList.contains('hidden');
  }

  closePasswordModal(notifyCancel = false): void {
    const wasOpen = !this.pwdOverlay.classList.contains('hidden');
    this.pwdOverlay.classList.add('hidden');
    this.pwdTargetRoom = null;
    this.pwdInput.value = '';
    this.pwdErrorEl.classList.add('hidden');
    if (notifyCancel && wasOpen) {
      this.cb.onCancelPasswordPrompt();
    }
  }

  handleEscape(): boolean {
    if (!this.visible) return false;
    if (!this.pwdOverlay.classList.contains('hidden')) {
      this.closePasswordModal(true);
      return true;
    }
    if (!this.createOverlay.classList.contains('hidden')) {
      this.closeCreateModal(true);
      return true;
    }
    if (this.inActiveRoom) {
      this.cb.onReturnToCurrentRoom();
      return true;
    }
    this.cb.onBackToTitle();
    return true;
  }

  async refresh(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.refreshBtn.disabled = true;
    this.refreshBtn.textContent = '刷新中...';
    if (this.rooms.length === 0) {
      this.renderRoomList();
    }

    try {
      const res = await this.cb.onRefreshRooms();
      if (res.ok) {
        this.rooms = res.rooms;
        this.latencyMs = res.latencyMs;
        this.latencyBadgeEl.textContent = `延迟 ~${res.latencyMs}ms`;
      } else {
        this.showBanner(res.error, 'error');
      }
    } finally {
      this.loading = false;
      this.refreshBtn.disabled = false;
      this.refreshBtn.textContent = '刷新';
      this.renderRoomList();
    }
  }

  async refreshCloudWorlds(): Promise<void> {
    this.worldsLoading = true;
    this.renderCloudWorlds();
    try {
      const res = await this.cb.onRefreshWorlds();
      if (res.ok) {
        this.cloudWorlds = res.worlds;
        if (
          this.selectedWorldId &&
          !this.cloudWorlds.some((w) => w.worldId === this.selectedWorldId)
        ) {
          this.selectedWorldId = null;
        }
        if (!this.selectedWorldId && this.cloudWorlds.length > 0) {
          this.selectedWorldId = this.cloudWorlds[0].worldId;
        }
      } else {
        this.createErrorEl.textContent = res.error;
        this.createErrorEl.classList.remove('hidden');
      }
    } finally {
      this.worldsLoading = false;
      this.renderCloudWorlds();
      this.syncCreateFormVisuals();
    }
  }

  private startAutoRefresh(): void {
    this.stopAutoRefresh();
    this.autoRefreshTimer = window.setInterval(() => {
      if (this.visible && !this.isSubModalOpen()) {
        this.refresh();
      }
    }, 8000);
  }

  private stopAutoRefresh(): void {
    if (this.autoRefreshTimer !== null) {
      window.clearInterval(this.autoRefreshTimer);
      this.autoRefreshTimer = null;
    }
  }

  openCreateModal(initialMode: CreateModalMode = 'new'): void {
    this.createMode = initialMode;
    this.createWorldNameInput.value = '';
    this.createTitleInput.value = '';
    this.createDescInput.value = '';
    this.createPwdInput.value = '';
    this.createPwdInput.type = 'password';
    this.createPwdToggleBtn.textContent = '显示';
    this.createMaxPlayers = 4;
    this.createDifficulty = 'normal';
    this.createStartImmediately = true;
    this.creating = false;
    this.renamingWorldId = null;
    this.deletingWorldId = null;
    this.createErrorEl.classList.add('hidden');
    this.createErrorEl.textContent = '';
    this.syncCreateFormVisuals();
    this.createOverlay.classList.remove('hidden');
    void this.refreshCloudWorlds();
    if (initialMode === 'new') {
      window.setTimeout(() => this.createWorldNameInput.focus(), 20);
    }
  }

  private closeCreateModal(allowReturnTitle = true): void {
    this.createOverlay.classList.add('hidden');
    this.creating = false;
    this.renamingWorldId = null;
    this.deletingWorldId = null;
    if (allowReturnTitle && this.closeBackToTitleOnModalClose) {
      this.closeBackToTitleOnModalClose = false;
      this.cb.onBackToTitle();
    }
  }

  private getSelectedWorld(): CloudWorldSummary | null {
    if (!this.selectedWorldId) return null;
    return this.cloudWorlds.find((w) => w.worldId === this.selectedWorldId) ?? null;
  }

  private syncCreateFormVisuals(): void {
    this.createModeBtns.forEach((b, m) => b.classList.toggle('active', m === this.createMode));
    const isContinue = this.createMode === 'continue';
    this.createNewFieldsWrap.classList.toggle('hidden', isContinue);
    this.createContinueWrap.classList.toggle('hidden', !isContinue);
    this.createDiffGroup.classList.toggle('hidden', isContinue);

    this.createWorldNameCount.textContent = `${this.createWorldNameInput.value.trim().length}/${WORLD_NAME_MAX_LEN}`;
    this.createTitleCount.textContent = `${this.createTitleInput.value.trim().length}/${ROOM_TITLE_MAX_LEN}`;
    this.createDescCount.textContent = `${this.createDescInput.value.trim().length}/${ROOM_DESC_MAX_LEN}`;
    this.createMaxBtns.forEach((b, n) => b.classList.toggle('active', n === this.createMaxPlayers));
    this.createDiffBtns.forEach((b, d) => b.classList.toggle('active', d === this.createDifficulty));
    this.createDiffDescEl.textContent = DIFFICULTY_CONFIGS[this.createDifficulty].desc;
    this.createStartBtns.get('now')?.classList.toggle('active', this.createStartImmediately);
    this.createStartBtns.get('wait')?.classList.toggle('active', !this.createStartImmediately);

    const selWorld = this.getSelectedWorld();
    if (isContinue) {
      this.createTitleInput.placeholder = selWorld
        ? `留空默认使用「${selWorld.name}」`
        : '请先选择上方一个云存档世界';
      if (this.creating) {
        this.createSubmitBtn.disabled = true;
        this.createSubmitBtn.textContent = '正在载入世界...';
      } else if (!selWorld) {
        this.createSubmitBtn.disabled = true;
        this.createSubmitBtn.textContent = '请选择云存档世界';
      } else if (selWorld.activeRoomId && selWorld.activePlayers > 0) {
        this.createSubmitBtn.disabled = false;
        this.createSubmitBtn.textContent = `加入活跃房间 #${selWorld.activeRoomId}`;
      } else {
        this.createSubmitBtn.disabled = false;
        this.createSubmitBtn.textContent = `续档开房：${selWorld.name}`;
      }
    } else {
      this.createTitleInput.placeholder = '留空默认与世界名称一致';
      this.createSubmitBtn.disabled = this.creating;
      this.createSubmitBtn.textContent = this.creating
        ? '正在创建...'
        : this.createStartImmediately
          ? '新建世界并起航'
          : '新建世界并进入等待大厅';
    }
  }

  private renderCloudWorlds(): void {
    this.cloudWorldListEl.innerHTML = '';

    if (this.worldsLoading && this.cloudWorlds.length === 0) {
      const el = document.createElement('div');
      el.className = 'sb-world-empty';
      el.textContent = '正在从服务端读取你的云存档世界槽位...';
      this.cloudWorldListEl.appendChild(el);
      return;
    }

    if (this.cloudWorlds.length === 0) {
      const el = document.createElement('div');
      el.className = 'sb-world-empty';
      const txt = document.createElement('div');
      txt.textContent = '你还没有云存档世界。切换到「新建世界」创建你的第一个漂流海域吧！';
      const goNewBtn = document.createElement('button');
      goNewBtn.type = 'button';
      goNewBtn.className = 'ink-btn primary copy-mini';
      goNewBtn.textContent = '＋ 去新建世界';
      goNewBtn.addEventListener('click', () => {
        this.createMode = 'new';
        this.syncCreateFormVisuals();
      });
      el.append(txt, goNewBtn);
      this.cloudWorldListEl.appendChild(el);
      return;
    }

    for (const w of this.cloudWorlds) {
      const isSelected = w.worldId === this.selectedWorldId;
      const isRenaming = w.worldId === this.renamingWorldId;
      const isDeleting = w.worldId === this.deletingWorldId;

      const card = document.createElement('div');
      card.className = `sb-world-card${isSelected ? ' selected' : ''}`;
      card.dataset.worldId = w.worldId;
      card.addEventListener('click', () => {
        if (isRenaming) return;
        this.selectedWorldId = w.worldId;
        this.deletingWorldId = null;
        this.createErrorEl.classList.add('hidden');
        this.renderCloudWorlds();
        this.syncCreateFormVisuals();
      });

      const left = document.createElement('div');
      left.className = 'sb-world-main';

      if (isRenaming) {
        const renForm = document.createElement('div');
        renForm.className = 'sb-world-rename-row';
        renForm.addEventListener('click', (e) => e.stopPropagation());
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'ink-input sb-world-rename-input';
        inp.maxLength = WORLD_NAME_MAX_LEN;
        inp.value = w.name;
        const okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.className = 'ink-btn primary copy-mini';
        okBtn.textContent = '保存';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'ink-btn copy-mini';
        cancelBtn.textContent = '取消';
        const commitRename = async () => {
          const nextName = inp.value.trim();
          if (!nextName) return;
          okBtn.disabled = true;
          const res = await this.cb.onRenameWorld(w.worldId, nextName);
          if (!res.ok) {
            this.createErrorEl.textContent = res.error;
            this.createErrorEl.classList.remove('hidden');
            okBtn.disabled = false;
            return;
          }
          this.renamingWorldId = null;
          this.createErrorEl.classList.add('hidden');
          await this.refreshCloudWorlds();
        };
        okBtn.addEventListener('click', () => void commitRename());
        cancelBtn.addEventListener('click', () => {
          this.renamingWorldId = null;
          this.renderCloudWorlds();
        });
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void commitRename();
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            this.renamingWorldId = null;
            this.renderCloudWorlds();
          }
        });
        renForm.append(inp, okBtn, cancelBtn);
        left.appendChild(renForm);
        window.setTimeout(() => {
          inp.focus();
          inp.select();
        }, 10);
      } else {
        const head = document.createElement('div');
        head.className = 'sb-world-head';
        const nm = document.createElement('strong');
        nm.className = 'sb-world-name';
        nm.textContent = w.name;
        const dayTag = document.createElement('span');
        dayTag.className = 'sb-tag status-sailing';
        dayTag.textContent = `第 ${w.day} 天`;
        const diffTag = document.createElement('span');
        diffTag.className = 'sb-tag diff';
        diffTag.textContent = DIFFICULTY_CONFIGS[w.difficulty]?.label ?? w.difficulty;
        const tileTag = document.createElement('span');
        tileTag.className = 'sb-tag open';
        tileTag.textContent = `${w.tileCount} 格木筏`;
        head.append(nm, dayTag, diffTag, tileTag);
        if (w.activeRoomId && w.activePlayers > 0) {
          const liveTag = document.createElement('span');
          liveTag.className = 'sb-tag code';
          liveTag.textContent = `航行中 #${w.activeRoomId}`;
          head.appendChild(liveTag);
        }

        const sub = document.createElement('div');
        sub.className = 'sb-world-meta';
        sub.textContent = `上次游玩：${formatLastPlayed(w.lastPlayedAt)}${w.hasBackup ? ' · 已含滚动备份' : ''}`;
        left.append(head, sub);
      }

      const right = document.createElement('div');
      right.className = 'sb-world-actions';
      right.addEventListener('click', (e) => e.stopPropagation());

      if (isDeleting) {
        const warn = document.createElement('span');
        warn.className = 'sb-del-confirm-txt';
        warn.textContent = '确定删除?';
        const yesBtn = document.createElement('button');
        yesBtn.type = 'button';
        yesBtn.className = 'ink-btn copy-mini demolish-accent';
        yesBtn.textContent = '确认删除';
        yesBtn.addEventListener('click', async () => {
          yesBtn.disabled = true;
          const res = await this.cb.onDeleteWorld(w.worldId);
          if (!res.ok) {
            this.createErrorEl.textContent = res.error;
            this.createErrorEl.classList.remove('hidden');
            yesBtn.disabled = false;
            return;
          }
          this.deletingWorldId = null;
          if (this.selectedWorldId === w.worldId) {
            this.selectedWorldId = null;
          }
          this.createErrorEl.classList.add('hidden');
          await this.refreshCloudWorlds();
        });
        const noBtn = document.createElement('button');
        noBtn.type = 'button';
        noBtn.className = 'ink-btn copy-mini';
        noBtn.textContent = '取消';
        noBtn.addEventListener('click', () => {
          this.deletingWorldId = null;
          this.renderCloudWorlds();
        });
        right.append(warn, yesBtn, noBtn);
      } else if (!isRenaming) {
        const renameBtn = document.createElement('button');
        renameBtn.type = 'button';
        renameBtn.className = 'ink-btn copy-mini';
        renameBtn.textContent = '重命名';
        renameBtn.addEventListener('click', () => {
          this.renamingWorldId = w.worldId;
          this.deletingWorldId = null;
          this.renderCloudWorlds();
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'ink-btn copy-mini demolish-accent';
        delBtn.textContent = '删除';
        delBtn.addEventListener('click', () => {
          this.deletingWorldId = w.worldId;
          this.renamingWorldId = null;
          this.renderCloudWorlds();
        });

        right.append(renameBtn, delBtn);
      }

      card.append(left, right);
      this.cloudWorldListEl.appendChild(card);
    }
  }

  private async submitCreateRoom(): Promise<void> {
    if (this.creating) return;
    const worldName = this.createWorldNameInput.value.trim();
    const title = this.createTitleInput.value.trim();
    const description = this.createDescInput.value.trim();
    const password = this.createPwdInput.value;

    if (this.createMode === 'new' && worldName.length > WORLD_NAME_MAX_LEN) {
      this.createErrorEl.textContent = `世界名称不能超过 ${WORLD_NAME_MAX_LEN} 个字符`;
      this.createErrorEl.classList.remove('hidden');
      return;
    }
    if (title.length > ROOM_TITLE_MAX_LEN) {
      this.createErrorEl.textContent = `房间标题不能超过 ${ROOM_TITLE_MAX_LEN} 个字符`;
      this.createErrorEl.classList.remove('hidden');
      return;
    }
    if (description.length > ROOM_DESC_MAX_LEN) {
      this.createErrorEl.textContent = `房间描述不能超过 ${ROOM_DESC_MAX_LEN} 个字符`;
      this.createErrorEl.classList.remove('hidden');
      return;
    }
    if (password.length > ROOM_PASSWORD_MAX_LEN) {
      this.createErrorEl.textContent = `房间密码不能超过 ${ROOM_PASSWORD_MAX_LEN} 个字符`;
      this.createErrorEl.classList.remove('hidden');
      return;
    }

    const selWorld = this.createMode === 'continue' ? this.getSelectedWorld() : null;
    if (this.createMode === 'continue') {
      if (!selWorld) {
        this.createErrorEl.textContent = '请先选择一个云存档世界槽位';
        this.createErrorEl.classList.remove('hidden');
        return;
      }
      if (selWorld.activeRoomId && selWorld.activePlayers > 0) {
        const activeCode = selWorld.activeRoomId;
        this.closeCreateModal(false);
        this.cb.onQuickJoinCode(activeCode);
        return;
      }
    }

    this.creating = true;
    this.createErrorEl.classList.add('hidden');
    this.syncCreateFormVisuals();

    const prof = this.getProfile();
    const req: CreateRoomRequest =
      this.createMode === 'continue' && selWorld
        ? {
            worldId: selWorld.worldId,
            title: title || selWorld.name,
            description,
            password: password || undefined,
            maxPlayers: this.createMaxPlayers,
            difficulty: selWorld.difficulty,
            hostName: prof.name,
            startImmediately: this.createStartImmediately,
          }
        : {
            worldName: worldName || title || undefined,
            title: title || worldName || undefined,
            description,
            password: password || undefined,
            maxPlayers: this.createMaxPlayers,
            difficulty: this.createDifficulty,
            hostName: prof.name,
            startImmediately: this.createStartImmediately,
          };

    const res = await this.cb.onCreateRoom(req);
    this.creating = false;
    if (!res.ok) {
      if (res.code === 'WORLD_ALREADY_HOSTED' && res.activeRoomId) {
        this.closeCreateModal(false);
        this.cb.onQuickJoinCode(res.activeRoomId);
        return;
      }
      this.createErrorEl.textContent = res.error;
      this.createErrorEl.classList.remove('hidden');
      this.syncCreateFormVisuals();
      return;
    }

    this.closeBackToTitleOnModalClose = false;
    this.closeCreateModal(false);
    this.cb.onJoinRoom(res.room, password || undefined);
  }

  private renderRoomList(): void {
    const q = this.searchQuery.trim().toLowerCase();
    const filtered = this.rooms.filter((r) => {
      if (this.hideFull && r.currentPlayers >= r.maxPlayers) return false;
      if (this.publicOnly && r.hasPassword) return false;
      if (q) {
        const hit =
          r.roomId.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q) ||
          r.hostName.toLowerCase().includes(q) ||
          (r.worldName || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    const totalPlayers = this.rooms.reduce((sum, r) => sum + r.currentPlayers, 0);
    this.metaSummaryEl.textContent = `活跃房间 ${this.rooms.length} · 在线 ${totalPlayers} 人`;

    this.roomListEl.innerHTML = '';

    if (this.loading && this.rooms.length === 0) {
      const el = document.createElement('div');
      el.className = 'sb-empty';
      el.textContent = '正在扫描附近海域的漂流木筏...';
      this.roomListEl.appendChild(el);
      return;
    }

    if (this.rooms.length === 0) {
      const el = document.createElement('div');
      el.className = 'sb-empty';
      const txt = document.createElement('div');
      txt.textContent = '当前海面还没有活跃房间，成为第一位起航的船长吧！';
      const row = document.createElement('div');
      row.className = 'sb-empty-actions';
      const btnNew = document.createElement('button');
      btnNew.type = 'button';
      btnNew.className = 'ink-btn primary sb-empty-btn';
      btnNew.textContent = '＋ 新建世界开房';
      btnNew.addEventListener('click', () => this.openCreateModal('new'));
      const btnCloud = document.createElement('button');
      btnCloud.type = 'button';
      btnCloud.className = 'ink-btn sb-empty-btn';
      btnCloud.textContent = '从云存档续档';
      btnCloud.addEventListener('click', () => this.openCreateModal('continue'));
      row.append(btnNew, btnCloud);
      el.append(txt, row);
      this.roomListEl.appendChild(el);
      return;
    }

    if (filtered.length === 0) {
      const el = document.createElement('div');
      el.className = 'sb-empty';
      const txt = document.createElement('div');
      txt.textContent = '没有符合当前筛选条件的房间';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ink-btn sb-empty-btn';
      btn.textContent = '重置搜索与筛选';
      btn.addEventListener('click', () => {
        this.searchQuery = '';
        this.searchInput.value = '';
        this.searchClearBtn.classList.add('hidden');
        this.hideFull = false;
        this.hideFullChk.checked = false;
        this.publicOnly = false;
        this.publicOnlyChk.checked = false;
        this.renderRoomList();
      });
      el.append(txt, btn);
      this.roomListEl.appendChild(el);
      return;
    }

    for (const room of filtered) {
      const isFull = room.currentPlayers >= room.maxPlayers;
      const isCurrent = this.inActiveRoom && this.activeRoomId === room.roomId;

      const card = document.createElement('div');
      card.className = `sb-room-card${isFull ? ' is-full' : ''}${isCurrent ? ' is-current' : ''}`;

      const mainCol = document.createElement('div');
      mainCol.className = 'sb-room-main';

      const head = document.createElement('div');
      head.className = 'sb-room-head';

      const title = document.createElement('div');
      title.className = 'sb-room-title';
      title.textContent = room.title;

      const codeBadge = document.createElement('span');
      codeBadge.className = 'sb-tag code';
      codeBadge.textContent = `#${room.roomId}`;

      const lockBadge = document.createElement('span');
      lockBadge.className = `sb-tag ${room.hasPassword ? 'locked' : 'open'}`;
      lockBadge.textContent = room.hasPassword ? '加密' : '公开';

      const statusBadge = document.createElement('span');
      statusBadge.className = `sb-tag status-${room.status}`;
      statusBadge.textContent = getRoomStatusLabel(room.status);

      const diffBadge = document.createElement('span');
      diffBadge.className = 'sb-tag diff';
      diffBadge.textContent = DIFFICULTY_CONFIGS[room.difficulty]?.label ?? room.difficulty;

      head.append(title, codeBadge, lockBadge, statusBadge, diffBadge);

      const desc = document.createElement('div');
      desc.className = `sb-room-desc${room.description ? '' : ' muted'}`;
      desc.textContent = room.description || '房主未填写房间描述，直接登船一起漂流吧';

      const meta = document.createElement('div');
      meta.className = 'sb-room-meta';

      const hostSpan = document.createElement('span');
      hostSpan.textContent = `房主: ${room.hostName}`;

      const daySpan = document.createElement('span');
      daySpan.textContent = `第 ${room.day} 天`;

      const activeSpan = document.createElement('span');
      activeSpan.textContent =
        this.latencyMs !== null
          ? `${formatUpdatedAgo(room.updatedAt)} · ~${this.latencyMs}ms`
          : formatUpdatedAgo(room.updatedAt);

      meta.append(hostSpan, daySpan, activeSpan);
      mainCol.append(head, desc, meta);

      const rightCol = document.createElement('div');
      rightCol.className = 'sb-room-right';

      const countBox = document.createElement('div');
      countBox.className = `sb-player-cap${isFull ? ' full' : ''}`;
      countBox.textContent = `${room.currentPlayers} / ${room.maxPlayers}`;

      const joinBtn = document.createElement('button');
      joinBtn.type = 'button';
      if (isCurrent) {
        joinBtn.className = 'ink-btn sb-join-btn current';
        joinBtn.textContent = '返回木筏';
        joinBtn.addEventListener('click', () => this.cb.onReturnToCurrentRoom());
      } else if (isFull) {
        joinBtn.className = 'ink-btn sb-join-btn full';
        joinBtn.textContent = '已满';
        joinBtn.addEventListener('click', () => {
          this.showBanner(
            `房间 ${room.title} (#${room.roomId}) 已满 (${room.currentPlayers}/${room.maxPlayers})`,
            'error'
          );
        });
      } else if (room.hasPassword) {
        joinBtn.className = 'ink-btn primary sb-join-btn';
        joinBtn.textContent = '密码加入';
        joinBtn.addEventListener('click', () => {
          this.clearBanner();
          this.openPasswordPrompt(room);
        });
      } else {
        joinBtn.className = 'ink-btn primary sb-join-btn';
        joinBtn.textContent = '登船加入';
        joinBtn.addEventListener('click', () => {
          this.clearBanner();
          this.cb.onJoinRoom(room);
        });
      }

      rightCol.append(countBox, joinBtn);
      card.append(mainCol, rightCol);
      this.roomListEl.appendChild(card);
    }
  }

  private buildDom(): void {
    const card = document.createElement('div');
    card.className = 'sb-card';

    // Header
    const header = document.createElement('div');
    header.className = 'sb-header';

    const titleWrap = document.createElement('div');
    const titleEl = document.createElement('div');
    titleEl.className = 'sb-title';
    titleEl.textContent = '纸片漂流 · 联机大厅';
    const subEl = document.createElement('div');
    subEl.className = 'sb-subtitle';
    subEl.textContent = '2–4 人实时海上生存 · 服务端自动云存档 · 浏览房间或续档开房';
    titleWrap.append(titleEl, subEl);

    const headerActions = document.createElement('div');
    headerActions.className = 'sb-header-actions';

    this.backTitleBtn = document.createElement('button');
    this.backTitleBtn.type = 'button';
    this.backTitleBtn.id = 'sb-back-title-btn';
    this.backTitleBtn.className = 'ink-btn sb-hdr-btn';
    this.backTitleBtn.textContent = '返回主菜单';
    this.backTitleBtn.addEventListener('click', () => this.cb.onBackToTitle());

    this.returnBtn = document.createElement('button');
    this.returnBtn.type = 'button';
    this.returnBtn.className = 'ink-btn sb-hdr-btn hidden';
    this.returnBtn.textContent = '返回当前木筏';
    this.returnBtn.addEventListener('click', () => this.cb.onReturnToCurrentRoom());

    this.leaveBtn = document.createElement('button');
    this.leaveBtn.type = 'button';
    this.leaveBtn.className = 'ink-btn sb-hdr-btn demolish-accent hidden';
    this.leaveBtn.textContent = '保存并退出房间';
    this.leaveBtn.addEventListener('click', () => this.cb.onLeaveCurrentRoom());

    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'ink-btn sb-hdr-btn';
    settingsBtn.textContent = '设置';
    settingsBtn.addEventListener('click', () => this.cb.onOpenSettings());

    const cloudBtn = document.createElement('button');
    cloudBtn.type = 'button';
    cloudBtn.id = 'sb-cloud-worlds-btn';
    cloudBtn.className = 'ink-btn sb-hdr-btn';
    cloudBtn.textContent = '云存档续档';
    cloudBtn.addEventListener('click', () => this.openCreateModal('continue'));

    const createBtn = document.createElement('button');
    createBtn.type = 'button';
    createBtn.id = 'sb-create-room-btn';
    createBtn.className = 'ink-btn primary sb-create-btn';
    createBtn.textContent = '＋ 创建房间';
    createBtn.addEventListener('click', () => this.openCreateModal('new'));

    headerActions.append(
      this.backTitleBtn,
      this.returnBtn,
      this.leaveBtn,
      settingsBtn,
      cloudBtn,
      createBtn
    );
    header.append(titleWrap, headerActions);

    // Top row: Player profile + Quick join by room code
    const topRow = document.createElement('div');
    topRow.className = 'sb-top-row';

    const profileBox = document.createElement('div');
    profileBox.className = 'sb-profile-box';

    const nameWrap = document.createElement('div');
    nameWrap.className = 'sb-inline-field';
    const nameLbl = document.createElement('label');
    nameLbl.className = 'field-label';
    nameLbl.textContent = '幸存者昵称';
    this.nameInput = document.createElement('input');
    this.nameInput.type = 'text';
    this.nameInput.className = 'ink-input sb-name-input';
    this.nameInput.maxLength = 10;
    this.nameInput.value = this.playerName;
    this.nameInput.addEventListener('input', () => {
      const p = this.getProfile();
      this.playerName = p.name;
      this.cb.onProfileChange(p.name, p.charIndex);
    });
    nameWrap.append(nameLbl, this.nameInput);

    const charPicker = document.createElement('div');
    charPicker.className = 'sb-char-picker';
    this.charBtns = [];
    for (let i = 0; i < 4; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sb-char-btn${i === this.charIndex % 4 ? ' selected' : ''}`;
      btn.title = CHARACTER_NAMES[i];
      btn.appendChild(clonePortraitCanvas(this.sprites.characters[i]?.portraitCanvas));
      const nm = document.createElement('span');
      nm.textContent = CHARACTER_NAMES[i];
      btn.appendChild(nm);
      btn.addEventListener('click', () => {
        this.charIndex = i;
        this.charBtns.forEach((b, idx) => b.classList.toggle('selected', idx === i));
        const p = this.getProfile();
        this.cb.onProfileChange(p.name, p.charIndex);
      });
      this.charBtns.push(btn);
      charPicker.appendChild(btn);
    }
    profileBox.append(nameWrap, charPicker);

    const quickForm = document.createElement('form');
    quickForm.className = 'sb-quick-join';
    const qLbl = document.createElement('label');
    qLbl.className = 'field-label';
    qLbl.textContent = '按房间号快速加入';
    const qRow = document.createElement('div');
    qRow.className = 'sb-quick-row';
    this.quickCodeInput = document.createElement('input');
    this.quickCodeInput.type = 'text';
    this.quickCodeInput.className = 'ink-input sb-code-input';
    this.quickCodeInput.maxLength = 6;
    this.quickCodeInput.placeholder = '如 ABCD';
    const qBtn = document.createElement('button');
    qBtn.type = 'submit';
    qBtn.className = 'ink-btn sb-quick-btn';
    qBtn.textContent = '加入';
    qRow.append(this.quickCodeInput, qBtn);
    quickForm.append(qLbl, qRow);
    quickForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = sanitizeRoomCode(this.quickCodeInput.value);
      if (!code) {
        this.showBanner('请输入有效的房间号（3–6 位字母或数字）', 'error');
        this.quickCodeInput.focus();
        return;
      }
      this.quickCodeInput.value = code;
      this.clearBanner();
      this.cb.onQuickJoinCode(code);
    });

    topRow.append(profileBox, quickForm);

    // Filter & Search Toolbar
    const filterBar = document.createElement('div');
    filterBar.className = 'sb-filter-bar';

    const searchWrap = document.createElement('div');
    searchWrap.className = 'sb-search-wrap';
    this.searchInput = document.createElement('input');
    this.searchInput.type = 'text';
    this.searchInput.className = 'ink-input sb-search-input';
    this.searchInput.placeholder = '搜索房间标题 / 世界名 / 房主 / 房间号...';
    this.searchInput.addEventListener('input', () => {
      this.searchQuery = this.searchInput.value;
      this.searchClearBtn.classList.toggle('hidden', !this.searchQuery);
      this.renderRoomList();
    });
    this.searchClearBtn = document.createElement('button');
    this.searchClearBtn.type = 'button';
    this.searchClearBtn.className = 'sb-search-clear hidden';
    this.searchClearBtn.textContent = '×';
    this.searchClearBtn.addEventListener('click', () => {
      this.searchQuery = '';
      this.searchInput.value = '';
      this.searchClearBtn.classList.add('hidden');
      this.renderRoomList();
      this.searchInput.focus();
    });
    searchWrap.append(this.searchInput, this.searchClearBtn);

    const toggleWrap = document.createElement('div');
    toggleWrap.className = 'sb-toggles';

    const mkToggle = (label: string, onChange: (checked: boolean) => void) => {
      const lbl = document.createElement('label');
      lbl.className = 'sb-check';
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.addEventListener('change', () => onChange(chk.checked));
      const sp = document.createElement('span');
      sp.textContent = label;
      lbl.append(chk, sp);
      return { lbl, chk };
    };

    const hf = mkToggle('隐藏已满', (v) => {
      this.hideFull = v;
      this.renderRoomList();
    });
    this.hideFullChk = hf.chk;

    const po = mkToggle('仅看公开房', (v) => {
      this.publicOnly = v;
      this.renderRoomList();
    });
    this.publicOnlyChk = po.chk;

    toggleWrap.append(hf.lbl, po.lbl);

    const rightTools = document.createElement('div');
    rightTools.className = 'sb-right-tools';
    this.metaSummaryEl = document.createElement('span');
    this.metaSummaryEl.className = 'sb-meta-pill';
    this.metaSummaryEl.textContent = '活跃房间 0 · 在线 0 人';

    this.latencyBadgeEl = document.createElement('span');
    this.latencyBadgeEl.className = 'sb-meta-pill latency';
    this.latencyBadgeEl.textContent = '延迟 --ms';

    this.refreshBtn = document.createElement('button');
    this.refreshBtn.type = 'button';
    this.refreshBtn.className = 'ink-btn sb-refresh-btn';
    this.refreshBtn.textContent = '刷新';
    this.refreshBtn.addEventListener('click', () => {
      this.clearBanner();
      this.refresh();
    });

    rightTools.append(this.metaSummaryEl, this.latencyBadgeEl, this.refreshBtn);
    filterBar.append(searchWrap, toggleWrap, rightTools);

    this.bannerEl = document.createElement('div');
    this.bannerEl.className = 'sb-banner hidden';

    this.roomListEl = document.createElement('div');
    this.roomListEl.className = 'sb-room-list';

    card.append(header, topRow, filterBar, this.bannerEl, this.roomListEl);
    this.rootOverlay.appendChild(card);

    this.buildCreateModal();
    this.buildPasswordModal();
  }

  private buildCreateModal(): void {
    this.createOverlay = document.createElement('div');
    this.createOverlay.className = 'sb-submodal-backdrop hidden';
    this.createOverlay.addEventListener('click', (e) => {
      if (e.target === this.createOverlay) this.closeCreateModal(true);
    });

    const box = document.createElement('div');
    box.className = 'sb-submodal-card create-card';

    const head = document.createElement('div');
    head.className = 'sb-submodal-head';
    const hTitle = document.createElement('div');
    hTitle.className = 'sb-submodal-title';
    hTitle.textContent = '创建房间 / 云存档世界';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ink-btn copy-mini';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.closeCreateModal(true));
    head.append(hTitle, closeBtn);

    // Two-Mode Tabs: New World vs Continue Cloud World Slot
    const modeTabs = document.createElement('div');
    modeTabs.className = 'sb-mode-tabs';
    const modeNewBtn = document.createElement('button');
    modeNewBtn.type = 'button';
    modeNewBtn.id = 'sb-mode-new-btn';
    modeNewBtn.className = 'ink-btn sb-mode-tab active';
    modeNewBtn.textContent = '＋ 新建世界';
    modeNewBtn.addEventListener('click', () => {
      this.createMode = 'new';
      this.createErrorEl.classList.add('hidden');
      this.syncCreateFormVisuals();
    });

    const modeContBtn = document.createElement('button');
    modeContBtn.type = 'button';
    modeContBtn.id = 'sb-mode-continue-btn';
    modeContBtn.className = 'ink-btn sb-mode-tab';
    modeContBtn.textContent = '继续已有世界（云存档槽位）';
    modeContBtn.addEventListener('click', () => {
      this.createMode = 'continue';
      this.createErrorEl.classList.add('hidden');
      this.syncCreateFormVisuals();
      void this.refreshCloudWorlds();
    });
    this.createModeBtns.set('new', modeNewBtn);
    this.createModeBtns.set('continue', modeContBtn);
    modeTabs.append(modeNewBtn, modeContBtn);

    const body = document.createElement('div');
    body.className = 'sb-form';

    // Mode 1: New World Name
    this.createNewFieldsWrap = document.createElement('div');
    this.createNewFieldsWrap.className = 'field-group';
    const wnLblRow = document.createElement('div');
    wnLblRow.className = 'sb-label-row';
    const wnLbl = document.createElement('label');
    wnLbl.className = 'field-label';
    wnLbl.textContent = '世界名称（自动云同步保存）';
    this.createWorldNameCount = document.createElement('span');
    this.createWorldNameCount.className = 'sb-char-count';
    wnLblRow.append(wnLbl, this.createWorldNameCount);
    this.createWorldNameInput = document.createElement('input');
    this.createWorldNameInput.type = 'text';
    this.createWorldNameInput.id = 'sb-world-name-input';
    this.createWorldNameInput.className = 'ink-input';
    this.createWorldNameInput.maxLength = WORLD_NAME_MAX_LEN;
    this.createWorldNameInput.placeholder = '例如：晴空一号海域（留空自动命名）';
    this.createWorldNameInput.addEventListener('input', () => this.syncCreateFormVisuals());
    this.createNewFieldsWrap.append(wnLblRow, this.createWorldNameInput);

    // Mode 2: Cloud World Slots List
    this.createContinueWrap = document.createElement('div');
    this.createContinueWrap.className = 'sb-cloud-wrap hidden';
    const cwHead = document.createElement('div');
    cwHead.className = 'sb-label-row';
    const cwLbl = document.createElement('span');
    cwLbl.className = 'field-label';
    cwLbl.textContent = '选择要继续的云存档世界（服务端自动备份）';
    const cwRefBtn = document.createElement('button');
    cwRefBtn.type = 'button';
    cwRefBtn.className = 'ink-btn copy-mini';
    cwRefBtn.textContent = '刷新存档';
    cwRefBtn.addEventListener('click', () => void this.refreshCloudWorlds());
    cwHead.append(cwLbl, cwRefBtn);
    this.cloudWorldListEl = document.createElement('div');
    this.cloudWorldListEl.className = 'sb-world-list';
    this.createContinueWrap.append(cwHead, this.cloudWorldListEl);

    // Room Title
    const titleGroup = document.createElement('div');
    titleGroup.className = 'field-group';
    const titleLblRow = document.createElement('div');
    titleLblRow.className = 'sb-label-row';
    const titleLbl = document.createElement('label');
    titleLbl.className = 'field-label';
    titleLbl.textContent = '大厅房间标题（可选）';
    this.createTitleCount = document.createElement('span');
    this.createTitleCount.className = 'sb-char-count';
    titleLblRow.append(titleLbl, this.createTitleCount);
    this.createTitleInput = document.createElement('input');
    this.createTitleInput.type = 'text';
    this.createTitleInput.className = 'ink-input';
    this.createTitleInput.maxLength = ROOM_TITLE_MAX_LEN;
    this.createTitleInput.placeholder = '留空默认与世界名称一致';
    this.createTitleInput.addEventListener('input', () => this.syncCreateFormVisuals());
    titleGroup.append(titleLblRow, this.createTitleInput);

    // Description
    const descGroup = document.createElement('div');
    descGroup.className = 'field-group';
    const descLblRow = document.createElement('div');
    descLblRow.className = 'sb-label-row';
    const descLbl = document.createElement('label');
    descLbl.className = 'field-label';
    descLbl.textContent = '房间描述（可选）';
    this.createDescCount = document.createElement('span');
    this.createDescCount.className = 'sb-char-count';
    descLblRow.append(descLbl, this.createDescCount);
    this.createDescInput = document.createElement('textarea');
    this.createDescInput.className = 'ink-input sb-textarea';
    this.createDescInput.rows = 2;
    this.createDescInput.maxLength = ROOM_DESC_MAX_LEN;
    this.createDescInput.placeholder = '例如：欢迎萌新一起建大船、慢慢推主线...';
    this.createDescInput.addEventListener('input', () => this.syncCreateFormVisuals());
    descGroup.append(descLblRow, this.createDescInput);

    // Password + Max Players
    const twoCol = document.createElement('div');
    twoCol.className = 'sb-two-col';

    const pwdGroup = document.createElement('div');
    pwdGroup.className = 'field-group';
    const pwdLbl = document.createElement('label');
    pwdLbl.className = 'field-label';
    pwdLbl.textContent = '房间密码（留空即公开）';
    const pwdRow = document.createElement('div');
    pwdRow.className = 'sb-pwd-row';
    this.createPwdInput = document.createElement('input');
    this.createPwdInput.type = 'password';
    this.createPwdInput.className = 'ink-input';
    this.createPwdInput.maxLength = ROOM_PASSWORD_MAX_LEN;
    this.createPwdInput.placeholder = '可选密码';
    this.createPwdInput.autocomplete = 'new-password';
    this.createPwdToggleBtn = document.createElement('button');
    this.createPwdToggleBtn.type = 'button';
    this.createPwdToggleBtn.className = 'ink-btn copy-mini';
    this.createPwdToggleBtn.textContent = '显示';
    this.createPwdToggleBtn.addEventListener('click', () => {
      const hidden = this.createPwdInput.type === 'password';
      this.createPwdInput.type = hidden ? 'text' : 'password';
      this.createPwdToggleBtn.textContent = hidden ? '隐藏' : '显示';
    });
    pwdRow.append(this.createPwdInput, this.createPwdToggleBtn);
    pwdGroup.append(pwdLbl, pwdRow);

    const maxGroup = document.createElement('div');
    maxGroup.className = 'field-group';
    const maxLbl = document.createElement('label');
    maxLbl.className = 'field-label';
    maxLbl.textContent = '人数上限 (2–4人)';
    const maxRow = document.createElement('div');
    maxRow.className = 'sb-seg-row';
    for (const cap of [2, 3, 4]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ink-btn sb-seg-btn';
      b.textContent = `${cap}人`;
      b.addEventListener('click', () => {
        this.createMaxPlayers = cap;
        this.syncCreateFormVisuals();
      });
      this.createMaxBtns.set(cap, b);
      maxRow.appendChild(b);
    }
    maxGroup.append(maxLbl, maxRow);
    twoCol.append(pwdGroup, maxGroup);

    // Difficulty selector (shown for New World mode)
    this.createDiffGroup = document.createElement('div');
    this.createDiffGroup.className = 'field-group';
    const diffLbl = document.createElement('label');
    diffLbl.className = 'field-label';
    diffLbl.textContent = '世界默认难度';
    const diffRow = document.createElement('div');
    diffRow.className = 'sb-seg-row wrap';
    for (const d of DIFFICULTY_ORDER) {
      const cfg = DIFFICULTY_CONFIGS[d];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ink-btn sb-seg-btn';
      b.textContent = cfg.label;
      b.title = cfg.desc;
      b.addEventListener('click', () => {
        this.createDifficulty = d;
        this.syncCreateFormVisuals();
      });
      this.createDiffBtns.set(d, b);
      diffRow.appendChild(b);
    }
    this.createDiffDescEl = document.createElement('div');
    this.createDiffDescEl.className = 'sb-hint-line';
    this.createDiffGroup.append(diffLbl, diffRow, this.createDiffDescEl);

    // Start mode
    const startGroup = document.createElement('div');
    startGroup.className = 'field-group';
    const startLbl = document.createElement('label');
    startLbl.className = 'field-label';
    startLbl.textContent = '开局方式';
    const startRow = document.createElement('div');
    startRow.className = 'sb-seg-row';
    const btnNow = document.createElement('button');
    btnNow.type = 'button';
    btnNow.className = 'ink-btn sb-seg-btn';
    btnNow.textContent = '立即起航（航行中）';
    btnNow.addEventListener('click', () => {
      this.createStartImmediately = true;
      this.syncCreateFormVisuals();
    });
    const btnWait = document.createElement('button');
    btnWait.type = 'button';
    btnWait.className = 'ink-btn sb-seg-btn';
    btnWait.textContent = '等待队友集结（等待中）';
    btnWait.addEventListener('click', () => {
      this.createStartImmediately = false;
      this.syncCreateFormVisuals();
    });
    this.createStartBtns.set('now', btnNow);
    this.createStartBtns.set('wait', btnWait);
    startRow.append(btnNow, btnWait);
    startGroup.append(startLbl, startRow);

    this.createErrorEl = document.createElement('div');
    this.createErrorEl.className = 'sb-inline-error hidden';

    const footer = document.createElement('div');
    footer.className = 'sb-submodal-footer';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'ink-btn';
    cancelBtn.textContent = '取消';
    cancelBtn.addEventListener('click', () => this.closeCreateModal(true));
    this.createSubmitBtn = document.createElement('button');
    this.createSubmitBtn.type = 'button';
    this.createSubmitBtn.id = 'sb-create-submit-btn';
    this.createSubmitBtn.className = 'ink-btn primary';
    this.createSubmitBtn.textContent = '新建世界并起航';
    this.createSubmitBtn.addEventListener('click', () => void this.submitCreateRoom());
    footer.append(cancelBtn, this.createSubmitBtn);

    body.append(
      this.createNewFieldsWrap,
      this.createContinueWrap,
      titleGroup,
      descGroup,
      twoCol,
      this.createDiffGroup,
      startGroup,
      this.createErrorEl,
      footer
    );
    box.append(head, modeTabs, body);
    this.createOverlay.appendChild(box);
    this.rootOverlay.appendChild(this.createOverlay);
  }

  private buildPasswordModal(): void {
    this.pwdOverlay = document.createElement('div');
    this.pwdOverlay.className = 'sb-submodal-backdrop hidden';
    this.pwdOverlay.addEventListener('click', (e) => {
      if (e.target === this.pwdOverlay) this.closePasswordModal(true);
    });

    const box = document.createElement('div');
    box.className = 'sb-submodal-card pwd-card';

    const head = document.createElement('div');
    head.className = 'sb-submodal-head';
    const hTitle = document.createElement('div');
    hTitle.className = 'sb-submodal-title';
    hTitle.textContent = '输入房间密码';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ink-btn copy-mini';
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => this.closePasswordModal(true));
    head.append(hTitle, closeBtn);

    this.pwdRoomMetaEl = document.createElement('div');
    this.pwdRoomMetaEl.className = 'sb-pwd-room-box';

    const form = document.createElement('form');
    form.className = 'sb-form';

    const pwdLbl = document.createElement('label');
    pwdLbl.className = 'field-label';
    pwdLbl.textContent = '房间密码';
    const pwdRow = document.createElement('div');
    pwdRow.className = 'sb-pwd-row';
    this.pwdInput = document.createElement('input');
    this.pwdInput.type = 'password';
    this.pwdInput.className = 'ink-input';
    this.pwdInput.maxLength = ROOM_PASSWORD_MAX_LEN;
    this.pwdInput.placeholder = '请输入房间密码';
    this.pwdInput.autocomplete = 'current-password';
    this.pwdToggleBtn = document.createElement('button');
    this.pwdToggleBtn.type = 'button';
    this.pwdToggleBtn.className = 'ink-btn copy-mini';
    this.pwdToggleBtn.textContent = '显示';
    this.pwdToggleBtn.addEventListener('click', () => {
      const hidden = this.pwdInput.type === 'password';
      this.pwdInput.type = hidden ? 'text' : 'password';
      this.pwdToggleBtn.textContent = hidden ? '隐藏' : '显示';
    });
    pwdRow.append(this.pwdInput, this.pwdToggleBtn);

    this.pwdErrorEl = document.createElement('div');
    this.pwdErrorEl.className = 'sb-inline-error hidden';

    const footer = document.createElement('div');
    footer.className = 'sb-submodal-footer';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'ink-btn';
    cancelBtn.textContent = '返回大厅';
    cancelBtn.addEventListener('click', () => this.closePasswordModal(true));
    this.pwdSubmitBtn = document.createElement('button');
    this.pwdSubmitBtn.type = 'submit';
    this.pwdSubmitBtn.className = 'ink-btn primary';
    this.pwdSubmitBtn.textContent = '验证并加入';
    footer.append(cancelBtn, this.pwdSubmitBtn);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!this.pwdTargetRoom) return;
      const pwd = this.pwdInput.value;
      if (!pwd) {
        this.showPasswordError('请输入房间密码');
        return;
      }
      this.pwdErrorEl.classList.add('hidden');
      this.pwdSubmitBtn.disabled = true;
      this.pwdSubmitBtn.textContent = '验证中...';
      this.cb.onJoinRoom(this.pwdTargetRoom, pwd);
    });

    form.append(pwdLbl, pwdRow, this.pwdErrorEl, footer);
    box.append(head, this.pwdRoomMetaEl, form);
    this.pwdOverlay.appendChild(box);
    this.rootOverlay.appendChild(this.pwdOverlay);
  }
}
