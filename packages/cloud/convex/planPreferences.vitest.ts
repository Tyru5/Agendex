/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import schema from './schema';

vi.mock('./auth', () => ({
  authComponent: {
    getAuthUser: async (ctx: MutationCtx) => {
      const identity = await ctx.auth.getUserIdentity();
      return identity ? { _id: identity.subject } : null;
    },
  },
}));
const modules = import.meta.glob('./**/*.ts');

async function setup(count: number) {
  const t = convexTest({ schema, modules, transactionLimits: true });
  const owner = t.withIdentity({ subject: 'alice' });
  const planIds = await t.run(async ({ db }) => {
    const ids: Id<'plans'>[] = [];
    for (let i = 0; i < count; i++) {
      const planId = await db.insert('plans', {
        ownerId: 'alice',
        agent: 'omp',
        title: 'Plan',
        content: 'Text',
        format: 'markdown',
        version: 2,
        createdAt: 1000,
        updatedAt: 2000,
      });
      ids.push(planId);
      await db.insert('planPreferences', {
        ownerId: 'alice',
        planId,
        pinned: false,
        createdAt: 1000,
        updatedAt: 1000,
      });
    }
    return ids;
  });
  const mark = (ids: Id<'plans'>[]) =>
    owner.run(async (ctx) => {
      await ctx.runMutation(api.planPreferences.markManySeen, { planIds: ids });
      return ctx.meta.getTransactionMetrics();
    });
  return { t, owner, planIds, mark };
}

test('markManySeen reads only unique targets and updates the newest duplicate, once', async () => {
  const { t, planIds, mark } = await setup(30);
  const [planId, other] = planIds;
  await t.run(({ db }) =>
    db.insert('planPreferences', {
      ownerId: 'alice',
      planId,
      pinned: true,
      lastReadVersion: 1,
      createdAt: 500,
      updatedAt: 500,
    }),
  );
  const args = [...Array<Id<'plans'>>(30).fill(planId), other];
  const first = await mark(args);
  expect(first.documentsRead.used).toBeLessThanOrEqual(6);
  expect(first.documentsWritten.used).toBe(2);
  const rows = await t.run(({ db }) =>
    db
      .query('planPreferences')
      .withIndex('by_owner_plan', (q) => q.eq('ownerId', 'alice').eq('planId', planId))
      .take(3),
  );
  expect(rows).toMatchObject([
    { pinned: false, updatedAt: 1000 },
    { pinned: true, lastReadVersion: 1, lastSeenUpdatedAt: 2000 },
  ]);
  // A retry after a lost response must not refresh either timestamp.
  expect((await mark(args)).documentsWritten.used).toBe(0);
});

test('markManySeen uses a single preference query for a large batch', async () => {
  const { planIds, mark } = await setup(100);
  const metrics = await mark(planIds);
  expect(metrics.databaseQueries.used).toBeLessThanOrEqual(101);
  expect(metrics.documentsWritten.used).toBe(100);
});

test('markManySeen rejects anonymous, mixed-owner and missing plans without partial updates', async () => {
  const { t, owner, planIds } = await setup(2);
  const args = { planIds };
  await expect(t.mutation(api.planPreferences.markManySeen, args)).rejects.toThrow(
    /Unauthenticated/,
  );
  await t.run(({ db }) => db.patch(planIds[1], { ownerId: 'bob' }));
  await expect(owner.mutation(api.planPreferences.markManySeen, args)).rejects.toThrow(
    /Plan not found/,
  );
  await t.run(({ db }) => db.delete(planIds[1]));
  await expect(owner.mutation(api.planPreferences.markManySeen, args)).rejects.toThrow(
    /Plan not found/,
  );
  const rows = await t.run(({ db }) => db.query('planPreferences').take(3));
  expect(rows.map((row) => row.lastSeenUpdatedAt)).toEqual([undefined, undefined]);
});
