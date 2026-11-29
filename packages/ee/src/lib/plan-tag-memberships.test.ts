import { expect, test } from 'bun:test';
import { planTagMembershipsById } from './plan-tag-memberships';

test('tag memberships become a plan-id lookup for the plan-list filter', () => {
  expect(planTagMembershipsById(undefined)).toBeUndefined();
  const byPlan = planTagMembershipsById([
    { tagId: 'red', planIds: ['a', 'b'] },
    { tagId: 'blue', planIds: ['b'] },
  ]);
  expect(byPlan?.get('a')).toEqual([{ _id: 'red' }]);
  expect(byPlan?.get('b')).toEqual([{ _id: 'red' }, { _id: 'blue' }]);
  expect(byPlan?.has('c')).toBe(false);
});
