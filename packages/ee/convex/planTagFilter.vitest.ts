/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { planTagMembershipsById } from '../src/lib/plan-tag-memberships';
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

// Past both the old 100-id cap and Convex's 1,024-key object limit.
const PLAN_COUNT = 1_100;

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
      if (i % 2 === 0 || i < 1_050) {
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

test('tag filter resolves memberships for more plans than one Convex object can hold', async () => {
  const { t, red, blue, plans } = await setup();
  const owner = t.withIdentity({ subject: 'owner' });

  const result = await owner.query(api.planTags.getPlanTagMembershipsForTags, {
    tagIds: [red, blue],
  });
  const byPlan = planTagMembershipsById(result);
  if (!byPlan) throw new Error('expected memberships');

  const redPlans = plans.filter((_, i) => i % 2 === 0 || i < 1_050);
  expect(redPlans.length).toBeGreaterThan(1_024);
  expect(result.find((entry) => entry.tagId === red)?.planIds.sort()).toEqual([...redPlans].sort());
  const expected = plans.filter((_, i) => i % 2 === 0 || i < 1_050 || i % 3 === 0);
  expect([...byPlan.keys()].sort()).toEqual([...expected].sort());
  const [plan0, , , plan3] = plans;
  if (!plan0 || !plan3) throw new Error('expected plans');
  expect(
    byPlan
      .get(plan0)
      ?.map((tag) => tag._id)
      .sort(),
  ).toEqual([red, blue].sort());
  expect(
    byPlan
      .get(plan3)
      ?.map((tag) => tag._id)
      .sort(),
  ).toEqual([red, blue].sort());
});

test('stale, foreign or malformed tag ids from the URL match nothing instead of throwing', async () => {
  const { t, red, foreign } = await setup();
  const owner = t.withIdentity({ subject: 'owner' });
  const deleted = await t.run(async (ctx) => {
    const id = await ctx.db.insert('tags', {
      ownerId: 'owner',
      name: 'gone',
      nameLc: 'gone',
      createdAt: 0,
    });
    await ctx.db.delete(id);
    return id;
  });

  await expect(
    owner.query(api.planTags.getPlanTagMembershipsForTags, {
      tagIds: ['not-a-tag-id', foreign, deleted],
    }),
  ).resolves.toEqual([]);
  const mixed = await owner.query(api.planTags.getPlanTagMembershipsForTags, {
    tagIds: ['not-a-tag-id', red],
  });
  expect(mixed.map((entry) => entry.tagId)).toEqual([red]);
});

test('duplicate or excess tag ids from the URL are trimmed, not rejected', async () => {
  const { t, red } = await setup();
  const owner = t.withIdentity({ subject: 'owner' });
  const result = await owner.query(api.planTags.getPlanTagMembershipsForTags, {
    tagIds: Array.from({ length: 60 }, () => red),
  });
  expect(result.map((entry) => entry.tagId)).toEqual([red]);
});

test('selecting tags whose plans together exceed the row budget fails explicitly', async () => {
  const t = convexTest(schema, modules);
  const tagIds = await t.run(async (ctx) => {
    const now = Date.now();
    await ctx.db.insert('subscriptions', {
      userId: 'owner',
      stripeCustomerId: 'cus_owner',
      stripeSubscriptionId: 'sub_owner',
      status: 'active',
      plan: 'monthly',
      currentPeriodEnd: now + 1_000_000,
      cancelAtPeriodEnd: false,
      createdAt: now,
      updatedAt: now,
    });
    const planId = await ctx.db.insert('plans', {
      ownerId: 'owner',
      agent: 'claude',
      title: 'Plan',
      content: '# Plan',
      format: 'markdown',
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    const ids = [];
    // Each tag is under the per-tag cap; together they pass the 16,000-row budget.
    for (const name of ['a', 'b', 'c']) {
      const tagId = await ctx.db.insert('tags', {
        ownerId: 'owner',
        name,
        nameLc: name,
        createdAt: now,
      });
      for (let i = 0; i < 5_400; i++) {
        await ctx.db.insert('planTags', { ownerId: 'owner', planId, tagId, createdAt: now });
      }
      ids.push(tagId);
    }
    return ids;
  });
  const owner = t.withIdentity({ subject: 'owner' });

  await expect(
    owner.query(api.planTags.getPlanTagMembershipsForTags, { tagIds: tagIds.slice(0, 2) }),
  ).resolves.toHaveLength(2);
  await expect(owner.query(api.planTags.getPlanTagMembershipsForTags, { tagIds })).rejects.toThrow(
    /Too many tagged plans selected/,
  );
}, 120_000);
