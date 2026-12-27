import type { PlanReceiptSummary } from '@agendex/shared/receipts';
import { expect, test } from 'bun:test';
import { sameReceiptSummaries } from './usePlanReceipts.ts';

const summary: PlanReceiptSummary = {
  planId: 'a',
  status: 'landed',
  confidence: 'high',
  changedFiles: 1,
  mentionedFiles: 2,
  commits: 3,
  landedAt: '2026-01-01T00:00:00Z',
};

test('receipt polls ignore object identity and key order, but not local plan ids', () => {
  const b = { ...summary, planId: 'b' };
  const { commits, ...rest } = summary;
  const previous = { a: summary, b };
  expect(sameReceiptSummaries({}, {})).toBe(true);
  expect(sameReceiptSummaries(previous, { b: { ...b }, a: { commits, ...rest } })).toBe(true);
  expect(sameReceiptSummaries(previous, { a: summary })).toBe(false);
  expect(sameReceiptSummaries(previous, { a: summary, c: b })).toBe(false);
});

test('receipt polls detect changes to counts, status and optional fields', () => {
  const { landedAt, ...withoutLanding } = summary;
  for (const next of [
    { ...summary, commits: 4 },
    { ...summary, status: 'in-progress' },
    { ...summary, confidence: 'medium' },
    withoutLanding,
    { ...withoutLanding, lastActivityAt: landedAt },
    { ...summary, lastActivityAt: landedAt },
  ] satisfies PlanReceiptSummary[]) {
    expect(sameReceiptSummaries({ a: summary }, { a: next })).toBe(false);
  }
});
