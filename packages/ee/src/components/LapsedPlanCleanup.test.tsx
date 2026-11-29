import { expect, mock, test } from 'bun:test';
import type { Plan } from '@agendex/web';
import { renderToStaticMarkup } from 'react-dom/server';

// CommentThread pulls in Convex hooks and the Vite-only web bundle; the card
// only mounts it after "Show comments" is pressed.
mock.module('./CommentThread.tsx', () => ({ CommentThread: () => null }));
const { LapsedPlanCleanup } = await import('./LapsedPlanCleanup.tsx');

const plan = {
  id: 'plan-1',
  agent: 'claude',
  title: 'Auth rollout',
  content: '',
  filePath: '',
  format: 'markdown',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  metadata: {},
} satisfies Plan;

test('a lapsed owner gets share-link and comment cleanup controls for the selected plan', () => {
  const html = renderToStaticMarkup(
    <LapsedPlanCleanup plan={plan} onManageShareLinks={() => {}} />,
  );
  expect(html).toContain('Auth rollout');
  expect(html).toContain('Manage share links');
  expect(html).toContain('Show comments');
  expect(html).toContain('share links are paused');
});
