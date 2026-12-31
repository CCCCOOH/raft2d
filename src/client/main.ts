import { CONTAINER_CONFIG, DT_FIXED, tileToWorld } from '../shared/constants';
import { HOTBAR_ACTION_IDS, keybindings, normalizeKeyToken } from '../shared/keybindings';
import type { BuildMode, GameSnapshot, SurfaceZone } from '../shared/types';
import { GameNetwork } from './network';
import { LocalPlayerPredictor, type PredictedLocalState } from './prediction';
import { GameRenderer, type HoverInfo } from './render';
import { sound } from './sound';
import './styles.css';
import { NetTelemetryRecorder } from './telemetry';
import { DebugModifierPanel, ExtendedUIPanels, GameUI, RoomChatUI } from './ui';

function readOrCreateRoomCode(): string {
  const params = new URLSearchParams(window.location.search);
  const existing = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (existing) return existing;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  const url = new URL(window.location.href);
  url.searchParams.set('room', code);
  window.history.replaceState({}, '', url.toString());
  return code;
}

function setUrlRoomCode(code: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set('room', code);
  window.history.replaceState({}, '', url.toString());
}

const urlParams = new URLSearchParams(window.location.search);
const urlDebugRequested = urlParams.get('debug') === '1' || urlParams.get('debug') === 'true';
const urlLowSpecRequested = urlParams.get('lowspec') === '1' || urlParams.get('lowspec') === 'true';
const urlTelemetryRequested =
  urlParams.get('telemetry') === '1' ||
  urlParams.get('telemetry') === 'true' ||
  urlDebugRequested ||
  import.meta.env.DEV;

const sceneCanvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
const grainCanvas = document.getElementById('grain-overlay') as HTMLCanvasElement;
const worldLabels = document.getElementById('world-labels') as HTMLDivElement;
const uiRoot = document.getElementById('ui-root') as HTMLDivElement;

const initialRoom = readOrCreateRoomCode();
const telemetry = new NetTelemetryRecorder(urlTelemetryRequested);
const renderer = new GameRenderer(sceneCanvas, grainCanvas, worldLabels);
const predictor = new LocalPlayerPredictor(telemetry);
if (urlLowSpecRequested) {
  renderer.setLowSpecMode(true);
}

let latestSnapshot: GameSnapshot | null = null;
let latestPredicted: PredictedLocalState | undefined;
let lastTrackedSurface: SurfaceZone | null = null;
let lastTrackedInWater: boolean | null = null;
let lastMoveMx = 0;
let lastMoveMz = 0;
let inLobbyModal = true;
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
  onToggleLowSpec: (enabled) => renderer.setLowSpecMode(enabled),
  isLowSpec: () => renderer.isLowSpecMode(),
  onToggleTelemetry: (enabled) => telemetry.setEnabled(enabled),
  isTelemetryEnabled: () => telemetry.isEnabled(),
});
if (import.meta.env.DEV || urlDebugRequested) {
  debugPanel.setEnabled(true);
}

const roomChat = new RoomChatUI({
  onSend: (text) => {
    // Allow host / client command `/debug` to toggle debug panel when server permits
    if (text === '/debug' || text === '/debug on' || text === '/debug off') {
      if (!network.debugAllowed && !import.meta.env.DEV) {
        ui.showToast('服务端未开启调试工具（需 ENABLE_DEBUG_TOOLS=true）', 'error');
        return;
      }
      const next = text === '/debug off' ? false : text === '/debug on' ? true : !debugPanel.isEnabled();
      debugPanel.setEnabled(next);
      ui.showToast(`Debug 面板已${next ? '显示（左上角）' : '隐藏'}`, 'info');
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
  onWelcome: ({ playerId, roomCode, debugAllowed, chatHistory }) => {
    network.playerId = playerId;
    predictor.reset();
    setUrlRoomCode(roomCode);
    if (debugAllowed && (import.meta.env.DEV || urlDebugRequested)) {
      debugPanel.setEnabled(true);
    } else if (!debugAllowed && !import.meta.env.DEV) {
      debugPanel.setEnabled(false);
    }
    if (chatHistory.length > 0) {
      roomChat.setHistory(chatHistory);
    }
    uiDirty = true;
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
  onError: (msg) => {
    ui.showError(msg);
    ui.showToast(msg, 'error');
  },
  onStatusChange: (connected) => {
    ui.setConnectionStatus(connected);
  },
});

function selectHotbar(idx: number): void {
  selectedHotbar = Math.max(0, Math.min(CONTAINER_CONFIG.HOTBAR_SLOTS - 1, idx));
  buildMode = 'none';
  predictor.cancelLocalHook();
  uiDirty = true;
  network.sendSelectHotbar(selectedHotbar);
}

function setBuildMode(mode: BuildMode): void {
  buildMode = mode;
  if (mode !== 'none') predictor.cancelLocalHook();
  uiDirty = true;
  network.sendSetBuildMode(mode);
}

const extPanels = new ExtendedUIPanels(network, {
  onPickBuildMode: (mode) => {
    setBuildMode(mode);
    ui.closeAllModals();
  },
  onToast: (msg, kind) => {
    ui.showToast(msg, kind);
  },
  onSaveImported: (roomCode) => {
    if (inLobbyModal) {
      inLobbyModal = false;
      ui.enterPlayMode();
      roomChat.setVisible(true);
    }
    uiDirty = true;
    setUrlRoomCode(roomCode);
  },
});

const ui = new GameUI(
  uiRoot,
  renderer.getSprites(),
  {
    onJoinOrStart: (roomCode, name, charIndex) => {
      sound.unlock();
      const code = roomCode || initialRoom;
      setUrlRoomCode(code);
      inLobbyModal = false;
      uiDirty = true;
      ui.enterPlayMode();
      roomChat.setVisible(true);
      network.connectAndJoin(code, name, charIndex, true, extPanels.getSelectedDifficulty());
    },
    onProfileChange: (name, charIndex) => {
      if (network.connected) {
        network.updateProfile(name, charIndex);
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
    onInvMove: (from, fromIdx, to, toIdx) => network.sendInvMove(from, fromIdx, to, toIdx),
    onInvSplit: (from, fromIdx) => network.sendInvSplit(from, fromIdx),
    onInvQuickTransfer: (from, fromIdx) => network.sendInvQuickTransfer(from, fromIdx),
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
    onRestart: () => {
      sound.unlock();
      selectedHotbar = 0;
      buildMode = 'none';
      predictor.reset();
      uiDirty = true;
      network.restartGame();
    },
    onCopyInvite: (roomCode) => {
      const code = roomCode || initialRoom;
      setUrlRoomCode(code);
      const link = window.location.href;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(link).catch(() => {});
      }
    },
  },
  initialRoom
);

const initProf = ui.getProfile();
network.connectAndJoin(initialRoom, initProf.name, initProf.charIndex, false);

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
    roomChat.isOpen() ||
    ui.isModalOpen(latestSnapshot, network.playerId) ||
    extPanels.isAnyOpen(latestSnapshot, network.playerId)
  );
}

function getLocalMoveIntent(): { mx: number; mz: number; blocking: boolean } {
  const blocking = inLobbyModal || isAnyModalOpen();
  let mx = 0;
  let mz = 0;
  if (!blocking) {
    if (keybindings.matches('moveUp', keys)) mz -= 1;
    if (keybindings.matches('moveDown', keys)) mz += 1;
    if (keybindings.matches('moveLeft', keys)) mx -= 1;
    if (keybindings.matches('moveRight', keys)) mx += 1;
  }
  return { mx, mz, blocking };
}

function sendCurrentInput(
  force = false,
  recordDt = DT_FIXED,
  overrideMove?: { mx: number; mz: number }
): void {
  if (inLobbyModal || !latestSnapshot || latestSnapshot.phase !== 'playing') return;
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
    !inLobbyModal &&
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

// Keyboard input routed exclusively through keybindings SSOT + Enter room chat
window.addEventListener('keydown', (e) => {
  if (ui.handleKeyCapture(e)) {
    keys.clear();
    return;
  }

  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  // Enter opens multiplayer room chat input when in gameplay!
  if (e.key === 'Enter' && !inLobbyModal && !roomChat.isOpen()) {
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

  if (inLobbyModal) return;

  // Flush exact partial movement dt on movement keydown so client/server dt stay 100% phase-locked!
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
    }
    return;
  }

  // Hotbar 1-0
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
    if (extPanels.isAnyOpen(latestSnapshot, network.playerId)) extPanels.closeAll();
    ui.toggleSettings();
    uiDirty = true;
  } else if (k === keybindings.get('help')) {
    e.preventDefault();
    ui.toggleHelp();
    uiDirty = true;
  } else if (k === keybindings.get('rotateBuild')) {
    if (!e.repeat && !isAnyModalOpen() && buildMode !== 'none' && buildMode !== 'demolish' && buildMode !== 'paint') {
      buildRotation = (buildRotation + Math.PI / 2) % (Math.PI * 2);
      ui.showToast(`已旋转角度 ${Math.round((buildRotation * 180) / Math.PI)}°`, 'info');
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
        const nearRT = latestSnapshot.tiles.some((t) => {
          if (t.station !== 'researchTable') return false;
          const wc = tileToWorld(t.gx, t.gz);
          return Math.hypot(wc.x - me.x, wc.z - me.z) <= 2.4;
        });
        const nearOther = latestSnapshot.tiles.some((t) => {
          if (!t.station || t.station === 'researchTable') return false;
          const wc = tileToWorld(t.gx, t.gz);
          return Math.hypot(wc.x - me.x, wc.z - me.z) <= 2.45;
        });
        if (nearRT && !nearOther) {
          ui.openHandbook('research');
          uiDirty = true;
          return;
        }
        network.sendAction('interact');
      }
    }
    sendCurrentInput(true, 0);
  } else if (k === keybindings.get('eatFood')) {
    if (!e.repeat && !isAnyModalOpen()) {
      network.sendAction('eatFood');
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
    inLobbyModal ||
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
    const hover = renderer.computeHover(latestSnapshot, me, pointerX, pointerY, buildMode);
    if (hover.validBuild) {
      if (buildMode === 'demolish') {
        network.sendAction('demolish', { gx: hover.gx, gz: hover.gz, aimX: wp.x, aimZ: wp.z });
      } else {
        network.sendBuild(hover.gx, hover.gz, buildMode, wp.x, wp.z, buildRotation, me?.floor ?? 0);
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
    if (me && (me.hook.phase === 'reeling' || me.diving)) {
      network.sendAction('primary', { aimX: wp.x, aimZ: wp.z });
    } else {
      const aimAng = me ? Math.atan2(wp.z - me.z, wp.x - me.x) : 0;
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
    if (inLobbyModal || isAnyModalOpen()) return;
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
    const moveIntent = getLocalMoveIntent();
    if (moveIntent.mx !== lastMoveMx || moveIntent.mz !== lastMoveMz) {
      flushMoveSegmentBeforeIntentChange();
      lastMoveMx = moveIntent.mx;
      lastMoveMz = moveIntent.mz;
    }

    const modalOpen =
      roomChat.isOpen() ||
      ui.isModalOpen(latestSnapshot, network.playerId) ||
      extPanels.isAnyOpen(latestSnapshot, network.playerId);
    let hover: HoverInfo | null = null;
    if (
      !inLobbyModal &&
      latestSnapshot.phase === 'playing' &&
      !modalOpen &&
      buildMode !== 'none'
    ) {
      hover = renderer.computeHover(latestSnapshot, me, pointerX, pointerY, buildMode);
    }

    // Advance prediction & reconciliation BEFORE flushing 20Hz uplink so pending + unsentMoveDt stay 100% phase-locked!
    const aimWorld = renderer.screenToWorld(pointerX, pointerY);
    const smoothNav = renderer.getSmoothNav(latestSnapshot.nav.raftHeading);
    const predictedLocal =
      !inLobbyModal && latestSnapshot.phase === 'playing' && me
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
    latestPredicted = predictedLocal;

    inputAccum += dt;
    while (inputAccum >= DT_FIXED && !inLobbyModal && latestSnapshot.phase === 'playing') {
      inputAccum -= DT_FIXED;
      sendCurrentInput(false, DT_FIXED);
    }
    if (inLobbyModal || latestSnapshot.phase !== 'playing') {
      inputAccum = 0;
    }

    // Immediately clear transient HUD toast & overhead hints on terrain switch or leaving water!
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

    renderer.render(
      latestSnapshot,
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

    // Step live runtime invariant assertions when telemetry is enabled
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

    // Throttle DOM UI updates to snapshot changes or local UI interaction (saves ~80% DOM CPU!)
    if (latestSnapshot.tick !== lastUiTick || uiDirty) {
      lastUiTick = latestSnapshot.tick;
      uiDirty = false;
      extPanels.update(latestSnapshot, network.playerId, inLobbyModal);
      ui.update(latestSnapshot, network.playerId, selectedHotbar, buildMode, inLobbyModal);
    }

    // Smooth ~15fps 2D radar sweep canvas update (only active when receiver is built & online)
    extPanels.tickRadar(latestSnapshot, inLobbyModal);

    hudNetAccum += dt;
    if (hudNetAccum >= 0.45) {
      hudNetAccum = 0;
      const perf = renderer.getPerfStats();
      ui.updateNetTelemetry(perf.fps, network.pingMs);
      debugPanel.update(
        latestSnapshot,
        perf,
        network.pingMs,
        inLobbyModal,
        telemetry.isEnabled() ? telemetry.getReport() : null
      );
    }

    perfAccum += dt;
    if (perfAccum >= 1.0) {
      perfAccum = 0;
      sceneCanvas.dataset.raftPerf = JSON.stringify(renderer.getPerfStats());
    }
  }

  requestAnimationFrame(frame);
}

// Expose lightweight diagnostics hooks for telemetry, automated smoke scripts & perf checks
(window as unknown as { __raftPerf?: () => ReturnType<GameRenderer['getPerfStats']> }).__raftPerf =
  () => renderer.getPerfStats();
(window as unknown as { __raftTelemetry?: NetTelemetryRecorder }).__raftTelemetry = telemetry;
(window as unknown as { __raftDiagnostics?: () => unknown }).__raftDiagnostics = () => {
  const me = latestSnapshot?.players.find((p) => p.id === network.playerId) ?? null;
  const activeHints = renderer.getActiveTransientHints();
  const toastHint = ui.getActiveToastHint();
  if (toastHint) activeHints.push(toastHint);
  return {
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
  debugPanel.dispose();
  roomChat.dispose();
  extPanels.dispose();
  ui.dispose();
  renderer.dispose();
  network.close();
});

requestAnimationFrame(frame);
