import {
  blockUserApi,
  fetchDirectMessagesApi,
  fetchFriendsSnapshot,
  removeFriendApi,
  respondFriendRequestApi,
  respondRoomInviteApi,
  searchFriendsApi,
  sendDirectMessageApi,
  sendFriendRequestApi,
  sendRoomInviteApi,
  unblockUserApi,
} from '../auth/friendsClient.js';
import type {
  DirectMessageEntry,
  FriendEntry,
  FriendSearchResult,
  FriendsSnapshot,
} from '../../shared/friends.js';
import { createProceduralIcon } from './proceduralIcons.js';

export type FriendsTabId = 'friends' | 'requests' | 'search' | 'blocked';

export interface FriendsPanelOptions {
  root: HTMLElement;
  getToken: () => string;
  getCurrentUserId: () => string | null;
  getCurrentRoomCode: () => string | null;
  onBadgeChange?: (count: number) => void;
  onJoinInvitedRoom?: (roomCode: string, roomTitle: string, hasPassword: boolean) => void;
  onNotify?: (text: string, color?: string) => void;
}

const PRESENCE_LABEL: Record<string, string> = {
  offline: '离线',
  lobby: '大厅在线',
  playing: '航行中',
};

function formatTimeShort(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export class FriendsPanel {
  private readonly opts: FriendsPanelOptions;
  private readonly backdrop: HTMLDivElement;
  private readonly card: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly statusEl: HTMLDivElement;
  private readonly invitesBar: HTMLDivElement;
  private readonly tabButtons = new Map<FriendsTabId, HTMLButtonElement>();
  private readonly tabBadges = new Map<FriendsTabId, HTMLSpanElement>();
  private readonly dmPanel: HTMLDivElement;
  private readonly dmTitle: HTMLDivElement;
  private readonly dmList: HTMLDivElement;
  private readonly dmInput: HTMLInputElement;

  private activeTab: FriendsTabId = 'friends';
  private snapshot: FriendsSnapshot = {
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    blocked: [],
    pendingInvites: [],
    totalUnread: 0,
  };
  private searchQuery = '';
  private searchResults: FriendSearchResult[] = [];
  private activeChatFriend: FriendEntry | null = null;
  private chatMessages: DirectMessageEntry[] = [];
  private visible = false;

  constructor(opts: FriendsPanelOptions) {
    this.opts = opts;

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'friends-backdrop hidden';
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.hide();
    });

    this.card = document.createElement('div');
    this.card.className = 'friends-modal ink-box';

    // Header
    const header = document.createElement('div');
    header.className = 'friends-header';
    const titleWrap = document.createElement('div');
    titleWrap.className = 'friends-title-wrap';
    titleWrap.appendChild(createProceduralIcon('users', { size: 18 }));
    const title = document.createElement('span');
    title.className = 'friends-title';
    title.textContent = '好友与私聊';
    titleWrap.appendChild(title);

    const headerActions = document.createElement('div');
    headerActions.className = 'friends-header-actions';
    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'ink-btn friends-icon-btn';
    refreshBtn.title = '刷新好友列表';
    refreshBtn.appendChild(createProceduralIcon('refresh', { size: 14 }));
    refreshBtn.addEventListener('click', () => {
      void this.refresh();
    });
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ink-btn friends-icon-btn';
    closeBtn.title = '关闭';
    closeBtn.appendChild(createProceduralIcon('close', { size: 14 }));
    closeBtn.addEventListener('click', () => this.hide());
    headerActions.append(refreshBtn, closeBtn);
    header.append(titleWrap, headerActions);

    // Invites bar (shows pending room invites across tabs)
    this.invitesBar = document.createElement('div');
    this.invitesBar.className = 'friends-invites-bar hidden';

    // Tabs
    const tabs = document.createElement('div');
    tabs.className = 'friends-tabs';
    const tabDefs: Array<{ id: FriendsTabId; label: string }> = [
      { id: 'friends', label: '好友' },
      { id: 'requests', label: '申请' },
      { id: 'search', label: '搜索' },
      { id: 'blocked', label: '黑名单' },
    ];
    for (const def of tabDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'friends-tab-btn';
      btn.textContent = def.label;
      const badge = document.createElement('span');
      badge.className = 'friends-tab-badge hidden';
      btn.appendChild(badge);
      btn.addEventListener('click', () => {
        this.activeTab = def.id;
        this.closeChat();
        this.renderTabs();
        this.renderBody();
      });
      this.tabButtons.set(def.id, btn);
      this.tabBadges.set(def.id, badge);
      tabs.appendChild(btn);
    }

    // Status message line
    this.statusEl = document.createElement('div');
    this.statusEl.className = 'friends-status hidden';

    // Scrollable main content
    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'friends-body custom-scrollbar';

    // Direct message panel (replaces body when chatting with a friend)
    this.dmPanel = document.createElement('div');
    this.dmPanel.className = 'friends-dm-panel hidden';
    const dmHeader = document.createElement('div');
    dmHeader.className = 'friends-dm-header';
    const dmBack = document.createElement('button');
    dmBack.type = 'button';
    dmBack.className = 'ink-btn friends-mini-btn';
    dmBack.appendChild(createProceduralIcon('arrowLeft', { size: 13 }));
    const dmBackTxt = document.createElement('span');
    dmBackTxt.textContent = '返回';
    dmBack.appendChild(dmBackTxt);
    dmBack.addEventListener('click', () => {
      this.closeChat();
      this.renderBody();
    });
    this.dmTitle = document.createElement('div');
    this.dmTitle.className = 'friends-dm-title';
    dmHeader.append(dmBack, this.dmTitle);

    this.dmList = document.createElement('div');
    this.dmList.className = 'friends-dm-list custom-scrollbar';

    const dmForm = document.createElement('form');
    dmForm.className = 'friends-dm-form';
    this.dmInput = document.createElement('input');
    this.dmInput.type = 'text';
    this.dmInput.maxLength = 240;
    this.dmInput.className = 'ink-input friends-dm-input';
    this.dmInput.placeholder = '输入私聊消息，按回车发送...';
    const dmSendBtn = document.createElement('button');
    dmSendBtn.type = 'submit';
    dmSendBtn.className = 'ink-btn primary friends-mini-btn';
    dmSendBtn.appendChild(createProceduralIcon('send', { size: 13 }));
    const sendLabel = document.createElement('span');
    sendLabel.textContent = '发送';
    dmSendBtn.appendChild(sendLabel);
    dmForm.append(this.dmInput, dmSendBtn);
    dmForm.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleSendMessage();
    });

    this.dmPanel.append(dmHeader, this.dmList, dmForm);

    this.card.append(header, this.invitesBar, tabs, this.statusEl, this.bodyEl, this.dmPanel);
    this.backdrop.appendChild(this.card);
    this.opts.root.appendChild(this.backdrop);

    this.renderTabs();
  }

  isOpen(): boolean {
    return this.visible;
  }

  toggle(): void {
    if (this.visible) this.hide();
    else void this.show();
  }

  async show(tab?: FriendsTabId): Promise<void> {
    if (tab) {
      this.activeTab = tab;
      this.closeChat();
    }
    this.visible = true;
    this.backdrop.classList.remove('hidden');
    this.renderTabs();
    await this.refresh();
  }

  hide(): void {
    this.visible = false;
    this.backdrop.classList.add('hidden');
    this.setStatus('');
  }

  private closeChat(): void {
    this.activeChatFriend = null;
    this.chatMessages = [];
    this.dmPanel.classList.add('hidden');
    this.bodyEl.classList.remove('hidden');
  }

  private setStatus(text: string, isError = false): void {
    if (!text) {
      this.statusEl.classList.add('hidden');
      this.statusEl.textContent = '';
      return;
    }
    this.statusEl.textContent = text;
    this.statusEl.classList.toggle('is-error', isError);
    this.statusEl.classList.remove('hidden');
  }

  getBadgeCount(): number {
    return (
      this.snapshot.totalUnread +
      this.snapshot.incomingRequests.length +
      this.snapshot.pendingInvites.length
    );
  }

  private emitBadge(): void {
    const reqBadge = this.tabBadges.get('requests');
    if (reqBadge) {
      const n = this.snapshot.incomingRequests.length;
      reqBadge.textContent = n > 99 ? '99+' : String(n);
      reqBadge.classList.toggle('hidden', n <= 0);
    }
    const friendBadge = this.tabBadges.get('friends');
    if (friendBadge) {
      const n = this.snapshot.totalUnread;
      friendBadge.textContent = n > 99 ? '99+' : String(n);
      friendBadge.classList.toggle('hidden', n <= 0);
    }
    this.opts.onBadgeChange?.(this.getBadgeCount());
  }

  async refresh(): Promise<void> {
    const token = this.opts.getToken();
    if (!token) {
      this.setStatus('请先登录账号后再使用好友系统', true);
      return;
    }
    const res = await fetchFriendsSnapshot(token);
    if (!res.ok) {
      this.setStatus(res.error, true);
      return;
    }
    this.snapshot = res;
    this.setStatus('');
    this.emitBadge();
    this.renderInvites();
    this.renderTabs();
    if (this.activeChatFriend) {
      const updated = this.snapshot.friends.find((f) => f.userId === this.activeChatFriend?.userId);
      if (updated) {
        this.activeChatFriend = updated;
        this.renderDmHeader();
      } else {
        this.closeChat();
      }
    }
    if (!this.activeChatFriend) {
      this.renderBody();
    }
  }

  handleServerEvent(event: string, data?: Record<string, unknown>): void {
    if (event === 'presence' && data && typeof data.userId === 'string') {
      const target = this.snapshot.friends.find((f) => f.userId === data.userId);
      if (target) {
        target.online = Boolean(data.online);
        target.presence = (String(data.presence ?? 'offline') as FriendEntry['presence']);
        target.roomCode = typeof data.roomCode === 'string' ? data.roomCode : null;
        target.roomTitle = typeof data.roomTitle === 'string' ? data.roomTitle : null;
        if (this.visible && !this.activeChatFriend && this.activeTab === 'friends') {
          this.renderBody();
        }
        if (this.activeChatFriend?.userId === target.userId) {
          this.renderDmHeader();
        }
        return;
      }
    }
    if (event === 'message' && data && data.message && typeof data.message === 'object') {
      const msg = data.message as DirectMessageEntry;
      const fromName = typeof data.fromDisplayName === 'string' ? data.fromDisplayName : '好友';
      if (this.visible && this.activeChatFriend?.userId === msg.fromUserId) {
        this.chatMessages.push(msg);
        this.renderDmMessages();
        void fetchDirectMessagesApi(this.opts.getToken(), msg.fromUserId, 1);
      } else {
        this.opts.onNotify?.(`收到 ${fromName} 的私聊消息`, '#e6d39c');
        void this.refresh();
      }
      return;
    }
    if (event === 'request' && data) {
      const fromName = typeof data.fromDisplayName === 'string' ? data.fromDisplayName : '玩家';
      this.opts.onNotify?.(`${fromName} 向你发送了好友申请`, '#f0cf6e');
      void this.refresh();
      return;
    }
    if (event === 'invite' && data) {
      const fromName = typeof data.fromDisplayName === 'string' ? data.fromDisplayName : '好友';
      const roomCode = typeof data.roomCode === 'string' ? data.roomCode : '';
      this.opts.onNotify?.(`${fromName} 邀请你加入房间 ${roomCode}`, '#8ee089');
      void this.refresh();
      return;
    }
    void this.refresh();
  }

  private renderTabs(): void {
    for (const [id, btn] of this.tabButtons.entries()) {
      btn.classList.toggle('is-active', id === this.activeTab);
    }
  }

  private renderInvites(): void {
    this.invitesBar.innerHTML = '';
    const invites = this.snapshot.pendingInvites;
    if (invites.length === 0) {
      this.invitesBar.classList.add('hidden');
      return;
    }
    this.invitesBar.classList.remove('hidden');
    for (const inv of invites.slice(0, 3)) {
      const row = document.createElement('div');
      row.className = 'friends-invite-row';
      const info = document.createElement('div');
      info.className = 'friends-invite-info';
      const statusText =
        inv.roomStatus === 'missing' || inv.roomStatus === 'closed'
          ? '房间已关闭'
          : inv.playerCount >= inv.maxPlayers
            ? '房间已满'
            : `${inv.playerCount}/${inv.maxPlayers} 人`;
      info.textContent = `${inv.fromDisplayName} 邀请你加入 [${inv.roomTitle || inv.roomCode}] (${statusText})`;

      const actions = document.createElement('div');
      actions.className = 'friends-row-actions';
      const acceptBtn = document.createElement('button');
      acceptBtn.type = 'button';
      acceptBtn.className = 'ink-btn primary friends-mini-btn';
      acceptBtn.textContent = '接受加入';
      acceptBtn.disabled = inv.roomStatus === 'missing' || inv.roomStatus === 'closed' || inv.playerCount >= inv.maxPlayers;
      acceptBtn.addEventListener('click', () => {
        void (async () => {
          const res = await respondRoomInviteApi(this.opts.getToken(), inv.id, 'accept');
          if (!res.ok) {
            this.setStatus(res.error, true);
            await this.refresh();
            return;
          }
          if (res.status === 'accepted') {
            this.hide();
            this.opts.onJoinInvitedRoom?.(res.roomCode, res.roomTitle, res.hasPassword);
          }
          await this.refresh();
        })();
      });

      const declineBtn = document.createElement('button');
      declineBtn.type = 'button';
      declineBtn.className = 'ink-btn friends-mini-btn';
      declineBtn.textContent = '忽略';
      declineBtn.addEventListener('click', () => {
        void (async () => {
          await respondRoomInviteApi(this.opts.getToken(), inv.id, 'decline');
          await this.refresh();
        })();
      });

      actions.append(acceptBtn, declineBtn);
      row.append(info, actions);
      this.invitesBar.appendChild(row);
    }
  }

  private renderBody(): void {
    this.bodyEl.innerHTML = '';
    if (this.activeTab === 'friends') {
      this.renderFriendsTab();
    } else if (this.activeTab === 'requests') {
      this.renderRequestsTab();
    } else if (this.activeTab === 'search') {
      this.renderSearchTab();
    } else {
      this.renderBlockedTab();
    }
  }

  private renderFriendsTab(): void {
    if (this.snapshot.friends.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'friends-empty';
      empty.textContent = '暂无好友，前往“搜索”页按昵称、邮箱或账号 ID 添加好友。';
      this.bodyEl.appendChild(empty);
      return;
    }
    const curRoom = this.opts.getCurrentRoomCode();
    for (const f of this.snapshot.friends) {
      const row = document.createElement('div');
      row.className = 'friend-row';

      const main = document.createElement('div');
      main.className = 'friend-main';
      const nameLine = document.createElement('div');
      nameLine.className = 'friend-name-line';
      const dot = document.createElement('span');
      dot.className = `friend-presence-dot ${f.online ? 'is-online' : ''}`;
      const name = document.createElement('span');
      name.className = 'friend-name';
      name.textContent = `${f.displayName} (Lv.${f.level})`;
      const status = document.createElement('span');
      status.className = 'friend-presence-text';
      status.textContent =
        f.presence === 'playing' && f.roomCode
          ? `航行中 · ${f.roomCode}`
          : PRESENCE_LABEL[f.presence] ?? '离线';
      nameLine.append(dot, name, status);
      if (f.unreadCount > 0) {
        const unread = document.createElement('span');
        unread.className = 'friend-unread-pill';
        unread.textContent = f.unreadCount > 99 ? '99+' : String(f.unreadCount);
        nameLine.appendChild(unread);
      }

      const sub = document.createElement('div');
      sub.className = 'friend-sub';
      sub.textContent = f.lastMessagePreview
        ? `${f.lastMessagePreview}${f.lastMessageAt ? ` · ${formatTimeShort(f.lastMessageAt)}` : ''}`
        : `ID #${f.userId}`;
      main.append(nameLine, sub);

      const actions = document.createElement('div');
      actions.className = 'friends-row-actions';

      const chatBtn = document.createElement('button');
      chatBtn.type = 'button';
      chatBtn.className = 'ink-btn friends-mini-btn';
      chatBtn.title = '私聊';
      chatBtn.appendChild(createProceduralIcon('chat', { size: 13 }));
      const chatLbl = document.createElement('span');
      chatLbl.textContent = '私聊';
      chatBtn.appendChild(chatLbl);
      chatBtn.addEventListener('click', () => {
        void this.openChat(f);
      });
      actions.appendChild(chatBtn);

      if (curRoom) {
        const invBtn = document.createElement('button');
        invBtn.type = 'button';
        invBtn.className = 'ink-btn primary friends-mini-btn';
        invBtn.title = `邀请加入房间 ${curRoom}`;
        invBtn.textContent = '邀请';
        invBtn.addEventListener('click', () => {
          void (async () => {
            const res = await sendRoomInviteApi(this.opts.getToken(), f.userId, curRoom);
            if (!res.ok) {
              this.setStatus(res.error, true);
              return;
            }
            this.setStatus(`已向 ${f.displayName} 发送房间 ${curRoom} 邀请`);
          })();
        });
        actions.appendChild(invBtn);
      }

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'ink-btn friends-mini-btn is-danger';
      delBtn.title = '删除好友';
      delBtn.textContent = '删';
      delBtn.addEventListener('click', () => {
        void (async () => {
          const res = await removeFriendApi(this.opts.getToken(), f.userId);
          if (!res.ok) {
            this.setStatus(res.error, true);
            return;
          }
          this.setStatus(`已删除好友 ${f.displayName}`);
          await this.refresh();
        })();
      });
      actions.appendChild(delBtn);

      const blockBtn = document.createElement('button');
      blockBtn.type = 'button';
      blockBtn.className = 'ink-btn friends-mini-btn';
      blockBtn.title = '拉黑该玩家';
      blockBtn.appendChild(createProceduralIcon('block', { size: 12 }));
      blockBtn.addEventListener('click', () => {
        void (async () => {
          const res = await blockUserApi(this.opts.getToken(), f.userId);
          if (!res.ok) {
            this.setStatus(res.error, true);
            return;
          }
          this.setStatus(`已将 ${f.displayName} 加入黑名单`);
          await this.refresh();
        })();
      });
      actions.appendChild(blockBtn);

      row.append(main, actions);
      this.bodyEl.appendChild(row);
    }
  }

  private renderRequestsTab(): void {
    const incomingTitle = document.createElement('div');
    incomingTitle.className = 'friends-section-title';
    incomingTitle.textContent = `收到的申请 (${this.snapshot.incomingRequests.length})`;
    this.bodyEl.appendChild(incomingTitle);

    if (this.snapshot.incomingRequests.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'friends-empty compact';
      empty.textContent = '暂无待处理的好友申请';
      this.bodyEl.appendChild(empty);
    } else {
      for (const req of this.snapshot.incomingRequests) {
        const row = document.createElement('div');
        row.className = 'friend-row';
        const main = document.createElement('div');
        main.className = 'friend-main';
        const name = document.createElement('div');
        name.className = 'friend-name';
        name.textContent = `${req.displayName} (Lv.${req.level} · ID #${req.userId})`;
        const sub = document.createElement('div');
        sub.className = 'friend-sub';
        sub.textContent = req.message || '请求添加你为好友';
        main.append(name, sub);

        const actions = document.createElement('div');
        actions.className = 'friends-row-actions';
        const okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.className = 'ink-btn primary friends-mini-btn';
        okBtn.textContent = '同意';
        okBtn.addEventListener('click', () => {
          void (async () => {
            const res = await respondFriendRequestApi(this.opts.getToken(), req.id, 'accept');
            if (!res.ok) this.setStatus(res.error, true);
            else this.setStatus(`已添加 ${req.displayName} 为好友`);
            await this.refresh();
          })();
        });
        const noBtn = document.createElement('button');
        noBtn.type = 'button';
        noBtn.className = 'ink-btn friends-mini-btn';
        noBtn.textContent = '拒绝';
        noBtn.addEventListener('click', () => {
          void (async () => {
            await respondFriendRequestApi(this.opts.getToken(), req.id, 'reject');
            await this.refresh();
          })();
        });
        const blkBtn = document.createElement('button');
        blkBtn.type = 'button';
        blkBtn.className = 'ink-btn friends-mini-btn is-danger';
        blkBtn.textContent = '拉黑';
        blkBtn.addEventListener('click', () => {
          void (async () => {
            await blockUserApi(this.opts.getToken(), req.userId);
            await this.refresh();
          })();
        });
        actions.append(okBtn, noBtn, blkBtn);
        row.append(main, actions);
        this.bodyEl.appendChild(row);
      }
    }

    const outTitle = document.createElement('div');
    outTitle.className = 'friends-section-title';
    outTitle.textContent = `我发出的申请 (${this.snapshot.outgoingRequests.length})`;
    this.bodyEl.appendChild(outTitle);

    if (this.snapshot.outgoingRequests.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'friends-empty compact';
      empty.textContent = '暂无已发出的待处理申请';
      this.bodyEl.appendChild(empty);
    } else {
      for (const req of this.snapshot.outgoingRequests) {
        const row = document.createElement('div');
        row.className = 'friend-row';
        const main = document.createElement('div');
        main.className = 'friend-main';
        const name = document.createElement('div');
        name.className = 'friend-name';
        name.textContent = `${req.displayName} (ID #${req.userId})`;
        const sub = document.createElement('div');
        sub.className = 'friend-sub';
        sub.textContent = '等待对方同意';
        main.append(name, sub);

        const actions = document.createElement('div');
        actions.className = 'friends-row-actions';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'ink-btn friends-mini-btn';
        cancelBtn.textContent = '撤回';
        cancelBtn.addEventListener('click', () => {
          void (async () => {
            await respondFriendRequestApi(this.opts.getToken(), req.id, 'cancel');
            await this.refresh();
          })();
        });
        actions.appendChild(cancelBtn);
        row.append(main, actions);
        this.bodyEl.appendChild(row);
      }
    }
  }

  private renderSearchTab(): void {
    const form = document.createElement('form');
    form.className = 'friends-search-form';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'ink-input friends-search-input';
    input.placeholder = '输入昵称、完整邮箱或账号 ID 搜索';
    input.value = this.searchQuery;
    const btn = document.createElement('button');
    btn.type = 'submit';
    btn.className = 'ink-btn primary friends-mini-btn';
    btn.textContent = '搜索';
    form.append(input, btn);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.searchQuery = input.value.trim();
      void (async () => {
        if (!this.searchQuery) {
          this.searchResults = [];
          this.renderBody();
          return;
        }
        const res = await searchFriendsApi(this.opts.getToken(), this.searchQuery);
        if (!res.ok) {
          this.setStatus(res.error, true);
          return;
        }
        this.searchResults = res.results;
        this.setStatus(res.results.length === 0 ? '未找到匹配的已验证账号' : '');
        this.renderBody();
      })();
    });
    this.bodyEl.appendChild(form);

    for (const u of this.searchResults) {
      const row = document.createElement('div');
      row.className = 'friend-row';
      const main = document.createElement('div');
      main.className = 'friend-main';
      const name = document.createElement('div');
      name.className = 'friend-name';
      name.textContent = `${u.displayName} (Lv.${u.level})`;
      const sub = document.createElement('div');
      sub.className = 'friend-sub';
      sub.textContent = `ID #${u.userId} · ${u.emailMasked} · ${PRESENCE_LABEL[u.presence] ?? '离线'}`;
      main.append(name, sub);

      const actions = document.createElement('div');
      actions.className = 'friends-row-actions';
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'ink-btn primary friends-mini-btn';
      if (u.relation === 'friend') {
        addBtn.textContent = '已是好友';
        addBtn.disabled = true;
      } else if (u.relation === 'outgoing') {
        addBtn.textContent = '已发送';
        addBtn.disabled = true;
      } else if (u.relation === 'blocked') {
        addBtn.textContent = '已拉黑';
        addBtn.disabled = true;
      } else if (u.relation === 'blocked_by') {
        addBtn.textContent = '不可添加';
        addBtn.disabled = true;
      } else {
        addBtn.textContent = u.relation === 'incoming' ? '同意申请' : '添加好友';
        addBtn.addEventListener('click', () => {
          void (async () => {
            const res = await sendFriendRequestApi(this.opts.getToken(), u.userId);
            if (!res.ok) {
              this.setStatus(res.error, true);
              return;
            }
            this.setStatus(
              res.autoAccepted
                ? `已与 ${u.displayName} 成为好友`
                : `已向 ${u.displayName} 发送好友申请`
            );
            u.relation = res.autoAccepted ? 'friend' : 'outgoing';
            await this.refresh();
            this.renderBody();
          })();
        });
      }
      actions.appendChild(addBtn);
      row.append(main, actions);
      this.bodyEl.appendChild(row);
    }
  }

  private renderBlockedTab(): void {
    if (this.snapshot.blocked.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'friends-empty';
      empty.textContent = '黑名单为空';
      this.bodyEl.appendChild(empty);
      return;
    }
    for (const b of this.snapshot.blocked) {
      const row = document.createElement('div');
      row.className = 'friend-row';
      const main = document.createElement('div');
      main.className = 'friend-main';
      const name = document.createElement('div');
      name.className = 'friend-name';
      name.textContent = `${b.displayName} (ID #${b.userId})`;
      const sub = document.createElement('div');
      sub.className = 'friend-sub';
      sub.textContent = '已屏蔽好友申请、私聊与房间邀请';
      main.append(name, sub);

      const actions = document.createElement('div');
      actions.className = 'friends-row-actions';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ink-btn friends-mini-btn';
      btn.textContent = '解除拉黑';
      btn.addEventListener('click', () => {
        void (async () => {
          await unblockUserApi(this.opts.getToken(), b.userId);
          this.setStatus(`已解除对 ${b.displayName} 的拉黑`);
          await this.refresh();
        })();
      });
      actions.appendChild(btn);
      row.append(main, actions);
      this.bodyEl.appendChild(row);
    }
  }

  private renderDmHeader(): void {
    if (!this.activeChatFriend) return;
    const f = this.activeChatFriend;
    this.dmTitle.textContent = `${f.displayName} · ${PRESENCE_LABEL[f.presence] ?? '离线'}`;
  }

  private async openChat(friend: FriendEntry): Promise<void> {
    this.activeChatFriend = friend;
    this.renderDmHeader();
    this.bodyEl.classList.add('hidden');
    this.dmPanel.classList.remove('hidden');
    this.dmList.innerHTML = '';
    const loading = document.createElement('div');
    loading.className = 'friends-empty compact';
    loading.textContent = '正在加载私聊记录...';
    this.dmList.appendChild(loading);

    const res = await fetchDirectMessagesApi(this.opts.getToken(), friend.userId, 60);
    if (!res.ok) {
      this.setStatus(res.error, true);
      return;
    }
    this.chatMessages = res.messages;
    friend.unreadCount = 0;
    this.snapshot.totalUnread = this.snapshot.friends.reduce((s, x) => s + x.unreadCount, 0);
    this.emitBadge();
    this.renderDmMessages();
    this.dmInput.focus();
  }

  private renderDmMessages(): void {
    this.dmList.innerHTML = '';
    const myId = this.opts.getCurrentUserId();
    if (this.chatMessages.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'friends-empty compact';
      empty.textContent = '还没有私聊记录，打个招呼吧。';
      this.dmList.appendChild(empty);
      return;
    }
    for (const msg of this.chatMessages) {
      const mine = myId !== null && msg.fromUserId === myId;
      const bubble = document.createElement('div');
      bubble.className = `friends-dm-bubble ${mine ? 'is-mine' : 'is-peer'}`;
      const text = document.createElement('div');
      text.className = 'friends-dm-text';
      text.textContent = msg.content;
      const time = document.createElement('div');
      time.className = 'friends-dm-time';
      time.textContent = formatTimeShort(msg.createdAt);
      bubble.append(text, time);
      this.dmList.appendChild(bubble);
    }
    this.dmList.scrollTop = this.dmList.scrollHeight;
  }

  private async handleSendMessage(): Promise<void> {
    if (!this.activeChatFriend) return;
    const content = this.dmInput.value.trim();
    if (!content) return;
    const res = await sendDirectMessageApi(this.opts.getToken(), this.activeChatFriend.userId, content);
    if (!res.ok) {
      this.setStatus(res.error, true);
      return;
    }
    this.dmInput.value = '';
    this.chatMessages.push(res.message);
    this.renderDmMessages();
  }
}
