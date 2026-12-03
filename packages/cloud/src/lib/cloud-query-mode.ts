export type CloudQueryMode = 'cloud' | 'local';

export function canUseCloudPlanMetadata(mode: CloudQueryMode, isPro: boolean): boolean {
  return mode === 'cloud' && isPro;
}

/**
 * Dashboard features that run on the user's machine (tech chart, unseen tracking, pins,
 * folders, split view, plan authoring). Local mode always has them; cloud mode has them
 * while the account is active, which is always unless the deployment sets BILLING_ENABLED.
 */
export function canUseDashboardFeatures(mode: CloudQueryMode, isPro: boolean): boolean {
  return mode === 'local' || isPro;
}

export function canManageCustomPlanSources(
  mode: CloudQueryMode,
  isPro: boolean,
  canSwitchMode: boolean,
): boolean {
  return mode === 'local' || (canSwitchMode && canUseCloudPlanMetadata(mode, isPro));
}

export function shouldQueryCloudPlanTags({
  mode,
  isPro,
  selectedTagCount,
  planCount,
}: {
  readonly mode: CloudQueryMode;
  readonly isPro: boolean;
  readonly selectedTagCount: number;
  readonly planCount: number;
}): boolean {
  return canUseCloudPlanMetadata(mode, isPro) && selectedTagCount > 0 && planCount > 0;
}

/** Personal tags/collections require the caller's own subscription, unlike team review reads. */
export function canUsePersonalCloudMetadata(
  mode: CloudQueryMode,
  isPro: boolean,
  role: 'owner' | 'member' | 'none',
): boolean {
  return canUseCloudPlanMetadata(mode, isPro) && role === 'owner';
}

/**
 * Whether the cloud plan list shows the caller's own plans, so cleanup (delete,
 * revoke share links, delete comments) applies even after Pro lapses. Mirrors
 * `resolvePublishedPlansOwnerId`: only a member of a workspace whose owner is
 * active sees someone else's plans; a member of a lapsed workspace, like
 * everyone else, sees their own.
 */
export function listsOwnCloudPlans({
  mode,
  isLoading,
  role,
  canAccessCloud,
}: {
  readonly mode: CloudQueryMode;
  readonly isLoading: boolean;
  readonly role: 'owner' | 'member' | 'none';
  readonly canAccessCloud: boolean;
}): boolean {
  return mode === 'cloud' && !isLoading && !(role === 'member' && canAccessCloud);
}
