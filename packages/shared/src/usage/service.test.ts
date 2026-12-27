import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getUsageSummary } from './service.ts';
import { parseGrokLine } from './transcripts.ts';
import type { UsageSummary } from './types.ts';

function claudeRow(options: {
  messageId: string;
  requestId?: string;
  timestamp: string;
  sessionId?: string;
  inputTokens?: number;
  outputTokens?: number;
}): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp: options.timestamp,
    sessionId: options.sessionId ?? 'sess-1',
    requestId: options.requestId ?? 'req-1',
    message: {
      id: options.messageId,
      model: 'claude-sonnet-4-20250514',
      usage: {
        input_tokens: options.inputTokens ?? 100,
        output_tokens: options.outputTokens ?? 50,
      },
    },
  });
}

async function withTempDirs(
  run: (dirs: { source: string; cache: string }) => Promise<void>,
): Promise<void> {
  const source = await mkdtemp(join(tmpdir(), 'agendex-usage-src-'));
  const cache = await mkdtemp(join(tmpdir(), 'agendex-usage-cache-'));
  try {
    // Each independent scan cache needs a fresh rate table to stay offline.
    for (const dir of [cache, ...['mirrored', 'left', 'right'].map((name) => join(cache, name))]) {
      await mkdir(dir, { recursive: true });
      await writeFile(
        join(dir, 'usage-model-rates.json'),
        JSON.stringify({ fetchedAt: Date.now(), raw: {} }),
      );
    }
    await run({ source, cache });
  } finally {
    await rm(source, { recursive: true, force: true });
    await rm(cache, { recursive: true, force: true });
  }
}

test('getUsageSummary aggregates, dedupes, and windows claude transcripts', async () => {
  await withTempDirs(async ({ source, cache }) => {
    const now = new Date();
    const recent = now.toISOString();
    const old = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString();

    const projectDir = join(source, 'projects', 'my-repo');
    await mkdir(projectDir, { recursive: true });
    await writeFile(
      join(projectDir, 'a.jsonl'),
      [
        claudeRow({ messageId: 'm1', timestamp: recent }),
        // Same message repeated per content block: must count once.
        claudeRow({ messageId: 'm1', timestamp: recent }),
        claudeRow({ messageId: 'm2', requestId: 'req-2', timestamp: recent, sessionId: 'sess-2' }),
        // Outside the 30-day window: excluded even though the file is fresh.
        claudeRow({ messageId: 'm3', requestId: 'req-3', timestamp: old }),
        'not json',
      ].join('\n'),
    );

    const summary = await getUsageSummary({
      days: 30,
      cacheDir: cache,
      sources: [{ agent: 'claude-code', dir: join(source, 'projects') }],
    });

    expect(summary.records).toBe(2);
    expect(summary.sessions).toBe(2);
    expect(summary.totalTokens).toBe(2 * 150);
    expect(summary.agents).toHaveLength(1);
    expect(summary.agents[0]?.agent).toBe('claude-code');
    expect(summary.models[0]?.model).toBe('claude-sonnet-4-20250514');
    // Empty rate table: everything is unpriced but tokens still count.
    expect(summary.unpricedRecords).toBe(2);
    expect(summary.costUsd).toBe(0);
    expect(summary.sources[0]?.status).toBe('scanned');
    expect(summary.sources[0]?.files).toBe(1);
    expect(summary.resolution).toBe('day');
    // Both in-range records land on today's bucket, split by agent.
    expect(summary.buckets).toHaveLength(1);
    expect(summary.buckets[0]?.totalTokens).toBe(300);
    expect(summary.buckets[0]?.byAgent['claude-code']?.totalTokens).toBe(300);

    // Second run hits the (size, mtime) scan cache and returns the same totals.
    const cachePath = join(cache, 'usage-scan-cache.json');
    const fixedTime = new Date('2000-01-01T00:00:00.000Z');
    await utimes(cachePath, fixedTime, fixedTime);
    const before = await stat(cachePath);
    const again = await getUsageSummary({
      days: 30,
      cacheDir: cache,
      sources: [{ agent: 'claude-code', dir: join(source, 'projects') }],
    });
    expect(again.records).toBe(2);
    expect(again.totalTokens).toBe(summary.totalTokens);
    expect(again.dedupeKeys).toEqual(summary.dedupeKeys);
    expect(again.events).toEqual(summary.events);
    expect((await stat(cachePath)).mtimeMs).toBe(before.mtimeMs);
  });
});

test('persists cache misses while retaining hits and entries outside the scan', async () => {
  await withTempDirs(async ({ source, cache }) => {
    const timestamp = new Date().toISOString();
    const hit = join(source, 'hit.jsonl');
    const miss = join(source, 'miss.jsonl');
    const otherSource = join(source, 'other');
    const other = join(otherSource, 'other.jsonl');
    await mkdir(otherSource);
    await writeFile(hit, claudeRow({ messageId: 'hit', timestamp }));
    await writeFile(miss, claudeRow({ messageId: 'miss', timestamp }));
    await writeFile(other, claudeRow({ messageId: 'other', timestamp }));
    await getUsageSummary({
      cacheDir: cache,
      sources: [{ agent: 'claude-code', dir: source }],
    });
    const cachePath = join(cache, 'usage-scan-cache.json');
    const before = JSON.parse(await readFile(cachePath, 'utf-8'));
    const fixedTime = new Date('2000-01-01T00:00:00.000Z');
    await utimes(cachePath, fixedTime, fixedTime);
    const beforeStat = await stat(cachePath);
    await writeFile(miss, claudeRow({ messageId: 'miss', timestamp, inputTokens: 1_000 }));

    // Scan only these two files; the other source's cached entry must survive.
    const sources = [
      { agent: 'claude-code' as const, dir: source, fileName: 'hit.jsonl' },
      { agent: 'claude-code' as const, dir: source, fileName: 'miss.jsonl' },
    ];
    const summary = await getUsageSummary({ cacheDir: cache, sources });
    expect(summary.records).toBe(2);
    expect(summary.totalTokens).toBe(1_200);
    const after = JSON.parse(await readFile(cachePath, 'utf-8'));
    expect(Object.keys(after.files).sort()).toEqual([hit, miss, other].sort());
    expect(after.files[hit]).toEqual(before.files[hit]);
    expect(after.files[other]).toEqual(before.files[other]);
    expect(after.files[miss].records[0].totals.uncachedInputTokens).toBe(1_000);
    expect((await stat(cachePath)).mtimeMs).not.toBe(beforeStat.mtimeMs);

    await utimes(cachePath, fixedTime, fixedTime);
    const warm = await getUsageSummary({ cacheDir: cache, sources });
    expect(warm.totalTokens).toBe(summary.totalTokens);
    expect(warm.dedupeKeys).toEqual(summary.dedupeKeys);
    expect(warm.events).toEqual(summary.events);
    expect((await stat(cachePath)).mtimeMs).toBe(beforeStat.mtimeMs);
  });
});

test('usage discovery keeps sorted, in-window transcripts across folders and a partial batch', async () => {
  await withTempDirs(async ({ source, cache }) => {
    const timestamp = new Date().toISOString();
    const nested = join(source, 'nested', 'sessions');
    await mkdir(nested, { recursive: true });
    const ids = Array.from({ length: 35 }, (_, i) => String(i).padStart(2, '0'));
    for (const id of ids) {
      const dir = id < '20' ? source : nested;
      const row = claudeRow({ messageId: id, sessionId: id, timestamp });
      await writeFile(join(dir, `${id}.jsonl`), row);
    }
    const ignored = claudeRow({ messageId: 'ignored', timestamp });
    await writeFile(join(source, 'other.txt'), ignored);
    const stale = join(nested, 'old.jsonl');
    await writeFile(stale, ignored);
    await utimes(stale, 1, 1);

    const summary = await getUsageSummary({
      cacheDir: cache,
      sources: [{ agent: 'claude-code', dir: source }],
    });
    expect(summary.sources[0]?.files).toBe(ids.length);
    expect(summary.events?.map((event) => event.sessionId)).toEqual(ids);
  });
});

test('keeps identical id-less transcript rows distinct with stable cloud keys', async () => {
  await withTempDirs(async ({ source, cache }) => {
    const projectDir = join(source, 'projects', 'my-repo');
    await mkdir(projectDir, { recursive: true });
    const timestamp = new Date().toISOString();
    const row = JSON.stringify({
      type: 'assistant',
      timestamp,
      sessionId: 'legacy-session',
      message: {
        model: 'claude-sonnet-4-20250514',
        usage: { input_tokens: 100, output_tokens: 50 },
      },
    });
    await writeFile(join(projectDir, 'legacy.jsonl'), `${row}\n${row}\n`);

    const summary = await getUsageSummary({
      days: 30,
      cacheDir: cache,
      sources: [{ agent: 'claude-code', dir: join(source, 'projects') }],
    });

    expect(summary.records).toBe(2);
    expect(summary.totalTokens).toBe(300);
    expect(summary.dedupeKeys).toHaveLength(2);
    expect(new Set(summary.dedupeKeys)).toHaveLength(2);
    expect(summary.events?.map((event) => event.ownershipKey).sort()).toEqual(summary.dedupeKeys);
    expect(new Set(summary.events?.map((event) => event.key))).toHaveLength(1);
    expect(summary.events?.[0]?.key).toBe(
      `claude-code:legacy-session:${Date.parse(timestamp)}:claude-sonnet-4-20250514`,
    );

    const cached = await getUsageSummary({
      days: 30,
      cacheDir: cache,
      sources: [{ agent: 'claude-code', dir: join(source, 'projects') }],
    });
    expect(cached.dedupeKeys).toEqual(summary.dedupeKeys);

    const mirroredProjectDir = join(source, 'mirrored-projects', 'different-repo');
    await mkdir(mirroredProjectDir, { recursive: true });
    await writeFile(join(mirroredProjectDir, 'different-name.jsonl'), `${row}\n${row}\n`);
    const mirrored = await getUsageSummary({
      days: 30,
      cacheDir: join(cache, 'mirrored'),
      sources: [{ agent: 'claude-code', dir: join(source, 'mirrored-projects') }],
    });
    expect(mirrored.dedupeKeys).toEqual(summary.dedupeKeys);
  });
});

test('keeps id-less records distinct across transcript files', async () => {
  await withTempDirs(async ({ source, cache }) => {
    const projectDir = join(source, 'projects', 'my-repo');
    await mkdir(projectDir, { recursive: true });
    const row = JSON.stringify({
      type: 'assistant',
      timestamp: new Date().toISOString(),
      sessionId: 'shared-session',
      message: {
        model: 'claude-sonnet-4-20250514',
        usage: { input_tokens: 100, output_tokens: 50 },
      },
    });
    await writeFile(join(projectDir, 'a.jsonl'), `${row}\n`);
    await writeFile(join(projectDir, 'b.jsonl'), `${row}\n`);

    const summary = await getUsageSummary({
      days: 30,
      cacheDir: cache,
      sources: [{ agent: 'claude-code', dir: join(source, 'projects') }],
    });

    expect(summary.records).toBe(2);
    expect(summary.dedupeKeys).toHaveLength(2);
    expect(new Set(summary.events?.map((event) => event.ownershipKey))).toHaveLength(2);
  });
});

test('assigns id-less collision keys independently of transcript traversal order', async () => {
  await withTempDirs(async ({ source, cache }) => {
    const timestamp = new Date().toISOString();
    const row = (inputTokens: number) =>
      JSON.stringify({
        type: 'assistant',
        timestamp,
        sessionId: 'shared-session',
        message: {
          model: 'claude-sonnet-4-20250514',
          usage: { input_tokens: inputTokens, output_tokens: 0 },
        },
      });
    const scan = async (device: string, first: string, second: string) => {
      const projectDir = join(source, device, 'projects');
      await mkdir(projectDir, { recursive: true });
      await writeFile(join(projectDir, 'a.jsonl'), `${first}\n`);
      await writeFile(join(projectDir, 'b.jsonl'), `${second}\n`);
      return getUsageSummary({
        days: 30,
        cacheDir: join(cache, device),
        sources: [{ agent: 'claude-code', dir: projectDir }],
      });
    };

    const first = row(100);
    const second = row(200);
    const left = await scan('left', first, second);
    const right = await scan('right', second, first);
    const keysByTokens = (summary: UsageSummary) =>
      Object.fromEntries(
        summary.events?.map((event) => [event.totals.uncachedInputTokens, event.ownershipKey]) ??
          [],
      );

    expect(keysByTokens(right)).toEqual(keysByTokens(left));
  });
});

test('getUsageSummary deterministically caps fallback Grok fingerprints', async () => {
  await withTempDirs(async ({ source, cache }) => {
    const sessionDir = join(source, 'session-x');
    await mkdir(sessionDir, { recursive: true });
    const timestamps = Array.from({ length: 20_001 }, (_, index) =>
      new Date(Date.now() - index * 1_000).toISOString(),
    );
    const rows = timestamps.map((timestamp) =>
      JSON.stringify({
        timestamp,
        update: {
          type: 'turn_completed',
          usage: {
            inputTokens: 2,
            outputTokens: 1,
          },
        },
      }),
    );
    await writeFile(join(sessionDir, 'updates.jsonl'), rows.join('\n'));

    const summary = await getUsageSummary({
      days: 30,
      cacheDir: cache,
      sources: [{ agent: 'grok', dir: source, fileName: 'updates.jsonl' }],
    });
    const expectedKeys = rows
      .flatMap((row, index) => parseGrokLine(row, 'grok:session-x', String(index + 1)))
      .map((record) => record.dedupeKey)
      .filter((key): key is string => key !== null)
      .sort()
      .slice(0, 8_192);

    expect(summary.records).toBe(20_001);
    expect(summary.events).toHaveLength(400);
    expect(summary.events?.[0]).toMatchObject({
      sessionId: 'grok:updates',
      ownershipSessionId: 'grok:session-x',
    });
    expect(summary.dedupeKeys).toEqual(expectedKeys);
  });
});

test('getUsageSummary reports missing source directories without failing', async () => {
  await withTempDirs(async ({ source, cache }) => {
    const summary = await getUsageSummary({
      days: 30,
      cacheDir: cache,
      sources: [{ agent: 'codex-cli', dir: join(source, 'does-not-exist') }],
    });
    expect(summary.records).toBe(0);
    expect(summary.sources[0]?.status).toBe('missing');
  });
});

// A busy user can have many sessions; filtering must happen before aggregation/event caps.
test('session filtering isolates matching native ID and documented transcript aliases', async () => {
  await withTempDirs(async ({ source, cache }) => {
    const timestamp = new Date().toISOString();
    await writeFile(
      join(source, 'sessions.jsonl'),
      [
        ...Array.from({ length: 405 }, (_, i) =>
          claudeRow({ messageId: `m-${i}`, requestId: `r-${i}`, timestamp, sessionId: 'wanted' }),
        ),
        claudeRow({ messageId: 'other', requestId: 'other', timestamp, sessionId: 'unrelated' }),
        claudeRow({ messageId: 'alias', requestId: 'alias', timestamp, sessionId: 'alias' }),
      ].join('\n'),
    );
    const summary = await getUsageSummary({
      days: 90,
      session: { agent: 'claude-code', sessionId: 'wanted', sessionAliases: ['alias'] },
      cacheDir: cache,
      sources: [{ agent: 'claude-code', dir: source }],
    });
    expect(summary.records).toBe(406);
    expect(summary.totalTokens).toBe(406 * 150);
    expect(summary.events).toHaveLength(400);
  });
});

test('rotation prunes vanished transcripts, not older windows, and skips unchanged writes', async () => {
  await withTempDirs(async ({ source, cache }) => {
    const scan = (days: number) =>
      getUsageSummary({ days, cacheDir: cache, sources: [{ agent: 'claude-code', dir: source }] });
    const path = join(cache, 'usage-scan-cache.json');
    const old = new Date(Date.now() - 10 * 86_400_000);
    const kept = join(source, 'old.jsonl');
    const rotated = join(source, 'history');
    await mkdir(rotated);
    await writeFile(kept, claudeRow({ messageId: 'old', timestamp: old.toISOString() }));
    await utimes(kept, old, old);
    await writeFile(
      join(rotated, 'recent.jsonl'),
      claudeRow({ messageId: 'recent', timestamp: new Date().toISOString() }),
    );
    expect((await scan(30)).records).toBe(2);
    // Existing v6 caches identify the agent only on the records.
    const legacy = await Bun.file(path).json();
    delete legacy.files[join(rotated, 'recent.jsonl')].agent;
    await writeFile(path, JSON.stringify(legacy));
    await rm(rotated, { recursive: true });
    expect((await scan(1)).records).toBe(0);
    expect(Object.keys((await Bun.file(path).json()).files)).toEqual([kept]);
    await utimes(path, 1, 1);
    expect((await scan(30)).totalTokens).toBe(150);
    expect(Bun.file(path).lastModified).toBe(1000);
  });
});

test('only a complete walk can prune its own agent, root and filename', async () => {
  await withTempDirs(async ({ source, cache }) => {
    const roots = ['a', 'archive', 'missing', 'failed'].map((name) => join(source, name));
    const sources = roots.map((dir) => ({ agent: 'claude-code' as const, dir }));
    const options = { cacheDir: cache, sources };
    const path = join(cache, 'usage-scan-cache.json');
    const timestamp = new Date().toISOString();
    for (const dir of roots) {
      await mkdir(dir);
      await writeFile(join(dir, 'a.jsonl'), claudeRow({ messageId: dir, timestamp }));
    }
    const a = join(source, 'a');
    const other = join(a, 'other.jsonl');
    await writeFile(other, claudeRow({ messageId: 'other', timestamp }));
    await getUsageSummary(options);
    const differentAgent = await getUsageSummary({
      cacheDir: cache,
      sources: [{ agent: 'codex-cli', dir: a }],
    });
    expect(differentAgent.records).toBe(0);
    for (const dir of roots) await rm(dir, { recursive: true });
    await mkdir(a);
    await mkdir(join(source, 'archive'));
    await writeFile(join(source, 'failed'), 'not a directory');

    const summary = await getUsageSummary({
      ...options,
      sources: [
        { agent: 'claude-code', dir: a, fileName: 'a.jsonl' },
        { agent: 'codex-cli', dir: join(source, 'archive') },
        ...sources.slice(2),
      ],
    });
    expect(summary.sources.map((s) => s.status)).toEqual([
      'scanned',
      'scanned',
      'missing',
      'error',
    ]);
    const files = (await Bun.file(path).json()).files;
    expect(Object.keys(files).sort()).toEqual(
      [other, ...roots.slice(1).map((dir) => join(dir, 'a.jsonl'))].sort(),
    );
  });
});

test('concurrent scans merge new files from independent roots', async () => {
  await withTempDirs(async ({ source, cache }) => {
    const roots = ['a', 'b', 'c'].map((name) => join(source, name));
    for (const dir of roots) {
      await mkdir(dir);
      await writeFile(
        join(dir, 'a.jsonl'),
        claudeRow({ messageId: dir, timestamp: new Date().toISOString() }),
      );
    }
    await Promise.all(
      roots.map((dir) =>
        getUsageSummary({ cacheDir: cache, sources: [{ agent: 'claude-code', dir }] }),
      ),
    );
    const files = (await Bun.file(join(cache, 'usage-scan-cache.json')).json()).files;
    expect(Object.keys(files).sort()).toEqual(roots.map((dir) => join(dir, 'a.jsonl')));
  });
});
