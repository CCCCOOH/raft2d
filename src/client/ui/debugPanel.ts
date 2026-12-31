import type { DebugCommand, GameSnapshot } from '../../shared/types';
import type { PerfStats } from '../render';
import type { NetTelemetryReport } from '../telemetry';

export interface DebugPanelCallbacks {
  onSendDebug: (cmd: DebugCommand) => void;
  onToggleLowSpec: (enabled: boolean) => void;
  isLowSpec: () => boolean;
  onToggleTelemetry?: (enabled: boolean) => void;
  isTelemetryEnabled?: () => boolean;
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
  private lowSpecBtn!: HTMLButtonElement;
  private telemetryBtn!: HTMLButtonElement;
  private anchorBtn!: HTMLButtonElement;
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
    this.toggleBtn.textContent = '🛠 Debug ▾';
    this.toggleBtn.addEventListener('click', () => {
      this.expanded = !this.expanded;
      this.body.classList.toggle('hidden', !this.expanded);
      this.toggleBtn.textContent = this.expanded ? '🛠 Debug ▴' : '🛠 Debug ▾';
    });

    this.body = document.createElement('div');
    this.body.className = 'ink-box debug-panel-body hidden';
    this.buildBody();

    this.wrap.append(this.toggleBtn, this.body);
    document.body.appendChild(this.wrap);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.wrap.classList.toggle('hidden', !enabled);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private buildBody(): void {
    // Section 1: One-click warp near island
    const sec1 = document.createElement('div');
    sec1.className = 'dbg-section';
    const h1 = document.createElement('div');
    h1.className = 'dbg-title';
    h1.textContent = '🏝 一键跳至临近岛屿';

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
    warpBtn.textContent = '🚀 一键跳至临近岛屿（校准航向/水流）';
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
    h2.textContent = '⚙ 常用调试辅助';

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

    this.anchorBtn = mkBtn('⚓ 一键抛锚', () => this.cb.onSendDebug({ kind: 'toggleAnchor' }));
    const resetSharkBtn = mkBtn('🦈 重置冷却', () => this.cb.onSendDebug({ kind: 'resetSharkCooldown' }));
    const triggerSharkBtn = mkBtn('🦈 测试咬船', () => this.cb.onSendDebug({ kind: 'triggerSharkAttack' }));
    const matsBtn = mkBtn('🪵 刷基础材料', () => this.cb.onSendDebug({ kind: 'giveStarterMats' }));
    const debrisBtn = mkBtn('🌊 刷漂浮物波', () => this.cb.onSendDebug({ kind: 'spawnDebrisWave' }));
    this.godBtn = mkBtn('🛡 无敌: 关', () => this.cb.onSendDebug({ kind: 'toggleGodMode' }));
    this.lockBtn = mkBtn('🍖 锁饥渴: 关', () => this.cb.onSendDebug({ kind: 'toggleLockVitals' }));
    this.lowSpecBtn = mkBtn('📉 低配降载: 关', () => {
      const next = !this.cb.isLowSpec();
      this.cb.onToggleLowSpec(next);
      this.lowSpecBtn.textContent = `📉 低配降载: ${next ? '开' : '关'}`;
      this.lowSpecBtn.classList.toggle('is-on', next);
    });
    this.telemetryBtn = mkBtn('📡 遥测: 关', () => {
      const next = !(this.cb.isTelemetryEnabled?.() ?? false);
      this.cb.onToggleTelemetry?.(next);
      this.telemetryBtn.textContent = `📡 遥测: ${next ? '开' : '关'}`;
      this.telemetryBtn.classList.toggle('is-on', next);
    });

    grid.append(
      this.anchorBtn,
      resetSharkBtn,
      triggerSharkBtn,
      matsBtn,
      debrisBtn,
      this.godBtn,
      this.lockBtn,
      this.lowSpecBtn,
      this.telemetryBtn
    );
    sec2.append(h2, grid);

    // Section 3: Live telemetry
    const sec3 = document.createElement('div');
    sec3.className = 'dbg-section';
    const h3 = document.createElement('div');
    h3.className = 'dbg-title';
    h3.textContent = '📊 服务端 / 客户端实时诊断';
    this.metricsEl = document.createElement('div');
    this.metricsEl.className = 'dbg-metrics';
    sec3.append(h3, this.metricsEl);

    this.body.append(sec1, sec2, sec3);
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

    const god = Boolean(snap.debug?.godMode);
    const lock = Boolean(snap.debug?.lockVitals);
    const low = this.cb.isLowSpec();
    const telOn = Boolean(this.cb.isTelemetryEnabled?.());
    this.godBtn.textContent = `🛡 无敌: ${god ? '开' : '关'}`;
    this.godBtn.classList.toggle('is-on', god);
    this.lockBtn.textContent = `🍖 锁饥渴: ${lock ? '开' : '关'}`;
    this.lockBtn.classList.toggle('is-on', lock);
    this.lowSpecBtn.textContent = `📉 低配降载: ${low ? '开' : '关'}`;
    this.lowSpecBtn.classList.toggle('is-on', low);
    this.telemetryBtn.textContent = `📡 遥测: ${telOn ? '开' : '关'}`;
    this.telemetryBtn.classList.toggle('is-on', telOn);
    this.anchorBtn.textContent = snap.nav.anchored ? '⚓ 解除抛锚' : '⚓ 一键抛锚';
    this.anchorBtn.classList.toggle('is-on', snap.nav.anchored);

    const sp = snap.perf;
    const shark = snap.shark;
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
