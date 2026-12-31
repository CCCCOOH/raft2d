import type { ServerAnnouncement } from '../../shared/buildInfo';
import type { CloudSaveStatus } from '../../shared/types';
import { createProceduralIcon } from './proceduralIcons';

const READ_STORAGE_KEY = 'raft2d.announcements.read.v1';

export function loadReadAnnouncementIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(READ_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string'));
  } catch {
    return new Set();
  }
}

export function saveReadAnnouncementIds(ids: Set<string>): void {
  try {
    window.localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(Array.from(ids).slice(-200)));
  } catch {
    // localStorage may be unavailable; read state simply stays in memory
  }
}

function formatPublishTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface AnnouncementsUICallbacks {
  onReadChange?: (unreadCount: number) => void;
}

/**
 * Server announcement modal. Read state is persisted per announcementId in localStorage.
 * All icons are procedural SVG; no external images are used.
 */
export class AnnouncementsUI {
  private root: HTMLDivElement;
  private listEl: HTMLDivElement;
  private unreadEl: HTMLSpanElement;
  private markAllBtn: HTMLButtonElement;
  private cb: AnnouncementsUICallbacks;
  private announcements: ServerAnnouncement[] = [];
  private readIds: Set<string>;
  private visible = false;

  constructor(cb: AnnouncementsUICallbacks = {}) {
    this.cb = cb;
    this.readIds = loadReadAnnouncementIds();

    this.root = document.createElement('div');
    this.root.id = 'raft-announcements-modal';
    this.root.className = 'ann-overlay hidden';
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });

    const card = document.createElement('div');
    card.className = 'ann-card ink-box';

    const head = document.createElement('div');
    head.className = 'ann-head';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'ann-title-wrap';
    const title = document.createElement('strong');
    title.className = 'ann-title';
    title.textContent = '全服公告与版本更新';
    this.unreadEl = document.createElement('span');
    this.unreadEl.className = 'ann-unread-chip';
    titleWrap.append(title, this.unreadEl);

    const actions = document.createElement('div');
    actions.className = 'ann-head-actions';
    this.markAllBtn = document.createElement('button');
    this.markAllBtn.type = 'button';
    this.markAllBtn.className = 'ink-btn copy-mini';
    this.markAllBtn.textContent = '全部标为已读';
    this.markAllBtn.addEventListener('click', () => this.markAllRead());
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ink-btn copy-mini ann-close-btn';
    closeBtn.setAttribute('aria-label', '关闭公告');
    closeBtn.title = '关闭公告 [Esc]';
    closeBtn.appendChild(createProceduralIcon('close', { size: 14, title: '关闭' }));
    closeBtn.addEventListener('click', () => this.close());
    actions.append(this.markAllBtn, closeBtn);
    head.append(titleWrap, actions);

    this.listEl = document.createElement('div');
    this.listEl.className = 'ann-list custom-scrollbar';

    card.append(head, this.listEl);
    this.root.appendChild(card);
    document.body.appendChild(this.root);
    this.render();
  }

  isOpen(): boolean {
    return this.visible;
  }

  setAnnouncements(list: ServerAnnouncement[]): void {
    this.announcements = Array.isArray(list) ? list : [];
    this.render();
    this.emitReadChange();
  }

  getUnreadCount(): number {
    let n = 0;
    for (const a of this.announcements) {
      if (!this.readIds.has(a.id)) n += 1;
    }
    return n;
  }

  open(): void {
    this.visible = true;
    this.root.classList.remove('hidden');
    this.markAllRead();
    this.render();
  }

  close(): void {
    this.visible = false;
    this.root.classList.add('hidden');
  }

  /** Persist read state by announcementId; only ids currently present are marked. */
  markAllRead(): void {
    let changed = false;
    for (const a of this.announcements) {
      if (!this.readIds.has(a.id)) {
        this.readIds.add(a.id);
        changed = true;
      }
    }
    if (changed) {
      saveReadAnnouncementIds(this.readIds);
      this.emitReadChange();
      this.render();
    }
  }

  private emitReadChange(): void {
    this.cb.onReadChange?.(this.getUnreadCount());
  }

  private render(): void {
    if (!this.listEl) return;
    const unread = this.getUnreadCount();
    this.unreadEl.textContent = unread > 0 ? `未读 ${unread}` : '已全部读完';
    this.unreadEl.classList.toggle('is-clear', unread === 0);
    this.markAllBtn.disabled = unread === 0;
    this.listEl.innerHTML = '';

    if (this.announcements.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ann-empty';
      empty.textContent = '暂无全服公告';
      this.listEl.appendChild(empty);
      return;
    }

    for (const ann of this.announcements) {
      const isRead = this.readIds.has(ann.id);
      const card = document.createElement('article');
      card.className = `ann-item${isRead ? ' is-read' : ' is-unread'}`;
      card.dataset.announcementId = ann.id;

      const top = document.createElement('div');
      top.className = 'ann-item-head';
      const ver = document.createElement('span');
      ver.className = 'ann-version';
      ver.textContent = ann.version;
      const t = document.createElement('strong');
      t.className = 'ann-item-title';
      t.textContent = ann.title;
      const badge = document.createElement('span');
      badge.className = 'ann-read-state';
      badge.textContent = isRead ? '已读' : '未读';
      top.append(ver, t, badge);

      const meta = document.createElement('div');
      meta.className = 'ann-meta';
      meta.textContent = `发布时间 ${formatPublishTime(ann.publishedAt)} · 公告编号 ${ann.id}`;

      const summary = document.createElement('p');
      summary.className = 'ann-summary';
      summary.textContent = ann.summary;

      const ul = document.createElement('ul');
      ul.className = 'ann-items';
      for (const line of ann.items) {
        const li = document.createElement('li');
        li.textContent = line;
        ul.appendChild(li);
      }

      card.append(top, meta, summary, ul);
      this.listEl.appendChild(card);
    }
  }

  dispose(): void {
    this.root.remove();
  }
}

export interface ServerUpdateModalCallbacks {
  onRefresh: () => void;
  onRelogin: () => void;
}

export interface ServerUpdateInfo {
  serverBuildId?: string;
  reason: 'meta' | 'http426' | 'ws';
  message?: string;
  reloginNeeded?: boolean;
}

function describeSaveState(status: CloudSaveStatus, savedAt: number | null): string {
  if (status === 'saving') return '正在保存当前对局云存档（服务端快照写入中）...';
  if (status === 'saved') {
    if (!savedAt) return '当前对局云存档已保存';
    const d = new Date(savedAt);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `当前对局云存档已保存（${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}）`;
  }
  if (status === 'error') return '上次云存档写入失败，服务端将自动重试；刷新后请确认世界存档';
  return '当前对局保存状态未确认，服务端停机前会尽量触发云存档快照';
}

/** Blocking modal shown when the server build changes or BUILD_MISMATCH / 426 occurs. */
export class ServerUpdateModal {
  private root: HTMLDivElement;
  private buildEl: HTMLSpanElement;
  private descEl: HTMLDivElement;
  private saveEl: HTMLDivElement;
  private refreshBtn: HTMLButtonElement;
  private reloginBtn: HTMLButtonElement;
  private cb: ServerUpdateModalCallbacks;
  private visible = false;
  private reloginNeeded = false;
  private lastBuildId = '';

  constructor(cb: ServerUpdateModalCallbacks) {
    this.cb = cb;

    this.root = document.createElement('div');
    this.root.id = 'raft-server-update-modal';
    this.root.className = 'update-overlay hidden';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');

    const card = document.createElement('div');
    card.className = 'update-card ink-box';

    const head = document.createElement('div');
    head.className = 'update-head';
    const iconWrap = document.createElement('span');
    iconWrap.className = 'update-icon';
    iconWrap.appendChild(createProceduralIcon('refresh', { size: 22, title: '服务已更新' }));
    const title = document.createElement('strong');
    title.className = 'update-title';
    title.textContent = '服务已更新';
    head.append(iconWrap, title);

    this.buildEl = document.createElement('span');
    this.buildEl.className = 'update-build-chip';

    this.descEl = document.createElement('div');
    this.descEl.className = 'update-desc';

    this.saveEl = document.createElement('div');
    this.saveEl.className = 'update-save-state';

    const actions = document.createElement('div');
    actions.className = 'update-actions';
    this.refreshBtn = document.createElement('button');
    this.refreshBtn.type = 'button';
    this.refreshBtn.id = 'server-update-refresh-btn';
    this.refreshBtn.className = 'ink-btn primary update-btn';
    this.refreshBtn.textContent = '刷新页面';
    this.refreshBtn.addEventListener('click', () => this.cb.onRefresh());

    this.reloginBtn = document.createElement('button');
    this.reloginBtn.type = 'button';
    this.reloginBtn.id = 'server-update-relogin-btn';
    this.reloginBtn.className = 'ink-btn update-btn hidden';
    this.reloginBtn.textContent = '重新登录';
    this.reloginBtn.addEventListener('click', () => this.cb.onRelogin());

    actions.append(this.refreshBtn, this.reloginBtn);
    card.append(head, this.buildEl, this.descEl, this.saveEl, actions);
    this.root.appendChild(card);
    document.body.appendChild(this.root);
  }

  isOpen(): boolean {
    return this.visible;
  }

  show(info: ServerUpdateInfo, saveStatus: CloudSaveStatus, savedAt: number | null): void {
    this.visible = true;
    this.lastBuildId = info.serverBuildId || '';
    this.reloginNeeded = Boolean(info.reloginNeeded);
    this.root.classList.remove('hidden');

    this.buildEl.textContent = info.serverBuildId
      ? `新构建号 ${info.serverBuildId}`
      : '检测到新服务端构建';

    const reasonText =
      info.reason === 'ws'
        ? '服务端返回 BUILD_MISMATCH，当前页面客户端版本已过期。'
        : info.reason === 'http426'
          ? '服务端返回 426 Upgrade Required，需要加载新版本。'
          : '检测到 serverBuildId 发生变化，服务端已完成重部署或热更新。';
    this.descEl.textContent = `${info.message ? `${info.message} ` : ''}${reasonText} 页面输入与自动重连已冻结，请刷新页面加载最新版本；刷新后会自动回到你刚才游玩的房间与云存档，不会新建存档。`;
    this.saveEl.textContent = describeSaveState(saveStatus, savedAt);
    this.reloginBtn.classList.toggle('hidden', !this.reloginNeeded);
    this.refreshBtn.focus();
  }

  setReloginNeeded(needed: boolean): void {
    this.reloginNeeded = needed;
    this.reloginBtn.classList.toggle('hidden', !needed);
  }

  updateSaveState(status: CloudSaveStatus, savedAt: number | null): void {
    if (!this.visible) return;
    this.saveEl.textContent = describeSaveState(status, savedAt);
  }

  getBuildId(): string {
    return this.lastBuildId;
  }

  hide(): void {
    this.visible = false;
    this.root.classList.add('hidden');
  }

  dispose(): void {
    this.root.remove();
  }
}
