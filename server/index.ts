import { createRaftServer } from './serverApp.js';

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
