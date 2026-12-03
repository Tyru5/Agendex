import { expect, test } from 'bun:test';
import type { PlanReceipt } from '@agendex/shared/receipts';
import { renderToStaticMarkup } from 'react-dom/server';
import { PlanReceiptSection } from './PlanReceiptSection.tsx';

const receipt: PlanReceipt = {
  planId: 'p',
  status: 'in-progress',
  confidence: 'medium',
  reasons: [],
  defaultBranch: 'main',
  window: { start: '2026-01-01T00:00:00.000Z', end: '2026-01-03T00:00:00.000Z' },
  files: {
    changed: ['src/store.ts'],
    untouched: ['src/client.ts'],
    missing: ['src/legacy.ts'],
    ambiguous: [],
    unplanned: [],
    uncommitted: [],
  },
  commits: [],
  omittedCommitCount: 0,
  drift: {
    defaultBranchCommits: 2,
    changedFiles: ['src/client.ts'],
    removedFiles: ['src/legacy.ts'],
    commits: [
      {
        sha: 'abc1234def',
        subject: 'Rewrite the client',
        authorName: 'Dev',
        committedAt: '2026-01-20T00:00:00.000Z',
        files: ['src/client.ts', 'src/legacy.ts'],
        onDefaultBranch: true,
      },
    ],
    omittedCommitCount: 0,
  },
  computedAt: '2026-02-01T00:00:00.000Z',
};

test('the collapsed receipt flags drift only for plans that have not landed', () => {
  expect(renderToStaticMarkup(<PlanReceiptSection receipt={receipt} />)).toContain(
    '1 file changed since · 1 removed',
  );
  expect(
    renderToStaticMarkup(<PlanReceiptSection receipt={{ ...receipt, status: 'landed' }} />),
  ).not.toContain('changed since');
});
