import {
  CHARACTER_NAMES,
  DIFFICULTY_CONFIGS,
  getRoomStatusLabel,
} from '../../shared/constants';
import {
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
import type {
  CloudSaveStatus,
  CloudWorldSummary,
  RoomPublicSummary,
} from '../../shared/types';
import { maskEmail, type AccountProfile } from '../../shared/account';
import { createProceduralIcon } from './proceduralIcons';
import { userSettings, type UiScaleOption, type UserSettings } from '../settings';
import { sound } from '../sound';
import type { SpriteLibrary } from '../sprites';

export type AppViewState = 'title' | 'lobby' | 'playing' | 'reconnecting' | 'error';

function clonePortrait(src: HTMLCanvasElement | undefined, size = 26): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src?.width ?? 32;
  c.height = src?.height ?? 32;
  c.className = 'pixel-icon';
  c.style.width = `${size}px`;
  c.style.height = `${size}px`;
  if (src) {
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, 0, 0);
  }
  return c;
}

export function formatClockHHMM(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatLastPlayed(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 30) return '刚刚';
  if (diffSec < 60) return `${diffSec}秒前`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}小时前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// =============================================================================
// 1. Title Screen UI (Full-screen animated 2.5D sea & drifting raft backdrop)
// =============================================================================
export interface TitleScreenCallbacks {
  onOpenLobby: () => void;
  onContinueLatestWorld: (world: CloudWorldSummary | null) => void;
  onOpenCloudWorlds: () => void;
  onOpenAnnouncements: () => void;
  onOpenSettings: () => void;
  onProfileChange: (name: string, charIndex: number) => void;
  onSwitchAccount: () => void;
}

export class TitleScreenUI {
  private sprites: SpriteLibrary;
  private cb: TitleScreenCallbacks;
  private root: HTMLDivElement;
  private nameInput!: HTMLInputElement;
  private charBtns: HTMLButtonElement[] = [];
  private continueBtn!: HTMLButtonElement;
  private continueSubEl!: HTMLSpanElement;
  private cloudCountBadge!: HTMLSpanElement;
  private annBadge!: HTMLSpanElement;
  private identityHintEl!: HTMLDivElement;
  private accountNameEl!: HTMLSpanElement;
  private accountEmailEl!: HTMLSpanElement;
  private switchAccountBtn!: HTMLButtonElement;
  private visible = false;
  private playerName: string;
  private charIndex: number;
  private worlds: CloudWorldSummary[] = [];

  constructor(
    sprites: SpriteLibrary,
    cb: TitleScreenCallbacks,
    initialName: string,
    initialChar: number
  ) {
    this.sprites = sprites;
    this.cb = cb;
    this.playerName = initialName;
    this.charIndex = initialChar;
    this.root = document.createElement('div');
    this.root.id = 'raft-title-screen';
    this.root.className = 'title-overlay hidden';
    this.buildDom();
    document.body.appendChild(this.root);
  }

  dispose(): void {
    this.root.remove();
  }

  isOpen(): boolean {
    return this.visible;
  }

  open(): void {
    this.visible = true;
    this.root.classList.remove('hidden');
  }

  close(): void {
    this.visible = false;
    this.root.classList.add('hidden');
  }

  syncProfile(name: string, charIndex: number): void {
    this.playerName = name;
    this.charIndex = charIndex;
    if (this.nameInput.value !== name) {
      this.nameInput.value = name;
    }
    this.charBtns.forEach((btn, idx) => {
      btn.classList.toggle('selected', idx === (charIndex % 4));
    });
  }

  setAccount(profile: AccountProfile | null): void {
    if (!profile) {
      this.accountNameEl.textContent = '未登录账号';
      this.accountEmailEl.textContent = '登录并验证邮箱后启用云存档';
      this.switchAccountBtn.disabled = true;
      this.identityHintEl.textContent = '请先登录已完成邮箱验证的账号';
      return;
    }
    this.accountNameEl.textContent = profile.displayName;
    this.accountEmailEl.textContent = `${maskEmail(profile.email)} · 已绑定`;
    this.switchAccountBtn.disabled = false;
    this.identityHintEl.textContent = `云存档已就绪 · 账号等级 ${profile.level} · 对局 ${profile.gamesPlayed}`;
  }

  setAnnouncementsUnread(count: number): void {
    if (!this.annBadge) return;
    const n = Math.max(0, Math.floor(count));
    this.annBadge.textContent = n > 9 ? '9+' : String(n);
    this.annBadge.classList.toggle('hidden', n <= 0);
  }

  setCloudWorlds(worlds: CloudWorldSummary[]): void {
    this.worlds = worlds;
    this.cloudCountBadge.textContent = worlds.length > 0 ? `${worlds.length} 个世界` : '暂无存档';
    const latest = worlds[0] ?? null;
    if (latest) {
      const diffLbl = DIFFICULTY_CONFIGS[latest.difficulty]?.label ?? latest.difficulty;
      const hostedTag = latest.activeRoomId ? ` · 航行中 #${latest.activeRoomId}` : '';
      this.continueBtn.querySelector('.title-btn-main')!.textContent = '继续最近世界';
      this.continueSubEl.textContent = `${latest.name} · 第${latest.day}天 · ${diffLbl} · ${latest.tileCount}格${hostedTag}`;
      this.continueSubEl.classList.remove('hidden');
    } else {
      this.continueBtn.querySelector('.title-btn-main')!.textContent = '快速开房 / 新建世界';
      this.continueSubEl.textContent = '创建你的首个云存档漂流海域';
      this.continueSubEl.classList.remove('hidden');
    }
  }

  private buildDom(): void {
    const card = document.createElement('div');
    card.className = 'title-card';

    // Logo & Tagline
    const logoWrap = document.createElement('div');
    logoWrap.className = 'title-logo-wrap';
    const badge = document.createElement('div');
    badge.className = 'title-kicker';
    badge.textContent = '2–4 人联机 · 2.5D 像素海上生存';
    const logo = document.createElement('h1');
    logo.className = 'title-logo';
    logo.textContent = '纸片漂流 · RAFT 2D';
    const sub = document.createElement('div');
    sub.className = 'title-sub';
    sub.textContent = '捞起每一块浮木，建造海上家园，携手探索主线岛屿';
    logoWrap.append(badge, logo, sub);

    // Quick Profile Bar
    const profCard = document.createElement('div');
    profCard.className = 'title-profile-bar';

    const nameCol = document.createElement('div');
    nameCol.className = 'title-name-col';
    const nameLbl = document.createElement('label');
    nameLbl.className = 'field-label';
    nameLbl.textContent = '幸存者昵称';
    this.nameInput = document.createElement('input');
    this.nameInput.type = 'text';
    this.nameInput.id = 'title-name-input';
    this.nameInput.className = 'ink-input title-name-input';
    this.nameInput.maxLength = 10;
    this.nameInput.value = this.playerName;
    this.nameInput.addEventListener('input', () => {
      const cleaned = this.nameInput.value.trim() || '幸存者';
      this.playerName = cleaned;
      this.cb.onProfileChange(cleaned, this.charIndex);
    });
    nameCol.append(nameLbl, this.nameInput);

    const charPicker = document.createElement('div');
    charPicker.className = 'title-char-picker';
    this.charBtns = [];
    for (let i = 0; i < 4; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sb-char-btn${i === (this.charIndex % 4) ? ' selected' : ''}`;
      btn.title = CHARACTER_NAMES[i];
      btn.appendChild(clonePortrait(this.sprites.characters[i]?.portraitCanvas, 24));
      const sp = document.createElement('span');
      sp.textContent = CHARACTER_NAMES[i];
      btn.appendChild(sp);
      btn.addEventListener('click', () => {
        this.charIndex = i;
        this.charBtns.forEach((b, idx) => b.classList.toggle('selected', idx === i));
        this.cb.onProfileChange(this.nameInput.value.trim() || this.playerName, this.charIndex);
      });
      this.charBtns.push(btn);
      charPicker.appendChild(btn);
    }

    profCard.append(nameCol, charPicker);

    // Account binding bar
    const accountBar = document.createElement('div');
    accountBar.className = 'title-account-bar';
    const accountAvatar = createProceduralIcon('user', { size: 18 });
    const accountText = document.createElement('div');
    accountText.className = 'title-account-text';
    this.accountNameEl = document.createElement('span');
    this.accountNameEl.className = 'title-account-name';
    this.accountNameEl.textContent = '未登录账号';
    this.accountEmailEl = document.createElement('span');
    this.accountEmailEl.className = 'title-account-email';
    this.accountEmailEl.textContent = '登录并验证邮箱后启用云存档';
    accountText.append(this.accountNameEl, this.accountEmailEl);
    this.switchAccountBtn = document.createElement('button');
    this.switchAccountBtn.type = 'button';
    this.switchAccountBtn.className = 'ink-btn title-account-switch';
    this.switchAccountBtn.append(
      createProceduralIcon('switch', { size: 14 }),
      document.createTextNode('切换账号')
    );
    this.switchAccountBtn.addEventListener('click', () => this.cb.onSwitchAccount());
    accountBar.append(accountAvatar, accountText, this.switchAccountBtn);

    // Primary Menu Actions
    const actions = document.createElement('div');
    actions.className = 'title-menu-actions';

    this.continueBtn = document.createElement('button');
    this.continueBtn.type = 'button';
    this.continueBtn.id = 'title-continue-btn';
    this.continueBtn.className = 'ink-btn primary title-main-btn title-continue-btn';
    const contMain = document.createElement('span');
    contMain.className = 'title-btn-main';
    contMain.textContent = '快速开房 / 新建世界';
    this.continueSubEl = document.createElement('span');
    this.continueSubEl.className = 'title-btn-sub';
    this.continueSubEl.textContent = '创建你的首个云存档漂流海域';
    this.continueBtn.append(contMain, this.continueSubEl);
    this.continueBtn.addEventListener('click', () => {
      this.cb.onContinueLatestWorld(this.worlds[0] ?? null);
    });

    const lobbyBtn = document.createElement('button');
    lobbyBtn.type = 'button';
    lobbyBtn.id = 'title-lobby-btn';
    lobbyBtn.className = 'ink-btn title-main-btn';
    const lobbyMain = document.createElement('span');
    lobbyMain.className = 'title-btn-main';
    lobbyMain.append(createProceduralIcon('anchor', { size: 16 }), document.createTextNode('联机大厅'));
    const lobbySub = document.createElement('span');
    lobbySub.className = 'title-btn-sub';
    lobbySub.textContent = '浏览活跃木筏 · 房间号直连 · 邀请好友开黑';
    lobbyBtn.append(lobbyMain, lobbySub);
    lobbyBtn.addEventListener('click', () => this.cb.onOpenLobby());

    const rowTwo = document.createElement('div');
    rowTwo.className = 'title-secondary-row';

    const worldsBtn = document.createElement('button');
    worldsBtn.type = 'button';
    worldsBtn.id = 'title-worlds-btn';
    worldsBtn.className = 'ink-btn title-sub-btn';
    const wLbl = document.createElement('span');
    wLbl.append(createProceduralIcon('cloud', { size: 15 }), document.createTextNode('云存档管理'));
    this.cloudCountBadge = document.createElement('span');
    this.cloudCountBadge.className = 'title-count-pill';
    this.cloudCountBadge.textContent = '暂无存档';
    worldsBtn.append(wLbl, this.cloudCountBadge);
    worldsBtn.addEventListener('click', () => this.cb.onOpenCloudWorlds());

    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.id = 'title-settings-btn';
    settingsBtn.className = 'ink-btn title-sub-btn';
    settingsBtn.append(createProceduralIcon('settings', { size: 15 }), document.createTextNode('游戏设置'));
    settingsBtn.addEventListener('click', () => this.cb.onOpenSettings());

    const annBtn = document.createElement('button');
    annBtn.type = 'button';
    annBtn.id = 'title-announcements-btn';
    annBtn.className = 'ink-btn title-sub-btn';
    const annLbl = document.createElement('span');
    annLbl.append(createProceduralIcon('bell', { size: 15 }), document.createTextNode('公告'));
    this.annBadge = document.createElement('span');
    this.annBadge.className = 'title-count-pill ann-unread-pill hidden';
    this.annBadge.textContent = '0';
    annBtn.append(annLbl, this.annBadge);
    annBtn.addEventListener('click', () => this.cb.onOpenAnnouncements());

    rowTwo.append(worldsBtn, annBtn, settingsBtn);
    actions.append(this.continueBtn, lobbyBtn, rowTwo);

    this.identityHintEl = document.createElement('div');
    this.identityHintEl.className = 'title-footer-hint';
    this.identityHintEl.textContent = '请先登录已完成邮箱验证的账号';

    card.append(logoWrap, profCard, accountBar, actions, this.identityHintEl);
    this.root.appendChild(card);
  }
}

// =============================================================================
// 2. In-Game Pause / Room Menu Overlay (Esc / Top-Right Menu Button)
// =============================================================================
export interface PauseMenuCallbacks {
  onResume: () => void;
  onCopyInvite: () => void;
  onSaveNow: () => void;
  onOpenSettings: () => void;
  onExitToLobby: () => Promise<void>;
  onExitToTitle: () => Promise<void>;
}

export class PauseMenuUI {
  private cb: PauseMenuCallbacks;
  private root: HTMLDivElement;
  private roomMetaEl!: HTMLDivElement;
  private copyBtn!: HTMLButtonElement;
  private saveNowBtn!: HTMLButtonElement;
  private saveStatusLineEl!: HTMLDivElement;
  private mainBtnsWrap!: HTMLDivElement;
  private confirmBox!: HTMLDivElement;
  private confirmTitleEl!: HTMLDivElement;
  private confirmDescEl!: HTMLDivElement;
  private confirmOkBtn!: HTMLButtonElement;
  private confirmCancelBtn!: HTMLButtonElement;

  private visible = false;
  private pendingExitTarget: 'lobby' | 'title' | null = null;
  private exiting = false;
  private copyTimer: number | null = null;

  constructor(cb: PauseMenuCallbacks) {
    this.cb = cb;
    this.root = document.createElement('div');
    this.root.id = 'raft-pause-menu';
    this.root.className = 'overlay-backdrop pause-overlay hidden';
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root && !this.exiting) {
        this.close();
        this.cb.onResume();
      }
    });
    this.buildDom();
    document.body.appendChild(this.root);
  }

  dispose(): void {
    if (this.copyTimer !== null) window.clearTimeout(this.copyTimer);
    this.root.remove();
  }

  isOpen(): boolean {
    return this.visible;
  }

  open(roomInfo: RoomPublicSummary | null, saveStatus: CloudSaveStatus, savedAt: number | null): void {
    this.visible = true;
    this.pendingExitTarget = null;
    this.exiting = false;
    this.confirmBox.classList.add('hidden');
    this.mainBtnsWrap.classList.remove('hidden');
    this.updateRoomInfo(roomInfo);
    this.updateSaveStatus(saveStatus, savedAt);
    this.root.classList.remove('hidden');
  }

  close(): void {
    this.visible = false;
    this.pendingExitTarget = null;
    this.exiting = false;
    this.confirmBox.classList.add('hidden');
    this.mainBtnsWrap.classList.remove('hidden');
    this.root.classList.add('hidden');
  }

  updateRoomInfo(roomInfo: RoomPublicSummary | null): void {
    this.roomMetaEl.innerHTML = '';
    if (!roomInfo) {
      const line = document.createElement('div');
      line.className = 'pause-room-title';
      line.textContent = '当前联机房间';
      this.roomMetaEl.appendChild(line);
      return;
    }
    const titleRow = document.createElement('div');
    titleRow.className = 'pause-room-title';
    titleRow.textContent = `${roomInfo.hasPassword ? '加密 ' : ''}${roomInfo.title}`;

    const tagsRow = document.createElement('div');
    tagsRow.className = 'pause-room-tags';
    const mkTag = (txt: string, cls = '') => {
      const sp = document.createElement('span');
      sp.className = `sb-tag ${cls}`;
      sp.textContent = txt;
      return sp;
    };
    tagsRow.append(
      mkTag(`#${roomInfo.roomId}`, 'code'),
      mkTag(`${roomInfo.currentPlayers}/${roomInfo.maxPlayers} 人`, 'open'),
      mkTag(`第 ${roomInfo.day} 天`, 'diff'),
      mkTag(DIFFICULTY_CONFIGS[roomInfo.difficulty]?.label ?? roomInfo.difficulty, 'diff'),
      mkTag(getRoomStatusLabel(roomInfo.status), `status-${roomInfo.status}`)
    );

    this.roomMetaEl.append(titleRow, tagsRow);
    if (roomInfo.worldName) {
      const wRow = document.createElement('div');
      wRow.className = 'pause-room-world';
      wRow.textContent = `云世界：${roomInfo.worldName}`;
      this.roomMetaEl.appendChild(wRow);
    }
  }

  updateSaveStatus(status: CloudSaveStatus, savedAt: number | null, message?: string): void {
    if (status === 'saving') {
      this.saveNowBtn.disabled = true;
      this.saveNowBtn.textContent = '正在同步云存档...';
      this.saveStatusLineEl.textContent = '正在将木筏与背包状态安全写入服务端...';
      this.saveStatusLineEl.className = 'pause-save-line is-saving';
    } else if (status === 'error') {
      this.saveNowBtn.disabled = false;
      this.saveNowBtn.textContent = '重试立即保存';
      this.saveStatusLineEl.textContent = message || '云同步异常，请重试保存';
      this.saveStatusLineEl.className = 'pause-save-line is-error';
    } else {
      this.saveNowBtn.disabled = false;
      this.saveNowBtn.textContent = '立即保存到云端';
      const t = formatClockHHMM(savedAt);
      this.saveStatusLineEl.textContent = t ? `已自动云同步 · 上次保存 ${t}` : '服务端自动云存档已开启';
      this.saveStatusLineEl.className = 'pause-save-line is-saved';
    }
  }

  private promptExit(target: 'lobby' | 'title'): void {
    this.pendingExitTarget = target;
    this.confirmTitleEl.textContent =
      target === 'lobby' ? '保存并退出到联机大厅？' : '保存并返回主菜单？';
    this.confirmDescEl.textContent =
      '确认后将立即触发服务端云存档落盘（包含木筏、箱子与随身背包），保存完成后再安全断开房间。';
    this.confirmOkBtn.disabled = false;
    this.confirmCancelBtn.disabled = false;
    this.confirmOkBtn.textContent = target === 'lobby' ? '保存并退出到大厅' : '保存并返回主菜单';
    this.mainBtnsWrap.classList.add('hidden');
    this.confirmBox.classList.remove('hidden');
  }

  private async executeExit(): Promise<void> {
    if (!this.pendingExitTarget || this.exiting) return;
    const target = this.pendingExitTarget;
    this.exiting = true;
    this.confirmOkBtn.disabled = true;
    this.confirmCancelBtn.disabled = true;
    this.confirmOkBtn.textContent = '正在保存云存档...';
    this.confirmDescEl.textContent = '正在等待服务端完成原子落盘，请稍候...';
    try {
      if (target === 'lobby') {
        await this.cb.onExitToLobby();
      } else {
        await this.cb.onExitToTitle();
      }
    } finally {
      this.exiting = false;
      this.close();
    }
  }

  private buildDom(): void {
    const card = document.createElement('div');
    card.className = 'pause-card';

    const head = document.createElement('div');
    head.className = 'pause-head';
    const title = document.createElement('div');
    title.className = 'pause-title';
    title.textContent = '房间菜单';
    const escHint = document.createElement('span');
    escHint.className = 'pause-esc-hint';
    escHint.textContent = '按 Esc 返回木筏';
    head.append(title, escHint);

    // Room Info Box
    const roomBox = document.createElement('div');
    roomBox.className = 'pause-room-box';
    this.roomMetaEl = document.createElement('div');
    this.roomMetaEl.className = 'pause-room-meta';
    this.copyBtn = document.createElement('button');
    this.copyBtn.type = 'button';
    this.copyBtn.className = 'ink-btn copy-mini pause-copy-btn';
    this.copyBtn.textContent = '复制邀请链接';
    this.copyBtn.addEventListener('click', () => {
      this.cb.onCopyInvite();
      this.copyBtn.textContent = '已复制链接!';
      if (this.copyTimer !== null) window.clearTimeout(this.copyTimer);
      this.copyTimer = window.setTimeout(() => {
        this.copyBtn.textContent = '复制邀请链接';
      }, 1500);
    });
    roomBox.append(this.roomMetaEl, this.copyBtn);

    this.saveStatusLineEl = document.createElement('div');
    this.saveStatusLineEl.className = 'pause-save-line is-saved';
    this.saveStatusLineEl.textContent = '服务端自动云存档已开启';

    // Main Menu Buttons
    this.mainBtnsWrap = document.createElement('div');
    this.mainBtnsWrap.className = 'pause-actions';

    const resumeBtn = document.createElement('button');
    resumeBtn.type = 'button';
    resumeBtn.id = 'pause-resume-btn';
    resumeBtn.className = 'ink-btn primary pause-btn';
    resumeBtn.textContent = '继续游戏';
    resumeBtn.addEventListener('click', () => {
      this.close();
      this.cb.onResume();
    });

    this.saveNowBtn = document.createElement('button');
    this.saveNowBtn.type = 'button';
    this.saveNowBtn.id = 'pause-save-now-btn';
    this.saveNowBtn.className = 'ink-btn pause-btn';
    this.saveNowBtn.textContent = '立即保存到云端';
    this.saveNowBtn.addEventListener('click', () => this.cb.onSaveNow());

    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.id = 'pause-settings-btn';
    settingsBtn.className = 'ink-btn pause-btn';
    settingsBtn.textContent = '游戏设置（键位 / 音画 / 网络）';
    settingsBtn.addEventListener('click', () => this.cb.onOpenSettings());

    const divider = document.createElement('div');
    divider.className = 'pause-divider';

    const exitLobbyBtn = document.createElement('button');
    exitLobbyBtn.type = 'button';
    exitLobbyBtn.id = 'pause-exit-lobby-btn';
    exitLobbyBtn.className = 'ink-btn pause-btn warn-outline';
    exitLobbyBtn.textContent = '退出房间（保存并返回大厅）';
    exitLobbyBtn.addEventListener('click', () => this.promptExit('lobby'));

    const exitTitleBtn = document.createElement('button');
    exitTitleBtn.type = 'button';
    exitTitleBtn.id = 'pause-exit-title-btn';
    exitTitleBtn.className = 'ink-btn pause-btn demolish-accent';
    exitTitleBtn.textContent = '返回主菜单';
    exitTitleBtn.addEventListener('click', () => this.promptExit('title'));

    this.mainBtnsWrap.append(
      resumeBtn,
      this.saveNowBtn,
      settingsBtn,
      divider,
      exitLobbyBtn,
      exitTitleBtn
    );

    // Inline 2-step Save & Exit Confirmation Box
    this.confirmBox = document.createElement('div');
    this.confirmBox.className = 'pause-confirm-box hidden';
    this.confirmTitleEl = document.createElement('div');
    this.confirmTitleEl.className = 'pause-confirm-title';
    this.confirmDescEl = document.createElement('div');
    this.confirmDescEl.className = 'pause-confirm-desc';
    const cBtns = document.createElement('div');
    cBtns.className = 'pause-confirm-btns';
    this.confirmCancelBtn = document.createElement('button');
    this.confirmCancelBtn.type = 'button';
    this.confirmCancelBtn.className = 'ink-btn';
    this.confirmCancelBtn.textContent = '取消';
    this.confirmCancelBtn.addEventListener('click', () => {
      if (this.exiting) return;
      this.pendingExitTarget = null;
      this.confirmBox.classList.add('hidden');
      this.mainBtnsWrap.classList.remove('hidden');
    });
    this.confirmOkBtn = document.createElement('button');
    this.confirmOkBtn.type = 'button';
    this.confirmOkBtn.id = 'pause-confirm-exit-btn';
    this.confirmOkBtn.className = 'ink-btn primary';
    this.confirmOkBtn.textContent = '保存并退出';
    this.confirmOkBtn.addEventListener('click', () => {
      void this.executeExit();
    });
    cBtns.append(this.confirmCancelBtn, this.confirmOkBtn);
    this.confirmBox.append(this.confirmTitleEl, this.confirmDescEl, cBtns);

    card.append(head, roomBox, this.saveStatusLineEl, this.mainBtnsWrap, this.confirmBox);
    this.root.appendChild(card);
  }
}

// =============================================================================
// 3. Unified Settings Panel (Controls/Keybinds + Audio/Visual + Network/Diag)
// =============================================================================
type SettingsTab = 'controls' | 'av' | 'network';

export interface UnifiedSettingsCallbacks {
  onToast?: (msg: string, kind: 'info' | 'error') => void;
  isDebugAvailable: () => boolean;
  isDebugPanelEnabled: () => boolean;
  onToggleDebugPanel: (enabled: boolean) => void;
  onOpen?: () => void;
  onClose?: () => void;
}

export class UnifiedSettingsUI {
  private cb: UnifiedSettingsCallbacks;
  private root: HTMLDivElement;
  private tabBtns = new Map<SettingsTab, HTMLButtonElement>();
  private bodyEl!: HTMLDivElement;
  private conflictBanner!: HTMLDivElement;
  private pausedBadgeEl!: HTMLSpanElement;

  private visible = false;
  private activeTab: SettingsTab = 'controls';
  private capturingAction: KeyActionId | null = null;
  private pendingConflict: {
    action: KeyActionId;
    conflictAction: KeyActionId;
    key: string;
  } | null = null;
  private unsubSettings: (() => void) | null = null;
  private unsubKeys: (() => void) | null = null;

  constructor(cb: UnifiedSettingsCallbacks) {
    this.cb = cb;
    this.root = document.createElement('div');
    this.root.id = 'raft-unified-settings';
    this.root.className = 'overlay-backdrop settings-unified-overlay hidden';
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
    this.buildDom();
    document.body.appendChild(this.root);

    this.unsubSettings = userSettings.subscribe(() => {
      if (this.visible && this.activeTab !== 'controls') {
        this.renderBody();
      }
    });
    this.unsubKeys = keybindings.subscribe(() => {
      if (this.visible && this.activeTab === 'controls') {
        this.renderBody();
      }
    });
  }

  dispose(): void {
    this.unsubSettings?.();
    this.unsubKeys?.();
    this.root.remove();
  }

  isOpen(): boolean {
    return this.visible;
  }

  isCapturingKey(): boolean {
    return this.visible && this.capturingAction !== null;
  }

  setPaused(paused: boolean): void {
    this.pausedBadgeEl.classList.toggle('hidden', !paused);
  }

  open(tab: SettingsTab = 'controls'): void {
    const wasOpen = this.visible;
    this.visible = true;
    this.activeTab = tab;
    this.capturingAction = null;
    this.pendingConflict = null;
    this.tabBtns.forEach((b, t) => b.classList.toggle('active', t === this.activeTab));
    this.renderBody();
    this.root.classList.remove('hidden');
    if (!wasOpen) this.cb.onOpen?.();
  }

  close(): void {
    if (!this.visible) return;
    this.visible = false;
    this.capturingAction = null;
    this.pendingConflict = null;
    this.root.classList.add('hidden');
    this.cb.onClose?.();
  }

  handleKeyCapture(e: KeyboardEvent): boolean {
    if (!this.visible || !this.capturingAction) return false;
    e.preventDefault();
    e.stopPropagation();

    const token = normalizeKeyToken(e.key);
    if (token === 'escape') {
      this.capturingAction = null;
      this.renderBody();
      return true;
    }
    if (isModifierOnlyKey(token)) return true;

    const action = this.capturingAction;
    const res = keybindings.setBinding(action, token, 'reject');
    if (res.ok) {
      this.capturingAction = null;
      this.pendingConflict = null;
      this.cb.onToast?.(`已将「${KEY_ACTION_MAP[action].label}」设为 ${formatKeyLabel(token)}`, 'info');
    } else {
      this.capturingAction = null;
      this.pendingConflict = {
        action,
        conflictAction: res.conflictAction,
        key: res.key,
      };
      sound.playReject();
    }
    this.renderBody();
    return true;
  }

  private buildDom(): void {
    const card = document.createElement('div');
    card.className = 'uset-card';

    const head = document.createElement('div');
    head.className = 'uset-head';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'uset-title-wrap';
    const title = document.createElement('div');
    title.className = 'uset-title';
    title.textContent = '游戏设置';
    this.pausedBadgeEl = document.createElement('span');
    this.pausedBadgeEl.className = 'uset-paused-badge hidden';
    this.pausedBadgeEl.textContent = '单人已暂停';
    titleWrap.append(title, this.pausedBadgeEl);
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ink-btn copy-mini';
    closeBtn.textContent = '关闭 [Esc]';
    closeBtn.addEventListener('click', () => this.close());
    head.append(titleWrap, closeBtn);

    const tabs = document.createElement('div');
    tabs.className = 'uset-tabs';
    const tabDefs: Array<{ id: SettingsTab; label: string }> = [
      { id: 'controls', label: '操作与键位' },
      { id: 'av', label: '音画与界面' },
      { id: 'network', label: '网络与诊断' },
    ];
    for (const td of tabDefs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ink-btn uset-tab-btn${td.id === this.activeTab ? ' active' : ''}`;
      b.textContent = td.label;
      b.addEventListener('click', () => {
        this.activeTab = td.id;
        this.capturingAction = null;
        this.pendingConflict = null;
        this.tabBtns.forEach((btn, t) => btn.classList.toggle('active', t === td.id));
        this.renderBody();
      });
      this.tabBtns.set(td.id, b);
      tabs.appendChild(b);
    }

    this.conflictBanner = document.createElement('div');
    this.conflictBanner.className = 'kb-conflict-banner hidden';

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'uset-body';

    card.append(head, tabs, this.conflictBanner, this.bodyEl);
    this.root.appendChild(card);
  }

  private renderBody(): void {
    this.bodyEl.innerHTML = '';
    if (this.activeTab === 'controls') {
      this.renderControlsTab();
    } else if (this.activeTab === 'av') {
      this.conflictBanner.classList.add('hidden');
      this.renderAudioVisualTab(userSettings.get());
    } else {
      this.conflictBanner.classList.add('hidden');
      this.renderNetworkTab(userSettings.get());
    }
  }

  private renderControlsTab(): void {
    if (this.pendingConflict) {
      const { action, conflictAction, key } = this.pendingConflict;
      this.conflictBanner.classList.remove('hidden');
      this.conflictBanner.innerHTML = '';
      const msg = document.createElement('span');
      msg.textContent = `键位 ${formatKeyLabel(key)} 已被「${KEY_ACTION_MAP[conflictAction].label}」占用`;
      const btns = document.createElement('div');
      btns.className = 'kb-conflict-actions';

      const swapBtn = document.createElement('button');
      swapBtn.type = 'button';
      swapBtn.className = 'ink-btn copy-mini primary';
      swapBtn.textContent = '互换键位';
      swapBtn.addEventListener('click', () => {
        keybindings.setBinding(action, key, 'swap');
        this.pendingConflict = null;
        this.cb.onToast?.('已互换键位', 'info');
        this.renderBody();
      });

      const overBtn = document.createElement('button');
      overBtn.type = 'button';
      overBtn.className = 'ink-btn copy-mini';
      overBtn.textContent = '覆盖原键位';
      overBtn.addEventListener('click', () => {
        keybindings.setBinding(action, key, 'overwrite');
        this.pendingConflict = null;
        this.cb.onToast?.('已覆盖键位', 'info');
        this.renderBody();
      });

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'ink-btn copy-mini';
      cancelBtn.textContent = '取消';
      cancelBtn.addEventListener('click', () => {
        this.pendingConflict = null;
        this.renderBody();
      });

      btns.append(swapBtn, overBtn, cancelBtn);
      this.conflictBanner.append(msg, btns);
    } else {
      this.conflictBanner.classList.add('hidden');
    }

    const topHint = document.createElement('div');
    topHint.className = 'uset-inline-bar';
    const hintText = document.createElement('span');
    hintText.textContent = '点击右侧按键后按下目标键即可修改，按 Esc 取消录键';
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'ink-btn copy-mini';
    resetBtn.textContent = '恢复默认键位';
    resetBtn.addEventListener('click', () => {
      keybindings.resetAll();
      this.capturingAction = null;
      this.pendingConflict = null;
      this.cb.onToast?.('已恢复全部默认键位', 'info');
      this.renderBody();
    });
    topHint.append(hintText, resetBtn);
    this.bodyEl.appendChild(topHint);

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
          this.renderBody();
        });

        row.append(lblWrap, keyBtn);
        grid.appendChild(row);
      }
      section.appendChild(grid);
      this.bodyEl.appendChild(section);
    }
  }

  private renderAudioVisualTab(s: UserSettings): void {
    const mkGroup = (title: string) => {
      const box = document.createElement('div');
      box.className = 'uset-group';
      const h = document.createElement('div');
      h.className = 'uset-group-title';
      h.textContent = title;
      box.appendChild(h);
      return box;
    };

    // Audio group
    const audioBox = mkGroup('音效与主音量');
    const volRow = document.createElement('div');
    volRow.className = 'uset-row';
    const volLbl = document.createElement('div');
    volLbl.className = 'uset-row-label';
    volLbl.innerHTML = '<strong>主音量</strong><span>控制打捞、建造、鲨鱼与交互等全部程序化音效</span>';
    const volCtrl = document.createElement('div');
    volCtrl.className = 'uset-vol-ctrl';
    const range = document.createElement('input');
    range.type = 'range';
    range.min = '0';
    range.max = '100';
    range.step = '5';
    range.value = String(s.masterVolume);
    range.disabled = s.muted;
    const valTxt = document.createElement('span');
    valTxt.className = 'uset-mono';
    valTxt.textContent = s.muted ? '静音' : `${s.masterVolume}%`;
    range.addEventListener('input', () => {
      const v = Number(range.value);
      valTxt.textContent = `${v}%`;
      userSettings.update({ masterVolume: v, muted: v === 0 });
    });
    const testBtn = document.createElement('button');
    testBtn.type = 'button';
    testBtn.className = 'ink-btn copy-mini';
    testBtn.textContent = '试听';
    testBtn.addEventListener('click', () => {
      sound.unlock();
      sound.playPickup();
    });
    volCtrl.append(range, valTxt, testBtn);
    volRow.append(volLbl, volCtrl);

    const muteRow = this.makeToggleRow(
      '全局静音',
      '关闭全部游戏内音效',
      s.muted,
      (checked) => userSettings.update({ muted: checked })
    );
    audioBox.append(volRow, muteRow);

    // Visual & UI group
    const visBox = mkGroup('画面清晰度与界面缩放');
    const lowSpecRow = this.makeToggleRow(
      '流畅低配模式（像素精简渲染）',
      '降低像素渲染分辨率与粒子开销，适合集成显卡或高帧率优先',
      s.lowSpecMode,
      (checked) => userSettings.update({ lowSpecMode: checked })
    );

    const scaleRow = document.createElement('div');
    scaleRow.className = 'uset-row';
    const scaleLbl = document.createElement('div');
    scaleLbl.className = 'uset-row-label';
    scaleLbl.innerHTML = '<strong>界面缩放偏好</strong><span>调整 HUD 与面板的整体可读尺寸</span>';
    const scaleBtns = document.createElement('div');
    scaleBtns.className = 'sb-seg-row';
    const scales: Array<{ val: UiScaleOption; label: string }> = [
      { val: 0.9, label: '紧凑 90%' },
      { val: 1, label: '标准 100%' },
      { val: 1.1, label: '舒适 110%' },
    ];
    for (const sc of scales) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ink-btn sb-seg-btn${s.uiScale === sc.val ? ' active' : ''}`;
      b.textContent = sc.label;
      b.addEventListener('click', () => userSettings.update({ uiScale: sc.val }));
      scaleBtns.appendChild(b);
    }
    scaleRow.append(scaleLbl, scaleBtns);
    visBox.append(lowSpecRow, scaleRow);

    this.bodyEl.append(audioBox, visBox);
  }

  private renderNetworkTab(s: UserSettings): void {
    const netBox = document.createElement('div');
    netBox.className = 'uset-group';
    const h = document.createElement('div');
    h.className = 'uset-group-title';
    h.textContent = '网络指示与性能诊断';
    netBox.appendChild(h);

    netBox.appendChild(
      this.makeToggleRow(
        '显示帧率与延迟 (FPS / Ping)',
        '在游戏右上角状态栏展示实时帧率与往返延迟',
        s.showNetMetrics,
        (checked) => userSettings.update({ showNetMetrics: checked })
      )
    );

    netBox.appendChild(
      this.makeToggleRow(
        '启用联机预测遥测记录',
        '记录客户端预测纠偏与同步诊断数据（普通游玩建议关闭）',
        s.telemetryEnabled,
        (checked) => userSettings.update({ telemetryEnabled: checked })
      )
    );

    if (this.cb.isDebugAvailable()) {
      netBox.appendChild(
        this.makeToggleRow(
          '显示左上角调试修改器面板',
          '服务端允许调试模式时，可展开传送岛屿/无敌/生成物资工具',
          this.cb.isDebugPanelEnabled(),
          (checked) => {
            this.cb.onToggleDebugPanel(checked);
            this.renderBody();
          }
        )
      );
    }

    const resetRow = document.createElement('div');
    resetRow.className = 'uset-inline-bar';
    const tip = document.createElement('span');
    tip.textContent = '所有音画与网络偏好会自动保存到本地浏览器并即时生效';
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'ink-btn copy-mini';
    resetBtn.textContent = '重置音画与网络偏好';
    resetBtn.addEventListener('click', () => {
      userSettings.reset();
      this.cb.onToast?.('已恢复默认设置', 'info');
      this.renderBody();
    });
    resetRow.append(tip, resetBtn);

    this.bodyEl.append(netBox, resetRow);
  }

  private makeToggleRow(
    title: string,
    desc: string,
    checked: boolean,
    onChange: (checked: boolean) => void
  ): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'uset-row';
    const lbl = document.createElement('div');
    lbl.className = 'uset-row-label';
    const st = document.createElement('strong');
    st.textContent = title;
    const sp = document.createElement('span');
    sp.textContent = desc;
    lbl.append(st, sp);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = `ink-btn uset-toggle-btn${checked ? ' is-on' : ''}`;
    toggle.textContent = checked ? '已开启' : '已关闭';
    toggle.addEventListener('click', () => onChange(!checked));

    row.append(lbl, toggle);
    return row;
  }
}

// =============================================================================
// 4. Connection / Error / Reconnecting Overlay (Zero Infinite Loops)
// =============================================================================
export interface ConnectionOverlayCallbacks {
  onRetry: () => void;
  onGoLobby: () => void;
  onGoTitle: () => void;
}

export class ConnectionOverlayUI {
  private cb: ConnectionOverlayCallbacks;
  private root: HTMLDivElement;
  private iconEl!: HTMLDivElement;
  private titleEl!: HTMLDivElement;
  private descEl!: HTMLDivElement;
  private retryBtn!: HTMLButtonElement;
  private visible = false;

  constructor(cb: ConnectionOverlayCallbacks) {
    this.cb = cb;
    this.root = document.createElement('div');
    this.root.id = 'raft-connection-overlay';
    this.root.className = 'overlay-backdrop conn-overlay hidden';
    this.buildDom();
    document.body.appendChild(this.root);
  }

  dispose(): void {
    this.root.remove();
  }

  isOpen(): boolean {
    return this.visible;
  }

  showReconnecting(roomCode: string, attempt: number, maxAttempts: number): void {
    this.visible = true;
    this.setConnIcon('radar');
    this.titleEl.textContent = `正在重连房间 #${roomCode}`;
    this.descEl.textContent = `网络连接中断，正在自动重连（第 ${attempt} / ${maxAttempts} 次尝试）… 你的云存档进度已在服务端安全保留。`;
    this.retryBtn.textContent = '立即重试';
    this.retryBtn.classList.remove('hidden');
    this.root.classList.remove('hidden');
  }

  /** Blocking loader shown while a refreshed/redeployed client restores its last room & cloud save. */
  showRestoring(roomCode: string): void {
    this.visible = true;
    this.setConnIcon('radar');
    this.titleEl.textContent = `正在恢复上次存档 · 房间 #${roomCode}`;
    this.descEl.textContent = '服务更新后正在自动回到你刚才游玩的房间与云存档，无需手动重新开档…';
    this.retryBtn.classList.add('hidden');
    this.root.classList.remove('hidden');
  }

  showError(opts: { title: string; message: string; allowRetry?: boolean }): void {
    this.visible = true;
    this.setConnIcon('warning');
    this.titleEl.textContent = opts.title;
    this.descEl.textContent = opts.message;
    this.retryBtn.textContent = '重试连接';
    this.retryBtn.classList.toggle('hidden', !opts.allowRetry);
    this.root.classList.remove('hidden');
  }

  hide(): void {
    this.visible = false;
    this.root.classList.add('hidden');
  }

  private setConnIcon(name: 'radar' | 'warning'): void {
    this.iconEl.textContent = '';
    this.iconEl.appendChild(createProceduralIcon(name, { size: 34 }));
  }

  private buildDom(): void {
    const card = document.createElement('div');
    card.className = 'conn-card';

    this.iconEl = document.createElement('div');
    this.iconEl.className = 'conn-icon';
    this.setConnIcon('radar');

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'conn-title';
    this.titleEl.textContent = '连接状态';

    this.descEl = document.createElement('div');
    this.descEl.className = 'conn-desc';

    const actions = document.createElement('div');
    actions.className = 'conn-actions';

    this.retryBtn = document.createElement('button');
    this.retryBtn.type = 'button';
    this.retryBtn.id = 'conn-retry-btn';
    this.retryBtn.className = 'ink-btn primary';
    this.retryBtn.textContent = '重试';
    this.retryBtn.addEventListener('click', () => this.cb.onRetry());

    const lobbyBtn = document.createElement('button');
    lobbyBtn.type = 'button';
    lobbyBtn.id = 'conn-lobby-btn';
    lobbyBtn.className = 'ink-btn';
    lobbyBtn.textContent = '返回联机大厅';
    lobbyBtn.addEventListener('click', () => this.cb.onGoLobby());

    const titleBtn = document.createElement('button');
    titleBtn.type = 'button';
    titleBtn.id = 'conn-title-btn';
    titleBtn.className = 'ink-btn';
    titleBtn.textContent = '返回主菜单';
    titleBtn.addEventListener('click', () => this.cb.onGoTitle());

    actions.append(this.retryBtn, lobbyBtn, titleBtn);
    card.append(this.iconEl, this.titleEl, this.descEl, actions);
    this.root.appendChild(card);
  }
}
