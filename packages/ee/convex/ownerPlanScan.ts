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

/**
 * The owner's newest plans, stopping at whichever of the doc or byte budget is
 * hit first. Convex streams query results one document at a time, so nothing
 * past the budget is read.
 */
export async function takeNewestOwnerPlansWithinBudget(
  ctx: Pick<QueryCtx, 'db'>,
  ownerId: string,
  { maxDocs = OWNER_PLAN_SCAN_MAX_DOCS, maxBytes = OWNER_PLAN_SCAN_MAX_BYTES } = {},
): Promise<Doc<'plans'>[]> {
  const plans: Doc<'plans'>[] = [];
  let bytes = 0;
  for await (const plan of ctx.db
    .query('plans')
    .withIndex('by_owner', (q) => q.eq('ownerId', ownerId))
    .order('desc')) {
    plans.push(plan);
    bytes += approximatePlanBytes(plan);
    if (plans.length >= maxDocs || bytes >= maxBytes) break;
  }
  return plans;
}
