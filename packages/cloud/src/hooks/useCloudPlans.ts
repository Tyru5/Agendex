import type { Plan } from '@agendex/web';
import { api } from '@convex/_generated/api';
import { usePaginatedQuery, usePaginatedQuery_experimental } from 'convex/react';
import { useEffect, useMemo } from 'react';

// Page size for the paginated `getMyPublishedPlans` query. Deliberately small:
// even though the query strips `content` from the response, the server still
// reads full documents (up to ~1MB each) against Convex's ~8MB per-query read
// budget, so the page count must stay low enough that one page's underlying
// docs don't blow it. The hook eagerly loads every page below, so a smaller
// page only costs extra round-trips, not completeness.
const PLANS_PAGE_SIZE = 25;
// Stats rows are tiny, so view counts load in much larger pages.
const VIEW_COUNTS_PAGE_SIZE = 1000;

export function useCloudPlans(enabled = true): {
  plans: Plan[];
  loading: boolean;
  /** True once every page has been fetched (or the query failed). */
  complete: boolean;
  error: string | null;
} {
  const { results, status, loadMore } = usePaginatedQuery(
    api.plans.getMyPublishedPlans,
    enabled ? {} : 'skip',
    { initialNumItems: PLANS_PAGE_SIZE },
  );
  // Kept out of the page query so a new view doesn't re-read full plan documents.
  // Object form returns failures instead of throwing, so missing counts (e.g. a
  // UI bundle ahead of its backend) never blank the plan list.
  const viewCountPages = usePaginatedQuery_experimental({
    query: api.planViews.listMyPlanViewCounts,
    args: enabled ? {} : 'skip',
    initialNumItems: VIEW_COUNTS_PAGE_SIZE,
  });
  const viewCountRows = viewCountPages.status === 'error' ? undefined : viewCountPages.data;
  const viewCounts = useMemo(
    () => new Map((viewCountRows ?? []).map((row) => [row.planId as string, row.totalViews])),
    [viewCountRows],
  );
  const { canLoadMore: canLoadMoreViewCounts, loadMore: loadMoreViewCounts } = viewCountPages;
  useEffect(() => {
    if (canLoadMoreViewCounts) loadMoreViewCounts(VIEW_COUNTS_PAGE_SIZE);
  }, [canLoadMoreViewCounts, loadMoreViewCounts]);

  // The list UI aggregates and searches over the FULL set (agent counts, tag
  // filters, content search), so eagerly walk every page. Each page is its own
  // bounded query — only the client ever holds the whole collection.
  useEffect(() => {
    if (status === 'CanLoadMore') loadMore(PLANS_PAGE_SIZE);
  }, [status, loadMore]);

  // `loading` covers only the first page so the list can render progressively;
  // `complete` waits until pagination is exhausted so callers that need the
  // full set (e.g. unseen-plan toast baselines) do not run early.
  const complete = status === 'Exhausted';

  // Memoized so re-renders that change neither plans nor counts keep row identity.
  const mapped = useMemo((): { plans: Plan[]; error: string | null } => {
    try {
      // Convex query returns untyped documents
      // oxlint-disable-next-line typescript/no-explicit-any
      const plans: Plan[] = results.map((p: any) => ({
        id: p._id,
        localPlanId: p.localPlanId,
        ownerId: p.ownerId,
        agent: p.agent,
        title: p.title,
        // List items ship without content (see getMyPublishedPlans); selected and
        // split-view panes hydrate via useHydratedCloudPlan / useCloudPlanContent.
        content: p.content ?? '',
        contentLoaded: typeof p.content === 'string',
        filePath: p.filePath ?? '',
        format: p.format,
        createdAt: new Date(p.createdAt).toISOString(),
        updatedAt: new Date(p.updatedAt).toISOString(),
        workspace: p.workspace,
        metadata: (p.metadata as Record<string, unknown>) ?? {},
        // Lets the Morning Brief show task progress without hydrating content.
        checklist: p.checklist,
        viewCount: viewCounts.get(p._id),
      }));
      return { plans, error: null };
    } catch (e) {
      return {
        plans: [],
        error: e instanceof Error ? e.message : 'Failed to load cloud plans',
      };
    }
  }, [results, viewCounts]);

  if (status === 'LoadingFirstPage') {
    return { plans: [], loading: true, complete: false, error: null };
  }
  if (mapped.error !== null) {
    return { plans: [], loading: false, complete: true, error: mapped.error };
  }
  return { plans: mapped.plans, loading: false, complete, error: null };
}
