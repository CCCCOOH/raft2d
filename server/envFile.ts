import fs from 'node:fs';
import path from 'node:path';

/**
 * Minimal zero-dependency `.env` loader (KEY=VALUE per line, `#` comments, optional quotes).
 * Never overrides variables already present in process.env (systemd / shell exports win).
 * Secrets such as SMTP_PASS live only in the server-side `.env` file (git-ignored, chmod 600).
 */
export function loadEnvFile(filePath = path.resolve(process.cwd(), '.env')): number {
  if (!fs.existsSync(filePath)) return 0;
  let loaded = 0;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      let value = trimmed.slice(eq + 1).trim();
      if (
        value.length >= 2 &&
        ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'")))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = value;
        loaded += 1;
      }
    }
  } catch (err) {
    console.error(`[Env] Failed to read ${filePath}:`, err);
  }
  return loaded;
}
