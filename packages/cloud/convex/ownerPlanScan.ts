import { getDocumentSize } from 'convex/values';
import type { Doc } from './_generated/dataModel';
import type { QueryCtx } from './_generated/server';

/** Most plans one owner scan reads. */
export const OWNER_PLAN_SCAN_MAX_DOCS = 2_000;
/**
 * Approximate plan bytes one owner scan reads. Every plan doc carries its full
 * content, so a doc-count cap alone can blow Convex's 16 MiB per-transaction
 * read limit (2,000 plans of 10 KB already do). Sized from UTF-16 length, so
 * even all-multibyte content (up to ~3 bytes per unit) stays under the limit.
 */
export const OWNER_PLAN_SCAN_MAX_BYTES = 4 * 1024 * 1024;

/** Cheap size estimate of a stored plan, in UTF-16 code units of its JSON. */
export function approximatePlanBytes(plan: Doc<'plans'>): number {
  return JSON.stringify(plan).length;
}

/** Plans read per continuity key; one key maps to a handful of session rows. */
export const CONTINUITY_KEY_SCAN_MAX_PER_KEY = 50;

/** Bytes left for one function's plan reads; shared across its scans. */
export interface PlanReadBudget {
  remainingBytes: number;
}

export function createPlanReadBudget(maxBytes = OWNER_PLAN_SCAN_MAX_BYTES): PlanReadBudget {
  return { remainingBytes: maxBytes };
}

/** Charges an already-read plan against the budget. */
export function chargePlanRead(budget: PlanReadBudget, plan: Doc<'plans'>): void {
  budget.remainingBytes -= approximatePlanBytes(plan);
}

/**
 * The owner's plans stored under any of `keys` on `by_owner_plannotatorContinuityKey`,
 * newest first per key, charged to `budget`. Newest first so ended sessions
 * piling up under a key cannot hide the live one; the budget keeps rows that
 * each carry full content inside the per-transaction read limit.
 */
export async function takeNewestByContinuityKeys(
  ctx: Pick<QueryCtx, 'db'>,
  ownerId: string,
  keys: Iterable<string>,
  budget: PlanReadBudget,
  maxPerKey = CONTINUITY_KEY_SCAN_MAX_PER_KEY,
): Promise<Doc<'plans'>[]> {
  const plans: Doc<'plans'>[] = [];
  for (const key of keys) {
    if (budget.remainingBytes <= 0) break;
    let readForKey = 0;
    for await (const plan of ctx.db
      .query('plans')
      .withIndex('by_owner_plannotatorContinuityKey', (q) =>
        q.eq('ownerId', ownerId).eq('plannotatorContinuityKey', key),
      )
      .order('desc')) {
      plans.push(plan);
      chargePlanRead(budget, plan);
      readForKey++;
      if (readForKey >= maxPerKey || budget.remainingBytes <= 0) break;
    }
  }
  return plans;
}

/** Live rows read per continuity key; normally one, more only mid-handover. */
export const CONTINUITY_KEY_LIVE_MAX_PER_KEY = 10;

/**
 * Rows flagged `plannotatorLive` under any of `keys`, newest first, charged to
 * `budget`. The flag is a hint (callers re-check metadata); it lets the live
 * session be found however many ended sessions share its key.
 */
export async function takeLiveByContinuityKeys(
  ctx: Pick<QueryCtx, 'db'>,
  ownerId: string,
  keys: Iterable<string>,
  budget: PlanReadBudget,
): Promise<Doc<'plans'>[]> {
  const plans: Doc<'plans'>[] = [];
  for (const key of keys) {
    if (budget.remainingBytes <= 0) break;
    let readForKey = 0;
    for await (const plan of ctx.db
      .query('plans')
      .withIndex('by_owner_plannotatorContinuityKey_live', (q) =>
        q.eq('ownerId', ownerId).eq('plannotatorContinuityKey', key).eq('plannotatorLive', true),
      )
      .order('desc')) {
      plans.push(plan);
      chargePlanRead(budget, plan);
      readForKey++;
      if (readForKey >= CONTINUITY_KEY_LIVE_MAX_PER_KEY || budget.remainingBytes <= 0) break;
    }
  }
  return plans;
}

const LIVE_PROBE_MAX_DOCS = 10;
const LIVE_PROBE_MAX_BYTES = 64 * 1024;

// Only an exhausted probe with no new match can rule out the owner scan.
// Its own limit can overshoot by one document, without moving the original cutoff.
async function needsOwnerScan(
  ctx: Pick<QueryCtx, 'db'>,
  ownerId: string,
  couldAddMatch: (plan: Doc<'plans'>) => boolean,
): Promise<boolean> {
  let docs = 0;
  let bytes = 0;
  for await (const plan of ctx.db
    .query('plans')
    .withIndex('by_owner_and_plannotatorLiveness', (q) =>
      q.eq('ownerId', ownerId).eq('metadata.plannotator.liveness', 'live'),
    )
    .order('desc')) {
    docs++;
    bytes += getDocumentSize(plan);
    if (docs > LIVE_PROBE_MAX_DOCS || bytes >= LIVE_PROBE_MAX_BYTES || couldAddMatch(plan)) {
      return true;
    }
  }
  return false;
}

/** Only the original newest-first owner window can supply fallback matches. */
export async function takeOwnerPlansForLiveFallback(
  ctx: Pick<QueryCtx, 'db'>,
  ownerId: string,
  budget: PlanReadBudget,
  couldAddMatch: (plan: Doc<'plans'>) => boolean,
  maxDocs = OWNER_PLAN_SCAN_MAX_DOCS,
): Promise<Doc<'plans'>[]> {
  if (budget.remainingBytes <= 0 || !(await needsOwnerScan(ctx, ownerId, couldAddMatch))) return [];
  const plans: Doc<'plans'>[] = [];
  for await (const plan of ctx.db
    .query('plans')
    .withIndex('by_owner', (q) => q.eq('ownerId', ownerId))
    .order('desc')) {
    plans.push(plan);
    chargePlanRead(budget, plan);
    if (plans.length >= maxDocs || budget.remainingBytes <= 0) break;
  }
  return plans;
}
