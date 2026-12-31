import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runMigrations } from './migrations.js';

export type Db = DatabaseSync;

export interface OpenDatabaseOptions {
  path: string;
  now?: number;
  busyTimeoutMs?: number;
}

export class OptimisticLockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OptimisticLockError';
  }
}

export function openDatabase(opts: OpenDatabaseOptions): Db {
  const dbPath = opts.path;
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(`PRAGMA busy_timeout = ${Math.max(100, opts.busyTimeoutMs ?? 5000)}`);
  if (dbPath !== ':memory:') {
    try {
      db.exec('PRAGMA journal_mode = WAL');
      db.exec('PRAGMA synchronous = NORMAL');
    } catch {
      // Some filesystems refuse WAL; fall back to default journal mode silently.
    }
  }
  runMigrations(db, opts.now ?? Date.now());
  return db;
}

export function withTransaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors so the original error surfaces
    }
    throw err;
  }
}

export function retryOnOptimisticLock<T>(fn: () => T, maxAttempts = 4): T {
  let lastErr: unknown;
  for (let attempt = 0; attempt < Math.max(1, maxAttempts); attempt++) {
    try {
      return fn();
    } catch (err) {
      if (err instanceof OptimisticLockError) {
        lastErr = err;
        continue;
      }
      throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new OptimisticLockError('OPTIMISTIC_LOCK_RETRY_EXHAUSTED');
}

export function getOrCreateServerSecret(db: Db, key: string, generate: () => string): string {
  const row = db.prepare('SELECT value FROM server_meta WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  if (row?.value) return row.value;
  const value = generate();
  db.prepare('INSERT OR IGNORE INTO server_meta (key, value) VALUES (?, ?)').run(key, value);
  const stored = db.prepare('SELECT value FROM server_meta WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return stored?.value ?? value;
}

export function consumeRateLimit(
  db: Db,
  bucketKey: string,
  limit: number,
  windowMs: number,
  now: number
): { allowed: boolean; retryAfterMs: number; remaining: number } {
  const row = db.prepare('SELECT window_start, count FROM rate_limits WHERE bucket_key = ?').get(
    bucketKey
  ) as { window_start: number; count: number } | undefined;
  if (!row || now - Number(row.window_start) >= windowMs) {
    db.prepare(
      'INSERT INTO rate_limits (bucket_key, window_start, count) VALUES (?, ?, 1) ' +
        'ON CONFLICT(bucket_key) DO UPDATE SET window_start = excluded.window_start, count = 1'
    ).run(bucketKey, now);
    return { allowed: true, retryAfterMs: 0, remaining: Math.max(0, limit - 1) };
  }
  const count = Number(row.count);
  if (count >= limit) {
    return {
      allowed: false,
      retryAfterMs: Math.max(0, Number(row.window_start) + windowMs - now),
      remaining: 0,
    };
  }
  db.prepare('UPDATE rate_limits SET count = count + 1 WHERE bucket_key = ?').run(bucketKey);
  return { allowed: true, retryAfterMs: 0, remaining: Math.max(0, limit - count - 1) };
}

export function peekRateLimit(
  db: Db,
  bucketKey: string,
  windowMs: number,
  now: number
): number {
  const row = db.prepare('SELECT window_start FROM rate_limits WHERE bucket_key = ?').get(
    bucketKey
  ) as { window_start: number } | undefined;
  if (!row) return 0;
  return Math.max(0, Number(row.window_start) + windowMs - now);
}
