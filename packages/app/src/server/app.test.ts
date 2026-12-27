import { expect, spyOn, test } from 'bun:test';
import * as shared from '@agendex/shared';
import { createBunWebSocket } from 'hono/bun';
import { buildAgendexApp } from './app.ts';
import * as routes from './routes/plans.ts';

test('plan updates build a payload only while a socket is connected', async () => {
  const config = spyOn(shared, 'loadOrInitConfig').mockResolvedValue({
    configVersion: shared.CURRENT_CONFIG_VERSION,
    enabledAdapters: [],
    customPlanDirs: [],
  });
  const adapters = spyOn(shared, 'setActiveAdapters').mockImplementation(() => {});
  const scan = spyOn(shared, 'scan').mockResolvedValue(undefined);
  const sources = spyOn(routes, 'setPlanSourcesWatcherCallback').mockImplementation(() => {});
  const watch = spyOn(shared, 'startWatching').mockImplementation(() => {});
  const payload = spyOn(shared, 'getIndexablePlans').mockReturnValue([]);
  const interval = spyOn(globalThis, 'setInterval');
  const { upgradeWebSocket, websocket } = createBunWebSocket();
  const built = buildAgendexApp({ upgradeWebSocket });
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: built.app.fetch, websocket });
  try {
    await built.ready;
    const notify = watch.mock.calls[0]?.[0];
    if (!notify) throw new Error('Missing watcher callback');
    notify([]);
    expect(payload).not.toHaveBeenCalled();

    const socket = new WebSocket(`ws://127.0.0.1:${server.port}/api/v1/ws?token=${built.token}`);
    const message = await new Promise((resolve, reject) => {
      socket.onopen = () => notify([]);
      socket.onerror = reject;
      socket.onmessage = (event) => resolve(JSON.parse(event.data));
    });
    expect(message).toEqual({ event: 'plan:updated', data: [] });
    await new Promise<void>((resolve) => {
      socket.onclose = () => resolve();
      socket.close();
    });
    payload.mockClear();
    notify([]);
    expect(payload).not.toHaveBeenCalled();
  } finally {
    await server.stop(true);
    const timer = interval.mock.results[0];
    if (timer?.type === 'return') clearInterval(timer.value);
    for (const spy of [config, adapters, scan, sources, watch, payload, interval])
      spy.mockRestore();
  }
});
