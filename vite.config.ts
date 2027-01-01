import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createSyncService, handleSyncApiRequest } from './scripts/lib/syncService.mjs';
import { createTileCacheProxy, handleTileCacheRequest } from './scripts/lib/tileCacheProxy.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function frontlineSyncApiPlugin(): Plugin {
  const syncService = createSyncService({ rootDir: __dirname });
  const tileProxy = createTileCacheProxy({ rootDir: __dirname });

  const attachMiddlewares = (middlewares: {
    use: (
      fn: (
        req: import('node:http').IncomingMessage,
        res: import('node:http').ServerResponse,
        next: () => void
      ) => void
    ) => void;
  }) => {
    middlewares.use((req, res, next) => {
      const pathname = (req.url || '/').split('?')[0];
      if (pathname.startsWith('/data/') && pathname.endsWith('.json')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
      if (pathname.startsWith('/api/tile-cache/')) {
        void handleTileCacheRequest(req, res, tileProxy).catch(() => {
          if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end('{"ok":false,"error":"Tile cache proxy error"}');
          }
        });
        return;
      }
      if (pathname === '/api/sync-status' || pathname === '/api/sync-data') {
        void handleSyncApiRequest(req, res, syncService).catch(() => {
          if (!res.headersSent) {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(
              JSON.stringify({
                ok: false,
                syncing: false,
                updated: false,
                previousLatestDate: '',
                latestDate: '',
                snapshotCount: 0,
                addedSnapshots: 0,
                message: '战线同步暂时失败，继续使用当前本地离线缓存',
                syncedAt: new Date().toISOString(),
              })
            );
          }
        });
        return;
      }
      next();
    });
  };

  return {
    name: 'ru-ua-frontline-sync-api',
    configureServer(server) {
      attachMiddlewares(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddlewares(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [react(), frontlineSyncApiPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          maplibre: ['maplibre-gl'],
          turf: [
            '@turf/area',
            '@turf/difference',
            '@turf/union',
            '@turf/length',
            '@turf/simplify',
            '@turf/bbox',
          ],
        },
      },
    },
  },
});
