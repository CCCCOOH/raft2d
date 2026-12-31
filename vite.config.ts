import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  define: {
    __RAFT_CLIENT_BUILD_ID__: JSON.stringify(String(Date.now())),
  },
  publicDir: false,
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/ws': {
        target: 'ws://127.0.0.1:3000',
        ws: true,
      },
      '/api': {
        target: 'http://127.0.0.1:3000',
      },
      '/health': {
        target: 'http://127.0.0.1:3000',
      },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
});
