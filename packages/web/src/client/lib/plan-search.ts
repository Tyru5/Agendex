import type { Plan } from './api.ts';
import { parseFilePlanQuery } from './file-plan-query.ts';

/**
 * Filters plans by a search query across title, content, agent, workspace,
 * and file path.
 *
 * `contentMatchIds` covers plans whose `content` is not present client-side
 * (cloud mode ships list items without content): ids in the set count as
 * content matches, as determined by a server-side search. Local mode omits it
 * and keeps pure substring matching.
 */
export function filterPlans(
  plans: Plan[],
  query: string,
  contentMatchIds?: ReadonlySet<string>,
  fileMatchIds?: ReadonlySet<string>,
): Plan[] {
  if (fileMatchIds) {
    plans = plans.filter((plan) => fileMatchIds.has(plan.id));
    query = parseFilePlanQuery(query).text;
  }
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return plans;

  return plans.filter((plan) => {
    if (contentMatchIds?.has(plan.id)) return true;
    return (
      plan.title.toLowerCase().includes(normalizedQuery) ||
      plan.agent.toLowerCase().includes(normalizedQuery) ||
      plan.workspace?.toLowerCase().includes(normalizedQuery) ||
      plan.filePath.toLowerCase().includes(normalizedQuery) ||
      // Scan the full body only on a local metadata miss. Cloud IDs are authoritative.
      (!contentMatchIds && plan.content.toLowerCase().includes(normalizedQuery))
    );
  });
}
