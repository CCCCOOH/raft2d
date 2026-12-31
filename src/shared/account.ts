/**
 * Shared account, session and profile contracts used by server, client and tests.
 * This module is dependency-free so it can run in the browser bundle and in Node.
 */

export const ACCOUNT_EMAIL_MAX_LEN = 254;
export const ACCOUNT_PASSWORD_MIN_LEN = 8;
export const ACCOUNT_PASSWORD_MAX_LEN = 72;
export const ACCOUNT_DISPLAY_NAME_MAX_LEN = 12;
export const VERIFICATION_CODE_LEN = 6;
export const VERIFICATION_CODE_TTL_MS = 10 * 60 * 1000;
export const VERIFICATION_RESEND_COOLDOWN_MS = 60 * 1000;
export const VERIFICATION_MAX_ATTEMPTS = 5;
export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const PROFILE_MAX_LEVEL = 99;

export type AuthErrorCode =
  | 'AUTH_REQUIRED'
  | 'SESSION_INVALID'
  | 'SESSION_EXPIRED'
  | 'EMAIL_NOT_VERIFIED'
  | 'INVALID_EMAIL'
  | 'INVALID_PASSWORD'
  | 'WEAK_PASSWORD'
  | 'INVALID_DISPLAY_NAME'
  | 'EMAIL_TAKEN'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_LOCKED'
  | 'INVALID_CODE'
  | 'CODE_EXPIRED'
  | 'CODE_RATE_LIMITED'
  | 'CODE_TOO_MANY_ATTEMPTS'
  | 'MAIL_UNAVAILABLE'
  | 'MAIL_SEND_FAILED'
  | 'PROFILE_VERSION_CONFLICT'
  | 'INVALID_REQUEST';

export interface AccountProfile {
  userId: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  charIndex: number;
  level: number;
  xp: number;
  gamesPlayed: number;
  wins: number;
  bestDay: number;
  totalPlaySec: number;
  version: number;
  createdAt: number;
  updatedAt: number;
}

export interface AuthSession {
  token: string;
  expiresAt: number;
  profile: AccountProfile;
}

export interface MatchParticipantResult {
  userId: string;
  displayName: string;
  charIndex: number;
  won: boolean;
  dayReached: number;
  survivedSec: number;
}

export interface MatchSettlement {
  roomCode: string;
  worldId: string;
  worldName: string;
  difficulty: string;
  outcome: 'gameover' | 'victory';
  dayReached: number;
  durationSec: number;
  startedAt: number;
  endedAt: number;
  participants: MatchParticipantResult[];
}

export function normalizeEmail(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase();
}

export function validateEmail(raw: unknown): { ok: true; email: string } | { ok: false; error: string } {
  const email = normalizeEmail(raw);
  if (!email) return { ok: false, error: '请输入邮箱地址' };
  if (email.length > ACCOUNT_EMAIL_MAX_LEN) return { ok: false, error: '邮箱地址过长' };
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) {
    return { ok: false, error: '邮箱格式无效' };
  }
  return { ok: true, email };
}

export function validatePassword(raw: unknown): { ok: true; password: string } | { ok: false; error: string } {
  const password = typeof raw === 'string' ? raw : '';
  if (password.length < ACCOUNT_PASSWORD_MIN_LEN) {
    return { ok: false, error: `密码至少需要 ${ACCOUNT_PASSWORD_MIN_LEN} 位` };
  }
  if (password.length > ACCOUNT_PASSWORD_MAX_LEN) {
    return { ok: false, error: `密码不能超过 ${ACCOUNT_PASSWORD_MAX_LEN} 位` };
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return { ok: false, error: '密码需同时包含字母与数字' };
  }
  return { ok: true, password };
}

export function sanitizeDisplayName(raw: unknown, fallback = '幸存者'): string {
  const cleaned = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, ACCOUNT_DISPLAY_NAME_MAX_LEN);
  return cleaned || fallback;
}

export function validateDisplayName(
  raw: unknown
): { ok: true; displayName: string } | { ok: false; error: string } {
  const cleaned = sanitizeDisplayName(raw, '');
  if (!cleaned) return { ok: false, error: '请输入昵称' };
  if (cleaned.length > ACCOUNT_DISPLAY_NAME_MAX_LEN) {
    return { ok: false, error: `昵称不能超过 ${ACCOUNT_DISPLAY_NAME_MAX_LEN} 个字符` };
  }
  return { ok: true, displayName: cleaned };
}

export function sanitizeCharIndex(raw: unknown, fallback = 0): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 3) return fallback;
  return n;
}

export function isSixDigitCode(raw: unknown): boolean {
  return /^\d{6}$/.test(String(raw ?? '').trim());
}

/** Mask an email address for display in UI (keeps first 2 chars of local part). */
export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at <= 0) return email;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}${'*'.repeat(Math.max(1, local.length - head.length))}@${domain}`;
}

/** Stable storage key used by cloud saves, seats and ownership records for one account. */
export function accountStorageKey(userId: string | number): string {
  const digits = String(userId).replace(/[^a-zA-Z0-9]/g, '');
  return `acct_${digits.padStart(12, '0')}`;
}

export function xpForLevel(level: number): number {
  const clamped = Math.max(1, Math.min(PROFILE_MAX_LEVEL, Math.floor(level)));
  return (clamped - 1) * 100;
}

export function levelForXp(xp: number): number {
  const safeXp = Math.max(0, Math.floor(xp));
  return Math.min(PROFILE_MAX_LEVEL, 1 + Math.floor(safeXp / 100));
}

export function xpRewardForMatch(dayReached: number, won: boolean): number {
  const day = Math.max(1, Math.floor(dayReached));
  return 20 + day * 5 + (won ? 60 : 0);
}
