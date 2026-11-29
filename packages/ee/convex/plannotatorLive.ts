/**
 * Value for `plans.plannotatorLive`: `true` for a live, write-back-capable
 * Plannotator session, otherwise `undefined` (which clears the field on patch).
 * Every write of plan metadata stores it, so live sessions can be found
 * through `by_owner_plannotatorContinuityKey_live` without reading ended ones.
 * It is a hint: readers still check the metadata itself.
 */
export function plannotatorLiveHint(metadata: unknown): true | undefined {
  if (typeof metadata !== 'object' || metadata === null) return undefined;
  const plannotator = (metadata as { plannotator?: unknown }).plannotator;
  if (typeof plannotator !== 'object' || plannotator === null) return undefined;
  const session = plannotator as Record<string, unknown>;
  return session.kind === 'live-session' &&
    session.writebackCapable === true &&
    session.liveness === 'live'
    ? true
    : undefined;
}

function plannotatorSession(metadata: unknown): Record<string, unknown> | undefined {
  if (typeof metadata !== 'object' || metadata === null) return undefined;
  const plannotator = (metadata as { plannotator?: unknown }).plannotator;
  return typeof plannotator === 'object' && plannotator !== null
    ? (plannotator as Record<string, unknown>)
    : undefined;
}

// All continuity keys this session could be indexed under, in descending
// specificity. The first entry is the canonical key written to the
// `plannotatorContinuityKey` column; the rest are legacy fallbacks the same
// logical session may have been indexed under before more specific identifiers
// (e.g. a stable `sourcePlanPath`) existed. Superseding must consider every
// candidate so a legacy `path:` row is still ended when its replacement now
// derives a `source:` key.
export function plannotatorContinuityKeys(metadata: unknown, filePath?: string): string[] {
  const plannotator = plannotatorSession(metadata);
  if (plannotator?.kind !== 'live-session') return [];

  const keys: string[] = [];

  const sourcePlanPath =
    typeof plannotator.sourcePlanPath === 'string' ? plannotator.sourcePlanPath.trim() : '';
  if (sourcePlanPath) keys.push(`source:${sourcePlanPath}`);

  const reviewId = typeof plannotator.reviewId === 'string' ? plannotator.reviewId.trim() : '';
  if (reviewId) keys.push(`review:${reviewId}`);

  const project = typeof plannotator.project === 'string' ? plannotator.project.trim() : '';
  const label = typeof plannotator.label === 'string' ? plannotator.label.trim() : '';
  const mode = typeof plannotator.mode === 'string' ? plannotator.mode.trim() : '';
  if (project && label) keys.push(`project:${project}:label:${label}:mode:${mode}`);

  const path = filePath?.trim();
  if (path) keys.push(`path:${path}`);

  // Legacy fallback: before a stable `sourcePlanPath` existed, a live session
  // was keyed by its session JSON path. Older cloud rows for the same logical
  // session are indexed under `path:<sessionPath>`, so include it as a candidate
  // (never as the canonical key, which stays first) to supersede them.
  const sessionPath =
    typeof plannotator.sessionPath === 'string' ? plannotator.sessionPath.trim() : '';
  if (sessionPath) keys.push(`path:${sessionPath}`);

  return keys;
}

/**
 * The canonical key stored in `plans.plannotatorContinuityKey` (the index the
 * live hint is looked up through). Every writer of plan metadata stores it
 * together with `plannotatorLiveHint`.
 */
export function plannotatorContinuityKey(metadata: unknown, filePath?: string): string | undefined {
  return plannotatorContinuityKeys(metadata, filePath)[0];
}

/**
 * Index fields to store with plan metadata outside daemon sync (UI publish,
 * version restore): the continuity key (left unchanged when none derives,
 * as sync does) and the live hint (cleared on patch, omitted on insert).
 */
export function plannotatorIndexFields(
  metadata: unknown,
  filePath: string | undefined,
  { insert = false } = {},
): { plannotatorContinuityKey?: string; plannotatorLive?: true } {
  const key = plannotatorContinuityKey(metadata, filePath);
  const live = plannotatorLiveHint(metadata);
  return {
    ...(key ? { plannotatorContinuityKey: key } : {}),
    ...(insert ? (live ? { plannotatorLive: live } : {}) : { plannotatorLive: live }),
  };
}
