import { afterEach, expect, spyOn, test } from 'bun:test';
import { mkdtemp, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createPlanAnnotation,
  deletePlanAnnotation,
  listPlanAnnotations,
  updatePlanAnnotationStatus,
} from './annotation-store.ts';

const originalConfigDir = process.env.AGENDEX_CONFIG_DIR;
let tempRoot: string | undefined;

async function useTempConfigDir(): Promise<string> {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-annotations-'));
  process.env.AGENDEX_CONFIG_DIR = join(tempRoot, '.agendex-test');
  return process.env.AGENDEX_CONFIG_DIR;
}

afterEach(async () => {
  if (originalConfigDir === undefined) delete process.env.AGENDEX_CONFIG_DIR;
  else process.env.AGENDEX_CONFIG_DIR = originalConfigDir;

  if (tempRoot) {
    await rm(tempRoot, { recursive: true, force: true });
    tempRoot = undefined;
  }
});

test('concurrent annotation creates do not overwrite each other', async () => {
  await useTempConfigDir();

  await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      createPlanAnnotation('plan-1', {
        type: 'comment',
        body: `Comment ${index}`,
        anchor: { quote: `Quote ${index}` },
      }),
    ),
  );

  const annotations = await listPlanAnnotations('plan-1');

  expect(annotations).toHaveLength(20);
  expect(new Set(annotations.map((annotation) => annotation.body)).size).toBe(20);
});

test('annotation list reads wait for queued creates', async () => {
  await useTempConfigDir();

  const createPromise = createPlanAnnotation('plan-1', {
    type: 'comment',
    body: 'Queued write',
    anchor: { quote: 'Queued' },
  });

  const annotations = await listPlanAnnotations('plan-1');
  const created = await createPromise;

  expect(annotations.map((annotation) => annotation.id)).toContain(created.id);
});

test('lists share one parse across plans but return detached records and anchors', async () => {
  await useTempConfigDir();
  const input = { type: 'comment', body: 'Original', anchor: { quote: 'Text' } } as const;
  const created = await createPlanAnnotation('a', input);
  await createPlanAnnotation('b', { ...input, body: 'Other plan' });

  const parse = spyOn(JSON, 'parse');
  const originalStoreParses = () => parse.mock.calls.filter(([raw]) => raw.includes(created.id));
  try {
    const first = await listPlanAnnotations('a');
    const record = first.pop();
    if (!record) throw new Error('Missing annotation');
    record.body = 'Changed';
    record.anchor.quote = 'Changed';
    expect((await listPlanAnnotations('b'))[0]?.body).toBe('Other plan');
    expect(await listPlanAnnotations('a')).toEqual([created]);
    expect(originalStoreParses()).toHaveLength(1);

    const deletion = deletePlanAnnotation('a', created.id);
    expect(await listPlanAnnotations('a')).toEqual([]);
    expect(await deletion).toBe(true);
    expect(originalStoreParses()).toHaveLength(2); // Mutations must reread the file.
  } finally {
    parse.mockRestore();
  }
});

test('same-size atomic replacements with matching mtime are visible to reads and writes', async () => {
  const dir = await useTempConfigDir();
  const file = join(dir, 'plan-annotations.json');
  const input = { type: 'comment', body: 'First', anchor: { quote: 'Text' } } as const;
  await createPlanAnnotation('a', input);
  const raw = await readFile(file, 'utf8');
  const time = new Date('2025-01-01T00:00:00Z');
  await utimes(file, time, time);
  expect((await listPlanAnnotations('a'))[0]?.body).toBe('First');

  async function replaceStore(body: string) {
    await writeFile(`${file}.tmp`, raw.replace('First', body));
    await utimes(`${file}.tmp`, time, time);
    await rename(`${file}.tmp`, file);
  }
  await replaceStore('Other');
  expect((await listPlanAnnotations('a'))[0]?.body).toBe('Other');
  await replaceStore('Third');
  await createPlanAnnotation('b', input);
  expect((await listPlanAnnotations('a'))[0]?.body).toBe('Third');
});

test('lists follow config changes, deletion, and recovery from malformed JSON', async () => {
  const dir = await useTempConfigDir();
  const file = join(dir, 'plan-annotations.json');
  const input = { type: 'comment', body: 'Original', anchor: { quote: 'Text' } } as const;
  const created = await createPlanAnnotation('a', input);
  const raw = await readFile(file, 'utf8');
  expect(await listPlanAnnotations('a')).toEqual([created]);
  process.env.AGENDEX_CONFIG_DIR = join(dir, 'other');
  expect(await listPlanAnnotations('a')).toEqual([]);
  process.env.AGENDEX_CONFIG_DIR = dir;
  expect(await listPlanAnnotations('a')).toEqual([created]);
  await writeFile(file, '{broken');
  expect(await listPlanAnnotations('a')).toEqual([]);
  await writeFile(file, raw);
  expect(await listPlanAnnotations('a')).toEqual([created]);
  await rm(file);
  expect(await listPlanAnnotations('a')).toEqual([]);
});

test('annotation updates allow writeback without status', async () => {
  await useTempConfigDir();

  const annotation = await createPlanAnnotation('plan-1', {
    type: 'comment',
    body: 'Needs tests',
    anchor: { quote: 'Tests' },
  });

  const updated = await updatePlanAnnotationStatus({
    planId: 'plan-1',
    annotationId: annotation.id,
    writebackId: 'writeback-1',
  });

  expect(updated).toMatchObject({
    id: annotation.id,
    status: 'open',
    writebackId: 'writeback-1',
  });
});

test('reopened annotations clear resolvedAt in the local store', async () => {
  await useTempConfigDir();

  const annotation = await createPlanAnnotation('plan-1', {
    type: 'comment',
    body: 'Needs tests',
    anchor: { quote: 'Tests' },
  });
  const resolved = await updatePlanAnnotationStatus({
    planId: 'plan-1',
    annotationId: annotation.id,
    status: 'resolved',
  });

  expect(resolved?.resolvedAt).toBeNumber();

  const reopened = await updatePlanAnnotationStatus({
    planId: 'plan-1',
    annotationId: annotation.id,
    status: 'open',
  });

  expect(reopened?.status).toBe('open');
  expect(reopened?.resolvedAt).toBeUndefined();
});

test('reopened submitted annotations clear submission metadata in the local store', async () => {
  await useTempConfigDir();

  const annotation = await createPlanAnnotation('plan-1', {
    type: 'comment',
    body: 'Needs tests',
    anchor: { quote: 'Tests' },
  });
  const submitted = await updatePlanAnnotationStatus({
    planId: 'plan-1',
    annotationId: annotation.id,
    status: 'submitted',
    writebackId: 'writeback-1',
  });

  expect(submitted?.submittedAt).toBeNumber();
  expect(submitted?.writebackId).toBe('writeback-1');

  const reopened = await updatePlanAnnotationStatus({
    planId: 'plan-1',
    annotationId: annotation.id,
    status: 'open',
  });

  expect(reopened?.status).toBe('open');
  expect(reopened?.submittedAt).toBeUndefined();
  expect(reopened?.writebackId).toBeUndefined();
});
