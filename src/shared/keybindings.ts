/**
 * Single Source of Truth (SSOT) for all client keyboard bindings.
 * Supports conflict detection, swap/overwrite resolution, reset-to-default,
 * localStorage persistence, and live change subscriptions.
 */

export type KeyActionId =
  | 'moveUp'
  | 'moveDown'
  | 'moveLeft'
  | 'moveRight'
  | 'dive'
  | 'floorToggle'
  | 'zoomIn'
  | 'zoomOut'
  | 'rotateCamLeft'
  | 'rotateCamRight'
  | 'hotbar1'
  | 'hotbar2'
  | 'hotbar3'
  | 'hotbar4'
  | 'hotbar5'
  | 'hotbar6'
  | 'hotbar7'
  | 'hotbar8'
  | 'hotbar9'
  | 'hotbar0'
  | 'inventory'
  | 'handbook'
  | 'notebook'
  | 'buildTile'
  | 'rotateBuild'
  | 'demolish'
  | 'interact'
  | 'eatFood'
  | 'dropItem'
  | 'cancelHook'
  | 'cancel'
  | 'settings'
  | 'help';

export type KeyActionGroup = 'movement' | 'actions' | 'hotbar';

export interface KeyActionDef {
  id: KeyActionId;
  label: string;
  group: KeyActionGroup;
  defaultKey: string;
  allowUnbind?: boolean;
  secondaryHint?: string;
}

export const KEY_ACTION_GROUP_LABELS: Record<KeyActionGroup, string> = {
  movement: '移动与视角',
  actions: '交互与面板',
  hotbar: '快捷栏 (1–10)',
};

export const KEY_ACTIONS: ReadonlyArray<KeyActionDef> = [
  // Movement & Camera
  { id: 'moveUp', label: '向上移动', group: 'movement', defaultKey: 'w', secondaryHint: '方向键上' },
  { id: 'moveDown', label: '向下移动', group: 'movement', defaultKey: 's', secondaryHint: '方向键下' },
  { id: 'moveLeft', label: '向左移动', group: 'movement', defaultKey: 'a', secondaryHint: '方向键左' },
  { id: 'moveRight', label: '向右移动', group: 'movement', defaultKey: 'd', secondaryHint: '方向键右' },
  { id: 'dive', label: '下潜 / 上浮', group: 'movement', defaultKey: 'shift' },
  { id: 'floorToggle', label: '切换 1F/2F 视角', group: 'movement', defaultKey: 'v' },
  { id: 'zoomIn', label: '视角拉近', group: 'movement', defaultKey: '=', secondaryHint: '滚轮上' },
  { id: 'zoomOut', label: '视角拉远', group: 'movement', defaultKey: '-', secondaryHint: '滚轮下' },
  { id: 'rotateCamLeft', label: '视角左旋 (环绕)', group: 'movement', defaultKey: 'q' },
  { id: 'rotateCamRight', label: '视角右旋 (环绕)', group: 'movement', defaultKey: 'e' },

  // Actions & Panels
  { id: 'interact', label: '使用 / 交互 / 开箱 / 拾取', group: 'actions', defaultKey: 'f' },
  { id: 'eatFood', label: '快捷进食', group: 'actions', defaultKey: 'z' },
  { id: 'dropItem', label: '丢弃物品', group: 'actions', defaultKey: 'g' },
  { id: 'inventory', label: '背包与装备', group: 'actions', defaultKey: 'tab' },
  { id: 'handbook', label: '制作 / 研究', group: 'actions', defaultKey: 'c' },
  { id: 'notebook', label: '航海笔记本', group: 'actions', defaultKey: 't' },
  { id: 'buildTile', label: '扩建模式', group: 'actions', defaultKey: 'b' },
  { id: 'rotateBuild', label: '旋转蓝图 / 建筑', group: 'actions', defaultKey: 'r' },
  { id: 'demolish', label: '拆除模式', group: 'actions', defaultKey: 'x' },
  { id: 'cancelHook', label: '取消甩钩 / 收竿', group: 'actions', defaultKey: 'space' },
  { id: 'cancel', label: '取消 / 关闭', group: 'actions', defaultKey: 'escape', allowUnbind: false },
  { id: 'settings', label: '键位设置', group: 'actions', defaultKey: 'o' },
  { id: 'help', label: '按键帮助', group: 'actions', defaultKey: 'h' },

  // Hotbar 1-0
  { id: 'hotbar1', label: '快捷栏 1', group: 'hotbar', defaultKey: '1' },
  { id: 'hotbar2', label: '快捷栏 2', group: 'hotbar', defaultKey: '2' },
  { id: 'hotbar3', label: '快捷栏 3', group: 'hotbar', defaultKey: '3' },
  { id: 'hotbar4', label: '快捷栏 4', group: 'hotbar', defaultKey: '4' },
  { id: 'hotbar5', label: '快捷栏 5', group: 'hotbar', defaultKey: '5' },
  { id: 'hotbar6', label: '快捷栏 6', group: 'hotbar', defaultKey: '6' },
  { id: 'hotbar7', label: '快捷栏 7', group: 'hotbar', defaultKey: '7' },
  { id: 'hotbar8', label: '快捷栏 8', group: 'hotbar', defaultKey: '8' },
  { id: 'hotbar9', label: '快捷栏 9', group: 'hotbar', defaultKey: '9' },
  { id: 'hotbar0', label: '快捷栏 10', group: 'hotbar', defaultKey: '0' },
];

export const KEY_ACTION_MAP: Readonly<Record<KeyActionId, KeyActionDef>> = KEY_ACTIONS.reduce(
  (acc, def) => {
    acc[def.id] = def;
    return acc;
  },
  {} as Record<KeyActionId, KeyActionDef>
);

export const HOTBAR_ACTION_IDS: ReadonlyArray<KeyActionId> = [
  'hotbar1',
  'hotbar2',
  'hotbar3',
  'hotbar4',
  'hotbar5',
  'hotbar6',
  'hotbar7',
  'hotbar8',
  'hotbar9',
  'hotbar0',
];

export type KeybindingMap = Record<KeyActionId, string>;

export const DEFAULT_KEYBINDINGS: Readonly<KeybindingMap> = KEY_ACTIONS.reduce(
  (acc, def) => {
    acc[def.id] = def.defaultKey;
    return acc;
  },
  {} as KeybindingMap
);

const STORAGE_KEY = 'raft2d.keybindings.v3';
/** Previous schema key kept only for one-time migration of custom bindings. */
const LEGACY_STORAGE_KEY_V2 = 'raft2d.keybindings.v2';

export function normalizeKeyToken(rawKey: string): string {
  const k = rawKey.toLowerCase();
  if (k === ' ' || k === 'spacebar') return 'space';
  if (k === 'esc') return 'escape';
  if (k === 'add' || k === '+') return '=';
  if (k === 'subtract' || k === '_') return '-';
  return k;
}

export function formatKeyLabel(token: string): string {
  if (!token) return '—';
  switch (token) {
    case 'tab':
      return 'Tab';
    case 'escape':
      return 'Esc';
    case 'space':
      return 'Space';
    case 'enter':
      return 'Enter';
    case 'backspace':
      return 'Bksp';
    case 'arrowup':
      return '方向键上';
    case 'arrowdown':
      return '方向键下';
    case 'arrowleft':
      return '方向键左';
    case 'arrowright':
      return '方向键右';
    case 'shift':
      return 'Shift';
    case 'control':
      return 'Ctrl';
    case 'alt':
      return 'Alt';
    case '=':
      return '+';
    case '-':
      return '-';
    default:
      return token.length === 1 ? token.toUpperCase() : token;
  }
}

export function isModifierOnlyKey(token: string): boolean {
  return (
    token === 'control' ||
    token === 'alt' ||
    token === 'meta' ||
    token === 'capslock' ||
    token === 'numlock' ||
    token === 'dead'
  );
}

export class KeybindingManager {
  private bindings: KeybindingMap;
  private listeners = new Set<() => void>();
  private version = 0;

  constructor() {
    this.bindings = { ...DEFAULT_KEYBINDINGS };
    this.load();
  }

  getVersion(): number {
    return this.version;
  }

  get(action: KeyActionId): string {
    return this.bindings[action] ?? '';
  }

  getLabel(action: KeyActionId): string {
    return formatKeyLabel(this.get(action));
  }

  getAll(): Readonly<KeybindingMap> {
    return this.bindings;
  }

  matches(action: KeyActionId, pressedKeys: ReadonlySet<string>): boolean {
    const key = this.bindings[action];
    if (!key) return false;
    if (pressedKeys.has(key)) return true;
    if (action === 'moveUp' && pressedKeys.has('arrowup')) return !this.isKeyBoundToOther('arrowup', 'moveUp');
    if (action === 'moveDown' && pressedKeys.has('arrowdown')) return !this.isKeyBoundToOther('arrowdown', 'moveDown');
    if (action === 'moveLeft' && pressedKeys.has('arrowleft')) return !this.isKeyBoundToOther('arrowleft', 'moveLeft');
    if (action === 'moveRight' && pressedKeys.has('arrowright')) return !this.isKeyBoundToOther('arrowright', 'moveRight');
    return false;
  }

  private isKeyBoundToOther(token: string, self: KeyActionId): boolean {
    for (const def of KEY_ACTIONS) {
      if (def.id !== self && this.bindings[def.id] === token) return true;
    }
    return false;
  }

  findConflict(action: KeyActionId, rawKey: string): KeyActionId | null {
    const token = normalizeKeyToken(rawKey);
    if (!token) return null;
    for (const def of KEY_ACTIONS) {
      if (def.id !== action && this.bindings[def.id] === token) {
        return def.id;
      }
    }
    return null;
  }

  setBinding(
    action: KeyActionId,
    rawKey: string,
    resolution: 'reject' | 'swap' | 'overwrite' = 'reject'
  ): { ok: true } | { ok: false; conflictAction: KeyActionId; key: string } {
    const token = normalizeKeyToken(rawKey);
    if (!token) {
      if (KEY_ACTION_MAP[action].allowUnbind === false) {
        return { ok: true };
      }
      this.bindings[action] = '';
      this.commit();
      return { ok: true };
    }

    if (this.bindings[action] === token) {
      return { ok: true };
    }

    const conflict = this.findConflict(action, token);
    if (conflict) {
      if (resolution === 'reject') {
        return { ok: false, conflictAction: conflict, key: token };
      }
      if (resolution === 'swap') {
        const prev = this.bindings[action];
        this.bindings[conflict] = prev;
        this.bindings[action] = token;
      } else {
        this.bindings[conflict] = '';
        this.bindings[action] = token;
      }
    } else {
      this.bindings[action] = token;
    }

    this.commit();
    return { ok: true };
  }

  resetAll(): void {
    this.bindings = { ...DEFAULT_KEYBINDINGS };
    this.commit();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private commit(): void {
    this.version += 1;
    this.save();
    for (const fn of this.listeners) {
      fn();
    }
  }

  private getStorage(): { getItem(k: string): string | null; setItem(k: string, v: string): void } | null {
    const g = globalThis as {
      localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void };
    };
    return g.localStorage ?? null;
  }

  private load(): void {
    const storage = this.getStorage();
    if (!storage) return;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Record<string, unknown>>;
        const seen = new Set<string>();
        const next: KeybindingMap = { ...DEFAULT_KEYBINDINGS };
        for (const def of KEY_ACTIONS) {
          const val = parsed[def.id];
          if (typeof val === 'string') {
            const norm = normalizeKeyToken(val);
            if (norm === '' && def.allowUnbind === false) {
              next[def.id] = def.defaultKey;
            } else {
              next[def.id] = norm;
            }
          }
        }
        for (const def of KEY_ACTIONS) {
          const k = next[def.id];
          if (!k) continue;
          if (seen.has(k)) {
            next[def.id] = '';
          } else {
            seen.add(k);
          }
        }
        this.bindings = next;
        return;
      }
      // One-time migration from v2: keep custom keys, but drop the old default
      // E=interact / F=eatFood pair that now collides with the camera/use keys.
      const legacyRaw = storage.getItem(LEGACY_STORAGE_KEY_V2);
      if (!legacyRaw) return;
      const legacy = JSON.parse(legacyRaw) as Partial<Record<string, unknown>>;
      const next: KeybindingMap = { ...DEFAULT_KEYBINDINGS };
      const seen = new Set<string>();
      for (const def of KEY_ACTIONS) {
        const k0 = next[def.id];
        if (k0) seen.add(k0);
      }
      for (const def of KEY_ACTIONS) {
        const val = legacy[def.id];
        if (typeof val !== 'string') continue;
        const norm = normalizeKeyToken(val);
        if (!norm || norm === def.defaultKey) continue;
        if (def.id === 'interact' && norm === 'e') continue;
        if (def.id === 'eatFood' && norm === 'f') continue;
        if (seen.has(norm)) continue;
        const prev = next[def.id];
        if (prev) seen.delete(prev);
        next[def.id] = norm;
        seen.add(norm);
      }
      this.bindings = next;
      this.save();
    } catch {
      // Ignore corrupt storage
    }
  }

  private save(): void {
    const storage = this.getStorage();
    if (!storage) return;
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(this.bindings));
    } catch {
      // Ignore quota / privacy errors
    }
  }
}

export const keybindings = new KeybindingManager();
