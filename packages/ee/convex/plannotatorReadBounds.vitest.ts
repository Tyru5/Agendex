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
const SOURCE_KEY = 'source:/repo/plans/auth.md';

function session(localSession: string, liveness: 'live' | 'ended') {
  return {
    plannotator: {
      kind: 'live-session',
      writebackCapable: liveness === 'live',
      liveness,
      sourcePlanPath: '/repo/plans/auth.md',
      sessionPath: `/tmp/${localSession}.json`,
    },
  };
}

// Twenty ended ~900 KB sessions under one key (~18 MB) used to be collected in
// full, failing the panel query and write-back mutation on Convex's 16 MiB limit.
// `liveFirst` inserts the live row before the ended ones (e.g. old sessions
// backfilled from another device), so insertion order no longer finds it.
async function setup({ liveFirst = false, endedCount = 20 } = {}) {
  const t = convexTest({ schema, modules, transactionLimits: true });
  await t.run(async (ctx) => {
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
  });
  const insert = (localPlanId: string, liveness: 'live' | 'ended', content: string, at: number) =>
    t.run((ctx) =>
      ctx.db.insert('plans', {
        ownerId: 'owner',
        localPlanId,
        agent: 'plannotator',
        title: 'Auth plan',
        content,
        format: 'markdown',
        version: 1,
        createdAt: at,
        updatedAt: at,
        plannotatorContinuityKey: SOURCE_KEY,
        ...(liveness === 'live' ? { plannotatorLive: true } : {}),
        metadata: session(localPlanId, liveness),
      }),
    );
  const ended: Array<Id<'plans'>> = [];
  let liveId: Id<'plans'> | undefined;
  if (liveFirst) liveId = await insert('session-live', 'live', '# Auth', 100);
  for (let i = 0; i < endedCount; i++) {
    ended.push(await insert(`ended-${i}`, 'ended', 'x'.repeat(900_000), i));
  }
  liveId ??= await insert('session-live', 'live', '# Auth', 100);
  const firstEnded = ended.at(liveFirst ? -1 : 0);
  if (!firstEnded) throw new Error('expected ended sessions');
  return { t, firstEnded, liveId, owner: t.withIdentity({ subject: 'owner' }) };
}

test('the write-back panel resolves the live session within the read limit', async () => {
  const { owner, firstEnded, liveId } = await setup();

  const state = await owner.query(api.plannotator.getCanonicalWritebackState, {
    planId: firstEnded,
  });

  expect(state).toMatchObject({ canonicalPlanId: liveId, isLive: true });
});

test('a write-back from an ended session lands on the live one within the read limit', async () => {
  const { t, owner, firstEnded, liveId } = await setup();

  await owner.mutation(api.plannotator.enqueueWriteback, {
    planId: firstEnded,
    feedback: 'Please revise',
  });

  const rows = await t.run((ctx) => ctx.db.query('plannotatorWritebacks').collect());
  expect(rows.map((row) => [row.planId, row.localPlanId])).toEqual([[liveId, 'session-live']]);
});

test('the live session is found even when ended sessions were inserted after it', async () => {
  const { t, owner, firstEnded, liveId } = await setup({ liveFirst: true, endedCount: 6 });

  await expect(
    owner.query(api.plannotator.getCanonicalWritebackState, { planId: firstEnded }),
  ).resolves.toMatchObject({ canonicalPlanId: liveId, isLive: true });

  await owner.mutation(api.plannotator.enqueueWriteback, {
    planId: firstEnded,
    feedback: 'Please revise',
  });
  const rows = await t.run((ctx) => ctx.db.query('plannotatorWritebacks').collect());
  expect(rows.map((row) => row.localPlanId)).toEqual(['session-live']);
});

test('a long supersession chain of large rows cannot hide the live session', async () => {
  const t = convexTest({ schema, modules, transactionLimits: true });
  await t.run(async (ctx) => {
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
  });
  // Seven successive sessions of ~900 KB, each superseded by the next; only the
  // last is live. Following the pointers from the first spends the read budget.
  const ids: Array<Id<'plans'>> = [];
  for (let i = 0; i < 7; i++) {
    const live = i === 6;
    ids.push(
      await t.run((ctx) =>
        ctx.db.insert('plans', {
          ownerId: 'owner',
          localPlanId: `session-${i}`,
          agent: 'plannotator',
          title: 'Auth plan',
          content: 'x'.repeat(900_000),
          format: 'markdown',
          version: 1,
          createdAt: i,
          updatedAt: i,
          plannotatorContinuityKey: SOURCE_KEY,
          ...(live ? { plannotatorLive: true } : {}),
          metadata: session(`session-${i}`, live ? 'live' : 'ended'),
        }),
      ),
    );
  }
  for (let i = 0; i < 6; i++) {
    const [id, next] = [ids[i], ids[i + 1]];
    if (!id || !next) throw new Error('expected chain ids');
    await t.run(async (ctx) => {
      const row = await ctx.db.get(id);
      const metadata = row?.metadata as { plannotator: Record<string, unknown> };
      await ctx.db.patch(id, {
        metadata: { plannotator: { ...metadata.plannotator, supersededByPlanId: next } },
      });
    });
  }
  const [first] = ids;
  const live = ids.at(-1);
  if (!first || !live) throw new Error('expected chain ids');
  const owner = t.withIdentity({ subject: 'owner' });

  await expect(
    owner.query(api.plannotator.getCanonicalWritebackState, { planId: first }),
  ).resolves.toMatchObject({ canonicalPlanId: live, isLive: true });
  await owner.mutation(api.plannotator.enqueueWriteback, { planId: first, feedback: 'Revise' });
  const rows = await t.run((ctx) => ctx.db.query('plannotatorWritebacks').collect());
  expect(rows.map((row) => row.localPlanId)).toEqual(['session-6']);
});

test('superseding a requested live row on write-back clears its live hint', async () => {
  const t = convexTest({ schema, modules });
  await t.run(async (ctx) => {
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
  });
  const insertLive = (localPlanId: string, at: number) =>
    t.run((ctx) =>
      ctx.db.insert('plans', {
        ownerId: 'owner',
        localPlanId,
        agent: 'plannotator',
        title: 'Auth plan',
        content: '# Auth',
        format: 'markdown',
        version: 1,
        createdAt: at,
        updatedAt: at,
        plannotatorContinuityKey: SOURCE_KEY,
        plannotatorLive: true,
        metadata: session(localPlanId, 'live'),
      }),
    );
  const older = await insertLive('session-old', 1);
  const newer = await insertLive('session-new', 2);

  await t
    .withIdentity({ subject: 'owner' })
    .mutation(api.plannotator.enqueueWriteback, { planId: older, feedback: 'Revise' });

  expect((await t.run((ctx) => ctx.db.get(older)))?.plannotatorLive).toBeUndefined();
  expect((await t.run((ctx) => ctx.db.get(newer)))?.plannotatorLive).toBe(true);
});
