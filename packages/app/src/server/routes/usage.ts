import { DEFAULT_USAGE_DAYS, getUsageSummary, type UsageSummary } from '@agendex/shared';
import { Hono } from 'hono';

const usage = new Hono();

/** Serve a recent summary instead of rescanning on every request. */
const SUMMARY_TTL_MS = 5 * 60 * 1000;
const MAX_CACHED_WINDOWS = 4; // The dashboard offers 1, 7, 30 and 90 days.

const cache = new Map<number, { at: number; summary: UsageSummary }>();
const inflight = new Map<number, { promise: Promise<UsageSummary>; refresh: boolean }>();

usage.get('/usage', async (c) => {
  const daysParam = parseInt(c.req.query('days') ?? '', 10);
  const days = Number.isFinite(daysParam)
    ? Math.min(Math.max(daysParam, 1), 365)
    : DEFAULT_USAGE_DAYS;
  const refresh = c.req.query('refresh') === '1';

  // Keep cloud sync data in the shared scan and cache, not in dashboard responses.
  const respond = (summary: UsageSummary) => {
    if (c.req.query('summary') !== '1') return c.json(summary);
    const { dedupeKeys: _dedupeKeys, events: _events, ...visible } = summary;
    return c.json(visible);
  };

  const cached = cache.get(days);
  if (!refresh && cached && Date.now() - cached.at < SUMMARY_TTL_MS) {
    return respond(cached.summary);
  }

  // Collapse concurrent scans of the same window into one.
  let scan = inflight.get(days);
  if (!scan) {
    scan = { promise: getUsageSummary({ days }), refresh };
    inflight.set(days, scan);
  } else if (refresh) {
    scan.refresh = true;
  }

  try {
    const summary = await scan.promise;
    if (inflight.get(days) === scan) {
      // A successful refresh supersedes other windows, even scans still running.
      if (scan.refresh) {
        cache.clear();
        inflight.clear();
      }
      cache.delete(days);
      cache.set(days, { at: Date.now(), summary });
      if (cache.size > MAX_CACHED_WINDOWS) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
    }
    return respond(summary);
  } catch (error) {
    console.error('[agendex] usage scan failed:', error);
    return c.json({ error: 'usage scan failed' }, 500);
  } finally {
    if (inflight.get(days) === scan) inflight.delete(days);
  }
});

export { usage };
