/** One selected tag and the plans carrying it, as `getPlanTagMembershipsForTags` returns. */
export interface TagPlanMembership {
  readonly tagId: string;
  readonly planIds: readonly string[];
}

/** Plan id -> selected-tag memberships, the shape the plan-list tag filter consumes. */
export function planTagMembershipsById(
  memberships: readonly TagPlanMembership[] | undefined,
): Map<string, Array<{ _id: string }>> | undefined {
  if (!memberships) return undefined;
  const byPlan = new Map<string, Array<{ _id: string }>>();
  for (const { tagId, planIds } of memberships) {
    for (const planId of planIds) {
      const tags = byPlan.get(planId);
      if (tags) tags.push({ _id: tagId });
      else byPlan.set(planId, [{ _id: tagId }]);
    }
  }
  return byPlan;
}
