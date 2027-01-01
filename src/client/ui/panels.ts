import { CHARACTER_NAMES, oceanWorldToLocal } from '../../shared/constants';
import {
  BIOMES,
  BLUEPRINT_REQUIREMENTS,
  COOKING_RECIPES,
  COSTS,
  DIFFICULTY_CONFIGS,
  ITEMS,
  STATION_META,
  STORY_BY_ID,
  STORY_CHAPTERS,
  TRADING_BUY_CATALOG,
  WEATHER_CONFIG,
  computeCostDeficits,
  countItemInSlots,
  isBlueprintUnlocked,
} from '../../shared/gameConfig';
import { computeIslandExploration } from '../../shared/systems/voyage';
import { evaluatePlayerStatus } from '../../shared/systems/statusEffects';
import type {
  BlueprintId,
  BuildMode,
  CloudSaveStatus,
  CookingRecipeId,
  EquipSlot,
  GameSnapshot,
  IslandEntity,
  ItemId,
  PlayerState,
  ResourceCost,
  StationKind,
} from '../../shared/types';
import type { GameNetwork } from '../network';
import { getItemIconCanvas, getUiIconCanvas, renderStationBuffer, type IconKind } from '../sprites';
import { formatClockHHMM } from './navigationOverlays';
import { drawRadarScope, RadarHudWidget } from './radarScope';
import { keybindings } from '../../shared/keybindings';

const EQUIP_LABELS: Record<EquipSlot, string> = {
  head: '头部',
  body: '身体',
  legs: '腿部',
  back: '背部',
  feet: '脚部',
  accessory: '饰品',
};

const PAINT_ITEMS: ReadonlyArray<ItemId> = [
  'paintRed',
  'paintYellow',
  'paintBlue',
  'paintWhite',
  'paintBlack',
  'paintGreen',
  'paintGold',
];

function describeBlueprintUnlockSource(bp: BlueprintId): string {
  const storyChap = STORY_CHAPTERS.find((c) => c.unlockBlueprints.includes(bp));
  const reqMats = BLUEPRINT_REQUIREMENTS[bp];
  const parts: string[] = [];
  if (storyChap) parts.push(`主线「${storyChap.name}」`);
  if (reqMats && reqMats.length > 0) {
    parts.push(`研究台: ${reqMats.map((m) => ITEMS[m].name).join('+')}`);
  }
  return parts.join(' 或 ') || '探索解锁';
}

const stationThumbCache = new Map<StationKind, HTMLCanvasElement>();
function getStationThumb(kind: StationKind): HTMLCanvasElement {
  let cv = stationThumbCache.get(kind);
  if (!cv) {
    cv = renderStationBuffer(kind, { phase: 'idle', frame: 0, toggle: kind === 'sail' }).toCanvas(1);
    stationThumbCache.set(kind, cv);
  }
  const copy = document.createElement('canvas');
  copy.width = cv.width;
  copy.height = cv.height;
  copy.style.cssText = 'width:32px;height:36px;image-rendering:pixelated;flex-shrink:0;';
  const ctx = copy.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(cv, 0, 0);
  return copy;
}

function cloneUiIcon(kind: IconKind, size = 32): HTMLCanvasElement {
  const src = getUiIconCanvas(kind);
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.style.cssText = `width:${size}px;height:${size}px;image-rendering:pixelated;flex-shrink:0;`;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0);
  return c;
}

function cloneItemIcon(itemId: ItemId, size = 24): HTMLCanvasElement {
  const src = getItemIconCanvas(itemId);
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.style.cssText = `width:${size}px;height:${size}px;image-rendering:pixelated;flex-shrink:0;`;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0);
  return c;
}

export interface ExtendedPanelsCallbacks {
  onPickBuildMode: (mode: BuildMode) => void;
  onToast?: (msg: string, kind: 'info' | 'error') => void;
}

/**
 * Modular, dirty-hash cached overlay panels for all upgraded Raft2D systems:
 * - Lobby 5-difficulty selector
 * - Top telemetry strip (Day, Weather, Wind, Heading, Speed, Notebook, minimalist Cloud Auto-Save indicator)
 * - Notebook (T) showing all 8 story chapters, codes, notes & characters
 * - Radar Receiver circular scope with live blips & 4-digit frequency input
 * - Trading Post Tier 1..3 buy/sell console with pixel item icons
 * - Cooking Pot / Juicer strictly filtered golden-saturation console
 * - Engine Controls console (ON/OFF, FWD/REV, 100-tile load gauge)
 * - Extended Build Category drawer (all 58 stations, cost breakdown, lock source, icons)
 */
export class ExtendedUIPanels {
  private net: GameNetwork;
  private cb: ExtendedPanelsCallbacks;
  private notebookOpen = false;
  private buildDrawerOpen = false;
  private receiverLocalOpen = false;
  private miniRadar: RadarHudWidget;
  private receiverCanvas: HTMLCanvasElement | null = null;
  private lastReceiverDrawAt = 0;

  private stripEl: HTMLDivElement;
  private stripInfoEl: HTMLSpanElement;
  private cloudSavePillEl: HTMLSpanElement;
  private oxyWrap: HTMLDivElement;
  private oxyFill: HTMLDivElement;
  private oxyText: HTMLSpanElement;
  private lastOxyPct = -1;
  private lastOxySeverity = '';
  private lastOxyVisible = false;
  private islandBannerEl: HTMLDivElement;
  private lastIslandBannerHash = '';
  private detectorHudEl: HTMLDivElement;
  private lastDetectorHash = '';
  private modalOverlay: HTMLDivElement;
  private modalContent: HTMLDivElement;
  private victoryBanner: HTMLDivElement;

  private lastStripHash = '';
  private lastModalHash = '';
  private lastVictory = false;
  private buildGroupFilter: 'all' | 'survival' | 'nav' | 'build' | 'farm' | 'power' | 'story' = 'all';

  constructor(net: GameNetwork, cbOrPick: ExtendedPanelsCallbacks | ((mode: BuildMode) => void)) {
    this.net = net;
    this.cb = typeof cbOrPick === 'function' ? { onPickBuildMode: cbOrPick } : cbOrPick;

    // 1. Compact single-line secondary telemetry strip: day/weather/wind/speed/floor + cloud save.
    // High-frequency actions (handbook/notebook/menu/settings/help/copy) live as SVG icon buttons
    // in the top HUD; this secondary strip stays single-line and safe-area aligned.
    this.stripEl = document.createElement('div');
    this.stripEl.id = 'raft-telemetry-strip';
    this.stripEl.className = 'hud-telemetry-strip';
    this.stripInfoEl = document.createElement('span');
    this.stripInfoEl.className = 'hud-telemetry-info';
    this.stripEl.appendChild(this.stripInfoEl);

    this.cloudSavePillEl = document.createElement('span');
    this.cloudSavePillEl.id = 'raft-cloud-save-status';
    this.cloudSavePillEl.className = 'hud-cloud-save is-idle';
    this.cloudSavePillEl.title = '服务端自动云存档（定时与关键节点自动同步）';
    this.cloudSavePillEl.textContent = '云同步';
    this.stripEl.appendChild(this.cloudSavePillEl);

    document.body.appendChild(this.stripEl);

    // 2. Underwater Oxygen Bar (visible only while diving or regenerating O2)
    this.oxyWrap = document.createElement('div');
    this.oxyWrap.id = 'raft-oxygen-bar';
    this.oxyWrap.className = 'hud-oxygen-bar';
    this.oxyWrap.innerHTML =
      '<span class="oxy-lbl">O2</span><div class="oxy-track">' +
      '<div class="oxy-fill"></div></div><span class="oxy-txt">100%</span>';
    this.oxyFill = this.oxyWrap.querySelector('.oxy-fill') as HTMLDivElement;
    this.oxyText = this.oxyWrap.querySelector('.oxy-txt') as HTMLSpanElement;
    document.body.appendChild(this.oxyWrap);

    // 2b. Compact Island Exploration Banner (top-left, shown when near or ashore an island)
    this.islandBannerEl = document.createElement('div');
    this.islandBannerEl.id = 'raft-island-banner';
    this.islandBannerEl.style.cssText =
      'position:fixed;left:calc(14px + env(safe-area-inset-left, 0px));top:calc(12px + env(safe-area-inset-top, 0px));' +
      'z-index:15;width:min(276px,46vw);padding:8px 10px;background:rgba(32,27,22,0.92);' +
      'border:2px solid #151210;border-radius:7px;box-shadow:0 3px 0 rgba(0,0,0,0.42);' +
      'color:#e6deca;font-size:11.5px;line-height:1.4;pointer-events:none;display:none;';
    document.body.appendChild(this.islandBannerEl);

    // 2c. Metal Detector 3-LED Signal HUD (shown only while holding metalDetector)
    this.detectorHudEl = document.createElement('div');
    this.detectorHudEl.id = 'raft-detector-hud';
    this.detectorHudEl.style.cssText =
      'position:fixed;left:50%;bottom:calc(216px + env(safe-area-inset-bottom, 0px));transform:translateX(-50%);z-index:26;' +
      'padding:5px 11px;background:rgba(24,29,26,0.94);border:2px solid #151210;border-radius:7px;' +
      'box-shadow:0 3px 0 rgba(0,0,0,0.42);display:none;align-items:center;gap:8px;' +
      'color:#e6deca;font-size:12px;font-weight:700;pointer-events:none;white-space:nowrap;';
    document.body.appendChild(this.detectorHudEl);

    // 3. Shared Paper-Cutout Modal for Notebook / Radar / Trading / Cooking / Engine / Build Drawer
    this.modalOverlay = document.createElement('div');
    this.modalOverlay.style.cssText =
      'position:fixed;inset:0;z-index:60;background:rgba(12,14,16,0.62);display:none;' +
      'align-items:center;justify-content:center;padding:18px;pointer-events:auto;';
    this.modalContent = document.createElement('div');
    this.modalContent.style.cssText =
      'width:min(820px,96vw);max-height:84vh;overflow:auto;background:#26211c;border:3px solid #151210;' +
      'border-radius:8px;padding:16px 18px;color:#e6deca;box-shadow:0 8px 0 rgba(0,0,0,0.45);';
    this.modalOverlay.appendChild(this.modalContent);
    this.modalOverlay.addEventListener('click', (e) => {
      if (e.target === this.modalOverlay) this.closeAll();
    });
    document.body.appendChild(this.modalOverlay);

    // 4. Victory Banner (continue sailing freely!)
    this.victoryBanner = document.createElement('div');
    this.victoryBanner.style.cssText =
      'position:fixed;top:96px;left:50%;transform:translateX(-50%);z-index:45;display:none;' +
      'padding:10px 18px;background:#3a4a34;border:3px solid #151210;border-radius:8px;color:#f0e2a8;' +
      'font-size:14px;font-weight:bold;box-shadow:0 4px 0 rgba(0,0,0,0.45);';
    document.body.appendChild(this.victoryBanner);

    // 6. Compact bottom-right 2D Mini-Radar HUD (only shown once receiver + antennas are active!)
    this.miniRadar = new RadarHudWidget(() => {
      this.receiverLocalOpen = true;
      this.notebookOpen = false;
      this.buildDrawerOpen = false;
      this.lastModalHash = '';
    });
  }

  isAnyOpen(snap: GameSnapshot | null, myId: string | null): boolean {
    if (this.notebookOpen || this.buildDrawerOpen || this.receiverLocalOpen) return true;
    const me = myId && snap ? snap.players.find((p) => p.id === myId) : undefined;
    return Boolean(me && me.openPanel !== 'none');
  }

  toggleNotebook(): void {
    this.notebookOpen = !this.notebookOpen;
    if (this.notebookOpen) {
      this.buildDrawerOpen = false;
      this.receiverLocalOpen = false;
    }
    this.lastModalHash = '';
  }

  toggleBuildDrawer(): void {
    this.buildDrawerOpen = !this.buildDrawerOpen;
    if (this.buildDrawerOpen) {
      this.notebookOpen = false;
      this.receiverLocalOpen = false;
    }
    this.lastModalHash = '';
  }

  closeAll(): void {
    this.notebookOpen = false;
    this.buildDrawerOpen = false;
    this.receiverLocalOpen = false;
    this.receiverCanvas = null;
    this.net.sendAction('closePanel');
    this.modalOverlay.style.display = 'none';
    this.lastModalHash = '';
  }

  /** Lightweight ~15fps canvas tick for the 2D radar sweep without touching DOM nodes. */
  tickRadar(snap: GameSnapshot | null): void {
    this.miniRadar.update(snap, false);
    if (!snap || !this.receiverCanvas || this.modalOverlay.style.display === 'none') {
      return;
    }
    const now = performance.now();
    if (now - this.lastReceiverDrawAt < 60) return;
    this.lastReceiverDrawAt = now;
    drawRadarScope(this.receiverCanvas, snap, now / 1000, { compact: false, showLabels: true });
  }

  setCloudSaveStatus(
    status: CloudSaveStatus,
    savedAt?: number | null,
    worldName?: string | null
  ): void {
    const t = formatClockHHMM(savedAt);
    const worldTip = worldName ? `世界「${worldName}」` : '当前世界';
    if (status === 'saving') {
      this.cloudSavePillEl.className = 'hud-cloud-save is-saving';
      this.cloudSavePillEl.textContent = '同步中…';
      this.cloudSavePillEl.title = `${worldTip} · 正在自动保存至服务端`;
    } else if (status === 'error') {
      this.cloudSavePillEl.className = 'hud-cloud-save is-error';
      this.cloudSavePillEl.textContent = '保存重试中';
      this.cloudSavePillEl.title = `${worldTip} · 上次自动保存失败，将稍后重试`;
    } else if (t) {
      this.cloudSavePillEl.className = 'hud-cloud-save is-saved';
      this.cloudSavePillEl.textContent = `已保存 ${t}`;
      this.cloudSavePillEl.title = `${worldTip} · 已于 ${t} 自动同步到服务端云存档`;
    } else {
      this.cloudSavePillEl.className = 'hud-cloud-save is-idle';
      this.cloudSavePillEl.textContent = '云同步';
      this.cloudSavePillEl.title = `${worldTip} · 服务端自动云存档已开启`;
    }
  }

  update(snap: GameSnapshot, myId: string | null): void {
    const me = myId ? snap.players.find((p) => p.id === myId) : undefined;

    // Telemetry strip (text-only update, zero button recreation!)
    this.stripEl.style.display = 'flex';
    const wName = WEATHER_CONFIG[snap.clock.weather].name;
    const windDeg = Math.round(((snap.nav.windAngle * 180) / Math.PI + 360) % 360);
    const speedTxt = snap.nav.anchored ? '已下锚' : `${snap.nav.raftSpeed.toFixed(1)}m/s`;
    const sh = `${snap.clock.day}|${snap.clock.phase}|${wName}|${windDeg}|${speedTxt}|${snap.difficulty}|${me?.floor ?? 0}`;
    if (sh !== this.lastStripHash) {
      this.lastStripHash = sh;
      this.stripInfoEl.textContent =
        `第${snap.clock.day}天 · ${wName} · 风${windDeg}° · ${speedTxt} · ${DIFFICULTY_CONFIGS[snap.difficulty].label} · ${(me?.floor ?? 0) === 1 ? '2F' : '1F'}`;
    }

    // Oxygen bar (dirty-checked DOM writes, SSOT thresholds)
    const showOxy = Boolean(me && (me.diving || me.oxygen < me.maxOxygen - 0.5));
    if (showOxy !== this.lastOxyVisible) {
      this.lastOxyVisible = showOxy;
      this.oxyWrap.style.display = showOxy ? 'flex' : 'none';
    }
    if (showOxy && me) {
      const report = evaluatePlayerStatus(me, snap.difficulty);
      const pct = Math.max(0, Math.min(100, Math.round(report.oxygenRatio * 100)));
      const sevKey = `${report.oxygenSeverity}|${report.isDrowning ? 1 : 0}`;
      if (pct !== this.lastOxyPct || sevKey !== this.lastOxySeverity) {
        this.lastOxyPct = pct;
        this.lastOxySeverity = sevKey;
        this.oxyFill.style.width = `${pct}%`;
        this.oxyWrap.classList.toggle('is-warn', report.oxygenSeverity === 'warn');
        this.oxyWrap.classList.toggle('is-critical', report.oxygenSeverity === 'critical');
        this.oxyWrap.classList.toggle('is-drowning', report.isDrowning);
        this.oxyWrap.title = report.tooltips.oxygen;
        this.oxyText.textContent = report.isDrowning ? '窒息' : `${pct}%`;
      }
    }

    // Island Exploration HUD Banner (when near or ashore an active island)
    this.updateIslandBanner(snap, me);

    // Metal Detector 3-LED Signal HUD (when holding metalDetector)
    this.updateMetalDetectorHud(me);

    // Victory banner
    const showVic = snap.story.victoryAchieved;
    if (showVic !== this.lastVictory) {
      this.lastVictory = showVic;
      this.victoryBanner.style.display = showVic ? 'block' : 'none';
      if (showVic) {
        this.victoryBanner.textContent = '已抵达乌托邦通关主线！你仍可在当前海域自由航行与建造！';
      }
    }

    // Modal rendering
    const panel = this.notebookOpen
      ? 'notebook'
      : this.buildDrawerOpen
        ? 'buildDrawer'
        : this.receiverLocalOpen
          ? 'receiver'
          : me?.openPanel ?? 'none';

    if (panel === 'none') {
      this.modalOverlay.style.display = 'none';
      this.receiverCanvas = null;
      return;
    }

    this.modalOverlay.style.display = 'flex';
    const invSig = me
      ? me.inventory.map((s) => (s ? `${s.itemId}:${s.qty}` : '')).join(',')
      : '';
    const blipSig =
      panel === 'receiver'
        ? snap.radarBlips.map((b) => `${b.id}:${Math.round(b.dist / 5)}:${b.bearingDeg}`).join(',')
        : String(snap.radarBlips.length);
    const mh =
      `${panel}|${snap.difficulty}|${snap.nav.receiverReady ? 1 : 0}|${snap.nav.antennaCount}|${snap.nav.targetFrequency}|${snap.nav.receiverError}|${blipSig}|` +
      `${snap.trading.tier}|${snap.trading.reputation}|${snap.story.completedIslands.length}|${snap.story.discoveredCodes.length}|` +
      `${snap.researched.length}|${snap.unlockedBlueprints.length}|` +
      `${this.buildGroupFilter}|${snap.nav.engineActiveCount}|${snap.nav.foundationCount}|` +
      `${me?.openStationKey ?? ''}|${me?.selectedPaint ?? ''}|${invSig}`;
    if (mh === this.lastModalHash) return;
    this.lastModalHash = mh;

    if (panel !== 'receiver') this.receiverCanvas = null;
    if (panel === 'notebook') this.renderNotebook(snap);
    else if (panel === 'buildDrawer' && me) this.renderBuildDrawer(snap, me);
    else if (panel === 'receiver') this.renderReceiver(snap);
    else if (panel === 'trading' && me) this.renderTrading(snap, me);
    else if (panel === 'cooking' && me) this.renderCooking(snap, me);
    else if (panel === 'engine') this.renderEngineControls(snap);
    else if (panel === 'sign' && me?.openStationKey) this.renderSignEditor(me.openStationKey);
  }

  private updateIslandBanner(snap: GameSnapshot, me: PlayerState | undefined): void {
    if (!me) {
      if (this.lastIslandBannerHash !== '') {
        this.lastIslandBannerHash = '';
        this.islandBannerEl.style.display = 'none';
      }
      return;
    }
    let activeIsl: IslandEntity | null = null;
    let bestD = Infinity;
    for (let i = 0; i < snap.islands.length; i++) {
      const isl = snap.islands[i];
      if ((isl.sinkProgress ?? 0) >= 0.92) continue;
      const { lx, lz } = oceanWorldToLocal(
        isl.wx,
        isl.wz,
        snap.nav.raftX,
        snap.nav.raftZ,
        snap.nav.raftHeading
      );
      const d = Math.hypot(lx - me.x, lz - me.z);
      if (d <= isl.radius + 14 && d < bestD) {
        bestD = d;
        activeIsl = isl;
      }
    }
    if (!activeIsl) {
      if (this.lastIslandBannerHash !== '') {
        this.lastIslandBannerHash = '';
        this.islandBannerEl.style.display = 'none';
      }
      return;
    }

    const exp = computeIslandExploration(activeIsl);
    let landTotal = 0;
    let landDone = 0;
    let reefTotal = 0;
    let reefDone = 0;
    let hasCave = false;
    let hasCampfire = false;
    let hasTreasure = false;
    for (let i = 0; i < activeIsl.nodes.length; i++) {
      const n = activeIsl.nodes[i];
      if (n.kind === 'campfire') {
        hasCampfire = true;
        continue;
      }
      if (n.kind === 'caveEntrance' && !n.harvested) hasCave = true;
      if (n.kind === 'treasure' && !n.harvested) hasTreasure = true;
      if (n.submerged) {
        reefTotal += 1;
        if (n.harvested) reefDone += 1;
      } else {
        landTotal += 1;
        if (n.harvested) landDone += 1;
      }
    }
    const sinkPct = activeIsl.sinking ? Math.round((activeIsl.sinkProgress ?? 0) * 100) : -1;
    const h = `${activeIsl.id}|${exp.harvested}/${exp.total}|${landDone}/${landTotal}|${reefDone}/${reefTotal}|${activeIsl.completed ? 1 : 0}|${activeIsl.puzzleProgress}|${sinkPct}|${hasCave ? 1 : 0}|${hasTreasure ? 1 : 0}`;
    if (h === this.lastIslandBannerHash) return;
    this.lastIslandBannerHash = h;

    const subtitle = activeIsl.storyId
      ? STORY_BY_ID[activeIsl.storyId].subtitle
      : BIOMES[activeIsl.biome].subtitle;
    const statusText =
      sinkPct >= 0
        ? `下沉中 ${sinkPct}%`
        : activeIsl.completed
          ? '探索完成'
          : activeIsl.storyId
            ? `机关 ${activeIsl.puzzleProgress}%`
            : `探索 ${exp.pct}%`;
    const statusBg =
      sinkPct >= 0 ? '#7a332b' : activeIsl.completed ? '#385432' : '#4a3d2a';
    const statusCol =
      sinkPct >= 0 ? '#ffc4ba' : activeIsl.completed ? '#b5eb9e' : '#f0cf7d';

    const tags: string[] = [];
    if (activeIsl.hasTradingPost) tags.push('贸易站');
    if (hasCave) tags.push('岩洞');
    if (hasCampfire) tags.push('篝火');
    if (hasTreasure) tags.push('宝藏');
    if (activeIsl.poiKind === 'shipwreck') tags.push('沉船');
    if (activeIsl.storyId) tags.push('主线');

    const pctVal = activeIsl.storyId ? activeIsl.puzzleProgress : exp.pct;
    const tagHtml = tags
      .map(
        (t) =>
          `<span style="padding:1px 5px;border-radius:3px;background:#3a3228;border:1px solid #151210;color:#dfd4bc;font-size:10px;">${t}</span>`
      )
      .join('');

    this.islandBannerEl.innerHTML =
      `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">` +
      `<span style="font-weight:700;font-size:13px;color:#f0cf7d;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${activeIsl.name}</span>` +
      `<span style="padding:1px 6px;border-radius:4px;background:${statusBg};color:${statusCol};font-size:10.5px;font-weight:700;border:1px solid #151210;flex-shrink:0;">${statusText}</span>` +
      `</div>` +
      `<div style="font-size:10.5px;color:#c2b69e;margin:2px 0 5px;">${subtitle}</div>` +
      `<div style="height:6px;background:#161310;border:1px solid #000;border-radius:3px;overflow:hidden;margin-bottom:5px;">` +
      `<div style="height:100%;width:${Math.max(0, Math.min(100, pctVal))}%;background:${activeIsl.completed ? '#8fd477' : '#d4ab4e'};"></div></div>` +
      `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">` +
      `<span style="font-size:10.5px;color:#cfc4ad;">陆地 ${landDone}/${landTotal}${reefTotal > 0 ? ` · 礁盘 ${reefDone}/${reefTotal}` : ''}</span>` +
      `<span style="display:inline-flex;gap:3px;flex-wrap:wrap;">${tagHtml}</span>` +
      `</div>`;
    this.islandBannerEl.style.display = 'block';
  }

  private updateMetalDetectorHud(me: PlayerState | undefined): void {
    const held = me ? me.inventory[me.selectedHotbar] : null;
    if (!me || held?.itemId !== 'metalDetector') {
      if (this.lastDetectorHash !== '') {
        this.lastDetectorHash = '';
        this.detectorHudEl.style.display = 'none';
      }
      return;
    }
    const sig = me.detectorSignal ?? 0;
    const level = sig >= 0.95 ? 3 : sig >= 0.6 ? 2 : sig >= 0.25 ? 1 : 0;
    const h = `det|${level}`;
    if (h === this.lastDetectorHash) return;
    this.lastDetectorHash = h;

    const led = (on: boolean, col: string) =>
      `<span style="display:inline-block;width:10px;height:10px;border-radius:2px;border:1.5px solid #151210;background:${on ? col : '#2b2a26'};box-shadow:${on ? `0 0 6px ${col}` : 'none'};"></span>`;
    const msg =
      level === 3
        ? '强信号！切铲子 [左键/E] 挖掘宝藏'
        : level === 2
          ? '信号增强 · 接近埋藏宝藏'
          : level === 1
            ? '微弱信号 · 继续搜寻地面'
            : '金属探测器 · 登岛搜寻宝藏';
    const textCol =
      level === 3 ? '#ff9e8a' : level === 2 ? '#f5da7d' : level === 1 ? '#9fe0a6' : '#c7c0ad';

    this.detectorHudEl.innerHTML =
      `<span style="display:inline-flex;gap:4px;align-items:center;">` +
      `${led(level >= 1, '#5cd67a')}${led(level >= 2, '#f0cb54')}${led(level >= 3, '#e85d4a')}` +
      `</span>` +
      `<span style="color:${textCol};">${msg}</span>`;
    this.detectorHudEl.style.display = 'flex';
  }

  private renderHeader(title: string): void {
    this.modalContent.innerHTML = '';
    const hdr = document.createElement('div');
    hdr.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;border-bottom:2px solid #151210;padding-bottom:8px;';
    const h = document.createElement('h3');
    h.textContent = title;
    h.style.cssText = 'margin:0;font-size:17px;color:#f0cf7d;';
    const close = document.createElement('button');
    close.textContent = '关闭 (Esc)';
    close.style.cssText = 'padding:4px 10px;background:#4a3b32;color:#e6deca;border:2px solid #151210;border-radius:4px;cursor:pointer;';
    close.onclick = () => this.closeAll();
    hdr.appendChild(h);
    hdr.appendChild(close);
    this.modalContent.appendChild(hdr);
  }

  private renderNotebook(snap: GameSnapshot): void {
    this.renderHeader('航海笔记本 · 8 章主线与角色档案');
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:10px;';
    for (const ch of STORY_CHAPTERS) {
      const discovered = snap.story.discoveredCodes.includes(ch.id);
      const done = snap.story.completedIslands.includes(ch.id);
      const card = document.createElement('div');
      card.style.cssText =
        `padding:10px;border:2px solid #151210;border-radius:6px;` +
        `background:${done ? '#2e3d2b' : discovered ? '#332d26' : '#211d1a'};opacity:${discovered || done ? 1 : 0.6};`;
      card.innerHTML =
        `<div style="display:flex;justify-content:space-between;font-weight:bold;color:${done ? '#a3d17d' : '#e6d39c'};">` +
        `<span>${ch.subtitle}</span><span>${done ? '已通关' : discovered ? `频率 ${ch.code}` : '????'}</span></div>` +
        `<div style="font-size:14px;margin:4px 0;">${ch.name}</div>` +
        `<div style="font-size:11px;color:#c2b69e;">${discovered ? ch.puzzleHint : '推进前一章解锁频率'}</div>` +
        (done ? `<div style="font-size:11px;color:#d6cfa8;margin-top:6px;">${ch.noteText}</div>` : '');
      grid.appendChild(card);
    }
    this.modalContent.appendChild(grid);

    const chars = document.createElement('div');
    chars.style.cssText = 'margin-top:12px;padding-top:10px;border-top:1px solid #403830;font-size:12px;';
    chars.textContent =
      '已解锁角色: ' +
      snap.story.unlockedChars.map((i) => CHARACTER_NAMES[i] ?? `#${i}`).join(' · ');
    this.modalContent.appendChild(chars);
  }

  private renderCostLine(cost: ResourceCost, me: PlayerState, isCreative: boolean): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;';
    if (isCreative) {
      const chip = document.createElement('span');
      chip.textContent = '创意免费';
      chip.style.cssText = 'font-size:10px;padding:1px 5px;border-radius:3px;background:#3a5236;color:#b8e6a8;';
      wrap.appendChild(chip);
      return wrap;
    }
    for (const [id, need] of Object.entries(cost) as Array<[ItemId, number]>) {
      if (!need) continue;
      const have = countItemInSlots(me.inventory, id);
      const ok = have >= need;
      const chip = document.createElement('span');
      chip.textContent = `${ITEMS[id].shortName} ${have}/${need}`;
      chip.style.cssText =
        `font-size:10px;padding:1px 5px;border-radius:3px;border:1px solid #151210;` +
        (ok ? 'background:#344a31;color:#b8e6a8;' : 'background:#5e2924;color:#f5b8b0;');
      wrap.appendChild(chip);
    }
    return wrap;
  }

  private renderBuildDrawer(snap: GameSnapshot, me: PlayerState): void {
    const isCreative = snap.difficulty === 'creative';
    this.renderHeader(`全设施建造图鉴 (${isCreative ? '创意模式 · 全解锁免费' : '按随身材料校验'})`);
    const tabs = document.createElement('div');
    tabs.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;';
    const groups: Array<[typeof this.buildGroupFilter, string]> = [
      ['all', '全部'],
      ['survival', '生存基础'],
      ['nav', '航海动力'],
      ['build', '二层与建筑'],
      ['farm', '农耕与养蜂'],
      ['power', '管网与电力'],
      ['story', '雷达主线'],
    ];
    for (const [gid, gname] of groups) {
      const b = document.createElement('button');
      b.textContent = gname;
      b.style.cssText =
        `padding:3px 10px;border:2px solid #151210;border-radius:4px;cursor:pointer;font-size:12px;` +
        (this.buildGroupFilter === gid ? 'background:#c49a4c;color:#151210;font-weight:bold;' : 'background:#3b342d;color:#e6deca;');
      b.onclick = () => {
        this.buildGroupFilter = gid;
        this.lastModalHash = '';
        this.renderBuildDrawer(snap, me);
      };
      tabs.appendChild(b);
    }
    this.modalContent.appendChild(tabs);

    // Paint color bar when user wants to paint tiles
    if (this.buildGroupFilter === 'all' || this.buildGroupFilter === 'build') {
      const paintRow = document.createElement('div');
      paintRow.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:10px;padding:6px 8px;background:#1f1b17;border:1.5px solid #151210;border-radius:6px;';
      const pl = document.createElement('span');
      pl.textContent = '粉刷颜料:';
      pl.style.cssText = 'font-size:11px;color:#c2b69e;';
      paintRow.appendChild(pl);
      for (const pid of PAINT_ITEMS) {
        const cnt = countItemInSlots(me.inventory, pid);
        const pb = document.createElement('button');
        const active = me.selectedPaint === pid;
        pb.style.cssText =
          `display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border:2px solid ${active ? '#f0cf7d' : '#151210'};border-radius:4px;background:#332d26;color:#e6deca;cursor:pointer;font-size:11px;opacity:${isCreative || cnt > 0 ? 1 : 0.5};`;
        pb.appendChild(cloneItemIcon(pid, 16));
        const sp = document.createElement('span');
        sp.textContent = `${ITEMS[pid].shortName}${isCreative ? '' : `(${cnt})`}`;
        pb.appendChild(sp);
        pb.onclick = () => {
          this.net.sendAction('setPaint', { paintItem: pid });
          this.cb.onPickBuildMode('paint');
          this.closeAll();
        };
        paintRow.appendChild(pb);
      }
      this.modalContent.appendChild(paintRow);
    }

    const specialModes: Array<['tile' | 'triangleTile' | 'armor' | 'elevatedTile', string, string, ResourceCost | null]> = [
      ['tile', '方形地基', '1F 主甲板扩展', COSTS.tile],
      ['triangleTile', '三角地基', '1F 自由斜边扩展（R 旋转朝向）', COSTS.triangleTile],
      ['armor', '防鲨加固镶边', '使外圈地基免疫鲨鱼啃咬', COSTS.armor],
      ['elevatedTile', '2F 二层楼板', '需正下方 1F 立柱/墙体/楼梯支撑，不可悬空', COSTS.elevatedTile],
    ];

    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(225px,1fr));gap:8px;';
    if (this.buildGroupFilter === 'all' || this.buildGroupFilter === 'build') {
      for (const [mode, label, desc, cost] of specialModes) {
        const deficits = !isCreative && cost ? computeCostDeficits(me.inventory, cost) : [];
        const canBuild = deficits.length === 0;
        const card = document.createElement('button');
        card.style.cssText =
          `display:flex;align-items:flex-start;gap:8px;text-align:left;padding:8px;background:${canBuild ? '#3a352c' : '#2b2520'};border:2px solid #151210;border-radius:6px;color:#e6deca;cursor:pointer;opacity:${canBuild ? 1 : 0.72};`;
        card.appendChild(cloneUiIcon(mode));
        const info = document.createElement('div');
        info.style.flex = '1';
        info.innerHTML = `<div style="font-weight:bold;color:#f0cf7d;">${label}</div><div style="font-size:11px;color:#c2b69e;">${desc}${canBuild ? '' : ' · <span style="color:#7cd8ff;">可先放蓝图</span>'}</div>`;
        if (cost) info.appendChild(this.renderCostLine(cost, me, isCreative));
        card.appendChild(info);
        card.onclick = () => {
          if (!canBuild) {
            this.cb.onToast?.(`材料不足 · 已进入「${label}」蓝图规划模式（${keybindings.getLabel('rotateBuild')} 旋转，靠近按 ${keybindings.getLabel('interact')} 补料）`, 'info');
          }
          this.cb.onPickBuildMode(mode);
          this.closeAll();
        };
        grid.appendChild(card);
      }
    }

    for (const [stKey, meta] of Object.entries(STATION_META) as Array<[StationKind, typeof STATION_META[StationKind]]>) {
      if (this.buildGroupFilter !== 'all' && meta.group !== this.buildGroupFilter) continue;
      const unlocked =
        isCreative || isBlueprintUnlocked(meta.blueprint, snap.researched, snap.unlockedBlueprints);
      const cost = COSTS[stKey];
      const deficits = !isCreative && unlocked ? computeCostDeficits(me.inventory, cost) : [];
      const card = document.createElement('button');
      card.style.cssText =
        `display:flex;align-items:flex-start;gap:8px;text-align:left;padding:8px;border:2px solid #151210;border-radius:6px;color:#e6deca;` +
        `background:${!unlocked ? '#211d1a' : deficits.length === 0 ? '#322c25' : '#2b2320'};` +
        `opacity:${!unlocked ? 0.56 : 1};cursor:${unlocked ? 'pointer' : 'not-allowed'};`;
      card.appendChild(getStationThumb(stKey));
      const info = document.createElement('div');
      info.style.flex = '1';
      info.innerHTML =
        `<div style="font-weight:bold;font-size:13px;color:${unlocked ? '#f0e2be' : '#9c9284'};">${unlocked ? '' : '未解锁 '}${meta.name}${meta.floorReq === 1 ? ' <span style="font-size:10px;color:#8bc4d4;">[2F]</span>' : ''}${unlocked && deficits.length > 0 ? ' <span style="font-size:10px;color:#7cd8ff;">[可放蓝图]</span>' : ''}</div>` +
        `<div style="font-size:10px;color:#bfb49c;">${meta.desc}</div>`;
      if (unlocked) {
        info.appendChild(this.renderCostLine(cost, me, isCreative));
      } else if (meta.blueprint) {
        const lockNote = document.createElement('div');
        lockNote.style.cssText = 'margin-top:4px;font-size:10px;color:#e08e79;';
        lockNote.textContent = `解锁途径: ${describeBlueprintUnlockSource(meta.blueprint)}`;
        info.appendChild(lockNote);
      }
      card.appendChild(info);
      card.onclick = () => {
        if (!unlocked) {
          this.cb.onToast?.(
            `${meta.name} 未解锁 · ${meta.blueprint ? describeBlueprintUnlockSource(meta.blueprint) : ''}`,
            'error'
          );
          return;
        }
        if (deficits.length > 0) {
          this.cb.onToast?.(`材料不足 · 已进入「${meta.name}」蓝图规划模式（${keybindings.getLabel('rotateBuild')} 旋转，靠近按 ${keybindings.getLabel('interact')} 补料）`, 'info');
        }
        this.cb.onPickBuildMode(stKey);
        this.closeAll();
      };
      grid.appendChild(card);
    }
    this.modalContent.appendChild(grid);
  }

  private formatRelativeSector(bearingDeg: number): string {
    const b = ((bearingDeg % 360) + 360) % 360;
    if (b >= 337.5 || b < 22.5) return '正前';
    if (b < 67.5) return '右前';
    if (b < 112.5) return '正右';
    if (b < 157.5) return '右后';
    if (b < 202.5) return '正后';
    if (b < 247.5) return '左后';
    if (b < 292.5) return '正左';
    return '左前';
  }

  private renderReceiver(snap: GameSnapshot): void {
    this.renderHeader('雷达接收器 · 航向扫描圆盘 & 频率调谐');

    const layout = document.createElement('div');
    layout.style.cssText = 'display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start;';

    // Left Column: Classic Raft 2D Circular Scanning Radar Scope
    const leftCol = document.createElement('div');
    leftCol.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:8px;flex:0 0 auto;';

    const canvas = document.createElement('canvas');
    canvas.width = 248;
    canvas.height = 248;
    canvas.style.cssText = 'width:248px;height:248px;border-radius:50%;background:#0a1612;box-shadow:0 4px 0 rgba(0,0,0,0.45);';
    this.receiverCanvas = canvas;
    drawRadarScope(canvas, snap, performance.now() / 1000, { compact: false, showLabels: true });

    const legend = document.createElement('div');
    legend.style.cssText = 'display:flex;gap:10px;font-size:11px;color:#c2b69e;';
    legend.innerHTML =
      '<span style="color:#5cd0ff;">主线目标</span>' +
      '<span style="color:#74f08e;">资源岛</span>' +
      '<span style="color:#f2e8cf;">船头朝向</span>';

    leftCol.append(canvas, legend);

    // Right Column: Hardware Status, 4-Digit Dial, Discovered Codes & Blip Telemetry
    const rightCol = document.createElement('div');
    rightCol.style.cssText = 'flex:1;min-width:260px;display:flex;flex-direction:column;gap:10px;';

    const status = document.createElement('div');
    status.style.cssText =
      `padding:7px 10px;border:2px solid #151210;border-radius:5px;font-size:12px;font-weight:bold;` +
      (snap.nav.receiverReady
        ? 'background:#1e382b;color:#8ef0b0;'
        : 'background:#3d241e;color:#f0a38b;');
    status.textContent = snap.nav.receiverReady
      ? `雷达系统在线 · 2F 天线 ${snap.nav.antennaCount}/3 · 扫描半径 320m`
      : `警告：${snap.nav.receiverError}（需 1 台通电接收器 + 2F 架设 ≥3 根间距 ≥4 格天线）`;
    rightCol.appendChild(status);

    // 4-Digit Frequency Dial (steppers + direct input)
    const freqDigits = snap.nav.targetFrequency.padStart(4, '0').slice(0, 4).split('').map((c) => Number(c) || 0);
    const dialWrap = document.createElement('div');
    dialWrap.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';
    const dialGrid = document.createElement('div');
    dialGrid.style.cssText = 'display:flex;gap:4px;';
    const sendCode = (digits: number[]) => {
      const code = digits.map((d) => ((d % 10) + 10) % 10).join('');
      this.net.sendAction('setReceiverCode', { code });
    };
    for (let i = 0; i < 4; i++) {
      const col = document.createElement('div');
      col.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:2px;';
      const up = document.createElement('button');
      up.textContent = '上';
      up.style.cssText = 'width:28px;height:18px;font-size:9px;background:#3a332b;color:#e6deca;border:1.5px solid #151210;border-radius:3px;cursor:pointer;';
      up.onclick = () => {
        const next = [...freqDigits];
        next[i] = (next[i] + 1) % 10;
        sendCode(next);
      };
      const val = document.createElement('div');
      val.textContent = String(freqDigits[i]);
      val.style.cssText = 'width:28px;height:28px;display:flex;align-items:center;justify-content:center;font-family:monospace;font-size:17px;font-weight:bold;background:#12241d;color:#7fe0a3;border:2px solid #151210;border-radius:4px;';
      const dn = document.createElement('button');
      dn.textContent = '下';
      dn.style.cssText = 'width:28px;height:18px;font-size:9px;background:#3a332b;color:#e6deca;border:1.5px solid #151210;border-radius:3px;cursor:pointer;';
      dn.onclick = () => {
        const next = [...freqDigits];
        next[i] = (next[i] + 9) % 10;
        sendCode(next);
      };
      col.append(up, val, dn);
      dialGrid.appendChild(col);
    }

    const inp = document.createElement('input');
    inp.value = snap.nav.targetFrequency;
    inp.maxLength = 4;
    inp.placeholder = '4位频率';
    inp.style.cssText = 'width:76px;padding:6px 8px;font-size:15px;font-family:monospace;background:#172621;color:#7fe0a3;border:2px solid #151210;border-radius:4px;';
    const btn = document.createElement('button');
    btn.textContent = '调谐锁定';
    btn.style.cssText = 'padding:6px 12px;background:#4e7866;color:#e6deca;border:2px solid #151210;border-radius:4px;cursor:pointer;font-weight:bold;';
    btn.onclick = () => this.net.sendAction('setReceiverCode', { code: inp.value });
    dialWrap.append(dialGrid, inp, btn);
    rightCol.appendChild(dialWrap);

    // Quick-tune discovered story frequencies
    const discoveredChapters = STORY_CHAPTERS.filter((ch) =>
      snap.story.discoveredCodes.includes(ch.id)
    );
    if (discoveredChapters.length > 0) {
      const presetWrap = document.createElement('div');
      presetWrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;align-items:center;';
      const pLbl = document.createElement('span');
      pLbl.textContent = '已知坐标:';
      pLbl.style.cssText = 'font-size:11px;color:#c2b69e;';
      presetWrap.appendChild(pLbl);
      for (const ch of discoveredChapters) {
        const active = snap.nav.targetFrequency === ch.code;
        const done = snap.story.completedIslands.includes(ch.id);
        const cb = document.createElement('button');
        cb.textContent = `${done ? '[完成]' : '[待办]'} ${ch.name} [${ch.code}]`;
        cb.style.cssText =
          `padding:3px 7px;font-size:11px;border:1.5px solid ${active ? '#5cd0ff' : '#151210'};border-radius:4px;cursor:pointer;` +
          (active ? 'background:#1e3f52;color:#bceeff;font-weight:bold;' : 'background:#332d26;color:#e6deca;');
        cb.onclick = () => this.net.sendAction('setReceiverCode', { code: ch.code });
        presetWrap.appendChild(cb);
      }
      rightCol.appendChild(presetWrap);
    }

    // Signal telemetry list
    const list = document.createElement('div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:5px;max-height:175px;overflow-y:auto;';
    if (!snap.nav.receiverReady) {
      const note = document.createElement('div');
      note.style.cssText = 'font-size:12px;color:#c2b69e;line-height:1.5;';
      note.textContent = '未建好接收器与 2F 天线阵列前无法获取海域信标。请装入电池并在二层甲板架设 3 根间隔 ≥4 格的天线。';
      list.appendChild(note);
    } else if (snap.radarBlips.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = 'font-size:12px;color:#9eb8a8;';
      empty.textContent = '当前 320m 扫描范围内暂无信号，请继续顺风或启动引擎航行。';
      list.appendChild(empty);
    } else {
      const sorted = [...snap.radarBlips].sort((a, b) => (a.isTarget ? -1 : b.isTarget ? 1 : a.dist - b.dist));
      for (const b of sorted) {
        const it = document.createElement('div');
        it.style.cssText =
          `padding:6px 9px;border:2px solid #151210;border-radius:5px;background:${b.isTarget ? '#1c3a4c' : '#243028'};` +
          `display:flex;justify-content:space-between;align-items:center;font-size:12px;`;
        const dot = b.isTarget ? '[目标]' : b.isStory ? '[主线]' : '[资源]';
        const sector = this.formatRelativeSector(b.bearingDeg);
        it.innerHTML =
          `<span>${dot} <b>${b.name}</b> ${b.code ? `[${b.code}]` : ''}</span>` +
          `<span style="font-family:monospace;color:${b.isTarget ? '#bceeff' : '#9be0a8'};">${b.dist}m · ${sector} ${b.bearingDeg}°</span>`;
        list.appendChild(it);
      }
    }
    rightCol.appendChild(list);

    layout.append(leftCol, rightCol);
    this.modalContent.appendChild(layout);
  }

  private renderTrading(snap: GameSnapshot, me: PlayerState): void {
    this.renderHeader(`贸易站 · 声望 Tier ${snap.trading.tier} (经验 ${snap.trading.reputation})`);
    const coins = countItemInSlots(me.inventory, 'tradeCoin');
    const trash = countItemInSlots(me.inventory, 'trashCube');
    const wallet = document.createElement('div');
    wallet.style.cssText = 'margin-bottom:10px;font-size:13px;color:#f0cf7d;';
    wallet.textContent = `当前持有：贸易币 ${coins} · 垃圾方块 ${trash}`;
    this.modalContent.appendChild(wallet);

    const sellWrap = document.createElement('div');
    sellWrap.style.cssText = 'margin-bottom:12px;';
    sellWrap.innerHTML = '<div style="font-weight:bold;margin-bottom:6px;">出售稀有鱼 / 珍珠提升声望</div>';
    const sellRow = document.createElement('div');
    sellRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
    const sellables: ItemId[] = ['pearl', 'rawPomfret', 'rawTilapia', 'rawMackerel', 'rawSalmon', 'rawCatfish', 'rareFishT1', 'rareFishT2', 'rareFishT3'];
    for (const sid of sellables) {
      const cnt = countItemInSlots(me.inventory, sid);
      const b = document.createElement('button');
      b.disabled = cnt <= 0;
      b.style.cssText = `display:inline-flex;align-items:center;gap:5px;padding:4px 8px;border:2px solid #151210;border-radius:4px;background:#403a32;color:#e6deca;cursor:pointer;font-size:12px;opacity:${cnt > 0 ? 1 : 0.48};`;
      b.appendChild(cloneItemIcon(sid, 18));
      const sp = document.createElement('span');
      sp.textContent = `${ITEMS[sid].name}(${cnt}) +${ITEMS[sid].sellCoins ?? 0}币`;
      b.appendChild(sp);
      b.onclick = () => this.net.sendAction('tradeSell', { tradeItemId: sid, tradeQty: 1 });
      sellRow.appendChild(b);
    }
    sellWrap.appendChild(sellRow);
    this.modalContent.appendChild(sellWrap);

    const buyGrid = document.createElement('div');
    buyGrid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:8px;';
    for (const item of TRADING_BUY_CATALOG) {
      const locked = snap.trading.tier < item.tier;
      const b = document.createElement('button');
      b.disabled = locked;
      b.style.cssText =
        `display:flex;align-items:center;gap:8px;text-align:left;padding:8px;border:2px solid #151210;border-radius:5px;cursor:pointer;` +
        `background:${locked ? '#24201c' : '#353129'};color:#e6deca;opacity:${locked ? 0.55 : 1};`;
      b.appendChild(cloneItemIcon(item.itemId, 26));
      const txt = document.createElement('div');
      txt.innerHTML =
        `<div style="font-weight:bold;">${ITEMS[item.itemId].name} ×${item.qty}</div>` +
        `<div style="font-size:11px;color:#d4ab4e;">${item.coinCost}币 + ${item.trashCost}垃圾方块 · Tier ${item.tier}</div>`;
      b.appendChild(txt);
      b.onclick = () => this.net.sendAction('tradeBuy', { tradeItemId: item.itemId });
      buyGrid.appendChild(b);
    }
    this.modalContent.appendChild(buyGrid);
  }

  private renderCooking(snap: GameSnapshot, me: PlayerState): void {
    const openedTile = me.openStationKey
      ? snap.tiles.find(
          (t) =>
            (t.floor === 0 ? `${t.gx},${t.gz}` : `${t.gx},${t.gz}@${t.floor}`) === me.openStationKey
        )
      : undefined;
    const stationKind: 'cookingPot' | 'juicer' =
      openedTile?.station === 'juicer' ? 'juicer' : 'cookingPot';
    const isJuicer = stationKind === 'juicer';
    this.renderHeader(
      isJuicer ? '榨汁机 · 黄金水分特饮' : '烹饪锅 · 黄金饱食料理'
    );
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:8px;';
    for (const rec of COOKING_RECIPES) {
      if (rec.station !== stationKind) continue;
      const b = document.createElement('button');
      b.style.cssText =
        'display:flex;align-items:center;gap:8px;text-align:left;padding:8px;border:2px solid #151210;border-radius:6px;background:#362f26;color:#e6deca;cursor:pointer;';
      b.appendChild(cloneItemIcon(rec.output, 28));
      const ingTxt = rec.ingredients.map((id) => ITEMS[id].name).join(' + ');
      const txt = document.createElement('div');
      txt.innerHTML =
        `<div style="font-weight:bold;color:#f0cf6e;">${rec.name}</div>` +
        `<div style="font-size:11px;color:#c2b69e;">${ingTxt}${rec.needsBowl ? ' + 陶碗' : ''}</div>`;
      b.appendChild(txt);
      b.onclick = () => {
        if (me.openStationKey) {
          this.net.sendAction('selectCookingRecipe', {
            stationKey: me.openStationKey,
            recipeId: rec.id as CookingRecipeId,
          });
        }
      };
      grid.appendChild(b);
    }
    this.modalContent.appendChild(grid);
  }

  private renderEngineControls(snap: GameSnapshot): void {
    this.renderHeader('引擎控制器 · 承重与航向管理');
    const cap = Math.max(1, snap.nav.engineActiveCount) * 100;
    const p = document.createElement('div');
    p.style.cssText = 'margin-bottom:12px;font-size:13px;';
    p.innerHTML =
      `引擎数量: <b>${snap.nav.engineCount}</b> (运行中 ${snap.nav.engineActiveCount})<br>` +
      `地基承重: <b>${snap.nav.foundationCount} / ${cap}</b> ${snap.nav.engineOverloaded ? '<span style="color:#e06c5c;">(过载减速!)</span>' : '<span style="color:#a3d17d;">(满载顺畅)</span>'}`;
    this.modalContent.appendChild(p);

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px;';
    const mk = (label: string, fn: () => void, bg = '#403830') => {
      const b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = `padding:7px 14px;border:2px solid #151210;border-radius:5px;background:${bg};color:#e6deca;cursor:pointer;`;
      b.onclick = fn;
      return b;
    };
    row.append(
      mk('正转前进', () => this.net.sendAction('setEngineState', { engineOn: true, engineDir: 1 }), '#4c6e46'),
      mk('反转倒车', () => this.net.sendAction('setEngineState', { engineOn: true, engineDir: -1 }), '#6e5838'),
      mk('全部关闭', () => this.net.sendAction('setEngineState', { engineOn: false, engineDir: 0 }), '#6e3d38')
    );
    this.modalContent.appendChild(row);
  }

  private renderSignEditor(stationKey: string): void {
    const isAnimal = stationKey.startsWith('animal:');
    this.renderHeader(isAnimal ? '使用名牌 · 为牲畜命名' : '木牌文字编辑');
    const inp = document.createElement('input');
    inp.maxLength = isAnimal ? 12 : 18;
    inp.placeholder = isAnimal ? '输入牲畜名字 (最多12字)' : '输入木牌标记 (最多18字)';
    inp.style.cssText = 'width:100%;padding:8px;margin-bottom:10px;background:#1a1714;color:#e6deca;border:2px solid #151210;border-radius:4px;';
    const btn = document.createElement('button');
    btn.textContent = isAnimal ? '确认命名' : '保存文字';
    btn.style.cssText = 'padding:6px 14px;background:#4c6e46;color:#e6deca;border:2px solid #151210;border-radius:4px;cursor:pointer;';
    btn.onclick = () => {
      this.net.sendAction('setSignText', { stationKey, text: inp.value });
      this.closeAll();
    };
    this.modalContent.append(inp, btn);
  }

  getEquipmentSummary(me: PlayerState): string {
    return (Object.keys(EQUIP_LABELS) as EquipSlot[])
      .map((slot) => `${EQUIP_LABELS[slot]}:${me.equipment[slot] ? ITEMS[me.equipment[slot]!.itemId].name : '空'}`)
      .join(' · ');
  }

  hideAll(): void {
    this.notebookOpen = false;
    this.buildDrawerOpen = false;
    this.receiverLocalOpen = false;
    this.receiverCanvas = null;
    this.stripEl.style.display = 'none';
    this.oxyWrap.style.display = 'none';
    this.modalOverlay.style.display = 'none';
    this.victoryBanner.style.display = 'none';
    this.miniRadar.update(null, true);
    this.lastOxyVisible = false;
    this.lastVictory = false;
    this.lastModalHash = '';
  }

  dispose(): void {
    this.miniRadar.dispose();
    this.stripEl.remove();
    this.oxyWrap.remove();
    this.modalOverlay.remove();
    this.victoryBanner.remove();
  }
}
