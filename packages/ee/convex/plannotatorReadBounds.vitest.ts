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
