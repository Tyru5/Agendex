import { getConfigPath, stopWatchingForShutdown } from '@agendex/shared';
import { createBunWebSocket, serveStatic } from 'hono/bun';
import { buildAgendexApp } from './app.ts';
import { resolveListenHost } from './http-security.ts';
import { cacheControlFor } from './static-cache.ts';

const { upgradeWebSocket, websocket } = createBunWebSocket();
const configureAdapters = process.argv.includes('--configure-adapters');

if (configureAdapters && !(process.stdin.isTTY && process.stdout.isTTY)) {
  console.error(
    '[agendex] startup failed Error: Cannot run --configure-adapters without an interactive TTY. Run this command in a terminal.',
  );
  process.exit(1);
}

const { app, ready } = buildAgendexApp({
  upgradeWebSocket,
  configureAdapters,
  mountStatic: (app) => {
    app.use(
      '/*',
      serveStatic({
        // The dashboard client is built by packages/cloud (`bun run build`).
        root: '../cloud/dist',
        onFound: (path, c) => {
          // `/` resolves to index.html, which must never be cached.
          c.header(
            'Cache-Control',
            path.endsWith('.html') ? 'no-store' : cacheControlFor(c.req.path),
          );
        },
      }),
    );
    app.get(
      '/*',
      serveStatic({
        path: '../cloud/dist/index.html',
        onFound: (_path, c) => {
          c.header('Cache-Control', 'no-store');
        },
      }),
    );
  },
});

ready.catch((err) => {
  console.error('[agendex] startup failed', err);
  process.exit(1);
});

const PORT = parseInt(process.env.PORT ?? '4890', 10);
const HOST = resolveListenHost();

function shutdown() {
  stopWatchingForShutdown();
  process.exit(0);
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

const server = Bun.serve({
  hostname: HOST,
  port: PORT,
  fetch: app.fetch,
  websocket,
});

console.log(`[agendex] listening on ${server.url.href}`);
// A newly generated token is printed once by loadOrCreateToken; never echo it on every start.
console.log(
  process.env.AGENDEX_TOKEN
    ? '[agendex] auth token: from AGENDEX_TOKEN'
    : `[agendex] auth token: saved as "token" in ${getConfigPath()}`,
);
