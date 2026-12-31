import path from 'node:path';
import { createRaftServer } from './serverApp.js';
import { loadEnvFile } from './envFile.js';

const LOADED_ENV_VARS = loadEnvFile(path.resolve(process.cwd(), '.env'));

const ENABLE_DEBUG_TOOLS =
  process.env.ENABLE_DEBUG_TOOLS === 'true' ||
  (process.env.ENABLE_DEBUG_TOOLS !== 'false' && process.env.NODE_ENV !== 'production');
const LOW_SPEC_MODE = process.env.LOW_SPEC_MODE === 'true';
const WS_DEFLATE_ENABLED = process.env.WS_DEFLATE !== 'false';

const app = createRaftServer();

app
  .start()
  .then(({ port }) => {
    console.log(
      `Raft2D server listening on http://localhost:${port} (debug=${ENABLE_DEBUG_TOOLS}, lowSpec=${LOW_SPEC_MODE}, deflate=${WS_DEFLATE_ENABLED})`
    );
    if (LOADED_ENV_VARS > 0) {
      console.log(`[Env] Loaded ${LOADED_ENV_VARS} variable(s) from .env`);
    }
    if (app.accounts.mailer) {
      console.log(`[Auth] SMTP mailer ready (${app.accounts.mailer.kind})`);
    } else {
      console.warn(`[Auth] Mailer not configured: ${app.accounts.mailerReason}`);
    }
  })
  .catch((err) => {
    console.error('Failed to start Raft2D server:', err);
    process.exit(1);
  });

function flushAllAndExit(): void {
  app
    .close()
    .catch(() => {})
    .finally(() => {
      process.exit(0);
    });
}

process.on('SIGINT', flushAllAndExit);
process.on('SIGTERM', flushAllAndExit);
