import { BLUEPRINT_REQUIREMENTS, RESEARCH_ITEMS } from '../../shared/gameConfig';
import type { BlueprintId, DebugCommand, GameSnapshot } from '../../shared/types';
import type { PerfStats } from '../render';
import type { NetTelemetryReport } from '../telemetry';

export interface DebugPanelCallbacks {
  onSendDebug: (cmd: DebugCommand) => void;
  onToggleLowSpec: (enabled: boolean) => void;
  isLowSpec: () => boolean;
  onToggleTelemetry?: (enabled: boolean) => void;
  isTelemetryEnabled?: () => boolean;
  /** Server/room-side OP permission (separate from local UI debug overlays). */
  isServerOp?: () => boolean;
  isHost?: () => boolean;
  isGridOverlayEnabled?: () => boolean;
  onToggleGridOverlay?: (enabled: boolean) => void;
  isCollisionOverlayEnabled?: () => boolean;
  onToggleCollisionOverlay?: (enabled: boolean) => void;
  isRttOverlayEnabled?: () => boolean;
  onToggleRttOverlay?: (enabled: boolean) => void;
  isSharkOverlayEnabled?: () => boolean;
  onToggleSharkOverlay?: (enabled: boolean) => void;
  isPlayerLabelsForced?: () => boolean;
  onTogglePlayerLabelsForced?: (enabled: boolean) => void;
}

const SHARK_PHASE_LABELS: Record<GameSnapshot['shark']['phase'], string> = {
  patrol: '巡游 PATROL',
  approach: '靠近 APPROACH',
  telegraph: '前摇 TELEGRAPH',
  bite: '啃咬 BITE',
  retreat: '撤离 RETREAT',
  cooldown: '冷却 COOLDOWN',
  bait: '诱饵 BAIT',
  dead: '死亡 DEAD',
};

/**
 * Collapsible built-in Debug Modifier Panel.
 * Hidden by default in production; enabled only in DEV, with ?debug=1, or when server allows debug tools.
 */
export class DebugModifierPanel {
  private cb: DebugPanelCallbacks;
  private wrap: HTMLDivElement;
  private toggleBtn: HTMLButtonElement;
  private body: HTMLDivElement;
  private distInput!: HTMLInputElement;
  private distValEl!: HTMLSpanElement;
  private islandSelect!: HTMLSelectElement;
  private autoAnchorChk!: HTMLInputElement;
  private resetSharkChk!: HTMLInputElement;
  private godBtn!: HTMLButtonElement;
  private lockBtn!: HTMLButtonElement;
  private freeBuildBtn!: HTMLButtonElement;
  private unlockAllBtn!: HTMLButtonElement;
  private lowSpecBtn!: HTMLButtonElement;
  private telemetryBtn!: HTMLButtonElement;
  private anchorBtn!: HTMLButtonElement;
  private timeBtn!: HTMLButtonElement;
  private weatherBtn!: HTMLButtonElement;
  private windBtn!: HTMLButtonElement;
  private forceSaveBtn!: HTMLButtonElement;
  private spawnSharkBtn!: HTMLButtonElement;
  private clearSharksBtn!: HTMLButtonElement;
  private sharkNoRaftBtn!: HTMLButtonElement;
  private sharkNoPlayerBtn!: HTMLButtonElement;
  private sharkFrozenBtn!: HTMLButtonElement;
  private sharkStatusEl!: HTMLDivElement;
  private gridBtn!: HTMLButtonElement;
  private collisionBtn!: HTMLButtonElement;
  private rttBtn!: HTMLButtonElement;
  private sharkOverlayBtn!: HTMLButtonElement;
  private playerLabelsBtn!: HTMLButtonElement;
  private permissionEl!: HTMLDivElement;
  private metricsEl!: HTMLDivElement;

  private enabled = false;
  private expanded = false;
  private lastMetricsAt = 0;

  constructor(cb: DebugPanelCallbacks) {
    this.cb = cb;

    this.wrap = document.createElement('div');
    this.wrap.id = 'raft-debug-panel';
    this.wrap.className = 'debug-panel-wrap hidden';

    this.toggleBtn = document.createElement('button');
    this.toggleBtn.type = 'button';
    this.toggleBtn.className = 'ink-btn debug-toggle-btn';
    this.toggleBtn.textContent = '调试菜单 v';
    this.toggleBtn.setAttribute('aria-label', '开发者调试菜单');
    this.toggleBtn.addEventListener('click', () => {
      this.setExpanded(!this.expanded);
    });

    this.body = document.createElement('div');
    this.body.className = 'ink-box debug-panel-body custom-scrollbar hidden';
    this.buildBody();

    this.wrap.append(this.toggleBtn, this.body);
    document.body.appendChild(this.wrap);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.wrap.classList.toggle('hidden', !enabled);
    if (!enabled) {
      this.setExpanded(false);
    }
  }

  setExpanded(expanded: boolean): void {
    this.expanded = expanded;
    this.body.classList.toggle('hidden', !expanded);
    this.toggleBtn.textContent = expanded ? '调试菜单 ^' : '调试菜单 v';
  }

  /** Toggle the developer menu (/op). Returns true when the menu is now expanded. */
  toggleMenu(): boolean {
    if (!this.enabled) {
      this.setEnabled(true);
      this.setExpanded(true);
      return true;
    }
    this.setExpanded(!this.expanded);
    return this.expanded;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  isExpanded(): boolean {
    return this.expanded;
  }

  private buildBody(): void {
    // Section 0: Permission boundary (local UI overlays vs server/room OP validation)
    const secPerm = document.createElement('div');
    secPerm.className = 'dbg-section';
    const hPerm = document.createElement('div');
    hPerm.className = 'dbg-title';
    hPerm.textContent = '权限边界';
    this.permissionEl = document.createElement('div');
    this.permissionEl.className = 'dbg-perm';
    this.permissionEl.textContent = '本地 UI 调试：独立开关 · 服务端 OP：未知';
    secPerm.append(hPerm, this.permissionEl);

    // Section 1: One-click warp near island
    const sec1 = document.createElement('div');
    sec1.className = 'dbg-section';
    const h1 = document.createElement('div');
    h1.className = 'dbg-title';
    h1.textContent = '一键跳至临近岛屿';

    const rowDist = document.createElement('div');
    rowDist.className = 'dbg-row';
    const distLbl = document.createElement('span');
    distLbl.textContent = '前方距离:';
    this.distInput = document.createElement('input');
    this.distInput.type = 'range';
    this.distInput.min = '18';
    this.distInput.max = '65';
    this.distInput.value = '35';
    this.distInput.style.flex = '1';
    this.distValEl = document.createElement('span');
    this.distValEl.className = 'dbg-mono';
    this.distValEl.textContent = '35m';
    this.distInput.addEventListener('input', () => {
      this.distValEl.textContent = `${this.distInput.value}m`;
    });
    rowDist.append(distLbl, this.distInput, this.distValEl);

    const rowType = document.createElement('div');
    rowType.className = 'dbg-row';
    const typeLbl = document.createElement('span');
    typeLbl.textContent = '目标岛屿:';
    this.islandSelect = document.createElement('select');
    this.islandSelect.className = 'dbg-select';
    const opts: Array<[NonNullable<DebugCommand['islandType']>, string]> = [
      ['tropicalLarge', '前方生成热带大岛'],
      ['nearest', '对齐最近已有岛屿'],
      ['abandonedRaft', '前方生成废弃木筏'],
      ['story', '对齐下一座主线岛'],
    ];
    for (const [val, txt] of opts) {
      const o = document.createElement('option');
      o.value = val;
      o.textContent = txt;
      this.islandSelect.appendChild(o);
    }
    rowType.append(typeLbl, this.islandSelect);

    const rowOpts = document.createElement('div');
    rowOpts.className = 'dbg-row dbg-checks';
    const mkChk = (label: string, checked: boolean) => {
      const lb = document.createElement('label');
      lb.className = 'dbg-check';
      const inp = document.createElement('input');
      inp.type = 'checkbox';
      inp.checked = checked;
      lb.append(inp, document.createTextNode(label));
      return { lb, inp };
    };
    const c1 = mkChk('跳后抛锚', false);
    const c2 = mkChk('重置鲨鱼冷却', true);
    this.autoAnchorChk = c1.inp;
    this.resetSharkChk = c2.inp;
    rowOpts.append(c1.lb, c2.lb);

    const warpBtn = document.createElement('button');
    warpBtn.type = 'button';
    warpBtn.className = 'ink-btn primary dbg-full-btn';
    warpBtn.textContent = '一键跳至临近岛屿（校准航向/水流）';
    warpBtn.addEventListener('click', () => {
      this.cb.onSendDebug({
        kind: 'warpNearIsland',
        distance: Number(this.distInput.value) || 35,
        islandType: this.islandSelect.value as DebugCommand['islandType'],
        autoAnchor: this.autoAnchorChk.checked,
        resetShark: this.resetSharkChk.checked,
      });
    });

    sec1.append(h1, rowDist, rowType, rowOpts, warpBtn);

    // Section 2: Quick controls
    const sec2 = document.createElement('div');
    sec2.className = 'dbg-section';
    const h2 = document.createElement('div');
    h2.className = 'dbg-title';
    h2.textContent = '常用调试辅助';

    const grid = document.createElement('div');
    grid.className = 'dbg-btn-grid';

    const mkBtn = (text: string, onClick: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ink-btn dbg-mini-btn';
      b.textContent = text;
      b.addEventListener('click', onClick);
      return b;
    };

    this.anchorBtn = mkBtn('一键抛锚', () => this.cb.onSendDebug({ kind: 'toggleAnchor' }));
    this.unlockAllBtn = mkBtn('全物品一键解锁', () => this.cb.onSendDebug({ kind: 'unlockAllItems' }));
    const matsBtn = mkBtn('刷常用资源与工具', () => this.cb.onSendDebug({ kind: 'giveStarterMats' }));
    const debrisBtn = mkBtn('刷漂浮物波', () => this.cb.onSendDebug({ kind: 'spawnDebrisWave' }));
    this.godBtn = mkBtn('无敌: 关', () => this.cb.onSendDebug({ kind: 'toggleGodMode' }));
    this.lockBtn = mkBtn('锁饥饿/口渴/血量: 关', () => this.cb.onSendDebug({ kind: 'toggleLockVitals' }));
    this.freeBuildBtn = mkBtn('建造不消耗材料: 关', () => this.cb.onSendDebug({ kind: 'toggleFreeBuild' }));
    this.lowSpecBtn = mkBtn('低配降载: 关', () => {
      const next = !this.cb.isLowSpec();
      this.cb.onToggleLowSpec(next);
      this.lowSpecBtn.textContent = `低配降载: ${next ? '开' : '关'}`;
      this.lowSpecBtn.classList.toggle('is-on', next);
    });
    this.telemetryBtn = mkBtn('遥测: 关', () => {
      const next = !(this.cb.isTelemetryEnabled?.() ?? false);
      this.cb.onToggleTelemetry?.(next);
      this.telemetryBtn.textContent = `遥测: ${next ? '开' : '关'}`;
      this.telemetryBtn.classList.toggle('is-on', next);
    });

    grid.append(
      this.anchorBtn,
      this.unlockAllBtn,
      matsBtn,
      debrisBtn,
      this.godBtn,
      this.lockBtn,
      this.freeBuildBtn,
      this.lowSpecBtn,
      this.telemetryBtn
    );
    sec2.append(h2, grid);

    // Section 2b: Shark behavior debug options
    const secShark = document.createElement('div');
    secShark.className = 'dbg-section';
    const hShark = document.createElement('div');
    hShark.className = 'dbg-title';
    hShark.textContent = '鲨鱼行为调试';
    const sharkGrid = document.createElement('div');
    sharkGrid.className = 'dbg-btn-grid';
    const triggerSharkBtn = mkBtn('测试咬船', () => this.cb.onSendDebug({ kind: 'triggerSharkAttack' }));
    const triggerPlayerBtn = mkBtn('测试咬人', () => this.cb.onSendDebug({ kind: 'triggerSharkPlayerAttack' }));
    const resetSharkBtn = mkBtn('重置冷却', () => this.cb.onSendDebug({ kind: 'resetSharkCooldown' }));
    this.spawnSharkBtn = mkBtn('生成鲨鱼', () => this.cb.onSendDebug({ kind: 'spawnShark' }));
    this.clearSharksBtn = mkBtn('清理鲨鱼', () => this.cb.onSendDebug({ kind: 'clearSharks' }));
    this.sharkNoRaftBtn = mkBtn('禁止咬船: 关', () => this.cb.onSendDebug({ kind: 'toggleSharkNoRaftAttack' }));
    this.sharkNoPlayerBtn = mkBtn('禁止咬人: 关', () => this.cb.onSendDebug({ kind: 'toggleSharkNoPlayerAttack' }));
    this.sharkFrozenBtn = mkBtn('冻结鲨鱼: 关', () => this.cb.onSendDebug({ kind: 'toggleSharkFrozen' }));
    sharkGrid.append(
      triggerSharkBtn,
      triggerPlayerBtn,
      resetSharkBtn,
      this.spawnSharkBtn,
      this.clearSharksBtn,
      this.sharkNoRaftBtn,
      this.sharkNoPlayerBtn,
      this.sharkFrozenBtn
    );
    this.sharkStatusEl = document.createElement('div');
    this.sharkStatusEl.className = 'dbg-metrics';
    this.sharkStatusEl.textContent = '鲨鱼状态待同步…';
    secShark.append(hShark, sharkGrid, this.sharkStatusEl);

    // Section 3: World environment + cloud save snapshot
    const secEnv = document.createElement('div');
    secEnv.className = 'dbg-section';
    const hEnv = document.createElement('div');
    hEnv.className = 'dbg-title';
    hEnv.textContent = '世界环境 / 云存档';
    const envGrid = document.createElement('div');
    envGrid.className = 'dbg-btn-grid';
    this.timeBtn = mkBtn('切换时间', () => this.cb.onSendDebug({ kind: 'setTimeOfDay' }));
    this.weatherBtn = mkBtn('切换天气', () => this.cb.onSendDebug({ kind: 'setWeather' }));
    this.windBtn = mkBtn('切换风向', () => this.cb.onSendDebug({ kind: 'setWind' }));
    this.forceSaveBtn = mkBtn('强制云存档快照', () => this.cb.onSendDebug({ kind: 'forceCloudSave' }));
    envGrid.append(this.timeBtn, this.weatherBtn, this.windBtn, this.forceSaveBtn);
    secEnv.append(hEnv, envGrid);

    // Section 4: Local UI debug overlays (no server mutation)
    const secLocal = document.createElement('div');
    secLocal.className = 'dbg-section';
    const hLocal = document.createElement('div');
    hLocal.className = 'dbg-title';
    hLocal.textContent = '本地 UI 调试叠加层（无需服务端权限）';
    const localGrid = document.createElement('div');
    localGrid.className = 'dbg-btn-grid';
    this.gridBtn = mkBtn('网格叠加: 关', () => {
      const next = !(this.cb.isGridOverlayEnabled?.() ?? false);
      this.cb.onToggleGridOverlay?.(next);
      this.syncOverlayButtons();
    });
    this.collisionBtn = mkBtn('碰撞盒叠加: 关', () => {
      const next = !(this.cb.isCollisionOverlayEnabled?.() ?? false);
      this.cb.onToggleCollisionOverlay?.(next);
      this.syncOverlayButtons();
    });
    this.rttBtn = mkBtn('RTT 调试叠加: 关', () => {
      const next = !(this.cb.isRttOverlayEnabled?.() ?? false);
      this.cb.onToggleRttOverlay?.(next);
      this.syncOverlayButtons();
    });
    this.sharkOverlayBtn = mkBtn('鲨鱼调试叠加: 关', () => {
      const next = !(this.cb.isSharkOverlayEnabled?.() ?? false);
      this.cb.onToggleSharkOverlay?.(next);
      this.syncOverlayButtons();
    });
    this.playerLabelsBtn = mkBtn('角色标签常驻: 关', () => {
      const next = !(this.cb.isPlayerLabelsForced?.() ?? false);
      this.cb.onTogglePlayerLabelsForced?.(next);
      this.syncOverlayButtons();
    });
    localGrid.append(
      this.gridBtn,
      this.collisionBtn,
      this.rttBtn,
      this.sharkOverlayBtn,
      this.playerLabelsBtn
    );
    secLocal.append(hLocal, localGrid);

    // Section 5: Live telemetry
    const sec3 = document.createElement('div');
    sec3.className = 'dbg-section';
    const h3 = document.createElement('div');
    h3.className = 'dbg-title';
    h3.textContent = '服务端 / 客户端实时诊断';
    this.metricsEl = document.createElement('div');
    this.metricsEl.className = 'dbg-metrics';
    sec3.append(h3, this.metricsEl);

    this.body.append(secPerm, sec1, sec2, secShark, secEnv, secLocal, sec3);
  }

  private syncOverlayButtons(): void {
    const gridOn = Boolean(this.cb.isGridOverlayEnabled?.());
    const colOn = Boolean(this.cb.isCollisionOverlayEnabled?.());
    const rttOn = Boolean(this.cb.isRttOverlayEnabled?.());
    this.gridBtn.textContent = `网格叠加: ${gridOn ? '开' : '关'}`;
    this.gridBtn.classList.toggle('is-on', gridOn);
    this.collisionBtn.textContent = `碰撞盒叠加: ${colOn ? '开' : '关'}`;
    this.collisionBtn.classList.toggle('is-on', colOn);
    this.rttBtn.textContent = `RTT 调试叠加: ${rttOn ? '开' : '关'}`;
    this.rttBtn.classList.toggle('is-on', rttOn);
    const sharkOvOn = Boolean(this.cb.isSharkOverlayEnabled?.());
    this.sharkOverlayBtn.textContent = `鲨鱼调试叠加: ${sharkOvOn ? '开' : '关'}`;
    this.sharkOverlayBtn.classList.toggle('is-on', sharkOvOn);
    const labelsOn = Boolean(this.cb.isPlayerLabelsForced?.());
    this.playerLabelsBtn.textContent = `角色标签常驻: ${labelsOn ? '开' : '关'}`;
    this.playerLabelsBtn.classList.toggle('is-on', labelsOn);
  }

  update(
    snap: GameSnapshot | null,
    perf: PerfStats,
    pingMs: number | null,
    inLobby: boolean,
    telemetry?: NetTelemetryReport | null
  ): void {
    if (!this.enabled) return;
    this.wrap.style.display = inLobby ? 'none' : 'flex';
    if (inLobby || !this.expanded || !snap) return;

    const now = performance.now();
    if (now - this.lastMetricsAt < 220) return;
    this.lastMetricsAt = now;

    const serverOp = Boolean(this.cb.isServerOp?.());
    const isHost = Boolean(this.cb.isHost?.());
    this.permissionEl.textContent = `本地 UI 调试：独立生效 · 服务端 OP：${serverOp ? '已授权' : isHost ? '房主授权' : '未授权（改动请求将被拒绝）'}`;
    this.permissionEl.classList.toggle('is-ok', serverOp || isHost);
    this.permissionEl.classList.toggle('is-denied', !serverOp && !isHost);

    const god = Boolean(snap.debug?.godMode);
    const lock = Boolean(snap.debug?.lockVitals);
    const freeBuild = Boolean(snap.debug?.freeBuild);
    const low = this.cb.isLowSpec();
    const telOn = Boolean(this.cb.isTelemetryEnabled?.());
    this.syncOverlayButtons();
    this.godBtn.textContent = `无敌: ${god ? '开' : '关'}`;
    this.godBtn.classList.toggle('is-on', god);
    this.lockBtn.textContent = `锁饥饿/口渴/血量: ${lock ? '开' : '关'}`;
    this.lockBtn.classList.toggle('is-on', lock);
    this.freeBuildBtn.textContent = `建造不消耗材料: ${freeBuild ? '开' : '关'}`;
    this.freeBuildBtn.classList.toggle('is-on', freeBuild);
    const allResearchDone = RESEARCH_ITEMS.every((ri) => snap.researched.includes(ri.id));
    const allBlueprintsDone = (Object.keys(BLUEPRINT_REQUIREMENTS) as BlueprintId[]).every((bp) =>
      snap.unlockedBlueprints.includes(bp)
    );
    const allUnlocked = allResearchDone && allBlueprintsDone;
    this.unlockAllBtn.textContent = allUnlocked ? '全物品已解锁' : '全物品一键解锁';
    this.unlockAllBtn.classList.toggle('is-on', allUnlocked);
    this.lowSpecBtn.textContent = `低配降载: ${low ? '开' : '关'}`;
    this.lowSpecBtn.classList.toggle('is-on', low);
    this.telemetryBtn.textContent = `遥测: ${telOn ? '开' : '关'}`;
    this.telemetryBtn.classList.toggle('is-on', telOn);
    this.anchorBtn.textContent = snap.nav.anchored ? '解除抛锚' : '一键抛锚';
    this.anchorBtn.classList.toggle('is-on', snap.nav.anchored);
    const weatherName = snap.clock.weather;
    const windDeg = Math.round((((snap.nav.windAngle * 180) / Math.PI) % 360 + 360) % 360);
    this.timeBtn.textContent = `切换时间 (${snap.clock.phase})`;
    this.weatherBtn.textContent = `切换天气 (${weatherName})`;
    this.windBtn.textContent = `切换风向 (${windDeg}°)`;

    const sp = snap.perf;
    const shark = snap.shark;
    const noRaft = Boolean(snap.debug?.sharkNoRaftAttack);
    const noPlayer = Boolean(snap.debug?.sharkNoPlayerAttack);
    const frozen = Boolean(snap.debug?.sharkFrozen);
    this.sharkNoRaftBtn.textContent = `禁止咬船: ${noRaft ? '开' : '关'}`;
    this.sharkNoRaftBtn.classList.toggle('is-on', noRaft);
    this.sharkNoPlayerBtn.textContent = `禁止咬人: ${noPlayer ? '开' : '关'}`;
    this.sharkNoPlayerBtn.classList.toggle('is-on', noPlayer);
    this.sharkFrozenBtn.textContent = `冻结鲨鱼: ${frozen ? '开' : '关'}`;
    this.sharkFrozenBtn.classList.toggle('is-on', frozen);
    const targetTxt = shark.targetPlayerId
      ? `玩家:${snap.players.find((pl) => pl.id === shark.targetPlayerId)?.name ?? shark.targetPlayerId}`
      : shark.targetTileKey
        ? `地基:${shark.targetTileKey}`
        : '无';
    const extraCount = snap.extraSharks.length;
    this.sharkStatusEl.textContent =
      `主鲨: ${SHARK_PHASE_LABELS[shark.phase]} · HP ${Math.ceil(shark.hp)}/${shark.maxHp}${extraCount > 0 ? ` · 额外鲨 ${extraCount}` : ''}\n` +
      `咬船CD: ${shark.biteCooldown.toFixed(1)}s · 咬人CD: ${(shark.playerAggroCooldown ?? 0).toFixed(1)}s · 前摇 ${Math.round(shark.windupProgress * 100)}%\n` +
      `目标: ${targetTxt}${shark.aggroSuppressed ? ' [离船/和平抑制]' : ''}${frozen ? ' [已冻结]' : ''}`;
    const payloadKB = sp ? (sp.lastPayloadBytes / 1024).toFixed(2) : '-';
    const fullKB = sp ? (sp.fullPayloadBytes / 1024).toFixed(2) : '-';
    const tickStr = sp ? `${sp.tickMsAvg}ms (峰 ${sp.tickMsMax}ms)` : '-';
    const saveStr = sp ? `省 ${sp.deltaSavingsPct}%` : '';
    const telLine =
      telemetry && telemetry.enabled
        ? `\nTele  : Pull ${telemetry.pullbackCount} (硬 ${telemetry.hardPullbackCount}, 峰 ${telemetry.maxPullbackPx}px) · SeqLag ${telemetry.currentSeqLag}/${telemetry.maxSeqLag} · Sw ${telemetry.coordSwitchCount} · AI卡 ${telemetry.invariants.birdStuckAlerts} · 提示违 ${telemetry.invariants.hintViolations}`
        : '';

    this.metricsEl.textContent =
      `Client: ${perf.fps} FPS (${perf.frameMs}ms) · Ping ${pingMs ?? '--'}ms\n` +
      `WebGL : DC ${perf.drawCalls} · Tris ${perf.triangles} · Part ${perf.activeParticles}\n` +
      `Server: Tick ${tickStr}\n` +
      `Net   : Delta ${payloadKB}KB / Full ${fullKB}KB ${saveStr}\n` +
      `Entity: Tile ${sp?.tiles ?? snap.tiles.length} · Deb ${sp?.debris ?? snap.debris.length} · Isl ${sp?.islands ?? snap.islands.length} · Ani ${sp?.animals ?? snap.animals.length} · Enm ${sp?.enemies ?? snap.enemies.length}\n` +
      `Shark : ${SHARK_PHASE_LABELS[shark.phase]} · CD ${shark.biteCooldown.toFixed(1)}s${shark.aggroSuppressed ? ' [离船抑制]' : ''}` +
      telLine;
  }

  dispose(): void {
    this.wrap.remove();
  }
}
