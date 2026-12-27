/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { httpRouter, type FunctionReturnType } from 'convex/server';
import { afterEach, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import { deleteDaemonsHttp, heartbeat } from './cli';
import schema from './schema';
import { emptyTokenTotals } from '../../shared/src/usage/types.ts';

const ownerId = 'alice';
const auth = vi.hoisted(() => ({ exists: true }));
vi.mock('./auth', () => ({
  authComponent: {
    safeGetAuthUser: async () => ({ _id: 'alice' }),
    getAnyUserById: async () => (auth.exists ? { _id: 'alice' } : null),
  },
  createAuth: () => ({ api: { getSession: async () => ({ user: { id: 'alice' } }) } }),
}));
const http = httpRouter();
http.route({ path: '/devices', method: 'DELETE', handler: deleteDaemonsHttp });
http.route({ path: '/heartbeat', method: 'POST', handler: heartbeat });
const modules = { ...import.meta.glob('./**/*.ts'), './http.ts': async () => ({ default: http }) };
const make = () => convexTest({ schema, modules, transactionLimits: true });
afterEach(() => {
  auth.exists = true;
  vi.useRealTimers();
});

function windowFor(key: string, days = 30) {
  return {
    days,
    generatedAt: new Date().toISOString(),
    resolution: 'day',
    buckets: [],
    totals: { ...emptyTokenTotals(), outputTokens: 1 },
    totalTokens: 1,
    costUsd: 1,
    cacheSavingsUsd: 0,
    records: 1,
    sessions: 1,
    unpricedRecords: 0,
    models: [],
    agents: [],
    sources: [],
    scanDurationMs: 0,
    dedupeKeys: [key],
  };
}

test('plain ticks leave legacy usage alone; uploads replace all windows without changing the export', async () => {
  const t = make();
  const laptop = { ownerId, deviceId: 'laptop' };
  const legacy = { '30': windowFor('legacy') };
  const id = await t.run((ctx) =>
    ctx.db.insert('daemonHeartbeats', {
      ...laptop,
      lastSeenAt: Date.now(),
      usageSnapshots: legacy,
      usageUpdatedAt: 123,
    }),
  );
  await t.mutation(internal.cli.upsertHeartbeat, laptop);
  expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({
    usageSnapshots: legacy,
    usageUpdatedAt: 123,
  });
  expect(await t.run((ctx) => ctx.db.query('daemonUsage').first())).toBeNull();
  await t.mutation(internal.cli.upsertHeartbeat, {
    ...laptop,
    ownerId: 'bob',
    usageSnapshots: { '30': windowFor('other') },
  });
  await t.mutation(internal.cli.upsertHeartbeat, {
    ownerId,
    usageSnapshots: { '30': windowFor('anonymous') },
  });
  expect(await t.query(api.cli.getUsage, { days: 30 })).toMatchObject({ records: 2 });

  const fresh = { '7': windowFor('new', 7) };
  await t.mutation(internal.cli.upsertHeartbeat, { ...laptop, usageSnapshots: legacy });
  await t.mutation(internal.cli.upsertHeartbeat, { ...laptop, usageSnapshots: fresh });
  await t.mutation(internal.cli.upsertHeartbeat, { ...laptop, hostname: 'changed' });
  const stored = await t.run((ctx) => ctx.db.get(id));
  if (!stored) throw new Error('lost device');
  const { usageId, ...row } = stored;
  expect(usageId).toBeDefined();
  expect(row).not.toHaveProperty('usageSnapshots');
  expect(row.usageUpdatedAt).toBeGreaterThan(123);
  expect(await t.query(api.cli.getUsage, { days: 30 })).toMatchObject({ records: 1 });
  expect(await t.query(api.cli.getUsage, { days: 7 })).toMatchObject({ records: 1 });
  const page = await t.query(internal.dataExport.listAccountSectionPage, {
    ownerId,
    section: 'heartbeats',
    cursor: null,
  });
  const exported = JSON.parse(page.rowsJson);
  expect(exported).toHaveLength(2);
  expect(exported[0]).toEqual({ ...row, usageSnapshots: fresh });
  expect(exported[1].usageSnapshots['30'].dedupeKeys).toEqual(['anonymous']);

  // An older writer can patch inline without clearing the new reference.
  await t.run((ctx) => ctx.db.patch(id, { usageSnapshots: legacy }));
  expect(await t.query(api.cli.getUsage, { days: 7 })).toBeNull();
  expect(await t.query(api.cli.getUsage, { days: 30 })).toMatchObject({ records: 2 });
  await t.mutation(internal.cli.upsertHeartbeat, { ...laptop, usageSnapshots: fresh });
  expect(await t.run((ctx) => ctx.db.get(id))).toEqual(expect.objectContaining({ usageId }));
  await t.mutation(api.cli.removeDaemon, { deviceId: 'laptop' });
  await t.mutation(internal.cli.upsertHeartbeat, laptop);
  expect(await t.query(api.cli.getUsage, { days: 7 })).toBeNull();
  const foreign = await t.query(internal.cli.getDaemonHeartbeats, { ownerId: 'bob' });
  expect(
    await t.mutation(internal.cli.deleteDaemons, {
      ownerId,
      deviceIds: [],
      recordIds: [foreign[0].recordId, exported[1]._id, exported[1]._id],
    }),
  ).toEqual({ deleted: 1 });
  expect(await t.run((ctx) => ctx.db.query('daemonUsage').unique())).toMatchObject({
    ownerId: 'bob',
  });
});

// Internal storage stress fixture: exceed even the 512,000-byte HTTP cap.
const large = { '30': { ...windowFor('large'), dedupeKeys: Array(2048).fill('x'.repeat(256)) } };

test('HTTP callers cannot assign the owner or payload reference, and sources stay local', async () => {
  const t = make();
  const foreignId = await t.run((ctx) =>
    ctx.db.insert('daemonUsage', { ownerId: 'bob', usageSnapshots: {} }),
  );
  const response = await t.fetch('/heartbeat', {
    method: 'POST',
    body: JSON.stringify({
      ownerId: 'bob',
      deviceId: 'laptop',
      usageId: foreignId,
      usageSnapshots: { '30': { ...windowFor('private'), sources: [{ path: 'secret' }] } },
    }),
  });
  expect(response.status).toBe(200);
  const row = await t.run((ctx) => ctx.db.query('daemonHeartbeats').unique());
  if (!row?.usageId) throw new Error('expected split upload');
  expect(row.ownerId).toBe(ownerId);
  expect(row.usageId).not.toBe(foreignId);
  const id = row.usageId;
  expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({
    ownerId,
    usageSnapshots: { '30': { sources: [] } },
  });
  await t.mutation(api.cli.removeDaemon, { deviceId: 'laptop' });
  expect(await t.run((ctx) => ctx.db.query('daemonUsage').unique())).toMatchObject({
    _id: foreignId,
  });
});

test('a failed bulk removal rolls back earlier device and payload deletions together', async () => {
  const t = convexTest({ schema, modules, transactionLimits: { documentsWritten: 2 } });
  const deviceIds = ['one', 'two'];
  for (const deviceId of deviceIds) {
    await t.mutation(internal.cli.upsertHeartbeat, {
      ownerId,
      deviceId,
      usageSnapshots: { '30': windowFor(deviceId) },
    });
  }
  await expect(
    t.fetch('/devices', {
      method: 'DELETE',
      body: JSON.stringify({ deviceIds }),
    }),
  ).rejects.toThrow(/too many documents/);
  expect(await t.query(api.cli.getUsage, { days: 30 })).toMatchObject({ records: 2 });
});

test('24 large devices fit a single usage query and atomic removal; exports paginate', async () => {
  const t = make();
  await t.mutation(internal.cli.upsertHeartbeat, {
    ownerId,
    usageSnapshots: { '7': windowFor('old', 7) },
  });
  const deviceIds = Array.from({ length: 24 }, (_, i) => `machine-${i}`);
  for (const deviceId of deviceIds) {
    await t.mutation(internal.cli.upsertHeartbeat, { ownerId, deviceId, usageSnapshots: large });
  }
  expect(await t.query(api.cli.getUsage, { days: 30 })).toMatchObject({ records: 1 });
  expect(await t.query(api.cli.getUsage, { days: 7 })).toBeNull();
  await t.mutation(internal.cli.upsertHeartbeat, { ownerId, deviceId: 'missing' });
  await t.mutation(internal.cli.upsertHeartbeat, { ownerId });
  expect(await t.query(api.cli.getUsage, { days: 7 })).toMatchObject({ records: 1 });
  await t.run(async (ctx) => {
    await ctx.runMutation(internal.cli.upsertHeartbeat, { ownerId, deviceId: deviceIds[0] });
    await ctx.runQuery(api.cli.getDaemonStatus, {});
    const metrics = await ctx.meta.getTransactionMetrics();
    expect(metrics.bytesRead.used).toBeLessThan(16_384);
    expect(metrics.bytesWritten.used).toBeLessThan(1024);
  });
  const devices = [];
  let cursor: string | null = null;
  do {
    const page: FunctionReturnType<typeof internal.dataExport.listAccountSectionPage> =
      await t.query(internal.dataExport.listAccountSectionPage, {
        ownerId,
        section: 'heartbeats',
        cursor,
      });
    for (const row of JSON.parse(page.rowsJson)) devices.push(row.deviceId);
    cursor = page.isDone ? null : page.continueCursor;
  } while (cursor);
  expect(devices).toEqual([undefined, ...deviceIds, 'missing']);
  const response = await t.fetch('/devices', {
    method: 'DELETE',
    body: JSON.stringify({ deviceIds }),
  });
  expect(await response.json()).toEqual({ ok: true, deleted: 24 });
  expect(await t.run((ctx) => ctx.db.query('daemonUsage').unique())).toMatchObject({ ownerId });
});

test('large mixed retention batches drain without purging the returning device or another owner', async () => {
  vi.useFakeTimers();
  const t = make();
  const current = { ownerId, deviceId: 'current', usageSnapshots: large };
  await t.mutation(internal.cli.upsertHeartbeat, current);
  await t.mutation(internal.cli.upsertHeartbeat, { ...current, ownerId: 'bob' });
  for (let i = 0; i < 21; i++) {
    const stale = { ...current, deviceId: `stale-${i}` };
    if (i % 2)
      await t.run((ctx) => ctx.db.insert('daemonHeartbeats', { ...stale, lastSeenAt: Date.now() }));
    else await t.mutation(internal.cli.upsertHeartbeat, stale);
  }
  vi.setSystemTime(Date.now() + 8 * 86_400_000);
  for (let i = 0; i < 5; i++) await t.mutation(internal.cli.upsertHeartbeat, current);
  const rows = await t.run((ctx) => ctx.db.query('daemonHeartbeats').collect());
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({ ownerId, deviceId: 'current', lastCleanedAt: Date.now() });
  const usage = await t.run((ctx) => ctx.db.query('daemonUsage').collect());
  expect(usage.map((u) => u._id)).toEqual(rows.map((r) => r.usageId));
});

test('account purge drains detached and attached usage and rejects late heartbeats', async () => {
  vi.useFakeTimers();
  const t = make();
  const upload = { ownerId, usageSnapshots: large };
  await t.mutation(internal.cli.upsertHeartbeat, { ...upload, ownerId: 'bob' });
  for (let i = 0; i < 17; i++)
    await t.mutation(internal.cli.upsertHeartbeat, { ...upload, deviceId: `${i}` });
  const job = await t.run(async (ctx) => {
    const row = await ctx.db
      .query('daemonHeartbeats')
      .withIndex('by_owner', (q) => q.eq('ownerId', ownerId))
      .first();
    if (row) await ctx.db.delete(row._id);
    return ctx.db.insert('accountDeletionJobs', {
      ownerId,
      status: 'deleting',
      phase: 'daemonHeartbeats',
      attempt: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  });
  for (let i = 0; i < 20; i++) {
    await t.mutation(internal.account.runAccountDeletionBatch, { ownerId });
    if ((await t.run((ctx) => ctx.db.get(job)))?.phase !== 'daemonHeartbeats') break;
  }
  expect(await t.run((ctx) => ctx.db.get(job))).toMatchObject({ phase: 'subscriptions' });
  await t.mutation(internal.cli.upsertHeartbeat, upload);
  await t.run((ctx) => ctx.db.delete(job));
  auth.exists = false;
  const response = await t.fetch('/heartbeat', {
    method: 'POST',
    body: JSON.stringify({ deviceId: 'late', usageSnapshots: { '30': windowFor('late') } }),
  });
  expect(response.status).toBe(200);
  expect(await t.run((ctx) => ctx.db.query('daemonHeartbeats').unique())).toMatchObject({
    ownerId: 'bob',
  });
  expect(await t.run((ctx) => ctx.db.query('daemonUsage').unique())).toMatchObject({
    ownerId: 'bob',
  });
});
