import { afterAll, beforeAll, expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import {
  getActiveAdapters,
  setActiveAdapters,
  getAll,
  getIndexableById,
  getIndexablePlans,
  loadConfig,
  saveConfig,
  scan,
  rescanFile,
  setOnPlansChanged,
  searchPlans,
} from '@agendex/shared';
import { plans } from './plans.ts';

let root: string;
let hiddenId: string;
let filePath: string;
let visibleId: string;
let authenticated: Hono;
let token: string;
const original = {
  home: process.env.AGENDEX_HOME,
  config: process.env.AGENDEX_CONFIG_DIR,
  adapters: getActiveAdapters(),
};
let notifications = 0;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'agendex-hidden-route-'));
  process.env.AGENDEX_HOME = root;
  process.env.AGENDEX_CONFIG_DIR = join(root, 'config');
  const dir = join(root, 'plans');
  await mkdir(dir);
  filePath = join(dir, 'hidden.md');
  await writeFile(filePath, '# Hidden draft');
  await writeFile(
    join(dir, 'visible.md'),
    '# Visible plan\n## Steps\n1. Add handler.\n2. Run tests.',
  );
  await utimes(join(dir, 'visible.md'), 1_750_000_000, 1_750_000_000);
  saveConfig({ configVersion: 7, enabledAdapters: [], customPlanDirs: [dir] });
  setActiveAdapters([]);
  setOnPlansChanged(() => {
    notifications += 1;
  });
  await scan();
  hiddenId = getAll().find((plan) => plan.filePath === filePath)?.id ?? '';
  visibleId = getIndexablePlans()[0]?.id ?? '';
  expect(hiddenId).not.toBe('');
  expect(visibleId).not.toBe('');
  // Mount exactly the production auth middleware, not a test substitute.
  const auth = await import('../auth.ts');
  token = auth.AUTH_TOKEN;
  authenticated = new Hono();
  authenticated.use('/api/*', auth.authMiddleware);
  authenticated.route('/api/v1', plans);
});
afterAll(async () => {
  setActiveAdapters(original.adapters);
  setOnPlansChanged(() => {});
  if (original.home === undefined) delete process.env.AGENDEX_HOME;
  else process.env.AGENDEX_HOME = original.home;
  if (original.config === undefined) delete process.env.AGENDEX_CONFIG_DIR;
  else process.env.AGENDEX_CONFIG_DIR = original.config;
  await rm(root, { recursive: true, force: true });
});
function call(path: string, init: RequestInit = {}) {
  return authenticated.request(`/api/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
}

test('only an authenticated, unchanged plan page can be reused', async () => {
  const first = await call('/plans');
  expect(first.status).toBe(200);
  expect(first.headers.get('content-type')).toBe('application/json');
  expect(first.headers.get('cache-control')).toContain('no-store');
  const etag = first.headers.get('etag');
  if (!etag) throw new Error('missing plan list validator');
  const headers = { 'If-None-Match': etag };
  const unauthorized = await authenticated.request('/api/v1/plans', { headers });
  expect(unauthorized.status).toBe(401);
  expect(unauthorized.headers.has('etag')).toBe(false);

  for (const condition of [etag, `"old", W/${etag}`, '*']) {
    const same = await call('/plans', { headers: { 'If-None-Match': condition } });
    expect(same.status).toBe(304);
    expect(same.headers.get('etag')).toBe(etag);
    expect(same.headers.get('cache-control')).toContain('no-store');
    expect(await same.text()).toBe('');
  }
  // The same rows with different pagination metadata are a different response.
  expect((await call('/plans?limit=1', { headers })).status).toBe(200);
  expect((await call('/plans?agent=missing', { headers })).status).toBe(200);

  const [visible] = (await first.json()).plans;
  const path = join(root, 'plans', 'visible.md');
  const edited = visible.content.replace('Add handler', 'Fix handler');
  await writeFile(path, edited);
  const mtime = new Date(visible.updatedAt);
  await utimes(path, mtime, mtime);
  await rescanFile(path);
  const changed = await call('/plans', { headers });
  expect(changed.status).toBe(200);
  expect(changed.headers.get('etag')).not.toBe(etag);
  expect((await changed.json()).plans[0]).toMatchObject({
    content: edited,
    updatedAt: visible.updatedAt,
  });
});

test('hidden list/detail/recovery require auth and normal endpoints retain hiding', async () => {
  for (const path of [
    '/hidden-plans',
    `/hidden-plans/${hiddenId}`,
    `/hidden-plans/${hiddenId}/override`,
  ]) {
    expect(
      (
        await authenticated.request(`/api/v1${path}`, {
          method: path.endsWith('/override') ? 'PUT' : 'GET',
        })
      ).status,
    ).toBe(401);
  }
  const response = await call('/hidden-plans');
  const body = await response.json();
  expect(body.total).toBe(1);
  expect(body.hiddenCount).toBe(1);
  expect(body.plans[0].assessment.reasons).toEqual(['heading-only']);
  expect(body.plans[0].assessment.signals).toContain('negative:heading-only');
  expect(body.plans[0].content).toBeUndefined();
  const detail = await (await call(`/hidden-plans/${hiddenId}`)).json();
  expect(detail.plan.content).toBe('# Hidden draft');
  expect(detail.check.verificationDetected).toBe(false);
  for (const suffix of ['', '/raw', '/check', '/receipt', '/annotations']) {
    expect((await call(`/plans/${hiddenId}${suffix}`)).status).toBe(404);
  }
  expect(getIndexableById(hiddenId)).toBeUndefined();
  expect(searchPlans(getAll(), 'Hidden draft')).toEqual([]);
  expect((await call(`/hidden-plans/${visibleId}`)).status).toBe(404);
  expect((await call('/hidden-plans/stale')).status).toBe(404);
  for (const query of [
    'limit=0',
    'limit=101',
    'limit=NaN',
    'offset=-1',
    'offset=9007199254740992',
    'cursor=bad',
    'cursor=12:',
  ]) {
    expect((await call(`/hidden-plans?${query}`)).status).toBe(400);
  }
  for (const body of [{ restore: 'true' }, {}, { restore: null }]) {
    expect(
      (
        await call(`/hidden-plans/${hiddenId}/override`, {
          method: 'PUT',
          body: JSON.stringify(body),
        })
      ).status,
    ).toBe(400);
  }
});

test('restore and undo persist across rescan without rewriting sources, and emit list updates', async () => {
  const before = notifications;
  const restored = await call(`/hidden-plans/${hiddenId}/override`, {
    method: 'PUT',
    body: JSON.stringify({ restore: true }),
  });
  expect(restored.status).toBe(200);
  expect((await restored.json()).hidden).toBe(false);
  expect(getIndexableById(hiddenId)?.metadata.planValueOverride).toBe('manual');
  expect(loadConfig()?.planValueOverrides?.[hiddenId]).toBe(filePath);
  expect(await readFile(filePath, 'utf8')).toBe('# Hidden draft');
  expect((await (await call('/hidden-plans')).json()).hiddenCount).toBe(0);
  expect(notifications).toBeGreaterThan(before);
  await rescanFile(filePath);
  await scan();
  expect(getIndexableById(hiddenId)?.content).toBe('# Hidden draft');
  expect((await (await call('/plans')).json()).total).toBe(2);
  const recovered = await (await call(`/hidden-plans/${hiddenId}`)).json();
  expect(recovered.plan.metadata.localPlanValueOverride).toBe(true);
  expect(recovered.assessment.reasons).toEqual(['heading-only']);
  expect(recovered.assessment.signals).not.toContain('metadata:manual-value-override');
  const reverted = await call(`/hidden-plans/${hiddenId}/override`, {
    method: 'PUT',
    body: JSON.stringify({ restore: false }),
  });
  expect((await reverted.json()).hidden).toBe(true);
  await scan();
  expect(getIndexableById(hiddenId)).toBeUndefined();
  expect(loadConfig()?.planValueOverrides?.[hiddenId]).toBeUndefined();
  expect((await (await call('/hidden-plans')).json()).hiddenCount).toBe(1);
  expect((await (await call('/plans')).json()).total).toBe(1);
  await rm(filePath);
  expect(
    (
      await call(`/hidden-plans/${hiddenId}/override`, {
        method: 'PUT',
        body: JSON.stringify({ restore: true }),
      })
    ).status,
  ).toBe(404);
  expect((await call(`/hidden-plans/${hiddenId}`)).status).toBe(404);
});

test('undo restore reclassifies improved content instead of forcing it hidden', async () => {
  await writeFile(filePath, '# Hidden draft');
  await scan();
  expect(
    (
      await call(`/hidden-plans/${hiddenId}/override`, {
        method: 'PUT',
        body: JSON.stringify({ restore: true }),
      })
    ).status,
  ).toBe(200);
  await writeFile(
    filePath,
    '# Improved draft\n## Steps\n1. Add a handler.\n2. Verify that responses return 200.',
  );
  await rescanFile(filePath);
  const undone = await call(`/hidden-plans/${hiddenId}/override`, {
    method: 'PUT',
    body: JSON.stringify({ restore: false }),
  });
  expect(undone.status).toBe(200);
  expect((await undone.json()).hidden).toBe(false);
  expect(getIndexableById(hiddenId)?.metadata.localPlanValueOverride).toBeUndefined();
  expect((await call(`/hidden-plans/${hiddenId}`)).status).toBe(404);
});

test('a briefly missing restored source keeps its override', async () => {
  await writeFile(filePath, '# Hidden draft');
  await scan();
  expect(
    (
      await call(`/hidden-plans/${hiddenId}/override`, {
        method: 'PUT',
        body: JSON.stringify({ restore: true }),
      })
    ).status,
  ).toBe(200);
  // Atomic save: the source vanishes for a scan, then returns.
  await rm(filePath);
  await rescanFile(filePath);
  await scan();
  expect(loadConfig()?.planValueOverrides?.[hiddenId]).toBe(filePath);
  await writeFile(filePath, '# Hidden draft');
  await scan();
  expect(getIndexableById(hiddenId)?.metadata.localPlanValueOverride).toBe(true);
  await call(`/hidden-plans/${hiddenId}/override`, {
    method: 'PUT',
    body: JSON.stringify({ restore: false }),
  });
});

test('deleting a restored source drops its override so a recreated file starts hidden', async () => {
  process.env.AGENDEX_OVERRIDE_DELETE_GRACE_MS = '0';
  onTestFinished(() => {
    delete process.env.AGENDEX_OVERRIDE_DELETE_GRACE_MS;
  });
  await writeFile(filePath, '# Hidden draft');
  await scan();
  expect(
    (
      await call(`/hidden-plans/${hiddenId}/override`, {
        method: 'PUT',
        body: JSON.stringify({ restore: true }),
      })
    ).status,
  ).toBe(200);
  expect(loadConfig()?.planValueOverrides?.[hiddenId]).toBe(filePath);
  await rm(filePath);
  await scan();
  expect(loadConfig()?.planValueOverrides?.[hiddenId]).toBeUndefined();
  await writeFile(filePath, '# Different draft');
  await scan();
  expect(getIndexableById(hiddenId)).toBeUndefined();
});

test('cursor paging does not skip plans when an earlier row disappears', async () => {
  const dir = join(root, 'plans');
  const extra = ['page-a', 'page-b', 'page-c'].map((name) => join(dir, `${name}.md`));
  for (const path of extra) await writeFile(path, `# ${path}`);
  await scan();
  try {
    const first = await (await call('/hidden-plans?limit=1')).json();
    expect(first.plans).toHaveLength(1);
    expect(typeof first.nextCursor).toBe('string');
    const seen = [first.plans[0].id];
    // Remove the already-listed row; an offset of 1 would now skip the next plan.
    await rm(first.plans[0].filePath);
    await scan();
    let cursor: string | undefined = first.nextCursor;
    while (cursor) {
      const page = await (
        await call(`/hidden-plans?limit=1&cursor=${encodeURIComponent(cursor)}`)
      ).json();
      seen.push(...page.plans.map((plan: { id: string }) => plan.id));
      cursor = page.nextCursor;
    }
    const all = (await (await call('/hidden-plans?limit=100')).json()).plans.map(
      (plan: { id: string }) => plan.id,
    );
    for (const id of all) expect(seen).toContain(id);
    expect(new Set(seen).size).toBe(seen.length);
  } finally {
    for (const path of extra) await rm(path, { force: true });
    await scan();
  }
});
