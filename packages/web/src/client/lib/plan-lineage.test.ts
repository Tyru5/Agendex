import { expect, test } from 'bun:test';
import type { Plan } from './api.ts';
import { extractLineageKeys, getRelatedPlans, plansWithSessionSiblings } from './plan-lineage.ts';

function makePlan(overrides: Partial<Plan> & { id: string }): Plan {
  return {
    agent: 'cursor',
    title: overrides.title ?? overrides.id,
    content: '',
    filePath: `/tmp/${overrides.id}.md`,
    format: 'md',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    metadata: {},
    ...overrides,
  };
}

test('extractLineageKeys reads sessionId parentThreadId and branch', () => {
  const plan = makePlan({
    id: 'a',
    metadata: { sessionId: ' sess-1 ', parentThreadId: 'parent-1', branch: 'feat/x' },
  });
  expect(extractLineageKeys(plan)).toEqual({
    sessionId: 'sess-1',
    parentThreadId: 'parent-1',
    branch: 'feat/x',
  });
});

test('getRelatedPlans groups same-session peers chronologically and marks self', () => {
  const plans = [
    makePlan({
      id: 'early',
      title: 'First',
      createdAt: '2026-03-01T10:00:00.000Z',
      metadata: { sessionId: 's1' },
    }),
    makePlan({
      id: 'mid',
      title: 'Current',
      createdAt: '2026-03-01T11:00:00.000Z',
      metadata: { sessionId: 's1' },
    }),
    makePlan({
      id: 'late',
      title: 'Later',
      createdAt: '2026-03-01T12:00:00.000Z',
      metadata: { sessionId: 's1' },
    }),
    makePlan({
      id: 'other',
      title: 'Other session',
      metadata: { sessionId: 's2' },
    }),
  ];

  const current = plans[1];
  expect(current).toBeDefined();
  if (!current) throw new Error('expected current plan');
  const lineage = getRelatedPlans(current, plans);
  expect(lineage.hasRelated).toBe(true);
  expect(lineage.peers.map((e) => e.plan.id)).toEqual(['early', 'late']);
  expect(lineage.items.map((e) => e.plan.id)).toEqual(['early', 'mid', 'late']);
  expect(lineage.items.map((e) => e.relation)).toEqual(['peer', 'self', 'peer']);
  expect(lineage.items.every((e) => e.confidence === 'session')).toBe(true);
});

test('getRelatedPlans links parent and children via parentThreadId', () => {
  const parent = makePlan({
    id: 'parent',
    agent: 'codex-cli',
    createdAt: '2026-03-01T09:00:00.000Z',
    metadata: { sessionId: 'parent-thread' },
  });
  const child = makePlan({
    id: 'child',
    agent: 'codex-cli',
    createdAt: '2026-03-01T10:00:00.000Z',
    metadata: { sessionId: 'child-thread', parentThreadId: 'parent-thread' },
  });
  const sibling = makePlan({
    id: 'sibling',
    agent: 'codex-cli',
    createdAt: '2026-03-01T11:00:00.000Z',
    metadata: { sessionId: 'child-thread', parentThreadId: 'parent-thread' },
  });

  const fromChild = getRelatedPlans(child, [parent, child, sibling]);
  expect(fromChild.parent?.plan.id).toBe('parent');
  expect(fromChild.parent?.confidence).toBe('thread');
  expect(fromChild.peers.map((e) => e.plan.id)).toEqual(['sibling']);

  const fromParent = getRelatedPlans(parent, [parent, child, sibling]);
  expect(fromParent.children.map((e) => e.plan.id).sort()).toEqual(['child', 'sibling']);
  expect(fromParent.children.every((e) => e.confidence === 'thread')).toBe(true);
});

test('getRelatedPlans falls back to workspace agent day or branch when session missing', () => {
  const current = makePlan({
    id: 'a',
    agent: 'grok',
    workspace: '/repo',
    createdAt: '2026-04-02T08:00:00.000Z',
    updatedAt: '2026-04-02T09:00:00.000Z',
    metadata: { branch: 'main' },
  });
  const sameDay = makePlan({
    id: 'b',
    agent: 'grok',
    workspace: '/repo',
    createdAt: '2026-04-02T14:00:00.000Z',
    metadata: {},
  });
  const sameBranch = makePlan({
    id: 'c',
    agent: 'grok',
    workspace: '/repo',
    createdAt: '2026-04-10T14:00:00.000Z',
    metadata: { branch: 'main' },
  });
  const otherAgent = makePlan({
    id: 'd',
    agent: 'cursor',
    workspace: '/repo',
    createdAt: '2026-04-02T14:00:00.000Z',
    metadata: {},
  });
  const otherWorkspace = makePlan({
    id: 'e',
    agent: 'grok',
    workspace: '/other',
    createdAt: '2026-04-02T14:00:00.000Z',
    metadata: {},
  });
  const withSession = makePlan({
    id: 'f',
    agent: 'grok',
    workspace: '/repo',
    createdAt: '2026-04-02T14:00:00.000Z',
    metadata: { sessionId: 'elsewhere' },
  });

  const lineage = getRelatedPlans(current, [
    current,
    sameDay,
    sameBranch,
    otherAgent,
    otherWorkspace,
    withSession,
  ]);
  expect(lineage.hasRelated).toBe(true);
  expect(lineage.peers.map((e) => e.plan.id).sort()).toEqual(['b', 'c']);
  expect(lineage.peers.every((e) => e.confidence === 'workspace-fallback')).toBe(true);
});

test('workspace fallback compares both timestamps by normalized UTC day and ignores invalid dates', () => {
  const current = makePlan({
    id: 'current',
    workspace: '/repo',
    createdAt: '2026-03-02T00:00:00.000Z',
    updatedAt: '2026-05-01T00:00:00.000Z',
  });
  const peer = (id: string, createdAt: string, updatedAt = createdAt) =>
    makePlan({ id, workspace: '/repo', createdAt, updatedAt });
  const invalid = peer('invalid', '2026-03-02T25:00:00.000Z');
  const lineage = getRelatedPlans(current, [
    peer('rollover', '2026-02-30T08:00:00.000Z'),
    peer('midnight', '2026-03-01T24:00:00.000Z'),
    peer('offset', '2026-05-02T01:00:00+02:00'),
    peer('updated', '2026-04-30T08:00:00.000Z', '2026-04-31T12:00:00.000Z'),
    peer('outside', '2026-03-02T01:00:00+02:00'),
    invalid,
  ]);
  expect(lineage.peers.map((e) => e.plan.id)).toEqual([
    'midnight',
    'rollover',
    'updated',
    'offset',
  ]);
  expect(getRelatedPlans(invalid, [peer('other', 'invalid')]).hasRelated).toBe(false);
});

test('getRelatedPlans returns no related when nothing matches', () => {
  const plan = makePlan({ id: 'solo', metadata: { sessionId: 'only-me' } });
  const other = makePlan({ id: 'other', metadata: { sessionId: 'different' } });
  const lineage = getRelatedPlans(plan, [plan, other]);
  expect(lineage.hasRelated).toBe(false);
  expect(lineage.items).toHaveLength(1);
  expect(lineage.items[0]?.relation).toBe('self');
});

test('getRelatedPlans ignores same sessionId from a different agent', () => {
  const current = makePlan({ id: 'a', agent: 'cursor', metadata: { sessionId: 's1' } });
  const peer = makePlan({ id: 'b', agent: 'cursor', metadata: { sessionId: 's1' } });
  const otherAgent = makePlan({ id: 'e', agent: 'grok', metadata: { sessionId: 's1' } });

  const lineage = getRelatedPlans(current, [current, peer, otherAgent]);
  expect(lineage.peers.map((e) => e.plan.id)).toEqual(['b']);
  expect(lineage.items.map((e) => e.plan.id)).toEqual(['a', 'b']);
});

test('getRelatedPlans caps session peers around the current plan', () => {
  const plans = Array.from({ length: 12 }, (_, index) =>
    makePlan({
      id: `p${index}`,
      createdAt: `2026-05-01T${String(index).padStart(2, '0')}:00:00.000Z`,
      metadata: { sessionId: 'long' },
    }),
  );
  const current = plans[6];
  expect(current).toBeDefined();
  if (!current) throw new Error('expected current plan');

  const lineage = getRelatedPlans(current, plans);
  expect(lineage.peers).toHaveLength(8);
  expect(lineage.items).toHaveLength(9); // 8 peers + self
  expect(lineage.items.map((e) => e.plan.id)).toEqual([
    'p2',
    'p3',
    'p4',
    'p5',
    'p6',
    'p7',
    'p8',
    'p9',
    'p10',
  ]);
  expect(lineage.items.find((e) => e.relation === 'self')?.plan.id).toBe('p6');
});

test('plansWithSessionSiblings marks only plans that share a session', () => {
  const plans = [
    makePlan({ id: 'a', metadata: { sessionId: 's1' } }),
    makePlan({ id: 'b', metadata: { sessionId: 's1' } }),
    makePlan({ id: 'c', metadata: { sessionId: 's2' } }),
    makePlan({ id: 'd', metadata: {} }),
    makePlan({ id: 'e', agent: 'grok', metadata: { sessionId: 's1' } }),
  ];
  const ids = plansWithSessionSiblings(plans);
  expect([...ids].sort()).toEqual(['a', 'b']);
});
