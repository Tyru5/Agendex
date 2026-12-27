/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import schema from './schema';

vi.mock('./auth', () => ({
  authComponent: { getAuthUser: async () => ({ _id: 'owner' }) },
}));

const modules = import.meta.glob('./**/*.ts');

async function setup(positions: (number | undefined)[]) {
  const t = convexTest({ schema, modules, transactionLimits: true });
  const { collectionId, ids } = await t.run(async ({ db }) => {
    const base = { ownerId: 'owner', createdAt: 1, updatedAt: 1 };
    await db.insert('subscriptions', {
      userId: base.ownerId,
      stripeCustomerId: 'cus_1',
      stripeSubscriptionId: 'sub_1',
      status: 'active',
      plan: 'monthly',
      currentPeriodEnd: Date.now() + 1_000_000,
      cancelAtPeriodEnd: false,
      createdAt: 1,
      updatedAt: 1,
    });
    const collectionId = await db.insert('collections', { ...base, name: 'A', nameLc: 'a' });
    const ids: Id<'plans'>[] = [];
    for (const position of positions) {
      const planId = await db.insert('plans', {
        ...base,
        agent: 'claude',
        title: `Plan ${ids.length}`,
        content: '# Plan',
        format: 'markdown',
        version: 1,
      });
      ids.push(planId);
      await db.insert('collectionPlans', {
        ownerId: base.ownerId,
        collectionId,
        planId,
        position,
        createdAt: 1,
      });
    }
    return { collectionId, ids };
  });
  const order = () => t.query(api.collections.getPlansInCollection, { collectionId });
  const move = (planId: Id<'plans'>, toIndex: number) =>
    t.run(async (ctx) => {
      await ctx.runMutation(api.collections.moveCollectionPlan, { collectionId, planId, toIndex });
      return (await ctx.meta.getTransactionMetrics()).documentsWritten.used;
    });
  const storedPositions = () =>
    t.run(async ({ db }) => {
      const rows = await db
        .query('collectionPlans')
        .withIndex('by_collection', (q) => q.eq('collectionId', collectionId))
        .take(positions.length);
      return rows.map((row) => row.position);
    });
  return { t, collectionId, ids, order, move, storedPositions };
}

test('moving to the end saves writes without deferring them to the next move', async () => {
  const { t, collectionId, ids, order, move, storedPositions } = await setup([0, 1, 2, 3, 4, 5]);
  const [a, b, c, d, e, f] = ids;
  expect(await move(a, 5)).toBe(1);
  expect(await order()).toEqual([b, c, d, e, f, a]);
  expect(await move(d, 3)).toBe(2);
  expect(await order()).toEqual([b, c, e, d, f, a]);
  expect(await move(a, 5)).toBe(0);
  expect(await move(f, 1)).toBe(4);
  expect(await order()).toEqual([b, f, c, e, d, a]);
  expect(await storedPositions()).toEqual([6, 1, 3, 5, 4, 2]);

  await t.mutation(api.collections.removePlanFromCollection, { collectionId, planId: c });
  expect(await move(b, 4)).toBe(1);
  await t.mutation(api.collections.addPlanToCollection, { collectionId, planId: c });
  expect(await order()).toEqual([f, e, d, a, b, c]);
  expect(await storedPositions()).toEqual([6, 7, 5, 4, 2, 8]);
});

test.each([
  { positions: [1, 2, 3, 4], writes: 1 },
  { positions: [0, 2, 3, 4], writes: 2 },
])('moving up stops at the first gap in $positions', async ({ positions, writes }) => {
  const { ids, order, move, storedPositions } = await setup(positions);
  const [a, b, c, d] = ids;
  expect(await move(d, 0)).toBe(writes);
  expect(await order()).toEqual([d, a, b, c]);
  expect(await storedPositions()).toEqual([1, 2, 3, 0]);
});

test.each([
  [undefined, 1, 5],
  [0, 1, 1],
  [-1, 1, 5],
  [0, 1.5, 5],
  [0, 1, Number.MAX_SAFE_INTEGER],
])('normalizes legacy or invalid positions %s, %s, %s', async (first, second, last) => {
  const { ids, order, move, storedPositions } = await setup([first, second, last]);
  const [a, b, c] = ids;
  expect(await order()).toEqual([a, b, c]);
  await move(a, 2);
  expect(await order()).toEqual([b, c, a]);
  expect(await storedPositions()).toEqual([2, 0, 1]);
});

test('moves use visible indices and keep missing and foreign plans behind owned plans', async () => {
  const { t, ids, order, move, storedPositions } = await setup([0, 1, 2, 3, 4]);
  const [a, missing, b, foreign, c] = ids;
  await t.run(async ({ db }) => {
    await db.delete(missing);
    await db.patch(foreign, { ownerId: 'other' });
  });
  await expect(move(foreign, 2)).rejects.toThrow('Plan not found');
  await expect(move(a, 3)).rejects.toThrow('Position out of range');
  await move(a, 2);
  expect(await order()).toEqual([b, c, a]);
  expect(await storedPositions()).toEqual([2, 3, 0, 4, 1]);
});
