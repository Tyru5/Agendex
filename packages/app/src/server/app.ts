import {
  getAll,
  getIndexablePlans,
  loadOrInitConfig,
  resolveAdapters,
  scan,
  setActiveAdapters,
  startWatching,
} from '@agendex/shared';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { UpgradeWebSocket, WSContext } from 'hono/ws';
import { AUTH_TOKEN, authMiddleware, isAuthToken } from './auth.ts';
import {
  createCorsOriginResolver,
  createStaticSecurityHeaders,
  handleAppError,
} from './http-security.ts';
import { plans, setPlanSourcesWatcherCallback } from './routes/plans.ts';
import { approvals } from './routes/approvals.ts';
import { usage } from './routes/usage.ts';
import { nowPlaying } from './routes/now-playing.ts';

export interface BuildAgendexAppOptions {
  /**
   * Pre-created Hono instance. Required for the Node runtime, where
   * `createNodeWebSocket({ app })` must reference the same app the routes are
   * registered on. Defaults to a fresh `Hono` instance (Bun runtime).
   */
  app?: Hono;
  /** Runtime-specific WebSocket upgrade helper (Bun or Node). */
  upgradeWebSocket: UpgradeWebSocket;
  /**
   * Registers static file serving for the built client. Called last so it acts
   * as the catch-all after API routes. Each runtime supplies its own strategy
   * (Bun's `hono/bun` serveStatic vs a Node fs-based handler).
   */
  mountStatic?: (app: Hono) => void;
  /** Open the interactive adapter selection prompt on startup (TTY only). */
  configureAdapters?: boolean;
}

export interface BuiltAgendexApp {
  app: Hono;
  /** Resolves once config is loaded, the initial scan completed, and watching started. */
  ready: Promise<void>;
  /** Broadcast an event to all connected WebSocket clients. */
  broadcast: (event: string, data: unknown) => void;
  token: string;
}

export function buildAgendexApp(options: BuildAgendexAppOptions): BuiltAgendexApp {
  const { upgradeWebSocket, mountStatic, configureAdapters = false } = options;

  const app = options.app ?? new Hono();
  const clients = new Set<{ send: (data: string) => void }>();

  function broadcast(event: string, data: unknown) {
    if (clients.size === 0) return;
    const msg = JSON.stringify({ event, data });
    for (const client of clients) {
      try {
        client.send(msg);
      } catch {
        clients.delete(client);
      }
    }
  }

  function buildFingerprint(): string {
    return getAll()
      .map((p) => `${p.id}:${p.updatedAt.getTime()}`)
      .sort()
      .join('|');
  }

  app.onError(handleAppError);
  app.use('/api/*', cors({ origin: createCorsOriginResolver() }));

  const ready = loadOrInitConfig({ configureAdapters })
    .then((config) => {
      const activeAdapters = resolveAdapters(config.enabledAdapters);
      setActiveAdapters(activeAdapters);
      console.log(
        `[agendex] enabled adapters (${config.enabledAdapters.length}): ${config.enabledAdapters.join(', ')}`,
      );
      return scan();
    })
    .then(() => {
      const watcherCallback = () => {
        if (clients.size === 0) return;
        broadcast('plan:updated', getIndexablePlans());
      };
      setPlanSourcesWatcherCallback(watcherCallback);
      startWatching(watcherCallback);

      // Fallback polling for environments where fs.watch is unreliable (WSL, network mounts)
      let lastFingerprint = buildFingerprint();
      setInterval(() => {
        void (async () => {
          await scan({ queueIfBusy: false, reuseDiscoveredDirs: true });
          const fp = buildFingerprint();
          if (fp !== lastFingerprint) {
            lastFingerprint = fp;
            watcherCallback();
          }
        })().catch((error) => {
          console.error('[agendex] fallback plan scan failed:', error);
        });
      }, 60_000);
    });

  app.use('/api/*', async (_c, next) => {
    await ready;
    await next();
  });

  app.get(
    '/api/v1/ws',
    (c, next) => {
      const token = new URL(c.req.url).searchParams.get('token');
      if (!isAuthToken(token)) return c.json({ error: 'unauthorized' }, 401);
      return next();
    },
    upgradeWebSocket(() => {
      let client: WSContext | undefined;
      return {
        onOpen(_event, ws) {
          client = ws;
          clients.add(ws);
        },
        onClose() {
          // Bun supplies a new WSContext wrapper for each event.
          if (client) clients.delete(client);
        },
      };
    }),
  );

  app.get('/api/v1/health', (c) => c.json({ ok: true }));
  app.use('/api/*', authMiddleware);
  app.route('/api/v1', plans);
  app.route('/api/v1', usage);
  app.route('/api/v1', approvals);
  app.route('/api/v1', nowPlaying);

  if (mountStatic) {
    // Registered after the API routes, so it only wraps the static catch-all.
    app.use('*', createStaticSecurityHeaders());
    mountStatic(app);
  }

  return { app, ready: ready.then(() => undefined), broadcast, token: AUTH_TOKEN };
}
