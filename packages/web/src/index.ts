export { AgentFilter } from './client/components/AgentFilter.tsx';
export { AgendexLogo } from './client/components/AgendexLogo.tsx';
export { useFilePlanSearch } from './client/hooks/useFilePlanSearch.ts';

export {
  AgentAvatarProvider,
  useAgentAvatarMap,
  useAgentAvatarUrl,
} from './client/components/AgentAvatarContext.tsx';
export { AgentIcon } from './client/components/AgentIcon.tsx';
export { AgentSelect } from './client/components/AgentSelect.tsx';
export type { ChangelogPageProps } from './client/components/ChangelogPage.tsx';
export { ChangelogPage } from './client/components/ChangelogPage.tsx';
export type { DocsPageProps } from './client/components/DocsPage.tsx';
export { DocsPage } from './client/components/DocsPage.tsx';
export type { DownloadPageProps } from './client/components/DownloadPage.tsx';
export { DownloadPage } from './client/components/DownloadPage.tsx';
export type { ToolsUsedPageProps } from './client/components/ToolsUsedPage.tsx';
export { ToolsUsedPage } from './client/components/ToolsUsedPage.tsx';
export { EmptyStateView } from './client/components/EmptyStateView.tsx';
export type { EmptyStateViewProps, PlanViewMode } from './client/components/EmptyStateView.tsx';
export type { ShortcutHint } from './client/lib/shortcuts.ts';
export { APP_SHORTCUTS, getAppShortcuts, shortcutDisplayKeys } from './client/lib/shortcuts.ts';
export { formatCompactCount, formatViewCount } from './client/lib/view-count.ts';
export { ExitFullscreenIcon, FullscreenIcon } from './client/components/FullscreenIcons.tsx';
export type { LandingPageProps } from './client/components/LandingPage.tsx';
export { LandingPage } from './client/components/LandingPage.tsx';
export type { LegalPageKind, LegalPageProps } from './client/components/LegalPage.tsx';
export {
  LegalPage,
  PrivacyPolicyPage,
  TermsOfServicePage,
} from './client/components/LegalPage.tsx';
export { default as dinoShadow } from './client/components/landing/dino-shadow.png';
export { default as dinoVitaIdleStrip } from './client/components/landing/dino-vita-idle-strip.png';
export { useLandingContext } from './client/components/landing/LandingContext.tsx';
export { MarkdownCodeBlock } from './client/components/MarkdownCodeBlock.tsx';
export { MorningBrief, MorningBriefIcon } from './client/components/MorningBrief.tsx';
export type { MorningBriefProps } from './client/components/MorningBrief.tsx';
export {
  planMarkdownComponents,
  planMarkdownRehypePlugins,
  planMarkdownRemarkPlugins,
} from './client/components/markdownRenderConfig.ts';
export { GitHubIcon, GoogleIcon } from './client/components/OAuthIcons.tsx';
export { OfflineView } from './client/components/OfflineView.tsx';
export { PlanCreator } from './client/components/PlanCreator.tsx';
export { PlanEditor } from './client/components/PlanEditor.tsx';
export { FolderTree, MoveToFolderMenu } from './client/components/FolderTree.tsx';
export { PlanList } from './client/components/PlanList.tsx';
export { PlanFilterMismatchBanner } from './client/components/PlanFilterMismatchBanner.tsx';
export type {
  PlanGitChip,
  PlanGitChipKind,
  PlanGitSectionProps,
} from './client/components/PlanGitSection.tsx';
export { PlanGitSection } from './client/components/PlanGitSection.tsx';
export { PlanOutline } from './client/components/PlanOutline.tsx';
export type {
  PlanPathContextValue,
  PlanPathOpenResult,
  PlanPathValidationStatus,
} from './client/components/PlanPathContext.tsx';
export { PlanPathContext, usePlanPathContext } from './client/components/PlanPathContext.tsx';
export {
  PLAN_PATH_COPY_EVENT,
  PLAN_PATH_OPEN_EVENT,
  PlanPathCode,
} from './client/components/PlanPathLink.tsx';
export { PlanSourcesDialog } from './client/components/PlanSourcesDialog.tsx';
export {
  FOCUS_PLAN_SEARCH_EVENT,
  focusPlanSearchField,
  PlanSearchField,
} from './client/components/PlanSearchField.tsx';
export { PlanUploader } from './client/components/PlanUploader.tsx';
export type { PlanAnnotationCreateDraft } from './client/components/PlanViewer.tsx';
export type { CrossAgentOptions } from './client/lib/cross-agent-plans.ts';
export { planLinkWorkReferences } from './client/lib/cross-agent-plans.ts';
export { PlanActionButton, PlanViewer } from './client/components/PlanViewer.tsx';
export { LazyPlanViewer, preloadPlanViewer } from './client/components/LazyPlanViewer.tsx';
export type { PlanCompareViewProps } from './client/components/PlanCompareView.tsx';
export { PlanCompareView } from './client/components/PlanCompareView.tsx';
export type { PlanComparePickerProps } from './client/components/PlanComparePicker.tsx';
export { PlanComparePicker } from './client/components/PlanComparePicker.tsx';
export type { PlanDiffBodyProps, PlanDiffLayout } from './client/components/PlanDiffBody.tsx';
export { PlanDiffBody } from './client/components/PlanDiffBody.tsx';
export type { DiffBlock, PlanDiff, PlanDiffStats } from './client/lib/plan-diff.ts';
export { buildDiffSections, diffPlanContent } from './client/lib/plan-diff.ts';
export { SearchBar } from './client/components/SearchBar.tsx';
export { Sidebar } from './client/components/Sidebar.tsx';
export type { SidebarFiltersProps } from './client/components/SidebarFilters.tsx';
export { SidebarFilters } from './client/components/SidebarFilters.tsx';
export { SidebarResizeHandle } from './client/components/SidebarResizeHandle.tsx';
export { Skeleton, SkeletonBlock, SkeletonLine } from './client/components/Skeleton.tsx';
export { TechDependencyChart } from './client/components/TechDependencyChart.tsx';
export type {
  ResolvedTheme,
  ThemeContextValue,
  ThemeDefinition,
  ThemeId,
  ThemePreference,
} from './client/components/ThemeProvider.tsx';
export { ThemeContext, ThemeProvider } from './client/components/ThemeProvider.tsx';
export { ThemeGallery, ThemePickerList, ThemeSwatch } from './client/components/ThemePicker.tsx';
export { ThemeToggle } from './client/components/ThemeToggle.tsx';
export type { ThemeSwatches } from './client/lib/themes.ts';
export {
  DARK_THEMES,
  getThemeDefinition,
  isThemeId,
  isThemePreference,
  LIGHT_THEMES,
  matchesThemeSearch,
  normalizeThemeSearchText,
  resolveThemeAppearance,
  resolveThemeId,
  THEME_STORAGE_KEY,
  THEMES,
} from './client/lib/themes.ts';
export { Topbar } from './client/components/Topbar.tsx';
export { WipMarquee } from './client/components/WipMarquee.tsx';

export type { BackendStatus } from './client/hooks/useBackendStatus.ts';
export { useBackendStatus } from './client/hooks/useBackendStatus.ts';
export { useCustomPlanSources } from './client/hooks/useCustomPlanSources.ts';
export { useFullscreen } from './client/hooks/useFullscreen.ts';
export { usePinnedPlans } from './client/hooks/usePinnedPlans.ts';
export { usePlanState } from './client/hooks/usePlanState.ts';
export { usePlanFolders } from './client/hooks/usePlanFolders.ts';
export { useAgentStats, useAgents, usePlans } from './client/hooks/usePlans.ts';
export type {
  PlanReceiptState,
  PlanReceiptSummariesState,
} from './client/hooks/usePlanReceipts.ts';
export { usePlanReceipt, usePlanReceiptSummaries } from './client/hooks/usePlanReceipts.ts';
export { useScrollSpy } from './client/hooks/useScrollSpy.ts';
export { seedSeen, useSeenPlans } from './client/hooks/useSeenPlans.ts';
export {
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  useSidebarWidth,
} from './client/hooks/useSidebarWidth.ts';
export { useSocketEvent } from './client/hooks/useSocket.ts';
export { useTheme } from './client/hooks/useTheme.ts';
export { usePlanPathNavigation } from './client/hooks/usePlanPathNavigation.ts';
export {
  getPreferredOpenInApp,
  setPreferredOpenInApp,
  useValidatedPlanPaths,
} from './client/hooks/useValidatedPlanPaths.ts';
export type { ProductTourState, ProductTourStep, TourTarget } from './client/tour/productTour.ts';
export {
  isProductTourPending,
  PRODUCT_TOUR_VERSION,
  startProductTour,
  TOUR_TARGET,
  tourTargetSelector,
} from './client/tour/productTour.ts';
export { useLocalProductTourState } from './client/tour/useLocalProductTourState.ts';
export type { UseProductTourOptions } from './client/tour/useProductTour.ts';
export { useProductTour } from './client/tour/useProductTour.ts';

export {
  AGENT_IDS,
  getAgentColor,
  getAgentGlyph,
  getAgentIcon,
  getAgentLabel,
} from './client/lib/agent-colors.ts';
export type {
  PlanAnnotationKind,
  PlanAnnotationRecord,
  PlanAnnotationStatus,
  PlanTextAnchor,
} from './client/lib/annotations.ts';
export { createPlanTextAnchor } from './client/lib/annotations.ts';
export type {
  AgentStats,
  OpenInAppInfo,
  PathExistsApiResult,
  Plan,
  PlanAnnotationApiRecord,
  PlansResponse,
} from './client/lib/api.ts';
export { api, clearToken, hasToken, prefetchDashboardData, setToken } from './client/lib/api.ts';
export { SIDEBAR_EXPANDED_WIDTH } from './client/lib/constants.ts';
export type { FolderState, PlanFolder, PlanFolderStore } from './client/lib/plan-folders.ts';
export { MAX_FOLDERS } from './client/lib/plan-folders.ts';
export type {
  PlanDateBucket,
  PlanFilterChip,
  PlanFilterChipKind,
  PlanFilterChipLabels,
  PlanFilterState,
  PlanSortBy,
  PlanTagMembership,
} from './client/lib/plan-filters.ts';
export {
  applyPlanFilters,
  collectionMoveIndex,
  deriveFilterChips,
  normalizeFilterValues,
  sortForCollectionFilter,
  sortPlansByIdOrder,
  workspacesFromPlans,
} from './client/lib/plan-filters.ts';
export type { OutlineEntry } from './client/lib/extract-headings.ts';
export { buildPlanOutline } from './client/lib/extract-headings.ts';
export { looksLikeMarkdown, normalizePlanMarkdown } from './client/lib/plan-markdown.ts';
export type {
  BriefClosedLoop,
  BriefPlanActivity,
  BriefReceipts,
  BriefWorkspaceRelay,
  MorningBriefSnapshot,
} from './client/lib/morning-brief.ts';
export {
  buildMorningBrief,
  hasMorningBriefUpdates,
  MORNING_BRIEF_DEFAULT_LOOKBACK_MS,
  MORNING_BRIEF_MAX_LOOKBACK_MS,
  resolveMorningBriefSince,
} from './client/lib/morning-brief.ts';
export { filterPlans } from './client/lib/plan-search.ts';
export type {
  LineageConfidence,
  LineageRelation,
  PlanLineage,
  RelatedPlanEntry,
} from './client/lib/plan-lineage.ts';
export {
  extractLineageKeys,
  getRelatedPlans,
  plansWithSessionSiblings,
} from './client/lib/plan-lineage.ts';
export type { PlanState, PlanStatePlan } from './client/lib/plan-state.ts';
export { sanitizeSchema } from './client/lib/sanitize-schema.ts';
export type { PlanSyncOrigin } from './client/lib/sync-origin.ts';
export { extractSyncOrigin, formatSyncOriginLabel } from './client/lib/sync-origin.ts';
export type { DetectedTech, TechCategory } from './client/lib/tech-extract.ts';
export { extractTechnologies } from './client/lib/tech-extract.ts';
export type { TechEdge, TechGraph, TechNode, TechNodeData } from './client/lib/tech-graph.ts';
export { buildAdjacencyMap, buildTechGraph, CATEGORY_COLORS } from './client/lib/tech-graph.ts';
export { startViewTransition } from './client/lib/view-transition.ts';
export type { PreloadableComponent } from './client/lib/lazy-with-preload.ts';
export { lazyWithPreload, preloadComponents, whenIdle } from './client/lib/lazy-with-preload.ts';

export {
  usePlanSessionCost,
  type PlanSessionCostState,
} from './client/hooks/usePlanSessionCost.ts';
export {
  FilePlanLookupContext,
  localFilePlanCounts,
  type FilePlanLookup,
} from './client/components/FilePlanLookupContext.tsx';
export { filePlanSearchQuery, parseFilePlanQuery } from './client/lib/file-plan-query.ts';
export { HiddenPlansRecoveryButton } from './client/components/HiddenPlansRecoveryButton.tsx';
export { PlanReadContext, localPlanReadSource } from './client/lib/plan-read-context.tsx';
export type { PlanReadSource } from './client/lib/plan-read-context.tsx';
export { ApprovalQueue } from './client/components/ApprovalQueue.tsx';
