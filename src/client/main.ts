import { CONTAINER_CONFIG, DT_FIXED, STATION_META, sanitizeRoomCode, tileToWorld } from '../shared/constants';
import { HOTBAR_ACTION_IDS, keybindings, normalizeKeyToken } from '../shared/keybindings';
import { buildFacingLabel } from '../shared/systems/blueprints';
import { STATION_INTERACT_RANGE, pickInteractableStation } from './interaction';
import { RaftSimulation } from '../shared/simulation';
import type {
  BuildMode,
  CloudSaveStatus,
  CloudWorldSummary,
  GameSnapshot,
  RoomPublicSummary,
  SurfaceZone,
} from '../shared/types';
import { GameNetwork } from './network';
import {
  AccountClient,
  fetchProfileSnapshot,
  fetchSessionProfile,
  logoutAccount,
  patchAccountProfile,
} from './auth/accountClient';
import type { AccountProfile, AuthSession } from '../shared/account';
import { AuthGateUI } from './ui/authGate';
import { LocalPlayerPredictor, type PredictedLocalState } from './prediction';
import { GameRenderer, type HoverInfo } from './render';
import { userSettings, type UserSettings } from './settings';
import { sound } from './sound';
import './styles.css';
import { NetTelemetryRecorder } from './telemetry';
import { installProceduralFavicon } from './favicon';
import {
  AnnouncementsUI,
  ConnectionOverlayUI,
  DebugModifierPanel,
  DebugOverlay,
  ExtendedUIPanels,
  FriendsPanel,
  GameUI,
  PauseMenuUI,
  RoomChatUI,
  ServerBrowserUI,
  ServerUpdateModal,
  TitleScreenUI,
  UnifiedSettingsUI,
  type AppViewState,
  type ServerUpdateInfo,
} from './ui';
import type { ServerMeta } from '../shared/buildInfo';

const accountClient = new AccountClient();
let appBootstrapped = false;
let profileSyncTimer: number | null = null;

// Server build / announcements / blocking update-modal state
let announcementsUI: AnnouncementsUI | null = null;
let friendsPanel: FriendsPanel | null = null;
let serverUpdateModal: ServerUpdateModal | null = null;
let latestMeta: ServerMeta | null = null;
let knownServerBuildId = '';
let metaPollTimer: number | null = null;
let serverUpdateShown = false;
const META_POLL_INTERVAL_MS = 15_000;

function loadSavedProfile(): { name?: string; charIndex?: number } {
  const cached = accountClient.readCachedProfile(window.localStorage);
  if (cached) {
    return { name: cached.displayName, charIndex: cached.charIndex };
  }
  return {};
}

function saveProfile(name: string, charIndex: number): void {
  const current = accountClient.profile;
  if (current) {
    accountClient.hydrateProfile(window.localStorage, {
      ...current,
      displayName: name.slice(0, 12),
      charIndex,
    });
  }
  if (profileSyncTimer !== null) window.clearTimeout(profileSyncTimer);
  profileSyncTimer = window.setTimeout(() => {
    profileSyncTimer = null;
    void syncProfileToServer(name, charIndex);
  }, 350);
}

function readUrlRoomCode(): string {
  const params = new URLSearchParams(window.location.search);
  return sanitizeRoomCode(params.get('room') || '');
}

function setUrlRoomCode(code: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set('room', code);
  window.history.replaceState({}, '', url.toString());
}

function clearUrlRoomCode(): void {
  const url = new URL(window.location.href);
  if (url.searchParams.has('room')) {
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  }
}

interface StoredLastSession {
  roomCode: string;
  worldId?: string;
  worldName?: string;
  savedAt: number;
}

const LAST_SESSION_STORAGE_KEY = 'raft2d.lastSession.v1';

function loadLastSession(): StoredLastSession | null {
  try {
    const raw = window.localStorage.getItem(LAST_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredLastSession>;
    const roomCode = sanitizeRoomCode(parsed.roomCode || '');
    if (!roomCode) return null;
    return {
      roomCode,
      worldId: typeof parsed.worldId === 'string' && parsed.worldId ? parsed.worldId : undefined,
      worldName: typeof parsed.worldName === 'string' && parsed.worldName ? parsed.worldName : undefined,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function saveLastSession(entry: StoredLastSession): void {
  try {
    window.localStorage.setItem(LAST_SESSION_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // storage may be unavailable; URL ?room= still covers same-tab refresh
  }
}

function clearLastSession(): void {
  try {
    window.localStorage.removeItem(LAST_SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function rememberActiveSession(): void {
  const code = sanitizeRoomCode(network.roomCode || '');
  if (!code) return;
  const prev = loadLastSession();
  saveLastSession({
    roomCode: code,
    worldId: network.worldId ?? (prev?.roomCode === code ? prev.worldId : undefined),
    worldName: network.worldName ?? (prev?.roomCode === code ? prev.worldName : undefined),
    savedAt: Date.now(),
  });
}

const urlParams = new URLSearchParams(window.location.search);
const urlDebugRequested = urlParams.get('debug') === '1' || urlParams.get('debug') === 'true';
const urlLowSpecRequested = urlParams.get('lowspec') === '1' || urlParams.get('lowspec') === 'true';
const urlTelemetryRequested =
  urlParams.get('telemetry') === '1' ||
  urlParams.get('telemetry') === 'true' ||
  urlDebugRequested ||
  import.meta.env.DEV;

// Install procedurally generated pixel-art SVG favicon on boot (code-only, no image assets).
installProceduralFavicon();
// Shortcut path /op can also be typed in the chat input to toggle the developer menu.

const sceneCanvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
const grainCanvas = document.getElementById('grain-overlay') as HTMLCanvasElement;
const worldLabels = document.getElementById('world-labels') as HTMLDivElement;
const uiRoot = document.getElementById('ui-root') as HTMLDivElement;

const initialUrlRoom = readUrlRoomCode();
const telemetry = new NetTelemetryRecorder(urlTelemetryRequested || userSettings.get().telemetryEnabled);
const renderer = new GameRenderer(sceneCanvas, grainCanvas, worldLabels);
const debugOverlay = new DebugOverlay();
const predictor = new LocalPlayerPredictor(telemetry);

// Lightweight local procedural raft simulation used solely for the animated 2.5D Title/Lobby sea backdrop
const titleDemoSim = new RaftSimulation('TITLE', 202604, 'peaceful');
titleDemoSim.startGame('peaceful');
titleDemoSim.clock.timeOfDay = 0.36;
{
  const demoTile = titleDemoSim.tiles.get('0,0');
  if (demoTile) {
    demoTile.station = 'sail';
    demoTile.stationToggle = true;
  }
  const lanternTile = titleDemoSim.tiles.get('-1,-1');
  if (lanternTile) {
    lanternTile.station = 'lantern';
    lanternTile.stationToggle = true;
  }
}
let titleDemoAccum = 0;

let appView: AppViewState = initialUrlRoom ? 'playing' : 'title';
let latestSnapshot: GameSnapshot | null = null;
let latestPredicted: PredictedLocalState | undefined;
let lastTrackedSurface: SurfaceZone | null = null;
let lastTrackedInWater: boolean | null = null;
let lastMoveMx = 0;
let lastMoveMz = 0;
let cloudSaveStatus: CloudSaveStatus = 'idle';
let cloudLastSavedAt: number | null = null;
let cachedCloudWorlds: CloudWorldSummary[] = [];
let pendingJoin: {
  roomId: string;
  enterPlayOnWelcome: boolean;
  startIfLobby?: boolean;
  roomPreview?: RoomPublicSummary;
  password?: string;
} | null = null;
let pendingEntryRoom: string | null = null;
let selectedHotbar = 0;
let buildMode: BuildMode = 'none';
let buildRotation = 0;
let pointerX = window.innerWidth * 0.5;
let pointerY = window.innerHeight * 0.4;
let leftHeld = false;
let uiDirty = true;
let lastUiTick = -1;
const keys = new Set<string>();

const debugPanel = new DebugModifierPanel({
  onSendDebug: (cmd) => network.sendDebug(cmd),
  onToggleLowSpec: (enabled) => userSettings.update({ lowSpecMode: enabled }),
  isLowSpec: () => renderer.isLowSpecMode(),
  onToggleTelemetry: (enabled) => userSettings.update({ telemetryEnabled: enabled }),
  isTelemetryEnabled: () => telemetry.isEnabled(),
  isServerOp: () => network.isOp,
  isHost: () => network.isHost,
  isGridOverlayEnabled: () => debugOverlay.isGridEnabled(),
  onToggleGridOverlay: (enabled) => debugOverlay.setGridEnabled(enabled),
  isCollisionOverlayEnabled: () => debugOverlay.isCollisionEnabled(),
  onToggleCollisionOverlay: (enabled) => debugOverlay.setCollisionEnabled(enabled),
  isRttOverlayEnabled: () => debugOverlay.isRttEnabled(),
  onToggleRttOverlay: (enabled) => debugOverlay.setRttEnabled(enabled),
  isSharkOverlayEnabled: () => debugOverlay.isSharkEnabled(),
  onToggleSharkOverlay: (enabled) => debugOverlay.setSharkEnabled(enabled),
  isPlayerLabelsForced: () => renderer.isForcePlayerLabels(),
  onTogglePlayerLabelsForced: (enabled) => renderer.setForcePlayerLabels(enabled),
});
if (import.meta.env.DEV || urlDebugRequested) {
  debugPanel.setEnabled(true);
}

const roomChat = new RoomChatUI({
  onSend: (text) => {
    // Normalize command tokens: trim outer whitespace, collapse inner spaces, case-insensitive.
    const normalized = text.trim().replace(/\s+/g, ' ').toLowerCase();
    if (normalized === '/op' || normalized === '/op on' || normalized === '/op off') {
      let opened: boolean;
      if (normalized === '/op off') {
        debugPanel.setEnabled(false);
        opened = false;
      } else if (normalized === '/op on') {
        debugPanel.setEnabled(true);
        debugPanel.setExpanded(true);
        opened = true;
      } else {
        opened = debugPanel.toggleMenu();
      }
      const opState = network.isOp
        ? '服务端 OP 已授权'
        : '服务端 OP 未授权（本地 UI 叠加层可用，服务端改动将被拒绝）';
      ui.showToast(`调试菜单已${opened ? '打开（左上角）' : '收起'} · 本地 UI 调试 · ${opState}`, 'info', 2600);
      return;
    }
    if (normalized === '/debug' || normalized === '/debug on' || normalized === '/debug off') {
      const opened =
        normalized === '/debug off'
          ? false
          : normalized === '/debug on'
            ? true
            : !debugPanel.isEnabled();
      debugPanel.setEnabled(opened);
      if (opened && normalized === '/debug') debugPanel.setExpanded(true);
      ui.showToast(`调试菜单已${opened ? '显示（左上角）' : '隐藏'}`, 'info');
      return;
    }
    network.sendChat(text);
  },
  onFocusChange: (open) => {
    if (open) {
      keys.clear();
      leftHeld = false;
      predictor.lockStop();
      sendCurrentInput(true, 0);
    }
  },
});

const network = new GameNetwork({
  onWelcome: ({ playerId, roomCode, worldName, lastSavedAt, isOp, debugAllowed, chatHistory, roomInfo }) => {
    network.playerId = playerId;
    predictor.reset();
    lastTrackedSurface = null;
    lastTrackedInWater = null;
    selectedHotbar = 0;
    buildMode = 'none';
    cloudLastSavedAt = lastSavedAt ?? null;
    cloudSaveStatus = lastSavedAt ? 'saved' : 'idle';
    setUrlRoomCode(roomCode);
    ui.setRoomInfo(roomInfo ?? null);
    extPanels.setCloudSaveStatus(cloudSaveStatus, cloudLastSavedAt, worldName ?? roomInfo?.worldName);
    if (isOp || debugAllowed) {
      if (import.meta.env.DEV || urlDebugRequested) debugPanel.setEnabled(true);
    } else if (!import.meta.env.DEV && !urlDebugRequested) {
      debugPanel.setEnabled(false);
    }
    roomChat.setHistory(chatHistory);

    pendingJoin = null;
    pendingEntryRoom = null;
    appView = 'playing';
    titleScreen.close();
    serverBrowser.close();
    pauseMenu.close();
    connOverlay.hide();
    serverBrowser.setActiveRoomState(true, roomCode);
    rememberActiveSession();

    // The legacy waiting lobby is retired: every join enters the voyage directly.
    ui.setHudHidden(false);
    roomChat.setVisible(true);
    uiDirty = true;
  },
  onRoomInfo: (roomInfo) => {
    ui.setRoomInfo(roomInfo);
    if (roomInfo.worldId && !network.worldId) network.worldId = roomInfo.worldId;
    if (roomInfo.worldName && !network.worldName) network.worldName = roomInfo.worldName;
    rememberActiveSession();
    if (roomInfo.lastSavedAt) {
      cloudLastSavedAt = roomInfo.lastSavedAt;
      if (cloudSaveStatus === 'idle') cloudSaveStatus = 'saved';
      extPanels.setCloudSaveStatus(cloudSaveStatus, cloudLastSavedAt, roomInfo.worldName);
    }
    if (pauseMenu.isOpen()) {
      pauseMenu.updateRoomInfo(roomInfo);
    }
    serverBrowser.setActiveRoomState(true, roomInfo.roomId);
    uiDirty = true;
  },
  onSaveStatus: (status, savedAt, message) => {
    cloudSaveStatus = status;
    if (savedAt) cloudLastSavedAt = savedAt;
    extPanels.setCloudSaveStatus(status, cloudLastSavedAt, network.worldName);
    if (pauseMenu.isOpen()) {
      pauseMenu.updateSaveStatus(status, cloudLastSavedAt, message);
    }
    serverUpdateModal?.updateSaveState(status, cloudLastSavedAt);
    if (status === 'error' && message) {
      ui.showToast(message, 'error');
    }
  },
  onLeftRoom: () => {
    clearLocalSessionState();
  },
  onState: (state) => {
    latestSnapshot = state;
  },
  onChat: (msg) => {
    roomChat.addMessage(msg);
  },
  onPing: (pingMs) => {
    ui.updateNetTelemetry(renderer.getPerfStats().fps, pingMs);
  },
  onReconnecting: ({ attempt, maxAttempts, roomCode }) => {
    appView = 'reconnecting';
    pauseMenu.close();
    connOverlay.showReconnecting(roomCode, attempt, maxAttempts);
  },
  onReconnectExhausted: (roomCode) => {
    appView = 'error';
    pauseMenu.close();
    connOverlay.showError({
      title: `无法连接到房间 #${roomCode}`,
      message: '已多次尝试重连均未成功。房间可能已关闭或网络异常，你的云存档已在服务端安全保留。',
      allowRetry: false,
    });
  },
  onProfileSync: (profile: AccountProfile) => {
    handleProfileSyncFromServer(profile);
  },
  onFriendEvent: (event, data) => {
    friendsPanel?.handleServerEvent(event, data);
  },
  onAuthRequired: (code: string, message: string) => {
    void handleAuthLost(code, message);
  },
  onServerBuild: (buildId: string) => {
    if (!buildId) return;
    if (!knownServerBuildId) {
      knownServerBuildId = buildId;
      return;
    }
    if (buildId !== knownServerBuildId) {
      triggerServerUpdate({
        reason: 'meta',
        serverBuildId: buildId,
        message: `服务端构建号已从 ${knownServerBuildId} 变更为 ${buildId}`,
      });
    }
  },
  onBuildMismatch: (info) => {
    triggerServerUpdate(info);
  },
  onError: (msg, code, roomId) => {
    if (code === 'DEBUG_FORBIDDEN') {
      ui.showToast(msg, 'error', 3000);
      return;
    }
    const failedJoin = pendingJoin;
    if (code === 'INVALID_PASSWORD' || code === 'PASSWORD_REQUIRED') {
      if (serverBrowser.isPasswordModalOpen()) {
        serverBrowser.showPasswordError(msg);
      } else {
        const preview = failedJoin?.roomPreview ?? {
          roomId: roomId || failedJoin?.roomId || '',
          title: `房间 #${roomId || failedJoin?.roomId || ''}`,
          description: '',
          hasPassword: true,
          maxPlayers: 4,
          currentPlayers: 0,
          day: 1,
          difficulty: 'normal',
          status: 'waiting',
          hostName: '船长',
          updatedAt: Date.now(),
        };
        if (!serverBrowser.isOpen()) {
          openLobbyView();
        }
        serverBrowser.openPasswordPrompt(preview, msg);
      }
      return;
    }

    if (code === 'REPLACED_BY_NEW_SESSION') {
      clearLocalSessionState();
      clearUrlRoomCode();
      appView = 'error';
      connOverlay.showError({
        title: '已在另一窗口连接该房间',
        message: '你在另一浏览器标签页重新加入了同一房间，当前页面已安全断开以避免重复角色。',
        allowRetry: false,
      });
      return;
    }

    if (code === 'ROOM_FULL' || code === 'ROOM_NOT_FOUND') {
      pendingJoin = null;
      serverBrowser.closePasswordModal(false);
      const hasActiveRoom = Boolean(network.roomCode && latestSnapshot);
      if (!hasActiveRoom) {
        clearLocalSessionState();
        appView = 'error';
        connOverlay.showError({
          title: code === 'ROOM_FULL' ? '房间人数已满' : '房间不存在或已关闭',
          message: msg,
          allowRetry: false,
        });
      } else {
        openLobbyView(msg);
      }
      ui.showToast(msg, 'error');
      return;
    }

    ui.showToast(msg, 'error');
  },
  onStatusChange: (connected) => {
    if (!connected) ui.updateNetTelemetry(null, null);
    if (connected) {
      const token = accountClient.getToken();
      if (token) {
        network.sendFriendAuth(token);
      }
    }
  },
});

function clearLocalSessionState(): void {
  pendingJoin = null;
  latestSnapshot = null;
  latestPredicted = undefined;
  lastTrackedSurface = null;
  lastTrackedInWater = null;
  lastUiTick = -1;
  selectedHotbar = 0;
  buildMode = 'none';
  cloudSaveStatus = 'idle';
  cloudLastSavedAt = null;
  keys.clear();
  leftHeld = false;
  lastMoveMx = 0;
  lastMoveMz = 0;
  predictor.reset();
  ui.closeAllModals();
  ui.setRoomInfo(null);
  ui.setHudHidden(true);
  extPanels.hideAll();
  extPanels.setCloudSaveStatus('idle', null, null);
  roomChat.setVisible(false);
  roomChat.setHistory([]);
  pauseMenu.close();
  serverBrowser.setActiveRoomState(false, null);
  uiDirty = true;
}

function stopPlayerMovement(): void {
  keys.clear();
  leftHeld = false;
  lastMoveMx = 0;
  lastMoveMz = 0;
  predictor.lockStop();
  sendCurrentInput(true, 0);
}

async function refreshCloudWorldsForUI(): Promise<CloudWorldSummary[]> {
  const res = await network.fetchWorlds();
  if (res.ok) {
    cachedCloudWorlds = res.worlds;
    titleScreen.setCloudWorlds(res.worlds);
    return res.worlds;
  }
  return cachedCloudWorlds;
}

function openTitleView(): void {
  appView = 'title';
  connOverlay.hide();
  pauseMenu.close();
  serverBrowser.close();
  ui.closeAllModals();
  ui.setHudHidden(true);
  extPanels.hideAll();
  roomChat.setVisible(false);
  titleScreen.open();
  void refreshCloudWorldsForUI();
  uiDirty = true;
}

function openLobbyView(
  bannerError?: string,
  extra?: { openCreateMode?: 'new' | 'continue'; returnToTitleOnCreateClose?: boolean }
): void {
  if (!accountClient.session) {
    authGate.open('login');
    return;
  }
  stopPlayerMovement();
  ui.closeAllModals();
  extPanels.closeAll();
  pauseMenu.close();
  connOverlay.hide();
  titleScreen.close();
  appView = 'lobby';
  const hasActiveRoom = Boolean(network.roomCode && latestSnapshot);
  serverBrowser.open({
    inActiveRoom: hasActiveRoom,
    activeRoomId: hasActiveRoom ? network.roomCode : null,
    bannerError,
    openCreateMode: extra?.openCreateMode,
    returnToTitleOnCreateClose: extra?.returnToTitleOnCreateClose,
  });
  uiDirty = true;
}

async function safeExitCurrentRoom(dest: 'lobby' | 'title'): Promise<void> {
  stopPlayerMovement();
  await network.saveAndLeave();
  clearLocalSessionState();
  clearLastSession();
  clearUrlRoomCode();
  void refreshCloudWorldsForUI();
  if (dest === 'title') {
    openTitleView();
  } else {
    openLobbyView();
    serverBrowser.showBanner('已自动保存云存档并安全退出房间', 'info');
  }
}

function openPauseMenuOverlay(): void {
  if (!latestSnapshot || appView !== 'playing') return;
  stopPlayerMovement();
  ui.closeAllModals();
  extPanels.closeAll();
  pauseMenu.open(network.roomInfo, cloudSaveStatus, cloudLastSavedAt);
  uiDirty = true;
}

function selectHotbar(idx: number): void {
  selectedHotbar = Math.max(0, Math.min(CONTAINER_CONFIG.HOTBAR_SLOTS - 1, idx));
  buildMode = 'none';
  predictor.cancelLocalHook();
  uiDirty = true;
  network.sendSelectHotbar(selectedHotbar);
}

function dropInventoryItem(slotIndex: number, qty: number | 'all'): void {
  if (!latestSnapshot || latestSnapshot.phase !== 'playing' || !network.playerId) return;
  const me = latestSnapshot.players.find((p) => p.id === network.playerId);
  if (!me || me.downed) return;
  const queued = predictor.queueLocalDrop(me, slotIndex, qty);
  if (!queued) return;
  network.sendDropItem(slotIndex, queued.qty);
  uiDirty = true;
}

function getDisplaySnapshot(snapshot: GameSnapshot): GameSnapshot {
  if (!network.playerId || !predictor.hasDisplayOverrides()) return snapshot;
  return predictor.applyInventoryPreview(snapshot, network.playerId);
}

function setBuildMode(mode: BuildMode): void {
  buildMode = mode;
  if (mode !== 'none') predictor.cancelLocalHook();
  uiDirty = true;
  network.sendSetBuildMode(mode);
}

function rotateBuildStep(): void {
  if (buildMode !== 'none' && STATION_META[buildMode as keyof typeof STATION_META]?.isWall) {
    ui.showToast('墙体自动贴齐鼠标所指格边（同一格四边均可分别放置）', 'info');
    return;
  }
  buildRotation = (buildRotation + Math.PI / 2) % (Math.PI * 2);
  uiDirty = true;
  ui.showToast(`建造朝向：${buildFacingLabel(buildRotation)} (${Math.round((buildRotation * 180) / Math.PI)}°)`, 'info');
}

const extPanels = new ExtendedUIPanels(network, {
  onPickBuildMode: (mode) => {
    setBuildMode(mode);
    ui.closeAllModals();
  },
  onToast: (msg, kind) => {
    ui.showToast(msg, kind);
  },
});

function joinRoomFromBrowser(room: RoomPublicSummary, password?: string): void {
  sound.unlock();
  const prof = serverBrowser.getProfile();
  saveProfile(prof.name, prof.charIndex);
  ui.setProfile(prof.name, prof.charIndex);
  titleScreen.syncProfile(prof.name, prof.charIndex);
  pendingEntryRoom = null;
  pendingJoin = {
    roomId: room.roomId,
    enterPlayOnWelcome: true,
    startIfLobby: true,
    roomPreview: room,
    password,
  };
  network.connectAndJoin(room.roomId, prof.name, prof.charIndex, true, room.difficulty, {
    password,
    createIfMissing: false,
  });
}

async function handleQuickJoinByCode(code: string): Promise<void> {
  const res = await network.fetchRoom(code);
  if (!res.ok) {
    serverBrowser.showBanner(res.error || `房间 ${code} 不存在或已关闭`, 'error');
    return;
  }
  const room = res.room;
  if (room.currentPlayers >= room.maxPlayers && room.roomId !== network.roomCode) {
    serverBrowser.showBanner(
      `房间 ${room.title} (#${room.roomId}) 已满 (${room.currentPlayers}/${room.maxPlayers})`,
      'error'
    );
    return;
  }
  if (room.hasPassword) {
    serverBrowser.openPasswordPrompt(room);
    return;
  }
  joinRoomFromBrowser(room);
}

const ui = new GameUI(
  uiRoot,
  renderer.getSprites(),
  {
    onProfileChange: (name, charIndex) => {
      saveProfile(name, charIndex);
      serverBrowser.syncProfile(name, charIndex);
      titleScreen.syncProfile(name, charIndex);
      if (network.connected && network.roomCode) {
        network.updateProfile(name, charIndex);
      } else {
        void syncProfileToServer(name, charIndex);
      }
    },
    onSelectHotbar: (idx) => selectHotbar(idx),
    onCraft: (recipeId) => {
      sound.playCraft();
      network.sendCraft(recipeId);
    },
    onResearch: (item) => network.sendResearch(item),
    onSelectSmelterRecipe: (gx, gz, recipeId) =>
      network.sendSelectSmelterRecipe(gx, gz, recipeId),
    onPickBuildMode: (mode) => {
      setBuildMode(mode);
      ui.closeAllModals();
    },
    onCancelBuildMode: () => setBuildMode('none'),
    onRotateBuild: () => rotateBuildStep(),
    onInvMove: (from, fromIdx, to, toIdx) => network.sendInvMove(from, fromIdx, to, toIdx),
    onInvSplit: (from, fromIdx) => network.sendInvSplit(from, fromIdx),
    onInvQuickTransfer: (from, fromIdx) => network.sendInvQuickTransfer(from, fromIdx),
    onInvDrop: (slotIndex, qty) => dropInventoryItem(slotIndex, qty),
    onEquipItem: (slotIdx) => network.sendAction('equipItem', { slotIndex: slotIdx }),
    onUnequipItem: (equipSlot) => network.sendAction('unequipItem', { equipSlot }),
    onCloseChest: () => {
      uiDirty = true;
      network.sendCloseChest();
    },
    onGiveUpRevive: () => {
      uiDirty = true;
      network.sendAction('giveUpRevive');
    },
    onOpenFullBuildDrawer: () => {
      ui.closeAllModals();
      extPanels.toggleBuildDrawer();
      uiDirty = true;
    },
    onToggleNotebook: () => {
      if (ui.isModalOpen(latestSnapshot, network.playerId)) {
        ui.closeAllModals();
        network.sendCloseChest();
      }
      extPanels.toggleNotebook();
      uiDirty = true;
    },
    onOpenServerBrowser: () => {
      openLobbyView();
    },
    onOpenPauseMenu: () => {
      openPauseMenuOverlay();
    },
    onOpenAnnouncements: () => {
      if (serverUpdateModal?.isOpen()) return;
      stopPlayerMovement();
      ui.closeAllModals();
      extPanels.closeAll();
      announcementsUI?.open();
      uiDirty = true;
    },
    onOpenFriends: () => {
      if (serverUpdateModal?.isOpen()) return;
      stopPlayerMovement();
      ui.closeAllModals();
      extPanels.closeAll();
      void friendsPanel?.show();
      uiDirty = true;
    },
    onOpenSettings: () => {
      stopPlayerMovement();
      ui.closeAllModals();
      extPanels.closeAll();
      unifiedSettings.open('controls');
      uiDirty = true;
    },
    onRestart: () => {
      sound.unlock();
      selectedHotbar = 0;
      buildMode = 'none';
      predictor.reset();
      uiDirty = true;
      network.restartGame();
    },
    onCopyInvite: (roomCode) => {
      const code = sanitizeRoomCode(roomCode) || network.roomCode || initialUrlRoom;
      if (code) setUrlRoomCode(code);
      const link = window.location.href;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(link).catch(() => {});
      }
    },
  },
  initialUrlRoom || 'RAFT'
);

const savedProf = loadSavedProfile();
const baseProf = ui.getProfile();
const initialName = savedProf.name || baseProf.name;
const initialChar = savedProf.charIndex !== undefined ? savedProf.charIndex : baseProf.charIndex;
ui.setProfile(initialName, initialChar);

const unifiedSettings = new UnifiedSettingsUI({
  onToast: (msg, kind) => ui.showToast(msg, kind),
  isDebugAvailable: () =>
    Boolean(network.isOp || network.isHost || network.debugAllowed || import.meta.env.DEV || urlDebugRequested),
  isDebugPanelEnabled: () => debugPanel.isEnabled(),
  onToggleDebugPanel: (enabled) => debugPanel.setEnabled(enabled),
  onOpen: () => {
    if (appView === 'playing' && latestSnapshot?.phase === 'playing') {
      stopPlayerMovement();
      network.sendSetPaused(true);
    }
  },
  onClose: () => {
    network.sendSetPaused(false);
    unifiedSettings.setPaused(false);
  },
});

const pauseMenu = new PauseMenuUI({
  onResume: () => {
    uiDirty = true;
  },
  onCopyInvite: () => {
    const code = network.roomCode || initialUrlRoom;
    if (code) setUrlRoomCode(code);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(window.location.href).catch(() => {});
    }
  },
  onSaveNow: () => {
    network.saveNow();
  },
  onOpenSettings: () => {
    unifiedSettings.open('controls');
  },
  onExitToLobby: async () => {
    await safeExitCurrentRoom('lobby');
  },
  onExitToTitle: async () => {
    await safeExitCurrentRoom('title');
  },
});

const connOverlay = new ConnectionOverlayUI({
  onRetry: () => {
    if (pendingEntryRoom) {
      void resumeEntryRoom(pendingEntryRoom);
      return;
    }
    if (pendingJoin) {
      network.retryNow();
      return;
    }
    network.retryNow();
  },
  onGoLobby: () => {
    pendingEntryRoom = null;
    network.cancelReconnect();
    clearLocalSessionState();
    clearLastSession();
    clearUrlRoomCode();
    openLobbyView();
  },
  onGoTitle: () => {
    pendingEntryRoom = null;
    network.cancelReconnect();
    clearLocalSessionState();
    clearLastSession();
    clearUrlRoomCode();
    openTitleView();
  },
});

const titleScreen = new TitleScreenUI(
  renderer.getSprites(),
  {
    onOpenLobby: () => {
      sound.unlock();
      openLobbyView();
    },
    onContinueLatestWorld: async (world) => {
      sound.unlock();
      if (!world) {
        openLobbyView(undefined, { openCreateMode: 'new', returnToTitleOnCreateClose: true });
        return;
      }
      if (world.activeRoomId && world.activePlayers > 0) {
        const res = await network.fetchRoom(world.activeRoomId);
        if (res.ok) {
          if (res.room.hasPassword) {
            openLobbyView();
            serverBrowser.openPasswordPrompt(res.room);
            return;
          }
          joinRoomFromBrowser(res.room);
          return;
        }
      }
      const prof = serverBrowser.getProfile();
      const created = await network.createRoom({
        worldId: world.worldId,
        title: world.name,
        maxPlayers: 4,
        difficulty: world.difficulty,
        hostName: prof.name,
        startImmediately: true,
      });
      if (created.ok) {
        joinRoomFromBrowser(created.room);
      } else if (created.code === 'WORLD_ALREADY_HOSTED' && created.activeRoomId) {
        openLobbyView();
        void handleQuickJoinByCode(created.activeRoomId);
      } else {
        openLobbyView(created.error, { openCreateMode: 'continue' });
      }
    },
    onOpenCloudWorlds: () => {
      sound.unlock();
      openLobbyView(undefined, { openCreateMode: 'continue', returnToTitleOnCreateClose: true });
    },
    onOpenAnnouncements: () => {
      if (serverUpdateModal?.isOpen()) return;
      announcementsUI?.open();
    },
    onOpenSettings: () => {
      sound.unlock();
      unifiedSettings.open('controls');
    },
    onProfileChange: (name, charIndex) => {
      saveProfile(name, charIndex);
      ui.setProfile(name, charIndex);
      serverBrowser.syncProfile(name, charIndex);
      void syncProfileToServer(name, charIndex);
    },
    onSwitchAccount: () => {
      void handleSwitchAccount();
    },
  },
  initialName,
  initialChar
);

const serverBrowser = new ServerBrowserUI(
  renderer.getSprites(),
  {
    onRefreshRooms: () => network.fetchRooms(),
    onRefreshWorlds: async () => {
      const res = await network.fetchWorlds();
      if (res.ok) {
        cachedCloudWorlds = res.worlds;
        titleScreen.setCloudWorlds(res.worlds);
      }
      return res;
    },
    onRenameWorld: (worldId, name) => network.renameWorld(worldId, name),
    onDeleteWorld: (worldId) => network.deleteWorld(worldId),
    onCreateRoom: (req) => network.createRoom(req),
    onJoinRoom: (room, password) => {
      joinRoomFromBrowser(room, password);
    },
    onQuickJoinCode: (code) => {
      void handleQuickJoinByCode(code);
    },
    onProfileChange: (name, charIndex) => {
      saveProfile(name, charIndex);
      ui.setProfile(name, charIndex);
      titleScreen.syncProfile(name, charIndex);
      if (network.connected && network.roomCode) {
        network.updateProfile(name, charIndex);
      } else {
        void syncProfileToServer(name, charIndex);
      }
    },
    onReturnToCurrentRoom: () => {
      serverBrowser.close();
      appView = 'playing';
      ui.setHudHidden(false);
      roomChat.setVisible(true);
      uiDirty = true;
    },
    onLeaveCurrentRoom: () => {
      void safeExitCurrentRoom('lobby');
    },
    onBackToTitle: () => {
      openTitleView();
    },
    onOpenSettings: () => {
      unifiedSettings.open('controls');
    },
    onCancelPasswordPrompt: () => {
      pendingJoin = null;
      if (!network.roomCode) {
        clearUrlRoomCode();
      }
    },
  },
  initialName,
  initialChar
);

announcementsUI = new AnnouncementsUI({
  onReadChange: (unread) => {
    ui.setAnnouncementsUnread(unread);
    titleScreen.setAnnouncementsUnread(unread);
  },
});
friendsPanel = new FriendsPanel({
  root: uiRoot,
  getToken: () => accountClient.getToken(),
  getCurrentUserId: () => accountClient.getActiveUserId(),
  getCurrentRoomCode: () => network.roomCode || null,
  onBadgeChange: (count) => {
    ui.setFriendsBadge(count);
  },
  onNotify: (text) => {
    ui.showToast(text, 'info', 3200);
  },
  onJoinInvitedRoom: (roomCode, _roomTitle, hasPassword) => {
    void (async () => {
      const lookup = await network.fetchRoom(roomCode);
      if (!lookup.ok) {
        ui.showToast(lookup.error || '房间不存在或已关闭', 'error');
        return;
      }
      const room = lookup.room;
      if (room.currentPlayers >= room.maxPlayers) {
        ui.showToast('目标房间人数已满', 'error');
        return;
      }
      let password: string | undefined;
      if (hasPassword || room.hasPassword) {
        const entered = window.prompt(`房间 ${room.roomId} 已加密，请输入密码：`);
        if (entered === null) return;
        password = entered;
      }
      joinRoomFromBrowser(room, password);
    })();
  },
});
serverUpdateModal = new ServerUpdateModal({
  onRefresh: () => {
    window.location.reload();
  },
  onRelogin: () => {
    try {
      accountClient.clearSession(window.localStorage);
    } catch {
      // ignore storage errors
    }
    network.clearSessionToken();
    window.location.reload();
  },
});
startMetaPolling();

function applyUserSettings(s: UserSettings): void {
  sound.setVolume(s.masterVolume / 100);
  sound.setMuted(s.muted);
  renderer.setLowSpecMode(urlLowSpecRequested || s.lowSpecMode);
  ui.setNetMetricsVisible(s.showNetMetrics);
  telemetry.setEnabled(urlTelemetryRequested || s.telemetryEnabled);
  document.documentElement.style.setProperty('--raft-ui-scale', String(s.uiScale));
}
applyUserSettings(userSettings.get());
const unsubUserSettings = userSettings.subscribe(applyUserSettings);

function applyProfileToClientUI(profile: AccountProfile): void {
  const name = profile.displayName;
  const charIndex = profile.charIndex;
  ui.setProfile(name, charIndex);
  titleScreen.syncProfile(name, charIndex);
  serverBrowser.syncProfile(name, charIndex);
  titleScreen.setAccount(profile);
}

function handleProfileSyncFromServer(profile: AccountProfile): void {
  if (!accountClient.handleProfileSync(profile)) return;
  accountClient.hydrateProfile(window.localStorage, profile);
  applyProfileToClientUI(profile);
}

async function hydrateProfileFromServer(): Promise<AccountProfile | null> {
  const token = accountClient.getToken();
  if (!token) return null;
  const snapshot = await fetchProfileSnapshot(token);
  if (!snapshot.ok) {
    if (snapshot.code === 'SESSION_INVALID' || snapshot.code === 'AUTH_REQUIRED') {
      handleAuthLost(snapshot.code, snapshot.error);
    }
    return null;
  }
  accountClient.hydrateProfile(window.localStorage, snapshot.profile);
  applyProfileToClientUI(snapshot.profile);
  return snapshot.profile;
}

async function syncProfileToServer(name: string, charIndex: number): Promise<void> {
  const token = accountClient.getToken();
  if (!token) return;
  const res = await patchAccountProfile(token, {
    displayName: name,
    charIndex,
    version: accountClient.profile?.version,
  });
  if (res.ok) {
    handleProfileSyncFromServer(res.profile);
    return;
  }
  if (res.code === 'PROFILE_VERSION_CONFLICT' && res.profile) {
    handleProfileSyncFromServer(res.profile);
    return;
  }
  if (res.code === 'SESSION_INVALID' || res.code === 'AUTH_REQUIRED') {
    handleAuthLost(res.code, res.error);
  }
}

function triggerServerUpdate(info: ServerUpdateInfo): void {
  if (!serverUpdateModal) return;
  if (serverUpdateShown) {
    if (info.reloginNeeded) serverUpdateModal.setReloginNeeded(true);
    serverUpdateModal.updateSaveState(cloudSaveStatus, cloudLastSavedAt);
    return;
  }
  serverUpdateShown = true;
  stopPlayerMovement();
  keys.clear();
  leftHeld = false;
  buildMode = 'none';
  network.freezeForUpdate();
  connOverlay.hide();
  pauseMenu.close();
  ui.closeAllModals();
  extPanels.closeAll();
  serverUpdateModal.show(info, cloudSaveStatus, cloudLastSavedAt);
  uiDirty = true;
}

function applyServerMeta(meta: ServerMeta): void {
  latestMeta = meta;
  announcementsUI?.setAnnouncements(meta.announcements);
  const buildId = meta.serverBuildId || '';
  if (!buildId) return;
  if (!knownServerBuildId) {
    knownServerBuildId = buildId;
    return;
  }
  if (buildId !== knownServerBuildId) {
    triggerServerUpdate({
      reason: 'meta',
      serverBuildId: buildId,
      message: `服务端构建号已从 ${knownServerBuildId} 变更为 ${buildId}`,
    });
  }
}

async function pollServerMeta(): Promise<void> {
  if (serverUpdateShown) return;
  const res = await network.fetchMeta();
  if (res.ok) applyServerMeta(res.meta);
}

function startMetaPolling(): void {
  void pollServerMeta();
  if (metaPollTimer !== null) window.clearInterval(metaPollTimer);
  metaPollTimer = window.setInterval(() => {
    if (!document.hidden) void pollServerMeta();
  }, META_POLL_INTERVAL_MS);
  window.addEventListener('focus', () => {
    if (!serverUpdateShown) void pollServerMeta();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !serverUpdateShown) void pollServerMeta();
  });
}

async function handleAuthLost(code: string, message: string): Promise<void> {
  stopPlayerMovement();
  const knownEmail = accountClient.profile?.email ?? '';
  accountClient.clearSession(window.localStorage);
  network.clearSessionToken();
  serverBrowser.resetAccountCache();
  cachedCloudWorlds = [];
  clearLocalSessionState();
  clearLastSession();
  clearUrlRoomCode();
  pendingEntryRoom = null;
  titleScreen.close();
  serverBrowser.close();
  pauseMenu.close();
  extPanels.hideAll();
  roomChat.setVisible(false);
  ui.setHudHidden(true);
  titleScreen.setAccount(null);
  appBootstrapped = false;

  // Redeploy-induced 401: show the blocking server-update modal with an extra relogin action.
  let buildChanged = Boolean(
    knownServerBuildId &&
      latestMeta?.serverBuildId &&
      latestMeta.serverBuildId !== knownServerBuildId
  );
  if (!buildChanged && knownServerBuildId) {
    const metaRes = await network.fetchMeta();
    if (
      metaRes.ok &&
      metaRes.meta.serverBuildId &&
      metaRes.meta.serverBuildId !== knownServerBuildId
    ) {
      latestMeta = metaRes.meta;
      announcementsUI?.setAnnouncements(metaRes.meta.announcements);
      buildChanged = true;
    }
  }
  if (buildChanged && serverUpdateModal) {
    triggerServerUpdate({
      reason: 'meta',
      serverBuildId: latestMeta?.serverBuildId,
      message: '登录状态因服务端重部署失效',
      reloginNeeded: true,
    });
    ui.showToast(message, 'error');
    return;
  }

  authGate.open(code === 'EMAIL_NOT_VERIFIED' ? 'verify' : 'login', knownEmail);
  ui.showToast(message, 'error');
}

async function handleSwitchAccount(): Promise<void> {
  stopPlayerMovement();
  if (network.roomCode) {
    await network.saveAndLeave();
  }
  const token = accountClient.getToken();
  if (token) await logoutAccount(token);
  accountClient.clearSession(window.localStorage);
  network.clearSessionToken();
  serverBrowser.resetAccountCache();
  cachedCloudWorlds = [];
  clearLocalSessionState();
  clearLastSession();
  clearUrlRoomCode();
  pendingEntryRoom = null;
  titleScreen.close();
  serverBrowser.close();
  pauseMenu.close();
  extPanels.hideAll();
  roomChat.setVisible(false);
  ui.setHudHidden(true);
  titleScreen.setAccount(null);
  appBootstrapped = false;
  authGate.open('login');
}

async function handleAuthenticated(
  session: AuthSession,
  profile: AccountProfile,
  switchedHint: boolean
): Promise<void> {
  const activeBefore = accountClient.getActiveUserId();
  const didSwitch = activeBefore !== null && activeBefore !== profile.userId;
  if (didSwitch || switchedHint) {
    stopPlayerMovement();
    if (network.roomCode) {
      await network.saveAndLeave();
    }
    accountClient.clearAccountCache(window.localStorage);
    serverBrowser.resetAccountCache();
    cachedCloudWorlds = [];
    clearLocalSessionState();
    clearLastSession();
    clearUrlRoomCode();
    pendingEntryRoom = null;
    titleScreen.close();
    serverBrowser.close();
    pauseMenu.close();
    extPanels.hideAll();
    roomChat.setVisible(false);
    ui.setHudHidden(true);
  }
  accountClient.applySession(session, window.localStorage);
  network.setSessionToken(session.token);
  applyProfileToClientUI(profile);
  await continueAfterAuth();
}

async function continueAfterAuth(): Promise<void> {
  network.ensureConnected();
  const tok = accountClient.getToken();
  if (tok) {
    network.sendFriendAuth(tok);
    void friendsPanel?.refresh();
  }
  await hydrateProfileFromServer();
  void refreshCloudWorldsForUI();

  if (!initialUrlRoom || appBootstrapped) {
    appBootstrapped = true;
    openTitleView();
    return;
  }
  appBootstrapped = true;
  await resumeEntryRoom(initialUrlRoom);
}

/**
 * Reload / post-update entry: land straight back in the save & room the player was
 * just playing. The server lazily restores the persisted room; if no live/persisted
 * room exists we resume the account's most recent cloud world, and only a brand-new
 * account (no prior session/save) creates a fresh world from a direct ?room= link.
 */
async function resumeEntryRoom(roomCode: string): Promise<void> {
  const code = sanitizeRoomCode(roomCode);
  if (!code) {
    openTitleView();
    return;
  }
  appView = 'playing';
  connOverlay.showRestoring(code);

  const lookup = await network.fetchRoom(code);
  if (lookup.ok) {
    const room = lookup.room;
    if (room.hasPassword) {
      pendingEntryRoom = null;
      clearLocalSessionState();
      openLobbyView();
      serverBrowser.openPasswordPrompt(room);
      return;
    }
    ui.setRoomInfo(room);
    joinRoomFromBrowser(room);
    return;
  }

  // Network / build race failure: let the user retry without creating any world.
  if (!lookup.code) {
    pendingEntryRoom = code;
    appView = 'error';
    connOverlay.showError({
      title: `无法恢复房间 #${code}`,
      message: `${lookup.error}。你的云存档没有被改动，可点击重试继续恢复。`,
      allowRetry: true,
    });
    return;
  }

  await resumeFromCloudSave(code);
}

async function resumeFromCloudSave(roomCode: string): Promise<void> {
  const last = loadLastSession();
  const worldsRes = await network.fetchWorlds();
  if (!worldsRes.ok) {
    pendingEntryRoom = roomCode;
    appView = 'error';
    connOverlay.showError({
      title: '无法读取云存档列表',
      message: `${worldsRes.error}。为避免误开新档已暂停自动创建，可点击重试。`,
      allowRetry: true,
    });
    return;
  }
  const worlds = worldsRes.worlds;
  let target: CloudWorldSummary | null = null;
  if (last?.worldId) {
    target = worlds.find((w) => w.worldId === last.worldId) ?? null;
  } else if (!last || worlds.length > 0) {
    target = worlds[0] ?? null;
  }

  if (target) {
    if (target.activeRoomId && target.activePlayers > 0) {
      const activeRes = await network.fetchRoom(target.activeRoomId);
      if (activeRes.ok) {
        ui.setRoomInfo(activeRes.room);
        joinRoomFromBrowser(activeRes.room);
        return;
      }
    }
    const prof = serverBrowser.getProfile();
    const created = await network.createRoom({
      roomId: roomCode,
      worldId: target.worldId,
      title: target.name,
      maxPlayers: 4,
      difficulty: target.difficulty,
      hostName: prof.name,
      startImmediately: true,
    });
    if (created.ok) {
      ui.setRoomInfo(created.room);
      joinRoomFromBrowser(created.room);
      return;
    }
    if (created.code === 'WORLD_ALREADY_HOSTED' && created.activeRoomId) {
      const activeRes = await network.fetchRoom(created.activeRoomId);
      if (activeRes.ok) {
        ui.setRoomInfo(activeRes.room);
        joinRoomFromBrowser(activeRes.room);
        return;
      }
    }
    if (created.code === 'ROOM_ALREADY_EXISTS') {
      const raceRes = await network.fetchRoom(roomCode);
      if (raceRes.ok) {
        ui.setRoomInfo(raceRes.room);
        joinRoomFromBrowser(raceRes.room);
        return;
      }
    }
    pendingEntryRoom = roomCode;
    appView = 'error';
    connOverlay.showError({
      title: `恢复云存档失败 · 房间 #${roomCode}`,
      message: `${created.error}。没有创建新存档，可点击重试。`,
      allowRetry: true,
    });
    return;
  }

  if (!last) {
    // Brand-new account opening a direct ?room= invite link: create once and sail immediately.
    const prof = serverBrowser.getProfile();
    pendingJoin = {
      roomId: roomCode,
      enterPlayOnWelcome: true,
      startIfLobby: true,
    };
    network.connectAndJoin(roomCode, prof.name, prof.charIndex, true, undefined, {
      createIfMissing: true,
    });
    return;
  }

  // Returning guest whose host-owned world is not available after the host closed/redeployed.
  pendingEntryRoom = roomCode;
  appView = 'error';
  connOverlay.showError({
    title: `房间 #${roomCode} 已关闭，等待房主重新开房`,
    message:
      '你刚才游玩的房间由房主托管，服务更新后需要房主重新开房。系统没有为你新建存档，你的角色进度已安全保留。',
    allowRetry: true,
  });
}

const authGate = new AuthGateUI({
  onAuthenticated: async (session, profile, switched) => {
    await handleAuthenticated(session, profile, switched);
  },
});

async function bootstrapEntry(): Promise<void> {
  const stored = accountClient.loadSession(window.localStorage);
  if (stored) {
    const alive = await fetchSessionProfile(stored.token);
    if (alive.ok) {
      accountClient.hydrateProfile(window.localStorage, alive.profile);
      network.setSessionToken(stored.token);
      applyProfileToClientUI(alive.profile);
      await continueAfterAuth();
      return;
    }
    accountClient.clearSession(window.localStorage);
    network.clearSessionToken();
  }
  authGate.open('login');
}

void bootstrapEntry();

function getHeldHookId(): 'hookPlastic' | 'hookScrap' | 'hookTitanium' | null {
  if (buildMode !== 'none' || !latestSnapshot || !network.playerId) return null;
  const me = latestSnapshot.players.find((p) => p.id === network.playerId);
  const slot = me?.inventory[selectedHotbar];
  if (
    slot &&
    (slot.itemId === 'hookPlastic' ||
      slot.itemId === 'hookScrap' ||
      slot.itemId === 'hookTitanium')
  ) {
    return slot.itemId;
  }
  return null;
}

function getHeldSpearId(): 'spearWood' | 'spearMetal' | 'spearTitanium' | 'machete' | null {
  if (buildMode !== 'none' || !latestSnapshot || !network.playerId) return null;
  const me = latestSnapshot.players.find((p) => p.id === network.playerId);
  const slot = me?.inventory[selectedHotbar];
  if (
    slot &&
    (slot.itemId === 'spearWood' ||
      slot.itemId === 'spearMetal' ||
      slot.itemId === 'spearTitanium' ||
      slot.itemId === 'machete')
  ) {
    return slot.itemId;
  }
  return null;
}

function isHoldingHook(): boolean {
  return getHeldHookId() !== null;
}

function isAnyModalOpen(): boolean {
  return (
    titleScreen.isOpen() ||
    serverBrowser.isOpen() ||
    pauseMenu.isOpen() ||
    unifiedSettings.isOpen() ||
    connOverlay.isOpen() ||
    roomChat.isOpen() ||
    Boolean(announcementsUI?.isOpen()) ||
    Boolean(friendsPanel?.isOpen()) ||
    Boolean(serverUpdateModal?.isOpen()) ||
    ui.isModalOpen(latestSnapshot, network.playerId) ||
    extPanels.isAnyOpen(latestSnapshot, network.playerId)
  );
}

function getLocalMoveIntent(): { mx: number; mz: number; blocking: boolean } {
  const blocking = appView !== 'playing' || isAnyModalOpen();
  let sx = 0;
  let sz = 0;
  if (!blocking) {
    if (keybindings.matches('moveUp', keys)) sz -= 1;
    if (keybindings.matches('moveDown', keys)) sz += 1;
    if (keybindings.matches('moveLeft', keys)) sx -= 1;
    if (keybindings.matches('moveRight', keys)) sx += 1;
  }
  // Screen-space WASD -> raft-local input, rotated by the orbit camera yaw (Q/E) so
  // "up" always walks toward the top of the screen. Server/prediction stay in local axes.
  const yaw = renderer.getCameraYaw();
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const mx = sx * cos + sz * sin;
  const mz = -sx * sin + sz * cos;
  return { mx, mz, blocking };
}

function sendCurrentInput(
  force = false,
  recordDt = DT_FIXED,
  overrideMove?: { mx: number; mz: number }
): void {
  if (appView !== 'playing' || !latestSnapshot || latestSnapshot.phase !== 'playing') {
    return;
  }
  const intent = getLocalMoveIntent();
  const mx = overrideMove ? overrideMove.mx : intent.mx;
  const mz = overrideMove ? overrideMove.mz : intent.mz;
  const blocking = intent.blocking;
  const aim = renderer.screenToWorld(pointerX, pointerY);
  const diveHeld = !blocking && keybindings.matches('dive', keys);
  const seq = network.sendInput(
    {
      mx,
      mz,
      dt: recordDt,
      aimX: aim.x,
      aimZ: aim.z,
      selectedHotbar,
      buildMode,
      hookHeld: !blocking && isHoldingHook() && leftHeld,
      interactHeld: !blocking && keybindings.matches('interact', keys),
      diveHeld,
    },
    force
  );
  if (seq !== null) {
    predictor.recordInput(seq, mx, mz, diveHeld, recordDt);
    if (Math.abs(mx) <= 0.01 && Math.abs(mz) <= 0.01 && recordDt === 0) {
      predictor.lockStop(seq);
    }
  }
}

function flushMoveSegmentBeforeIntentChange(): void {
  if (
    appView === 'playing' &&
    latestSnapshot?.phase === 'playing' &&
    inputAccum > 0.002 &&
    (Math.abs(lastMoveMx) > 0.01 || Math.abs(lastMoveMz) > 0.01)
  ) {
    const segDt = Math.min(DT_FIXED, inputAccum);
    inputAccum = 0;
    sendCurrentInput(true, segDt, { mx: lastMoveMx, mz: lastMoveMz });
  } else {
    inputAccum = 0;
  }
}

// Keyboard input routed exclusively through keybindings SSOT + layered Escape navigation
window.addEventListener('keydown', (e) => {
  if (serverUpdateModal?.isOpen()) {
    e.preventDefault();
    return;
  }
  if (announcementsUI?.isOpen()) {
    if (e.key === 'Escape') {
      e.preventDefault();
      announcementsUI.close();
      uiDirty = true;
    }
    return;
  }
  if (friendsPanel?.isOpen()) {
    if (e.key === 'Escape') {
      e.preventDefault();
      friendsPanel.hide();
      uiDirty = true;
    }
    return;
  }
  if (unifiedSettings.handleKeyCapture(e) || ui.handleKeyCapture(e)) {
    keys.clear();
    return;
  }

  if (unifiedSettings.isOpen()) {
    if (e.key === 'Escape') {
      e.preventDefault();
      unifiedSettings.close();
      uiDirty = true;
    }
    return;
  }

  if (connOverlay.isOpen()) {
    return;
  }

  if (serverBrowser.isOpen()) {
    if (e.key === 'Escape') {
      if (serverBrowser.handleEscape()) {
        e.preventDefault();
        uiDirty = true;
      }
    }
    return;
  }

  if (titleScreen.isOpen()) {
    return;
  }

  if (pauseMenu.isOpen()) {
    if (e.key === 'Escape') {
      e.preventDefault();
      pauseMenu.close();
      uiDirty = true;
    }
    return;
  }

  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  if (e.key === 'Enter' && !roomChat.isOpen()) {
    const anyModal =
      ui.isModalOpen(latestSnapshot, network.playerId) ||
      extPanels.isAnyOpen(latestSnapshot, network.playerId);
    if (!anyModal) {
      e.preventDefault();
      roomChat.openInput();
      return;
    }
  }

  if (roomChat.isOpen()) return;

  sound.unlock();
  const k = normalizeKeyToken(e.key);
  if (!k) return;
  const wasPressed = keys.has(k);
  keys.add(k);

  if (
    !wasPressed &&
    (k === keybindings.get('moveUp') ||
      k === keybindings.get('moveDown') ||
      k === keybindings.get('moveLeft') ||
      k === keybindings.get('moveRight'))
  ) {
    flushMoveSegmentBeforeIntentChange();
    const nextIntent = getLocalMoveIntent();
    lastMoveMx = nextIntent.mx;
    lastMoveMz = nextIntent.mz;
    sendCurrentInput(true, 0);
  }

  const cancelKey = keybindings.get('cancel');
  if (k === cancelKey || k === 'escape') {
    e.preventDefault();
    if (extPanels.isAnyOpen(latestSnapshot, network.playerId)) {
      extPanels.closeAll();
      uiDirty = true;
    } else if (ui.isModalOpen(latestSnapshot, network.playerId)) {
      ui.closeAllModals();
      network.sendCloseChest();
      uiDirty = true;
    } else if (ui.isHelpOpen()) {
      ui.closeHelp();
      uiDirty = true;
    } else if (buildMode !== 'none') {
      setBuildMode('none');
    } else if (latestSnapshot && latestSnapshot.phase === 'playing') {
      openPauseMenuOverlay();
    }
    return;
  }

  const hbIdx = HOTBAR_ACTION_IDS.findIndex((id) => keybindings.get(id) === k);
  if (hbIdx !== -1) {
    if (!isAnyModalOpen()) {
      selectHotbar(hbIdx);
    }
    return;
  }

  if (k === keybindings.get('inventory')) {
    e.preventDefault();
    if (extPanels.isAnyOpen(latestSnapshot, network.playerId)) extPanels.closeAll();
    ui.toggleInventory();
    predictor.lockStop();
    sendCurrentInput(true, 0);
    uiDirty = true;
  } else if (k === keybindings.get('handbook')) {
    e.preventDefault();
    if (extPanels.isAnyOpen(latestSnapshot, network.playerId)) extPanels.closeAll();
    ui.toggleHandbook();
    predictor.lockStop();
    sendCurrentInput(true, 0);
    uiDirty = true;
  } else if (k === keybindings.get('notebook')) {
    e.preventDefault();
    if (ui.isModalOpen(latestSnapshot, network.playerId)) {
      ui.closeAllModals();
      network.sendCloseChest();
    }
    extPanels.toggleNotebook();
    predictor.lockStop();
    sendCurrentInput(true, 0);
    uiDirty = true;
  } else if (k === keybindings.get('dive')) {
    if (!e.repeat && !isAnyModalOpen()) {
      const toggled = predictor.toggleLocalDive();
      network.sendAction('toggleDive');
      if (toggled) sendCurrentInput(true, 0);
    }
  } else if (k === keybindings.get('floorToggle')) {
    if (!e.repeat && !isAnyModalOpen()) {
      network.sendAction('toggleFloor');
    }
  } else if (k === keybindings.get('settings')) {
    e.preventDefault();
    stopPlayerMovement();
    if (extPanels.isAnyOpen(latestSnapshot, network.playerId)) extPanels.closeAll();
    ui.closeAllModals();
    unifiedSettings.open('controls');
    uiDirty = true;
  } else if (k === keybindings.get('help')) {
    e.preventDefault();
    ui.toggleHelp();
    uiDirty = true;
  } else if (k === keybindings.get('rotateBuild')) {
    if (
      !e.repeat &&
      !isAnyModalOpen() &&
      buildMode !== 'none' &&
      buildMode !== 'demolish' &&
      buildMode !== 'paint'
    ) {
      rotateBuildStep();
    }
  } else if (k === keybindings.get('buildTile')) {
    if (!isAnyModalOpen()) {
      e.preventDefault();
      setBuildMode(buildMode === 'tile' ? 'none' : 'tile');
    }
  } else if (k === keybindings.get('demolish')) {
    if (!isAnyModalOpen()) {
      e.preventDefault();
      setBuildMode(buildMode === 'demolish' ? 'none' : 'demolish');
    }
  } else if (k === keybindings.get('zoomIn')) {
    if (!isAnyModalOpen()) {
      renderer.adjustZoom(-140);
    }
  } else if (k === keybindings.get('zoomOut')) {
    if (!isAnyModalOpen()) {
      renderer.adjustZoom(140);
    }
  } else if (k === keybindings.get('interact')) {
    if (e.repeat) return;
    if (latestSnapshot && network.playerId) {
      const me = latestSnapshot.players.find((p) => p.id === network.playerId);
      if (me?.openChestKey) {
        network.sendCloseChest();
        return;
      }
      if (me && !me.downed && !isAnyModalOpen()) {
        if (e.shiftKey) {
          const nearSail = latestSnapshot.tiles.some((t) => {
            if (t.station !== 'sail' || !t.stationToggle) return false;
            const wc = tileToWorld(t.gx, t.gz);
            return Math.hypot(wc.x - me.x, wc.z - me.z) <= 2.8;
          });
          if (nearSail) {
            if (predictor.optimisticFoldSail(latestSnapshot, me)) uiDirty = true;
            network.sendAction('foldSail');
            sendCurrentInput(true, 0);
            return;
          }
        }
        const targetStation = pickInteractableStation(
          latestSnapshot.tiles,
          me.x,
          me.z,
          me.aimAngle,
          STATION_INTERACT_RANGE,
          me.floor ?? 0
        );
        if (targetStation?.station === 'researchTable') {
          ui.openHandbook('research');
          uiDirty = true;
          return;
        }
        if (predictor.optimisticSailInteract(latestSnapshot, me)) uiDirty = true;
        network.sendAction('interact');
      }
    }
    sendCurrentInput(true, 0);
  } else if (k === keybindings.get('eatFood')) {
    if (!e.repeat && !isAnyModalOpen()) {
      network.sendAction('eatFood');
    }
  } else if (k === keybindings.get('dropItem')) {
    if (!e.repeat && !isAnyModalOpen() && latestSnapshot?.phase === 'playing') {
      dropInventoryItem(selectedHotbar, 'all');
    }
  } else if (k === keybindings.get('cancelHook')) {
    if (!isAnyModalOpen()) {
      e.preventDefault();
      predictor.cancelLocalHook();
      network.sendAction('cancelHook');
    }
  }
});

window.addEventListener('keyup', (e) => {
  const k = normalizeKeyToken(e.key);
  const isMoveKey =
    k === keybindings.get('moveUp') ||
    k === keybindings.get('moveDown') ||
    k === keybindings.get('moveLeft') ||
    k === keybindings.get('moveRight');
  if (isMoveKey) {
    flushMoveSegmentBeforeIntentChange();
  }
  keys.delete(k);
  const { mx, mz } = getLocalMoveIntent();
  lastMoveMx = mx;
  lastMoveMz = mz;
  if (Math.abs(mx) <= 0.01 && Math.abs(mz) <= 0.01) {
    predictor.lockStop();
  }
  sendCurrentInput(true, 0);
});

window.addEventListener('blur', () => {
  flushMoveSegmentBeforeIntentChange();
  keys.clear();
  leftHeld = false;
  lastMoveMx = 0;
  lastMoveMz = 0;
  predictor.lockStop();
  sendCurrentInput(true, 0);
});

sceneCanvas.addEventListener('pointermove', (e) => {
  pointerX = e.clientX;
  pointerY = e.clientY;
});

sceneCanvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  if (
    appView !== 'playing' ||
    isAnyModalOpen() ||
    !latestSnapshot ||
    latestSnapshot.phase !== 'playing'
  ) {
    return;
  }
  pointerX = e.clientX;
  pointerY = e.clientY;

  if (e.button === 2) {
    if (buildMode !== 'none') {
      setBuildMode('none');
    } else {
      predictor.cancelLocalHook();
      network.sendAction('cancelHook');
    }
    return;
  }
  if (e.button !== 0) return;

  leftHeld = true;
  const wp = renderer.screenToWorld(pointerX, pointerY);
  const me = latestSnapshot.players.find((p) => p.id === network.playerId);

  if (buildMode !== 'none') {
    const hover = renderer.computeHover(latestSnapshot, me, pointerX, pointerY, buildMode, buildRotation);
    if (hover.validBuild) {
      if (buildMode === 'demolish') {
        network.sendAction('demolish', {
          gx: hover.gx,
          gz: hover.gz,
          edge: hover.edge,
          aimX: wp.x,
          aimZ: wp.z,
        });
      } else {
        network.sendBuild(
          hover.gx,
          hover.gz,
          buildMode,
          wp.x,
          wp.z,
          hover.rotation ?? buildRotation,
          me?.floor ?? 0
        );
      }
    } else {
      sound.playReject();
      renderer.triggerHoverShake();
      ui.triggerBuildBarShake();
      ui.showToast(hover.reasonText || '当前无法执行此操作', 'error');
    }
    return;
  }

  const held = me?.inventory[selectedHotbar];
  const hookId = getHeldHookId();
  const spearId = getHeldSpearId();
  if (hookId) {
    if (me?.diving) {
      network.sendAction('primary', { aimX: wp.x, aimZ: wp.z });
    } else {
      const aimAng = me ? Math.atan2(wp.z - me.z, wp.x - me.x) : 0;
      // Never gate on stale server `me.hook.phase === 'reeling'`; predictor keeps flying/reeling intact
      // while `sendCurrentInput(true, 0)` smoothly engages fast-reel or starts the next cast immediately.
      predictor.startLocalHookCharge(hookId, aimAng);
      sendCurrentInput(true, 0);
    }
  } else if (spearId && me && !me.downed) {
    const aimAng = Math.atan2(wp.z - me.z, wp.x - me.x);
    predictor.triggerLocalSpearSwing(spearId, aimAng);
    network.sendAction('primary', { aimX: wp.x, aimZ: wp.z });
  } else if (held) {
    network.sendAction('primary', { aimX: wp.x, aimZ: wp.z });
  }
});

window.addEventListener('pointerup', (e) => {
  if (e.button === 0 && leftHeld) {
    leftHeld = false;
    if (isHoldingHook()) {
      const wp = renderer.screenToWorld(pointerX, pointerY);
      predictor.releaseLocalHook(wp.x, wp.z);
      sendCurrentInput(true, 0);
    }
  }
});

sceneCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

sceneCanvas.addEventListener(
  'wheel',
  (e) => {
    if (appView !== 'playing' || isAnyModalOpen()) return;
    if (e.ctrlKey || e.shiftKey) {
      const next =
        (selectedHotbar + (e.deltaY > 0 ? 1 : CONTAINER_CONFIG.HOTBAR_SLOTS - 1)) %
        CONTAINER_CONFIG.HOTBAR_SLOTS;
      selectHotbar(next);
    } else {
      renderer.adjustZoom(e.deltaY);
    }
  },
  { passive: true }
);

let lastTime = performance.now();
let inputAccum = 0;
let perfAccum = 0;
let hudNetAccum = 0;

function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  if (latestSnapshot) {
    const me = latestSnapshot.players.find((p) => p.id === network.playerId);
    // Q/E orbit camera (Don't Starve style turntable) — only while actively playing.
    let orbitDir = 0;
    if (
      appView === 'playing' &&
      latestSnapshot.phase === 'playing' &&
      !isAnyModalOpen()
    ) {
      if (keybindings.matches('rotateCamLeft', keys)) orbitDir += 1;
      if (keybindings.matches('rotateCamRight', keys)) orbitDir -= 1;
    }
    renderer.updateCameraOrbit(orbitDir, dt);
    const moveIntent = getLocalMoveIntent();
    if (moveIntent.mx !== lastMoveMx || moveIntent.mz !== lastMoveMz) {
      flushMoveSegmentBeforeIntentChange();
      lastMoveMx = moveIntent.mx;
      lastMoveMz = moveIntent.mz;
    }

    const overlayBlocking =
      titleScreen.isOpen() ||
      serverBrowser.isOpen() ||
      pauseMenu.isOpen() ||
      unifiedSettings.isOpen() ||
      connOverlay.isOpen() ||
      Boolean(announcementsUI?.isOpen()) ||
      Boolean(serverUpdateModal?.isOpen());
    const modalOpen =
      overlayBlocking ||
      roomChat.isOpen() ||
      ui.isModalOpen(latestSnapshot, network.playerId) ||
      extPanels.isAnyOpen(latestSnapshot, network.playerId);
    let hover: HoverInfo | null = null;
    if (
      appView === 'playing' &&
      latestSnapshot.phase === 'playing' &&
      !modalOpen &&
      buildMode !== 'none'
    ) {
      hover = renderer.computeHover(latestSnapshot, me, pointerX, pointerY, buildMode, buildRotation);
    }

    const isPaused = Boolean(latestSnapshot.paused);
    unifiedSettings.setPaused(isPaused);

    const aimWorld = renderer.screenToWorld(pointerX, pointerY);
    const smoothNav = renderer.getSmoothNav(latestSnapshot.nav.raftHeading);
    const predictedLocal =
      appView === 'playing' && latestSnapshot.phase === 'playing' && me && !isPaused
        ? predictor.stepAndReconcile(
            latestSnapshot,
            me,
            {
              mx: moveIntent.mx,
              mz: moveIntent.mz,
              aimX: aimWorld.x,
              aimZ: aimWorld.z,
              hookHeld: !moveIntent.blocking && isHoldingHook() && leftHeld,
              diveHeld: !moveIntent.blocking && keybindings.matches('dive', keys),
              blocked: moveIntent.blocking,
            },
            dt,
            now,
            smoothNav
          )
        : undefined;
    latestPredicted = isPaused ? latestPredicted : predictedLocal;

    if (isPaused) {
      inputAccum = 0;
    } else {
      inputAccum += dt;
      while (
        inputAccum >= DT_FIXED &&
        appView === 'playing' &&
        latestSnapshot.phase === 'playing'
      ) {
        inputAccum -= DT_FIXED;
        sendCurrentInput(false, DT_FIXED);
      }
      if (appView !== 'playing' || latestSnapshot.phase !== 'playing') {
        inputAccum = 0;
      }
    }

    if (predictedLocal) {
      const surfaceChanged =
        lastTrackedSurface !== null && lastTrackedSurface !== predictedLocal.surface;
      const leftWater = lastTrackedInWater === true && !predictedLocal.inWater;
      if (surfaceChanged || leftWater) {
        ui.clearToast();
        renderer.clearTransientFloatingTexts(network.playerId ?? undefined);
      }
      lastTrackedSurface = predictedLocal.surface;
      lastTrackedInWater = predictedLocal.inWater;
    }

    const pointerNdc = {
      x: (pointerX / Math.max(1, window.innerWidth)) * 2 - 1,
      y: -((pointerY / Math.max(1, window.innerHeight)) * 2 - 1),
    };
    const displaySnapshot = getDisplaySnapshot(latestSnapshot);

    renderer.render(
      displaySnapshot,
      network.playerId,
      buildMode,
      hover,
      dt,
      modalOpen,
      { mx: moveIntent.mx, mz: moveIntent.mz },
      predictedLocal,
      pointerNdc,
      buildRotation
    );

    if (debugOverlay.isAnyEnabled()) {
      debugOverlay.update(
        latestSnapshot,
        renderer,
        network.pingMs,
        debugOverlay.isRttEnabled() ? telemetry.getReport() : null
      );
    }

    if (telemetry.isEnabled() && predictedLocal && latestSnapshot.phase === 'playing') {
      const activeHints = renderer.getActiveTransientHints(now);
      const toastHint = ui.getActiveToastHint(now);
      if (toastHint) activeHints.push(toastHint);
      telemetry.stepInvariants(
        {
          enemies: latestSnapshot.enemies,
          islands: latestSnapshot.islands,
          nav: latestSnapshot.nav,
          surface: predictedLocal.surface,
          inWater: predictedLocal.inWater,
          activeHints,
          playerX: predictedLocal.coordSpace === 'island' ? predictedLocal.worldX : predictedLocal.x,
          playerZ: predictedLocal.coordSpace === 'island' ? predictedLocal.worldZ : predictedLocal.z,
          mx: moveIntent.mx,
          mz: moveIntent.mz,
          coordSpace: predictedLocal.coordSpace,
        },
        dt,
        now
      );
    }

    if (latestSnapshot.tick !== lastUiTick || uiDirty) {
      lastUiTick = latestSnapshot.tick;
      uiDirty = false;
      extPanels.update(displaySnapshot, network.playerId);
      ui.update(
        displaySnapshot,
        network.playerId,
        selectedHotbar,
        buildMode,
        buildRotation
      );
    }

    extPanels.tickRadar(overlayBlocking ? null : latestSnapshot);

    hudNetAccum += dt;
    if (hudNetAccum >= 0.45) {
      hudNetAccum = 0;
      const perf = renderer.getPerfStats();
      ui.updateNetTelemetry(perf.fps, network.pingMs);
      debugPanel.update(
        latestSnapshot,
        perf,
        network.pingMs,
        overlayBlocking,
        telemetry.isEnabled() ? telemetry.getReport() : null
      );
    }

    perfAccum += dt;
    if (perfAccum >= 1.0) {
      perfAccum = 0;
      sceneCanvas.dataset.raftPerf = JSON.stringify(renderer.getPerfStats());
    }
  } else {
    if (debugOverlay.isAnyEnabled()) {
      debugOverlay.update(null, renderer, network.pingMs, null);
    }
    // Render live procedural 2.5D ocean & drifting raft backdrop on Title / Lobby / Error views!
    titleDemoAccum += dt;
    while (titleDemoAccum >= DT_FIXED) {
      titleDemoAccum -= DT_FIXED;
      titleDemoSim.step(DT_FIXED);
    }
    renderer.render(
      titleDemoSim.snapshot(),
      null,
      'none',
      null,
      dt,
      true,
      { mx: 0, mz: 0 },
      undefined,
      undefined,
      0
    );
  }

  requestAnimationFrame(frame);
}

// Expose lightweight diagnostics & view-state hooks for automated smoke/E2E verification
(window as unknown as { __raftPerf?: () => ReturnType<GameRenderer['getPerfStats']> }).__raftPerf =
  () => renderer.getPerfStats();
(window as unknown as { __raftTelemetry?: NetTelemetryRecorder }).__raftTelemetry = telemetry;
(window as unknown as { __raftViewState?: () => unknown }).__raftViewState = () => ({
  view: appView,
  roomCode: network.roomCode || null,
  worldId: network.worldId,
  worldName: network.worldName,
  playerTokenPresent: Boolean(network.playerToken),
  cloudSaveStatus,
  cloudLastSavedAt,
  pauseMenuOpen: pauseMenu.isOpen(),
  settingsOpen: unifiedSettings.isOpen(),
  titleOpen: titleScreen.isOpen(),
  lobbyOpen: serverBrowser.isOpen(),
  connOverlayOpen: connOverlay.isOpen(),
  isOp: network.isOp,
  isHost: network.isHost,
  debugMenuEnabled: debugPanel.isEnabled(),
  debugMenuExpanded: debugPanel.isExpanded(),
  debugOverlays: {
    grid: debugOverlay.isGridEnabled(),
    collision: debugOverlay.isCollisionEnabled(),
    rtt: debugOverlay.isRttEnabled(),
    shark: debugOverlay.isSharkEnabled(),
    playerLabelsForced: renderer.isForcePlayerLabels(),
  },
  serverBuildId: latestMeta?.serverBuildId ?? knownServerBuildId,
  announcementsOpen: Boolean(announcementsUI?.isOpen()),
  announcementsUnread: announcementsUI?.getUnreadCount() ?? 0,
  updateModalOpen: Boolean(serverUpdateModal?.isOpen()),
});
(window as unknown as { __raftDiagnostics?: () => unknown }).__raftDiagnostics = () => {
  const me = latestSnapshot?.players.find((p) => p.id === network.playerId) ?? null;
  const activeHints = renderer.getActiveTransientHints();
  const toastHint = ui.getActiveToastHint();
  if (toastHint) activeHints.push(toastHint);
  return {
    view: appView,
    phase: latestSnapshot?.phase ?? null,
    tick: latestSnapshot?.tick ?? 0,
    pingMs: network.pingMs,
    perf: renderer.getPerfStats(),
    telemetry: telemetry.getReport(),
    activeHints,
    player: latestPredicted
      ? {
          x: latestPredicted.x,
          z: latestPredicted.z,
          worldX: latestPredicted.worldX,
          worldZ: latestPredicted.worldZ,
          coordSpace: latestPredicted.coordSpace,
          onIslandId: latestPredicted.onIslandId,
          surface: latestPredicted.surface,
          inWater: latestPredicted.inWater,
          diving: latestPredicted.diving,
        }
      : me
        ? {
            x: me.x,
            z: me.z,
            worldX: me.worldX ?? null,
            worldZ: me.worldZ ?? null,
            coordSpace: me.onIslandId ? 'island' : 'raft',
            onIslandId: me.onIslandId ?? null,
            surface: me.surface ?? null,
            inWater: me.inWater,
            diving: me.diving,
          }
        : null,
    nav: latestSnapshot?.nav ?? null,
    islands: (latestSnapshot?.islands ?? []).map((i) => ({
      id: i.id,
      name: i.name,
      storyId: i.storyId ?? null,
      wx: i.wx,
      wz: i.wz,
      radius: i.radius,
    })),
    birds: (latestSnapshot?.enemies ?? [])
      .filter((e) => e.kind === 'seagull' || e.kind === 'screecher')
      .map((e) => ({
        id: e.id,
        kind: e.kind,
        islandId: e.islandId,
        phase: e.phase,
        birdState: e.birdState ?? null,
        x: e.x,
        z: e.z,
        wx: e.wx ?? null,
        wz: e.wz ?? null,
        stuckRecoveries: e.stuckRecoveries ?? 0,
      })),
  };
};

window.addEventListener('pagehide', () => {
  if (metaPollTimer !== null) window.clearInterval(metaPollTimer);
  unsubUserSettings();
  announcementsUI?.dispose();
  serverUpdateModal?.dispose();
  titleScreen.dispose();
  pauseMenu.dispose();
  unifiedSettings.dispose();
  connOverlay.dispose();
  serverBrowser.dispose();
  debugPanel.dispose();
  debugOverlay.dispose();
  roomChat.dispose();
  extPanels.dispose();
  ui.dispose();
  renderer.dispose();
  network.close();
});

requestAnimationFrame(frame);
