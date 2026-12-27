import { expect, test } from 'bun:test';
import type { SyncPlanPayload } from './api.ts';
import { computePayloadHash } from './sync-cache.ts';
import {
  attemptPlanSync,
  createSyncPayloadOrder,
  createSyncRetry,
  dedupeSyncPayloads,
  filterPayloadsNeedingSync,
  nextRetryDelayMs,
  parseEnvMs,
  payloadNeedsSync,
} from './daemon-sync.ts';

function payload(overrides: Partial<SyncPlanPayload> = {}): SyncPlanPayload {
  return {
    localPlanId: 'plan-1',
    agent: 'cursor',
    title: 'Plan',
    content: '# Plan',
    format: 'md',
    ...overrides,
  };
}

test('dedupeSyncPayloads keeps the latest payload per localPlanId', () => {
  const first = payload({ content: '# v1' });
  const second = payload({ content: '# v2' });
  const third = payload({ localPlanId: 'plan-2', content: '# other' });

  const deduped = dedupeSyncPayloads([first, second, third]);
  expect(deduped).toHaveLength(2);
  expect(deduped.find((p) => p.localPlanId === 'plan-1')?.content).toBe('# v2');
});

test('filterPayloadsNeedingSync skips unchanged hashes', () => {
  const current = payload({ content: '# unchanged' });
  const changed = payload({ localPlanId: 'plan-2', content: '# changed' });
  const cache = {
    [current.localPlanId]: computePayloadHash(current),
  };

  const needingSync = filterPayloadsNeedingSync([current, changed], cache);
  expect(needingSync).toHaveLength(1);
  expect(needingSync[0]?.localPlanId).toBe('plan-2');
  expect(payloadNeedsSync(current, cache)).toBe(false);
  expect(payloadNeedsSync(changed, cache)).toBe(true);
});

test('parseEnvMs reads positive integers and falls back on invalid values', () => {
  const key = 'AGENDEX_TEST_SYNC_MS';

  delete process.env[key];
  expect(parseEnvMs(key, 1234)).toBe(1234);

  process.env[key] = '5000';
  expect(parseEnvMs(key, 1234)).toBe(5000);

  process.env[key] = '-1';
  expect(parseEnvMs(key, 1234)).toBe(1234);

  process.env[key] = 'nope';
  expect(parseEnvMs(key, 1234)).toBe(1234);

  delete process.env[key];
});

test('nextRetryDelayMs returns backoff steps then undefined', () => {
  expect(nextRetryDelayMs(0)).toBe(2000);
  expect(nextRetryDelayMs(1)).toBe(8000);
  expect(nextRetryDelayMs(2)).toBe(30000);
  expect(nextRetryDelayMs(3)).toBeUndefined();
});

test('a subscription denial keeps each plan on its own retry step', () => {
  const plan = payload();
  for (const [attempt, delay] of [2000, 8000, 30000].entries()) {
    expect(createSyncRetry(plan, attempt, 100, true)).toEqual({
      payload: plan,
      attempt: attempt + 1,
      retryAt: 100 + delay,
    });
  }
  expect(createSyncRetry(plan, 3, 100, true)).toBeUndefined();
});

test('an ended session gets just one extra subscription retry, never another retry cycle', () => {
  const ended = payload({
    metadata: { plannotator: { kind: 'live-session', liveness: 'ended', endedAt: 20 } },
  });
  expect(createSyncRetry(ended, 3, 100)).toBeUndefined();
  const last = createSyncRetry(ended, 3, 100, true);
  expect(last).toEqual({
    payload: ended,
    attempt: 4,
    retryAt: 60100,
  });
  if (!last) throw new Error('Missing final retry');
  expect(createSyncRetry(ended, last.attempt, last.retryAt, true)).toBeUndefined();
});

test('sync order lets metadata-only changes with the same updatedAt supersede older payloads', () => {
  const order = createSyncPayloadOrder();
  const synced = payload({ updatedAt: 100, metadata: { planValue: 'low' } });
  const restored = payload({ updatedAt: 100, metadata: { planValueOverride: 'manual' } });
  const syncedRef = { updatedAt: 100, sequence: order.sequenceOf(synced) };
  order.sequenceOf(restored);
  expect(order.isSuperseded(restored, syncedRef)).toBe(false);
  expect(order.isSuperseded(synced, syncedRef)).toBe(true);
  const restoredRef = { updatedAt: 100, sequence: order.sequenceOf(restored) };
  expect(order.isSuperseded(synced, restoredRef)).toBe(true);
  expect(order.isSuperseded(payload({ updatedAt: 99 }), restoredRef)).toBe(true);
  expect(order.isSuperseded(payload({ updatedAt: 101 }), restoredRef)).toBe(false);
  expect(order.isSuperseded(restored, undefined)).toBe(false);
});

test('attemptPlanSync reports a throwing sync as a failure so it takes the retry backoff', async () => {
  const plan = payload();
  let refreshes = 0;
  const refreshToken = async () => {
    refreshes++;
    return true;
  };

  await expect(
    attemptPlanSync(plan, {
      syncPlan: async () => {
        throw new Error('connect ECONNREFUSED 127.0.0.1:443');
      },
      refreshToken,
    }),
  ).resolves.toEqual({ ok: false, error: 'connect ECONNREFUSED 127.0.0.1:443' });

  await expect(
    attemptPlanSync(plan, {
      syncPlan: () => Promise.reject(new Error('Not logged in. Run `agendex login` first.')),
      refreshToken,
    }),
  ).resolves.toMatchObject({ ok: false, error: expect.stringContaining('Not logged in') });
  expect(refreshes).toBe(0);
  // The backoff schedule those failures enter is bounded, never immediate.
  expect(nextRetryDelayMs(0)).toBeGreaterThan(0);
});

test('attemptPlanSync refreshes once on 401 and retries', async () => {
  let calls = 0;
  const result = await attemptPlanSync(payload(), {
    syncPlan: async () =>
      ++calls === 1 ? { ok: false, status: 401, error: '401: Unauthorized' } : { ok: true },
    refreshToken: async () => true,
  });
  expect(result).toEqual({ ok: true });
  expect(calls).toBe(2);
});
