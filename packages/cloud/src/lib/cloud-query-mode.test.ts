import { canUsePersonalCloudMetadata } from './cloud-query-mode';
import { expect, test } from 'bun:test';
import {
  canManageCustomPlanSources,
  canUseDashboardFeatures,
  canUseCloudPlanMetadata,
  listsOwnCloudPlans,
  shouldQueryCloudPlanTags,
} from './cloud-query-mode.ts';

test('Given local mode with tags selected and cloud access When checking cloud tag query eligibility Then it is skipped', () => {
  expect(
    shouldQueryCloudPlanTags({
      mode: 'local',
      canAccessCloud: true,
      selectedTagCount: 1,
      planCount: 1,
    }),
  ).toBe(false);
});

test('Given cloud mode with tags selected and cloud access When checking cloud tag query eligibility Then it runs', () => {
  expect(
    shouldQueryCloudPlanTags({
      mode: 'cloud',
      canAccessCloud: true,
      selectedTagCount: 1,
      planCount: 1,
    }),
  ).toBe(true);
});

test('Given local mode with cloud access When checking cloud metadata eligibility Then cloud-only UI is disabled', () => {
  expect(canUseCloudPlanMetadata('local', true)).toBe(false);
  expect(canUseCloudPlanMetadata('cloud', true)).toBe(true);
});

test('Given dashboard features When checking availability Then local mode always has them and cloud needs an active account', () => {
  expect(canUseDashboardFeatures('local', false)).toBe(true);
  expect(canUseDashboardFeatures('local', true)).toBe(true);
  expect(canUseDashboardFeatures('cloud', false)).toBe(false);
  expect(canUseDashboardFeatures('cloud', true)).toBe(true);
});

test('Given local mode When checking custom source management eligibility Then it is available', () => {
  expect(canManageCustomPlanSources('local', false, false)).toBe(true);
});

test('Given desktop cloud mode with access When checking custom source management eligibility Then it is available', () => {
  expect(canManageCustomPlanSources('cloud', true, true)).toBe(true);
});

test('Given hosted cloud mode with access When checking custom source management eligibility Then it is hidden', () => {
  expect(canManageCustomPlanSources('cloud', true, false)).toBe(false);
});

test('Given desktop cloud mode without access When checking custom source management eligibility Then it is hidden', () => {
  expect(canManageCustomPlanSources('cloud', false, true)).toBe(false);
});

test('invited reviewers skip subscriber-only metadata queries without losing workspace cloud access', () => {
  expect(canUseCloudPlanMetadata('cloud', true)).toBe(true);
  expect(canUsePersonalCloudMetadata('cloud', true, 'member')).toBe(false);
  expect(canUsePersonalCloudMetadata('cloud', true, 'owner')).toBe(true);
  expect(canUsePersonalCloudMetadata('cloud', false, 'owner')).toBe(false);
  expect(canUsePersonalCloudMetadata('local', true, 'owner')).toBe(false);
});

test('cleanup ownership follows whose plans are listed, including lapsed workspace members', () => {
  const owns = (role: 'owner' | 'member' | 'none', canAccessCloud: boolean) =>
    listsOwnCloudPlans({ mode: 'cloud', isLoading: false, role, canAccessCloud });
  expect(owns('owner', true)).toBe(true);
  // Lapsed owner, never-subscribed user, and a member whose workspace also lapsed see their own plans.
  expect(owns('none', false)).toBe(true);
  expect(owns('member', false)).toBe(true);
  // A member of an active workspace reads the owner's plans and cannot clean them up.
  expect(owns('member', true)).toBe(false);
  expect(
    listsOwnCloudPlans({ mode: 'local', isLoading: false, role: 'none', canAccessCloud: false }),
  ).toBe(false);
  expect(
    listsOwnCloudPlans({ mode: 'cloud', isLoading: true, role: 'none', canAccessCloud: false }),
  ).toBe(false);
});
