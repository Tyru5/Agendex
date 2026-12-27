/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import schema from './schema';

vi.mock('./auth', () => ({
  authComponent: {
    safeGetAuthUser: async (ctx: {
      auth: { getUserIdentity(): Promise<{ subject: string } | null> };
    }) => {
      const identity = await ctx.auth.getUserIdentity();
      return identity ? { _id: identity.subject, name: identity.subject } : null;
    },
    getAuthUser: async (ctx: {
      auth: { getUserIdentity(): Promise<{ subject: string } | null> };
    }) => {
      const identity = await ctx.auth.getUserIdentity();
      if (!identity) throw new Error('Unauthenticated');
      return { _id: identity.subject, name: identity.subject };
    },
  },
}));

const modules = import.meta.glob('./**/*.ts');
const make = () => convexTest(schema, modules);
type TestConvex = ReturnType<typeof make>;

const REVOKED = /Invalid or revoked share link/;
const PLAN_CONTENT =
  '# Implement authentication\n\n## Steps\n- Update `src/auth.ts` to reject invalid tokens.\n\n## Verification\n- Run bun test for authentication routes.\n\n## Acceptance criteria\n- Invalid tokens return HTTP 401.\n';

async function insertSubscription(t: TestConvex, userId: string, status: 'active' | 'canceled') {
  return t.run(async (ctx) => {
    const now = Date.now();
    return ctx.db.insert('subscriptions', {
      userId,
      stripeCustomerId: `cus_${userId}`,
      stripeSubscriptionId: `sub_${userId}`,
      status,
      plan: 'monthly',
      currentPeriodEnd: now + 1_000_000,
      cancelAtPeriodEnd: false,
      createdAt: now,
      updatedAt: now,
    });
  });
}

async function insertPlan(
  t: TestConvex,
  ownerId: string,
  metadata?: unknown,
): Promise<Id<'plans'>> {
  return t.run(async (ctx) => {
    const now = Date.now();
    return ctx.db.insert('plans', {
      ownerId,
      agent: 'claude',
      title: 'Implement authentication',
      content: PLAN_CONTENT,
      format: 'markdown',
      version: 1,
      createdAt: now,
      updatedAt: now,
      ...(metadata !== undefined ? { metadata } : {}),
    });
  });
}

async function setupLapsedOwner() {
  const t = make();
  const subscriptionId = await insertSubscription(t, 'owner', 'active');
  const planId = await insertPlan(t, 'owner');
  await t.mutation(internal.sharing.createShareLinkInternal, {
    planId,
    token: 'share-token',
    createdBy: 'owner',
  });
  const commentId = await t.run((ctx) =>
    ctx.db.insert('comments', {
      planId,
      authorId: 'viewer',
      authorName: 'Viewer',
      body: 'hello',
      createdAt: Date.now(),
    }),
  );
  // Subscription lapses after the link and comment exist.
  await t.run((ctx) => ctx.db.patch(subscriptionId, { status: 'canceled' }));
  return { t, subscriptionId, planId, commentId, owner: t.withIdentity({ subject: 'owner' }) };
}

test('workspace access falls back to membership when a personal subscription lapses', async () => {
  const t = make();
  const personal = await insertSubscription(t, 'caller', 'active');
  const workspace = await insertSubscription(t, 'owner', 'active');
  await t.run((ctx) =>
    ctx.db.insert('workspaceMembers', {
      workspaceOwnerId: 'owner',
      memberId: 'caller',
      email: 'caller@example.com',
      emailLc: 'caller@example.com',
      role: 'member',
      addedAt: Date.now(),
    }),
  );
  const caller = t.withIdentity({ subject: 'caller' });
  const context = () => caller.query(api.workspaceAccess.getWorkspaceContext, {});
  expect(await context()).toEqual({
    role: 'owner',
    workspaceOwnerId: 'caller',
    canAccessCloud: true,
  });

  await t.run((ctx) => ctx.db.patch(personal, { status: 'canceled' }));
  const membership = { role: 'member', workspaceOwnerId: 'owner' };
  expect(await context()).toEqual({ ...membership, canAccessCloud: true });

  await t.run((ctx) => ctx.db.patch(workspace, { status: 'canceled' }));
  expect(await context()).toEqual({ ...membership, canAccessCloud: false });
});

test('a lapsed owner can still list and revoke share links', async () => {
  const { owner, planId } = await setupLapsedOwner();

  const links = await owner.query(api.sharing.getShareLinks, { planId });
  const [link] = links;
  if (!link) throw new Error('expected a share link');

  await owner.mutation(api.sharing.revokeShareLink, { shareLinkId: link._id });
  expect(await owner.query(api.sharing.getShareLinks, { planId })).toEqual([]);
});

test('a lapsed owner can list and delete comments but not write new ones', async () => {
  const { t, owner, planId, commentId } = await setupLapsedOwner();

  const comments = await owner.query(api.comments.getComments, { planId });
  expect(comments.map((comment) => comment._id)).toEqual([commentId]);
  await expect(owner.mutation(api.comments.addComment, { planId, body: 'new' })).rejects.toThrow(
    /Hosted cloud subscription required/,
  );

  await owner.mutation(api.comments.deleteComment, { commentId });
  expect(await t.run((ctx) => ctx.db.get(commentId))).toBeNull();

  await owner.mutation(api.plans.deletePlan, { planId });
  expect(await t.run((ctx) => ctx.db.get(planId))).toBeNull();
  expect(await t.run((ctx) => ctx.db.query('shareLinks').collect())).toEqual([]);
});

test('cleanup still enforces ownership', async () => {
  const { t, planId } = await setupLapsedOwner();
  const stranger = t.withIdentity({ subject: 'stranger' });
  await insertSubscription(t, 'stranger', 'active');

  await expect(stranger.query(api.sharing.getShareLinks, { planId })).rejects.toThrow(
    /Access denied/,
  );
  await expect(stranger.mutation(api.plans.deletePlan, { planId })).rejects.toThrow(
    /Access denied/,
  );
  const [link] = await t.run((ctx) => ctx.db.query('shareLinks').collect());
  if (!link) throw new Error('expected a share link');
  await expect(
    stranger.mutation(api.sharing.revokeShareLink, { shareLinkId: link._id }),
  ).rejects.toThrow(/Access denied/);
});

test("a lapsed owner's share links stop serving and resume on resubscribe", async () => {
  const { t, subscriptionId, owner, planId } = await setupLapsedOwner();
  const [link] = await owner.query(api.sharing.getShareLinks, { planId });
  if (!link) throw new Error('expected a share link');
  const resolve = () =>
    t.query(internal.sharing.getShareLinkAndPlanInternal, { token: 'share-token' });

  await expect(resolve()).rejects.toThrow(REVOKED);
  await expect(t.query(api.plans.getPlanByShareToken, { token: 'share-token' })).resolves.toEqual({
    unavailable: true,
    reason: 'revoked',
  });

  await t.run((ctx) => ctx.db.patch(subscriptionId, { status: 'active' }));
  await expect(resolve()).resolves.toStrictEqual({ shareLinkId: link._id });
  await expect(
    t.query(api.plans.getPlanByShareToken, { token: 'share-token' }),
  ).resolves.toMatchObject({
    _id: planId,
    title: 'Implement authentication',
    content: PLAN_CONTENT,
  });
});

test('without BILLING_ENABLED, an account without an active subscription keeps every feature', async () => {
  const { t, owner, planId } = await setupLapsedOwner();
  const [link] = await owner.query(api.sharing.getShareLinks, { planId });
  if (!link) throw new Error('expected a share link');
  vi.stubEnv('BILLING_ENABLED', '');
  try {
    expect(await owner.query(api.subscriptions.billingEnabled, {})).toBe(false);
    expect(await owner.query(api.subscriptions.isProUser, {})).toBe(true);
    expect(await owner.query(api.subscriptions.hasCompletedOnboarding, {})).toBe(true);
    await expect(
      t.query(internal.sharing.getShareLinkAndPlanInternal, { token: 'share-token' }),
    ).resolves.toStrictEqual({ shareLinkId: link._id });
    await owner.mutation(api.comments.addComment, { planId, body: 'new' });
  } finally {
    vi.unstubAllEnvs();
  }
  expect(await owner.query(api.subscriptions.billingEnabled, {})).toBe(true);
});

test('deleteMyPlansBySource works without a subscription and resumes from its cursor', async () => {
  const t = make();
  await insertSubscription(t, 'owner', 'canceled');
  const source = { source: 'custom-dir', customDir: '/plans/a' };
  // Interleave matching rows among more non-matching rows than one call scans.
  const matching: Array<Id<'plans'>> = [];
  const others: Array<Id<'plans'>> = [];
  for (let i = 0; i < 60; i++) {
    if (i % 6 === 0) matching.push(await insertPlan(t, 'owner', source));
    else others.push(await insertPlan(t, 'owner', { source: 'custom-dir', customDir: '/b' }));
  }
  const owner = t.withIdentity({ subject: 'owner' });

  let done = false;
  let cursor: number | undefined = 0;
  let calls = 0;
  let deleted = 0;
  while (!done) {
    const result: { deleted: number; done: boolean; cursor?: number } = await owner.mutation(
      api.plans.deleteMyPlansBySource,
      { customDir: '/plans/a/', cursor },
    );
    if (!result.done) {
      // Resumes strictly forward: the cursor never moves backwards.
      expect(result.cursor).toBeDefined();
      if (cursor !== undefined) expect(result.cursor ?? -1).toBeGreaterThanOrEqual(cursor);
    }
    deleted += result.deleted;
    done = result.done;
    cursor = result.cursor;
    calls++;
    expect(calls).toBeLessThan(20);
  }

  expect(deleted).toBe(matching.length);
  const remaining = await t.run((ctx) => ctx.db.query('plans').collect());
  expect(remaining.map((plan) => plan._id).sort()).toEqual([...others].sort());
});

test('deleteMyPlansBySource skips unrelated metadata without reading it', async () => {
  const t = convexTest({ schema, modules, transactionLimits: { bytesRead: 64 * 1024 } });
  const owner = t.withIdentity({ subject: 'owner' });
  const customDir = 'C:/notes';
  // Even one unrelated row can exceed the test's read limit.
  await insertPlan(t, 'owner', { source: 'x'.repeat(900_000), customDir });
  for (const metadata of [
    undefined,
    null,
    'custom-dir',
    { source: ['custom-dir'], customDir },
    { source: { name: 'custom-dir' }, customDir },
    { source: 'adapter', customDir },
    { source: 'custom-dir', customDir: 42 },
  ]) {
    await insertPlan(t, 'owner', metadata);
  }
  const target = { source: 'custom-dir', customDir: 'C:\\notes\\' };
  const foreign = await insertPlan(t, 'other', target);
  const match = await insertPlan(t, 'owner', target);

  await expect(
    owner.mutation(api.plans.deleteMyPlansBySource, { customDir, cursor: 0 }),
  ).resolves.toEqual({ deleted: 1, done: true });
  expect(await t.run((ctx) => ctx.db.get(match))).toBeNull();
  expect(await t.run((ctx) => ctx.db.get(foreign))).not.toBeNull();
  await expect(owner.mutation(api.plans.deleteMyPlansBySource, { customDir })).resolves.toEqual({
    deleted: 0,
    done: true,
  });
});

test('retrying an interrupted source removal from zero only deletes the remaining plans', async () => {
  const t = make();
  const owner = t.withIdentity({ subject: 'owner' });
  const customDir = '/plans/a';
  for (let i = 0; i < 4; i++) await insertPlan(t, 'owner', { source: 'custom-dir', customDir });

  const remove = () => owner.mutation(api.plans.deleteMyPlansBySource, { customDir, cursor: 0 });
  await expect(remove()).resolves.toMatchObject({ deleted: 3, done: false });
  await expect(remove()).resolves.toEqual({ deleted: 1, done: true });
  await expect(remove()).resolves.toEqual({ deleted: 0, done: true });
});

async function drainDeleteBySource(
  owner: ReturnType<TestConvex['withIdentity']>,
  startCursor: number | undefined,
): Promise<{ calls: number; deleted: number; firstScanCursor?: number }> {
  let done = false;
  let cursor = startCursor;
  let calls = 0;
  let deleted = 0;
  let firstScanCursor: number | undefined;
  while (!done) {
    const result: { deleted: number; done: boolean; cursor?: number } = await owner.mutation(
      api.plans.deleteMyPlansBySource,
      { customDir: '/plans/a', cursor },
    );
    if (calls === 0) firstScanCursor = result.cursor;
    deleted += result.deleted;
    done = result.done;
    cursor = startCursor === undefined ? undefined : result.cursor;
    calls++;
    if (calls > 50) throw new Error('deleteMyPlansBySource did not finish');
  }
  return { calls, deleted, firstScanCursor };
}

test('callers without a cursor (older dashboards) still finish', async () => {
  const t = make();
  await insertSubscription(t, 'owner', 'canceled');
  // More non-matching rows up front than one bounded call reads.
  for (let i = 0; i < 40; i++)
    await insertPlan(t, 'owner', { source: 'custom-dir', customDir: '/b' });
  for (let i = 0; i < 4; i++)
    await insertPlan(t, 'owner', { source: 'custom-dir', customDir: '/plans/a' });
  const owner = t.withIdentity({ subject: 'owner' });

  const { deleted } = await drainDeleteBySource(owner, undefined);

  expect(deleted).toBe(4);
  expect(await t.run(async (ctx) => (await ctx.db.query('plans').collect()).length)).toBe(40);
});

test('bounded deleteMyPlansBySource stops at the byte budget before the doc cap', async () => {
  const t = make();
  await insertSubscription(t, 'owner', 'canceled');
  const big = 'x'.repeat(900_000);
  const bigIds: Array<Id<'plans'>> = [];
  await t.run(async (ctx) => {
    for (let i = 0; i < 10; i++) {
      bigIds.push(
        await ctx.db.insert('plans', {
          ownerId: 'owner',
          agent: 'claude',
          title: `Big ${i}`,
          content: big,
          format: 'markdown',
          version: 1,
          createdAt: i,
          updatedAt: i,
          metadata: { source: 'custom-dir', customDir: '/b' },
        }),
      );
    }
  });
  await insertPlan(t, 'owner', { source: 'custom-dir', customDir: '/plans/a' });
  const owner = t.withIdentity({ subject: 'owner' });
  const bigTimes = await t.run(async (ctx) =>
    Promise.all(bigIds.map(async (id) => (await ctx.db.get(id))?._creationTime ?? 0)),
  );

  const { deleted, firstScanCursor } = await drainDeleteBySource(owner, 0);

  // ~4 MB of ~900 KB plans: the first call stops after five, well before ten.
  expect(firstScanCursor).toBe(bigTimes[4]);
  expect(deleted).toBe(1);
});
