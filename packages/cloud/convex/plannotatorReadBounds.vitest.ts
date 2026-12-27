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
  const sweep = () =>
    t.mutation(internal.plannotator.markExpiredWritebacks, { ownerId: 'owner', now: Date.now() });
  expect(await sweep()).toEqual({ expired: 0, pendingRowsRead: 0 });

  await owner.mutation(api.plannotator.enqueueWriteback, {
    planId: firstEnded,
    feedback: 'Please revise',
  });

  // Zero expirations alone must not make the daemon skip a live job.
  expect(await sweep()).toEqual({ expired: 0, pendingRowsRead: 1 });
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

async function subscribedT(transactionLimits = false) {
  const t = convexTest({ schema, modules, transactionLimits });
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
  return t;
}

test.each([
  { overlap: 'session path', newerPlans: 4, inBudget: true },
  { overlap: 'label only', newerPlans: 4, inBudget: true },
  { overlap: 'label only', newerPlans: 5, inBudget: false },
])(
  'panel and sync respect the owner cutoff for $overlap with $newerPlans newer large plans',
  async ({ overlap, newerPlans, inBudget }) => {
    const t = await subscribedT(true);
    const owner = t.withIdentity({ subject: 'owner' });
    const plan = {
      ownerId: 'owner',
      agent: 'plannotator',
      title: 'Auth plan',
      content: '# Auth',
      format: 'markdown',
    };
    const row = { ...plan, version: 1, createdAt: 1, updatedAt: 1 };
    const live = {
      ...session('current', 'live').plannotator,
      reviewId: 'current-review',
      ...(overlap === 'label only' ? { project: 'repo', label: 'review', mode: 'annotate' } : {}),
    };
    const { legacy, ended, controls, foreignPending } = await t.run(async (ctx) => {
      // No stored key or live hint. Even conflicting source/review IDs don't veto a shared key.
      const legacy = await ctx.db.insert('plans', {
        ...row,
        localPlanId: 'legacy',
        metadata: {
          plannotator: {
            ...live,
            sourcePlanPath: '/old.md',
            reviewId: 'old-review',
            sessionPath: overlap === 'label only' ? '/old.json' : live.sessionPath,
          },
        },
      });
      const ended = await ctx.db.insert('plans', {
        ...row,
        localPlanId: 'ended',
        metadata: { plannotator: { ...live, liveness: 'ended', writebackCapable: false } },
      });
      const foreign = await ctx.db.insert('plans', {
        ...row,
        ownerId: 'other',
        createdAt: 2,
        localPlanId: 'legacy',
        metadata: { plannotator: live },
      });
      const foreignPending = await ctx.db.insert('plannotatorWritebacks', {
        ownerId: 'other',
        planId: foreign,
        localPlanId: 'legacy',
        source: 'agendex-cloud',
        feedback: 'Other feedback',
        status: 'pending',
        createdAt: 2,
        updatedAt: 2,
        expiresAt: Date.now() + 60_000,
      });
      const controls = [foreign];
      for (const sibling of [
        {
          localPlanId: 'unrelated',
          metadata: {
            plannotator: { ...session('other', 'live').plannotator, sourcePlanPath: '/other.md' },
          },
        },
        {
          localPlanId: 'disabled',
          metadata: { plannotator: { ...live, writebackCapable: false } },
        },
        { localPlanId: 'wrong-kind', metadata: { plannotator: { ...live, kind: 'review' } } },
      ]) {
        controls.push(await ctx.db.insert('plans', { ...row, createdAt: 2, ...sibling }));
      }
      // Five ordinary plans exhaust the 4 MiB budget; four still leave the legacy row in reach.
      for (let i = 0; i < newerPlans; i++) {
        await ctx.db.insert('plans', { ...row, agent: 'claude', content: 'x'.repeat(900_000) });
      }
      return { legacy, ended, controls, foreignPending };
    });
    const readControls = () =>
      t.run((ctx) => Promise.all([ended, ...controls, foreignPending].map((id) => ctx.db.get(id))));
    const before = await readControls();
    await expect(
      owner.query(api.plannotator.getCanonicalWritebackState, { planId: ended }),
    ).resolves.toMatchObject({ canonicalPlanId: inBudget ? legacy : ended, isLive: inBudget });
    const pending = await owner.mutation(api.plannotator.enqueueWriteback, {
      planId: legacy,
      feedback: 'Revise',
    });
    const readLegacy = () =>
      t.run(async (ctx) => [await ctx.db.get(legacy), await ctx.db.get(pending)]);
    const original = await readLegacy();
    expect(original[1]).toMatchObject({ status: 'pending', planId: legacy, localPlanId: 'legacy' });
    const current = await t.mutation(internal.cli.upsertPlan, {
      ...plan,
      localPlanId: 'current',
      metadata: { plannotator: live },
    });
    if (inBudget) {
      expect(await readLegacy()).toMatchObject([
        { metadata: { plannotator: { liveness: 'ended', supersededByPlanId: current } } },
        { status: 'pending', localPlanId: 'current', planId: current },
      ]);
    } else {
      expect(await readLegacy()).toEqual(original);
    }
    expect(await readControls()).toEqual(before);
  },
);

type PlanFixture = {
  localPlanId: string;
  live: boolean;
  content?: string;
  filePath?: string;
  storedKey: string;
  plannotator: Record<string, unknown>;
};

async function insertChain(t: Awaited<ReturnType<typeof subscribedT>>, rows: PlanFixture[]) {
  const ids: Array<Id<'plans'>> = [];
  for (const [i, row] of rows.entries()) {
    ids.push(
      await t.run((ctx) =>
        ctx.db.insert('plans', {
          ownerId: 'owner',
          localPlanId: row.localPlanId,
          agent: 'plannotator',
          title: 'Auth plan',
          content: row.content ?? '# Auth',
          format: 'markdown',
          version: 1,
          createdAt: i,
          updatedAt: i,
          ...(row.filePath ? { filePath: row.filePath } : {}),
          plannotatorContinuityKey: row.storedKey,
          ...(row.live ? { plannotatorLive: true } : {}),
          metadata: {
            plannotator: {
              kind: 'live-session',
              writebackCapable: row.live,
              liveness: row.live ? 'live' : 'ended',
              ...row.plannotator,
            },
          },
        }),
      ),
    );
  }
  // Each row points at its successor.
  for (let i = 0; i < ids.length - 1; i++) {
    const [id, next] = [ids[i], ids[i + 1]];
    if (!id || !next) throw new Error('expected chain ids');
    await t.run(async (ctx) => {
      const doc = await ctx.db.get(id);
      const metadata = doc?.metadata as { plannotator: Record<string, unknown> };
      await ctx.db.patch(id, {
        metadata: { plannotator: { ...metadata.plannotator, supersededByPlanId: next } },
      });
    });
  }
  return ids;
}

test('a key introduced partway along the pointer chain is looked up before the budget runs out', async () => {
  const t = await subscribedT(true);
  // The first session predates `sourcePlanPath` (path-only key); its successor
  // introduces the `source:` key the rest of the chain, and the live row, use.
  const ids = await insertChain(t, [
    {
      localPlanId: 'session-0',
      live: false,
      content: 'x'.repeat(900_000),
      storedKey: 'path:/tmp/session-0.json',
      plannotator: { sessionPath: '/tmp/session-0.json' },
    },
    ...Array.from({ length: 6 }, (_, i) => ({
      localPlanId: `session-${i + 1}`,
      live: i === 5,
      content: 'x'.repeat(900_000),
      storedKey: SOURCE_KEY,
      plannotator: { sourcePlanPath: '/repo/plans/auth.md', sessionPath: `/tmp/s${i + 1}.json` },
    })),
  ]);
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

test('a live pointer target with a stale stored key is still accepted', async () => {
  const t = await subscribedT();
  // R moved from /a to /b (e.g. a UI publish) but is still indexed under path:/a.
  const ids = await insertChain(t, [
    {
      localPlanId: 'session-p',
      live: false,
      filePath: '/a',
      storedKey: 'path:/a',
      plannotator: {},
    },
    { localPlanId: 'session-r', live: true, filePath: '/b', storedKey: 'path:/a', plannotator: {} },
  ]);
  const [ended, live] = ids;
  if (!ended || !live) throw new Error('expected chain ids');
  const owner = t.withIdentity({ subject: 'owner' });

  await expect(
    owner.query(api.plannotator.getCanonicalWritebackState, { planId: ended }),
  ).resolves.toMatchObject({ canonicalPlanId: live, isLive: true });
});

test('UI publish and version restore keep the live hint in step with metadata', async () => {
  const t = await subscribedT();
  const owner = t.withIdentity({ subject: 'owner' });
  const content =
    '# Implement authentication\n\n## Steps\n- Update `src/auth.ts` to reject invalid tokens.\n\n## Verification\n- Run bun test for authentication routes.\n';
  const liveMetadata = session('local-1', 'live');
  const endedMetadata = session('local-1', 'ended');
  const publish = (metadata: Record<string, unknown>, body = content) =>
    owner.mutation(api.plans.publishPlan, {
      localPlanId: 'local-1',
      agent: 'plannotator',
      title: 'Auth plan',
      content: body,
      format: 'markdown',
      metadata: metadata as never,
    });
  const hint = async (id: Id<'plans'>) => (await t.run((ctx) => ctx.db.get(id)))?.plannotatorLive;

  const planId = await publish(liveMetadata);
  expect(await hint(planId)).toBe(true);
  // Identity-only republish (same content) with ended metadata clears it.
  await publish(endedMetadata);
  expect(await hint(planId)).toBeUndefined();
  // A content change with live metadata sets it again, then ended clears it.
  await publish(liveMetadata, `${content}\n- Add a regression test.\n`);
  expect(await hint(planId)).toBe(true);
  await publish(endedMetadata, `${content}\n- Add two regression tests.\n`);
  expect(await hint(planId)).toBeUndefined();

  // Restoring the version published live brings the hint back with its metadata.
  const versions = await t.run((ctx) =>
    ctx.db
      .query('planVersions')
      .withIndex('by_plan_version', (q) => q.eq('planId', planId))
      .collect(),
  );
  const liveVersion = versions.find((version) => {
    const plannotator = (version.metadata as { plannotator?: { liveness?: string } } | undefined)
      ?.plannotator;
    return plannotator?.liveness === 'live';
  });
  if (!liveVersion) throw new Error('expected a live version');
  await owner.mutation(api.planVersions.restore, { planId, version: liveVersion.version });
  expect(await hint(planId)).toBe(true);
});

test('a live replacement published from the UI is indexed for resolution', async () => {
  const t = await subscribedT(true);
  const [ended] = await insertChain(t, [
    {
      localPlanId: 'session-old',
      live: false,
      storedKey: SOURCE_KEY,
      plannotator: { sourcePlanPath: '/repo/plans/auth.md', sessionPath: '/tmp/old.json' },
    },
  ]);
  if (!ended) throw new Error('expected ended session');
  const owner = t.withIdentity({ subject: 'owner' });
  const published = await owner.mutation(api.plans.publishPlan, {
    localPlanId: 'session-new',
    agent: 'plannotator',
    title: 'Auth plan',
    content:
      '# Implement authentication\n\n## Steps\n- Update `src/auth.ts` to reject invalid tokens.\n\n## Verification\n- Run bun test for authentication routes.\n',
    format: 'markdown',
    metadata: session('new', 'live') as never,
  });
  expect(await t.run((ctx) => ctx.db.get(published))).toMatchObject({
    plannotatorContinuityKey: SOURCE_KEY,
    plannotatorLive: true,
  });
  // Newer unrelated plans push both sessions past the fallback scan's budget.
  for (let i = 0; i < 6; i++) {
    await t.run((ctx) =>
      ctx.db.insert('plans', {
        ownerId: 'owner',
        localPlanId: `big-${i}`,
        agent: 'claude',
        title: `Big ${i}`,
        content: 'x'.repeat(900_000),
        format: 'markdown',
        version: 1,
        createdAt: 100 + i,
        updatedAt: 100 + i,
      }),
    );
  }

  await expect(
    owner.query(api.plannotator.getCanonicalWritebackState, { planId: ended }),
  ).resolves.toMatchObject({ canonicalPlanId: published, isLive: true });
});
