/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import { deletePlanRelatedData } from './planDeletion';
import { VIEW_DEDUPE_WINDOW_MS } from './planViews';
import schema from './schema';

vi.mock('./auth', () => {
  const resolve = async (ctx: {
    auth: { getUserIdentity: () => Promise<{ subject: string } | null> };
  }) => {
    const identity = await ctx.auth.getUserIdentity();
    return identity ? { _id: identity.subject } : null;
  };
  return { authComponent: { getAuthUser: resolve, safeGetAuthUser: resolve } };
});

const modules = import.meta.glob('./**/*.ts');
const VISITOR_A = 'visitorAAAAAAAAAAAAAAAA';
const VISITOR_B = 'visitorBBBBBBBBBBBBBBBB';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

async function setup() {
  const t = convexTest(schema, modules);
  const { planId, shareLinkId } = await t.run(async (ctx) => {
    const now = Date.now();
    await ctx.db.insert('subscriptions', {
      userId: 'alice',
      stripeCustomerId: 'cus_views',
      stripeSubscriptionId: 'sub_views',
      status: 'active',
      plan: 'monthly',
      currentPeriodEnd: now + 365 * 86_400_000,
      cancelAtPeriodEnd: false,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert('workspaceMembers', {
      workspaceOwnerId: 'alice',
      memberId: 'bob',
      email: 'bob@example.com',
      emailLc: 'bob@example.com',
      role: 'member',
      addedAt: now,
    });
    const planId = await ctx.db.insert('plans', {
      ownerId: 'alice',
      agent: 'claude',
      title: 'Viewed plan',
      content:
        '# Rollout plan\n\n1. Add the view counter table.\n2. Record views from the dashboard and share links.\n3. Show counts in the plan header.',
      format: 'markdown',
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    const shareLinkId = await ctx.db.insert('shareLinks', {
      planId,
      token: 'open-token',
      createdBy: 'alice',
      createdAt: now,
    });
    await ctx.db.insert('shareLinks', {
      planId,
      token: 'locked-token',
      createdBy: 'alice',
      createdAt: now,
      passwordHash: 'hash',
    });
    return { planId, shareLinkId };
  });
  const alice = t.withIdentity({ subject: 'alice' });
  const stats = () => alice.query(api.planViews.getPlanViewStats, { planId });
  return { t, planId, shareLinkId, alice, stats };
}

test('owner and workspace views count once per viewer per dedupe window', async () => {
  const { t, planId, alice, stats } = await setup();
  const bob = t.withIdentity({ subject: 'bob' });

  expect(await alice.mutation(api.planViews.recordPlanView, { planId })).toEqual({ counted: true });
  expect(await alice.mutation(api.planViews.recordPlanView, { planId })).toEqual({
    counted: false,
  });
  expect(await bob.mutation(api.planViews.recordPlanView, { planId })).toEqual({ counted: true });

  vi.advanceTimersByTime(VIEW_DEDUPE_WINDOW_MS - 1);
  expect(await alice.mutation(api.planViews.recordPlanView, { planId })).toEqual({
    counted: false,
  });
  vi.advanceTimersByTime(1);
  expect(await alice.mutation(api.planViews.recordPlanView, { planId })).toEqual({ counted: true });

  expect(await stats()).toMatchObject({
    totalViews: 3,
    ownerViews: 2,
    workspaceViews: 1,
    shareViews: 0,
    uniqueViewers: 2,
  });
  // Workspace members read the same totals as the owner.
  expect(await bob.query(api.planViews.getPlanViewStats, { planId })).toMatchObject({
    totalViews: 3,
  });
});

test('the plan list reads counts for viewed plans only, page by page', async () => {
  const { t, planId, alice } = await setup();
  const bob = t.withIdentity({ subject: 'bob' });
  const counts = (who: typeof alice, cursor: string | null = null, numItems = 10) =>
    who.query(api.planViews.listMyPlanViewCounts, { paginationOpts: { numItems, cursor } });
  expect((await counts(alice)).page).toEqual([]);
  await alice.mutation(api.planViews.recordPlanView, { planId });
  await t.mutation(api.planViews.recordSharedPlanView, {
    token: 'open-token',
    visitorId: VISITOR_A,
  });
  expect((await counts(alice)).page).toEqual([{ planId, totalViews: 2 }]);
  // Workspace members list the owner's plans, so they see the same counts.
  expect((await counts(bob)).page).toEqual([{ planId, totalViews: 2 }]);

  // A second viewed plan lands on the next page instead of being dropped.
  const otherPlanId = await t.run((ctx) =>
    ctx.db.insert('plans', {
      ownerId: 'alice',
      agent: 'claude',
      title: 'Second viewed plan',
      content:
        '# Second plan\n\n1. Paginate view counts.\n2. Load every page in the client.\n3. Check the newest plan keeps its count.',
      format: 'markdown',
      version: 1,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }),
  );
  await alice.mutation(api.planViews.recordPlanView, { planId: otherPlanId });
  const first = await counts(alice, null, 1);
  expect(first.isDone).toBe(false);
  const second = await counts(alice, first.continueCursor, 1);
  expect([...first.page, ...second.page].map((row) => row.planId).sort()).toEqual(
    [planId, otherPlanId].sort(),
  );
});

test('outsiders cannot record or read dashboard views', async () => {
  const { t, planId, stats } = await setup();
  const mallory = t.withIdentity({ subject: 'mallory' });
  await expect(mallory.mutation(api.planViews.recordPlanView, { planId })).rejects.toThrow(
    /Access denied/,
  );
  expect(await mallory.query(api.planViews.getPlanViewStats, { planId })).toBeNull();
  expect(await t.query(api.planViews.getPlanViewStats, { planId })).toBeNull();
  expect(await stats()).toMatchObject({ totalViews: 0, lastViewedAt: null });
});

test('share-link views count per visitor and per link; the owner is not a share view', async () => {
  const { t, planId, alice, stats } = await setup();
  const view = (visitorId: string) =>
    t.mutation(api.planViews.recordSharedPlanView, { token: 'open-token', visitorId });

  expect(await view(VISITOR_A)).toEqual({ counted: true });
  expect(await view(VISITOR_A)).toEqual({ counted: false });
  expect(await view(VISITOR_B)).toEqual({ counted: true });
  expect(
    await alice.mutation(api.planViews.recordSharedPlanView, {
      token: 'open-token',
      visitorId: VISITOR_A,
    }),
  ).toEqual({ counted: true });

  expect(await stats()).toMatchObject({
    totalViews: 3,
    shareViews: 2,
    ownerViews: 1,
    uniqueViewers: 3,
  });
  const links = await alice.query(api.sharing.getShareLinks, { planId });
  expect(links.find((link) => link.token === 'open-token')).toMatchObject({ viewCount: 2 });
  expect(links.find((link) => link.token === 'locked-token')).toMatchObject({ viewCount: 0 });
  // Anonymous ids are stored only as a per-plan hash.
  const keys = await t.run(async (ctx) =>
    (await ctx.db.query('planViewers').collect()).map((row) => row.viewerKey),
  );
  expect(keys.some((key) => key.includes(VISITOR_A) || key.includes(VISITOR_B))).toBe(false);
});

test('a workspace member opening a share link counts as a workspace view, not a link view', async () => {
  const { t, planId, alice, stats } = await setup();
  const bob = t.withIdentity({ subject: 'bob' });
  expect(
    await bob.mutation(api.planViews.recordSharedPlanView, {
      token: 'open-token',
      visitorId: VISITOR_A,
    }),
  ).toEqual({ counted: true });
  expect(await stats()).toMatchObject({ totalViews: 1, workspaceViews: 1, shareViews: 0 });
  const links = await alice.query(api.sharing.getShareLinks, { planId });
  expect(links.find((link) => link.token === 'open-token')).toMatchObject({ viewCount: 0 });
});

test('an account being deleted records no new viewer rows', async () => {
  const { t, planId, stats } = await setup();
  await t.run((ctx) =>
    ctx.db.insert('accountDeletionJobs', {
      ownerId: 'bob',
      status: 'deleting',
      phase: 'subscriptions',
      attempt: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }),
  );
  const bob = t.withIdentity({ subject: 'bob' });
  expect(await bob.mutation(api.planViews.recordPlanView, { planId })).toEqual({ counted: false });
  expect(
    await bob.mutation(api.planViews.recordSharedPlanView, {
      token: 'open-token',
      visitorId: VISITOR_A,
    }),
  ).toEqual({ counted: false });
  expect(await t.run((ctx) => ctx.db.query('planViewers').collect())).toEqual([]);
  expect(await stats()).toMatchObject({ totalViews: 0 });
});

test('share views need a live, unlocked link and a well-formed visitor id', async () => {
  const { t, stats } = await setup();
  await expect(
    t.mutation(api.planViews.recordSharedPlanView, {
      token: 'locked-token',
      visitorId: VISITOR_A,
    }),
  ).rejects.toThrow(/Share access proof required/);
  await expect(
    t.mutation(api.planViews.recordSharedPlanView, { token: 'missing', visitorId: VISITOR_A }),
  ).rejects.toThrow(/Invalid or revoked share link/);
  await expect(
    t.mutation(api.planViews.recordSharedPlanView, { token: 'open-token', visitorId: 'x' }),
  ).rejects.toThrow(/Invalid visitor id/);
  expect(await stats()).toMatchObject({ totalViews: 0 });
});

test('revoking a share link removes its counters', async () => {
  const { t, alice, shareLinkId } = await setup();
  await t.mutation(api.planViews.recordSharedPlanView, {
    token: 'open-token',
    visitorId: VISITOR_A,
  });
  await alice.mutation(api.sharing.revokeShareLink, { shareLinkId });
  expect(await t.run((ctx) => ctx.db.query('shareLinkViewStats').collect())).toEqual([]);
});

test('an expiring share link removes its counters', async () => {
  const { t, planId } = await setup();
  await t.mutation(internal.sharing.createShareLinkInternal, {
    planId,
    token: 'day-token',
    createdBy: 'alice',
    expiresIn: '1d',
  });
  await t.mutation(api.planViews.recordSharedPlanView, {
    token: 'day-token',
    visitorId: VISITOR_A,
  });
  expect(await t.run((ctx) => ctx.db.query('shareLinkViewStats').collect())).toHaveLength(1);
  vi.advanceTimersByTime(86_400_000 + 1000);
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await t.run((ctx) => ctx.db.query('shareLinkViewStats').collect())).toEqual([]);
});

test('deleting a plan removes its view rows', async () => {
  const { t, planId, alice } = await setup();
  await alice.mutation(api.planViews.recordPlanView, { planId });
  await t.mutation(api.planViews.recordSharedPlanView, {
    token: 'open-token',
    visitorId: VISITOR_A,
  });
  await t.run(async (ctx) => {
    await deletePlanRelatedData(ctx, { planId });
    await ctx.db.delete(planId);
  });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await t.run((ctx) => ctx.db.query('planViewers').collect())).toEqual([]);
  expect(await t.run((ctx) => ctx.db.query('planViewStats').collect())).toEqual([]);
  expect(await t.run((ctx) => ctx.db.query('shareLinkViewStats').collect())).toEqual([]);
});
