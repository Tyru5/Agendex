import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'bun:test';
import type { SyncPlanPayload } from './api.ts';
import { createSyncPayloadOrder, createSyncQueue } from './daemon-sync.ts';
import {
  buildEndedPlannotatorPayload,
  canSkipPlannotatorSweep,
  coalesceSyncSuccess,
  isLivePlannotatorPayload,
} from './daemon.ts';
import { computePayloadHash } from './sync-cache.ts';

function payload(overrides: Partial<SyncPlanPayload> = {}): SyncPlanPayload {
  return {
    localPlanId: 'plan-1',
    agent: 'plannotator',
    title: 'Live plan',
    content: '# Plan',
    format: 'md',
    ...overrides,
  };
}

test('one successful upload covers the adjacent duplicate and keeps the newer sequence', () => {
  const order = createSyncPayloadOrder();
  const edit = payload({ agent: 'cursor', updatedAt: 100 });
  const duplicate = { ...edit };
  order.sequenceOf(edit);
  const latest = order.sequenceOf(duplicate);
  const other = payload({ localPlanId: 'plan-2' });

  // A delayed retry can also put the older copy second.
  for (const [sent, queued] of [
    [edit, duplicate],
    [duplicate, edit],
  ] as const) {
    const queue = createSyncQueue(order);
    queue.push(queued);
    queue.push(other);
    const synced = coalesceSyncSuccess(sent, { ok: true }, order.sequenceOf, queue);
    expect(queue.drain()).toEqual([other]);
    expect(synced).toEqual({ updatedAt: 100, sequence: latest });
  }
});

test('a matching cache hash or a duplicate behind another plan is not enough', () => {
  const order = createSyncPayloadOrder();
  const { sequenceOf } = order;
  const sent = payload({ agent: 'cursor', metadata: { git: { branch: 'main' } } });
  const changed = { ...sent, metadata: { git: { branch: 'feature' } } };
  expect(computePayloadHash(changed)).toBe(computePayloadHash(sent));
  const queue = createSyncQueue(order);
  queue.push(changed);
  coalesceSyncSuccess(sent, { ok: true }, sequenceOf, queue);
  expect(queue.drain()).toEqual([changed]);

  const other = payload({ localPlanId: 'plan-2' });
  const nonadjacent = createSyncQueue(order);
  nonadjacent.push(other);
  nonadjacent.push({ ...sent });
  coalesceSyncSuccess(sent, { ok: true }, sequenceOf, nonadjacent);
  expect(nonadjacent.drain()).toEqual([other, sent]);
});

test('isLivePlannotatorPayload only matches writeback-capable live sessions', () => {
  expect(
    isLivePlannotatorPayload(
      payload({
        metadata: { plannotator: { kind: 'live-session', writebackCapable: true } },
      }),
    ),
  ).toBe(true);

  // Snapshot / project-plan kinds are never live.
  expect(
    isLivePlannotatorPayload(
      payload({ metadata: { plannotator: { kind: 'snapshot', writebackCapable: true } } }),
    ),
  ).toBe(false);

  // Live session that is not writeback-capable (already ended) is not live.
  expect(
    isLivePlannotatorPayload(
      payload({ metadata: { plannotator: { kind: 'live-session', writebackCapable: false } } }),
    ),
  ).toBe(false);

  // No Plannotator metadata at all.
  expect(isLivePlannotatorPayload(payload())).toBe(false);
});

test('skip only idle sweeps with a timely safety scan and no session entries', async () => {
  const original = process.env.AGENDEX_PLANNOTATOR_DIR;
  const root = mkdtempSync(join(tmpdir(), 'agendex-sweep-'));
  const sessions = join(root, 'sessions');
  process.env.AGENDEX_PLANNOTATOR_DIR = root;
  try {
    expect(await canSkipPlannotatorSweep(60_000, 0, [])).toBe(true);
    mkdirSync(sessions);
    expect(await canSkipPlannotatorSweep(30_000, 0, [{ metadata: {} }])).toBe(true);
    expect(await canSkipPlannotatorSweep(0, 0, [])).toBe(false);
    expect(await canSkipPlannotatorSweep(60_001, 0, [])).toBe(false);

    // A poll can remove a session from the index before its ended patch is queued.
    expect(await canSkipPlannotatorSweep(60_000, 1, [])).toBe(false);
    const metadata = { plannotator: { kind: 'live-session', writebackCapable: true } };
    expect(await canSkipPlannotatorSweep(60_000, 0, [{ metadata }])).toBe(false);

    // A first session can appear in a previously unwatched directory.
    writeFileSync(join(sessions, 'new.json'), '{}');
    expect(await canSkipPlannotatorSweep(60_000, 0, [])).toBe(false);
    rmSync(sessions, { recursive: true });
    writeFileSync(sessions, 'not a directory');
    expect(await canSkipPlannotatorSweep(60_000, 0, [])).toBe(false);
  } finally {
    if (original === undefined) delete process.env.AGENDEX_PLANNOTATOR_DIR;
    else process.env.AGENDEX_PLANNOTATOR_DIR = original;
    rmSync(root, { recursive: true, force: true });
  }
});

test('buildEndedPlannotatorPayload flips liveness while preserving identity and content', () => {
  const original = payload({
    content: '# Original content',
    workspace: '/repo',
    metadata: {
      lowValue: false,
      plannotator: {
        kind: 'live-session',
        writebackCapable: true,
        liveness: 'live',
        url: 'http://localhost:7531',
        pid: 4242,
      },
    },
  });

  const ended = buildEndedPlannotatorPayload(original);

  // Identity + content are preserved so the cloud copy keeps the plan.
  expect(ended.localPlanId).toBe(original.localPlanId);
  expect(ended.content).toBe(original.content);
  expect(ended.workspace).toBe('/repo');

  const endedMeta = ended.metadata as Record<string, unknown>;
  const plannotator = endedMeta.plannotator as Record<string, unknown>;
  expect(plannotator.writebackCapable).toBe(false);
  expect(plannotator.liveness).toBe('ended');
  expect(typeof plannotator.endedAt).toBe('number');
  // Unrelated metadata and plannotator fields are retained.
  expect(endedMeta.lowValue).toBe(false);
  expect(plannotator.url).toBe('http://localhost:7531');

  // After flipping, it must no longer be considered live.
  expect(isLivePlannotatorPayload(ended)).toBe(false);

  // Original payload is not mutated.
  const originalPlannotator = (original.metadata as Record<string, unknown>).plannotator as Record<
    string,
    unknown
  >;
  expect(originalPlannotator.writebackCapable).toBe(true);
  expect(originalPlannotator.liveness).toBe('live');
});
