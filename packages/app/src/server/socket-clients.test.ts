import { expect, mock, test } from 'bun:test';
import { WSContext, type WSEvents } from 'hono/ws';
import { createSocketClients } from './socket-clients.ts';

function connect(events: WSEvents) {
  const messages: string[] = [];
  const context = () =>
    new WSContext({ readyState: 1, send: (msg) => messages.push(String(msg)), close() {} });
  const ws = context();
  events.onOpen?.(new Event('open'), ws);
  return {
    messages,
    close: (freshContext = false) =>
      events.onClose?.(new CloseEvent('close'), freshContext ? context() : ws),
  };
}

test('notify clients receive plan notices without reading the index, even after legacy disconnects', () => {
  const getPlans = mock(() => [{ content: 'plan' }]);
  const sockets = createSocketClients(getPlans);
  const dashboard = connect(sockets.events('notify'));
  sockets.plansChanged();
  expect(getPlans).not.toHaveBeenCalled();
  const legacy = connect(sockets.events(undefined));
  sockets.plansChanged();
  legacy.close(true);
  sockets.plansChanged();
  expect(getPlans).toHaveBeenCalledTimes(1);
  expect(legacy.messages).toHaveLength(1);
  expect(dashboard.messages).toEqual(Array(3).fill('{"event":"plan:updated"}'));
});

test('mixed clients share one full snapshot and receive unrelated events unchanged', () => {
  const toJSON = mock(() => ({ content: 'plan' }));
  const sockets = createSocketClients(() => [{ toJSON }]);
  const legacy = connect(sockets.events(undefined));
  const other = connect(sockets.events('unknown'));
  const dashboard = connect(sockets.events('notify'));
  sockets.plansChanged();
  sockets.broadcast('other', { n: 1 });
  expect(toJSON).toHaveBeenCalledTimes(1);
  const otherMessage = '{"event":"other","data":{"n":1}}';
  expect(legacy.messages).toEqual([
    '{"event":"plan:updated","data":[{"content":"plan"}]}',
    otherMessage,
  ]);
  expect(other.messages).toEqual(legacy.messages);
  expect(dashboard.messages).toEqual(['{"event":"plan:updated"}', otherMessage]);
  dashboard.close();
  sockets.plansChanged();
  expect(dashboard.messages).toHaveLength(2);
  expect(legacy.messages).toHaveLength(3);
});
