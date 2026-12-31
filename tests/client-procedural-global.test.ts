import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  ACCOUNT_CACHE_PREFIX,
  AccountClient,
  LEGACY_CLIENT_KEYS,
  PROFILE_CACHE_PREFIX,
  SESSION_STORAGE_KEY,
  type StorageLike,
} from '../src/client/auth/accountClient.js';
import {
  createProceduralIcon,
  getProceduralIconSpec,
  listProceduralIconNames,
} from '../src/client/ui/proceduralIcons.js';
import {
  drawAccountEmblem,
  drawSeaBackdrop,
  drawWoodPanelTexture,
  mulberry32,
} from '../src/client/proceduralAssets.js';
import type { AccountProfile, AuthSession } from '../src/shared/account.js';

class FakeStorage implements StorageLike {
  private map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  keys(): string[] {
    return Array.from(this.map.keys());
  }
}

function makeProfile(userId: string, email: string, displayName: string): AccountProfile {
  return {
    userId,
    email,
    emailVerified: true,
    displayName,
    charIndex: 0,
    level: 1,
    xp: 0,
    gamesPlayed: 0,
    wins: 0,
    bestDay: 0,
    totalPlaySec: 0,
    version: 1,
    createdAt: 1,
    updatedAt: 1,
  };
}

function makeSession(token: string, profile: AccountProfile): AuthSession {
  return { token, expiresAt: Date.now() + 60_000, profile };
}

test('AccountClient clears cached game/profile data on account switch and hydrates from server snapshots', () => {
  const storage = new FakeStorage();
  const client = new AccountClient();
  const profileA = makeProfile('1', 'a@example.com', '账号甲');
  const profileB = makeProfile('2', 'b@example.com', '账号乙');
  const sessionA = makeSession('st_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', profileA);
  const sessionB = makeSession('st_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', profileB);

  // Seed cached entries + legacy keys
  storage.setItem(`${ACCOUNT_CACHE_PREFIX}worlds_1`, '["w1"]');
  storage.setItem(`${ACCOUNT_CACHE_PREFIX}room_1`, '{"room":"ABCD"}');
  storage.setItem(LEGACY_CLIENT_KEYS[1]!, '{"name":"旧缓存"}');

  assert.equal(client.applySession(sessionA, storage), false);
  const stored = storage.getItem(SESSION_STORAGE_KEY);
  assert.ok(stored && stored.includes(sessionA.token));
  assert.ok(storage.getItem(`${PROFILE_CACHE_PREFIX}1`));
  assert.equal(storage.getItem(`${ACCOUNT_CACHE_PREFIX}worlds_1`), '["w1"]', 'first bind keeps existing cache until switch');

  // Switch account: all cached game/profile keys are cleared, new account hydrated
  const switched = client.applySession(sessionB, storage);
  assert.equal(switched, true);
  assert.equal(storage.getItem(`${ACCOUNT_CACHE_PREFIX}worlds_1`), null);
  assert.equal(storage.getItem(`${ACCOUNT_CACHE_PREFIX}room_1`), null);
  assert.equal(storage.getItem(`${PROFILE_CACHE_PREFIX}1`), null);
  assert.equal(storage.getItem(LEGACY_CLIENT_KEYS[1]!), null);
  assert.deepEqual(client.readCachedProfile(storage), profileB);

  // Hydrate from server snapshot updates cache + session
  const snapshot: AccountProfile = { ...profileB, displayName: '服务端乙', gamesPlayed: 4, version: 7 };
  client.hydrateProfile(storage, snapshot);
  assert.equal(client.profile?.displayName, '服务端乙');
  assert.equal(client.session?.profile.gamesPlayed, 4);
  const cached = JSON.parse(storage.getItem(`${PROFILE_CACHE_PREFIX}2`)!) as AccountProfile;
  assert.equal(cached.version, 7);

  // profileSync for another account is ignored
  assert.equal(client.handleProfileSync({ ...profileA, displayName: '串号' }), false);
  assert.equal(client.handleProfileSync(snapshot), true);
  assert.equal(client.profile?.displayName, '服务端乙');

  // Restoring a persisted session read from storage
  const client2 = new AccountClient();
  const restored = client2.loadSession(storage);
  assert.equal(restored?.token, sessionB.token);
  assert.equal(client2.getActiveUserId(), '2');

  // Logout clears session and every cache entry
  client2.clearSession(storage);
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), null);
  assert.equal(storage.getItem(`${PROFILE_CACHE_PREFIX}2`), null);
  assert.equal(storage.keys().some((k) => k.startsWith(ACCOUNT_CACHE_PREFIX)), false);
});

test('createProceduralIcon builds inline SVG DOM shapes for every registered icon without external references', () => {
  const names = listProceduralIconNames();
  assert.ok(names.length >= 20);
  for (const name of ['anchor', 'cloud', 'lock', 'mail', 'shieldCheck', 'user', 'warning', 'switch']) {
    assert.ok(names.includes(name as (typeof names)[number]), `icon ${name} missing`);
  }
  for (const name of names) {
    const spec = getProceduralIconSpec(name);
    assert.equal(spec.viewBox, '0 0 24 24');
    assert.ok(spec.shapes.length > 0, `${name} must define shapes`);
    const serialized = JSON.stringify(spec);
    assert.equal(serialized.includes('href'), false, `${name} must not reference external resources`);
    assert.equal(serialized.includes('url('), false);
    assert.equal(serialized.includes('<image'), false);
    for (const shape of spec.shapes) {
      assert.equal(['path', 'circle', 'rect', 'line', 'polyline', 'ellipse'].includes(shape.tag), true);
    }
  }

  // Minimal DOM stub to verify SVG nodes are created via createElementNS
  interface StubEl {
    tag: string;
    ns: string;
    attrs: Record<string, string>;
    children: StubEl[];
    textContent: string;
    classList: { add: (c: string) => void };
    setAttribute: (k: string, v: string) => void;
    appendChild: (c: StubEl) => void;
  }
  const makeEl = (ns: string, tag: string): StubEl => ({
    tag,
    ns,
    attrs: {},
    children: [],
    textContent: '',
    classList: { add: () => {} },
    setAttribute(k: string, v: string) {
      this.attrs[k] = v;
    },
    appendChild(c: StubEl) {
      this.children.push(c);
    },
  });
  const previousDocument = (globalThis as unknown as { document?: unknown }).document;
  (globalThis as unknown as { document?: unknown }).document = {
    createElementNS: (ns: string, tag: string) => makeEl(ns, tag),
    createElement: (tag: string) => makeEl('html', tag),
  };
  try {
    const svg = createProceduralIcon('anchor', { size: 22, title: '锚' }) as unknown as StubEl;
    assert.equal(svg.tag, 'svg');
    assert.equal(svg.ns, 'http://www.w3.org/2000/svg');
    assert.equal(svg.attrs.viewBox, '0 0 24 24');
    assert.equal(svg.attrs.width, '22');
    assert.equal(svg.attrs['aria-hidden'], 'false');
    assert.ok(svg.children.length >= 1);
    assert.equal(svg.children[0]!.tag, 'title');
    assert.equal(svg.children[0]!.textContent, '锚');
    assert.equal(
      svg.children.some((c) => c.tag === 'image' || c.tag === 'use' || 'href' in c.attrs),
      false
    );
  } finally {
    (globalThis as unknown as { document?: unknown }).document = previousDocument;
  }
});

test('Procedural Canvas 2D generators draw pixels in code and never load external images', () => {
  const gradient = { addColorStop: () => {} };
  const ctx = {
    fillStyle: '',
    imageSmoothingEnabled: false,
    fillRectCount: 0,
    fillRect(x: number, y: number, w: number, h: number) {
      assert.ok(Number.isFinite(x) && Number.isFinite(y) && w > 0 && h > 0);
      this.fillRectCount += 1;
    },
    createLinearGradient: () => gradient,
    drawImage: () => {
      throw new Error('Procedural generators must not draw external images');
    },
  };
  drawWoodPanelTexture(ctx as unknown as CanvasRenderingContext2D, 96, 48, 7);
  assert.ok(ctx.fillRectCount > 50, 'wood texture should paint many procedural pixels');

  ctx.fillRectCount = 0;
  drawSeaBackdrop(ctx as unknown as CanvasRenderingContext2D, 120, 80, 9);
  assert.ok(ctx.fillRectCount > 50);

  ctx.fillRectCount = 0;
  drawAccountEmblem(ctx as unknown as CanvasRenderingContext2D, 48, 3);
  assert.ok(ctx.fillRectCount > 30);

  const r1 = mulberry32(1234);
  const r2 = mulberry32(1234);
  const seq1 = Array.from({ length: 6 }, () => r1());
  const seq2 = Array.from({ length: 6 }, () => r2());
  assert.deepEqual(seq1, seq2, 'procedural PRNG must be deterministic');
  for (const v of seq1) assert.ok(v >= 0 && v < 1);
});

function walkFiles(dir: string, out: string[]): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
}

test('Global rules: zero emojis, zero external image/icon/font assets, zero hardcoded SMTP secrets', () => {
  const root = process.cwd();
  const skipDirs = new Set([
    'node_modules',
    '.git',
    'dist',
    'dist-server',
    'dist-tests',
    'artifacts',
    'data',
  ]);
  const files: string[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.name === '.DS_Store') continue;
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) walkFiles(path.join(root, entry.name), files);
    } else {
      files.push(path.join(root, entry.name));
    }
  }
  const textExts = new Set([
    '.ts',
    '.tsx',
    '.js',
    '.mjs',
    '.css',
    '.html',
    '.md',
    '.py',
    '.json',
    '.sql',
    '.sh',
  ]);
  const scannedAll = files.filter((f) => {
    const base = path.basename(f);
    if (base === '.deploy.env' || (base.startsWith('.env') && !base.endsWith('.example'))) return false;
    if (base === 'package-lock.json') return false;
    return textExts.has(path.extname(f).toLowerCase()) || base.endsWith('.env.example');
  });
  const scanned = scannedAll.filter((f) => path.basename(f) !== 'client-procedural-global.test.ts');
  assert.ok(scanned.length > 30, 'static scan must cover project sources');

  // 1. Zero emoji / pictographic symbols anywhere in source, docs, tests, seeds
  const emojiRe =
    /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{25A0}-\u{25FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{20E3}]/u;
  const emojiHits: string[] = [];
  for (const file of scannedAll) {
    const rel = path.relative(root, file);
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (emojiRe.test(line)) emojiHits.push(`${rel}:${idx + 1}`);
    });
  }
  assert.deepEqual(emojiHits, [], `emoji/pictographic symbols found: ${emojiHits.join(', ')}`);

  // 2. Zero external image / icon / font imports or asset references
  const assetExt = '(?:png|jpe?g|webp|gif|ico|bmp|svg|woff2?|ttf|otf|eot)';
  const importRe = new RegExp(
    `(?:import|export)[^;\\n]*from\\s*['"][^'"]+\\.${assetExt}['"]|require\\(\\s*['"][^'"]+\\.${assetExt}['"]\\s*\\)`,
    'i'
  );
  const cssUrlRe = new RegExp(`url\\(\\s*['"]?(?!data:)[^)]*\\.${assetExt}`, 'i');
  const externalRe = /fonts\.googleapis|font-awesome|fontawesome|material-icons|cdnjs|unpkg|jsdelivr|iconfont/i;
  const imgTagRe = /<img\b|new\s+Image\s*\(/;
  const assetHits: string[] = [];
  for (const file of scanned) {
    const rel = path.relative(root, file);
    const content = fs.readFileSync(file, 'utf8');
    content.split(/\r?\n/).forEach((line, idx) => {
      const isDocOrTest = /\.(md)$/.test(rel);
      if (isDocOrTest) return;
      if (
        importRe.test(line) ||
        cssUrlRe.test(line) ||
        externalRe.test(line) ||
        imgTagRe.test(line) ||
        /@font-face/i.test(line) ||
        /<img\b/i.test(line)
      ) {
        assetHits.push(`${rel}:${idx + 1}`);
      }
    });
  }
  assert.deepEqual(assetHits, [], `external asset/icon/font references found: ${assetHits.join(', ')}`);

  // No image/font binaries may live under src/ or server/
  const forbiddenFiles: string[] = [];
  for (const dir of ['src', 'server']) {
    const list: string[] = [];
    walkFiles(path.join(root, dir), list);
    for (const f of list) {
      if (new RegExp(`\\.${assetExt}$`, 'i').test(f)) forbiddenFiles.push(path.relative(root, f));
    }
  }
  assert.deepEqual(forbiddenFiles, [], `asset files must not exist in source tree: ${forbiddenFiles.join(', ')}`);

  // 3. Zero hardcoded SMTP secrets / authorization codes
  // Matches literal assignments only; env expansions such as "${SMTP_PASS:-}" are allowed.
  const secretRe = new RegExp(
    `(?:^|[^A-Za-z0-9_])(?:SMTP_PASS|MAIL_PASSWORD|SMTP_AUTH_CODE|AUTH_CODE_PEPPER|API_KEY|SECRET_KEY)\\s*[:=]\\s*['"](?![$\\s])[^'"]+['"]|(?:process\\.env\\.SMTP_PASS\\s*=)|(?:授权码\\s*[:=]\\s*[A-Za-z0-9]{8,})`
  );
  const secretHits: string[] = [];
  for (const file of scanned) {
    const rel = path.relative(root, file);
    if (/\.(md)$/.test(rel)) continue;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (secretRe.test(line)) secretHits.push(`${rel}:${idx + 1}`);
    });
  }
  assert.deepEqual(secretHits, [], `hardcoded mail secrets found: ${secretHits.join(', ')}`);

  // Mailer module must source credentials from environment variables only
  const mailerSrc = fs.readFileSync(path.join(root, 'server', 'mailer.ts'), 'utf8');
  for (const envKey of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM']) {
    assert.ok(mailerSrc.includes(envKey), `mailer.ts must read ${envKey}`);
  }
});
