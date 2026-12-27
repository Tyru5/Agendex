/**
 * Usage scanner: walks each agent CLI's native transcript directory, streams
 * JSONL files line-by-line, normalizes usage events, prices them, and
 * aggregates one `UsageSummary` (overall + per-agent + per-model).
 *
 * Raw transcripts never leave this module — only aggregated totals do.
 * Per-file parse results are cached by (size, mtime) in the Agendex config
 * dir so rescans only reparse files that changed.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';
import { createInterface } from 'node:readline';
import lockfile from 'proper-lockfile';
import { getConfigDir } from '../config.ts';
import { getHomeDir } from '../home-dir.ts';
import { loadModelRates, lookupRate, type ModelRateTable, priceUsage } from './pricing.ts';
import {
  createCodexState,
  mightCarryUsage,
  parseClaudeLine,
  parseCodexLine,
  parseGrokLine,
} from './transcripts.ts';
import {
  addTokenTotals,
  type AgentUsageTotals,
  emptyTokenTotals,
  type ModelUsageTotals,
  totalTokens,
  type UsageAgent,
  type UsageBucket,
  type UsageCloudEvent,
  type UsageRecord,
  type UsageSourceStatus,
  type UsageSummary,
} from './types.ts';

const SCAN_CACHE_FILE = 'usage-scan-cache.json';
const SCAN_CACHE_VERSION = 6;
const PRUNE_BATCH_SIZE = 32;
export const DEFAULT_USAGE_DAYS = 30;
/** Soft cap so multi-window cloud snapshots stay under the heartbeat byte budget. */
const MAX_CLOUD_EVENTS = 400;

interface UsageSource {
  agent: UsageAgent;
  dir: string;
  /** When set, only files with this exact basename are scanned. */
  fileName?: string;
}

function usageSources(): UsageSource[] {
  const home = getHomeDir();
  const claudeConfigDir = process.env.CLAUDE_CONFIG_DIR?.trim();
  return [
    {
      agent: 'claude-code',
      dir: join(claudeConfigDir || join(home, '.claude'), 'projects'),
    },
    { agent: 'codex-cli', dir: join(home, '.codex', 'sessions') },
    { agent: 'grok', dir: join(home, '.grok', 'sessions'), fileName: 'updates.jsonl' },
  ];
}

// ---------------------------------------------------------------------------
// File walking + streaming parse
// ---------------------------------------------------------------------------

interface CandidateFile {
  path: string;
  size: number;
  mtimeMs: number;
}

const STAT_BATCH_SIZE = 32;

async function walkJsonlFiles(
  dir: string,
  sinceMs: number,
  fileName: string | undefined,
  out: CandidateFile[],
): Promise<void> {
  // Share one batch across the whole tree, including one-file session directories.
  const batch: string[] = [];
  async function flush() {
    const results = await Promise.allSettled(batch.map((path) => stat(path)));
    for (const [index, path] of batch.entries()) {
      const result = results[index];
      if (result?.status !== 'fulfilled') continue; // File vanished or became unreadable.
      const { size, mtimeMs } = result.value;
      if (mtimeMs < sinceMs) continue;
      out.push({ path, size, mtimeMs });
    }
    batch.length = 0;
  }

  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        await visit(join(directory, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;
      if (fileName ? entry.name !== fileName : !entry.name.endsWith('.jsonl')) continue;
      batch.push(join(directory, entry.name));
      if (batch.length === STAT_BATCH_SIZE) await flush();
    }
  }

  await visit(dir);
  if (batch.length) await flush();
}

async function parseTranscriptFile(agent: UsageAgent, path: string): Promise<UsageRecord[]> {
  const fallbackName = agent === 'grok' ? basename(dirname(path)) : basename(path, '.jsonl');
  const fallbackSessionId = `${agent}:${fallbackName}`;
  const legacyFallbackSessionId = `${agent}:${basename(path, '.jsonl')}`;
  const records: UsageRecord[] = [];
  const codexState = agent === 'codex-cli' ? createCodexState(fallbackSessionId) : null;

  const stream = createReadStream(path, { encoding: 'utf-8' });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  let lineNumber = 0;
  try {
    for await (const line of lines) {
      lineNumber += 1;
      if (!mightCarryUsage(agent, line)) continue;
      let parsed: UsageRecord[] = [];
      if (agent === 'claude-code') {
        const record = parseClaudeLine(line, fallbackSessionId);
        if (record) parsed = [record];
      } else if (agent === 'codex-cli' && codexState) {
        const record = parseCodexLine(line, codexState);
        if (record) parsed = [record];
      } else if (agent === 'grok') {
        parsed = parseGrokLine(line, fallbackSessionId, String(lineNumber));
      }
      for (const record of parsed) {
        record.cloudSourcePosition = String(lineNumber);
        if (
          agent === 'grok' &&
          record.preserveLegacyCloudKey === true &&
          record.sessionId === fallbackSessionId
        ) {
          record.legacyCloudSessionId = legacyFallbackSessionId;
        }
        records.push(record);
      }
    }
  } finally {
    lines.close();
    stream.destroy();
  }
  return records;
}

// ---------------------------------------------------------------------------
// Per-file scan cache
// ---------------------------------------------------------------------------

interface ScanCacheEntry {
  agent?: UsageAgent;
  size: number;
  mtimeMs: number;
  records: UsageRecord[];
}

interface ScanCache {
  version: number;
  files: Record<string, ScanCacheEntry>;
}

function cacheAgent(entry?: ScanCacheEntry): UsageAgent | undefined {
  // Existing v6 caches only store the agent on individual records.
  return entry?.agent ?? entry?.records?.[0]?.agent;
}

async function readScanCache(path: string): Promise<ScanCache> {
  try {
    const parsed = JSON.parse(await readFile(path, 'utf-8')) as ScanCache;
    if (parsed?.version === SCAN_CACHE_VERSION && parsed.files) return parsed;
  } catch (error) {
    // Missing or corrupt cache: rebuild. Don't overwrite a temporarily unreadable file.
    if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT')
      throw error;
  }
  return { version: SCAN_CACHE_VERSION, files: {} };
}

async function persistScanCache(
  path: string,
  original: ScanCache,
  changes: Map<string, ScanCacheEntry | null>,
): Promise<void> {
  if (!changes.size) return;
  await mkdir(dirname(path), { recursive: true });
  let compromised = false;
  const release = await lockfile.lock(path, {
    realpath: false,
    retries: { retries: 10, minTimeout: 10, maxTimeout: 100 },
    // The default throws from a timer, outside the best-effort write's catch.
    onCompromised: () => {
      compromised = true;
    },
  });
  try {
    const latest = await readScanCache(path);
    let dirty = false;
    for (const [file, change] of changes) {
      // Another scan may have refreshed, deleted or added this path during discovery.
      const before = original.files[file];
      const current = latest.files[file];
      if (
        before?.mtimeMs !== current?.mtimeMs ||
        before?.size !== current?.size ||
        cacheAgent(before) !== cacheAgent(current)
      )
        continue;
      if (change) latest.files[file] = change;
      else delete latest.files[file];
      dirty = true;
    }
    if (!dirty || compromised) return;
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(latest), { mode: 0o600 });
      if (!compromised) await rename(temporary, path);
    } finally {
      await unlink(temporary).catch(() => {});
    }
  } finally {
    if (!compromised) await release();
  }
}

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

interface MutableAgentTotals extends Omit<AgentUsageTotals, 'sessions'> {
  sessionIds: Set<string>;
}

/**
 * Bucket key in the server's local timezone: the local app runs on the same
 * machine as the viewer, so local calendar days match what the user expects.
 */
function bucketStart(timestampMs: number, resolution: 'day' | 'hour'): string {
  const date = new Date(timestampMs);
  if (resolution === 'hour') {
    date.setMinutes(0, 0, 0);
    return date.toISOString();
  }
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function legacyCloudDedupeKey(record: UsageRecord): string {
  const sessionId = record.legacyCloudSessionId ?? record.sessionId;
  return `${record.agent}:${sessionId}:${record.timestampMs}:${record.model}`;
}

function boundedCloudDedupeKey(record: UsageRecord, sourcePosition = ''): string {
  if (record.dedupeKey && record.dedupeKey.length <= 256) return record.dedupeKey;
  const material =
    record.dedupeKey ??
    JSON.stringify([
      record.agent,
      record.sessionId,
      sourcePosition,
      record.timestampMs,
      record.model,
      record.totals,
      record.reportedCostUsd,
    ]);
  return `sha256:${createHash('sha256').update(material).digest('hex')}`;
}

function aggregate(
  records: UsageRecord[],
  rateTable: ModelRateTable,
  sources: UsageSourceStatus[],
  days: number,
  scanDurationMs: number,
): UsageSummary {
  const overall = emptyTokenTotals();
  let costUsd = 0;
  let cacheSavingsUsd = 0;
  let unpricedRecords = 0;

  const byAgent = new Map<UsageAgent, MutableAgentTotals>();
  const byModel = new Map<string, ModelUsageTotals>();
  const resolution: 'day' | 'hour' = days === 1 ? 'hour' : 'day';
  const byBucket = new Map<string, UsageBucket>();
  const events: UsageCloudEvent[] = [];
  const dedupeKeys = new Set<string>();

  for (const [recordIndex, record] of records.entries()) {
    const rate = lookupRate(rateTable, record.model);
    const priced = priceUsage(record.totals, record.reportedCostUsd, rate);
    const eventKey = record.cloudDedupeKey ?? boundedCloudDedupeKey(record, String(recordIndex));
    dedupeKeys.add(eventKey);
    const start = bucketStart(record.timestampMs, resolution);

    if (events.length < MAX_CLOUD_EVENTS) {
      events.push({
        key: record.cloudLegacyDedupeKey ?? eventKey,
        ...(record.cloudLegacyDedupeKey ? { ownershipKey: eventKey } : {}),
        agent: record.agent,
        model: record.model,
        timestampMs: record.timestampMs,
        bucketStart: start,
        sessionId: record.legacyCloudSessionId ?? record.sessionId,
        ...(record.legacyCloudSessionId && record.legacyCloudSessionId !== record.sessionId
          ? { ownershipSessionId: record.sessionId }
          : {}),
        totals: { ...record.totals },
        costUsd: priced.costUsd,
        cacheSavingsUsd: priced.cacheSavingsUsd,
        unpriced: !priced.priced,
      });
    }

    addTokenTotals(overall, record.totals);
    costUsd += priced.costUsd;
    cacheSavingsUsd += priced.cacheSavingsUsd;
    if (!priced.priced) unpricedRecords++;
    let bucket = byBucket.get(start);
    if (!bucket) {
      bucket = { start, costUsd: 0, totalTokens: 0, byAgent: {} };
      byBucket.set(start, bucket);
    }
    const recordTokens = totalTokens(record.totals);
    bucket.costUsd += priced.costUsd;
    bucket.totalTokens += recordTokens;
    const bucketAgent = (bucket.byAgent[record.agent] ??= { costUsd: 0, totalTokens: 0 });
    bucketAgent.costUsd += priced.costUsd;
    bucketAgent.totalTokens += recordTokens;

    let agentTotals = byAgent.get(record.agent);
    if (!agentTotals) {
      agentTotals = {
        agent: record.agent,
        totals: emptyTokenTotals(),
        totalTokens: 0,
        costUsd: 0,
        records: 0,
        unpricedRecords: 0,
        sessionIds: new Set(),
      };
      byAgent.set(record.agent, agentTotals);
    }
    addTokenTotals(agentTotals.totals, record.totals);
    agentTotals.costUsd += priced.costUsd;
    agentTotals.records++;
    if (!priced.priced) agentTotals.unpricedRecords++;
    agentTotals.sessionIds.add(record.sessionId);

    const modelKey = `${record.agent}\u0000${record.model}`;
    let modelTotals = byModel.get(modelKey);
    if (!modelTotals) {
      modelTotals = {
        agent: record.agent,
        model: record.model,
        totals: emptyTokenTotals(),
        totalTokens: 0,
        costUsd: 0,
        records: 0,
        unpricedRecords: 0,
      };
      byModel.set(modelKey, modelTotals);
    }
    addTokenTotals(modelTotals.totals, record.totals);
    modelTotals.costUsd += priced.costUsd;
    modelTotals.records++;
    if (!priced.priced) modelTotals.unpricedRecords++;
  }

  const agents: AgentUsageTotals[] = Array.from(byAgent.values())
    .map(({ sessionIds, ...rest }) => ({
      ...rest,
      totalTokens: totalTokens(rest.totals),
      sessions: sessionIds.size,
    }))
    .sort((a, b) => b.costUsd - a.costUsd || b.totalTokens - a.totalTokens);

  const models: ModelUsageTotals[] = Array.from(byModel.values())
    .map((m) => ({ ...m, totalTokens: totalTokens(m.totals) }))
    .sort((a, b) => b.costUsd - a.costUsd || b.totalTokens - a.totalTokens);

  return {
    generatedAt: new Date().toISOString(),
    days,
    resolution,
    buckets: Array.from(byBucket.values()).sort((a, b) => a.start.localeCompare(b.start)),
    totals: overall,
    totalTokens: totalTokens(overall),
    costUsd,
    cacheSavingsUsd,
    records: records.length,
    unpricedRecords,
    sessions: agents.reduce((sum, a) => sum + a.sessions, 0),
    agents,
    models,
    sources,
    scanDurationMs,
    // Opaque keys cover the full window; events are capped for heartbeat size.
    dedupeKeys: Array.from(dedupeKeys).sort().slice(0, 8_192),
    ...(events.length > 0 ? { events } : {}),
  };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export interface GetUsageSummaryOptions {
  /** Rolling window size in days. Defaults to 30. */
  days?: number;
  /** Restrict records before aggregation, for verified session attribution. */
  session?: { agent: UsageAgent; sessionId: string; sessionAliases?: readonly string[] };
  /** Override the source list (tests). */
  sources?: UsageSource[];
  /** Override the scan-cache directory (tests). */
  cacheDir?: string;
}

/**
 * Scan transcript sources once for the largest requested window, then derive
 * each window's summary from the shared record set. Avoids repeated directory
 * walks when the daemon publishes several cloud windows together.
 */
export async function getUsageSummaries(
  windows: readonly number[],
  options: Omit<GetUsageSummaryOptions, 'days'> = {},
): Promise<Record<string, UsageSummary>> {
  const startedAt = Date.now();
  const uniqueDays = [
    ...new Set(
      windows
        .map((days) => Math.min(Math.max(Math.floor(days), 1), 365))
        .filter((days) => days > 0),
    ),
  ].sort((a, b) => b - a);
  if (uniqueDays.length === 0) return {};

  const maxDays = uniqueDays[0]!;
  const sinceMs = startedAt - maxDays * 24 * 60 * 60 * 1000;
  const cacheDir = options.cacheDir ?? getConfigDir();
  const cachePath = join(cacheDir, SCAN_CACHE_FILE);

  const [rateTable, cache] = await Promise.all([
    loadModelRates({ cacheDir }),
    readScanCache(cachePath).catch((): ScanCache => ({ version: SCAN_CACHE_VERSION, files: {} })),
  ]);

  const sources = (options.sources ?? usageSources()).filter(
    (source) => !options.session || source.agent === options.session.agent,
  );
  const sourceStatuses: UsageSourceStatus[] = [];
  const changes = new Map<string, ScanCacheEntry | null>();
  const records: UsageRecord[] = [];
  const legacyCloudKeyGroups = new Map<string, UsageRecord[]>();

  for (const source of sources) {
    const unseen = new Set<string>();
    const root = join(source.dir, sep);
    let discoverSince = sinceMs;
    for (const [path, entry] of Object.entries(cache.files)) {
      if (!path.startsWith(root) || cacheAgent(entry) !== source.agent) continue;
      if (source.fileName ? basename(path) !== source.fileName : !path.endsWith('.jsonl')) continue;
      unseen.add(path);
      // Include cached older files in discovery, but not in this window's totals.
      if (entry.mtimeMs < discoverSince) discoverSince = entry.mtimeMs;
    }

    const discovered: CandidateFile[] = [];
    try {
      await walkJsonlFiles(source.dir, discoverSince, source.fileName, discovered);
    } catch (error) {
      const missing = (error as NodeJS.ErrnoException)?.code === 'ENOENT';
      sourceStatuses.push({
        agent: source.agent,
        path: source.dir,
        status: missing ? 'missing' : 'error',
        files: 0,
        ...(missing ? {} : { message: error instanceof Error ? error.message : String(error) }),
      });
      continue;
    }

    for (const file of discovered) unseen.delete(file.path);
    const candidates =
      discoverSince < sinceMs ? discovered.filter((file) => file.mtimeMs >= sinceMs) : discovered;
    candidates.sort((a, b) => a.path.localeCompare(b.path));
    let failedFiles = 0;
    for (const file of candidates) {
      const cached = cache.files[file.path];
      const owner = cacheAgent(cached);
      let fileRecords: UsageRecord[];
      if (
        cached &&
        owner === source.agent &&
        cached.size === file.size &&
        cached.mtimeMs === file.mtimeMs
      ) {
        fileRecords = cached.records;
      } else {
        try {
          fileRecords = await parseTranscriptFile(source.agent, file.path);
        } catch {
          // Vanished or unreadable after discovery: totals omit this file.
          failedFiles++;
          continue;
        }
        if (!owner || owner === source.agent) {
          changes.set(file.path, {
            agent: source.agent,
            size: file.size,
            mtimeMs: file.mtimeMs,
            records: fileRecords,
          });
        }
      }

      for (const [recordIndex, record] of fileRecords.entries()) {
        if (record.timestampMs < sinceMs || record.timestampMs > startedAt + 60_000) continue;
        const sourcePosition = `${relative(source.dir, file.path).replaceAll('\\', '/')}:${record.cloudSourcePosition ?? recordIndex + 1}`;
        const preserveLegacyIdentity =
          record.preserveLegacyCloudKey === true || record.dedupeKey === null;
        if (preserveLegacyIdentity) {
          const legacyKey = legacyCloudDedupeKey(record);
          const group = legacyCloudKeyGroups.get(legacyKey);
          if (group) group.push(record);
          else legacyCloudKeyGroups.set(legacyKey, [record]);
        } else {
          record.cloudDedupeKey = boundedCloudDedupeKey(record, sourcePosition);
        }
        // Defer dedupe until each window is derived so a key that only collides
        // with an out-of-window older record still counts in smaller windows.
        records.push(record);
      }
    }

    if (!failedFiles && unseen.size) {
      // Recheck in bounded batches: a skipped symlink or failed stat isn't a removal.
      const paths = [...unseen];
      for (let start = 0; start < paths.length; start += PRUNE_BATCH_SIZE) {
        const batch = paths.slice(start, start + PRUNE_BATCH_SIZE);
        const results = await Promise.allSettled(batch.map((path) => lstat(path)));
        for (const [index, path] of batch.entries()) {
          const result = results[index];
          if (result?.status === 'rejected' && result.reason?.code === 'ENOENT')
            changes.set(path, null);
        }
      }
    }

    sourceStatuses.push({
      agent: source.agent,
      path: source.dir,
      status: 'scanned',
      files: candidates.length,
      ...(failedFiles ? { failedFiles } : {}),
    });
  }

  for (const [legacyKey, group] of legacyCloudKeyGroups) {
    const fingerprintOccurrences = new Map<string, number>();
    for (const record of group) {
      const fingerprint = boundedCloudDedupeKey(record);
      const occurrence = fingerprintOccurrences.get(fingerprint) ?? 0;
      fingerprintOccurrences.set(fingerprint, occurrence + 1);
      record.cloudLegacyDedupeKey = legacyKey;
      record.cloudDedupeKey =
        record.dedupeKey ??
        boundedCloudDedupeKey(record, `legacy:${legacyKey}:${fingerprint}:${occurrence}`);
    }
  }

  try {
    await persistScanCache(cachePath, cache, changes);
  } catch {
    // Read-only config dir: totals still work, rescans just reparse.
  }

  const scanDurationMs = Date.now() - startedAt;
  const summaries: Record<string, UsageSummary> = {};
  for (const days of uniqueDays) {
    const windowSinceMs = startedAt - days * 24 * 60 * 60 * 1000;
    const seenDedupeKeys = new Set<string>();
    const windowRecords: UsageRecord[] = [];
    for (const record of records) {
      if (record.timestampMs < windowSinceMs) continue;
      if (
        options.session &&
        (record.agent !== options.session.agent ||
          ![options.session.sessionId, ...(options.session.sessionAliases ?? [])].includes(
            record.sessionId,
          ))
      )
        continue;
      if (record.dedupeKey !== null) {
        if (seenDedupeKeys.has(record.dedupeKey)) continue;
        seenDedupeKeys.add(record.dedupeKey);
      }
      windowRecords.push(record);
    }
    summaries[String(days)] = aggregate(
      windowRecords,
      rateTable,
      sourceStatuses,
      days,
      scanDurationMs,
    );
  }
  return summaries;
}

export async function getUsageSummary(options: GetUsageSummaryOptions = {}): Promise<UsageSummary> {
  const days = Math.min(Math.max(Math.floor(options.days ?? DEFAULT_USAGE_DAYS), 1), 365);
  const summaries = await getUsageSummaries([days], options);
  return summaries[String(days)]!;
}
