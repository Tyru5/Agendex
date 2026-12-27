/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { httpRouter } from 'convex/server';
import { afterEach, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { QueryCtx } from './_generated/server';
import * as auth from './auth';
import { heartbeat } from './cli';
import schema from './schema';

vi.mock('./auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./auth')>()),
  authComponent: {
    safeGetAuthUser: async (ctx: QueryCtx) => {
      const identity = await ctx.auth.getUserIdentity();
      return identity ? { _id: identity.subject } : null;
    },
  },
}));

const modules = import.meta.glob('./**/*.ts');
const http = httpRouter();
http.route({ path: '/api/cli/heartbeat', method: 'POST', handler: heartbeat });

afterEach(() => vi.restoreAllMocks());

test.each([
  { collect: undefined, ip: null, stored: undefined },
  { collect: true, ip: null, stored: undefined },
  { collect: false, ip: null, stored: undefined },
  { collect: true, ip: '192.168.1.2', stored: '192.168.1.2' },
  { collect: false, ip: '192.168.1.2', stored: undefined },
  { collect: undefined, ip: undefined, stored: '192.168.1.1' },
  { collect: false, ip: undefined, stored: undefined },
  { collect: true, ip: 42, stored: '192.168.1.1' },
  { collect: false, ip: 42, stored: undefined },
])('heartbeat persists the expected IP: %j', async ({ collect, ip, stored }) => {
  const t = convexTest(schema, { ...modules, './http.ts': async () => ({ default: http }) });
  vi.spyOn(auth, 'createAuth').mockReturnValue({
    api: { getSession: async () => ({ user: { id: 'alice' } }) },
  } as unknown as ReturnType<typeof auth.createAuth>);
  const id = await t.run(async (ctx) => {
    if (collect !== undefined) {
      await ctx.db.insert('accountPreferences', {
        ownerId: 'alice',
        collectLocalIpAddress: collect,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
    return await ctx.db.insert('daemonHeartbeats', {
      ownerId: 'alice',
      deviceId: 'device',
      lastSeenAt: Date.now(),
      ipAddress: '192.168.1.1',
    });
  });
  const response = await t.fetch('/api/cli/heartbeat', {
    method: 'POST',
    body: JSON.stringify({ deviceId: 'device', ipAddress: ip }),
  });
  expect(response.status).toBe(200);
  const row = await t.run((ctx) => ctx.db.get(id));
  expect(row).not.toBeNull();
  expect(row?.ipAddress).toBe(stored);
});

test('both device lists read the seven-day boundary but not expired heartbeats', async ({
  onTestFinished,
}) => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now());
  onTestFinished(() => clock.mockRestore());
  const cutoff = Date.now() - 7 * 86_400_000;
  const t = convexTest({ schema, modules, transactionLimits: { documentsRead: 1 } });
  await t.run(async ({ db }) => {
    await db.insert('daemonHeartbeats', { ownerId: 'alice', lastSeenAt: cutoff - 1 });
    await db.insert('daemonHeartbeats', { ownerId: 'alice', lastSeenAt: cutoff });
    await db.insert('daemonHeartbeats', { ownerId: 'bob', lastSeenAt: Date.now() });
  });

  const devices = await t.query(internal.cli.getDaemonHeartbeats, { ownerId: 'alice' });
  expect(devices).toMatchObject([{ lastSeenAt: cutoff, deviceId: null }]);
  const alice = t.withIdentity({ subject: 'alice' });
  expect(await alice.query(api.cli.getDaemonStatus)).toEqual({ devices });
  expect(await t.query(api.cli.getDaemonStatus)).toEqual({ devices: [] });
});

test('anonymous heartbeats have removable IDs; deletion is owner-scoped and idempotent', async () => {
  const t = convexTest(schema, modules);
  const { anonymous, alive, foreign } = await t.run(async (ctx) => ({
    anonymous: await ctx.db.insert('daemonHeartbeats', {
      ownerId: 'alice',
      lastSeenAt: Date.now() - 300_000,
    }),
    alive: await ctx.db.insert('daemonHeartbeats', {
      ownerId: 'alice',
      deviceId: 'active',
      lastSeenAt: Date.now(),
    }),
    foreign: await ctx.db.insert('daemonHeartbeats', {
      ownerId: 'bob',
      lastSeenAt: Date.now() - 300_000,
    }),
  }));
  const devices = await t.query(internal.cli.getDaemonHeartbeats, { ownerId: 'alice' });
  expect(devices.find((device) => device.deviceId === null)).toMatchObject({
    recordId: anonymous,
    hostname: null,
    pid: null,
  });
  expect(
    await t.mutation(internal.cli.deleteDaemons, {
      ownerId: 'alice',
      deviceIds: [],
      recordIds: [anonymous, foreign, anonymous, 'invalid-id'],
    }),
  ).toEqual({ deleted: 1 });
  expect(await t.run((ctx) => ctx.db.get(anonymous))).toBeNull();
  expect(await t.run((ctx) => ctx.db.get(alive))).not.toBeNull();
  expect(await t.run((ctx) => ctx.db.get(foreign))).not.toBeNull();
});

test('legacy device-ID deletion remains supported and owner-scoped', async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    for (const ownerId of ['bob', 'alice']) {
      await ctx.db.insert('daemonHeartbeats', {
        ownerId,
        deviceId: 'shared-device-id',
        lastSeenAt: Date.now(),
      });
    }
  });
  expect(
    await t.mutation(internal.cli.deleteDaemons, {
      ownerId: 'alice',
      deviceIds: ['shared-device-id'],
    }),
  ).toEqual({ deleted: 1 });
  expect(await t.query(internal.cli.getDaemonHeartbeats, { ownerId: 'alice' })).toEqual([]);
  expect(await t.query(internal.cli.getDaemonHeartbeats, { ownerId: 'bob' })).toHaveLength(1);
});

test('heartbeats persist launcher and platform for multi-machine status', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.cli.upsertHeartbeat, {
    ownerId: 'alice',
    deviceId: 'windows-device',
    hostname: 'yeet',
    launcher: 'desktop',
    platform: 'win32',
  });
  await t.mutation(internal.cli.upsertHeartbeat, {
    ownerId: 'alice',
    deviceId: 'legacy-device',
    hostname: 'oldbox',
  });

  const devices = await t.query(internal.cli.getDaemonHeartbeats, { ownerId: 'alice' });
  expect(devices.find((device) => device.deviceId === 'windows-device')).toMatchObject({
    hostname: 'yeet',
    launcher: 'desktop',
    platform: 'win32',
  });
  expect(devices.find((device) => device.deviceId === 'legacy-device')).toMatchObject({
    launcher: null,
    platform: null,
  });

  await t.mutation(internal.cli.upsertHeartbeat, {
    ownerId: 'alice',
    deviceId: 'windows-device',
    launcher: 'cli',
  });
  const updated = await t.query(internal.cli.getDaemonHeartbeats, { ownerId: 'alice' });
  expect(updated.find((device) => device.deviceId === 'windows-device')).toMatchObject({
    launcher: 'cli',
    platform: 'win32',
  });
});
