import { canonicalPlanAgent, normalizePlanLookupText } from '@agendex/shared/plan-download-lookup';
import { paginationOptsValidator } from 'convex/server';
import { ConvexError, v, type Infer } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { type MutationCtx, type QueryCtx, mutation, query } from './_generated/server';
import { authComponent } from './auth';
import { requireSubscriptionForUserId } from './entitlements';
import { deletePlanRelatedData } from './planDeletion';
import { refreshFilePlanMentions } from './filePlanMentionIndex';
import { approximatePlanBytes } from './ownerPlanScan';
import { normalizePlanSourcePath, planMatchesSource } from './planSourcePath';
import { plannotatorIndexFields } from './plannotatorLive';
import { findSharedPlanAccess, shareAccessProofValidator } from './shareAccess';
import {
  dedupeVisiblePlans,
  dedupeSearchPlans,
  filterVisiblePlans,
  isVisiblePlan,
  metadataWithPlanValueAssessment,
} from './planVisibility';
import { ensureBaselinePlanVersion, planContentChanged, recordPlanVersion } from './planVersioning';
import { hasActiveSubscriptionForUserId } from './subscriptions';
import {
  planListItemValidator,
  planMetadataValidator,
  planValidator,
  toPlanDto,
  toPlanListItemDto,
} from './validators';
import { sharedPlanDtoValidator, toSharedPlanDto } from './sharedPlanDto';

const publishPlanArgs = {
  localPlanId: v.string(),
  agent: v.string(),
  title: v.string(),
  content: v.string(),
  format: v.string(),
  filePath: v.optional(v.string()),
  workspace: v.optional(v.string()),
  metadata: v.optional(planMetadataValidator),
};

type PublishPlanArgs = {
  localPlanId: string;
  agent: string;
  title: string;
  content: string;
  format: string;
  filePath?: string;
  workspace?: string;
  metadata?: Infer<typeof planMetadataValidator>;
};

async function publishPlanDocument(ctx: MutationCtx, args: PublishPlanArgs): Promise<Doc<'plans'>> {
  const user = await authComponent.getAuthUser(ctx);
  if (!user) throw new ConvexError('Unauthenticated');

  await requireSubscriptionForUserId(ctx, user._id);

  const ownerId = user._id;
  const now = Date.now();
  const metadata = metadataWithPlanValueAssessment(args.metadata, {
    title: args.title,
    content: args.content,
  });
  const existing = await ctx.db
    .query('plans')
    .withIndex('by_owner_localPlanId', (q) =>
      q.eq('ownerId', ownerId).eq('localPlanId', args.localPlanId),
    )
    .first();

  let planId: Id<'plans'>;
  if (existing && !planContentChanged(existing, args)) {
    // Identity-only republish: omitted optional fields (e.g. a retry without
    // metadata) keep their stored values so source-scoped cleanup still matches.
    await ctx.db.patch(existing._id, {
      ...(args.workspace !== undefined && { workspace: args.workspace }),
      ...(args.filePath !== undefined && { filePath: args.filePath }),
      ...(args.metadata !== undefined && {
        metadata,
        ...plannotatorIndexFields(metadata, args.filePath ?? existing.filePath),
      }),
    });
    planId = existing._id;
  } else if (existing) {
    await ensureBaselinePlanVersion(ctx, {
      ownerId,
      planId: existing._id,
      version: existing.version,
      snapshot: {
        title: existing.title,
        content: existing.content,
        format: existing.format,
        filePath: existing.filePath,
        workspace: existing.workspace,
        metadata: existing.metadata,
      },
      createdAt: existing.updatedAt,
    });

    const newVersion = existing.version + 1;
    const snapshot = {
      title: args.title,
      content: args.content,
      format: args.format,
      filePath: args.filePath,
      workspace: args.workspace,
      metadata,
    };
    await ctx.db.patch(existing._id, {
      agent: args.agent,
      titleNormalized: normalizePlanLookupText(args.title),
      agentNormalized: canonicalPlanAgent(args.agent),
      ...snapshot,
      ...plannotatorIndexFields(metadata, args.filePath),
      version: newVersion,
      updatedAt: now,
    });
    await recordPlanVersion(ctx, {
      ownerId,
      planId: existing._id,
      version: newVersion,
      snapshot,
      source: 'editor',
      createdAt: now,
    });
    planId = existing._id;
  } else {
    planId = await ctx.db.insert('plans', {
      ownerId,
      localPlanId: args.localPlanId,
      agent: args.agent,
      title: args.title,
      titleNormalized: normalizePlanLookupText(args.title),
      agentNormalized: canonicalPlanAgent(args.agent),
      content: args.content,
      format: args.format,
      filePath: args.filePath,
      workspace: args.workspace,
      metadata,
      ...plannotatorIndexFields(metadata, args.filePath, { insert: true }),
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    await recordPlanVersion(ctx, {
      ownerId,
      planId,
      version: 1,
      snapshot: {
        title: args.title,
        content: args.content,
        format: args.format,
        filePath: args.filePath,
        workspace: args.workspace,
        metadata,
      },
      source: 'editor',
      createdAt: now,
    });
  }

  const published = await ctx.db.get(planId);
  if (!published) throw new ConvexError('Plan not found');
  // Refresh only patches internal index fields excluded by toPlanDto.
  await refreshFilePlanMentions(ctx, published);
  return published;
}

export const publishPlan = mutation({
  args: publishPlanArgs,
  returns: v.id('plans'),
  handler: async (ctx, args) => (await publishPlanDocument(ctx, args))._id,
});

export const publishPlanWithSnapshot = mutation({
  args: publishPlanArgs,
  returns: planValidator,
  handler: async (ctx, args) => toPlanDto(await publishPlanDocument(ctx, args)),
});

// Resolves whose plans `getMyPublishedPlans` returns: your own, unless you lack
// an active subscription but belong to a workspace whose owner has one — then
// you see that owner's plans. Preserves the pre-pagination branching exactly.
export async function resolvePublishedPlansOwnerId(ctx: QueryCtx, userId: string): Promise<string> {
  const ownActive = await hasActiveSubscriptionForUserId(ctx, userId);
  if (ownActive) return userId;

  const membership = await ctx.db
    .query('workspaceMembers')
    .withIndex('by_member', (q) => q.eq('memberId', userId))
    .first();
  if (membership) {
    const ownerActive = await hasActiveSubscriptionForUserId(ctx, membership.workspaceOwnerId);
    if (ownerActive) return membership.workspaceOwnerId;
  }
  return userId;
}

export const getMyPublishedPlans = query({
  args: { paginationOpts: paginationOptsValidator },
  returns: v.object({
    page: v.array(planListItemValidator),
    isDone: v.boolean(),
    continueCursor: v.string(),
    splitCursor: v.optional(v.union(v.string(), v.null())),
    pageStatus: v.optional(
      v.union(v.literal('SplitRecommended'), v.literal('SplitRequired'), v.null()),
    ),
  }),
  handler: async (ctx, args) => {
    const user = await authComponent.safeGetAuthUser(ctx);
    if (!user) {
      return { page: [], isDone: true, continueCursor: '' };
    }

    const ownerId = await resolvePublishedPlansOwnerId(ctx, user._id);

    // Paginate rather than `.collect()`: a single query must never read an
    // unbounded number of plans, nor exceed Convex's per-transaction read
    // limits as plan count/content grows (the byte limit binds well before the
    // doc limit, since each plan carries its full content). `useCloudPlans`
    // walks every page client-side, so full-set aggregation still works.
    // Post-filtering shrinks a page but leaves the cursor valid.
    const result = await ctx.db
      .query('plans')
      .withIndex('by_owner', (q) => q.eq('ownerId', ownerId))
      .order('desc')
      .paginate(args.paginationOpts);

    // Strip `content` from list items: the list UI renders only metadata, and
    // shipping every plan's full body makes each reactive page push cost
    // O(total content bytes) per client. The detail view hydrates content via
    // `getMyPlanContent`; content search runs server-side via `searchMyPlans`.
    // Note this trims the wire payload, not the DB read — the paginated read
    // above still counts full document bytes against the transaction limit.
    return {
      ...result,
      page: dedupeVisiblePlans(filterVisiblePlans(result.page)).map(toPlanListItemDto),
    };
  },
});

// Content for a single plan, fetched when the user opens it. Same access rules
// as `getPlan`, but returns null instead of throwing: this backs a reactive
// `useQuery` in the list UI, where a stale URL or a just-deleted plan must
// degrade to "no content", not crash to the error boundary. Takes a plain
// string and normalizes it so malformed ids (e.g. a local-mode id left in the
// URL when switching to cloud mode) can't fail argument validation.
export const getMyPlanContent = query({
  args: { planId: v.string() },
  returns: v.union(v.object({ content: v.string() }), v.null()),
  handler: async (ctx, args) => {
    const user = await authComponent.safeGetAuthUser(ctx);
    if (!user) return null;

    const planId = ctx.db.normalizeId('plans', args.planId);
    if (!planId) return null;

    const plan = await ctx.db.get(planId);
    if (!plan) return null;

    if (plan.ownerId !== user._id) {
      const membership = await ctx.db
        .query('workspaceMembers')
        .withIndex('by_workspace_member', (q) =>
          q.eq('workspaceOwnerId', plan.ownerId).eq('memberId', user._id),
        )
        .first();
      if (!membership) return null;

      const ownerActive = await hasActiveSubscriptionForUserId(ctx, plan.ownerId);
      if (!ownerActive) return null;
    }

    if (!isVisiblePlan(plan)) return null;

    return { content: plan.content };
  },
});

// Cap on server-side content-search matches. Search results are read as full
// documents, so this bounds the transaction's read cost the same way the list
// page size does. Relevance ordering means the cap drops the weakest matches.
const CONTENT_SEARCH_MAX_RESULTS = 25;

// Full-text content search over the same plan set `getMyPublishedPlans`
// returns. List items no longer carry `content`, so the client can't substring
// match it; instead it unions these ids into its metadata-search results.
export const searchMyPlans = query({
  args: { searchTerm: v.string() },
  returns: v.array(v.id('plans')),
  handler: async (ctx, args) => {
    const term = args.searchTerm.trim();
    if (!term) return [];

    const user = await authComponent.safeGetAuthUser(ctx);
    if (!user) return [];

    const ownerId = await resolvePublishedPlansOwnerId(ctx, user._id);

    const matches = await ctx.db
      .query('plans')
      .withSearchIndex('search_content', (q) => q.search('content', term).eq('ownerId', ownerId))
      .take(CONTENT_SEARCH_MAX_RESULTS);

    return dedupeSearchPlans(filterVisiblePlans(matches)).map((plan) => plan._id);
  },
});

export const getPlan = query({
  args: { planId: v.id('plans') },
  returns: planValidator,
  handler: async (ctx, args) => {
    const user = await authComponent.getAuthUser(ctx);
    if (!user) {
      throw new ConvexError('Unauthenticated');
    }

    const plan = await ctx.db.get(args.planId);
    if (!plan) {
      throw new ConvexError('Plan not found');
    }

    if (plan.ownerId !== user._id) {
      const membership = await ctx.db
        .query('workspaceMembers')
        .withIndex('by_workspace_member', (q) =>
          q.eq('workspaceOwnerId', plan.ownerId).eq('memberId', user._id),
        )
        .first();

      if (!membership) {
        throw new ConvexError('Access denied');
      }

      const ownerActive = await hasActiveSubscriptionForUserId(ctx, plan.ownerId);
      if (!ownerActive) {
        throw new ConvexError('Access denied');
      }
    }

    if (!isVisiblePlan(plan)) {
      throw new ConvexError('Plan not found');
    }

    return toPlanDto(plan);
  },
});

export const getPlanByShareToken = query({
  args: {
    token: v.string(),
    accessProof: v.optional(shareAccessProofValidator),
  },
  returns: v.union(
    sharedPlanDtoValidator,
    v.object({
      passwordRequired: v.literal(true),
    }),
    // Revoked/expired links and deleted plans are an expected state for a
    // public page, so they return a variant instead of throwing during render.
    v.object({
      unavailable: v.literal(true),
      reason: v.union(v.literal('revoked'), v.literal('plan_not_found')),
    }),
  ),
  handler: async (ctx, args) => {
    const access = await findSharedPlanAccess(ctx, {
      token: args.token,
      ...(args.accessProof ? { accessProof: args.accessProof } : {}),
    });

    if (access.kind === 'unavailable') {
      return { unavailable: true as const, reason: access.reason };
    }

    if (access.kind === 'password_required') {
      return { passwordRequired: true as const };
    }

    return toSharedPlanDto(access.plan);
  },
});

export const renamePlan = mutation({
  args: {
    planId: v.id('plans'),
    title: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await authComponent.getAuthUser(ctx);
    if (!user) {
      throw new ConvexError('Unauthenticated');
    }

    await requireSubscriptionForUserId(ctx, user._id);

    const plan = await ctx.db.get(args.planId);
    if (!plan) {
      throw new ConvexError('Plan not found');
    }

    if (plan.ownerId !== user._id) {
      throw new ConvexError('Access denied');
    }

    const title = args.title.trim();
    if (!title) {
      throw new ConvexError('Title cannot be empty');
    }

    if (plan.title === title) {
      return null;
    }

    await ensureBaselinePlanVersion(ctx, {
      ownerId: user._id,
      planId: args.planId,
      version: plan.version,
      snapshot: plan,
      createdAt: plan.updatedAt,
    });
    const version = plan.version + 1;
    const now = Date.now();
    const snapshot = { ...plan, title };
    await ctx.db.patch(args.planId, {
      title,
      titleNormalized: normalizePlanLookupText(title),
      agentNormalized: canonicalPlanAgent(plan.agent),
      version,
      updatedAt: now,
    });
    await recordPlanVersion(ctx, {
      ownerId: user._id,
      planId: args.planId,
      version,
      snapshot,
      source: 'editor',
      createdAt: now,
    });
    await refreshFilePlanMentions(ctx, args.planId);
    return null;
  },
});

export const updatePlanContent = mutation({
  args: {
    planId: v.id('plans'),
    title: v.string(),
    content: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await authComponent.getAuthUser(ctx);
    if (!user) {
      throw new ConvexError('Unauthenticated');
    }

    await requireSubscriptionForUserId(ctx, user._id);

    const plan = await ctx.db.get(args.planId);
    if (!plan) {
      throw new ConvexError('Plan not found');
    }

    if (plan.ownerId !== user._id) {
      throw new ConvexError('Access denied');
    }

    if (!planContentChanged(plan, args)) {
      return null;
    }

    await ensureBaselinePlanVersion(ctx, {
      ownerId: user._id,
      planId: args.planId,
      version: plan.version,
      snapshot: {
        title: plan.title,
        content: plan.content,
        format: plan.format,
        filePath: plan.filePath,
        workspace: plan.workspace,
        metadata: plan.metadata,
      },
      createdAt: plan.updatedAt,
    });

    const newVersion = plan.version + 1;
    const now = Date.now();
    const metadata = metadataWithPlanValueAssessment(plan.metadata, {
      title: args.title,
      content: args.content,
    });
    const snapshot = {
      title: args.title,
      content: args.content,
      format: plan.format,
      filePath: plan.filePath,
      workspace: plan.workspace,
      metadata,
    };

    await ctx.db.patch(args.planId, {
      title: args.title,
      titleNormalized: normalizePlanLookupText(args.title),
      agentNormalized: canonicalPlanAgent(plan.agent),
      content: args.content,
      metadata,
      version: newVersion,
      updatedAt: now,
    });

    await recordPlanVersion(ctx, {
      ownerId: user._id,
      planId: args.planId,
      version: newVersion,
      snapshot,
      source: 'editor',
      createdAt: now,
    });
    await refreshFilePlanMentions(ctx, args.planId);
    return null;
  },
});
export const deletePlan = mutation({
  args: { planId: v.id('plans') },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await authComponent.getAuthUser(ctx);
    if (!user) {
      throw new ConvexError('Unauthenticated');
    }

    // Deleting is cleanup: owners can do it without an active subscription.
    const plan = await ctx.db.get(args.planId);
    if (!plan) {
      throw new ConvexError('Plan not found');
    }

    if (plan.ownerId !== user._id) {
      throw new ConvexError('Access denied');
    }

    await deletePlanRelatedData(ctx, { planId: args.planId });

    await ctx.db.delete(args.planId);
    return null;
  },
});

/**
 * Related-data cleanup fans out several deletes per plan, so keep each
 * transaction well within Convex write limits.
 */
// At most 512 indexed file mentions accompany each deleted plan.
const DELETE_SOURCE_BATCH_SIZE = 3;

/**
 * Plans read per call. Each plan doc carries its full content (up to ~1MB),
 * so this matches the dashboard's list page size to stay inside the
 * per-transaction read budget even when few rows match the source.
 */
const DELETE_SOURCE_SCAN_LIMIT = 25;
/** Approximate plan bytes read per call (see OWNER_PLAN_SCAN_MAX_BYTES). */
const DELETE_SOURCE_SCAN_MAX_BYTES = 4 * 1024 * 1024;

/**
 * Deletes a bounded batch of the caller's plans synced from one custom source
 * dir. Callers repeat until `done` is true: matching server-side covers rows
 * beyond whatever page of plans the client has loaded, and the batch bound
 * keeps each call's deletes inside transaction limits for large sources.
 *
 * Callers start with `cursor: 0` and pass back the returned `cursor`. Each call
 * resumes at that `_creationTime` among the owner's custom-dir plans and
 * reads at most DELETE_SOURCE_SCAN_LIMIT plans or
 * DELETE_SOURCE_SCAN_MAX_BYTES, whichever comes first. Calls without a cursor
 * (dashboards built before it existed) keep the old rescan-from-the-start
 * behaviour, which their loop relies on to finish.
 *
 * Owners can run this without an active subscription: removing data is cleanup.
 */
export const deleteMyPlansBySource = mutation({
  args: { customDir: v.string(), cursor: v.optional(v.number()) },
  returns: v.object({ deleted: v.number(), done: v.boolean(), cursor: v.optional(v.number()) }),
  handler: async (ctx, args) => {
    const user = await authComponent.getAuthUser(ctx);
    if (!user) {
      throw new ConvexError('Unauthenticated');
    }

    const target = normalizePlanSourcePath(args.customDir);
    if (!target) {
      throw new ConvexError('customDir is required');
    }

    const cursor = args.cursor;
    const bounded = cursor !== undefined;
    const matches: Array<Id<'plans'>> = [];
    let scanned = 0;
    let bytes = 0;
    let lastScannedCreationTime: number | undefined;
    let scanComplete = true;
    // `gte` (not `gt`): a non-matching row at the cursor is re-read once, but a
    // row sharing that `_creationTime` can never be skipped.
    for await (const plan of ctx.db.query('plans').withIndex('by_owner_and_metadataSource', (q) => {
      const custom = q.eq('ownerId', user._id).eq('metadata.source', 'custom-dir');
      return bounded ? custom.gte('_creationTime', cursor) : custom;
    })) {
      scanned++;
      bytes += approximatePlanBytes(plan);
      lastScannedCreationTime = plan._creationTime;
      if (planMatchesSource(plan.metadata, target)) {
        matches.push(plan._id);
      }
      if (matches.length >= DELETE_SOURCE_BATCH_SIZE) {
        scanComplete = false;
        break;
      }
      const overBudget =
        scanned >= DELETE_SOURCE_SCAN_LIMIT || bytes >= DELETE_SOURCE_SCAN_MAX_BYTES;
      // Only stop where the next call's cursor moves forward; otherwise rows
      // sharing one `_creationTime` could make every call re-read the same set.
      if (bounded && overBudget && plan._creationTime > cursor) {
        scanComplete = false;
        break;
      }
    }

    for (const planId of matches) {
      await deletePlanRelatedData(ctx, { planId });
      await ctx.db.delete(planId);
    }

    return {
      deleted: matches.length,
      done: scanComplete,
      ...(bounded && !scanComplete && lastScannedCreationTime !== undefined
        ? { cursor: lastScannedCreationTime }
        : {}),
    };
  },
});
