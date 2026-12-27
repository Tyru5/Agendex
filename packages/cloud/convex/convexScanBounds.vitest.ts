/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import { authComponent } from './auth';
import {
  approximatePlanBytes,
  OWNER_PLAN_SCAN_MAX_BYTES,
  takeNewestOwnerPlansWithinBudget,
} from './ownerPlanScan';
import schema from './schema';

const modules = import.meta.glob('./**/*.ts');
const DAY_MS = 86_400_000;

test('owner plan scans stop at the byte budget, newest first', async () => {
  const t = convexTest(schema, modules);
  // 40 plans of ~256 KB is ~10 MB: a 2,000-doc cap alone would read all of it.
  const bigContent = 'x'.repeat(256 * 1024);
  await t.run(async (ctx) => {
    for (let i = 0; i < 40; i++) {
      await ctx.db.insert('plans', {
        ownerId: 'owner',
        agent: 'claude',
        title: `Plan ${i}`,
        content: bigContent,
        format: 'markdown',
        version: 1,
        createdAt: i,
        updatedAt: i,
      });
    }
  });

  const scanned = await t.run((ctx) => takeNewestOwnerPlansWithinBudget(ctx, 'owner'));
  const bytes = scanned.reduce((sum, plan) => sum + approximatePlanBytes(plan), 0);

  const [newest] = scanned;
  const oldest = scanned.at(-1);
  if (!newest || !oldest) throw new Error('expected scanned plans');
  expect(scanned.length).toBeLessThan(40);
  expect(scanned.length).toBe(Math.ceil(OWNER_PLAN_SCAN_MAX_BYTES / approximatePlanBytes(newest)));
  expect(bytes - approximatePlanBytes(oldest)).toBeLessThan(OWNER_PLAN_SCAN_MAX_BYTES);
  expect(scanned[0]?.title).toBe('Plan 39');
});

test('owner plan scans still honour the doc cap for small plans', async () => {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    for (let i = 0; i < 12; i++) {
      await ctx.db.insert('plans', {
        ownerId: i < 10 ? 'owner' : 'other',
        agent: 'claude',
        title: `Plan ${i}`,
        content: '# small',
        format: 'markdown',
        version: 1,
        createdAt: i,
        updatedAt: i,
      });
    }
  });
  const scanned = await t.run((ctx) =>
    takeNewestOwnerPlansWithinBudget(ctx, 'owner', { maxDocs: 4 }),
  );
  expect(scanned.map((plan) => plan.title)).toEqual(['Plan 9', 'Plan 8', 'Plan 7', 'Plan 6']);
});

test('heartbeat cleanup deletes only expired rows, in bounded batches, via the lastSeenAt index', async () => {
  const t = convexTest(schema, modules);
  const now = Date.now();
  await t.run(async (ctx) => {
    for (let i = 0; i < 30; i++) {
      await ctx.db.insert('daemonHeartbeats', {
        ownerId: 'alice',
        deviceId: `stale-${i}`,
        lastSeenAt: now - 30 * DAY_MS,
      });
    }
    await ctx.db.insert('daemonHeartbeats', {
      ownerId: 'alice',
      deviceId: 'fresh',
      lastSeenAt: now - DAY_MS,
    });
    await ctx.db.insert('daemonHeartbeats', {
      ownerId: 'bob',
      deviceId: 'bob-stale',
      lastSeenAt: now - 30 * DAY_MS,
    });
  });

  await t.mutation(internal.cli.upsertHeartbeat, { ownerId: 'alice', deviceId: 'current' });
  const count = (ownerId: string) =>
    t.run(
      async (ctx) =>
        (
          await ctx.db
            .query('daemonHeartbeats')
            .withIndex('by_owner', (q) => q.eq('ownerId', ownerId))
            .collect()
        ).length,
    );
  // 30 stale - one batch of 20 deleted; fresh, current and the 10 left remain.
  expect(await count('alice')).toBe(12);
  expect(await count('bob')).toBe(1);

  // A full batch leaves cleanup due, so the next heartbeat drains the rest.
  await t.mutation(internal.cli.upsertHeartbeat, { ownerId: 'alice', deviceId: 'current' });
  expect(await count('alice')).toBe(2);

  const devices = await t.query(internal.cli.getDaemonHeartbeats, { ownerId: 'alice' });
  expect(devices.map((device) => device.deviceId)).toContain('current');
  expect(devices.map((device) => device.deviceId)).toContain('fresh');
});

test('a heartbeat without a deviceId updates only the row that also lacks one', async () => {
  const t = convexTest(schema, modules);
  await t.mutation(internal.cli.upsertHeartbeat, { ownerId: 'alice', deviceId: 'laptop' });
  await t.mutation(internal.cli.upsertHeartbeat, { ownerId: 'alice', hostname: 'legacy' });
  await t.mutation(internal.cli.upsertHeartbeat, { ownerId: 'alice', hostname: 'legacy-2' });

  const rows = await t.run((ctx) => ctx.db.query('daemonHeartbeats').collect());
  expect(rows).toHaveLength(2);
  expect(rows.find((row) => row.deviceId === undefined)?.hostname).toBe('legacy-2');
  expect(rows.find((row) => row.deviceId === 'laptop')?.hostname).toBeUndefined();
});

test('workspace invites ignore history and detect duplicates at capacity', async ({
  onTestFinished,
}) => {
  type User = Awaited<ReturnType<typeof authComponent.getAuthUser>>;
  const auth = vi.spyOn(authComponent, 'getAuthUser').mockResolvedValue({ _id: 'owner' } as User);
  vi.stubEnv('BILLING_ENABLED', '');
  onTestFinished(() => {
    auth.mockRestore();
    vi.unstubAllEnvs();
  });

  // Enough reads for every seat, but not for the invite history of this address.
  const t = convexTest({ schema, modules, transactionLimits: { documentsRead: 8 } });
  const email = 'target@example.test';
  await t.run(async ({ db }) => {
    const invite = { email, emailLc: email, createdAt: 1 };
    await db.insert('workspaceInvites', { ...invite, workspaceOwnerId: 'other', token: 'other' });
    for (let i = 0; i < 20; i++) {
      await db.insert('workspaceInvites', {
        ...invite,
        workspaceOwnerId: 'owner',
        token: `old-${i}`,
        ...(i % 2 ? { acceptedAt: 2 } : { revokedAt: 2 }),
      });
    }
  });

  const invite = (email: string) =>
    t.mutation(api.workspaceMembers.inviteWorkspaceMember, { email });
  for (let i = 0; i < 3; i++) await invite(`other${i}@example.test`);
  await invite(' Target@Example.test ');
  await expect(invite(email)).rejects.toThrow('already pending');
  await expect(invite('extra@example.test')).rejects.toThrow('seat limit reached');
});
