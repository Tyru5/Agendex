import type { WSContext, WSEvents } from 'hono/ws';

const planNotice = JSON.stringify({ event: 'plan:updated' });

export function createSocketClients(getPlans: () => unknown[]) {
  const clients = new Map<WSContext, boolean>();

  function events(updates: string | undefined): WSEvents {
    // Bun wraps the same socket in a fresh WSContext for close. Keep the open one.
    let client: WSContext;
    return {
      onOpen(_event, ws) {
        client = ws;
        clients.set(client, updates === 'notify');
      },
      onClose() {
        clients.delete(client);
      },
    };
  }

  function send(event: string, getData: () => unknown) {
    let fullMessage: string | undefined;
    for (const [client, notifyOnly] of clients) {
      const message =
        notifyOnly && event === 'plan:updated'
          ? planNotice
          : (fullMessage ??= JSON.stringify({ event, data: getData() }));
      try {
        client.send(message);
      } catch {
        clients.delete(client);
      }
    }
  }

  return {
    events,
    plansChanged: () => send('plan:updated', getPlans),
    broadcast: (event: string, data: unknown) => send(event, () => data),
  };
}
