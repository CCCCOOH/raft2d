import type {
  AccountProfile,
  AuthErrorCode,
  AuthSession,
} from '../../shared/account.js';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key?(index: number): string | null;
  readonly length?: number;
}

export const SESSION_STORAGE_KEY = 'raft2d_account_session_v1';
export const ACCOUNT_CACHE_PREFIX = 'raft2d_cache_';
export const PROFILE_CACHE_PREFIX = `${ACCOUNT_CACHE_PREFIX}profile_`;
export const LEGACY_CLIENT_KEYS = ['raft2d_player_token_v1', 'raft2d_player_profile_v1'];

interface StoredSession {
  token: string;
  expiresAt: number;
  profile: AccountProfile;
}

function isValidStoredSession(raw: unknown): raw is StoredSession {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Partial<StoredSession>;
  return (
    typeof s.token === 'string' &&
    s.token.startsWith('st_') &&
    typeof s.expiresAt === 'number' &&
    s.profile !== null &&
    typeof s.profile === 'object' &&
    typeof s.profile.userId === 'string' &&
    typeof s.profile.email === 'string'
  );
}

export function listStorageKeys(storage: StorageLike): string[] {
  const keys: string[] = [];
  if (typeof storage.key === 'function' && typeof storage.length === 'number') {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key !== null) keys.push(key);
    }
    return keys;
  }
  return keys;
}

/**
 * Client-side account session manager.
 * Switching accounts clears every cached game/profile entry, then hydrates the
 * new account from the server snapshot.
 */
export class AccountClient {
  session: AuthSession | null = null;
  profile: AccountProfile | null = null;
  private activeUserId: string | null = null;

  loadSession(storage: StorageLike): AuthSession | null {
    try {
      const raw = storage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as unknown;
      if (!isValidStoredSession(parsed)) return null;
      const session: AuthSession = {
        token: parsed.token,
        expiresAt: parsed.expiresAt,
        profile: parsed.profile,
      };
      this.session = session;
      this.profile = session.profile;
      this.activeUserId = session.profile.userId;
      return session;
    } catch {
      return null;
    }
  }

  getActiveUserId(): string | null {
    return this.activeUserId;
  }

  getToken(): string {
    return this.session?.token ?? '';
  }

  /** Bind a new session. Returns true when the account actually changed. */
  applySession(session: AuthSession, storage: StorageLike): boolean {
    const nextUserId = session.profile.userId;
    const switched = this.activeUserId !== null && this.activeUserId !== nextUserId;
    if (switched) {
      this.clearAccountCache(storage);
    }
    this.session = session;
    this.profile = session.profile;
    this.activeUserId = nextUserId;
    try {
      storage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify({ token: session.token, expiresAt: session.expiresAt, profile: session.profile })
      );
      storage.setItem(`${PROFILE_CACHE_PREFIX}${nextUserId}`, JSON.stringify(session.profile));
    } catch {
      // ignore storage quota errors
    }
    return switched;
  }

  clearAccountCache(storage: StorageLike): void {
    try {
      for (const key of listStorageKeys(storage)) {
        if (key.startsWith(ACCOUNT_CACHE_PREFIX)) {
          storage.removeItem(key);
        }
      }
      for (const key of LEGACY_CLIENT_KEYS) {
        storage.removeItem(key);
      }
    } catch {
      // ignore storage errors
    }
  }

  clearSession(storage: StorageLike): void {
    this.clearAccountCache(storage);
    try {
      storage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    this.session = null;
    this.profile = null;
    this.activeUserId = null;
  }

  /** Hydrate profile from a server snapshot and refresh the per-account cache entry. */
  hydrateProfile(storage: StorageLike, profile: AccountProfile): AccountProfile {
    this.profile = profile;
    if (this.session && this.session.profile.userId === profile.userId) {
      this.session = { ...this.session, profile };
      try {
        storage.setItem(
          SESSION_STORAGE_KEY,
          JSON.stringify({
            token: this.session.token,
            expiresAt: this.session.expiresAt,
            profile,
          })
        );
      } catch {
        // ignore storage errors
      }
    }
    if (this.activeUserId === profile.userId) {
      try {
        storage.setItem(`${PROFILE_CACHE_PREFIX}${profile.userId}`, JSON.stringify(profile));
      } catch {
        // ignore storage errors
      }
    }
    return profile;
  }

  readCachedProfile(storage: StorageLike, userId?: string): AccountProfile | null {
    const uid = userId ?? this.activeUserId;
    if (!uid) return null;
    try {
      const raw = storage.getItem(`${PROFILE_CACHE_PREFIX}${uid}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as AccountProfile;
      return parsed && parsed.userId === uid ? parsed : null;
    } catch {
      return null;
    }
  }

  /** Handle a server-pushed profileSync event. */
  handleProfileSync(profile: AccountProfile): boolean {
    if (!this.session || this.session.profile.userId !== profile.userId) return false;
    this.profile = profile;
    this.session = { ...this.session, profile };
    return true;
  }
}

export interface ApiFailure {
  ok: false;
  code: AuthErrorCode;
  error: string;
  retryAfterMs?: number;
  attemptsRemaining?: number;
  profile?: AccountProfile | null;
}

async function parseJson(resp: Response): Promise<Record<string, unknown>> {
  try {
    const data = (await resp.json()) as unknown;
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function toFailure(resp: Response, data: Record<string, unknown>, fallback: string): ApiFailure {
  return {
    ok: false,
    code: (typeof data.code === 'string' ? data.code : 'INVALID_REQUEST') as AuthErrorCode,
    error: typeof data.error === 'string' ? data.error : fallback,
    retryAfterMs: typeof data.retryAfterMs === 'number' ? data.retryAfterMs : undefined,
    attemptsRemaining:
      typeof data.attemptsRemaining === 'number' ? data.attemptsRemaining : undefined,
    profile:
      data.profile && typeof data.profile === 'object'
        ? (data.profile as AccountProfile)
        : undefined,
  };
}

export async function registerAccount(input: {
  email: string;
  password: string;
  displayName: string;
}): Promise<
  | { ok: true; requiresVerification: true; email: string; expiresAt: number }
  | ApiFailure
> {
  try {
    const resp = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await parseJson(resp);
    if (!resp.ok || !data.ok) return toFailure(resp, data, '注册失败，请稍后重试');
    return {
      ok: true,
      requiresVerification: true,
      email: String(data.email ?? input.email),
      expiresAt: Number(data.expiresAt ?? 0),
    };
  } catch {
    return { ok: false, code: 'INVALID_REQUEST', error: '无法连接服务器，请检查网络' };
  }
}

export async function verifyEmailCode(input: {
  email: string;
  code: string;
}): Promise<{ ok: true; session: AuthSession; profile: AccountProfile } | ApiFailure> {
  try {
    const resp = await fetch('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await parseJson(resp);
    if (!resp.ok || !data.ok) return toFailure(resp, data, '邮箱验证失败');
    return {
      ok: true,
      session: data.session as AuthSession,
      profile: data.profile as AccountProfile,
    };
  } catch {
    return { ok: false, code: 'INVALID_REQUEST', error: '无法连接服务器，请检查网络' };
  }
}

export async function resendVerificationCode(
  email: string
): Promise<{ ok: true; expiresAt: number } | ApiFailure> {
  try {
    const resp = await fetch('/api/auth/resend-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    const data = await parseJson(resp);
    if (!resp.ok || !data.ok) return toFailure(resp, data, '验证码发送失败');
    return { ok: true, expiresAt: Number(data.expiresAt ?? 0) };
  } catch {
    return { ok: false, code: 'INVALID_REQUEST', error: '无法连接服务器，请检查网络' };
  }
}

export async function loginAccount(input: {
  email: string;
  password: string;
}): Promise<{ ok: true; session: AuthSession; profile: AccountProfile } | ApiFailure> {
  try {
    const resp = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await parseJson(resp);
    if (!resp.ok || !data.ok) return toFailure(resp, data, '登录失败');
    return {
      ok: true,
      session: data.session as AuthSession,
      profile: data.profile as AccountProfile,
    };
  } catch {
    return { ok: false, code: 'INVALID_REQUEST', error: '无法连接服务器，请检查网络' };
  }
}

export async function fetchSessionProfile(
  token: string
): Promise<{ ok: true; profile: AccountProfile } | ApiFailure> {
  try {
    const resp = await fetch('/api/auth/session', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    const data = await parseJson(resp);
    if (!resp.ok || !data.ok) return toFailure(resp, data, '会话已失效');
    return { ok: true, profile: data.profile as AccountProfile };
  } catch {
    return { ok: false, code: 'INVALID_REQUEST', error: '无法连接服务器，请检查网络' };
  }
}

export async function fetchProfileSnapshot(
  token: string
): Promise<
  | {
      ok: true;
      profile: AccountProfile;
      matchHistory: Array<{
        id: number;
        roomCode: string;
        worldId: string;
        worldName: string;
        difficulty: string;
        outcome: string;
        dayReached: number;
        durationSec: number;
        endedAt: number;
      }>;
    }
  | ApiFailure
> {
  try {
    const resp = await fetch('/api/profile', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    const data = await parseJson(resp);
    if (!resp.ok || !data.ok) return toFailure(resp, data, '无法获取账号档案');
    return {
      ok: true,
      profile: data.profile as AccountProfile,
      matchHistory: Array.isArray(data.matchHistory)
        ? (data.matchHistory as Array<{
            id: number;
            roomCode: string;
            worldId: string;
            worldName: string;
            difficulty: string;
            outcome: string;
            dayReached: number;
            durationSec: number;
            endedAt: number;
          }>)
        : [],
    };
  } catch {
    return { ok: false, code: 'INVALID_REQUEST', error: '无法连接服务器获取档案' };
  }
}

export async function patchAccountProfile(
  token: string,
  patch: { displayName?: string; charIndex?: number; version?: number }
): Promise<{ ok: true; profile: AccountProfile } | ApiFailure> {
  try {
    const resp = await fetch('/api/profile', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(patch),
    });
    const data = await parseJson(resp);
    if (!resp.ok || !data.ok) return toFailure(resp, data, '档案同步失败');
    return { ok: true, profile: data.profile as AccountProfile };
  } catch {
    return { ok: false, code: 'INVALID_REQUEST', error: '无法连接服务器同步档案' };
  }
}

export async function logoutAccount(token: string): Promise<void> {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // local logout still proceeds
  }
}
