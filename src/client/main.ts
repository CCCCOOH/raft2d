import { CONTAINER_CONFIG, tileToWorld } from '../shared/constants';
import type { BuildMode, GameSnapshot } from '../shared/types';
import { GameNetwork } from './network';
import { GameRenderer, type HoverInfo } from './renderer';
import { sound } from './sound';
import './styles.css';
import { GameUI } from './ui';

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

const sceneCanvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
const grainCanvas = document.getElementById('grain-overlay') as HTMLCanvasElement;
const worldLabels = document.getElementById('world-labels') as HTMLDivElement;
const uiRoot = document.getElementById('ui-root') as HTMLDivElement;

const initialRoom = readOrCreateRoomCode();
const renderer = new GameRenderer(sceneCanvas, grainCanvas, worldLabels);

let latestSnapshot: GameSnapshot | null = null;
let inLobbyModal = true;
let selectedHotbar = 0;
let buildMode: BuildMode = 'none';
let pointerX = window.innerWidth * 0.5;
let pointerY = window.innerHeight * 0.4;
let leftHeld = false;
const keys = new Set<string>();

const network = new GameNetwork({
  onWelcome: (playerId, roomCode) => {
    network.playerId = playerId;
    setUrlRoomCode(roomCode);
  },
  onState: (state) => {
    latestSnapshot = state;
  },
  onError: (msg) => {
    ui.showError(msg);
  },
  onStatusChange: (connected) => {
    ui.setConnectionStatus(connected);
  },
});

function selectHotbar(idx: number): void {
  selectedHotbar = Math.max(0, Math.min(CONTAINER_CONFIG.HOTBAR_SLOTS - 1, idx));
  buildMode = 'none';
  network.sendSelectHotbar(selectedHotbar);
}

function setBuildMode(mode: BuildMode): void {
  buildMode = mode;
  network.sendSetBuildMode(mode);
}

const ui = new GameUI(
  uiRoot,
  renderer.getSprites(),
  {
    onJoinOrStart: (roomCode, name, charIndex) => {
      sound.unlock();
      const code = roomCode || initialRoom;
      setUrlRoomCode(code);
      inLobbyModal = false;
      ui.enterPlayMode();
      network.connectAndJoin(code, name, charIndex, true);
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
    onCloseChest: () => network.sendCloseChest(),
    onRestart: () => {
      sound.unlock();
      selectedHotbar = 0;
      buildMode = 'none';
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

function isHoldingHook(): boolean {
  if (buildMode !== 'none' || !latestSnapshot || !network.playerId) return false;
  const me = latestSnapshot.players.find((p) => p.id === network.playerId);
  const slot = me?.inventory[selectedHotbar];
  return Boolean(slot && (slot.itemId === 'hookPlastic' || slot.itemId === 'hookScrap'));
}

function sendCurrentInput(): void {
  if (inLobbyModal || !latestSnapshot || latestSnapshot.phase !== 'playing') return;
  const blocking = ui.isModalOpen(latestSnapshot, network.playerId);
  let mx = 0;
  let mz = 0;
  if (!blocking) {
    if (keys.has('w') || keys.has('arrowup')) mz -= 1;
    if (keys.has('s') || keys.has('arrowdown')) mz += 1;
    if (keys.has('a') || keys.has('arrowleft')) mx -= 1;
    if (keys.has('d') || keys.has('arrowright')) mx += 1;
  }
  const aim = renderer.screenToWorld(pointerX, pointerY);
  network.sendInput({
    mx,
    mz,
    aimX: aim.x,
    aimZ: aim.z,
    selectedHotbar,
    buildMode,
    hookHeld: !blocking && isHoldingHook() && leftHeld,
    interactHeld: !blocking && keys.has('e'),
  });
}

// Keyboard input
window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;

  sound.unlock();
  const k = e.key.toLowerCase();
  keys.add(k);

  if (inLobbyModal) return;

  if (k >= '1' && k <= '9') {
    selectHotbar(Number(k) - 1);
  } else if (k === '0') {
    selectHotbar(9);
  } else if (k === 'tab') {
    e.preventDefault();
    ui.toggleInventory();
  } else if (k === 'c' || k === 'b') {
    e.preventDefault();
    ui.toggleHandbook();
  } else if (k === 'escape') {
    if (ui.isModalOpen(latestSnapshot, network.playerId)) {
      ui.closeAllModals();
      network.sendCloseChest();
    } else if (buildMode !== 'none') {
      setBuildMode('none');
    }
  } else if (k === 'e') {
    if (latestSnapshot && network.playerId) {
      const me = latestSnapshot.players.find((p) => p.id === network.playerId);
      if (me?.openChestKey) {
        network.sendCloseChest();
        return;
      }
      if (me && !me.downed) {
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
          return;
        }
      }
    }
    sendCurrentInput();
  } else if (k === 'f') {
    network.sendAction('eatFood');
  } else if (k === ' ') {
    e.preventDefault();
    network.sendAction('cancelHook');
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.key.toLowerCase());
});

sceneCanvas.addEventListener('pointermove', (e) => {
  pointerX = e.clientX;
  pointerY = e.clientY;
});

sceneCanvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  if (
    inLobbyModal ||
    ui.isModalOpen(latestSnapshot, network.playerId) ||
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
        network.sendBuild(hover.gx, hover.gz, buildMode, wp.x, wp.z);
      }
    } else {
      // Never swallow failed clicks silently!
      sound.playReject();
      renderer.triggerHoverShake();
      ui.triggerBuildBarShake();
      ui.showToast(hover.reasonText || '当前无法执行此操作', 'error');
    }
    return;
  }

  const held = me?.inventory[selectedHotbar];
  if (held && (held.itemId === 'spearWood' || held.itemId === 'spearMetal')) {
    network.sendAction('primary', { aimX: wp.x, aimZ: wp.z });
  } else if (held && (held.itemId === 'cookedMeat' || held.itemId === 'rawMeat')) {
    network.sendAction('primary', { aimX: wp.x, aimZ: wp.z });
  } else if (isHoldingHook()) {
    if (me && me.hook.phase === 'reeling') {
      network.sendAction('primary', { aimX: wp.x, aimZ: wp.z });
    } else {
      sendCurrentInput();
    }
  }
});

window.addEventListener('pointerup', (e) => {
  if (e.button === 0 && leftHeld) {
    leftHeld = false;
    if (isHoldingHook()) sendCurrentInput();
  }
});

sceneCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

sceneCanvas.addEventListener(
  'wheel',
  (e) => {
    if (inLobbyModal || ui.isModalOpen(latestSnapshot, network.playerId)) return;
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

function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  if (latestSnapshot) {
    const me = latestSnapshot.players.find((p) => p.id === network.playerId);

    inputAccum += dt;
    if (inputAccum >= 0.045 && !inLobbyModal && latestSnapshot.phase === 'playing') {
      inputAccum = 0;
      sendCurrentInput();
    }

    let hover: HoverInfo | null = null;
    if (
      !inLobbyModal &&
      latestSnapshot.phase === 'playing' &&
      !ui.isModalOpen(latestSnapshot, network.playerId) &&
      buildMode !== 'none'
    ) {
      hover = renderer.computeHover(latestSnapshot, me, pointerX, pointerY, buildMode);
    }

    renderer.render(latestSnapshot, network.playerId, buildMode, hover, dt);
    ui.update(latestSnapshot, network.playerId, selectedHotbar, buildMode, inLobbyModal);
  }

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
