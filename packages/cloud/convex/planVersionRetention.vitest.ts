/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { expect, test } from 'vitest';
import type { Id } from './_generated/dataModel';
import {
  approxPlanVersionBytes,
  readPlanVersionsWithinBudget,
  recordPlanVersion,
} from './planVersioning';
import schema from './schema';

const modules = import.meta.glob('./**/*.ts');

async function setup(lastReadVersion?: number) {
  const t = convexTest(schema, modules);
  const planId = await t.run(async (ctx) => {
    const now = Date.now();
    const id = await ctx.db.insert('plans', {
      ownerId: 'owner',
      agent: 'claude',
      title: 'Busy plan',
      content: 'body',
      format: 'markdown',
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    if (lastReadVersion !== undefined) {
      await ctx.db.insert('planPreferences', {
        ownerId: 'owner',
        planId: id,
        pinned: false,
        createdAt: now,
        updatedAt: now,
        lastReadVersion,
      });
    }
    return id;
  });
  return { t, planId };
}

const snapshot = (n: number) => ({ title: `v${n}`, content: `content ${n}`, format: 'markdown' });

test('descending history reads one range and stops on the row that reaches either limit', async () => {
  const { t, planId } = await setup();
  await t.run(async (ctx) => {
    for (const version of [1, 2, 3]) {
      await recordPlanVersion(ctx, {
        ownerId: 'owner',
        planId,
        version,
        snapshot: snapshot(version),
      });
    }
  });
  const read = (maxRows: number, budgetBytes: number) =>
    t.run(async (ctx) => {
      const result = await readPlanVersionsWithinBudget(ctx, {
        planId,
        order: 'desc',
        maxRows,
        budgetBytes,
      });
      const { databaseQueries, documentsRead } = await ctx.meta.getTransactionMetrics();
      expect(databaseQueries.used).toBe(result.rows.length ? 1 : 0);
      expect(documentsRead.used).toBe(result.rows.length);
      return result;
    });
  const all = await read(4, 4096);
  expect(all.rows.map((row) => row.version)).toEqual([3, 2, 1]);
  expect(all.mayHaveMore).toBe(false);
  const firstBytes = approxPlanVersionBytes(all.rows[0]);
  expect(await read(3, 4096)).toEqual({ rows: all.rows, mayHaveMore: true });
  expect(await read(2, 4096)).toEqual({ rows: all.rows.slice(0, 2), mayHaveMore: true });
  expect(await read(4, firstBytes)).toEqual({ rows: all.rows.slice(0, 1), mayHaveMore: true });
  expect(await read(4, firstBytes + 1)).toEqual({ rows: all.rows.slice(0, 2), mayHaveMore: true });
  expect(await read(4, 0)).toEqual({ rows: [], mayHaveMore: true });
  expect(await read(0, 4096)).toEqual({ rows: [], mayHaveMore: true });
});

test('history keeps the first indexed row per version, including ties at the cutoff', async () => {
  const { t, planId } = await setup();
  await t.run(async (ctx) => {
    for (const [i, version] of [1, 3, 4, 3, 7, 4, 4, 9].entries()) {
      await recordPlanVersion(ctx, {
        ownerId: 'owner',
        planId,
        version,
        snapshot: snapshot(version),
        createdAt: i,
      });
    }
  });
  const read = (order: 'asc' | 'desc', maxVersion: number) =>
    t.run(async (ctx) => {
      const { rows, mayHaveMore } = await readPlanVersionsWithinBudget(ctx, {
        planId,
        order,
        maxVersion,
        maxRows: 5,
        budgetBytes: 4096,
      });
      expect(mayHaveMore).toBe(false);
      const { documentsRead } = await ctx.meta.getTransactionMetrics();
      expect(documentsRead.used).toBeLessThanOrEqual(rows.length + (order === 'desc' ? 1 : 0));
      return rows.map((row) => `${row.version}@${row.createdAt}`);
    });
  expect(await read('desc', 7)).toEqual(['7@4', '4@6', '3@3', '1@0']);
  expect(await read('desc', 4)).toEqual(['4@6', '3@3', '1@0']);
  expect(await read('asc', 4)).toEqual(['1@0', '3@1', '4@2']);
  expect(await read('desc', 0)).toEqual([]);
});

async function versionsOf(t: Awaited<ReturnType<typeof setup>>['t'], planId: Id<'plans'>) {
  return await t.run(async (ctx) =>
    (
      await ctx.db
        .query('planVersions')
        .withIndex('by_plan', (q) => q.eq('planId', planId))
        .collect()
    )
      .map((row) => row.version)
      .sort((a, b) => a - b),
  );
}

test('history keeps the newest 100 versions and the owner read baseline', async () => {
  const { t, planId } = await setup(3);
  for (let version = 1; version <= 105; version++) {
    await t.run((ctx) =>
      recordPlanVersion(ctx, { ownerId: 'owner', planId, version, snapshot: snapshot(version) }),
    );
  }

  const expected = [3, ...Array.from({ length: 100 }, (_, i) => i + 6)];
  expect(await versionsOf(t, planId)).toEqual(expected);
});

test('an existing backlog drains a bounded batch per write', async () => {
  const { t, planId } = await setup();
  // Simulate a plan that grew before retention existed: 120 versions, no pruning.
  await t.run(async (ctx) => {
    for (let version = 1; version <= 120; version++) {
      await ctx.db.insert('planVersions', {
        ownerId: 'owner',
        planId,
        version,
        ...snapshot(version),
        createdAt: version,
      });
    }
  });

  await t.run((ctx) =>
    recordPlanVersion(ctx, { ownerId: 'owner', planId, version: 121, snapshot: snapshot(121) }),
  );
  // Cutoff is 21 (versions 1..21 out of window); one write prunes only the oldest 5.
  const afterOne = await versionsOf(t, planId);
  expect(afterOne[0]).toBe(6);
  expect(afterOne).toHaveLength(116);

  for (let version = 122; version <= 127; version++) {
    await t.run((ctx) =>
      recordPlanVersion(ctx, { ownerId: 'owner', planId, version, snapshot: snapshot(version) }),
    );
  }
  const drained = await versionsOf(t, planId);
  expect(drained).toEqual(Array.from({ length: 100 }, (_, i) => i + 28));
});
