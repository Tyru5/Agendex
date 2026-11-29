import { refreshFilePlanMentions } from './filePlanMentionIndex';
import { ProFeature } from '@agendex/shared/types';
import { canonicalPlanAgent, normalizePlanLookupText } from '@agendex/shared/plan-download-lookup';
import { ConvexError, v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { authComponent } from './auth';
import { requireFeature } from './entitlements';
import { plannotatorIndexFields } from './plannotatorLive';
import { assessPlanForVisibility, metadataWithPlanValueAssessment } from './planVisibility';
import {
  PLAN_VERSION_LIST_BUDGET_BYTES,
  readPlanVersionsWithinBudget,
  recordPlanVersion,
} from './planVersioning';
import { planVersionValidator, toPlanVersionDto } from './validators';

/**
 * Newest versions returned by `listForPlan`. Convex reads whole documents, so
 * every listed version costs its full snapshot in read bandwidth even though
 * only summary fields are returned; the cap keeps that bounded for plans with
 * long CLI-sync histories.
 */
export const MAX_LISTED_PLAN_VERSIONS = 100;

export const listForPlan = query({
  args: { planId: v.id('plans') },
  returns: v.array(
    v.object({
      _id: v.id('planVersions'),
      version: v.number(),
      title: v.string(),
      source: v.optional(
        v.union(
          v.literal('cli_sync'),
          v.literal('editor'),
          v.literal('restore'),
          v.literal('backfill'),
        ),
      ),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const user = await authComponent.getAuthUser(ctx);
    if (!user) {
      throw new ConvexError('Unauthenticated');
    }

    await requireFeature(ctx, ProFeature.PLAN_HISTORY);

    const plan = await ctx.db.get(args.planId);
    if (!plan) {
      throw new ConvexError('Plan not found');
    }

    if (plan.ownerId !== user._id) {
      throw new ConvexError('Access denied');
    }

    // Intentionally does not gate on `isVisiblePlan(plan)`: the owner needs to
    // see version history for a plan hidden by the low-value classifier in
    // order to find a good snapshot to restore.
    const { rows: versions } = await readPlanVersionsWithinBudget(ctx, {
      planId: args.planId,
      order: 'desc',
      maxRows: MAX_LISTED_PLAN_VERSIONS,
      budgetBytes: PLAN_VERSION_LIST_BUDGET_BYTES,
    });

    return versions.map((ver) => ({
      _id: ver._id,
      version: ver.version,
      title: ver.title,
      source: ver.source,
      createdAt: ver.createdAt,
    }));
  },
});

export const getVersion = query({
  args: { planId: v.id('plans'), version: v.number() },
  // Null when the version was pruned by history retention while a view had it selected.
  returns: v.union(planVersionValidator, v.null()),
  handler: async (ctx, args) => {
    const user = await authComponent.getAuthUser(ctx);
    if (!user) {
      throw new ConvexError('Unauthenticated');
    }

    await requireFeature(ctx, ProFeature.PLAN_HISTORY);

    const plan = await ctx.db.get(args.planId);
    if (!plan) {
      throw new ConvexError('Plan not found');
    }

    if (plan.ownerId !== user._id) {
      throw new ConvexError('Access denied');
    }

    // Intentionally does not gate on `isVisiblePlan(plan)`: see listForPlan.
    const snapshot = await ctx.db
      .query('planVersions')
      .withIndex('by_plan_version', (q) => q.eq('planId', args.planId).eq('version', args.version))
      .first();

    if (!snapshot) return null;

    return toPlanVersionDto(snapshot);
  },
});

export const restore = mutation({
  args: { planId: v.id('plans'), version: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await authComponent.getAuthUser(ctx);
    if (!user) {
      throw new ConvexError('Unauthenticated');
    }

    await requireFeature(ctx, ProFeature.PLAN_HISTORY);

    const plan = await ctx.db.get(args.planId);
    if (!plan) {
      throw new ConvexError('Plan not found');
    }

    if (plan.ownerId !== user._id) {
      throw new ConvexError('Access denied');
    }

    // Intentionally does not gate on `isVisiblePlan(plan)` here: restoring is how
    // an owner recovers a plan that was previously (and possibly incorrectly)
    // marked low-value, so the current plan's visibility must not block this
    // path. The snapshot being restored is validated below instead.
    const snapshot = await ctx.db
      .query('planVersions')
      .withIndex('by_plan_version', (q) => q.eq('planId', args.planId).eq('version', args.version))
      .first();

    if (!snapshot) {
      throw new ConvexError('Version not found');
    }

    const restoredAssessment = assessPlanForVisibility({
      title: snapshot.title,
      content: snapshot.content,
      metadata: snapshot.metadata,
    });
    if (restoredAssessment.lowValue) {
      throw new ConvexError('This version cannot be restored because it has no plan content');
    }

    const newVersion = plan.version + 1;
    const now = Date.now();
    const metadata = metadataWithPlanValueAssessment(snapshot.metadata, {
      title: snapshot.title,
      content: snapshot.content,
    });

    const restoredSnapshot = {
      title: snapshot.title,
      content: snapshot.content,
      format: snapshot.format,
      filePath: snapshot.filePath,
      workspace: snapshot.workspace,
      metadata,
    };

    await ctx.db.patch(args.planId, {
      ...restoredSnapshot,
      ...plannotatorIndexFields(metadata, snapshot.filePath),
      titleNormalized: normalizePlanLookupText(snapshot.title),
      agentNormalized: canonicalPlanAgent(plan.agent),
      version: newVersion,
      updatedAt: now,
    });

    await recordPlanVersion(ctx, {
      ownerId: user._id,
      planId: args.planId,
      version: newVersion,
      snapshot: restoredSnapshot,
      source: 'restore',
      createdAt: now,
    });
    await refreshFilePlanMentions(ctx, args.planId);
    return null;
  },
});
