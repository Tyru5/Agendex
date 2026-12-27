import { statSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  createPlanAnnotationRecord,
  type CreatePlanAnnotationInput,
  type PlanAnnotationRecord,
  type PlanAnnotationStatus,
} from '../annotations.ts';
import { getConfigDir } from '../config.ts';

interface AnnotationStoreFile {
  version: 1;
  annotationsByPlanId: Record<string, PlanAnnotationRecord[]>;
}

type StoreMutationResult<T> = {
  changed: boolean;
  value: T;
};

let mutationQueue: Promise<void> = Promise.resolve();

// Keep at most one parsed snapshot. Larger files still work, but aren't retained.
const MAX_CACHED_STORE_BYTES = 16 * 1024 * 1024;
let readCache: { key: string; store: AnnotationStoreFile } | undefined;

function storePath(): string {
  return join(getConfigDir(), 'plan-annotations.json');
}

function storeKey(path: string): string | undefined {
  const file = statSync(path, { bigint: true, throwIfNoEntry: false });
  if (!file) return undefined;
  // Atomic replacements can preserve size and modification time.
  return `${path}\0${file.dev}:${file.ino}:${file.size}:${file.mtimeNs}:${file.ctimeNs}`;
}

async function loadStore(mode: 'read' | 'mutate'): Promise<AnnotationStoreFile> {
  const path = storePath();
  try {
    const key = storeKey(path);
    if (mode === 'read' && key && readCache?.key === key) return readCache.store;
    readCache = undefined;
    if (!key) return { version: 1, annotationsByPlanId: {} };

    const raw = await readFile(path, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<AnnotationStoreFile>;
    const store: AnnotationStoreFile = {
      version: 1,
      annotationsByPlanId: parsed.annotationsByPlanId ?? {},
    };
    if (
      mode === 'read' &&
      Buffer.byteLength(raw) <= MAX_CACHED_STORE_BYTES &&
      key === storeKey(path)
    ) {
      readCache = { key, store };
    }
    return store;
  } catch {
    readCache = undefined;
    return { version: 1, annotationsByPlanId: {} };
  }
}

async function saveStore(store: AnnotationStoreFile): Promise<void> {
  await mkdir(getConfigDir(), { recursive: true });
  const path = storePath();
  const tempPath = `${path}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(tempPath, JSON.stringify(store, null, 2), 'utf-8');
  await rename(tempPath, path);
}

async function mutateStore<T>(
  mutate: (store: AnnotationStoreFile) => StoreMutationResult<T> | Promise<StoreMutationResult<T>>,
): Promise<T> {
  const run = mutationQueue.then(async () => {
    const store = await loadStore('mutate');
    const result = await mutate(store);
    if (result.changed) await saveStore(store);
    return result.value;
  });

  mutationQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function listPlanAnnotations(planId: string): Promise<PlanAnnotationRecord[]> {
  await mutationQueue;
  const store = await loadStore('read');
  const annotations = store.annotationsByPlanId[planId];
  return Array.isArray(annotations) ? structuredClone(annotations) : [];
}

export async function createPlanAnnotation(
  planId: string,
  input: CreatePlanAnnotationInput,
): Promise<PlanAnnotationRecord> {
  return mutateStore((store) => {
    const annotation = {
      ...createPlanAnnotationRecord(input),
      planId,
    };
    store.annotationsByPlanId[planId] = [...(store.annotationsByPlanId[planId] ?? []), annotation];
    return { changed: true, value: annotation };
  });
}

export async function updatePlanAnnotationStatus({
  planId,
  annotationId,
  status,
  writebackId,
}: {
  planId: string;
  annotationId: string;
  status?: PlanAnnotationStatus;
  writebackId?: string;
}): Promise<PlanAnnotationRecord | null> {
  return mutateStore((store) => {
    const annotations = store.annotationsByPlanId[planId] ?? [];
    const index = annotations.findIndex((annotation) => annotation.id === annotationId);
    if (index === -1) return { changed: false, value: null };

    const existing = annotations[index];
    if (!existing) return { changed: false, value: null };

    const hasStatus = status !== undefined;
    const hasWritebackId = writebackId !== undefined;
    if (!hasStatus && !hasWritebackId) return { changed: false, value: existing };

    const now = Date.now();
    const nextStatus = status ?? existing.status;
    const nextSubmittedAt =
      status === 'submitted' ? now : status === 'open' ? undefined : existing.submittedAt;
    const nextWritebackId =
      status === 'open' ? undefined : hasWritebackId ? writebackId : existing.writebackId;
    const updated: PlanAnnotationRecord = {
      ...existing,
      status: nextStatus,
      updatedAt: now,
      submittedAt: nextSubmittedAt,
      resolvedAt: hasStatus ? (status === 'resolved' ? now : undefined) : existing.resolvedAt,
      writebackId: nextWritebackId,
    };
    annotations[index] = updated;
    store.annotationsByPlanId[planId] = annotations;
    return { changed: true, value: updated };
  });
}

export async function deletePlanAnnotation(planId: string, annotationId: string): Promise<boolean> {
  return mutateStore((store) => {
    const annotations = store.annotationsByPlanId[planId] ?? [];
    const updated = annotations.filter((annotation) => annotation.id !== annotationId);
    if (updated.length === annotations.length) return { changed: false, value: false };
    store.annotationsByPlanId[planId] = updated;
    return { changed: true, value: true };
  });
}
