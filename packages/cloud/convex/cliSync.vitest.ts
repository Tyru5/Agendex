/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { expect, test } from 'vitest';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import {
  MAX_SYNC_CONTENT_BYTES,
  MAX_SYNC_METADATA_BYTES,
  MAX_SYNC_TITLE_LENGTH,
  cliSyncPayloadSizeError,
} from './cli';
import schema from './schema';

const modules = import.meta.glob('./**/*.ts');

async function subscribedT() {
  const t = convexTest(schema, modules);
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

test('concurrent first syncs of one local plan converge on a single row', async () => {
  const t = await subscribedT();
  const base = {
    ownerId: 'owner',
    localPlanId: 'local-1',
    agent: 'claude',
    format: 'markdown',
  };

  // Both requests looked up "no existing plan" before either mutation ran.
  const first = await t.mutation(internal.cli.upsertPlan, {
    ...base,
    title: 'Plan',
    content: '# First',
  });
  const second = await t.mutation(internal.cli.upsertPlan, {
    ...base,
    title: 'Plan',
    content: '# Second',
  });

  expect(second).toBe(first);
  const plans = await t.run((ctx) =>
    ctx.db
      .query('plans')
      .withIndex('by_owner_localPlanId', (q) =>
        q.eq('ownerId', 'owner').eq('localPlanId', 'local-1'),
      )
      .collect(),
  );
  expect(plans).toHaveLength(1);
  expect(plans[0]).toMatchObject({ content: '# Second', version: 2 });
});

test('download by ID finds the synced plan, but even a one-row last title page stays ambiguous', async () => {
  const t = await subscribedT();
  const ids = [];
  for (let i = 0; i < 9; i++) {
    ids.push(
      await t.mutation(internal.cli.upsertPlan, {
        ownerId: 'owner',
        localPlanId: `local-${i}`,
        agent: 'claude',
        format: 'markdown',
        title: 'Release plan',
        content: `# Release ${i}`,
        metadata: { planValueOverride: 'manual' },
      }),
    );
  }
  const lookup = (query: string, titleCursor?: string | null) =>
    t.query(internal.cli.lookupPlanForDownload, { userId: 'owner', query, titleCursor });
  expect(await lookup(String(ids[0]))).toMatchObject({
    status: 'found',
    plan: { content: '# Release 0' },
  });
  const first = await lookup('RELEASE plan');
  if (first.status !== 'ambiguous') throw new Error(`Unexpected lookup: ${first.status}`);
  expect(first.matches).toHaveLength(8);
  expect(first.pagination.hasMore).toBe(true);
  expect(await lookup('RELEASE plan', first.pagination.nextCursor)).toMatchObject({
    status: 'ambiguous',
    matches: [{ id: ids[0] }],
    pagination: { hasMore: false, nextCursor: null },
  });
});

test('an older first sync that loses the race does not overwrite newer content', async () => {
  const t = await subscribedT();
  const base = { ownerId: 'owner', localPlanId: 'local-2', agent: 'claude', format: 'markdown' };

  const newer = await t.mutation(internal.cli.upsertPlan, {
    ...base,
    title: 'Plan',
    content: '# Newer',
    updatedAt: 2_000,
  });
  const older = await t.mutation(internal.cli.upsertPlan, {
    ...base,
    title: 'Plan',
    content: '# Older',
    updatedAt: 1_000,
  });

  expect(older).toBe(newer);
  const plan = await t.run((ctx) => ctx.db.get(newer));
  expect(plan).toMatchObject({ content: '# Newer', updatedAt: 2_000, version: 1 });
});

test.each([false, true])(
  'a delayed known-row upload cannot replace newer cloud state (same content: %s)',
  async (sameContent) => {
    const t = await subscribedT();
    const base = {
      ownerId: 'owner',
      localPlanId: 'racing-update',
      agent: 'claude',
      format: 'markdown',
      title: 'Plan',
    };
    const id = await t.mutation(internal.cli.upsertPlan, {
      ...base,
      content: '# Initial',
      updatedAt: 1_000,
    });
    // Both HTTP lookups saw version 1; the newer request commits first.
    await t.mutation(internal.cli.upsertPlan, {
      ...base,
      existingId: id,
      existingVersion: 1,
      content: '# Newer',
      metadata: { git: { branch: 'new' } },
      updatedAt: 3_000,
    });
    const before = await t.run((ctx) => ctx.db.get(id));
    const versions = await t.run((ctx) => ctx.db.query('planVersions').collect());
    expect(
      await t.mutation(internal.cli.upsertPlan, {
        ...base,
        existingId: id,
        existingVersion: 1,
        content: sameContent ? '# Newer' : '# Older',
        metadata: { git: { branch: 'old' } },
        updatedAt: 2_000,
      }),
    ).toBe(id);
    if (sameContent) {
      // Exact-duplicate HTTP uploads take the identity-only mutation instead.
      expect(
        await t.mutation(internal.cli.patchPlanSyncIdentity, {
          ownerId: 'owner',
          localPlanId: base.localPlanId,
          planId: id,
          metadata: { git: { branch: 'old' } },
          updatedAt: 2_000,
        }),
      ).toBe(false);
    }
    expect(await t.run((ctx) => ctx.db.get(id))).toEqual(before);
    expect(await t.run((ctx) => ctx.db.query('planVersions').collect())).toEqual(versions);
  },
);

test('sync payload size limits measure bytes and name the offending field', () => {
  expect(cliSyncPayloadSizeError({ title: 'ok', content: '# ok', metadata: { a: 1 } })).toBeNull();
  expect(
    cliSyncPayloadSizeError({ title: 'ok', content: 'a'.repeat(MAX_SYNC_CONTENT_BYTES) }),
  ).toBeNull();

  // 3-byte UTF-8 characters: under the limit in UTF-16 length, over it in bytes.
  const multibyte = '€'.repeat(Math.ceil(MAX_SYNC_CONTENT_BYTES / 3) + 1);
  expect(multibyte.length).toBeLessThan(MAX_SYNC_CONTENT_BYTES);
  expect(cliSyncPayloadSizeError({ title: 'ok', content: multibyte })).toMatchObject({
    field: 'content',
  });

  expect(
    cliSyncPayloadSizeError({ title: 'x'.repeat(MAX_SYNC_TITLE_LENGTH + 1), content: '' }),
  ).toMatchObject({ field: 'title' });

  expect(
    cliSyncPayloadSizeError({
      title: 'ok',
      content: '',
      metadata: { blob: 'x'.repeat(MAX_SYNC_METADATA_BYTES) },
    }),
  ).toMatchObject({ field: 'metadata' });
});

test('a new live session supersedes its predecessor even behind many large newer plans', async () => {
  const t = await subscribedT();
  const live = (localSession: string) => ({
    plannotator: {
      kind: 'live-session',
      writebackCapable: true,
      liveness: 'live',
      sourcePlanPath: '/repo/plans/auth.md',
      sessionPath: `/tmp/${localSession}.json`,
    },
  });
  const oldId = await t.mutation(internal.cli.upsertPlan, {
    ownerId: 'owner',
    localPlanId: 'session-old',
    agent: 'plannotator',
    title: 'Auth plan',
    content: '# Auth',
    format: 'markdown',
    metadata: live('old'),
  });
  await t.run(async (ctx) => {
    await ctx.db.insert('plannotatorWritebacks', {
      ownerId: 'owner',
      planId: oldId,
      localPlanId: 'session-old',
      feedback: 'Please revise',
      source: 'agendex-cloud',
      status: 'pending',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    });
  });
  // Six newer ~900 KB plans push the old session past the byte-capped scan.
  await t.run(async (ctx) => {
    for (let i = 0; i < 6; i++) {
      await ctx.db.insert('plans', {
        ownerId: 'owner',
        localPlanId: `big-${i}`,
        agent: 'claude',
        title: `Big ${i}`,
        content: 'x'.repeat(900_000),
        format: 'markdown',
        version: 1,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
  });

  const newId = await t.mutation(internal.cli.upsertPlan, {
    ownerId: 'owner',
    localPlanId: 'session-new',
    agent: 'plannotator',
    title: 'Auth plan',
    content: '# Auth v2',
    format: 'markdown',
    metadata: live('new'),
  });

  const old = await t.run((ctx) => ctx.db.get(oldId));
  expect(old?.metadata).toMatchObject({
    plannotator: { liveness: 'ended', supersededByPlanId: newId },
  });
  const writebacks = await t.run((ctx) => ctx.db.query('plannotatorWritebacks').collect());
  expect(writebacks.map((row) => row.localPlanId)).toEqual(['session-new']);
});

const SOURCE_KEY = 'source:/repo/plans/auth.md';

function liveSession(localSession: string) {
  return {
    plannotator: {
      kind: 'live-session',
      writebackCapable: true,
      liveness: 'live',
      sourcePlanPath: '/repo/plans/auth.md',
      sessionPath: `/tmp/${localSession}.json`,
    },
  };
}

async function limitedT(transactionLimits: { bytesRead: number } | true = true) {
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

async function insertEndedSessions(
  t: Awaited<ReturnType<typeof limitedT>>,
  count: number,
  content: string,
) {
  // One transaction per row: fixtures are subject to the same write limits.
  for (let i = 0; i < count; i++) {
    await t.run(async (ctx) => {
      await ctx.db.insert('plans', {
        ownerId: 'owner',
        localPlanId: `ended-${i}`,
        agent: 'plannotator',
        title: 'Auth plan',
        content,
        format: 'markdown',
        version: 1,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        plannotatorContinuityKey: SOURCE_KEY,
        metadata: {
          plannotator: {
            ...liveSession(`ended-${i}`).plannotator,
            liveness: 'ended',
            writebackCapable: false,
          },
        },
      });
    });
  }
}

test('many large ended sessions under one key stay within the transaction read limit', async () => {
  // Tighter than Convex's 16 MiB so the budget (~4 MB plus one plan) is what passes.
  const t = await limitedT({ bytesRead: 8 * 1024 * 1024 });
  await insertEndedSessions(t, 20, 'x'.repeat(900_000));

  await expect(
    t.mutation(internal.cli.upsertPlan, {
      ownerId: 'owner',
      localPlanId: 'session-new',
      agent: 'plannotator',
      title: 'Auth plan',
      content: '# Auth',
      format: 'markdown',
      metadata: liveSession('new'),
    }),
  ).resolves.toBeTruthy();
});

test('the live predecessor is found newest-first behind piled-up ended sessions', async () => {
  const t = await limitedT();
  await insertEndedSessions(t, 60, '# Auth (ended)');
  const oldId = await t.mutation(internal.cli.upsertPlan, {
    ownerId: 'owner',
    localPlanId: 'session-old',
    agent: 'plannotator',
    title: 'Auth plan',
    content: '# Auth',
    format: 'markdown',
    metadata: liveSession('old'),
  });
  await t.run(async (ctx) => {
    for (let i = 0; i < 6; i++) {
      await ctx.db.insert('plans', {
        ownerId: 'owner',
        localPlanId: `big-${i}`,
        agent: 'claude',
        title: `Big ${i}`,
        content: 'x'.repeat(900_000),
        format: 'markdown',
        version: 1,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
  });

  const newId = await t.mutation(internal.cli.upsertPlan, {
    ownerId: 'owner',
    localPlanId: 'session-new',
    agent: 'plannotator',
    title: 'Auth plan',
    content: '# Auth v2',
    format: 'markdown',
    metadata: liveSession('new'),
  });

  expect((await t.run((ctx) => ctx.db.get(oldId)))?.metadata).toMatchObject({
    plannotator: { liveness: 'ended', supersededByPlanId: newId },
  });
});

test('sync keeps the indexed live hint and supersedes a live predecessor behind newer ended rows', async () => {
  const t = await limitedT();
  const oldId = await t.mutation(internal.cli.upsertPlan, {
    ownerId: 'owner',
    localPlanId: 'session-old',
    agent: 'plannotator',
    title: 'Auth plan',
    content: '# Auth',
    format: 'markdown',
    metadata: liveSession('old'),
  });
  expect((await t.run((ctx) => ctx.db.get(oldId)))?.plannotatorLive).toBe(true);
  // Ended sessions backfilled after it (e.g. from another device), each ~900 KB.
  await insertEndedSessions(t, 6, 'x'.repeat(900_000));

  const newId = await t.mutation(internal.cli.upsertPlan, {
    ownerId: 'owner',
    localPlanId: 'session-new',
    agent: 'plannotator',
    title: 'Auth plan',
    content: '# Auth v2',
    format: 'markdown',
    metadata: liveSession('new'),
  });

  const old = await t.run((ctx) => ctx.db.get(oldId));
  expect(old?.metadata).toMatchObject({
    plannotator: { liveness: 'ended', supersededByPlanId: newId },
  });
  expect(old?.plannotatorLive).toBeUndefined();
  expect((await t.run((ctx) => ctx.db.get(newId)))?.plannotatorLive).toBe(true);
});

test('the live hint follows liveness through sync updates and identity patches', async () => {
  const t = await subscribedT();
  const base = {
    ownerId: 'owner',
    localPlanId: 'session-1',
    agent: 'plannotator',
    title: 'Auth plan',
    content: '# Auth',
    format: 'markdown',
  };
  const ended = {
    plannotator: { ...liveSession('one').plannotator, liveness: 'ended', writebackCapable: false },
  };
  const hint = async (id: Id<'plans'>) => (await t.run((ctx) => ctx.db.get(id)))?.plannotatorLive;

  const planId = await t.mutation(internal.cli.upsertPlan, {
    ...base,
    metadata: liveSession('one'),
  });
  expect(await hint(planId)).toBe(true);

  // The same session syncing as ended (no content change) clears it.
  await t.mutation(internal.cli.upsertPlan, { ...base, existingId: planId, metadata: ended });
  expect(await hint(planId)).toBeUndefined();

  // Identity-only patches that carry metadata keep it in step too.
  await t.mutation(internal.cli.patchPlanSyncIdentity, {
    ownerId: 'owner',
    planId,
    localPlanId: 'session-1',
    metadata: liveSession('one'),
  });
  expect(await hint(planId)).toBe(true);
  await t.mutation(internal.cli.patchPlanSyncIdentity, {
    ownerId: 'owner',
    planId,
    localPlanId: 'session-1',
    metadata: ended,
  });
  expect(await hint(planId)).toBeUndefined();
});

const lookupArgs = {
  ownerId: 'owner',
  localPlanId: 'local-match',
  syncIdentityKey: 'identity-match',
  plannotatorContinuityKey: 'continuity-match',
  agent: 'claude',
  title: 'Implement authentication',
  contentHash: 'hash-match',
};

const lookupPlan = {
  ownerId: 'owner',
  agent: 'claude',
  title: 'Implement authentication',
  content: '# Implementation steps',
  format: 'markdown',
  version: 1,
  createdAt: 1,
  updatedAt: 1,
};

test('sync lookup short-circuits local ID, identity, continuity, then exact duplicate', async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    // Insert in reverse precedence so creation order cannot choose the winner.
    const exact = await ctx.db.insert('plans', {
      ...lookupPlan,
      contentHash: lookupArgs.contentHash,
    });
    const continuity = await ctx.db.insert('plans', {
      ...lookupPlan,
      plannotatorContinuityKey: lookupArgs.plannotatorContinuityKey,
    });
    const identity = await ctx.db.insert('plans', {
      ...lookupPlan,
      syncIdentityKey: lookupArgs.syncIdentityKey,
    });
    const local = await ctx.db.insert('plans', {
      ...lookupPlan,
      localPlanId: lookupArgs.localPlanId,
      agent: 'different-agent',
      metadata: { custom: 'preserve the full document' },
      plannotatorLive: true,
    });
    return [local, identity, continuity, exact];
  });

  for (const id of ids) {
    const match = await t.query(internal.cli.lookupPlanForSync, lookupArgs);
    expect(match).toEqual(await t.run((ctx) => ctx.db.get(id)));
    await t.run((ctx) => ctx.db.delete(id));
  }
  expect(await t.query(internal.cli.lookupPlanForSync, lookupArgs)).toBeNull();
});

test.each(['local', 'identity', 'continuity', 'hash'] as const)(
  'sync lookup scopes the %s fallback to its owner',
  async (stage) => {
    const t = convexTest(schema, modules);
    const args = {
      ...lookupArgs,
      localPlanId: stage === 'local' ? lookupArgs.localPlanId : 'missing',
      syncIdentityKey: stage === 'identity' ? lookupArgs.syncIdentityKey : undefined,
      plannotatorContinuityKey:
        stage === 'continuity' ? lookupArgs.plannotatorContinuityKey : undefined,
    };
    const row = {
      ...lookupPlan,
      localPlanId: lookupArgs.localPlanId,
      syncIdentityKey: lookupArgs.syncIdentityKey,
      plannotatorContinuityKey: lookupArgs.plannotatorContinuityKey,
      contentHash: lookupArgs.contentHash,
    };
    await t.run((ctx) => ctx.db.insert('plans', { ...row, ownerId: 'other-owner' }));
    expect(await t.query(internal.cli.lookupPlanForSync, args)).toBeNull();
    const ownedId = await t.run((ctx) => ctx.db.insert('plans', row));
    expect((await t.query(internal.cli.lookupPlanForSync, args))?._id).toBe(ownedId);
  },
);

test('sync hash fallback keeps exactDuplicateKey title and agent semantics', async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const wrongCase = await ctx.db.insert('plans', {
      ...lookupPlan,
      agent: 'Claude',
      contentHash: lookupArgs.contentHash,
    });
    const alias = await ctx.db.insert('plans', {
      ...lookupPlan,
      agent: 'claude-code',
      contentHash: lookupArgs.contentHash,
    });
    const exact = await ctx.db.insert('plans', {
      ...lookupPlan,
      agent: ' claude ',
      title: '  IMPLEMENT \n authentication  ',
      contentHash: lookupArgs.contentHash,
    });
    return { wrongCase, alias, exact };
  });
  expect((await t.query(internal.cli.lookupPlanForSync, lookupArgs))?._id).toBe(ids.exact);
  await t.run((ctx) => ctx.db.delete(ids.exact));
  expect(await t.query(internal.cli.lookupPlanForSync, lookupArgs)).toBeNull();
});

test('sync hash fallback selects the first ascending match within exactly 25 candidates', async () => {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const ids: Id<'plans'>[] = [];
    for (let i = 0; i < 26; i++) {
      ids.push(
        await ctx.db.insert('plans', {
          ...lookupPlan,
          title: i >= 24 ? lookupArgs.title : `Different ${i}`,
          contentHash: lookupArgs.contentHash,
        }),
      );
    }
    return ids;
  });
  const first = ids[0];
  const boundary = ids[24];
  if (!first || !boundary) throw new Error('Missing fixture plans');
  expect((await t.query(internal.cli.lookupPlanForSync, lookupArgs))?._id).toBe(boundary);
  await t.run((ctx) => ctx.db.patch(boundary, { title: 'Not a match' }));
  // The matching 26th row must not be considered.
  expect(await t.query(internal.cli.lookupPlanForSync, lookupArgs)).toBeNull();
  await t.run((ctx) => ctx.db.patch(first, { title: lookupArgs.title }));
  await t.run((ctx) => ctx.db.patch(boundary, { title: lookupArgs.title }));
  expect((await t.query(internal.cli.lookupPlanForSync, lookupArgs))?._id).toBe(first);
});
