import { afterEach, beforeEach, expect, test } from 'bun:test';
import { api, getPlanList, getReviewList, prefetchDashboardData, setToken } from './api.ts';
import { createOrderedRefresh } from './ordered-refresh.ts';

function createStorage(): Storage {
  const store = new Map<string, string>();

  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key) {
      return store.get(key) ?? null;
    },
    key(index) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key) {
      store.delete(key);
    },
    setItem(key, value) {
      store.set(key, value);
    },
  };
}

const originalFetch = globalThis.fetch;
const originalLocalStorage = globalThis.localStorage;

beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    value: createStorage(),
    configurable: true,
  });
});

afterEach(() => {
  Object.defineProperty(globalThis, 'fetch', {
    value: originalFetch,
    configurable: true,
  });

  if (originalLocalStorage === undefined) {
    Reflect.deleteProperty(globalThis, 'localStorage');
    return;
  }

  Object.defineProperty(globalThis, 'localStorage', {
    value: originalLocalStorage,
    configurable: true,
  });
});

async function expectErrorMessage(call: () => Promise<unknown>, message: string) {
  try {
    await call();
    throw new Error('Expected request to throw');
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe(message);
  }
}

for (const [name, call] of [
  ['addPlanSource', () => api.addPlanSource('/missing')],
  ['removePlanSource', () => api.removePlanSource('/missing')],
] as const) {
  test(`${name} surfaces JSON error messages from the server`, async () => {
    Object.defineProperty(globalThis, 'fetch', {
      value: async () =>
        new Response(JSON.stringify({ error: 'path does not exist: /missing' }), {
          status: 400,
          statusText: 'Bad Request',
          headers: { 'Content-Type': 'application/json' },
        }),
      configurable: true,
    });

    await expectErrorMessage(call, 'path does not exist: /missing');
  });
}

test('updatePlanAnnotationStatus can send writeback without status', async () => {
  localStorage.setItem('agendex_token', 'token-1');

  let requestBody: unknown;
  Object.defineProperty(globalThis, 'fetch', {
    value: async (_url: string, init?: RequestInit) => {
      requestBody = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          id: 'annotation-1',
          type: 'comment',
          status: 'open',
          anchor: {},
          createdAt: 1,
          updatedAt: 2,
          writebackId: 'writeback-1',
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    },
    configurable: true,
  });

  await api.updatePlanAnnotationStatus('plan-1', 'annotation-1', undefined, 'writeback-1');

  expect(requestBody).toEqual({ writebackId: 'writeback-1' });
});

test('getUsage requests summary data for both initial loads and refreshes', async () => {
  const requested: string[] = [];
  Object.defineProperty(globalThis, 'fetch', {
    value: async (url: string) => {
      requested.push(url);
      return Response.json({});
    },
    configurable: true,
  });

  await api.getUsage();
  await api.getUsage(7, true);
  expect(requested).toEqual([
    '/api/v1/usage?summary=1',
    '/api/v1/usage?summary=1&days=7&refresh=1',
  ]);
});

test('only the hidden count requests a single row and excludes restored plans', async () => {
  const requested: string[] = [];
  Object.defineProperty(globalThis, 'fetch', {
    value: async (url: string) => {
      requested.push(url);
      return Response.json({ plans: [{ restored: true }], total: 51, hiddenCount: 50 });
    },
    configurable: true,
  });

  expect(await api.getHiddenPlanCount()).toBe(50);
  await api.getHiddenPlans();
  await api.getHiddenPlans('123:plan');
  expect(requested).toEqual([
    '/api/v1/hidden-plans?limit=1',
    '/api/v1/hidden-plans',
    '/api/v1/hidden-plans?cursor=123%3Aplan',
  ]);
});

test('the dashboard takes over prefetched plan and agent responses instead of refetching', async () => {
  localStorage.setItem('agendex_token', 'token-1');
  const requested: string[] = [];
  Object.defineProperty(globalThis, 'fetch', {
    value: async (url: string) => {
      requested.push(url);
      const body = url.startsWith('/api/v1/plans') ? { plans: [], total: 0 } : [];
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    configurable: true,
  });

  prefetchDashboardData({ sort: 'updatedAt' });
  expect(requested).toEqual(['/api/v1/plans?sort=updatedAt&limit=10000', '/api/v1/agents']);

  await Promise.all([api.getPlans({ sort: 'updatedAt' }), api.getAgents()]);
  expect(requested).toHaveLength(2);

  // A prefetch is handed over once; later calls hit the network again.
  await api.getPlans({ sort: 'updatedAt' });
  expect(requested).toHaveLength(3);
});

test('only the same token and list path can revalidate a claimed prefetch', async () => {
  setToken('first');
  const conditions: (string | null)[] = [];
  const body = { plans: [], total: 0, limit: 10000, offset: 0 };
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async (url: string, init: RequestInit) => {
      if (url.endsWith('/agents')) return Response.json([]);
      const condition = new Headers(init.headers).get('If-None-Match');
      conditions.push(condition);
      expect(init.cache).toBe('no-store');
      return condition
        ? new Response(null, { status: 304 })
        : Response.json(body, { headers: { ETag: '"first"' } });
    },
  });
  const filters = { sort: 'updatedAt' };
  prefetchDashboardData(filters);
  const first = await getPlanList(filters);
  expect(await getPlanList(filters, first)).toBe(first);
  for (const change of [{ sort: 'title' }, { q: 'search' }, { agent: 'codex' }]) {
    expect(await getPlanList({ ...filters, ...change }, first)).not.toBe(first);
  }
  // Independent callers don't receive metadata or use another hook's snapshot.
  expect(await api.getPlans(filters)).toEqual(body);
  prefetchDashboardData(filters);
  setToken('second');
  expect(await getPlanList(filters, first)).not.toBe(first);
  expect(conditions).toEqual([null, '"first"', null, null, null, null, null, null]);
});

test('a dropped response is an error, and a server without validators still replaces the list', async () => {
  setToken('first');
  const conditions: (string | null)[] = [];
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async (_url: string, init: RequestInit) => {
      conditions.push(new Headers(init.headers).get('If-None-Match'));
      switch (conditions.length) {
        case 1:
          return Response.json({ plans: [] }, { headers: { ETag: '"one"' } });
        case 2:
          throw new TypeError('disconnected');
        case 3:
          return new Response(null, { status: 304 });
        default:
          return Response.json({ plans: [{ id: 'two' }] });
      }
    },
  });
  const first = await getPlanList();
  await expectErrorMessage(() => getPlanList({}, first), 'disconnected');
  expect(await getPlanList({}, first)).toBe(first);
  const changed = await getPlanList({}, first);
  expect(changed.data.plans[0]?.id).toBe('two');
  expect(await getPlanList({}, changed)).not.toBe(changed);
  expect(conditions).toEqual([null, '"one"', '"one"', '"one"', null]);
});

test('review validators belong to one caller and token, even across an in-flight 304', async () => {
  setToken('first');
  const conditions: (string | null)[] = [];
  const body = { sessions: [{ status: 'pending' }] };
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async (url: string, init: RequestInit) => {
      expect(url).toBe('/api/v1/review-sessions');
      expect(init.cache).toBe('no-store');
      const condition = new Headers(init.headers).get('If-None-Match');
      conditions.push(condition);
      return condition
        ? new Response(null, { status: 304 })
        : Response.json(body, { headers: { ETag: '"pending"' } });
    },
  });
  const first = await getReviewList();
  expect(await getReviewList(first)).toBe(first);
  expect(await api.getReviewSessions()).toEqual(first.data);
  const poll = getReviewList(first);
  setToken('second');
  await expect(poll).rejects.toThrow('session changed');
  expect(await getReviewList(first)).not.toBe(first);
  expect(conditions).toEqual([null, '"pending"', null, '"pending"', null]);
});

test('a delayed review poll cannot restore a pending decision or its validator', async () => {
  setToken('first');
  const poll = Promise.withResolvers<Response>();
  const conditions: (string | null)[] = [];
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async (_url: string, init: RequestInit) => {
      conditions.push(new Headers(init.headers).get('If-None-Match'));
      if (conditions.length === 2) return poll.promise;
      if (conditions.length === 4) return new Response(null, { status: 304 });
      const status = conditions.length === 1 ? 'pending' : 'approved';
      return Response.json({ sessions: [{ status }] }, { headers: { ETag: `"${status}"` } });
    },
  });
  let current = await getReviewList();
  const { refresh } = createOrderedRefresh(
    () => getReviewList(current),
    (next) => (current = next),
    (error) => {
      throw error;
    },
  );
  const delayed = refresh();
  await refresh();
  expect(current.data.sessions[0]?.status).toBe('approved');
  const decision = current;
  poll.resolve(new Response(null, { status: 304 }));
  await delayed;
  await refresh();
  expect(current).toBe(decision);
  expect(conditions).toEqual([null, '"pending"', '"pending"', '"approved"']);
});

test('an in-flight response for a replaced session cannot populate or expire the new one', async () => {
  for (const status of [200, 401]) {
    setToken('first');
    Object.defineProperty(globalThis, 'fetch', {
      configurable: true,
      value: async () => Response.json({ plans: [] }, { status }),
    });
    const pending = api.getPlans();
    setToken('second');
    await expect(pending).rejects.toThrow(/Local Agendex/);
    expect(localStorage.getItem('agendex_token')).toBe('second');
  }
});

/** Lets pending requests settle before the dashboard asks for them. */
function settle() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test('a prefetch that finished before the dashboard asked is not reused', async () => {
  localStorage.setItem('agendex_token', 'token-1');
  let planRequests = 0;
  Object.defineProperty(globalThis, 'fetch', {
    value: async (url: string) => {
      const body = url.startsWith('/api/v1/plans') ? { plans: [], total: ++planRequests } : [];
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    configurable: true,
  });

  prefetchDashboardData({ sort: 'updatedAt' });
  await settle();

  const res = await api.getPlans({ sort: 'updatedAt' });
  expect(planRequests).toBe(2);
  expect(res.total).toBe(2);
});

test('a prefetch that failed before the dashboard asked is retried', async () => {
  localStorage.setItem('agendex_token', 'token-1');
  let planRequests = 0;
  Object.defineProperty(globalThis, 'fetch', {
    value: async (url: string) => {
      if (url.startsWith('/api/v1/plans') && ++planRequests === 1) {
        return new Response('backend starting', { status: 503, statusText: 'Unavailable' });
      }
      const body = url.startsWith('/api/v1/plans') ? { plans: [], total: planRequests } : [];
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
    configurable: true,
  });

  prefetchDashboardData({ sort: 'updatedAt' });
  await settle();

  const res = await api.getPlans({ sort: 'updatedAt' });
  expect(planRequests).toBe(2);
  expect(res.total).toBe(2);
});

test('dashboard data is not prefetched without a token', () => {
  const requested: string[] = [];
  Object.defineProperty(globalThis, 'fetch', {
    value: async (url: string) => {
      requested.push(url);
      return new Response('[]');
    },
    configurable: true,
  });

  prefetchDashboardData({ sort: 'updatedAt' });

  expect(requested).toEqual([]);
});

test('optional local CLI detection surfaces unauthorized without expiring or reloading cloud session', async () => {
  localStorage.setItem('agendex_token', 'expired-local-token');
  Object.defineProperty(globalThis, 'fetch', {
    value: async () => new Response('{}', { status: 401 }),
    configurable: true,
  });
  // No window/sessionStorage globals exist in this test; a reload or session-expiry write would throw.
  await expectErrorMessage(() => api.getHandoffClis(), 'Local Agendex authentication is required.');
  expect(localStorage.getItem('agendex_token')).toBe('expired-local-token');
});
