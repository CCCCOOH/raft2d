import assert from 'node:assert/strict';
import type WebSocket from 'ws';
import type { MemoryMailer } from '../../server/mailer.js';
import type { AccountProfile } from '../../src/shared/account.js';

export interface TestAccount {
  token: string;
  profile: AccountProfile;
  email: string;
  password: string;
  userId: string;
}

export async function registerAndVerifyAccount(
  baseHttp: string,
  mailer: MemoryMailer,
  opts: { email: string; password?: string; displayName?: string }
): Promise<TestAccount> {
  const password = opts.password ?? 'Raft2dPass9';
  const displayName = opts.displayName ?? '测试船长';
  const regResp = await fetch(`${baseHttp}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: opts.email, password, displayName }),
  });
  const regJson = (await regResp.json()) as { ok?: boolean; error?: string };
  assert.equal(regResp.status, 201, `register failed: ${regJson.error ?? regResp.status}`);
  const code = mailer.lastCodeFor(opts.email);
  assert.ok(code, 'verification mail must contain a 6-digit code');

  const verifyResp = await fetch(`${baseHttp}/api/auth/verify-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: opts.email, code }),
  });
  const verifyJson = (await verifyResp.json()) as {
    ok?: boolean;
    error?: string;
    session?: { token: string; expiresAt: number; profile: AccountProfile };
    profile?: AccountProfile;
  };
  assert.equal(verifyResp.status, 200, `verify failed: ${verifyJson.error ?? verifyResp.status}`);
  assert.ok(verifyJson.session?.token);
  const profile = verifyJson.profile ?? verifyJson.session.profile;
  return {
    token: verifyJson.session.token,
    profile,
    email: opts.email,
    password,
    userId: profile.userId,
  };
}

export function bearer(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

export function wsUrlWithToken(wsUrl: string, token: string): string {
  return `${wsUrl}?token=${encodeURIComponent(token)}`;
}

export function connectWsWithToken(wsUrl: string, token: string): Promise<WebSocket> {
  return openSocket(`${wsUrl}?token=${encodeURIComponent(token)}`);
}

function openSocket(url: string): Promise<WebSocket> {
  // Lazy import so helper stays usable in non-WS tests
  return import('ws').then(
    (mod) =>
      new Promise((resolve, reject) => {
        const ws = new mod.default(url);
        ws.once('open', () => resolve(ws));
        ws.once('error', reject);
      })
  );
}
