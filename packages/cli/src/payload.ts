import { basename, resolve } from 'node:path';
import {
  computePlanSyncIdentity,
  getPlanGitContext,
  hashPath,
  resolvePlanRepoRoot,
  type Plan,
  type PlanGitContext,
} from '@agendex/shared';
import type { SyncPlanPayload } from './api.ts';
import { computePayloadHash } from './sync-cache.ts';

const SYNC_METADATA_KEY = 'agendexSync';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function gitContextSyncDisabled(): boolean {
  return process.env.AGENDEX_DISABLE_GIT_CONTEXT === '1';
}

/**
 * Sync-time git enrichment: capture the workspace's repo/branch/commit into
 * `metadata.git` so the cloud can link plans to the code that implemented
 * them. Adapter-provided `metadata.git` (none today) is never overwritten.
 * Disable with `AGENDEX_DISABLE_GIT_CONTEXT=1`.
 */
function withGitMetadata(
  metadata: Record<string, unknown>,
  plan: { workspace?: string; filePath?: string },
): Record<string, unknown> {
  if (gitContextSyncDisabled() || isRecord(metadata.git)) return metadata;
  let git: PlanGitContext | null;
  try {
    git = getPlanGitContext(plan);
  } catch {
    return metadata;
  }
  if (!git) return metadata;
  return { ...metadata, git };
}

function withSyncDeviceMetadata(
  metadata: Record<string, unknown>,
  deviceId: string | undefined,
  hostname: string | undefined,
  ipAddress: string | undefined,
): Record<string, unknown> {
  if (!deviceId && !hostname && !ipAddress) return metadata;
  const existing = isRecord(metadata[SYNC_METADATA_KEY]) ? metadata[SYNC_METADATA_KEY] : {};
  return {
    ...metadata,
    [SYNC_METADATA_KEY]: {
      ...existing,
      ...(deviceId !== undefined && { deviceId }),
      ...(hostname !== undefined && { hostname }),
      ...(ipAddress !== undefined && { ipAddress }),
    },
  };
}

export interface FileUploadParseResult {
  title: string;
  agent: string;
  /** Body content with any leading YAML frontmatter stripped. */
  body: string;
}

/**
 * Parse a standalone Markdown plan file the same way the shared generic-markdown
 * adapter does: title from the first `# heading` (else filename), agent from
 * `agent:` frontmatter when no override is provided (else the override, else `uploaded`).
 */
export function parseUploadFile(
  filePath: string,
  content: string,
  agentOverride?: string,
): FileUploadParseResult {
  const fmMatch = content.match(/^---\s*\n([\s\S]*?)\n---\s*\n/);

  const override = agentOverride?.trim();
  let agent = override || 'uploaded';
  if (!override && fmMatch) {
    const agentLine = fmMatch[1]?.match(/^agent:[ \t]*(\S.*)$/m);
    if (agentLine?.[1]) agent = agentLine[1].trim();
  }

  const body = fmMatch ? content.slice(fmMatch[0].length) : content;
  const titleMatch = body.match(/^#\s+(.+)/m);
  const title = titleMatch?.[1]?.trim() || basename(filePath).replace(/\.md$/i, '') || 'Untitled';

  return { title, agent, body };
}

export interface FileToSyncPayloadOptions {
  agentOverride?: string;
  deviceId?: string;
  hostname?: string;
  ipAddress?: string;
  createdAt?: number;
  updatedAt?: number;
}

/**
 * Build a sync payload for a single standalone Markdown file (the `upload`
 * command). The localPlanId is a hash of the absolute file path so that
 * re-uploading the same file upserts the same cloud plan instead of duplicating.
 */
export function fileToSyncPayload(
  filePath: string,
  content: string,
  options: FileToSyncPayloadOptions = {},
): SyncPlanPayload {
  const absolutePath = resolve(filePath);
  const { title, agent, body } = parseUploadFile(absolutePath, content, options.agentOverride);
  const now = Date.now();

  const localPlanId = hashPath(absolutePath);
  const workspace = resolvePlanRepoRoot({ filePath: absolutePath }) ?? undefined;
  const metadata = { uploaded: true, userCreated: true, planValueOverride: 'manual' };
  const identity = computePlanSyncIdentity({
    agent,
    title,
    content: body,
    format: 'md',
    filePath: absolutePath,
    workspace,
    metadata,
  });

  return {
    localPlanId,
    agent,
    title,
    content: body,
    format: 'md',
    filePath: absolutePath,
    workspace,
    metadata: withSyncDeviceMetadata(
      withGitMetadata(metadata, { filePath: absolutePath, workspace }),
      options.deviceId,
      options.hostname,
      options.ipAddress,
    ),
    createdAt: options.createdAt ?? now,
    updatedAt: options.updatedAt ?? now,
    ...identity,
  };
}

function planSyncFields(
  plan: Plan,
  deviceId?: string,
  hostname?: string,
  ipAddress?: string,
): SyncPlanPayload {
  return {
    localPlanId: plan.id,
    agent: plan.agent,
    title: plan.title,
    content: plan.content,
    format: plan.format,
    filePath: plan.filePath,
    workspace: plan.workspace,
    metadata: withSyncDeviceMetadata(
      withGitMetadata(plan.metadata, plan),
      deviceId,
      hostname,
      ipAddress,
    ),
    createdAt: plan.createdAt.getTime(),
    updatedAt: plan.updatedAt.getTime(),
  };
}

export function planToSyncPayload(
  plan: Plan,
  deviceId?: string,
  hostname?: string,
  ipAddress?: string,
): SyncPlanPayload {
  return {
    ...planSyncFields(plan, deviceId, hostname, ipAddress),
    ...computePlanSyncIdentity(plan),
  };
}

// With periodic scans disabled the previous store can outlive the indexed plans.
const MAX_RESCAN_CHARS = 24 * 1024 * 1024;
type Snapshot = Omit<SyncPlanPayload, 'metadata'> & { metadata: string };

function matchesSnapshot(previous: Snapshot, current: Snapshot): boolean {
  // Compare every input, including the raw text (the identity hash normalizes whitespace).
  let key: keyof Snapshot;
  for (key in current) {
    if (current[key] !== previous[key]) return false;
  }
  return true;
}

function snapshotChars(snapshot: Snapshot): number {
  let chars = 0;
  for (const value of Object.values(snapshot)) {
    if (typeof value === 'string') chars += value.length;
  }
  return chars;
}

/** Only for complete store snapshots: replacing the map releases removed plans. */
export function createRescanFilter(deviceId: string | undefined, hostname: string) {
  type Entry = { snapshot: Snapshot; hash: string; chars: number };
  let previous = new Map<string, Entry>();
  return (plans: Plan[], cache: Record<string, string>, ipAddress?: string) => {
    const next = new Map<string, Entry>();
    let remaining = MAX_RESCAN_CHARS;
    const changed: SyncPlanPayload[] = [];
    for (const plan of plans) {
      const payload = planSyncFields(plan, deviceId, hostname, ipAddress);
      const snapshot = { ...payload, metadata: JSON.stringify(payload.metadata) };
      let entry = previous.get(plan.id);
      const acknowledged = cache[plan.id];
      if (entry && entry.hash === acknowledged && matchesSnapshot(entry.snapshot, snapshot)) {
        // A reparse can return equal text in a new string. Keep only the current one.
        entry.snapshot.content = plan.content;
      } else {
        // Identity uses the original plan, never the Git or device enrichment.
        Object.assign(payload, computePlanSyncIdentity(plan));
        if (computePayloadHash(payload) !== acknowledged) {
          changed.push(payload);
          continue;
        }
        if (snapshot.metadata.length > 2048) continue;
        entry = { snapshot, hash: acknowledged, chars: snapshotChars(snapshot) };
      }

      if (entry.chars <= remaining) {
        remaining -= entry.chars;
        next.set(plan.id, entry);
      }
    }
    previous = next;
    return changed;
  };
}
