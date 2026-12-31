export type UiScaleOption = 0.9 | 1 | 1.1;

export interface UserSettings {
  masterVolume: number; // 0..100
  muted: boolean;
  lowSpecMode: boolean;
  uiScale: UiScaleOption;
  showNetMetrics: boolean;
  telemetryEnabled: boolean;
}

const STORAGE_KEY = 'raft2d_user_settings_v1';

export const DEFAULT_USER_SETTINGS: UserSettings = {
  masterVolume: 80,
  muted: false,
  lowSpecMode: false,
  uiScale: 1,
  showNetMetrics: true,
  telemetryEnabled: false,
};

function sanitizeSettings(raw: Partial<UserSettings> | null | undefined): UserSettings {
  const vol = Number(raw?.masterVolume);
  const scale = raw?.uiScale;
  return {
    masterVolume: Number.isFinite(vol) ? Math.max(0, Math.min(100, Math.round(vol))) : DEFAULT_USER_SETTINGS.masterVolume,
    muted: typeof raw?.muted === 'boolean' ? raw.muted : DEFAULT_USER_SETTINGS.muted,
    lowSpecMode: typeof raw?.lowSpecMode === 'boolean' ? raw.lowSpecMode : DEFAULT_USER_SETTINGS.lowSpecMode,
    uiScale: scale === 0.9 || scale === 1 || scale === 1.1 ? scale : DEFAULT_USER_SETTINGS.uiScale,
    showNetMetrics:
      typeof raw?.showNetMetrics === 'boolean' ? raw.showNetMetrics : DEFAULT_USER_SETTINGS.showNetMetrics,
    telemetryEnabled:
      typeof raw?.telemetryEnabled === 'boolean' ? raw.telemetryEnabled : DEFAULT_USER_SETTINGS.telemetryEnabled,
  };
}

class UserSettingsStore {
  private state: UserSettings = { ...DEFAULT_USER_SETTINGS };
  private listeners = new Set<(s: UserSettings) => void>();

  constructor() {
    this.load();
  }

  private load(): void {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      this.state = sanitizeSettings(JSON.parse(raw) as Partial<UserSettings>);
    } catch {
      this.state = { ...DEFAULT_USER_SETTINGS };
    }
  }

  private persist(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota / privacy restrictions
    }
  }

  get(): UserSettings {
    return { ...this.state };
  }

  update(patch: Partial<UserSettings>): UserSettings {
    this.state = sanitizeSettings({ ...this.state, ...patch });
    this.persist();
    const snap = this.get();
    for (const fn of this.listeners) {
      fn(snap);
    }
    return snap;
  }

  reset(): UserSettings {
    this.state = { ...DEFAULT_USER_SETTINGS };
    this.persist();
    const snap = this.get();
    for (const fn of this.listeners) {
      fn(snap);
    }
    return snap;
  }

  subscribe(fn: (s: UserSettings) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
}

export const userSettings = new UserSettingsStore();
