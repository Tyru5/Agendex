/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import { MAX_COMMENT_BODY_LENGTH } from './commentLimits';
import schema from './schema';

vi.mock('./auth', () => ({
  authComponent: {
    safeGetAuthUser: async (ctx: {
      auth: { getUserIdentity(): Promise<{ subject: string } | null> };
    }) => {
      const identity = await ctx.auth.getUserIdentity();
      return identity ? { _id: identity.subject, name: identity.subject } : null;
    },
    getAuthUser: async (ctx: {
      auth: { getUserIdentity(): Promise<{ subject: string } | null> };
    }) => {
      const identity = await ctx.auth.getUserIdentity();
      if (!identity) throw new Error('Unauthenticated');
      return { _id: identity.subject, name: identity.subject };
    },
  },
}));

const modules = import.meta.glob('./**/*.ts');
const TOO_LONG = /Comment is too long/;
const PLAN_CONTENT =
  '# Implement authentication\n\n## Steps\n- Update `src/auth.ts` to reject invalid tokens.\n\n## Verification\n- Run bun test for authentication routes.\n\n## Acceptance criteria\n- Invalid tokens return HTTP 401.\n';

async function setup() {
  const t = convexTest(schema, modules);
  const planId = await t.run(async (ctx) => {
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
    const id = await ctx.db.insert('plans', {
      ownerId: 'owner',
      agent: 'claude',
      title: 'Implement authentication',
      content: PLAN_CONTENT,
      format: 'markdown',
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert('shareLinks', {
      planId: id,
      token: 'share-token',
      createdBy: 'owner',
      createdAt: now,
    });
    return id;
  });
  return { t, planId };
}

test('share-link viewers cannot post or edit comments over the length cap', async () => {
  const { t, planId } = await setup();
  const viewer = t.withIdentity({ subject: 'viewer' });
  const share = { token: 'share-token' };

  await expect(
    viewer.mutation(api.comments.addComment, {
      planId,
      body: 'x'.repeat(MAX_COMMENT_BODY_LENGTH + 1),
      ...share,
    }),
  ).rejects.toThrow(TOO_LONG);

  // Exactly at the cap (surrounding whitespace is trimmed first) is accepted.
  const commentId = await viewer.mutation(api.comments.addComment, {
    planId,
    body: `  ${'x'.repeat(MAX_COMMENT_BODY_LENGTH)}  `,
    ...share,
  });

  await expect(
    viewer.mutation(api.comments.editComment, {
      commentId,
      body: 'y'.repeat(MAX_COMMENT_BODY_LENGTH + 1),
      ...share,
    }),
  ).rejects.toThrow(TOO_LONG);

  const comment = await t.run((ctx) => ctx.db.get(commentId));
  expect(comment?.body).toHaveLength(MAX_COMMENT_BODY_LENGTH);
});

test('the owner is held to the same cap', async () => {
  const { t, planId } = await setup();
  const owner = t.withIdentity({ subject: 'owner' });

  await expect(
    owner.mutation(api.comments.addComment, {
      planId,
      body: 'x'.repeat(MAX_COMMENT_BODY_LENGTH + 1),
    }),
  ).rejects.toThrow(TOO_LONG);
  await expect(
    owner.mutation(api.comments.addComment, { planId, body: 'Looks good' }),
  ).resolves.toBeTruthy();
});
