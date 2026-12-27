/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { afterEach, expect, test, vi } from 'vitest';
import schema from './schema';

vi.mock('./auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./auth')>()),
  createAuth: () => ({
    options: {},
    api: { getSession: async () => ({ user: { id: 'owner' } }) },
  }),
}));

const modules = import.meta.glob('./**/*.ts');
afterEach(() => vi.unstubAllEnvs());

test('sync strips opted-out IPs without losing sibling metadata and retains opted-in IPs', async () => {
  vi.stubEnv('BILLING_ENABLED', '0');
  vi.stubEnv('BETTER_AUTH_ENVIRONMENT', 'development');
  for (const collectLocalIpAddress of [false, true]) {
    const t = convexTest(schema, modules);
    await t.run((ctx) =>
      ctx.db.insert('accountPreferences', {
        ownerId: 'owner',
        collectLocalIpAddress,
        createdAt: 1,
        updatedAt: 1,
      }),
    );
    const response = await t.fetch('/api/cli/sync', {
      method: 'POST',
      body: JSON.stringify({
        localPlanId: 'privacy-fixture',
        agent: 'claude',
        title: 'Plan sync privacy',
        content: '# Implementation\n\n1. Validate input.\n2. Preserve metadata.\n3. Test sync.',
        format: 'markdown',
        metadata: {
          sibling: 'keep',
          agendexSync: { hostname: 'fixture', ipAddress: '192.0.2.1' },
        },
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
    const plans = await t.run((ctx) => ctx.db.query('plans').collect());
    expect(plans).toHaveLength(1);
    expect(plans[0]?.metadata.sibling).toBe('keep');
    expect(plans[0]?.metadata.agendexSync).toEqual({
      hostname: 'fixture',
      ...(collectLocalIpAddress ? { ipAddress: '192.0.2.1' } : {}),
    });
  }
});
