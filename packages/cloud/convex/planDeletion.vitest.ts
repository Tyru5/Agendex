/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import schema from './schema';

const modules = import.meta.glob('./**/*.ts');
const makeConvex = () => convexTest({ schema, modules, transactionLimits: true });
type TestConvex = ReturnType<typeof makeConvex>;

const VERSION_COUNT = 260;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

async function setup(versionCount = VERSION_COUNT) {
  const t = makeConvex();
  const planId = await t.run(async (ctx) => {
    const now = Date.now();
    await ctx.db.insert('subscriptions', {
      userId: 'owner',
      stripeCustomerId: 'cus_1',
      stripeSubscriptionId: 'sub_1',
      status: 'active',
      plan: 'monthly',
      currentPeriodEnd: now + 1_000_000,
      cancelAtPeriodEnd: false,
      createdAt: now,
      updatedAt: now,
    });
    const id = await ctx.db.insert('plans', {
      ownerId: 'owner',
      agent: 'claude',
      title: 'Large history',
      content: '# Plan',
      format: 'markdown',
      version: VERSION_COUNT,
      createdAt: now,
      updatedAt: now,
    });
    for (let i = 0; i < 3; i++) {
      await ctx.db.insert('shareLinks', {
        planId: id,
        token: `token-${i}`,
        createdBy: 'owner',
        createdAt: now,
      });
    }
    for (let version = 1; version <= versionCount; version++) {
      await ctx.db.insert('planVersions', {
        ownerId: 'owner',
        planId: id,
        version,
        title: 'Large history',
        content: `v${version}`,
        format: 'markdown',
        createdAt: now,
      });
    }
    return id;
  });
  return { t, planId };
}

function relatedCounts(t: TestConvex, planId: Id<'plans'>) {
  return t.run(async (ctx) => ({
    plan: await ctx.db.get(planId),
    shareLinks: (
      await ctx.db
        .query('shareLinks')
        .withIndex('by_plan', (q) => q.eq('planId', planId))
        .collect()
    ).length,
    planVersions: (
      await ctx.db
        .query('planVersions')
        .withIndex('by_plan', (q) => q.eq('planId', planId))
        .collect()
    ).length,
  }));
}

function scheduledCleanups(t: TestConvex) {
  return t.run((ctx) => ctx.db.system.query('_scheduled_functions').collect());
}

test('plan deletion stays bounded and drains large related data in scheduled batches', async () => {
  const { t, planId } = await setup();

  await expect(
    t.mutation(internal.cli.deleteSyncedPlan, { ownerId: 'owner', planId }),
  ).resolves.toBe(true);

  const afterDelete = await relatedCounts(t, planId);
  expect(afterDelete.plan).toBeNull();
  expect(afterDelete.shareLinks).toBe(0);
  // History rows can be ~900 KB each, so they are left to the scheduled continuation.
  expect(afterDelete.planVersions).toBe(VERSION_COUNT);

  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(await relatedCounts(t, planId)).toEqual({ plan: null, shareLinks: 0, planVersions: 0 });
  expect(await scheduledCleanups(t)).toHaveLength(4);
});

test('an empty history and remaining phases need only the initial scheduled cleanup', async () => {
  const { t, planId } = await setup(0);

  await t.mutation(internal.cli.deleteSyncedPlan, { ownerId: 'owner', planId });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(await relatedCounts(t, planId)).toEqual({ plan: null, shareLinks: 0, planVersions: 0 });
  expect(await scheduledCleanups(t)).toHaveLength(1);
});

test('the scheduled continuation never strips data from a plan that still exists', async () => {
  const { t, planId } = await setup();

  await t.mutation(internal.planDeletion.continuePlanRelatedDataCleanup, {
    planId,
    phase: 'shareLinks',
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);

  const counts = await relatedCounts(t, planId);
  expect(counts.plan).not.toBeNull();
  expect(counts.shareLinks).toBe(3);
  expect(counts.planVersions).toBe(VERSION_COUNT);
  expect(await scheduledCleanups(t)).toHaveLength(0);
});

test('a continuation batch of large versions stops at its byte budget', async () => {
  const versionCount = 7;
  const { t, planId } = await setup(versionCount);
  await t.run(async (ctx) => {
    for (const row of await ctx.db
      .query('planVersions')
      .withIndex('by_plan', (q) => q.eq('planId', planId))
      .collect()) {
      await ctx.db.patch(row._id, { content: 'x'.repeat(800_000) });
    }
    await ctx.db.delete(planId);
  });

  await t.mutation(internal.planDeletion.continuePlanRelatedDataCleanup, {
    planId,
    phase: 'planVersions',
  });

  // 4 MiB budget / ~800 KB rows: about 6 rows, far below the 100-row batch size.
  const remaining = (await relatedCounts(t, planId)).planVersions;
  expect(versionCount - remaining).toBe(6);
  expect((await scheduledCleanups(t)).map((job) => job.args)).toEqual([
    [{ planId, phase: 'planVersions' }],
  ]);

  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect((await relatedCounts(t, planId)).planVersions).toBe(0);
  expect(await scheduledCleanups(t)).toHaveLength(2);
});

test.each([1, 100, 101])('mixed cleanup preserves phase order with %i versions', async (count) => {
  const { t, planId } = await setup(count);
  const viewerId = await t.run(async (ctx) => {
    await ctx.db.delete(planId);
    return ctx.db.insert('planViewers', {
      planId,
      viewerKey: 'user:owner',
      views: 1,
      firstViewedAt: Date.now(),
      lastCountedAt: Date.now(),
    });
  });

  await t.mutation(internal.planDeletion.continuePlanRelatedDataCleanup, {
    planId,
    phase: 'shareLinks',
  });

  expect((await relatedCounts(t, planId)).planVersions).toBe(count);
  expect(await t.run((ctx) => ctx.db.get(viewerId))).not.toBeNull();
  expect((await scheduledCleanups(t)).map((job) => job.args)).toEqual([
    [{ planId, phase: 'shareLinks' }],
  ]);

  // The next transaction crosses empty phases, but no second nonempty batch.
  vi.runOnlyPendingTimers();
  await t.finishInProgressScheduledFunctions();
  expect((await relatedCounts(t, planId)).planVersions).toBe(Math.max(0, count - 100));
  expect(await t.run((ctx) => ctx.db.get(viewerId))).not.toBeNull();
  expect((await scheduledCleanups(t)).map((job) => job.args)).toEqual([
    [{ planId, phase: 'shareLinks' }],
    [{ planId, phase: 'planVersions' }],
  ]);

  await t.finishAllScheduledFunctions(vi.runAllTimers);

  expect(await relatedCounts(t, planId)).toEqual({ plan: null, shareLinks: 0, planVersions: 0 });
  expect(await t.run((ctx) => ctx.db.get(viewerId))).toBeNull();
  const scheduled = await scheduledCleanups(t);
  expect(scheduled).toHaveLength(2 + Math.ceil(count / 100));
  // Even the last phase must schedule its own empty confirmation after deleting one row.
  expect(scheduled.at(-1)?.args).toEqual([{ planId, phase: 'planViews' }]);
  expect(scheduled.every((job) => job.state.kind === 'success')).toBe(true);
});
