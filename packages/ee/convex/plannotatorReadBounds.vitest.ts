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
async function setup() {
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
        metadata: session(localPlanId, liveness),
      }),
    );
  const ended: Array<Id<'plans'>> = [];
  for (let i = 0; i < 20; i++)
    ended.push(await insert(`ended-${i}`, 'ended', 'x'.repeat(900_000), i));
  const liveId = await insert('session-live', 'live', '# Auth', 100);
  const [firstEnded] = ended;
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
