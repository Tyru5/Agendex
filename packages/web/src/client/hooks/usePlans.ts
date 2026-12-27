import { useCallback, useEffect, useRef, useState } from 'react';
import { type AgentStats, api, getPlanList, type Plan, type PlanListSnapshot } from '../lib/api.ts';
import { createOrderedRefresh } from '../lib/ordered-refresh.ts';
import { seedSeen } from './useSeenPlans.ts';
import { useSocketEvent } from './useSocket.ts';

type PlanRefreshReason = 'manual' | 'realtime';

export function getPlanRefreshPresentation(
  hasLoaded: boolean,
  reason: PlanRefreshReason,
): { loading: boolean; refreshing: boolean } {
  return {
    loading: !hasLoaded,
    refreshing: hasLoaded && reason === 'manual',
  };
}

export function usePlans(
  filters: { agent?: string; q?: string; sort?: string },
  enabled = true,
  realtime = true,
) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initialLoadDone = useRef(false);
  const { agent, q, sort } = filters;
  const filtersRef = useRef(filters);
  const previous = useRef<PlanListSnapshot | undefined>(undefined);
  // One queue for the hook's lifetime: a slow response for stale filters must not
  // overwrite the list fetched for the current ones.
  const [orderedLoad] = useState(() =>
    createOrderedRefresh(
      () => getPlanList(filtersRef.current, previous.current),
      (snapshot) => {
        setError(null);
        if (snapshot === previous.current) return;
        seedSeen(snapshot.data.plans);
        setPlans(snapshot.data.plans);
        previous.current = snapshot;
      },
      (e) => {
        console.error('failed to fetch plans', e);
        setError(e instanceof Error ? e.message : 'unknown error');
      },
    ),
  );

  const refreshPlans = useCallback(
    async (reason: PlanRefreshReason) => {
      if (!enabled) return;
      const presentation = getPlanRefreshPresentation(initialLoadDone.current, reason);
      if (presentation.refreshing) setRefreshing(true);
      if (presentation.loading) setLoading(true);
      setError(null);
      filtersRef.current = { agent, q, sort };
      try {
        await orderedLoad.refresh();
      } finally {
        if (presentation.refreshing) setRefreshing(false);
        if (presentation.loading) {
          setLoading(false);
          initialLoadDone.current = true;
        }
      }
    },
    [agent, enabled, orderedLoad, q, sort],
  );

  const refresh = useCallback(() => refreshPlans('manual'), [refreshPlans]);
  const refreshFromRealtime = useCallback(() => {
    void refreshPlans('realtime');
  }, [refreshPlans]);

  useEffect(() => {
    if (enabled) void refresh();
    else {
      orderedLoad.invalidate();
      previous.current = undefined;
    }
  }, [refresh, enabled, orderedLoad]);

  useEffect(() => {
    if (!enabled) return;
    window.addEventListener('agendex:visibility-changed', refreshFromRealtime);
    return () => window.removeEventListener('agendex:visibility-changed', refreshFromRealtime);
  }, [enabled, refreshFromRealtime]);
  useSocketEvent('plan:updated', refreshFromRealtime, enabled && realtime);
  useSocketEvent('connection', refreshFromRealtime, enabled && realtime);

  return { plans, loading, refreshing, error, refresh };
}

/** Agent stats plus the last fetch error, so callers can surface failures. */
export function useAgentStats(enabled = true, realtime = true) {
  const [agents, setAgents] = useState<AgentStats[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [orderedLoad] = useState(() =>
    createOrderedRefresh(
      () => api.getAgents(),
      (next) => {
        setAgents(next);
        setError(null);
      },
      (e) => {
        console.error('failed to fetch agents', e);
        setError(e instanceof Error ? e.message : 'unknown error');
      },
    ),
  );

  const refresh = useCallback(() => {
    if (!enabled) return;
    void orderedLoad.refresh();
  }, [enabled, orderedLoad]);

  useEffect(() => {
    if (enabled) refresh();
  }, [refresh, enabled]);

  useEffect(() => {
    if (!enabled) return;
    window.addEventListener('agendex:visibility-changed', refresh);
    return () => window.removeEventListener('agendex:visibility-changed', refresh);
  }, [enabled, refresh]);
  useSocketEvent('plan:updated', refresh, enabled && realtime);
  useSocketEvent('connection', refresh, enabled && realtime);

  return { agents, error, refresh };
}

export function useAgents(enabled = true, realtime = true) {
  return useAgentStats(enabled, realtime).agents;
}
