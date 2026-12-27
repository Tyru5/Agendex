import { parseFilePlanQuery } from '@agendex/web';
import { api } from '@convex/_generated/api';
import { usePaginatedQuery_experimental, useQuery_experimental, useMutation } from 'convex/react';
import { useEffect, useMemo, useState } from 'react';

const EMPTY_IDS: ReadonlySet<string> = new Set();
const PAGE_SIZE = 100;
// A common alternative costs at most nine mention reads, including the overflow row.
const RESTART_LIMIT = 8;
const SAMPLE_TIMEOUT_MS = 100;

/** Reactive subscriptions switch atomically on workspace/query changes; all pages are walked. */
export function useCloudFilePlanSearch(query: string, workspace?: string, enabled = true) {
  const parsed = useMemo(() => parseFilePlanQuery(query), [query]);
  const key = JSON.stringify([parsed.files, workspace]);
  // Undefined means undecided; null locks in the original order.
  const [settled, setSettled] = useState<{ key: string; first?: string | null }>();
  useEffect(() => {
    if (settled?.key === key) return;
    const timer = setTimeout(() => setSettled({ key }), 200);
    return () => clearTimeout(timer);
  }, [key, settled?.key]);
  const searching = enabled && parsed.files.length > 0 && !parsed.error;
  const active = searching && settled?.key === key;
  const first = active && settled.first;
  const files = first ? [first, ...parsed.files.filter((path) => path !== first)] : parsed.files;
  // Object form returns query failures instead of throwing during render, so a
  // failed `file:` lookup degrades to an inline error rather than blanking the dashboard.
  const lookup = usePaginatedQuery_experimental({
    query: api.filePlanMentions.lookup,
    args: active ? { files, workspace } : 'skip',
    initialNumItems: PAGE_SIZE,
  });
  const { canLoadMore, loadMore } = lookup;

  // A full first range establishes that the first path is common. Check only
  // the others, once, before requesting any continuation cursor.
  const deciding = active && files.length > 1 && first === undefined && lookup.status === 'success';
  const sampling = deciding && canLoadMore && lookup.data.length <= RESTART_LIMIT;
  const counts = useQuery_experimental({
    query: api.filePlanMentions.counts,
    args: sampling ? { paths: files.slice(1), workspace, limit: RESTART_LIMIT } : 'skip',
  });
  const estimates = counts.status === 'success' ? counts.data : undefined;
  useEffect(() => {
    if (!deciding) return;
    if (sampling && counts.status === 'pending') {
      const timer = setTimeout(() => setSettled({ key, first: null }), SAMPLE_TIMEOUT_MS);
      return () => clearTimeout(timer);
    }
    // Changing the query args starts a fresh Convex pagination, never a continuation.
    const rare = estimates
      ?.filter((row) => row.exact && row.count <= RESTART_LIMIT)
      .sort((a, b) => a.count - b.count)[0];
    setSettled({ key, first: rare?.path ?? null });
  }, [deciding, sampling, key, counts.status, estimates]);
  useEffect(() => {
    if (active && !deciding && canLoadMore) loadMore(PAGE_SIZE);
  }, [active, deciding, canLoadMore, loadMore]);
  const indexingQuery = useQuery_experimental({
    query: api.filePlanMentions.indexingStatus,
    args: enabled ? {} : 'skip',
  });
  const indexing = indexingQuery.status === 'success' ? indexingQuery.data : undefined;
  const ensureIndex = useMutation(api.filePlanMentions.ensureIndex);
  useEffect(() => {
    if (enabled && indexing?.complete === false)
      void ensureIndex({}).catch(() => {
        /* Cron retries migration; existing indexed results stay available. */
      });
  }, [enabled, ensureIndex, indexing?.complete]);
  const lookupFailed = active && lookup.status === 'error';
  const ids = useMemo(
    () => (active && !sampling && !lookupFailed ? new Set<string>(lookup.data ?? []) : EMPTY_IDS),
    [active, sampling, lookup.data, lookupFailed],
  );
  return {
    indexingComplete: indexing?.complete,
    ids: enabled && (parsed.files.length || parsed.error) ? ids : undefined,
    loading:
      searching && !lookupFailed && (!active || lookup.status !== 'success' || lookup.canLoadMore),
    error: enabled
      ? (parsed.error ?? (lookupFailed ? 'File lookup failed. Try again in a moment.' : null))
      : null,
    notice:
      enabled && parsed.files.length && indexing && !indexing.complete
        ? 'Some synced file references are not indexed yet; results and counts may be incomplete.'
        : undefined,
  };
}
