import { TeamReviewPlanPanel } from './components/TeamReviews';
import { useCloudFilePlanSearch } from './hooks/useCloudFilePlanSearch.ts';
import { PlanReadProvider } from './components/PlanReadProvider.tsx';
import {
  AgentAvatarProvider,
  type AgentStats,
  type BriefReceipts,
  api as localApi,
  EmptyStateView,
  applyPlanFilters,
  useFilePlanSearch,
  collectionMoveIndex,
  type CrossAgentOptions,
  focusPlanSearchField,
  planLinkWorkReferences,
  getAppShortcuts,
  hasMorningBriefUpdates,
  hasToken,
  MAX_FOLDERS,
  MorningBrief,
  MorningBriefIcon,
  normalizeFilterValues,
  OfflineView,
  type Plan,
  type PlanViewMode,
  PlanList,
  PlanActionButton,
  PlanSourcesDialog,
  HiddenPlansRecoveryButton,
  type PlanReceiptState,
  type PlanSortBy,
  type PlanState,
  LazyPlanViewer,
  preloadPlanViewer,
  FilePlanLookupContext,
  localFilePlanCounts,
  filePlanSearchQuery,
  parseFilePlanQuery,
  SidebarResizeHandle,
  SkeletonBlock,
  sortForCollectionFilter,
  sortPlansByIdOrder,
  resolveMorningBriefSince,
  startViewTransition,
  TOUR_TARGET,
  useAgents,
  useBackendStatus,
  useCustomPlanSources,
  usePlanFolders,
  usePlanState,
  usePlanReceipt,
  usePlanSessionCost,
  type PlanSessionCostState,
  usePlanReceiptSummaries,
  usePlans,
  useProductTour,
  useSidebarWidth,
  workspacesFromPlans,
} from '@agendex/web';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import type { UsageSummary } from '@agendex/shared';
import { formatForDisplay, useHotkey } from '@tanstack/react-hotkeys';
import { useConvex, useConvexAuth, useMutation, useQuery } from 'convex/react';
import { AnimatePresence, LazyMotion, m, useReducedMotion } from 'motion/react';
import { loadMotionFeatures } from './lib/load-motion-features.ts';
import {
  parseAsNativeArrayOf,
  parseAsString,
  parseAsStringLiteral,
  throttle,
  useQueryState,
  useQueryStates,
} from 'nuqs';
import {
  lazy,
  Suspense,
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { Redirect, useLocation } from 'wouter';
import { CHART_PREF_STORAGE_KEY } from './chartPref.ts';
import {
  CloudPlanAnnotationsPanel,
  useCloudPlanAnnotations,
} from './components/CloudPlanAnnotationsPanel.tsx';
import {
  CloudPlannotatorBadge,
  CloudPlannotatorWritebackPanel,
} from './components/CloudPlannotatorPanel.tsx';
import { CloudPlanSourcesDialog } from './components/CloudPlanSourcesDialog.tsx';
import { BootLoadingView } from './components/BootLoadingView.tsx';
import { CloudUpgrade } from './components/CloudUpgrade.tsx';
import { LapsedPlanCleanup } from './components/LapsedPlanCleanup.tsx';
import { CommentThread } from './components/CommentThread.tsx';
import { DashboardTopbar } from './components/DashboardTopbar.tsx';
import { UploadIcon } from './components/topbar/TopbarIcons.tsx';
import { LocalIpDisclosureNotice } from './components/LocalIpDisclosureNotice.tsx';
import { PaywallGuard } from './components/PaywallGuard.tsx';
import { CloudPlanGitLinks } from './components/CloudPlanGitLinks.tsx';
import { PlanTagsBar } from './components/PlanTagsBar.tsx';
import { PlanViewCount } from './components/PlanViewCount.tsx';
import { PricingModal } from './components/PricingModal.tsx';
import { SharePlanDialog } from './components/SharePlanDialog.tsx';
import { useAuth } from './hooks/useAuth.ts';
import { useHydratedCloudPlan } from './hooks/useCloudPlanContent.ts';
import { useCloudPlanPreferences } from './hooks/useCloudPlanPreferences.ts';
import { useUnseenPlanToasts } from './hooks/useUnseenPlanToasts.ts';
import { useCloudPlans } from './hooks/useCloudPlans.ts';
import { useCloudPlanSearch } from './hooks/useCloudPlanSearch.ts';
import { useDaemonStatus } from './hooks/useDaemonStatus.ts';
import { useDesktopDaemonState } from './hooks/useDesktopDaemonState.ts';
import { useProductTourState } from './hooks/useProductTourState.ts';
import { useSubscription } from './hooks/useSubscription.ts';
import { useSyncIndicator } from './hooks/useSyncIndicator.ts';
import { useWorkspaceAccess } from './hooks/useWorkspaceAccess.ts';
import { buildDashboardTourSteps } from './tour.ts';
import { normalizeLocalDevUrl } from './lib/auth-client.ts';
import { findCloudCustomPlanSource, isConfiguredPlanSourcePath } from './lib/cloud-plan-sources.ts';
import { planTagMembershipsById } from './lib/plan-tag-memberships.ts';
import {
  canManageCustomPlanSources,
  canUseCloudPlanMetadata,
  listsOwnCloudPlans,
  canUsePersonalCloudMetadata,
  canUseDashboardFeatures,
  shouldQueryCloudPlanTags,
} from './lib/cloud-query-mode.ts';
import { getDesktopCloudToken, isDesktop, setDesktopModePref } from './lib/desktop.ts';
import { OUTLINE_PREF_STORAGE_KEY } from './outlinePref.ts';

// Import the component modules directly: a dynamic import of the package
// barrel would drag every export it re-exports into the lazy chunk.
const PlanEditor = lazy(() =>
  import('@agendex/web/components/PlanEditor.tsx').then((m) => ({
    default: m.PlanEditor,
  })),
);

const PlanCreator = lazy(() =>
  import('@agendex/web/components/PlanCreator.tsx').then((m) => ({
    default: m.PlanCreator,
  })),
);

const PlanUploader = lazy(() =>
  import('@agendex/web/components/PlanUploader.tsx').then((m) => ({
    default: m.PlanUploader,
  })),
);

const CloudPlanCreator = lazy(() =>
  import('./components/CloudPlanCreator.tsx').then((m) => ({
    default: m.CloudPlanCreator,
  })),
);

const CloudPlanUploader = lazy(() =>
  import('./components/CloudPlanUploader.tsx').then((m) => ({
    default: m.CloudPlanUploader,
  })),
);

const CloudPlanEditor = lazy(() =>
  import('./components/CloudPlanEditor.tsx').then((m) => ({
    default: m.CloudPlanEditor,
  })),
);

const PlanCompareView = lazy(() =>
  import('@agendex/web/components/PlanCompareView.tsx').then((m) => ({
    default: m.PlanCompareView,
  })),
);

const PlanHistoryDrawer = lazy(() =>
  import('./components/PlanHistoryDrawer.tsx').then((m) => ({
    default: m.PlanHistoryDrawer,
  })),
);

const SIDEBAR_PREF_KEY = 'agendex_sidebar_hidden';
const BRIEF_LAST_READ_PREF_KEY = 'agendex_brief_last_read_at';
const SIDEBAR_HOVER_ZONE_WIDTH = 14;
const TOPBAR_HEIGHT = 70;
const DASHBOARD_PATH = '/dashboard';
// Persists the desktop user's chosen local/cloud view across reloads.
const MODE_PREF_KEY = 'agendex_dashboard_mode';

type DashboardMode = 'local' | 'cloud';

const sortOptions = ['updatedAt', 'createdAt', 'title', 'collection'] as const;
const dateOptions = ['all', 'today', '7d', '30d'] as const;
const workspaceViewOptions = ['brief'] as const;

function readBriefLastReadAt(): number | null {
  const value = localStorage.getItem(BRIEF_LAST_READ_PREF_KEY);
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

const AUTH_SESSION_SETTLE_DELAY_MS = 250;

function getNormalizedOrigin(url: string | undefined): string | undefined {
  try {
    const normalized = normalizeLocalDevUrl(url);
    return normalized ? new URL(normalized).origin : undefined;
  } catch {
    return undefined;
  }
}

function getLocalDevAppUrl(): string {
  if (typeof window === 'undefined') return '';
  if (!window.location.hostname.endsWith('agendex.localhost')) return '';

  const url = new URL(window.location.href);
  url.hostname = 'app.agendex.localhost';
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  return normalizeLocalDevUrl(url.toString());
}

function getLocalDevMarketingUrl(): string {
  if (typeof window === 'undefined') return '';
  if (!window.location.hostname.endsWith('agendex.localhost')) return '';

  const url = new URL(window.location.href);
  url.hostname = 'agendex.localhost';
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  return normalizeLocalDevUrl(url.toString());
}

function getMarketingUrlFromAppUrl(appUrl: string): string {
  try {
    const url = new URL(appUrl);
    if (!url.hostname.startsWith('app.')) return '';
    url.hostname = url.hostname.slice('app.'.length);
    url.pathname = '/';
    url.search = '';
    url.hash = '';
    return normalizeLocalDevUrl(url.toString());
  } catch {
    return '';
  }
}

function getConfiguredAppUrl(): string {
  return (
    normalizeLocalDevUrl(import.meta.env.VITE_APP_URL as string | undefined) || getLocalDevAppUrl()
  );
}

function getConfiguredMarketingUrl(appUrl = getConfiguredAppUrl()): string {
  return (
    normalizeLocalDevUrl(import.meta.env.VITE_MARKETING_URL as string | undefined) ||
    getLocalDevMarketingUrl() ||
    getMarketingUrlFromAppUrl(appUrl)
  );
}

function useAuthSessionSettled({
  isAuthenticated,
  isLoading,
  refreshSession,
  hold = false,
  skip = false,
}: {
  isAuthenticated: boolean;
  isLoading: boolean;
  refreshSession: () => Promise<void>;
  hold?: boolean;
  skip?: boolean;
}) {
  const [settled, setSettled] = useState(false);
  const didVerifyUnauthRef = useRef(false);
  const refreshSessionRef = useRef(refreshSession);

  useEffect(() => {
    refreshSessionRef.current = refreshSession;
  }, [refreshSession]);

  useEffect(() => {
    if (skip) {
      didVerifyUnauthRef.current = false;
      setSettled(true);
      return;
    }

    if (isAuthenticated) {
      didVerifyUnauthRef.current = false;
      setSettled(true);
      return;
    }

    if (hold || isLoading) {
      setSettled(false);
      return;
    }

    if (didVerifyUnauthRef.current) {
      setSettled(true);
      return;
    }

    let cancelled = false;
    setSettled(false);

    const timeoutId = setTimeout(() => {
      async function verifySession() {
        try {
          await refreshSessionRef.current();
        } catch (err) {
          if (!(err instanceof Error)) throw err;
          // Treat errors as settled so signed-out marketing users are not blocked forever.
        } finally {
          didVerifyUnauthRef.current = true;
          if (!cancelled) setSettled(true);
        }
      }

      void verifySession();
    }, AUTH_SESSION_SETTLE_DELAY_MS);

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [hold, isAuthenticated, isLoading, skip]);

  return settled;
}

function useDashboardData(
  mode: DashboardMode,
  selectedAgents: readonly string[],
  workspaceFilter: string | undefined,
  sortBy: PlanSortBy,
  dateBucket: 'all' | 'today' | '7d' | '30d',
  search: string,
  selectedTags: string[],
  selectedCollection: string | undefined,
  canAccessCloud: boolean,
  localPlanState: PlanState,
  cloudPlanState: PlanState,
  workspaceRole: 'owner' | 'member' | 'none',
  signedIn: boolean,
) {
  const localEnabled = mode === 'local';
  // Invited reviewers can use cloud plans/team reviews with their owner's entitlement.
  // Personal tags/collections retain their existing subscriber-only authorization.
  const cloudPlanMetadataEnabled = canUsePersonalCloudMetadata(mode, canAccessCloud, workspaceRole);
  // Workspace members cannot write the plan owner's personal preferences.
  // Keep their read/pin markers locally, using the existing local preference store.
  const planState = cloudPlanMetadataEnabled ? cloudPlanState : localPlanState;
  // Collections are cloud-only, so the local API never sees collection order.
  const filters = useMemo(
    () => ({ sort: sortBy === 'collection' ? 'updatedAt' : sortBy }),
    [sortBy],
  );
  const localPlans = usePlans(filters, localEnabled);
  const cloudPlans = useCloudPlans(mode === 'cloud');
  const localAgents = useAgents(localEnabled);
  const localBackendStatus = useBackendStatus(undefined, localEnabled);
  const { aggregateStatus: daemonStatus, devices: daemonDevices } = useDaemonStatus(signedIn);
  const cloudBackendStatus = cloudPlans.loading
    ? 'checking'
    : cloudPlans.error
      ? 'offline'
      : 'online';
  const backendStatus = mode === 'cloud' ? cloudBackendStatus : localBackendStatus;
  const cloudSyncPaused = mode === 'cloud' && daemonStatus === 'stale';

  const allTags = useQuery(api.tags.listMyTags, cloudPlanMetadataEnabled ? {} : 'skip');
  const allCollections = useQuery(
    api.collections.listMyCollections,
    cloudPlanMetadataEnabled ? {} : 'skip',
  );
  const selectedCollectionId = allCollections?.find(
    (collection) => collection._id === selectedCollection,
  )?._id;
  const collectionPlanIds = useQuery(
    api.collections.getPlansInCollection,
    cloudPlanMetadataEnabled && selectedCollectionId
      ? { collectionId: selectedCollectionId }
      : 'skip',
  );

  const cloudAgents = useMemo<AgentStats[]>(() => {
    const counts = new Map<string, number>();
    for (const p of cloudPlans.plans) {
      counts.set(p.agent, (counts.get(p.agent) ?? 0) + 1);
    }
    return Array.from(counts, ([agent, planCount]) => ({ agent, planCount, writable: false }));
  }, [cloudPlans.plans]);

  const agents = mode === 'cloud' ? cloudAgents : localAgents;

  const { plans, loading, refreshing, error, refresh } =
    mode === 'cloud'
      ? {
          plans: cloudPlans.plans,
          loading: cloudPlans.loading,
          refreshing: false,
          error: cloudPlans.error,
          refresh: async () => {},
        }
      : localPlans;
  const localFileSearch = useFilePlanSearch(plans, search, workspaceFilter, mode === 'local');
  const cloudFileSearch = useCloudFilePlanSearch(search, workspaceFilter, mode === 'cloud');
  const fileSearch = mode === 'cloud' ? cloudFileSearch : localFileSearch;
  // Cloud list renders after the first page (`loading`), but toast baselines
  // must wait until pagination is exhausted so later pages aren't treated as
  // fresh arrivals.
  const plansComplete = mode === 'cloud' ? cloudPlans.complete : !loading;

  const hasUnseenPlans = useMemo(
    () => plans.some((plan) => planState.isUnseen(plan.id, plan.updatedAt)),
    [plans, planState],
  );

  // Query by the selected tags, not by every plan id: the plan list can hold
  // any number of cloud plans, while a bounded id list cannot.
  const planTagMemberships = useQuery(
    api.planTags.getPlanTagMembershipsForTags,
    shouldQueryCloudPlanTags({
      mode,
      canAccessCloud: canAccessCloud && workspaceRole === 'owner',
      selectedTagCount: selectedTags.length,
      planCount: plans.length,
    })
      ? { tagIds: selectedTags }
      : 'skip',
  );
  const planTagsMap = useMemo(
    () => planTagMembershipsById(planTagMemberships),
    [planTagMemberships],
  );

  const collectionPlanIdSet = useMemo(
    () => (collectionPlanIds ? new Set(collectionPlanIds) : null),
    [collectionPlanIds],
  );
  // Collection order applies once the selected collection's order has loaded; until then the
  // list keeps the default sort.
  const collectionOrder = useMemo(
    () =>
      sortBy === 'collection' && selectedCollectionId && collectionPlanIds
        ? { collectionId: selectedCollectionId, planIds: collectionPlanIds }
        : undefined,
    [collectionPlanIds, selectedCollectionId, sortBy],
  );

  // Cloud list items ship without `content`, so content matching runs
  // server-side; the returned ids union into applyPlanFilters' metadata matches.
  const cloudContentMatchIds = useCloudPlanSearch(
    mode === 'cloud' ? parseFilePlanQuery(search).text : '',
  );

  const filteredPlans = useMemo(() => {
    let result = applyPlanFilters(plans, {
      q: search,
      agents: selectedAgents,
      workspace: workspaceFilter,
      date: dateBucket,
      tagIds: selectedTags,
      collectionId: selectedCollection,
      contentMatchIds: mode === 'cloud' ? cloudContentMatchIds : undefined,
      fileMatchIds: fileSearch.ids,
      planTagsById: planTagsMap,
      collectionMemberIds: collectionPlanIdSet ?? undefined,
    });
    if (collectionOrder) {
      result = sortPlansByIdOrder(result, collectionOrder.planIds);
    } else if (mode === 'cloud') {
      result = result.toSorted((a, b) => {
        if (sortBy === 'title') return a.title.localeCompare(b.title);
        const field = sortBy === 'createdAt' ? 'createdAt' : 'updatedAt';
        return new Date(b[field]).getTime() - new Date(a[field]).getTime();
      });
    }
    return result;
  }, [
    plans,
    search,
    mode,
    selectedAgents,
    workspaceFilter,
    dateBucket,
    sortBy,
    collectionPlanIdSet,
    collectionOrder,
    selectedCollection,
    selectedTags,
    planTagsMap,
    cloudContentMatchIds,
    fileSearch.ids,
  ]);

  const refreshLocalPlans = localPlans.refresh;
  const prevBackendStatus = useRef(backendStatus);
  useEffect(() => {
    if (prevBackendStatus.current === 'offline' && backendStatus === 'online') {
      refreshLocalPlans();
    }
    prevBackendStatus.current = backendStatus;
  }, [backendStatus, refreshLocalPlans]);

  const totalPlans = useMemo(() => {
    if (mode === 'cloud') return plans.length;
    return agents.reduce((sum, a) => sum + a.planCount, 0);
  }, [agents, plans, mode]);

  const activeAgents = agents.filter((a) => a.planCount > 0).length;
  const syncIndicator = useSyncIndicator(plans, loading);
  const syncing = syncIndicator || (refreshing && !loading);
  const backendIndicator = useMemo(() => {
    if (syncing) return { label: 'Syncing', color: 'var(--warning)' };
    if (mode === 'cloud') {
      if (backendStatus === 'online' && cloudSyncPaused)
        return { label: 'Sync paused', color: 'var(--warning)' };
      if (backendStatus === 'online' && plans.length === 0 && !error)
        return { label: 'Syncing', color: 'var(--warning)' };
      if (backendStatus === 'online') return { label: 'Cloud', color: 'var(--success)' };
      if (backendStatus === 'checking') return { label: 'Checking', color: 'var(--warning)' };
      return { label: 'Offline', color: 'var(--danger)' };
    }
    if (backendStatus === 'online') return { label: 'Live', color: 'var(--success)' };
    if (backendStatus === 'checking') return { label: 'Checking', color: 'var(--warning)' };
    return { label: 'Offline', color: 'var(--danger)' };
  }, [backendStatus, mode, syncing, plans.length, error, cloudSyncPaused]);

  return {
    agents,
    backendStatus,
    plans,
    loading,
    fileSearchLoading: fileSearch.loading,
    fileSearchError: fileSearch.error,
    fileSearchIndexComplete: cloudFileSearch.indexingComplete,
    fileSearchNotice: mode === 'cloud' ? cloudFileSearch.notice : undefined,
    plansComplete,
    error,
    refresh,
    allTags,
    allCollections,
    collectionOrder,
    filteredPlans,
    workspaces: workspacesFromPlans(plans),
    planState,
    hasUnseenPlans,
    totalPlans,
    activeAgents,
    backendIndicator,
    daemonDevices,
    daemonStatus,
    cloudSyncPaused,
  };
}

function useSidebarPeek(sidebarHidden: boolean, setSidebarPeek: (v: boolean) => void) {
  const hoverCloseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (hoverCloseTimer.current) clearTimeout(hoverCloseTimer.current);
    };
  }, []);

  const clear = useCallback(() => {
    if (!hoverCloseTimer.current) return;
    clearTimeout(hoverCloseTimer.current);
    hoverCloseTimer.current = undefined;
  }, []);

  const reveal = useCallback(() => {
    if (!sidebarHidden) return;
    clear();
    setSidebarPeek(true);
  }, [sidebarHidden, clear, setSidebarPeek]);

  const scheduleClose = useCallback(() => {
    if (!sidebarHidden) return;
    clear();
    hoverCloseTimer.current = setTimeout(() => setSidebarPeek(false), 140);
  }, [sidebarHidden, clear, setSidebarPeek]);

  return { clear, reveal, scheduleClose };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function getPlanPlannotatorMetadata(plan: Plan): Record<string, unknown> | undefined {
  const metadata = isRecord(plan.metadata) ? plan.metadata.plannotator : undefined;
  return isRecord(metadata) ? metadata : undefined;
}

function isLivePlannotatorSession(plan: Plan): boolean {
  const metadata = getPlanPlannotatorMetadata(plan);
  // Proven live only (`liveness === 'live'`), matching the Plannotator badge's
  // reachability check and the backend's `planHasLivePlannotatorMetadata`.
  return (
    metadata?.kind === 'live-session' &&
    metadata.writebackCapable === true &&
    metadata.liveness === 'live'
  );
}

function isEndedPlannotatorSession(plan: Plan): boolean {
  const metadata = getPlanPlannotatorMetadata(plan);
  return (
    metadata?.kind === 'live-session' &&
    (metadata.liveness === 'ended' || metadata.writebackCapable === false)
  );
}

// All continuity keys a session could be indexed under, in descending
// specificity. Must mirror `plannotatorContinuityKeys` in the backend
// (convex/plannotator.ts and convex/cli.ts) so auto-follow tracks the same
// canonical plan that write-back resolution targets.
function plannotatorContinuityKeys(plan: Plan): string[] {
  const metadata = getPlanPlannotatorMetadata(plan);
  if (metadata?.kind !== 'live-session') return [];

  const keys: string[] = [];

  const sourcePlanPath =
    typeof metadata.sourcePlanPath === 'string' ? metadata.sourcePlanPath.trim() : '';
  if (sourcePlanPath) keys.push(`source:${sourcePlanPath}`);

  const reviewId = typeof metadata.reviewId === 'string' ? metadata.reviewId.trim() : '';
  if (reviewId) keys.push(`review:${reviewId}`);

  const project = typeof metadata.project === 'string' ? metadata.project.trim() : '';
  const label = typeof metadata.label === 'string' ? metadata.label.trim() : '';
  const mode = typeof metadata.mode === 'string' ? metadata.mode.trim() : '';
  if (project && label) keys.push(`project:${project}:label:${label}:mode:${mode}`);

  const path = plan.filePath?.trim();
  if (path) keys.push(`path:${path}`);

  const sessionPath = typeof metadata.sessionPath === 'string' ? metadata.sessionPath.trim() : '';
  if (sessionPath) keys.push(`path:${sessionPath}`);

  return keys;
}

function getSupersededByPlanId(plan: Plan): string | undefined {
  const metadata = getPlanPlannotatorMetadata(plan);
  const value = metadata?.supersededByPlanId;
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function findLivePlannotatorReplacement(plan: Plan, plans: Plan[]): Plan | undefined {
  if (!isEndedPlannotatorSession(plan)) return undefined;

  // Mirror the backend's `findCurrentLivePlannotatorPlan`: collect every live
  // candidate reached via supersession pointers AND via shared continuity keys,
  // then pick the newest. Never short-circuit on a pointer target, so a
  // stale-but-live pointer row cannot beat a newer replacement.
  const byId = new Map(plans.map((p) => [p.id, p]));
  const liveCandidates: Plan[] = [];
  const seen = new Set<string>();
  const keySet = new Set<string>();
  const consider = (candidate: Plan): void => {
    if (seen.has(candidate.id)) return;
    seen.add(candidate.id);
    if (candidate.id !== plan.id && isLivePlannotatorSession(candidate)) {
      liveCandidates.push(candidate);
    }
  };

  // Follow supersession pointers, folding each hop's continuity keys into the set.
  let current: Plan | undefined = plan;
  const visited = new Set<string>([plan.id]);
  for (let hops = 0; hops < 16 && current; hops++) {
    consider(current);
    for (const key of plannotatorContinuityKeys(current)) keySet.add(key);
    const nextId = getSupersededByPlanId(current);
    if (!nextId || visited.has(nextId)) break;
    visited.add(nextId);
    current = byId.get(nextId);
  }

  if (keySet.size === 0) return undefined;
  for (const candidate of plans) {
    if (seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    if (candidate.id === plan.id || !isLivePlannotatorSession(candidate)) continue;
    // Match on any shared continuity key (set intersection), mirroring the
    // backend so cross-scheme replacements (e.g. legacy `path:` vs new `source:`)
    // that share only a fallback key still resolve.
    if (!plannotatorContinuityKeys(candidate).some((candidateKey) => keySet.has(candidateKey))) {
      continue;
    }
    liveCandidates.push(candidate);
  }

  // Newest session wins, with a stable `id` tiebreaker. Must stay in sync with
  // the backend's `findCurrentLivePlannotatorPlan` so the UI follows the same
  // canonical plan that receives write-backs.
  return liveCandidates.sort(
    (a, b) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || (a.id < b.id ? 1 : -1),
  )[0];
}

function PlanHeaderExtra({
  plan,
  canAccessCloud,
  mode,
}: {
  plan: Plan;
  canAccessCloud: boolean;
  mode: DashboardMode;
}) {
  const { user } = useAuth();
  const { role } = useWorkspaceAccess();
  const canManagePersonalTags =
    canUsePersonalCloudMetadata(mode, canAccessCloud, role) &&
    Boolean(user?.id) &&
    plan.ownerId === String(user?.id);
  if (!canUseCloudPlanMetadata(mode, canAccessCloud)) return undefined;
  return (
    <>
      {/* Local plans (no owner) can linger briefly after switching to cloud; their ids aren't Convex ids. */}
      {plan.ownerId && <PlanViewCount planId={plan.id} />}
      {canManagePersonalTags && <PlanTagsBar planId={plan.id} />}
      <CloudPlanGitLinks planId={plan.id} metadata={plan.metadata} />
      <CloudPlannotatorBadge plan={plan} />
    </>
  );
}

function CloudSyncPausedBadge({ label = 'Sync paused' }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_oklch,var(--warning)_45%,transparent)] bg-[color-mix(in_oklch,var(--warning)_10%,transparent)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warning)]">
      <span className="size-1.5 rounded-full bg-[var(--warning)]" />
      {label}
    </span>
  );
}

function CloudSyncPausedNotice({ cloudSyncPaused }: { cloudSyncPaused: boolean }) {
  const desktopDaemonState = useDesktopDaemonState();
  const desktop = isDesktop();
  const indexing =
    desktopDaemonState?.status === 'starting' || desktopDaemonState?.status === 'indexing';
  const failed = desktopDaemonState?.status === 'error';
  if (!cloudSyncPaused && !indexing && !failed) return null;
  const label = failed ? 'Sync failed' : indexing ? 'Indexing plans' : 'Sync paused';
  const detail = failed
    ? desktopDaemonState.message
    : indexing
      ? (desktopDaemonState.message ?? 'Scanning plan folders')
      : desktopDaemonState?.status === 'ready'
        ? 'Sync is connected. Cloud status is catching up.'
        : desktop
          ? 'Showing synced cloud plans. New local file changes will appear after the desktop sync service is running again.'
          : 'Showing synced cloud plans. New local file changes will appear after the CLI daemon is running again.';

  return (
    <div className="sticky top-0 z-30 border-b border-[color-mix(in_oklch,var(--warning)_35%,var(--border))] bg-[color-mix(in_oklch,var(--warning)_9%,var(--surface))] px-4 py-2.5 text-[12.5px] text-secondary backdrop-blur">
      <div className="mx-auto flex max-w-[960px] flex-wrap items-center justify-center gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <CloudSyncPausedBadge label={label} />
          <span>{detail}</span>
        </div>
        {!desktop && (
          <code className="rounded-md border border-border bg-bg px-2 py-1 text-[11px] text-text">
            agendex start
          </code>
        )}
      </div>
    </div>
  );
}

type CloudAnnotationState = ReturnType<typeof useCloudPlanAnnotations>;
type ToolbarOptionPlacement = 'left' | 'right' | 'stack';
type ReviewRailLayoutStyle = CSSProperties & {
  '--plannotator-review-document-left'?: string;
  '--plannotator-review-document-right'?: string;
};

const TOOLBAR_OPTION_ENTER_EASE = [0.22, 1, 0.36, 1] as const;
const TOOLBAR_OPTION_EXIT_EASE = [0.4, 0, 1, 1] as const;
const TOOLBAR_OPTION_LEFT_RAIL_WIDTH = 282;
const TOOLBAR_OPTION_RIGHT_RAIL_WIDTH = 304;
const TOOLBAR_OPTION_RAIL_GAP = 30;
const TOOLBAR_OPTION_RAIL_MARGIN = 16;

function getToolbarOptionHiddenState(placement: ToolbarOptionPlacement) {
  if (placement === 'left') return { opacity: 0, x: -14, y: 0, scale: 0.985 };
  if (placement === 'right') return { opacity: 0, x: 14, y: 0, scale: 0.985 };
  return { opacity: 0, x: 0, y: 10, scale: 0.985 };
}

function useToolbarOptionMotion(placement: ToolbarOptionPlacement) {
  const reduceMotion = useReducedMotion();
  const hidden = reduceMotion ? { opacity: 0 } : getToolbarOptionHiddenState(placement);
  const visible = reduceMotion ? { opacity: 1 } : { opacity: 1, x: 0, y: 0, scale: 1 };

  return {
    layout: !reduceMotion,
    initial: 'hidden',
    animate: 'visible',
    exit: 'exit',
    variants: {
      hidden,
      visible: {
        ...visible,
        transition: reduceMotion
          ? { duration: 0 }
          : { duration: 0.24, ease: TOOLBAR_OPTION_ENTER_EASE },
      },
      exit: {
        ...hidden,
        transition: reduceMotion
          ? { duration: 0 }
          : { duration: 0.18, ease: TOOLBAR_OPTION_EXIT_EASE },
      },
    },
  } as const;
}

function ToolbarOptionSurface({
  placement,
  children,
}: {
  placement: ToolbarOptionPlacement;
  children: ReactNode;
}) {
  const motion = useToolbarOptionMotion(placement);

  return (
    <m.div className="plannotator-toolbar-option-surface" data-placement={placement} {...motion}>
      {children}
    </m.div>
  );
}

function ToolbarOptionRail({
  side,
  active,
  children,
}: {
  side: 'left' | 'right';
  active: boolean;
  children: ReactNode;
}) {
  const motion = useToolbarOptionMotion(side);

  return (
    <AnimatePresence initial={false}>
      {active && (
        <m.aside
          key={`${side}-rail`}
          className={`plannotator-review-rail plannotator-review-rail--${side}`}
          {...motion}
        >
          {children}
        </m.aside>
      )}
    </AnimatePresence>
  );
}

function CloudToolbarOptionStack({
  plan,
  annotationState,
  canWriteAnnotations,
  daemonAvailable,
  showPlannotatorTools,
  showComments,
}: {
  plan: Plan;
  annotationState: CloudAnnotationState;
  canWriteAnnotations: boolean;
  daemonAvailable: boolean;
  showPlannotatorTools: boolean;
  showComments: boolean;
}) {
  const active = showPlannotatorTools || showComments;

  if (!active) return null;

  return (
    <LazyMotion features={loadMotionFeatures}>
      <div className="plannotator-review-stack mx-auto px-6 pb-16">
        <AnimatePresence initial={false}>
          {showPlannotatorTools && (
            <ToolbarOptionSurface key="plannotator-tools" placement="stack">
              <CloudPlanAnnotationsPanel
                plan={plan}
                annotations={annotationState.annotations}
                selectedAnnotationId={annotationState.selectedAnnotationId}
                onSelectAnnotation={annotationState.setSelectedAnnotationId}
                canWriteAnnotations={canWriteAnnotations}
                daemonAvailable={daemonAvailable}
                variant="stack"
              />
              <CloudPlannotatorWritebackPanel
                plan={plan}
                canQueueWriteback={canWriteAnnotations}
                daemonAvailable={daemonAvailable}
                variant="stack"
              />
            </ToolbarOptionSurface>
          )}
          {showComments && (
            <ToolbarOptionSurface key="comments" placement="stack">
              <CommentThread planId={plan.id} isOwner className="plannotator-comments-panel" />
            </ToolbarOptionSurface>
          )}
        </AnimatePresence>
      </div>
    </LazyMotion>
  );
}

function CloudPlanReviewWorkspace({
  plan,
  planContext,
  annotationState,
  annotationAccess,
  toolbarState,
  actionToolbarExtra,
  outlineHidden,
  chartHidden,
  allPlans,
  onSelectRelatedPlan,
  onComparePlan,
  crossAgent,
  onEdit,
  onHistory,
  onShare,
  onChartWideChange,
  onToggleChart,
  receipt,
  sessionCost,
}: {
  plan: Plan;
  planContext: { mode: DashboardMode; canAccessCloud: boolean; canOpenShare: boolean };
  annotationState: CloudAnnotationState;
  annotationAccess: { canWrite: boolean; unavailableMessage?: string; daemonAvailable: boolean };
  toolbarState: { showPlannotatorTools: boolean; showComments: boolean };
  actionToolbarExtra?: ReactNode;
  outlineHidden?: boolean;
  chartHidden?: boolean;
  allPlans?: readonly Plan[];
  crossAgent?: CrossAgentOptions;
  onSelectRelatedPlan?: (plan: Plan) => void;
  onComparePlan?: (plan: Plan) => void;
  onEdit: () => void;
  onHistory: () => void;
  onShare: () => void;
  onChartWideChange?: (wide: boolean) => void;
  onToggleChart?: () => void;
  receipt: PlanReceiptState;
  sessionCost: PlanSessionCostState;
}) {
  const { mode, canAccessCloud } = planContext;
  const {
    canWrite: canWriteAnnotations,
    unavailableMessage: annotationUpgradeMessage,
    daemonAvailable,
  } = annotationAccess;
  const { showPlannotatorTools, showComments } = toolbarState;
  const hasRightRail = showPlannotatorTools || showComments;
  const leftRailVisible = showPlannotatorTools;
  const rightRailVisible = hasRightRail;
  const reduceMotion = useReducedMotion();
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [railLayoutStyle, setRailLayoutStyle] = useState<ReviewRailLayoutStyle>({});
  const [overlayRails, setOverlayRails] = useState(false);

  useLayoutEffect(() => {
    const shell = shellRef.current;
    if (!shell) return;

    let frame = 0;

    const updateRailLayout = () => {
      frame = 0;
      const documentElement = shell.querySelector('.plannotator-review-document');
      if (!(documentElement instanceof HTMLElement)) return;

      const rect = documentElement.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
      const nextLeft = `${Math.round(rect.left)}px`;
      const nextRight = `${Math.round(rect.right)}px`;
      const activeRails = leftRailVisible || rightRailVisible;
      const hasLeftMargin =
        !leftRailVisible ||
        rect.left >=
          TOOLBAR_OPTION_LEFT_RAIL_WIDTH + TOOLBAR_OPTION_RAIL_GAP + TOOLBAR_OPTION_RAIL_MARGIN;
      const hasRightMargin =
        !rightRailVisible ||
        viewportWidth - rect.right >=
          TOOLBAR_OPTION_RIGHT_RAIL_WIDTH + TOOLBAR_OPTION_RAIL_GAP + TOOLBAR_OPTION_RAIL_MARGIN;
      const nextOverlayRails =
        activeRails && viewportWidth > 1320 && hasLeftMargin && hasRightMargin;

      setRailLayoutStyle((current) =>
        current['--plannotator-review-document-left'] === nextLeft &&
        current['--plannotator-review-document-right'] === nextRight
          ? current
          : {
              '--plannotator-review-document-left': nextLeft,
              '--plannotator-review-document-right': nextRight,
            },
      );
      setOverlayRails((current) => (current === nextOverlayRails ? current : nextOverlayRails));
    };

    const scheduleRailLayoutUpdate = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(updateRailLayout);
    };

    const resizeObserver =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => scheduleRailLayoutUpdate());
    resizeObserver?.observe(shell);
    const mainPane = shell.closest('.agendex-main-pane');
    if (mainPane) resizeObserver?.observe(mainPane);

    updateRailLayout();
    window.addEventListener('resize', scheduleRailLayoutUpdate);
    window.addEventListener('agendex:plan-layout-change', scheduleRailLayoutUpdate);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', scheduleRailLayoutUpdate);
      window.removeEventListener('agendex:plan-layout-change', scheduleRailLayoutUpdate);
    };
  }, [leftRailVisible, rightRailVisible]);

  return (
    <LazyMotion features={loadMotionFeatures}>
      <m.div
        ref={shellRef}
        layout={!reduceMotion}
        transition={
          reduceMotion ? { duration: 0 } : { duration: 0.24, ease: TOOLBAR_OPTION_ENTER_EASE }
        }
        className="plannotator-review-shell"
        data-left-rail={leftRailVisible ? 'true' : undefined}
        data-right-rail={rightRailVisible ? 'true' : undefined}
        data-overlay-rails={overlayRails ? 'true' : undefined}
        style={railLayoutStyle}
      >
        <ToolbarOptionRail side="left" active={showPlannotatorTools}>
          <CloudPlanAnnotationsPanel
            plan={plan}
            annotations={annotationState.annotations}
            selectedAnnotationId={annotationState.selectedAnnotationId}
            onSelectAnnotation={annotationState.setSelectedAnnotationId}
            canWriteAnnotations={canWriteAnnotations}
            daemonAvailable={daemonAvailable}
            variant="rail"
          />
        </ToolbarOptionRail>

        <div className="plannotator-review-document">
          <TeamReviewPlanPanel key={plan.id} planId={plan.id} />
          <LazyPlanViewer
            plan={plan}
            allPlans={allPlans}
            onSelectRelatedPlan={onSelectRelatedPlan}
            crossAgent={crossAgent}
            onComparePlan={onComparePlan}
            onEdit={onEdit}
            onChartWideChange={onChartWideChange}
            onToggleChart={onToggleChart}
            onHistory={canUseCloudPlanMetadata(mode, canAccessCloud) ? onHistory : undefined}
            onShare={planContext.canOpenShare ? onShare : undefined}
            actionToolbarExtra={actionToolbarExtra}
            headerExtra={
              <PlanHeaderExtra plan={plan} canAccessCloud={canAccessCloud} mode={mode} />
            }
            outlineHidden={outlineHidden}
            chartHidden={chartHidden}
            annotations={annotationState.annotations}
            selectedAnnotationId={annotationState.selectedAnnotationId}
            canCreateAnnotations={canWriteAnnotations}
            annotationUpgradeMessage={annotationUpgradeMessage}
            annotationCreateError={annotationState.createError}
            onCreateAnnotation={annotationState.createAnnotation}
            onClearAnnotationCreateError={annotationState.clearCreateError}
            onSelectAnnotation={annotationState.setSelectedAnnotationId}
            receipt={receipt.receipt}
            receiptLoading={receipt.loading}
            sessionCost={sessionCost.sessionCost}
            sessionCostLoading={sessionCost.loading}
          />
        </div>

        <ToolbarOptionRail side="right" active={hasRightRail}>
          <AnimatePresence initial={false}>
            {showPlannotatorTools && (
              <ToolbarOptionSurface key="writeback" placement="right">
                <CloudPlannotatorWritebackPanel
                  plan={plan}
                  canQueueWriteback={canWriteAnnotations}
                  daemonAvailable={daemonAvailable}
                  variant="rail"
                />
              </ToolbarOptionSurface>
            )}
            {showComments && (
              <ToolbarOptionSurface key="comments" placement="right">
                <CommentThread planId={plan.id} isOwner className="plannotator-comments-panel" />
              </ToolbarOptionSurface>
            )}
          </AnimatePresence>
        </ToolbarOptionRail>
      </m.div>
    </LazyMotion>
  );
}

function CloudPlanActionExtras({
  showPlannotatorTools,
  showComments,
  isCloudReview,
  onTogglePlannotatorTools,
  onToggleComments,
}: {
  showPlannotatorTools: boolean;
  showComments: boolean;
  isCloudReview: boolean;
  onTogglePlannotatorTools: () => void;
  onToggleComments: () => void;
}) {
  return (
    <>
      {isCloudReview && (
        <>
          <PlanActionButton
            label={showPlannotatorTools ? 'Hide Plannotator tools' : 'Show Plannotator tools'}
            tooltip={showPlannotatorTools ? 'Hide Plannotator tools' : 'Show Plannotator tools'}
            pressed={showPlannotatorTools}
            onClick={onTogglePlannotatorTools}
          >
            <PlannotatorToolbarIcon />
          </PlanActionButton>
          <PlanActionButton
            label={showComments ? 'Hide comments' : 'Show comments'}
            tooltip={showComments ? 'Hide comments' : 'Show comments'}
            pressed={showComments}
            onClick={onToggleComments}
          >
            <CommentPanelIcon />
          </PlanActionButton>
        </>
      )}
    </>
  );
}

function PlannotatorToolbarIcon() {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={1.65}
      stroke="currentColor"
      className="w-[14px] h-[14px]"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M6.25 3.75h7l4.5 4.5v10a2 2 0 0 1-2 2H6.25a2 2 0 0 1-2-2V5.75a2 2 0 0 1 2-2Z"
      />
      <path strokeLinecap="round" strokeLinejoin="round" d="M13.25 3.95v4.3h4.3" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 15.4l2.8-2.8 2.1 2.1 3.2-3.2" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 8.4h2.6M8 8.4V11" />
      <circle cx="8" cy="15.4" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="16.1" cy="11.5" r="1.15" fill="currentColor" stroke="none" />
    </svg>
  );
}

function CommentPanelIcon() {
  return (
    <svg
      aria-hidden="true"
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={1.5}
      stroke="currentColor"
      className="w-[13px] h-[13px]"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M7.5 8.25h9M7.5 12h6.75M4.5 4.5h15v10.5a2.25 2.25 0 0 1-2.25 2.25H9L4.5 20.25V4.5Z"
      />
    </svg>
  );
}

function useDashboardMain({
  mode,
  canAccessCloud,
  canManageShareLinks,
  isWorkspaceAccessLoading,
  backendStatus,
  cloudSyncPaused,
  briefOpen,
  briefSince,
  briefUntil,
  briefMarkedRead,
  briefLoading,
  briefReceiptsLoading,
  briefError,
  uploading,
  creating,
  editing,
  showHistory,
  sharing,
  agents,
  totalPlans,
  selectedPlan,
  allPlans,
  onSelectRelatedPlan,
  comparePlan,
  compareBodiesLoading,
  compareBodiesMissing,
  onComparePlan,
  onComparePlanPair,
  onCloseCompare,
  onSwapCompare,
  onMarkBriefRead,
  onRetryBrief,
  onClose,
  onSaved,
  onCreated,
  onEdit,
  onHistory,
  onShare,
  onCloseShare,
  onChartWideChange,
  onToggleChart,
  onSearch,
  isSplitView,
  splitPlan,
  onCloseSplit,
  outlineHidden,
  chartHidden,
  selectedPlanOutsideFilters,
  selectionFilterNoticeKey,
  onShowSelectedInFilters,
  planViewMode,
  receipts,
  plansComplete = true,
}: {
  mode: DashboardMode;
  canAccessCloud: boolean;
  /** Owner may open the share dialog to list/revoke links, even after their subscription lapses. */
  canManageShareLinks: boolean;
  isWorkspaceAccessLoading: boolean;
  backendStatus: string;
  cloudSyncPaused: boolean;
  briefOpen: boolean;
  briefSince: number;
  briefUntil: number;
  briefMarkedRead: boolean;
  briefLoading: boolean;
  /** First receipt summaries not answered yet; mark-read waits so landings aren't skipped. */
  briefReceiptsLoading: boolean;
  briefError: string | null;
  uploading: boolean;
  creating: boolean;
  editing: boolean;
  showHistory: boolean;
  sharing: boolean;
  agents: AgentStats[];
  totalPlans: number;
  selectedPlan: Plan | undefined;
  allPlans: readonly Plan[];
  onSelectRelatedPlan: (plan: Plan) => void;
  comparePlan?: Plan;
  /** True while either compare pane's cloud body is still hydrating. */
  compareBodiesLoading?: boolean;
  /** True when either compare pane's cloud body is inaccessible. */
  compareBodiesMissing?: boolean;
  onComparePlan?: (plan: Plan) => void;
  /** Leaves split view and compares `base` against `other`. */
  onComparePlanPair?: (base: Plan, other: Plan) => void;
  onCloseCompare?: () => void;
  onSwapCompare?: () => void;
  onMarkBriefRead: () => void;
  onRetryBrief: () => void;
  onClose: () => void;
  onSaved: () => void;
  onCreated: (plan: Plan) => void;
  onEdit: () => void;
  onHistory: () => void;
  onShare: () => void;
  onCloseShare: () => void;
  onChartWideChange?: (wide: boolean) => void;
  onToggleChart?: () => void;
  onSearch: () => void;
  isSplitView?: boolean;
  splitPlan?: Plan;
  onCloseSplit?: () => void;
  outlineHidden?: boolean;
  chartHidden?: boolean;
  selectedPlanOutsideFilters?: boolean;
  selectionFilterNoticeKey?: string;
  onShowSelectedInFilters?: () => void;
  planViewMode: PlanViewMode;
  /** Local receipt summaries keyed by local plan id, for the brief. */
  receipts?: BriefReceipts;
  /** False while cloud plans are still paging in. */
  plansComplete?: boolean;
}) {
  const [showPlannotatorTools, setShowPlannotatorTools] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const convex = useConvex();
  const loadRelatedPlanContent = useCallback(
    async (plan: Plan) => {
      if (mode !== 'cloud') return plan.content || null;
      const result = await convex.query(api.plans.getMyPlanContent, { planId: plan.id });
      return result?.content ?? null;
    },
    [convex, mode],
  );
  const loadRelatedPlanLinks = useCallback(
    async (plan: Plan) =>
      planLinkWorkReferences(
        await convex.query(api.planLinks.getLinks, { planId: plan.id as Id<'plans'> }),
      ),
    [convex],
  );
  const watchRelatedPlanLinks = useCallback(
    (planId: string, onChange: (references: readonly string[]) => void) => {
      const watch = convex.watchQuery(api.planLinks.getLinks, { planId: planId as Id<'plans'> });
      return watch.onUpdate(() => {
        try {
          const links = watch.localQueryResult();
          if (links) onChange(planLinkWorkReferences(links));
        } catch {
          /* Link access was lost; keep the last suggestions until the next search. */
        }
      });
    },
    [convex],
  );
  const crossAgent = useMemo<CrossAgentOptions>(() => {
    const linksEnabled = mode === 'cloud' && canAccessCloud;
    return {
      loadContent: loadRelatedPlanContent,
      loadLinkReferences: linksEnabled ? loadRelatedPlanLinks : undefined,
      watchLinkReferences: linksEnabled ? watchRelatedPlanLinks : undefined,
      plansComplete,
    };
  }, [
    canAccessCloud,
    loadRelatedPlanContent,
    loadRelatedPlanLinks,
    mode,
    plansComplete,
    watchRelatedPlanLinks,
  ]);
  const showCloudUsage =
    mode === 'cloud' &&
    !isWorkspaceAccessLoading &&
    canAccessCloud &&
    backendStatus !== 'checking' &&
    backendStatus !== 'offline' &&
    !briefOpen &&
    !uploading &&
    !creating &&
    !selectedPlan;
  const cloudUsage = useQuery(api.cli.getUsage, showCloudUsage ? { days: 30 } : 'skip') as
    | UsageSummary
    | null
    | undefined;
  const loadCloudUsage = useCallback(
    async (days = 30) => {
      const usageDays = days === 1 || days === 7 || days === 30 || days === 90 ? days : 30;
      return (await convex.query(api.cli.getUsage, { days: usageDays })) as UsageSummary | null;
    },
    [convex],
  );
  const selectedAnnotationState = useCloudPlanAnnotations({
    plan: selectedPlan,
    enabled: mode === 'cloud' && canAccessCloud && Boolean(selectedPlan),
  });
  const splitAnnotationState = useCloudPlanAnnotations({
    plan: splitPlan,
    enabled: mode === 'cloud' && canAccessCloud && Boolean(splitPlan),
  });
  // Cloud plans reach local receipts only through the id the local index gave them.
  const selectedReceipt = usePlanReceipt(
    selectedPlan,
    mode === 'local' || Boolean(selectedPlan?.localPlanId),
  );
  const splitReceipt = usePlanReceipt(
    splitPlan,
    mode === 'local' || Boolean(splitPlan?.localPlanId),
  );
  const selectedLocalSessionCost = usePlanSessionCost(selectedPlan, mode === 'local');
  const splitLocalSessionCost = usePlanSessionCost(splitPlan, mode === 'local');
  const selectedCloudSessionCost = useQuery(
    api.planSessionCost.get,
    mode === 'cloud' && selectedPlan ? { planId: selectedPlan.id as Id<'plans'> } : 'skip',
  );
  const splitCloudSessionCost = useQuery(
    api.planSessionCost.get,
    mode === 'cloud' && splitPlan ? { planId: splitPlan.id as Id<'plans'> } : 'skip',
  );
  const selectedSessionCost: PlanSessionCostState =
    mode === 'local'
      ? selectedLocalSessionCost
      : {
          sessionCost: selectedCloudSessionCost ?? null,
          loading: Boolean(selectedPlan) && selectedCloudSessionCost === undefined,
        };
  const splitSessionCost: PlanSessionCostState =
    mode === 'local'
      ? splitLocalSessionCost
      : {
          sessionCost: splitCloudSessionCost ?? null,
          loading: Boolean(splitPlan) && splitCloudSessionCost === undefined,
        };
  const { user } = useAuth();
  const currentUserId = user?.id ? String(user.id) : undefined;
  const canWriteSelectedAnnotations =
    mode === 'cloud' &&
    canAccessCloud &&
    Boolean(currentUserId) &&
    selectedPlan?.ownerId === currentUserId;
  const canWriteSplitAnnotations =
    mode === 'cloud' &&
    canAccessCloud &&
    Boolean(currentUserId) &&
    splitPlan?.ownerId === currentUserId;
  const selectedAnnotationUnavailableMessage =
    mode === 'cloud' && selectedPlan && !canWriteSelectedAnnotations
      ? canAccessCloud
        ? 'Only the plan owner can create inline annotations.'
        : 'Inline plan annotations need a hosted cloud subscription.'
      : undefined;
  const splitAnnotationUnavailableMessage =
    mode === 'cloud' && splitPlan && !canWriteSplitAnnotations
      ? canAccessCloud
        ? 'Only the plan owner can create inline annotations.'
        : 'Inline plan annotations need a hosted cloud subscription.'
      : undefined;
  const isCloudReview = canUseCloudPlanMetadata(mode, canAccessCloud);
  // The local API saves only plans the user wrote or ones from a writable adapter.
  const canEditPlan = (plan: Plan | undefined) =>
    mode === 'cloud' ||
    plan?.metadata.userCreated === true ||
    agents.some((stats) => stats.agent === plan?.agent && stats.writable);
  const canOpenShare = isCloudReview || (mode === 'cloud' && canManageShareLinks);
  const plannotatorToolsVisible =
    showPlannotatorTools ||
    Boolean(
      selectedAnnotationState.selectedAnnotationId || splitAnnotationState.selectedAnnotationId,
    );
  const actionToolbarExtra = (
    <CloudPlanActionExtras
      showPlannotatorTools={plannotatorToolsVisible}
      showComments={showComments}
      isCloudReview={isCloudReview}
      onTogglePlannotatorTools={() => setShowPlannotatorTools((current) => !current)}
      onToggleComments={() => setShowComments((current) => !current)}
    />
  );
  const selectionFilterNotice =
    selectedPlan && selectedPlanOutsideFilters && onShowSelectedInFilters ? (
      <SelectionOutsideFiltersNotice
        key={selectionFilterNoticeKey}
        onShowInFilters={onShowSelectedInFilters}
      />
    ) : null;

  // Entitlements resolve after auth/session rehydration; don't show the paywall during that gap.
  if (mode === 'cloud' && isWorkspaceAccessLoading) {
    return (
      <div
        className="agendex-main-pane overflow-auto main-scroll col-start-2 row-start-2 bg-transparent"
        data-tour={TOUR_TARGET.mainPane}
        style={{ viewTransitionName: 'main-content' }}
      >
        <BootLoadingView fullscreen={false} />
      </div>
    );
  }

  if (
    isSplitView &&
    splitPlan &&
    selectedPlan &&
    !editing &&
    !creating &&
    !uploading &&
    !showHistory
  ) {
    return (
      <div
        className="agendex-main-pane col-start-2 row-start-2 bg-transparent grid overflow-hidden"
        data-tour={TOUR_TARGET.mainPane}
        style={{
          gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
          gridTemplateRows: 'auto 1fr',
          minWidth: 0,
          minHeight: 0,
        }}
      >
        <div
          className="col-span-2 flex items-center justify-center gap-3 px-4 py-1.5 border-b border-border bg-surface"
          style={{ fontSize: '12px', color: 'var(--secondary)' }}
        >
          {cloudSyncPaused && <CloudSyncPausedBadge />}
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.5}
            stroke="currentColor"
            className="w-3.5 h-3.5 opacity-50"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 4.5v15m6-15v15M4.5 19.5h15a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5h-15A1.5 1.5 0 0 0 3 6v12a1.5 1.5 0 0 0 1.5 1.5Z"
            />
          </svg>
          <span>Split View</span>
          <button
            type="button"
            onClick={onCloseSplit}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium font-[inherit] rounded-md border border-border bg-transparent text-tertiary cursor-pointer hover:text-secondary hover:border-[var(--tertiary)] transition-colors duration-150"
          >
            <svg
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={2}
              stroke="currentColor"
              className="w-2.5 h-2.5"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
            Close
          </button>
        </div>
        <div className="main-scroll overflow-auto" style={{ minWidth: 0 }}>
          {selectionFilterNotice}
          {isCloudReview && selectedPlan && (
            <TeamReviewPlanPanel key={selectedPlan.id} planId={selectedPlan.id} />
          )}
          <LazyPlanViewer
            plan={selectedPlan}
            allPlans={allPlans}
            crossAgent={crossAgent}
            onSelectRelatedPlan={onSelectRelatedPlan}
            onComparePlan={
              onComparePlanPair ? (other) => onComparePlanPair(selectedPlan, other) : undefined
            }
            mode="split"
            onEdit={canEditPlan(selectedPlan) ? onEdit : undefined}
            onChartWideChange={onChartWideChange}
            onToggleChart={onToggleChart}
            onHistory={isCloudReview ? onHistory : undefined}
            onShare={canOpenShare ? onShare : undefined}
            actionToolbarExtra={actionToolbarExtra}
            headerExtra={
              <PlanHeaderExtra plan={selectedPlan} canAccessCloud={canAccessCloud} mode={mode} />
            }
            chartHidden={chartHidden}
            annotations={selectedAnnotationState.annotations}
            selectedAnnotationId={selectedAnnotationState.selectedAnnotationId}
            canCreateAnnotations={canWriteSelectedAnnotations}
            annotationUpgradeMessage={selectedAnnotationUnavailableMessage}
            annotationCreateError={selectedAnnotationState.createError}
            onCreateAnnotation={selectedAnnotationState.createAnnotation}
            onClearAnnotationCreateError={selectedAnnotationState.clearCreateError}
            onSelectAnnotation={selectedAnnotationState.setSelectedAnnotationId}
            receipt={selectedReceipt.receipt}
            receiptLoading={selectedReceipt.loading}
            sessionCost={selectedSessionCost.sessionCost}
            sessionCostLoading={selectedSessionCost.loading}
          />
          {isCloudReview && (
            <CloudToolbarOptionStack
              plan={selectedPlan}
              annotationState={selectedAnnotationState}
              canWriteAnnotations={canWriteSelectedAnnotations}
              daemonAvailable={!cloudSyncPaused}
              showPlannotatorTools={plannotatorToolsVisible}
              showComments={showComments}
            />
          )}
        </div>
        <div className="overflow-auto border-l border-border" style={{ minWidth: 0 }}>
          <LazyPlanViewer
            plan={splitPlan}
            allPlans={allPlans}
            crossAgent={crossAgent}
            onSelectRelatedPlan={onSelectRelatedPlan}
            onComparePlan={
              onComparePlanPair ? (other) => onComparePlanPair(splitPlan, other) : undefined
            }
            mode="split"
            onChartWideChange={onChartWideChange}
            onToggleChart={onToggleChart}
            onHistory={canAccessCloud ? onHistory : undefined}
            onShare={canOpenShare ? onShare : undefined}
            actionToolbarExtra={actionToolbarExtra}
            headerExtra={
              <PlanHeaderExtra plan={splitPlan} canAccessCloud={canAccessCloud} mode={mode} />
            }
            chartHidden={chartHidden}
            annotations={splitAnnotationState.annotations}
            selectedAnnotationId={splitAnnotationState.selectedAnnotationId}
            canCreateAnnotations={canWriteSplitAnnotations}
            annotationUpgradeMessage={splitAnnotationUnavailableMessage}
            annotationCreateError={splitAnnotationState.createError}
            onCreateAnnotation={splitAnnotationState.createAnnotation}
            onClearAnnotationCreateError={splitAnnotationState.clearCreateError}
            onSelectAnnotation={splitAnnotationState.setSelectedAnnotationId}
            receipt={splitReceipt.receipt}
            receiptLoading={splitReceipt.loading}
            sessionCost={splitSessionCost.sessionCost}
            sessionCostLoading={splitSessionCost.loading}
          />
          {isCloudReview && (
            <CloudToolbarOptionStack
              plan={splitPlan}
              annotationState={splitAnnotationState}
              canWriteAnnotations={canWriteSplitAnnotations}
              daemonAvailable={!cloudSyncPaused}
              showPlannotatorTools={plannotatorToolsVisible}
              showComments={showComments}
            />
          )}
        </div>
        {sharing && canOpenShare && (
          <SharePlanDialog
            plan={selectedPlan}
            mode={mode}
            canCreateLinks={canAccessCloud}
            onClose={onCloseShare}
          />
        )}
      </div>
    );
  }

  return (
    <div
      className="agendex-main-pane overflow-auto main-scroll col-start-2 row-start-2 bg-transparent"
      data-tour={TOUR_TARGET.mainPane}
      style={{ viewTransitionName: 'main-content' }}
    >
      {mode === 'cloud' && backendStatus !== 'offline' && (
        <CloudSyncPausedNotice cloudSyncPaused={cloudSyncPaused} />
      )}
      {selectionFilterNotice}
      {mode === 'cloud' && !canAccessCloud ? (
        <>
          {canOpenShare && selectedPlan && (
            <LapsedPlanCleanup plan={selectedPlan} onManageShareLinks={onShare} />
          )}
          {sharing && canOpenShare && selectedPlan && (
            <SharePlanDialog
              plan={selectedPlan}
              mode={mode}
              canCreateLinks={false}
              onClose={onCloseShare}
            />
          )}
          <CloudUpgrade />
        </>
      ) : mode === 'cloud' && backendStatus === 'checking' ? (
        <BootLoadingView message="Connecting to cloud..." fullscreen={false} />
      ) : backendStatus === 'offline' ? (
        <OfflineView />
      ) : briefOpen ? (
        <MorningBrief
          plans={allPlans}
          since={briefSince}
          until={briefUntil}
          receipts={receipts}
          loading={briefLoading}
          receiptsLoading={briefReceiptsLoading}
          error={briefError}
          markedRead={briefMarkedRead}
          onMarkRead={onMarkBriefRead}
          onSelectPlan={onSelectRelatedPlan}
          onRetry={onRetryBrief}
        />
      ) : uploading ? (
        <Suspense
          fallback={
            <div className="p-4">
              <SkeletonBlock lines={5} />
            </div>
          }
        >
          {mode === 'cloud' ? (
            <CloudPlanUploader agents={agents} onClose={onClose} onCreated={onCreated} />
          ) : (
            <PlanUploader agents={agents} onClose={onClose} onCreated={onCreated} />
          )}
        </Suspense>
      ) : creating ? (
        <Suspense
          fallback={
            <div className="p-4">
              <SkeletonBlock lines={5} />
            </div>
          }
        >
          {mode === 'cloud' ? (
            <PaywallGuard onBack={onClose}>
              <CloudPlanCreator agents={agents} onClose={onClose} onCreated={onCreated} />
            </PaywallGuard>
          ) : (
            <PlanCreator agents={agents} onClose={onClose} onCreated={onCreated} />
          )}
        </Suspense>
      ) : selectedPlan ? (
        editing ? (
          <Suspense
            fallback={
              <div className="p-4">
                <SkeletonBlock lines={5} />
              </div>
            }
          >
            {mode === 'cloud' ? (
              <CloudPlanEditor plan={selectedPlan} onClose={onClose} onSaved={onSaved} />
            ) : (
              <PlanEditor plan={selectedPlan} onClose={onClose} onSaved={onSaved} />
            )}
          </Suspense>
        ) : showHistory && isCloudReview ? (
          <Suspense
            fallback={
              <div className="p-4">
                <SkeletonBlock lines={5} />
              </div>
            }
          >
            <PlanHistoryDrawer planId={selectedPlan.id} onClose={onClose} />
          </Suspense>
        ) : comparePlan && onCloseCompare ? (
          compareBodiesLoading ? (
            <div className="p-4">
              <SkeletonBlock lines={8} />
            </div>
          ) : compareBodiesMissing ? (
            <div className="flex h-full flex-col items-start gap-3 p-6 text-[13px] text-tertiary">
              <p>One of the plans is no longer available to compare.</p>
              <button
                type="button"
                className="text-text underline underline-offset-2"
                onClick={onCloseCompare}
              >
                Close compare
              </button>
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="p-4">
                  <SkeletonBlock lines={8} />
                </div>
              }
            >
              <PlanCompareView
                basePlan={comparePlan}
                targetPlan={selectedPlan}
                onClose={onCloseCompare}
                onSwap={onSwapCompare ?? (() => {})}
                onOpenPlan={onSelectRelatedPlan}
              />
            </Suspense>
          )
        ) : (
          <>
            {canAccessCloud && mode === 'cloud' ? (
              <CloudPlanReviewWorkspace
                plan={selectedPlan}
                planContext={{ mode, canAccessCloud, canOpenShare }}
                annotationState={selectedAnnotationState}
                annotationAccess={{
                  canWrite: canWriteSelectedAnnotations,
                  unavailableMessage: selectedAnnotationUnavailableMessage,
                  daemonAvailable: !cloudSyncPaused,
                }}
                toolbarState={{ showPlannotatorTools: plannotatorToolsVisible, showComments }}
                actionToolbarExtra={actionToolbarExtra}
                outlineHidden={outlineHidden}
                chartHidden={chartHidden}
                allPlans={allPlans}
                crossAgent={crossAgent}
                onSelectRelatedPlan={onSelectRelatedPlan}
                onComparePlan={onComparePlan}
                onEdit={onEdit}
                onHistory={onHistory}
                onShare={onShare}
                onChartWideChange={onChartWideChange}
                onToggleChart={onToggleChart}
                receipt={selectedReceipt}
                sessionCost={selectedSessionCost}
              />
            ) : (
              <LazyPlanViewer
                plan={selectedPlan}
                allPlans={allPlans}
                crossAgent={crossAgent}
                onSelectRelatedPlan={onSelectRelatedPlan}
                onComparePlan={onComparePlan}
                onEdit={canEditPlan(selectedPlan) ? onEdit : undefined}
                onChartWideChange={onChartWideChange}
                onToggleChart={onToggleChart}
                onHistory={isCloudReview ? onHistory : undefined}
                onShare={canOpenShare ? onShare : undefined}
                actionToolbarExtra={actionToolbarExtra}
                headerExtra={
                  <PlanHeaderExtra
                    plan={selectedPlan}
                    canAccessCloud={canAccessCloud}
                    mode={mode}
                  />
                }
                outlineHidden={outlineHidden}
                chartHidden={chartHidden}
                annotations={selectedAnnotationState.annotations}
                selectedAnnotationId={selectedAnnotationState.selectedAnnotationId}
                canCreateAnnotations={canWriteSelectedAnnotations}
                annotationUpgradeMessage={selectedAnnotationUnavailableMessage}
                annotationCreateError={selectedAnnotationState.createError}
                onCreateAnnotation={selectedAnnotationState.createAnnotation}
                onClearAnnotationCreateError={selectedAnnotationState.clearCreateError}
                onSelectAnnotation={selectedAnnotationState.setSelectedAnnotationId}
                receipt={selectedReceipt.receipt}
                receiptLoading={selectedReceipt.loading}
                sessionCost={selectedSessionCost.sessionCost}
                sessionCostLoading={selectedSessionCost.loading}
              />
            )}
            {sharing && canOpenShare && (
              <SharePlanDialog
                plan={selectedPlan}
                mode={mode}
                canCreateLinks={canAccessCloud}
                onClose={onCloseShare}
              />
            )}
          </>
        )
      ) : (
        <EmptyStateView
          onSearch={onSearch}
          planCount={totalPlans}
          agents={agents}
          plans={allPlans}
          onSelectPlan={onSelectRelatedPlan}
          shortcuts={getAppShortcuts().filter(
            (shortcut) => onToggleChart || shortcut.id !== 'chart',
          )}
          planViewMode={planViewMode}
          usageSummary={mode === 'cloud' ? cloudUsage : undefined}
          usageLoader={mode === 'cloud' ? loadCloudUsage : undefined}
        />
      )}
    </div>
  );
}

function DashboardMainView(props: Parameters<typeof useDashboardMain>[0]) {
  return useDashboardMain(props);
}

function DashboardSidebarView(props: Parameters<typeof useDashboardSidebar>[0]) {
  return useDashboardSidebar(props);
}

function SelectionOutsideFiltersNotice({ onShowInFilters }: { onShowInFilters: () => void }) {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) return null;

  return (
    <div className="mx-4 mt-3 mb-0 flex items-center justify-between gap-3 rounded-md border border-border bg-surface px-3 py-2 text-[12px] text-secondary">
      <span>Not in current filters</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onShowInFilters}
          className="rounded-md border border-border bg-transparent px-2 py-1 text-[11px] font-medium text-secondary hover:border-[var(--tertiary)] hover:text-primary"
        >
          Show in filters
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="rounded-md border border-transparent bg-transparent px-2 py-1 text-[11px] font-medium text-tertiary hover:text-secondary"
        >
          Keep viewing
        </button>
      </div>
    </div>
  );
}

function useDashboardSidebar({
  sidebarHidden,
  sidebarVisible,
  sidebarPeekOpen,
  mode,
  backendStatus,
  cloudSyncPaused,
  dashboardFeatures,
  loading,
  error,
  notice,
  search,
  sortBy,
  dateBucket,
  selectedAgents,
  workspace,
  selectedTags,
  selectedCollection,
  filteredPlans,
  selectedPlan,
  onRevealHover,
  onScheduleClose,
  onClearFilters,
  onSelectPlan,
  onNewPlan,
  onUpload,
  splitPlanId,
  onOpenInSplitView,
  planState,
  onRenamePlan,
  onDeletePlan,
  onMovePlan,
  onRemoveCustomDir,
  customPlanDirs,
  width,
  onResize,
  receipts,
}: {
  sidebarHidden: boolean;
  sidebarVisible: boolean;
  sidebarPeekOpen: boolean;
  mode: DashboardMode;
  backendStatus: string;
  cloudSyncPaused: boolean;
  dashboardFeatures: boolean;
  loading: boolean;
  error: string | null | undefined;
  notice?: string;
  search: string;
  sortBy: PlanSortBy;
  dateBucket: 'all' | 'today' | '7d' | '30d';
  selectedAgents: readonly string[];
  workspace: string | undefined;
  selectedTags: string[];
  selectedCollection: string | undefined;
  filteredPlans: Plan[];
  selectedPlan: Plan | undefined;
  onRevealHover: () => void;
  onScheduleClose: () => void;
  onClearFilters: () => void;
  onSelectPlan: (plan: Plan | undefined) => void;
  onNewPlan: () => void;
  onUpload: () => void;
  splitPlanId?: string;
  onOpenInSplitView?: (plan: Plan) => void;
  planState: PlanState;
  onRenamePlan?: (planId: string, newTitle: string) => void;
  onDeletePlan?: (planId: string) => void;
  onMovePlan?: (planId: string, targetPlanId: string) => void;
  onRemoveCustomDir?: (dir: string) => void | Promise<void>;
  customPlanDirs?: readonly string[];
  width?: number;
  onResize?: (width: number) => void;
  receipts?: BriefReceipts;
}) {
  const folderState = usePlanFolders();
  const scrollViewportRef = useRef<HTMLDivElement>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const hasManyPlans = !loading && !error && filteredPlans.length > 12;
  const hasActiveFilters =
    search.trim().length > 0 ||
    selectedAgents.length > 0 ||
    Boolean(workspace) ||
    dateBucket !== 'all' ||
    sortBy !== 'updatedAt' ||
    selectedTags.length > 0 ||
    Boolean(selectedCollection);

  const updateScrollTopVisibility = useCallback(
    (node: HTMLDivElement | null = scrollViewportRef.current) => {
      const hasScrollableOverflow = node ? node.scrollHeight > node.clientHeight + 120 : false;
      setShowScrollTop(
        Boolean(node && hasManyPlans && hasScrollableOverflow && node.scrollTop > 220),
      );
    },
    [hasManyPlans],
  );

  useEffect(() => {
    updateScrollTopVisibility();
  }, [updateScrollTopVisibility]);

  function scrollSidebarToTop() {
    scrollViewportRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <aside
      className="agendex-sidebar flex flex-col overflow-hidden col-start-1 row-start-2 bg-surface min-w-0 origin-top-left"
      onMouseEnter={onRevealHover}
      onMouseLeave={onScheduleClose}
      style={{
        position: sidebarHidden ? 'absolute' : 'relative',
        top: sidebarHidden ? 0 : undefined,
        left: sidebarHidden ? 0 : undefined,
        height: sidebarHidden ? '100%' : undefined,
        width: `${width ?? 260}px`,
        zIndex: sidebarHidden ? 45 : undefined,
        borderRight: sidebarVisible ? '1px solid var(--border)' : 'none',
        opacity: sidebarHidden ? (sidebarPeekOpen ? 1 : 0) : 1,
        transform: sidebarHidden
          ? sidebarPeekOpen
            ? 'scale(1) translateY(0)'
            : 'scale(0.96) translateY(8px)'
          : 'none',
        pointerEvents: sidebarVisible ? 'auto' : 'none',
        boxShadow: sidebarPeekOpen ? '0 18px 40px rgba(0,0,0,0.20)' : 'none',
        transition: sidebarHidden
          ? 'transform 250ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease'
          : 'opacity 120ms ease',
      }}
    >
      {onResize && !sidebarHidden && <SidebarResizeHandle onResize={onResize} />}
      {(mode === 'local' || (mode === 'cloud' && dashboardFeatures)) && (
        <div
          className="sidebar-command-zone"
          style={
            backendStatus === 'offline'
              ? {
                  opacity: 0.35,
                  filter: 'blur(1.5px)',
                  pointerEvents: 'none',
                  transition: 'opacity 0.3s, filter 0.3s',
                }
              : { transition: 'opacity 0.3s, filter 0.3s' }
          }
        >
          <div className="sidebar-command-strip">
            <button
              type="button"
              onClick={onNewPlan}
              aria-label="Create new plan"
              title="Create new plan"
              className="sidebar-primary-action flex-1 px-3 text-[12px] font-semibold tracking-[0] cursor-pointer flex items-center justify-center gap-1.5"
            >
              <svg
                aria-hidden="true"
                width="11"
                height="11"
                viewBox="0 0 12 12"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              >
                <path d="M6 1v10M1 6h10" />
              </svg>
              New plan
            </button>
            <button
              type="button"
              onClick={onUpload}
              aria-label="Upload plan"
              title="Upload plan"
              className="sidebar-icon-action"
            >
              <UploadIcon />
            </button>
          </div>
        </div>
      )}
      {mode === 'local' && <HiddenPlansRecoveryButton />}
      <div
        ref={scrollViewportRef}
        className="flex-1 overflow-auto sidebar-scroll sidebar-content-list"
        data-tour={TOUR_TARGET.planList}
        onScroll={(event) => updateScrollTopVisibility(event.currentTarget)}
        style={
          backendStatus === 'offline'
            ? {
                opacity: 0.35,
                filter: 'blur(1.5px)',
                pointerEvents: 'none',
                transition: 'opacity 0.3s, filter 0.3s',
              }
            : { transition: 'opacity 0.3s, filter 0.3s' }
        }
      >
        {notice && (
          <div role="status" className="p-4 text-[13px] text-secondary">
            {notice}
          </div>
        )}
        {loading ? (
          <div className="p-4">
            <SkeletonBlock lines={5} />
          </div>
        ) : error ? (
          <div className="p-4 text-[13px] text-red-500">{error}</div>
        ) : mode === 'cloud' && filteredPlans.length === 0 && !hasActiveFilters ? (
          <div className="p-4 text-[12.5px] text-tertiary text-center">
            {cloudSyncPaused
              ? 'No synced cloud plans yet. Start the CLI daemon to sync local plans.'
              : 'Syncing plans...'}
          </div>
        ) : (
          <PlanList
            plans={filteredPlans}
            selectedId={selectedPlan?.id}
            onSelect={onSelectPlan}
            dashboardFeatures={dashboardFeatures}
            splitPlanId={splitPlanId}
            onOpenInSplitView={onOpenInSplitView}
            planState={planState}
            onRenamePlan={onRenamePlan}
            onDeletePlan={onDeletePlan}
            onRemoveCustomDir={onRemoveCustomDir}
            customPlanDirs={customPlanDirs}
            folderState={folderState}
            onMovePlan={onMovePlan}
            receipts={receipts}
            emptyState={
              hasActiveFilters
                ? {
                    title: 'No plans match these filters',
                    actionLabel: 'Clear all',
                    onAction: onClearFilters,
                  }
                : undefined
            }
          />
        )}
      </div>

      {showScrollTop && (
        <button
          type="button"
          className="sidebar-scroll-top"
          onClick={scrollSidebarToTop}
          aria-label="Scroll sidebar to top"
          title="Scroll to top"
        >
          <svg
            aria-hidden="true"
            width="15"
            height="15"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M8 13V3" />
            <path d="M4 7 8 3l4 4" />
          </svg>
        </button>
      )}

      {!loading && !error && folderState.folders.length === 0 && (
        <div className="px-[10px] pb-3">
          <button
            type="button"
            disabled={folderState.folderCount >= MAX_FOLDERS}
            onClick={() => folderState.createFolder('New folder')}
            className="sidebar-folder-button"
            style={{
              opacity: folderState.folderCount >= MAX_FOLDERS ? 0.4 : 1,
            }}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
              <line x1="12" y1="11" x2="12" y2="17" />
              <line x1="9" y1="14" x2="15" y2="14" />
            </svg>
            New folder
          </button>
        </div>
      )}
    </aside>
  );
}

type Panel = 'editing' | 'creating' | 'uploading' | 'history' | 'sharing' | null;

type DashState = {
  activePanel: Panel;
  showPricingModal: boolean;
  sidebarHidden: boolean;
  sidebarPeek: boolean;
  outlineHidden: boolean;
  chartHidden: boolean;
};

type DashAction =
  | { type: 'SET_PANEL'; value: Panel }
  | { type: 'SET_PRICING_MODAL'; value: boolean }
  | { type: 'SET_SIDEBAR_HIDDEN'; value: boolean }
  | { type: 'TOGGLE_SIDEBAR' }
  | { type: 'SET_SIDEBAR_PEEK'; value: boolean }
  | { type: 'TOGGLE_OUTLINE' }
  | { type: 'TOGGLE_CHART' };

function dashReducer(s: DashState, a: DashAction): DashState {
  switch (a.type) {
    case 'SET_PANEL':
      return { ...s, activePanel: a.value };
    case 'SET_PRICING_MODAL':
      return { ...s, showPricingModal: a.value };
    case 'SET_SIDEBAR_HIDDEN':
      return { ...s, sidebarHidden: a.value, sidebarPeek: false };
    case 'TOGGLE_SIDEBAR':
      return { ...s, sidebarHidden: !s.sidebarHidden, sidebarPeek: false };
    case 'SET_SIDEBAR_PEEK':
      return { ...s, sidebarPeek: a.value };
    case 'TOGGLE_OUTLINE':
      return { ...s, outlineHidden: !s.outlineHidden };
    case 'TOGGLE_CHART':
      return { ...s, chartHidden: !s.chartHidden };
  }
}

function useDashboard({
  autoMode,
  authPending,
}: {
  autoMode: DashboardMode;
  /** Route is still settling the cloud session; see `useProductTourState`. */
  authPending: boolean;
}) {
  const convex = useConvex();
  const [, navigate] = useLocation();
  const { isAuthenticated, user } = useAuth();
  const planViewPreference = useQuery(
    api.account.getMyPlanViewPreference,
    isAuthenticated ? {} : 'skip',
  );
  const planViewMode = planViewPreference ?? 'list';
  const [search, setSearch] = useQueryState(
    'q',
    parseAsString
      .withDefault('')
      .withOptions({ clearOnDefault: true, limitUrlUpdates: throttle(500) }),
  );
  const [
    {
      agent: legacyAgentFilterRaw,
      agents: selectedAgentsRaw,
      sort: sortByRaw,
      date: dateBucket,
      workspace: workspaceFilterRaw,
      tags: selectedTagsRaw,
      collection: selectedCollectionRaw,
    },
    setFilters,
  ] = useQueryStates(
    {
      agent: parseAsString,
      agents: parseAsNativeArrayOf(parseAsString).withDefault([]),
      sort: parseAsStringLiteral(sortOptions),
      date: parseAsStringLiteral(dateOptions).withDefault('all'),
      workspace: parseAsString,
      tags: parseAsNativeArrayOf(parseAsString).withDefault([]),
      collection: parseAsString,
    },
    { clearOnDefault: true },
  );
  const [selectedPlanId, setSelectedPlanId] = useQueryState(
    'plan',
    parseAsString.withOptions({ history: 'push', clearOnDefault: true }),
  );
  const [splitPlanId, setSplitPlanId] = useQueryState(
    'split',
    parseAsString.withOptions({ history: 'push', clearOnDefault: true }),
  );
  const [comparePlanId, setComparePlanId] = useQueryState(
    'compare',
    parseAsString.withOptions({ history: 'push', clearOnDefault: true }),
  );
  const [workspaceView, setWorkspaceView] = useQueryState(
    'view',
    parseAsStringLiteral(workspaceViewOptions).withOptions({
      history: 'push',
      clearOnDefault: true,
    }),
  );

  const workspaceFilter = workspaceFilterRaw ?? undefined;
  const selectedCollection = selectedCollectionRaw ?? undefined;
  // A collection bookmark without a sort uses saved order; explicit sorts survive reloads.
  const sortBy: PlanSortBy = sortByRaw ?? (selectedCollection ? 'collection' : 'updatedAt');
  const selectedTags = useMemo(() => normalizeFilterValues(selectedTagsRaw), [selectedTagsRaw]);
  const selectedAgents = useMemo(() => {
    const agents = normalizeFilterValues(selectedAgentsRaw);
    if (agents.length > 0) return agents;
    return legacyAgentFilterRaw ? [legacyAgentFilterRaw] : [];
  }, [legacyAgentFilterRaw, selectedAgentsRaw]);
  const setSelectedAgents = useCallback(
    (agents: string[]) => setFilters({ agent: null, agents: normalizeFilterValues(agents) }),
    [setFilters],
  );
  useEffect(() => {
    const legacyAgent = legacyAgentFilterRaw?.trim();
    if (!legacyAgent || normalizeFilterValues(selectedAgentsRaw).length > 0) return;
    void setFilters({ agent: null, agents: [legacyAgent] });
  }, [legacyAgentFilterRaw, selectedAgentsRaw, setFilters]);
  const setWorkspaceFilter = useCallback(
    (workspace: string | undefined) => setFilters({ workspace: workspace ?? null }),
    [setFilters],
  );
  const setSortBy = useCallback((sort: PlanSortBy) => setFilters({ sort }), [setFilters]);
  const setDateBucket = useCallback(
    (date: 'all' | 'today' | '7d' | '30d') => setFilters({ date }),
    [setFilters],
  );

  const [ds, dsd] = useReducer(dashReducer, {
    activePanel: null,
    showPricingModal: false,
    sidebarHidden: localStorage.getItem(SIDEBAR_PREF_KEY) === 'true',
    sidebarPeek: false,
    outlineHidden: localStorage.getItem(OUTLINE_PREF_STORAGE_KEY) === 'true',
    chartHidden: localStorage.getItem(CHART_PREF_STORAGE_KEY) === 'true',
  });

  const { activePanel, showPricingModal, sidebarHidden, sidebarPeek, outlineHidden, chartHidden } =
    ds;
  // Desktop signed-in users can switch between cloud and the bundled local
  // daemon. Elsewhere (web) the mode stays whatever the route resolved to.
  const canSwitchMode =
    isDesktop() && autoMode === 'cloud' && Boolean(getDesktopCloudToken() || hasToken());
  const [modeOverride, setModeOverride] = useState<DashboardMode | null>(() => {
    if (!canSwitchMode) return null;
    const stored = localStorage.getItem(MODE_PREF_KEY);
    return stored === 'local' || stored === 'cloud' ? stored : null;
  });
  const mode = canSwitchMode ? (modeOverride ?? autoMode) : autoMode;
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [briefReadAt, setBriefReadAt] = useState<number | null>(() => readBriefLastReadAt());
  const [briefSince, setBriefSince] = useState(() =>
    resolveMorningBriefSince(readBriefLastReadAt()),
  );
  const [briefUntil, setBriefUntil] = useState(() => Date.now());
  const [briefMarkedRead, setBriefMarkedRead] = useState(false);
  const setSelectedTags = useCallback(
    (tags: string[]) => setFilters({ tags: normalizeFilterValues(tags) }),
    [setFilters],
  );
  const setSelectedCollection = useCallback(
    (collection: string | undefined) =>
      setFilters(({ sort }) => ({
        collection: collection ?? null,
        sort: sortForCollectionFilter(sort ?? 'updatedAt', collection),
      })),
    [setFilters],
  );
  const clearFilters = useCallback(() => {
    setSearch('');
    setFilters({
      agent: null,
      agents: [],
      workspace: null,
      date: 'all',
      sort: 'updatedAt',
      tags: [],
      collection: null,
    });
  }, [setFilters, setSearch]);
  const setActivePanel = useCallback((v: Panel) => dsd({ type: 'SET_PANEL', value: v }), []);
  const setShowPricingModal = (v: boolean) => dsd({ type: 'SET_PRICING_MODAL', value: v });
  const setSidebarHidden = useCallback(
    (v: boolean) => dsd({ type: 'SET_SIDEBAR_HIDDEN', value: v }),
    [],
  );
  const setSidebarPeek = useCallback(
    (v: boolean) => dsd({ type: 'SET_SIDEBAR_PEEK', value: v }),
    [],
  );

  const editing = activePanel === 'editing';
  const creating = activePanel === 'creating';
  const uploading = activePanel === 'uploading';
  const showHistory = activePanel === 'history';
  const sharing = activePanel === 'sharing';
  const sidebarBeforeWide = useRef<boolean | null>(null);
  const {
    canAccessCloud,
    isLoading: isWorkspaceAccessLoading,
    role: workspaceRole,
  } = useWorkspaceAccess();
  const localPlanState = usePlanState();
  const cloudPlanState = useCloudPlanPreferences();
  const canManageLocalPlanSources = canManageCustomPlanSources(mode, canAccessCloud, canSwitchMode);
  const dashboardFeatures = canUseDashboardFeatures(mode, canAccessCloud);
  // Cleanup (delete plans, list/revoke share links) works for owners whose
  // subscription has lapsed; members of an active workspace only read the owner's plans.
  const ownsCloudPlans = listsOwnCloudPlans({
    mode,
    isLoading: isWorkspaceAccessLoading,
    role: workspaceRole,
    canAccessCloud,
  });
  const canManageCloudPlanSources = ownsCloudPlans && !canManageLocalPlanSources;
  const canShowPlanSourcesAction = canManageLocalPlanSources || canManageCloudPlanSources;

  const {
    agents,
    backendStatus,
    plans,
    loading,
    fileSearchLoading,
    fileSearchError,
    fileSearchNotice,
    fileSearchIndexComplete,
    plansComplete,
    error,
    refresh,
    allTags,
    allCollections,
    collectionOrder,
    filteredPlans,
    workspaces,
    planState,
    hasUnseenPlans,
    totalPlans,
    activeAgents,
    backendIndicator,
    daemonDevices,
    daemonStatus,
    cloudSyncPaused,
  } = useDashboardData(
    mode,
    selectedAgents,
    workspaceFilter,
    sortBy,
    dateBucket,
    search,
    selectedTags,
    selectedCollection,
    canAccessCloud,
    localPlanState,
    cloudPlanState,
    workspaceRole,
    isAuthenticated,
  );

  // Local mode always; cloud mode only for synced plans the local API indexed (localPlanId).
  const receiptsEnabled = mode === 'local' || plans.some((plan) => Boolean(plan.localPlanId));
  const {
    receipts,
    settled: receiptsSettled,
    failed: receiptsFailed,
  } = usePlanReceiptSummaries(receiptsEnabled, plans);
  const readWithoutReceipts = useRef(false);
  useEffect(() => {
    if (readWithoutReceipts.current && receiptsSettled && !receiptsFailed) {
      readWithoutReceipts.current = false;
      setBriefMarkedRead(false);
    }
  }, [receiptsSettled, receiptsFailed]);
  const briefOpen = workspaceView === 'brief';
  const briefHasUpdates = useMemo(
    () =>
      hasMorningBriefUpdates(plans, resolveMorningBriefSince(briefReadAt), Date.now(), receipts),
    [briefReadAt, plans, receipts],
  );
  const briefShortcutLabel = formatForDisplay('Mod+Shift+B');

  useEffect(() => {
    if (!briefOpen || !hasMorningBriefUpdates(plans, briefUntil, Date.now(), receipts)) return;
    setBriefUntil(Date.now());
    setBriefMarkedRead(false);
  }, [briefOpen, briefUntil, plans, receipts]);

  const plansById = useMemo(() => new Map(plans.map((p) => [p.id, p])), [plans]);

  const { customPlanDirs, removeCustomDir, refreshCustomPlanDirs } = useCustomPlanSources(
    canManageLocalPlanSources,
    localApi,
  );

  const handleSourcesChanged = useCallback(() => {
    refreshCustomPlanDirs();
    void refresh();
  }, [refresh, refreshCustomPlanDirs]);

  const [expandedWidth, setExpandedWidth] = useSidebarWidth();

  const sidebarPinnedOpen = !sidebarHidden;
  const sidebarPeekOpen = sidebarHidden && sidebarPeek;
  const sidebarVisible = sidebarPinnedOpen || sidebarPeekOpen;
  const sidebarWidth = sidebarPinnedOpen ? expandedWidth : 0;

  const peek = useSidebarPeek(sidebarHidden, setSidebarPeek);
  const [optimisticSelectedPlan, setOptimisticSelectedPlan] = useState<Plan | undefined>(undefined);
  const [localAutoSelectSuppressed, setLocalAutoSelectSuppressed] = useState(false);
  const switchModeInFlightRef = useRef(0);

  useEffect(() => {
    localStorage.setItem(SIDEBAR_PREF_KEY, sidebarHidden ? 'true' : 'false');
  }, [sidebarHidden]);

  useEffect(() => {
    localStorage.setItem(OUTLINE_PREF_STORAGE_KEY, outlineHidden ? 'true' : 'false');
  }, [outlineHidden]);

  useEffect(() => {
    localStorage.setItem(CHART_PREF_STORAGE_KEY, chartHidden ? 'true' : 'false');
  }, [chartHidden]);

  useEffect(() => {
    if (mode !== 'local' || loading || selectedPlanId || localAutoSelectSuppressed) return;
    const initialPlan = filteredPlans[0];
    if (!initialPlan) return;
    void setSelectedPlanId(initialPlan.id);
  }, [filteredPlans, loading, localAutoSelectSuppressed, mode, selectedPlanId, setSelectedPlanId]);

  const selectedPlanBase = useMemo(() => {
    const localFallback =
      mode === 'local' && !localAutoSelectSuppressed ? filteredPlans[0] : undefined;
    if (selectedPlanId) {
      return (
        filteredPlans.find((p) => p.id === selectedPlanId) ??
        plans.find((p) => p.id === selectedPlanId) ??
        (optimisticSelectedPlan?.id === selectedPlanId &&
        !plans.some((plan) => plan.id === selectedPlanId)
          ? optimisticSelectedPlan
          : undefined) ??
        localFallback
      );
    }
    return localFallback;
  }, [
    filteredPlans,
    plans,
    optimisticSelectedPlan,
    selectedPlanId,
    mode,
    localAutoSelectSuppressed,
  ]);

  // Cloud list items ship without `content` (see getMyPublishedPlans); hydrate
  // any plan open in the viewer (selected + split pane) before it fans out to
  // editor/share/plannotator consumers. Plans that already carry content (local
  // mode, optimistic copies from the editor) skip the fetch.
  const {
    plan: selectedPlan,
    contentLoading: selectedContentLoading,
    contentMissing: selectedContentMissing,
  } = useHydratedCloudPlan(mode, selectedPlanBase);

  // Auto-follow a live replacement only for a session that ended *while the user
  // was viewing it* (it got superseded while open). Deliberately opening an
  // ended/superseded plan for review — via the sidebar or a restored URL — must
  // be respected and never redirected away.
  //
  // When a session transitions live -> ended we mark it as "follow eligible" and
  // keep that intent until selection moves to a different plan, so a replacement
  // that only syncs in a later reactive update is still followed.
  const prevPlannotatorLivenessRef = useRef<{ id: string; wasLive: boolean } | null>(null);
  const followFromPlanIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (mode !== 'cloud' || !selectedPlan) {
      prevPlannotatorLivenessRef.current = null;
      followFromPlanIdRef.current = null;
      return;
    }
    const prev = prevPlannotatorLivenessRef.current;
    if (prev && prev.id !== selectedPlan.id) {
      // Selection changed: drop any pending follow intent from the prior plan.
      followFromPlanIdRef.current = null;
    }
    if (prev?.id === selectedPlan.id && prev.wasLive && isEndedPlannotatorSession(selectedPlan)) {
      followFromPlanIdRef.current = selectedPlan.id;
    }
    prevPlannotatorLivenessRef.current = {
      id: selectedPlan.id,
      wasLive: isLivePlannotatorSession(selectedPlan),
    };

    if (followFromPlanIdRef.current !== selectedPlan.id) return;
    const replacement = findLivePlannotatorReplacement(selectedPlan, plans);
    if (!replacement) return;
    followFromPlanIdRef.current = null;
    setSelectedPlanId(replacement.id);
    if (splitPlanId === replacement.id) setSplitPlanId(null);
  }, [mode, selectedPlan, plans, setSelectedPlanId, splitPlanId, setSplitPlanId]);

  const splitPlanBase = useMemo(() => {
    if (!splitPlanId) return undefined;
    return plansById.get(splitPlanId) ?? plans.find((p) => p.id === splitPlanId);
  }, [plansById, plans, splitPlanId]);
  const { plan: splitPlan } = useHydratedCloudPlan(mode, splitPlanBase);

  const comparePlanBase = useMemo(() => {
    if (!comparePlanId) return undefined;
    return plansById.get(comparePlanId) ?? plans.find((p) => p.id === comparePlanId);
  }, [plansById, plans, comparePlanId]);
  const {
    plan: comparePlan,
    contentLoading: compareContentLoading,
    contentMissing: compareContentMissing,
  } = useHydratedCloudPlan(mode, comparePlanBase);
  // Avoid false diffs / similarity stats while either cloud body is empty or gone.
  const compareBodiesLoading = selectedContentLoading || compareContentLoading;
  const compareBodiesMissing = selectedContentMissing || compareContentMissing;

  const isSplitView = !!selectedPlan && !!splitPlan && selectedPlan.id !== splitPlan.id;
  const selectedPlanOutsideFilters = Boolean(
    selectedPlan &&
    plansById.has(selectedPlan.id) &&
    !filteredPlans.some((plan) => plan.id === selectedPlan.id),
  );
  const selectionFilterNoticeKey = useMemo(
    () =>
      [
        selectedPlan?.id ?? '',
        search.trim(),
        selectedAgents.join(','),
        workspaceFilter ?? '',
        dateBucket,
        selectedTags.join(','),
        selectedCollection ?? '',
      ].join('|'),
    [
      dateBucket,
      search,
      selectedAgents,
      selectedCollection,
      selectedPlan?.id,
      selectedTags,
      workspaceFilter,
    ],
  );
  const techChartEnabled = dashboardFeatures;
  const effectiveChartHidden = techChartEnabled ? chartHidden : true;

  const setSelectedPlan = useCallback(
    (plan: Plan | undefined) => {
      setActivePanel(null);
      setLocalAutoSelectSuppressed(!plan);
      setOptimisticSelectedPlan(plan);
      setSelectedPlanId(plan?.id ?? null);
      setComparePlanId(null);
      setWorkspaceView(null);
      if (!plan || splitPlanId === plan.id) {
        setSplitPlanId(null);
      }
    },
    [
      setActivePanel,
      setComparePlanId,
      setSelectedPlanId,
      setWorkspaceView,
      splitPlanId,
      setSplitPlanId,
    ],
  );

  const startCompare = useCallback(
    (plan: Plan) => {
      setComparePlanId(plan.id);
    },
    [setComparePlanId],
  );

  const comparePlanPair = useCallback(
    (base: Plan, other: Plan) => {
      setActivePanel(null);
      setOptimisticSelectedPlan(base);
      setSelectedPlanId(base.id);
      setSplitPlanId(null);
      setComparePlanId(other.id);
    },
    [setActivePanel, setComparePlanId, setSelectedPlanId, setSplitPlanId],
  );

  const closeCompare = useCallback(() => {
    setComparePlanId(null);
  }, [setComparePlanId]);

  const swapCompare = useCallback(() => {
    if (!selectedPlan || !comparePlan) return;
    setOptimisticSelectedPlan(undefined);
    setSelectedPlanId(comparePlan.id);
    setComparePlanId(selectedPlan.id);
  }, [comparePlan, selectedPlan, setComparePlanId, setSelectedPlanId]);

  useEffect(() => {
    if (!comparePlanId || loading) return;
    const exists =
      plans.some((plan) => plan.id === comparePlanId) ||
      optimisticSelectedPlan?.id === comparePlanId;
    if (!exists) void setComparePlanId(null);
  }, [comparePlanId, loading, optimisticSelectedPlan, plans, setComparePlanId]);

  const openBrief = useCallback(() => {
    const openedAt = Date.now();
    setBriefSince(resolveMorningBriefSince(briefReadAt, openedAt));
    setBriefUntil(openedAt);
    setBriefMarkedRead(false);
    setActivePanel(null);
    setLocalAutoSelectSuppressed(true);
    setOptimisticSelectedPlan(undefined);
    setSelectedPlanId(null);
    setSplitPlanId(null);
    setComparePlanId(null);
    setWorkspaceView('brief');
  }, [
    briefReadAt,
    setActivePanel,
    setComparePlanId,
    setSelectedPlanId,
    setSplitPlanId,
    setWorkspaceView,
  ]);

  const toggleBrief = useCallback(() => {
    if (briefOpen) {
      setWorkspaceView(null);
      return;
    }
    openBrief();
  }, [briefOpen, openBrief, setWorkspaceView]);

  const markBriefRead = useCallback(() => {
    // Marking read before the first receipts answer would persist a boundary past landings
    // the brief never showed.
    if (!receiptsSettled) return;
    if (receiptsFailed) {
      readWithoutReceipts.current = true;
      setBriefMarkedRead(true);
      return;
    }
    readWithoutReceipts.current = false;
    const readAt = briefUntil;
    localStorage.setItem(BRIEF_LAST_READ_PREF_KEY, String(readAt));
    setBriefReadAt(readAt);
    setBriefMarkedRead(true);
  }, [briefUntil, receiptsSettled, receiptsFailed]);

  const planStateReady = mode === 'cloud' ? cloudPlanState.isReady : true;
  useUnseenPlanToasts({
    plans,
    planState,
    dashboardFeatures,
    ready: plansComplete && planStateReady,
    baselineKey: mode,
    selectedPlanId: selectedPlan?.id,
    onSelectPlan: setSelectedPlan,
  });

  const switchMode = useCallback(
    async (next: DashboardMode) => {
      const requestId = ++switchModeInFlightRef.current;
      const effective = modeOverride ?? autoMode;
      if (next === effective) return;

      void setSearch(null);
      void setFilters({
        agent: null,
        agents: [],
        workspace: null,
        date: 'all',
        sort: 'updatedAt',
        tags: [],
        collection: null,
      });
      setActivePanel(null);
      setOptimisticSelectedPlan(undefined);
      setLocalAutoSelectSuppressed(false);
      setSelectedPlanId(null);
      setSplitPlanId(null);
      setComparePlanId(null);
      setWorkspaceView(null);

      if (isDesktop()) {
        await setDesktopModePref(next);
      }
      if (requestId !== switchModeInFlightRef.current) return;

      setModeOverride(next);
      try {
        localStorage.setItem(MODE_PREF_KEY, next);
      } catch (err) {
        if (!(err instanceof Error)) throw err;
        // Non-fatal: preference just won't persist.
      }
    },
    [
      autoMode,
      modeOverride,
      setActivePanel,
      setComparePlanId,
      setSelectedPlanId,
      setSplitPlanId,
      setWorkspaceView,
      setSearch,
      setFilters,
    ],
  );

  useEffect(() => {
    if (!selectedPlanId || loading) return;
    const hasSelectedPlan = plans.some((plan) => plan.id === selectedPlanId);
    const hasOptimisticPlan = optimisticSelectedPlan?.id === selectedPlanId;
    if (!hasSelectedPlan && !hasOptimisticPlan) {
      setSelectedPlanId(null);
      if (filteredPlans.length === 0) {
        setActivePanel(null);
      }
    }
  }, [
    filteredPlans.length,
    loading,
    optimisticSelectedPlan,
    plans,
    selectedPlanId,
    setActivePanel,
    setSelectedPlanId,
  ]);

  const openPlanInSplitView = useCallback(
    (plan: Plan) => {
      setActivePanel(null);
      if (!selectedPlanId) {
        setSelectedPlanId(plan.id);
        return;
      }
      if (plan.id === selectedPlanId) return;
      setSplitPlanId(plan.id);
    },
    [selectedPlanId, setActivePanel, setSelectedPlanId, setSplitPlanId],
  );

  const closeSplitView = useCallback(() => {
    setSplitPlanId(null);
  }, [setSplitPlanId]);

  useEffect(() => {
    if (splitPlanId && splitPlanId === selectedPlanId) {
      setSplitPlanId(null);
    }
  }, [splitPlanId, selectedPlanId, setSplitPlanId]);

  function handleSaved() {
    setActivePanel(null);
    refresh();
  }

  function toggleSidebar() {
    peek.clear();
    dsd({ type: 'TOGGLE_SIDEBAR' });
  }

  function toggleOutline() {
    dsd({ type: 'TOGGLE_OUTLINE' });
  }

  function restoreSidebarAfterWide() {
    if (sidebarBeforeWide.current) setSidebarHidden(false);
    sidebarBeforeWide.current = null;
  }

  function toggleChart() {
    if (!techChartEnabled) return;
    if (!chartHidden && sidebarBeforeWide.current !== null) {
      restoreSidebarAfterWide();
    }
    dsd({ type: 'TOGGLE_CHART' });
    window.dispatchEvent(new Event('agendex:plan-layout-change'));
  }

  useHotkey('Mod+B', toggleSidebar);
  useHotkey('Mod+Shift+O', toggleOutline);
  useHotkey('Mod+Shift+G', toggleChart);
  useHotkey('Mod+Shift+B', toggleBrief);

  function handleNewPlan() {
    if (dashboardFeatures) {
      startViewTransition(() => setActivePanel('creating'));
    } else {
      setShowPricingModal(true);
    }
  }

  function handleUpload() {
    startViewTransition(() => setActivePanel('uploading'));
  }

  const moveCollectionPlanBase = useMutation(api.collections.moveCollectionPlan);
  const moveCollectionPlanMutation = useMemo(
    () =>
      moveCollectionPlanBase.withOptimisticUpdate((localStore, args) => {
        const queryArgs = { collectionId: args.collectionId };
        const planIds = localStore.getQuery(api.collections.getPlansInCollection, queryArgs);
        if (!planIds) return;
        const next = planIds.filter((planId) => planId !== args.planId);
        next.splice(args.toIndex, 0, args.planId);
        localStore.setQuery(api.collections.getPlansInCollection, queryArgs, next);
      }),
    [moveCollectionPlanBase],
  );
  const handleMoveCollectionPlan = useCallback(
    async (planId: string, targetPlanId: string) => {
      if (!collectionOrder) return;
      const toIndex = collectionMoveIndex(collectionOrder.planIds, planId, targetPlanId);
      if (toIndex === null) return;
      await moveCollectionPlanMutation({
        collectionId: collectionOrder.collectionId,
        planId: planId as Id<'plans'>,
        toIndex,
      });
    },
    [collectionOrder, moveCollectionPlanMutation],
  );

  const renamePlanMutation = useMutation(api.plans.renamePlan);
  const handleRenamePlan = useCallback(
    async (planId: string, newTitle: string) => {
      if (mode !== 'cloud' || !canAccessCloud) return;
      await renamePlanMutation({ planId: planId as Id<'plans'>, title: newTitle });
    },
    [mode, canAccessCloud, renamePlanMutation],
  );

  const deletePlanMutation = useMutation(api.plans.deletePlan);
  const handleDeletePlan = useCallback(
    async (planId: string) => {
      if (!ownsCloudPlans) return;
      await deletePlanMutation({ planId: planId as Id<'plans'> });
      startViewTransition(() =>
        setSelectedPlan(selectedPlan?.id === planId ? undefined : selectedPlan),
      );
      setSplitPlanId((prev) => (prev === planId ? null : prev));
    },
    [ownsCloudPlans, deletePlanMutation, setSelectedPlan, setSplitPlanId, selectedPlan],
  );

  const deletePlansBySourceMutation = useMutation(api.plans.deleteMyPlansBySource);
  const handleRemoveCustomDir = useCallback(
    async (dir: string) => {
      if (mode !== 'cloud') {
        await removeCustomDir(dir);
        await refresh();
        return;
      }

      // Stop the daemon from watching the dir *before* deleting cloud rows so
      // a still-running sync cannot re-upload them mid-removal. Only dirs the
      // daemon actually has configured are removable — a sidebar source can
      // exist purely as synced cloud rows (dir already removed locally, or
      // synced from another device), and asking the daemon to delete those
      // fails with "path not in custom plan sources".
      if (isConfiguredPlanSourcePath(customPlanDirs, dir)) {
        await removeCustomDir(dir);
      }

      if (ownsCloudPlans) {
        // Deletion is matched server-side in bounded batches: it covers every
        // synced row for the source — including pages the dashboard has not
        // loaded yet — while keeping each mutation inside transaction limits.
        // A mid-batch failure surfaces in the sidebar and a retry deletes the
        // remaining rows; the dir is already unwatched, so nothing re-syncs.
        const removedSource = findCloudCustomPlanSource(plans, dir);
        let done = false;
        // Starting with a cursor opts into bounded, resumable batches.
        let cursor: number | undefined = 0;
        while (!done) {
          const result: { done: boolean; cursor?: number } = await deletePlansBySourceMutation({
            customDir: dir,
            cursor,
          });
          done = result.done;
          cursor = result.cursor;
        }
        if (removedSource) {
          const removedIds = new Set(removedSource.plans.map((plan) => plan.id));
          startViewTransition(() =>
            setSelectedPlan(
              selectedPlan && removedIds.has(selectedPlan.id) ? undefined : selectedPlan,
            ),
          );
          setSplitPlanId((prev) => (prev && removedIds.has(prev) ? null : prev));
        }
      }

      await refresh();
    },
    [
      mode,
      ownsCloudPlans,
      plans,
      customPlanDirs,
      deletePlansBySourceMutation,
      refresh,
      removeCustomDir,
      selectedPlan,
      setSelectedPlan,
      setSplitPlanId,
    ],
  );

  function handleChartWideChange(wide: boolean) {
    if (wide) {
      sidebarBeforeWide.current = !sidebarHidden;
      if (!sidebarHidden) setSidebarHidden(true);
    } else {
      restoreSidebarAfterWide();
    }
    window.dispatchEvent(new Event('agendex:plan-layout-change'));
  }

  const tourSteps = useMemo(
    () =>
      buildDashboardTourSteps({
        mode,
        canManagePlanSources: canShowPlanSourcesAction,
        canSwitchMode,
        hasAccountMenu: isAuthenticated,
      }),
    [canShowPlanSourcesAction, canSwitchMode, isAuthenticated, mode],
  );
  const tourState = useProductTourState({ authPending });
  useProductTour({
    steps: tourSteps,
    state: tourState,
    ready: !loading && backendStatus !== 'offline' && !isWorkspaceAccessLoading,
    onBeforeStart: () => {
      setSidebarPeek(false);
      setSidebarHidden(false);
    },
  });

  const fileLookup = useMemo(
    () => ({
      revision: JSON.stringify([
        plans.map((plan) => [plan.id, plan.updatedAt]),
        fileSearchIndexComplete,
      ]),
      counts:
        mode === 'local'
          ? localFilePlanCounts
          : async (paths: string[], workspace: string | undefined, signal: AbortSignal) => {
              if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
              const counts = await convex.query(api.filePlanMentions.counts, { paths, workspace });
              if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
              return counts;
            },
      navigate: (path: string, workspace?: string) => {
        void setSearch(filePlanSearchQuery(path));
        void setFilters({
          agents: [],
          agent: null,
          workspace: workspace ?? null,
          date: 'all',
          sort: 'updatedAt',
          tags: [],
          collection: null,
        });
        setActivePanel(null);
        setWorkspaceView(null);
        setSidebarHidden(false);
      },
    }),
    [
      convex,
      mode,
      fileSearchIndexComplete,
      plans,
      setActivePanel,
      setFilters,
      setSearch,
      setSidebarHidden,
      setWorkspaceView,
    ],
  );

  return (
    <FilePlanLookupContext.Provider value={fileLookup}>
      <div
        className="agendex-app-shell h-screen grid overflow-clip relative"
        data-plan-open={selectedPlan ? 'true' : undefined}
        data-brief-open={briefOpen ? 'true' : undefined}
        style={{
          gridTemplateColumns: `${sidebarWidth}px 1fr`,
          gridTemplateRows: `${TOPBAR_HEIGHT}px 1fr`,
        }}
      >
        <DashboardTopbar
          sidebarPinnedOpen={sidebarPinnedOpen}
          sidebarVisible={sidebarVisible}
          sidebarHidden={sidebarHidden}
          dashboardFeatures={dashboardFeatures}
          mode={mode}
          backendStatus={backendStatus}
          backendIndicator={backendIndicator}
          totalPlans={totalPlans}
          activeAgents={activeAgents}
          search={search}
          plans={plans}
          filteredPlans={filteredPlans}
          filters={{
            sortBy,
            onSortChange: setSortBy,
            dateBucket,
            onDateBucketChange: setDateBucket,
            agents,
            selectedAgents,
            onAgentsChange: setSelectedAgents,
            workspace: workspaceFilter,
            onWorkspaceChange: setWorkspaceFilter,
            workspaces,
            tags: allTags ?? undefined,
            selectedTags,
            onTagSelect: setSelectedTags,
            collections: allCollections ?? undefined,
            selectedCollection,
            onCollectionSelect: setSelectedCollection,
            onClearAll: clearFilters,
          }}
          selectedPlan={selectedPlan}
          height={TOPBAR_HEIGHT}
          onToggleSidebar={toggleSidebar}
          onSetSearch={setSearch}
          onSelectPlan={setSelectedPlan}
          onNewPlan={handleNewPlan}
          onUpload={handleUpload}
          onHistory={() => startViewTransition(() => setActivePanel('history'))}
          onNavigate={(path: string) =>
            startViewTransition(() => {
              setActivePanel(null);
              navigate(path);
            })
          }
          daemonDevices={daemonDevices}
          daemonAggregateStatus={daemonStatus}
          onShowPricing={() => setShowPricingModal(true)}
          splitPlanId={splitPlanId ?? undefined}
          onOpenInSplitView={openPlanInSplitView}
          onCloseSplit={splitPlanId ? closeSplitView : undefined}
          planState={planState}
          onToggleOutline={toggleOutline}
          onToggleChart={techChartEnabled ? toggleChart : undefined}
          onDeletePlan={ownsCloudPlans ? handleDeletePlan : undefined}
          onShowChangelog={() => startViewTransition(() => navigate('/changelog'))}
          onSwitchMode={canSwitchMode ? switchMode : undefined}
          sidebarWidth={expandedWidth}
          hasUnseenPlans={hasUnseenPlans}
          actions={
            <>
              <button
                type="button"
                onClick={toggleBrief}
                aria-label={`${briefOpen ? 'Close' : 'Open'} activity brief (${briefShortcutLabel})`}
                aria-pressed={briefOpen}
                title={`${briefOpen ? 'Close' : 'Open'} activity brief (${briefShortcutLabel})`}
                data-tour={TOUR_TARGET.activityBrief}
                className="agendex-topbar-button agendex-brief-trigger shrink-0 rounded-lg border border-border bg-transparent text-tertiary cursor-pointer flex items-center justify-center"
                data-active={briefOpen ? 'true' : undefined}
              >
                <MorningBriefIcon size={14} />
                <span>Brief</span>
                {briefHasUpdates && !briefOpen && (
                  <span className="agendex-brief-unread" aria-hidden="true" />
                )}
              </button>
              {canShowPlanSourcesAction && (
                <button
                  type="button"
                  onClick={() => setSourcesOpen(true)}
                  aria-label="Manage plan sources"
                  title="Manage plan sources"
                  data-tour={TOUR_TARGET.planSources}
                  className="agendex-topbar-button w-[30px] h-[30px] shrink-0 rounded-lg border border-border bg-transparent text-tertiary cursor-pointer flex items-center justify-center"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                  </svg>
                </button>
              )}
            </>
          }
        />

        {canManageLocalPlanSources && (
          <PlanSourcesDialog
            open={sourcesOpen}
            onClose={() => setSourcesOpen(false)}
            onSourcesChanged={handleSourcesChanged}
          />
        )}

        {canManageCloudPlanSources && (
          <CloudPlanSourcesDialog
            open={sourcesOpen}
            plans={plans}
            onClose={() => setSourcesOpen(false)}
            onDeletePlan={handleDeletePlan}
          />
        )}

        {sidebarHidden && (
          <div
            className="absolute left-0 z-40"
            onMouseEnter={peek.reveal}
            onMouseLeave={peek.scheduleClose}
            style={{
              top: `${TOPBAR_HEIGHT}px`,
              height: `calc(100% - ${TOPBAR_HEIGHT}px)`,
              width: `${SIDEBAR_HOVER_ZONE_WIDTH}px`,
            }}
            aria-hidden="true"
          />
        )}

        <DashboardSidebarView
          sidebarHidden={sidebarHidden}
          sidebarVisible={sidebarVisible}
          sidebarPeekOpen={sidebarPeekOpen}
          mode={mode}
          backendStatus={backendStatus}
          cloudSyncPaused={cloudSyncPaused}
          dashboardFeatures={dashboardFeatures}
          loading={loading || fileSearchLoading}
          error={error ?? fileSearchError}
          notice={fileSearchNotice}
          search={search}
          sortBy={sortBy}
          dateBucket={dateBucket}
          selectedAgents={selectedAgents}
          workspace={workspaceFilter}
          selectedTags={selectedTags}
          selectedCollection={selectedCollection}
          filteredPlans={filteredPlans}
          selectedPlan={selectedPlan}
          onRevealHover={peek.reveal}
          onScheduleClose={peek.scheduleClose}
          onClearFilters={clearFilters}
          onSelectPlan={(plan) => startViewTransition(() => setSelectedPlan(plan))}
          onNewPlan={handleNewPlan}
          onUpload={handleUpload}
          splitPlanId={splitPlanId ?? undefined}
          onOpenInSplitView={(plan: Plan) => startViewTransition(() => openPlanInSplitView(plan))}
          planState={planState}
          onRenamePlan={mode === 'cloud' && canAccessCloud ? handleRenamePlan : undefined}
          onDeletePlan={ownsCloudPlans ? handleDeletePlan : undefined}
          onMovePlan={collectionOrder ? handleMoveCollectionPlan : undefined}
          onRemoveCustomDir={canManageLocalPlanSources ? handleRemoveCustomDir : undefined}
          customPlanDirs={canManageLocalPlanSources ? customPlanDirs : undefined}
          width={expandedWidth}
          onResize={setExpandedWidth}
          receipts={receipts}
        />

        <PlanReadProvider mode={mode} userId={user?.id ? String(user.id) : undefined}>
          <DashboardMainView
            mode={mode}
            canAccessCloud={canAccessCloud}
            canManageShareLinks={ownsCloudPlans}
            isWorkspaceAccessLoading={isWorkspaceAccessLoading}
            backendStatus={backendStatus}
            cloudSyncPaused={cloudSyncPaused}
            briefOpen={briefOpen}
            briefSince={briefSince}
            briefUntil={briefUntil}
            briefMarkedRead={briefMarkedRead}
            briefLoading={loading}
            briefReceiptsLoading={!receiptsSettled}
            briefError={error}
            uploading={uploading}
            creating={creating}
            editing={editing}
            showHistory={showHistory}
            sharing={sharing}
            agents={agents}
            totalPlans={totalPlans}
            selectedPlan={selectedPlan}
            allPlans={plans}
            onSelectRelatedPlan={(plan) => startViewTransition(() => setSelectedPlan(plan))}
            onMarkBriefRead={markBriefRead}
            onRetryBrief={() => void refresh()}
            onClose={() => startViewTransition(() => setActivePanel(null))}
            onSaved={handleSaved}
            onCreated={(plan) => {
              startViewTransition(() => {
                setActivePanel(null);
                refresh();
                setSelectedPlan(plan);
              });
            }}
            onEdit={() => startViewTransition(() => setActivePanel('editing'))}
            onHistory={() => startViewTransition(() => setActivePanel('history'))}
            onShare={() => setActivePanel('sharing')}
            onCloseShare={() => setActivePanel(null)}
            onChartWideChange={techChartEnabled ? handleChartWideChange : undefined}
            onToggleChart={techChartEnabled ? toggleChart : undefined}
            onSearch={focusPlanSearchField}
            isSplitView={isSplitView}
            splitPlan={splitPlan}
            onCloseSplit={closeSplitView}
            comparePlan={comparePlan}
            compareBodiesLoading={compareBodiesLoading}
            compareBodiesMissing={compareBodiesMissing}
            onComparePlan={startCompare}
            onComparePlanPair={comparePlanPair}
            onCloseCompare={closeCompare}
            onSwapCompare={swapCompare}
            outlineHidden={outlineHidden}
            chartHidden={effectiveChartHidden}
            selectedPlanOutsideFilters={selectedPlanOutsideFilters}
            selectionFilterNoticeKey={selectionFilterNoticeKey}
            onShowSelectedInFilters={clearFilters}
            planViewMode={planViewMode}
            receipts={receipts}
            plansComplete={plansComplete}
          />
        </PlanReadProvider>

        {showPricingModal && <PricingModal onClose={() => setShowPricingModal(false)} />}
        <LocalIpDisclosureNotice
          enabled={mode === 'cloud' && canAccessCloud && !isWorkspaceAccessLoading}
        />
      </div>
    </FilePlanLookupContext.Provider>
  );
}

/**
 * Legacy auth-check route for old marketing links. The root landing page no
 * longer depends on this route before rendering.
 */
export function AuthCheckRoute() {
  const { isAuthenticated, isLoading, refreshSession } = useAuth();
  const authSettled = useAuthSessionSettled({ isAuthenticated, isLoading, refreshSession });
  const appUrl = getConfiguredAppUrl();
  const marketingUrl = getConfiguredMarketingUrl(appUrl);
  const returnTo = new URLSearchParams(window.location.search).get('returnTo');

  useEffect(() => {
    if (!authSettled) return;
    if (isAuthenticated) {
      window.location.replace(DASHBOARD_PATH);
    } else if (returnTo || marketingUrl) {
      try {
        const redirectTarget = returnTo ?? marketingUrl;
        const normalizedRedirectTarget = normalizeLocalDevUrl(redirectTarget ?? undefined);
        if (!normalizedRedirectTarget) {
          window.location.replace('/');
          return;
        }
        const dest = new URL(normalizedRedirectTarget);
        const trusted = new Set([getNormalizedOrigin(appUrl), getNormalizedOrigin(marketingUrl)]);
        if (!trusted.has(dest.origin)) {
          window.location.replace('/');
          return;
        }
        dest.searchParams.set('checked', '1');
        dest.searchParams.set('checkedAt', String(Date.now()));
        window.location.replace(dest.toString());
      } catch {
        window.location.replace('/');
      }
    }
  }, [authSettled, isAuthenticated, returnTo, marketingUrl, appUrl]);

  return <BootLoadingView />;
}

function DashboardView({
  autoMode,
  authPending,
}: {
  autoMode: DashboardMode;
  authPending: boolean;
}) {
  return useDashboard({ autoMode, authPending });
}

export function DashboardRoute() {
  const { isAuthenticated, isLoading, refreshSession } = useAuth();
  const convexAuth = useConvexAuth();
  const desktop = isDesktop();
  const hasCachedToken = hasToken();
  // A desktop cloud session only exists once login has stored a token (the
  // token and its Convex site URL are injected together). With no token there
  // is nothing to verify, so we must not block the gate on a session check.
  const desktopCloudToken = desktop ? getDesktopCloudToken() : null;
  const desktopHasCloudToken = Boolean(desktopCloudToken);
  const desktopAuthLoading =
    desktopHasCloudToken && (convexAuth.isLoading || convexAuth.isRefreshing);
  const routeAuthenticated = desktop
    ? desktopHasCloudToken && convexAuth.isAuthenticated
    : isAuthenticated;
  const routeLoading = desktop ? desktopAuthLoading : isLoading;
  useEffect(() => {
    if (routeAuthenticated) void preloadPlanViewer();
  }, [routeAuthenticated]);
  const avatars = useQuery(api.agentAvatars.listMyAgentAvatars, routeAuthenticated ? {} : 'skip');
  const { needsOnboarding, onboardingResolved } = useSubscription({
    enabled: !routeLoading && routeAuthenticated,
  });

  // Track whether we arrived with an OTT token (OAuth callback).
  // The ConvexBetterAuthProvider will process it, but the auto-fetch from
  // useSession resolves with null first — creating a transient unauth state.
  // Suppress redirects until the OTT flow has a chance to establish the session.
  const [processingOtt, setProcessingOtt] = useState(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('ott'),
  );
  useEffect(() => {
    if (processingOtt && routeAuthenticated) setProcessingOtt(false);
  }, [processingOtt, routeAuthenticated]);
  useEffect(() => {
    if (!processingOtt) return;
    const id = setTimeout(() => setProcessingOtt(false), 5_000);
    return () => clearTimeout(id);
  }, [processingOtt]);

  const authSettled = useAuthSessionSettled({
    isAuthenticated,
    isLoading,
    refreshSession,
    hold: processingOtt,
    skip: desktop || hasCachedToken,
  });

  const renderDashboard = (autoMode: DashboardMode, authPending = false) => (
    <AgentAvatarProvider avatars={avatars ?? {}}>
      <DashboardView autoMode={autoMode} authPending={authPending} />
    </AgentAvatarProvider>
  );

  if (routeAuthenticated && onboardingResolved && needsOnboarding)
    return <Redirect to="/welcome" />;

  // Desktop: the bundled local API always runs, so the dashboard opens in local
  // mode without an account. A stored cloud session switches it to cloud mode;
  // signing in from the account menu reloads the window into that state.
  if (desktop) {
    if (routeAuthenticated) {
      if (!onboardingResolved) return <BootLoadingView />;
      return renderDashboard('cloud');
    }
    // Only a stored token needs verifying; without one there is nothing to wait for.
    return renderDashboard('local', desktopHasCloudToken && (routeLoading || processingOtt));
  }

  if (hasCachedToken) {
    // The dashboard renders in local mode while the cloud session is still
    // resolving (initial fetch, OAuth `ott` callback); account-scoped state
    // such as the product tour must wait for that to settle.
    return renderDashboard(
      isAuthenticated && onboardingResolved ? 'cloud' : 'local',
      !isAuthenticated && (isLoading || processingOtt),
    );
  }

  if (isAuthenticated) {
    if (!onboardingResolved) return <BootLoadingView />;
    return renderDashboard('cloud');
  }

  if (isLoading || !authSettled || processingOtt) return <BootLoadingView />;

  return <Redirect to="/login" />;
}
