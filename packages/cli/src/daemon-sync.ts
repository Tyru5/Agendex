import type { SyncPlanPayload, SyncPlanResult } from './api.ts';
import { computePayloadHash } from './sync-cache.ts';

export const DEFAULT_LIVE_SESSION_POLL_MS = 2_000;
export const DEFAULT_SYNC_RESCAN_INTERVAL_MS = 60_000;
export const DEFAULT_WATCHER_REFRESH_INTERVAL_MS = 300_000;
export const SYNC_RETRY_DELAYS_MS = [2_000, 8_000, 30_000] as const;
export const SYNC_MAX_RETRIES = SYNC_RETRY_DELAYS_MS.length;

export function parseEnvMs(name: string, defaultMs: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return defaultMs;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return defaultMs;
  return parsed;
}

/**
 * Build order for sync payloads. Metadata-only changes, such as restoring a hidden
 * plan, keep the source updatedAt, so equal timestamps fall back to build order.
 */
export function createSyncPayloadOrder() {
  let next = 0;
  const sequences = new WeakMap<SyncPlanPayload, number>();
  const sequenceOf = (payload: SyncPlanPayload): number => {
    let sequence = sequences.get(payload);
    if (sequence === undefined) {
      sequence = ++next;
      sequences.set(payload, sequence);
    }
    return sequence;
  };
  return {
    sequenceOf,
    /** True when `payload` is not newer than `reference` (an already queued or synced payload). */
    isSuperseded(
      payload: SyncPlanPayload,
      reference: { updatedAt?: number; sequence: number } | undefined,
    ): boolean {
      if (!reference || payload.updatedAt === undefined || reference.updatedAt === undefined)
        return false;
      if (reference.updatedAt !== payload.updatedAt) return reference.updatedAt > payload.updatedAt;
      return reference.sequence >= sequenceOf(payload);
    },
  };
}

/** Replacing a pending plan keeps its first position in the batch. */
export function createSyncQueue(order: ReturnType<typeof createSyncPayloadOrder>) {
  const pending = new Map<string, SyncPlanPayload>();
  return {
    get size() {
      return pending.size;
    },
    push(payload: SyncPlanPayload) {
      // Stamp on first sight so delayed retries keep their original build order.
      order.sequenceOf(payload);
      const existing = pending.get(payload.localPlanId);
      if (
        existing &&
        order.isSuperseded(payload, {
          updatedAt: existing.updatedAt,
          sequence: order.sequenceOf(existing),
        })
      ) {
        return;
      }
      pending.set(payload.localPlanId, payload);
    },
    discardAdjacentDuplicate(payload: SyncPlanPayload) {
      const next = pending.values().next().value;
      // Wire equality matters: the persistent cache omits Git branch and commit.
      if (
        next?.localPlanId !== payload.localPlanId ||
        JSON.stringify(next) !== JSON.stringify(payload)
      )
        return undefined;
      pending.delete(payload.localPlanId);
      return next;
    },
    drain() {
      const batch = [...pending.values()];
      pending.clear();
      return batch;
    },
    clear() {
      pending.clear();
    },
  };
}

export function payloadNeedsSync(payload: SyncPlanPayload, cache: Record<string, string>): boolean {
  return cache[payload.localPlanId] !== computePayloadHash(payload);
}

export function filterPayloadsNeedingSync(
  payloads: SyncPlanPayload[],
  cache: Record<string, string>,
): SyncPlanPayload[] {
  return payloads.filter((payload) => payloadNeedsSync(payload, cache));
}

export interface SyncRetryEntry {
  payload: SyncPlanPayload;
  attempt: number;
  retryAt: number;
}

export function nextRetryDelayMs(attempt: number): number | undefined {
  return SYNC_RETRY_DELAYS_MS[attempt];
}

export function createSyncRetry(
  payload: SyncPlanPayload,
  attempt: number,
  now: number,
  subscriptionRequired = false,
): SyncRetryEntry | undefined {
  let delay = nextRetryDelayMs(attempt);
  const session = payload.metadata?.plannotator;
  if (
    subscriptionRequired &&
    attempt === SYNC_MAX_RETRIES &&
    session &&
    typeof session === 'object' &&
    'kind' in session &&
    session.kind === 'live-session' &&
    'liveness' in session &&
    session.liveness === 'ended'
  ) {
    // A rescan cannot rebuild an ending. Give it one final chance without
    // restarting the retry cycle and retaining every vanished review forever.
    delay = DEFAULT_SYNC_RESCAN_INTERVAL_MS;
  }
  if (delay === undefined) return undefined;
  return { payload, attempt: attempt + 1, retryAt: now + delay };
}

/**
 * One sync attempt that never throws. `syncPlan` rejects on socket errors and
 * when the daemon is logged out; reporting those as a failed result sends them
 * through the retry backoff instead of an immediate requeue (a hot loop).
 * A 401 gets one token refresh and a second attempt.
 */
export async function attemptPlanSync(
  payload: SyncPlanPayload,
  deps: {
    syncPlan: (payload: SyncPlanPayload) => Promise<SyncPlanResult>;
    refreshToken: () => Promise<boolean>;
  },
): Promise<SyncPlanResult> {
  try {
    let result = await deps.syncPlan(payload);
    if (!result.ok && result.error?.includes('401') && (await deps.refreshToken())) {
      result = await deps.syncPlan(payload);
    }
    return result;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
