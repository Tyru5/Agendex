/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import schema from './schema';

vi.mock('./auth', () => ({
  authComponent: {
    safeGetAuthUser: async (ctx: {
      auth: { getUserIdentity(): Promise<{ subject: string } | null> };
    }) => {
      const identity = await ctx.auth.getUserIdentity();
      return identity ? { _id: identity.subject } : null;
    },
    getAuthUser: async (ctx: {
      auth: { getUserIdentity(): Promise<{ subject: string } | null> };
    }) => {
      const identity = await ctx.auth.getUserIdentity();
      if (!identity) throw new Error('Unauthenticated');
      return { _id: identity.subject };
    },
  },
}));

const modules = import.meta.glob('./**/*.ts');

const PLAN_COUNT = 200;

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    for (const userId of ['owner', 'other']) {
      await ctx.db.insert('subscriptions', {
        userId,
        stripeCustomerId: `cus_${userId}`,
        stripeSubscriptionId: `sub_${userId}`,
        status: 'active',
        plan: 'monthly',
        currentPeriodEnd: now + 1_000_000,
        cancelAtPeriodEnd: false,
        createdAt: now,
        updatedAt: now,
      });
    }
    const tag = (ownerId: string, name: string) =>
      ctx.db.insert('tags', { ownerId, name, nameLc: name, createdAt: now });
    const red = await tag('owner', 'red');
    const blue = await tag('owner', 'blue');
    const foreign = await tag('other', 'red');
    const plans: Array<Id<'plans'>> = [];
    for (let i = 0; i < PLAN_COUNT; i++) {
      const planId = await ctx.db.insert('plans', {
        ownerId: 'owner',
        agent: 'claude',
        title: `Plan ${i}`,
        content: '# Plan',
        format: 'markdown',
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      plans.push(planId);
      if (i % 2 === 0) {
        await ctx.db.insert('planTags', { ownerId: 'owner', planId, tagId: red, createdAt: now });
      }
      if (i % 3 === 0) {
        await ctx.db.insert('planTags', { ownerId: 'owner', planId, tagId: blue, createdAt: now });
      }
    }
    return { red, blue, foreign, plans };
  });
  return { t, ...ids };
}

test('tag filter resolves memberships for more plans than a plan-id query allows', async () => {
  const { t, red, blue, plans } = await setup();
  const owner = t.withIdentity({ subject: 'owner' });

  const result = await owner.query(api.planTags.getPlanTagMembershipsForTags, {
    tagIds: [red, blue],
  });

  const expected = plans.filter((_, i) => i % 2 === 0 || i % 3 === 0);
  expect(Object.keys(result).sort()).toEqual([...expected].sort());
  const [plan0, , , plan3] = plans;
  if (!plan0 || !plan3) throw new Error('expected plans');
  expect(result[plan0]).toEqual(
    [{ _id: red }, { _id: blue }].sort((a, b) => (a._id < b._id ? -1 : 1)),
  );
  expect(result[plan3]).toEqual([{ _id: blue }]);
  expect(expected.length).toBeGreaterThan(100);
});

test('tag filter rejects tags the caller does not own', async () => {
  const { t, red, foreign } = await setup();
  const owner = t.withIdentity({ subject: 'owner' });

  await expect(
    owner.query(api.planTags.getPlanTagMembershipsForTags, { tagIds: [red, foreign] }),
  ).rejects.toThrow('Tag not found');
});
