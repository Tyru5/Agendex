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
