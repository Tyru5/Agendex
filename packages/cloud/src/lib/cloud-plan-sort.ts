import type { Plan, PlanSortBy } from '@agendex/web';

function newestFirst(a: string, b: string): number {
  // useCloudPlans emits UTC ISO strings. Only four-digit years sort chronologically as text.
  if (a.length !== 24 || b.length !== 24) return Date.parse(b) - Date.parse(a);
  if (a === b) return 0;
  return a > b ? -1 : 1;
}

export function sortCloudPlans(plans: readonly Plan[], sortBy: PlanSortBy): Plan[] {
  if (sortBy === 'title') return plans.toSorted((a, b) => a.title.localeCompare(b.title));
  if (sortBy === 'createdAt')
    return plans.toSorted((a, b) => newestFirst(a.createdAt, b.createdAt));
  // Also the default while a collection's saved order loads.
  return plans.toSorted((a, b) => newestFirst(a.updatedAt, b.updatedAt));
}
