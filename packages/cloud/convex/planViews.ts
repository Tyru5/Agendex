import { paginationOptsValidator } from 'convex/server';
import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { type MutationCtx, mutation, query } from './_generated/server';
import { authComponent } from './auth';
import { isVisiblePlan } from './planVisibility';
import { resolvePublishedPlansOwnerId } from './plans';
import { requireSharedPlanAccess, shareAccessProofValidator } from './shareAccess';
import { type DbCtx, hasActiveSubscriptionForUserId } from './subscriptions';

// Accepted risks: anonymous share visitors pick their own id, so anyone holding
// a link can inflate its counts (and rows) by rotating ids; and every counted
// view writes one per-plan stats row, so a burst on one plan can hit write
// conflicts. Recording is best-effort on the client, so either only skews counts.

/** Repeat opens by the same viewer inside this window count once (refreshes, re-renders, tab hops). */
export const VIEW_DEDUPE_WINDOW_MS = 30 * 60 * 1000;

/** Anonymous share visitors send a client-generated id; bound it so it can't bloat rows. */
const VISITOR_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export type PlanViewKind = 'owner' | 'workspace' | 'share';

const planViewStatsValidator = v.object({
  totalViews: v.number(),
  ownerViews: v.number(),
  workspaceViews: v.number(),
  shareViews: v.number(),
  uniqueViewers: v.number(),
  lastViewedAt: v.union(v.number(), v.null()),
});

const recordResult = v.object({ counted: v.boolean() });

/** Owner, or a member of the owner's workspace while the owner's subscription is active. */
async function viewKindForUser(
  ctx: DbCtx,
  plan: Doc<'plans'>,
  userId: string,
): Promise<'owner' | 'workspace' | null> {
  if (plan.ownerId === userId) return 'owner';
  const membership = await ctx.db
    .query('workspaceMembers')
    .withIndex('by_workspace_member', (q) =>
      q.eq('workspaceOwnerId', plan.ownerId).eq('memberId', userId),
    )
    .first();
  if (!membership) return null;
  return (await hasActiveSubscriptionForUserId(ctx, plan.ownerId)) ? 'workspace' : null;
}

/** Accounts being deleted must not recreate viewer rows the purge already drained. */
async function isAccountBeingDeleted(ctx: DbCtx, userId: string): Promise<boolean> {
  const job = await ctx.db
    .query('accountDeletionJobs')
    .withIndex('by_owner', (q) => q.eq('ownerId', userId))
    .first();
  return job !== null;
}

/** Per-plan hash so one browser's id can't link its views across unrelated plans. */
async function anonymousViewerKey(planId: Id<'plans'>, visitorId: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${planId}:${visitorId}`),
  );
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return `visitor:${hex}`;
}

/**
 * Counts one view unless this viewer was already counted for the plan within
 * the dedupe window. Returns whether the view was counted.
 */
export async function recordView(
  ctx: Pick<MutationCtx, 'db'>,
  {
    plan,
    viewerKey,
    kind,
    shareLinkId,
    now,
  }: {
    plan: Doc<'plans'>;
    viewerKey: string;
    kind: PlanViewKind;
    shareLinkId?: Id<'shareLinks'>;
    now: number;
  },
): Promise<boolean> {
  const planId = plan._id;
  const viewer = await ctx.db
    .query('planViewers')
    .withIndex('by_planId_and_viewerKey', (q) => q.eq('planId', planId).eq('viewerKey', viewerKey))
    .unique();
  if (viewer && now - viewer.lastCountedAt < VIEW_DEDUPE_WINDOW_MS) return false;

  if (viewer) {
    await ctx.db.patch(viewer._id, { views: viewer.views + 1, lastCountedAt: now });
  } else {
    await ctx.db.insert('planViewers', {
      planId,
      viewerKey,
      views: 1,
      firstViewedAt: now,
      lastCountedAt: now,
    });
  }

  const stats = await ctx.db
    .query('planViewStats')
    .withIndex('by_planId', (q) => q.eq('planId', planId))
    .unique();
  const base = stats ?? {
    totalViews: 0,
    ownerViews: 0,
    workspaceViews: 0,
    shareViews: 0,
    uniqueViewers: 0,
  };
  const next = {
    totalViews: base.totalViews + 1,
    ownerViews: base.ownerViews + (kind === 'owner' ? 1 : 0),
    workspaceViews: base.workspaceViews + (kind === 'workspace' ? 1 : 0),
    shareViews: base.shareViews + (kind === 'share' ? 1 : 0),
    uniqueViewers: base.uniqueViewers + (viewer ? 0 : 1),
    lastViewedAt: now,
  };
  if (stats) await ctx.db.patch(stats._id, next);
  else await ctx.db.insert('planViewStats', { planId, ownerId: plan.ownerId, ...next });

  if (shareLinkId && kind === 'share') {
    const linkStats = await ctx.db
      .query('shareLinkViewStats')
      .withIndex('by_shareLinkId', (q) => q.eq('shareLinkId', shareLinkId))
      .unique();
    if (linkStats)
      await ctx.db.patch(linkStats._id, { viewCount: linkStats.viewCount + 1, lastViewedAt: now });
    else
      await ctx.db.insert('shareLinkViewStats', {
        shareLinkId,
        planId,
        viewCount: 1,
        lastViewedAt: now,
      });
  }
  return true;
}

/** Drops a share link's counters when the link itself is deleted. */
export async function deleteShareLinkViewStats(
  ctx: Pick<MutationCtx, 'db'>,
  shareLinkId: Id<'shareLinks'>,
): Promise<void> {
  const rows = await ctx.db
    .query('shareLinkViewStats')
    .withIndex('by_shareLinkId', (q) => q.eq('shareLinkId', shareLinkId))
    .take(1);
  for (const row of rows) await ctx.db.delete(row._id);
}

/** Records a dashboard view by the plan's owner or a workspace member. */
export const recordPlanView = mutation({
  args: { planId: v.id('plans') },
  returns: recordResult,
  handler: async (ctx, args) => {
    const user = await authComponent.getAuthUser(ctx);
    if (!user) throw new ConvexError('Unauthenticated');
    const plan = await ctx.db.get(args.planId);
    if (!plan) throw new ConvexError('Plan not found');
    const kind = await viewKindForUser(ctx, plan, user._id);
    if (!kind) throw new ConvexError('Access denied');
    if (!isVisiblePlan(plan)) throw new ConvexError('Plan not found');
    if (await isAccountBeingDeleted(ctx, user._id)) return { counted: false };
    const counted = await recordView(ctx, {
      plan,
      viewerKey: `user:${user._id}`,
      kind,
      now: Date.now(),
    });
    return { counted };
  },
});

/**
 * Records a view through a public share link. Signed-in viewers are deduped by
 * account; anonymous visitors by a per-plan hash of their client id. The owner
 * (or a workspace member) opening their own link counts under their usual
 * kind, not the link.
 */
export const recordSharedPlanView = mutation({
  args: {
    token: v.string(),
    accessProof: v.optional(shareAccessProofValidator),
    visitorId: v.string(),
  },
  returns: recordResult,
  handler: async (ctx, args) => {
    const { shareLink, plan } = await requireSharedPlanAccess(ctx, {
      token: args.token,
      ...(args.accessProof ? { accessProof: args.accessProof } : {}),
    });
    const user = await authComponent.safeGetAuthUser(ctx);
    let viewerKey: string;
    let kind: PlanViewKind = 'share';
    if (user) {
      if (await isAccountBeingDeleted(ctx, user._id)) return { counted: false };
      viewerKey = `user:${user._id}`;
      kind = (await viewKindForUser(ctx, plan, user._id)) ?? 'share';
    } else {
      if (!VISITOR_ID_PATTERN.test(args.visitorId)) throw new ConvexError('Invalid visitor id');
      viewerKey = await anonymousViewerKey(plan._id, args.visitorId);
    }
    const counted = await recordView(ctx, {
      plan,
      viewerKey,
      kind,
      shareLinkId: shareLink._id,
      now: Date.now(),
    });
    return { counted };
  },
});

/** View totals for a plan the caller can read (owner or workspace member). */
export const getPlanViewStats = query({
  args: { planId: v.id('plans') },
  returns: v.union(planViewStatsValidator, v.null()),
  handler: async (ctx, args) => {
    const user = await authComponent.safeGetAuthUser(ctx);
    if (!user) return null;
    const plan = await ctx.db.get(args.planId);
    if (!plan) return null;
    if (!(await viewKindForUser(ctx, plan, user._id))) return null;
    if (!isVisiblePlan(plan)) return null;
    const stats = await ctx.db
      .query('planViewStats')
      .withIndex('by_planId', (q) => q.eq('planId', args.planId))
      .unique();
    return {
      totalViews: stats?.totalViews ?? 0,
      ownerViews: stats?.ownerViews ?? 0,
      workspaceViews: stats?.workspaceViews ?? 0,
      shareViews: stats?.shareViews ?? 0,
      uniqueViewers: stats?.uniqueViewers ?? 0,
      lastViewedAt: stats?.lastViewedAt ?? null,
    };
  },
});

/**
 * View totals for the viewed plans in the list `getMyPublishedPlans` shows,
 * paginated so owners with many plans get every count. Separate from that
 * query so a new view re-sends only these small rows instead of re-reading
 * pages of full plan documents.
 */
export const listMyPlanViewCounts = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: v.object({
    page: v.array(v.object({ planId: v.id('plans'), totalViews: v.number() })),
    isDone: v.boolean(),
    continueCursor: v.string(),
    splitCursor: v.optional(v.union(v.string(), v.null())),
    pageStatus: v.optional(
      v.union(v.literal('SplitRecommended'), v.literal('SplitRequired'), v.null()),
    ),
  }),
  handler: async (ctx, args) => {
    const user = await authComponent.safeGetAuthUser(ctx);
    if (!user) return { page: [], isDone: true, continueCursor: '' };
    const ownerId = await resolvePublishedPlansOwnerId(ctx, user._id);
    const result = await ctx.db
      .query('planViewStats')
      .withIndex('by_ownerId', (q) => q.eq('ownerId', ownerId))
      // Newest first, like the plan list, so the top of the sidebar fills in first.
      .order('desc')
      .paginate(args.paginationOpts);
    return {
      ...result,
      page: result.page.map((row) => ({ planId: row.planId, totalViews: row.totalViews })),
    };
  },
});
