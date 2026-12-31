import crypto from 'node:crypto';
import type { Db } from '../db/database.js';
import { consumeRateLimit, getOrCreateServerSecret, withTransaction } from '../db/database.js';
import type { Mailer } from '../mailer.js';
import {
  ACCOUNT_DISPLAY_NAME_MAX_LEN,
  SESSION_TTL_MS,
  VERIFICATION_CODE_TTL_MS,
  VERIFICATION_MAX_ATTEMPTS,
  VERIFICATION_RESEND_COOLDOWN_MS,
  levelForXp,
  normalizeEmail,
  sanitizeCharIndex,
  sanitizeDisplayName,
  validateDisplayName,
  validateEmail,
  validatePassword,
} from '../../src/shared/account.js';
import type { AccountProfile, AuthErrorCode, AuthSession } from '../../src/shared/account.js';
import {
  burnPasswordCheck,
  generateSessionToken,
  generateVerificationCode,
  hashPassword,
  hashSessionToken,
  hashVerificationCode,
  safeEqualHex,
  verifyPasswordHash,
} from './password.js';

export interface AccountServiceOptions {
  db: Db;
  mailer: Mailer | null;
  mailerReason?: string;
  codePepper?: string;
  codeTtlMs?: number;
  resendCooldownMs?: number;
  maxCodeAttempts?: number;
  sessionTtlMs?: number;
  rateLimitWindowMs?: number;
  codeSendLimit?: number;
  ipRateLimit?: number;
  loginMaxFailures?: number;
  loginLockMs?: number;
  now?: () => number;
}

export type AccountResult<T> =
  | ({ ok: true } & T)
  | {
      ok: false;
      status: number;
      code: AuthErrorCode;
      error: string;
      retryAfterMs?: number;
      attemptsRemaining?: number;
    };

interface UserRow {
  id: number;
  email: string;
  password_hash: string;
  email_verified: number;
  verified_at: number | null;
  failed_login_attempts: number;
  locked_until: number | null;
  last_login_at: number | null;
  created_at: number;
  updated_at: number;
}

interface ProfileRow {
  user_id: number;
  email: string;
  email_verified: number;
  verified_at: number | null;
  display_name: string;
  char_index: number;
  level: number;
  xp: number;
  games_played: number;
  wins: number;
  best_day: number;
  total_play_sec: number;
  version: number;
  created_at: number;
  updated_at: number;
}

interface VerificationRow {
  id: number;
  user_id: number;
  email: string;
  purpose: string;
  code_hash: string;
  expires_at: number;
  consumed_at: number | null;
  attempts: number;
  max_attempts: number;
  created_at: number;
}

interface SessionRow {
  session_id: number;
  user_id: number;
  expires_at: number;
  revoked_at: number | null;
  last_seen_at: number;
}

export type SessionResolution =
  | { state: 'ok'; sessionId: number; userId: number; profile: AccountProfile }
  | { state: 'invalid' }
  | { state: 'expired' }
  | { state: 'unverified'; userId: number; email: string };

export class AccountService {
  readonly db: Db;
  readonly mailer: Mailer | null;
  readonly mailerReason: string;
  private readonly codePepper: string;
  private readonly codeTtlMs: number;
  private readonly resendCooldownMs: number;
  private readonly maxCodeAttempts: number;
  private readonly sessionTtlMs: number;
  private readonly rateLimitWindowMs: number;
  private readonly codeSendLimit: number;
  private readonly ipRateLimit: number;
  private readonly loginMaxFailures: number;
  private readonly loginLockMs: number;
  private readonly now: () => number;

  constructor(opts: AccountServiceOptions) {
    this.db = opts.db;
    this.mailer = opts.mailer;
    this.mailerReason = opts.mailerReason ?? '';
    this.now = opts.now ?? (() => Date.now());
    this.codePepper =
      opts.codePepper ||
      getOrCreateServerSecret(this.db, 'auth_code_pepper', () => crypto.randomBytes(32).toString('hex'));
    this.codeTtlMs = Math.max(1_000, opts.codeTtlMs ?? VERIFICATION_CODE_TTL_MS);
    this.resendCooldownMs = Math.max(0, opts.resendCooldownMs ?? VERIFICATION_RESEND_COOLDOWN_MS);
    this.maxCodeAttempts = Math.max(1, opts.maxCodeAttempts ?? VERIFICATION_MAX_ATTEMPTS);
    this.sessionTtlMs = Math.max(60_000, opts.sessionTtlMs ?? SESSION_TTL_MS);
    this.rateLimitWindowMs = Math.max(1_000, opts.rateLimitWindowMs ?? 10 * 60 * 1000);
    this.codeSendLimit = Math.max(1, opts.codeSendLimit ?? 6);
    this.ipRateLimit = Math.max(1, opts.ipRateLimit ?? 40);
    this.loginMaxFailures = Math.max(1, opts.loginMaxFailures ?? 8);
    this.loginLockMs = Math.max(1_000, opts.loginLockMs ?? 15 * 60 * 1000);
  }

  private toProfile(row: ProfileRow): AccountProfile {
    return {
      userId: String(row.user_id),
      email: row.email,
      emailVerified: Number(row.email_verified) === 1,
      displayName: row.display_name,
      charIndex: Number(row.char_index),
      level: Number(row.level),
      xp: Number(row.xp),
      gamesPlayed: Number(row.games_played),
      wins: Number(row.wins),
      bestDay: Number(row.best_day),
      totalPlaySec: Number(row.total_play_sec),
      version: Number(row.version),
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    };
  }

  loadProfile(userId: number | string): AccountProfile | null {
    const row = this.db
      .prepare(
        `SELECT p.user_id, u.email, u.email_verified, u.verified_at,
                p.display_name, p.char_index, p.level, p.xp, p.games_played, p.wins,
                p.best_day, p.total_play_sec, p.version, p.created_at, p.updated_at
           FROM player_profiles p
           JOIN users u ON u.id = p.user_id
          WHERE p.user_id = ?`
      )
      .get(Number(userId)) as ProfileRow | undefined;
    return row ? this.toProfile(row) : null;
  }

  private async sendVerificationEmailStrict(email: string, code: string): Promise<void> {
    if (!this.mailer) {
      throw Object.assign(new Error('MAIL_UNAVAILABLE'), { code: 'MAIL_UNAVAILABLE' });
    }
    const minutes = Math.max(1, Math.round(this.codeTtlMs / 60_000));
    await this.mailer.send({
      to: email,
      subject: '纸片漂流账号邮箱验证',
      text: `你的邮箱验证码是：${code}（${minutes} 分钟内有效）。如果这不是你本人的操作，请忽略本邮件。`,
    });
  }

  private issueVerificationCode(userId: number, email: string, now: number): { code: string; expiresAt: number } {
    const code = generateVerificationCode();
    const codeHash = hashVerificationCode(this.codePepper, email, code);
    const expiresAt = now + this.codeTtlMs;
    withTransaction(this.db, () => {
      this.db
        .prepare(
          'UPDATE email_verifications SET consumed_at = ? WHERE email = ? AND purpose = ? AND consumed_at IS NULL'
        )
        .run(now, email, 'register');
      this.db
        .prepare(
          `INSERT INTO email_verifications
             (user_id, email, purpose, code_hash, expires_at, consumed_at, attempts, max_attempts, created_at)
           VALUES (?, ?, 'register', ?, ?, NULL, 0, ?, ?)`
        )
        .run(userId, email, codeHash, expiresAt, this.maxCodeAttempts, now);
    });
    return { code, expiresAt };
  }

  private async registerOrResend(
    input: { email: string; password: string; displayName: string; ip: string },
    mode: 'register' | 'resend'
  ): Promise<AccountResult<{ requiresVerification: true; email: string; expiresAt: number }>> {
    const now = this.now();
    const emailCheck = validateEmail(input.email);
    if (!emailCheck.ok) {
      return { ok: false, status: 400, code: 'INVALID_EMAIL', error: emailCheck.error };
    }
    const email = emailCheck.email;

    if (mode === 'register') {
      const pwdCheck = validatePassword(input.password);
      if (!pwdCheck.ok) {
        return { ok: false, status: 400, code: 'WEAK_PASSWORD', error: pwdCheck.error };
      }
      const nameCheck = validateDisplayName(input.displayName);
      if (!nameCheck.ok) {
        return { ok: false, status: 400, code: 'INVALID_DISPLAY_NAME', error: nameCheck.error };
      }
      input = { ...input, displayName: nameCheck.displayName };
    }

    const ipBucket = `auth:${mode}:ip:${input.ip || 'local'}`;
    const ipLimit = consumeRateLimit(this.db, ipBucket, this.ipRateLimit, this.rateLimitWindowMs, now);
    if (!ipLimit.allowed) {
      return {
        ok: false,
        status: 429,
        code: 'CODE_RATE_LIMITED',
        error: '操作过于频繁，请稍后再试',
        retryAfterMs: ipLimit.retryAfterMs,
      };
    }

    const existing = this.db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
      | UserRow
      | undefined;

    if (mode === 'register' && existing && Number(existing.email_verified) === 1) {
      return { ok: false, status: 409, code: 'EMAIL_TAKEN', error: '该邮箱已注册，请直接登录' };
    }
    if (mode === 'resend' && !existing) {
      return { ok: false, status: 404, code: 'INVALID_EMAIL', error: '该邮箱尚未注册' };
    }
    if (mode === 'resend' && existing && Number(existing.email_verified) === 1) {
      return { ok: false, status: 409, code: 'EMAIL_TAKEN', error: '该邮箱已完成验证，请直接登录' };
    }

    const sendBucket = `auth:code:send:${email}`;
    const sendLimit = consumeRateLimit(
      this.db,
      sendBucket,
      this.codeSendLimit,
      this.rateLimitWindowMs,
      now
    );
    if (!sendLimit.allowed) {
      return {
        ok: false,
        status: 429,
        code: 'CODE_RATE_LIMITED',
        error: '验证码发送过于频繁，请稍后再试',
        retryAfterMs: sendLimit.retryAfterMs,
      };
    }
    if (this.resendCooldownMs > 0) {
      const latest = this.db
        .prepare(
          'SELECT created_at FROM email_verifications WHERE email = ? AND purpose = ? ORDER BY id DESC LIMIT 1'
        )
        .get(email, 'register') as { created_at: number } | undefined;
      if (latest && now - Number(latest.created_at) < this.resendCooldownMs) {
        return {
          ok: false,
          status: 429,
          code: 'CODE_RATE_LIMITED',
          error: '验证码发送冷却中，请稍后再试',
          retryAfterMs: this.resendCooldownMs - (now - Number(latest.created_at)),
        };
      }
    }

    let userId: number;
    if (existing) {
      userId = Number(existing.id);
      if (mode === 'register') {
        this.db
          .prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
          .run(hashPassword(input.password), now, userId);
      }
      const profile = this.db
        .prepare('SELECT user_id FROM player_profiles WHERE user_id = ?')
        .get(userId) as { user_id: number } | undefined;
      if (!profile) {
        this.db
          .prepare(
            `INSERT INTO player_profiles
               (user_id, display_name, char_index, level, xp, games_played, wins, best_day, total_play_sec, version, created_at, updated_at)
             VALUES (?, ?, 0, 1, 0, 0, 0, 0, 0, 1, ?, ?)`
          )
          .run(userId, sanitizeDisplayName(input.displayName), now, now);
      }
    } else {
      userId = Number(
        withTransaction(this.db, () => {
          const info = this.db
            .prepare(
              `INSERT INTO users (email, password_hash, email_verified, created_at, updated_at)
               VALUES (?, ?, 0, ?, ?)`
            )
            .run(email, hashPassword(input.password), now, now);
          const newId = Number(info.lastInsertRowid);
          this.db
            .prepare(
              `INSERT INTO player_profiles
                 (user_id, display_name, char_index, level, xp, games_played, wins, best_day, total_play_sec, version, created_at, updated_at)
               VALUES (?, ?, 0, 1, 0, 0, 0, 0, 0, 1, ?, ?)`
            )
            .run(newId, sanitizeDisplayName(input.displayName), now, now);
          return newId;
        })
      );
    }

    if (!this.mailer) {
      return {
        ok: false,
        status: 503,
        code: 'MAIL_UNAVAILABLE',
        error: `邮件服务未配置，无法发送验证码（${this.mailerReason || '缺少 SMTP 环境变量'}）`,
      };
    }

    const { code, expiresAt } = this.issueVerificationCode(userId, email, now);
    try {
      await this.sendVerificationEmailStrict(email, code);
    } catch {
      return {
        ok: false,
        status: 502,
        code: 'MAIL_SEND_FAILED',
        error: '验证邮件发送失败，请稍后重试',
      };
    }
    return { ok: true, requiresVerification: true, email, expiresAt };
  }

  register(input: {
    email: string;
    password: string;
    displayName: string;
    ip: string;
  }): Promise<AccountResult<{ requiresVerification: true; email: string; expiresAt: number }>> {
    return this.registerOrResend(input, 'register');
  }

  resendVerification(input: {
    email: string;
    ip: string;
  }): Promise<AccountResult<{ requiresVerification: true; email: string; expiresAt: number }>> {
    return this.registerOrResend(
      { email: input.email, password: '', displayName: '', ip: input.ip },
      'resend'
    );
  }

  verifyEmail(input: {
    email: string;
    code: string;
    ip: string;
    userAgent?: string;
  }): AccountResult<{ session: AuthSession; profile: AccountProfile }> {
    const now = this.now();
    const emailCheck = validateEmail(input.email);
    if (!emailCheck.ok) {
      return { ok: false, status: 400, code: 'INVALID_EMAIL', error: emailCheck.error };
    }
    const email = emailCheck.email;
    const code = String(input.code ?? '').trim();
    if (!/^\d{6}$/.test(code)) {
      return { ok: false, status: 400, code: 'INVALID_CODE', error: '请输入 6 位数字验证码' };
    }

    const verifyIpLimit = consumeRateLimit(
      this.db,
      `auth:verify:ip:${input.ip || 'local'}`,
      this.ipRateLimit,
      this.rateLimitWindowMs,
      now
    );
    if (!verifyIpLimit.allowed) {
      return {
        ok: false,
        status: 429,
        code: 'CODE_RATE_LIMITED',
        error: '验证尝试过于频繁，请稍后再试',
        retryAfterMs: verifyIpLimit.retryAfterMs,
      };
    }

    const row = this.db
      .prepare(
        `SELECT * FROM email_verifications
          WHERE email = ? AND purpose = 'register' AND consumed_at IS NULL
          ORDER BY id DESC LIMIT 1`
      )
      .get(email) as VerificationRow | undefined;

    if (!row) {
      return { ok: false, status: 400, code: 'INVALID_CODE', error: '验证码无效或已使用，请重新获取' };
    }
    if (Number(row.expires_at) <= now) {
      return { ok: false, status: 400, code: 'CODE_EXPIRED', error: '验证码已过期，请重新获取' };
    }
    if (Number(row.attempts) >= Number(row.max_attempts)) {
      return {
        ok: false,
        status: 429,
        code: 'CODE_TOO_MANY_ATTEMPTS',
        error: '验证码错误次数过多，请重新获取',
      };
    }

    const candidateHash = hashVerificationCode(this.codePepper, email, code);
    if (!safeEqualHex(candidateHash, row.code_hash)) {
      this.db
        .prepare('UPDATE email_verifications SET attempts = attempts + 1 WHERE id = ?')
        .run(row.id);
      const attemptsRemaining = Math.max(0, Number(row.max_attempts) - Number(row.attempts) - 1);
      const locked = attemptsRemaining === 0;
      return {
        ok: false,
        status: locked ? 429 : 400,
        code: locked ? 'CODE_TOO_MANY_ATTEMPTS' : 'INVALID_CODE',
        error: locked ? '验证码错误次数过多，请重新获取' : '验证码不正确，请检查后重试',
        attemptsRemaining,
      };
    }

    const userId = Number(row.user_id);
    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    const expiresAt = now + this.sessionTtlMs;
    const profile = withTransaction(this.db, () => {
      this.db
        .prepare('UPDATE email_verifications SET consumed_at = ? WHERE id = ?')
        .run(now, row.id);
      this.db
        .prepare(
          'UPDATE users SET email_verified = 1, verified_at = COALESCE(verified_at, ?), updated_at = ? WHERE id = ?'
        )
        .run(now, now, userId);
      this.db
        .prepare(
          `INSERT INTO sessions (user_id, token_hash, created_at, expires_at, last_seen_at, ip, user_agent)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(userId, tokenHash, now, expiresAt, now, input.ip || '', (input.userAgent || '').slice(0, 200));
      const loaded = this.loadProfile(userId);
      if (!loaded) throw new Error('PROFILE_MISSING_AFTER_VERIFY');
      return loaded;
    });

    return { ok: true, session: { token, expiresAt, profile }, profile };
  }

  login(input: {
    email: string;
    password: string;
    ip: string;
    userAgent?: string;
  }): AccountResult<{ session: AuthSession; profile: AccountProfile }> {
    const now = this.now();
    const emailCheck = validateEmail(input.email);
    if (!emailCheck.ok) {
      return { ok: false, status: 400, code: 'INVALID_EMAIL', error: emailCheck.error };
    }
    const email = emailCheck.email;
    const password = typeof input.password === 'string' ? input.password : '';

    const ipBucket = `auth:login:ip:${input.ip || 'local'}`;
    const ipLimit = consumeRateLimit(this.db, ipBucket, this.ipRateLimit, this.rateLimitWindowMs, now);
    if (!ipLimit.allowed) {
      return {
        ok: false,
        status: 429,
        code: 'CODE_RATE_LIMITED',
        error: '登录尝试过于频繁，请稍后再试',
        retryAfterMs: ipLimit.retryAfterMs,
      };
    }

    const user = this.db.prepare('SELECT * FROM users WHERE email = ?').get(email) as
      | UserRow
      | undefined;
    if (!user) {
      burnPasswordCheck(password);
      return { ok: false, status: 401, code: 'INVALID_CREDENTIALS', error: '邮箱或密码不正确' };
    }
    if (user.locked_until && Number(user.locked_until) > now) {
      return {
        ok: false,
        status: 423,
        code: 'ACCOUNT_LOCKED',
        error: '登录失败次数过多，账号已暂时锁定',
        retryAfterMs: Number(user.locked_until) - now,
      };
    }
    if (!verifyPasswordHash(password, user.password_hash)) {
      const failures = Number(user.failed_login_attempts) + 1;
      const lockedUntil = failures >= this.loginMaxFailures ? now + this.loginLockMs : null;
      this.db
        .prepare(
          'UPDATE users SET failed_login_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?'
        )
        .run(lockedUntil ? 0 : failures, lockedUntil, now, user.id);
      if (lockedUntil) {
        return {
          ok: false,
          status: 423,
          code: 'ACCOUNT_LOCKED',
          error: '登录失败次数过多，账号已暂时锁定',
          retryAfterMs: this.loginLockMs,
        };
      }
      return { ok: false, status: 401, code: 'INVALID_CREDENTIALS', error: '邮箱或密码不正确' };
    }

    const userId = Number(user.id);
    if (Number(user.email_verified) !== 1) {
      return {
        ok: false,
        status: 403,
        code: 'EMAIL_NOT_VERIFIED',
        error: '邮箱尚未验证，请先完成邮箱验证码校验',
      };
    }

    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    const expiresAt = now + this.sessionTtlMs;
    const profile = withTransaction(this.db, () => {
      this.db
        .prepare(
          'UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?'
        )
        .run(now, now, userId);
      this.db
        .prepare(
          `INSERT INTO sessions (user_id, token_hash, created_at, expires_at, last_seen_at, ip, user_agent)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(userId, tokenHash, now, expiresAt, now, input.ip || '', (input.userAgent || '').slice(0, 200));
      const loaded = this.loadProfile(userId);
      if (!loaded) throw new Error('PROFILE_MISSING_AFTER_LOGIN');
      return loaded;
    });

    return { ok: true, session: { token, expiresAt, profile }, profile };
  }

  logout(token: string): boolean {
    const clean = String(token || '').trim();
    if (!clean) return false;
    const info = this.db
      .prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
      .run(this.now(), hashSessionToken(clean));
    return Number(info.changes) > 0;
  }

  resolveToken(rawToken: string | null | undefined): SessionResolution {
    const token = String(rawToken || '').trim();
    if (!/^st_[A-Za-z0-9_-]{20,128}$/.test(token)) return { state: 'invalid' };
    const now = this.now();
    const row = this.db
      .prepare(
        `SELECT s.id AS session_id, s.user_id, s.expires_at, s.revoked_at, s.last_seen_at,
                u.email_verified, u.email
           FROM sessions s
           JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ?`
      )
      .get(hashSessionToken(token)) as
      | (SessionRow & { email_verified: number; email: string })
      | undefined;
    if (!row || row.revoked_at !== null) return { state: 'invalid' };
    if (Number(row.expires_at) <= now) return { state: 'expired' };
    if (Number(row.email_verified) !== 1) {
      return { state: 'unverified', userId: Number(row.user_id), email: row.email };
    }
    if (now - Number(row.last_seen_at) > 60_000) {
      this.db
        .prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?')
        .run(now, row.session_id);
    }
    const profile = this.loadProfile(row.user_id);
    if (!profile) return { state: 'invalid' };
    return {
      state: 'ok',
      sessionId: Number(row.session_id),
      userId: Number(row.user_id),
      profile,
    };
  }

  countActiveSessions(userId: number | string): number {
    const row = this.db
      .prepare(
        'SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?'
      )
      .get(Number(userId), this.now()) as { n: number };
    return Number(row.n);
  }

  pruneExpiredAuth(now = this.now()): void {
    this.db
      .prepare('DELETE FROM sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL')
      .run(now - Math.max(this.sessionTtlMs, 24 * 60 * 60 * 1000));
    this.db
      .prepare('DELETE FROM email_verifications WHERE expires_at <= ? AND created_at <= ?')
      .run(now - 24 * 60 * 60 * 1000, now - 24 * 60 * 60 * 1000);
  }
}

export function profilePatchFromInput(
  input: { displayName?: unknown; charIndex?: unknown },
  current: AccountProfile
): { displayName: string; charIndex: number } {
  const displayName =
    input.displayName === undefined
      ? current.displayName
      : sanitizeDisplayName(input.displayName, current.displayName).slice(
          0,
          ACCOUNT_DISPLAY_NAME_MAX_LEN
        );
  const charIndex =
    input.charIndex === undefined ? current.charIndex : sanitizeCharIndex(input.charIndex, current.charIndex);
  return { displayName, charIndex };
}

export { normalizeEmail, levelForXp };
