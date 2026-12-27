import { afterEach, expect, setSystemTime, spyOn, test } from 'bun:test';
import * as shared from '@agendex/shared';
import { emptyTokenTotals } from '../../../../shared/src/usage/types.ts';
import { usage } from './usage.ts';

function summary(days: number): shared.UsageSummary {
  return {
    days,
    generatedAt: new Date().toISOString(),
    resolution: days === 1 ? 'hour' : 'day',
    buckets: [],
    totals: emptyTokenTotals(),
    totalTokens: 0,
    costUsd: 0,
    cacheSavingsUsd: 0,
    records: 0,
    unpricedRecords: 0,
    sessions: 0,
    agents: [],
    models: [],
    sources: [],
    scanDurationMs: 0,
  };
}

const request = (days: number, refresh = false) =>
  usage.request(`/usage?days=${days}${refresh ? '&refresh=1' : ''}`);

function mockScans() {
  return spyOn(shared, 'getUsageSummary').mockImplementation(async ({ days = 30 } = {}) =>
    summary(days),
  );
}

afterEach(() => {
  setSystemTime();
});

test('retains four windows and expires each five minutes after its scan', async () => {
  const scan = mockScans();
  try {
    const start = Date.now();
    setSystemTime(start);
    await request(1, true);
    setSystemTime(start + 60_000);
    for (const days of [7, 30, 90, 1, 7, 30, 90]) {
      const response = await request(days);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ days });
    }
    expect(scan).toHaveBeenCalledTimes(4);
    setSystemTime(start + 300_000);
    await request(1);
    await request(7);
    expect(scan).toHaveBeenCalledTimes(5);
    await request(45);
    await request(7);
    expect(scan).toHaveBeenCalledTimes(7);
  } finally {
    scan.mockRestore();
  }
});

test('a coalesced refresh invalidates other windows, including late scan results', async () => {
  const scan = mockScans();
  try {
    await request(30, true);
    const slow = Promise.withResolvers<shared.UsageSummary>();
    scan.mockReturnValueOnce(slow.promise);
    const pending = request(90);
    const responses = await Promise.all([request(7), request(7, true), request(7, true)]);
    expect(scan).toHaveBeenCalledTimes(3);
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    slow.resolve(summary(90));
    await pending;
    await request(7);
    expect(scan).toHaveBeenCalledTimes(3);
    await request(30);
    await request(90);
    expect(scan).toHaveBeenCalledTimes(5);
  } finally {
    scan.mockRestore();
  }
});

test('a failed refresh preserves the last good result and allows a retry', async () => {
  const scan = mockScans();
  const log = spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    const first = await request(30, true);
    scan.mockRejectedValueOnce(new Error('scan failed'));
    const failed = await request(30, true);
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ error: 'usage scan failed' });
    expect(await (await request(30)).json()).toEqual(await first.json());
    expect((await request(30, true)).status).toBe(200);
    expect(scan).toHaveBeenCalledTimes(3);
  } finally {
    log.mockRestore();
    scan.mockRestore();
  }
});
