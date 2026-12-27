import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import { CURRENT_CONFIG_VERSION, saveConfig, updateConfig } from '@agendex/shared';
import { getDaemonCloudScope, type SyncPlanPayload } from './api.ts';
import { loadSyncCache, saveSyncCache } from './sync-cache.ts';
import { syncAll } from './sync.ts';

const originalEnv: Record<string, string | undefined> = {
  AGENDEX_CONFIG_DIR: process.env.AGENDEX_CONFIG_DIR,
  AGENDEX_DEV: process.env.AGENDEX_DEV,
  AGENDEX_DISABLE_LOCAL_IP: process.env.AGENDEX_DISABLE_LOCAL_IP,
  AGENDEX_PLANNOTATOR_SYNC: process.env.AGENDEX_PLANNOTATOR_SYNC,
  HOME: process.env.HOME,
  USERPROFILE: process.env.USERPROFILE,
  HOMEDRIVE: process.env.HOMEDRIVE,
  HOMEPATH: process.env.HOMEPATH,
};

let tempHome: string | undefined;
let server: Server | undefined;

function restoreEnv(name: keyof typeof originalEnv) {
  const value = originalEnv[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

async function useTempHome() {
  tempHome = await mkdtemp(join(tmpdir(), 'agendex-cli-sync-'));
  const parsedHome = parse(tempHome);
  process.env.AGENDEX_CONFIG_DIR = join(tempHome, '.agendex-dev');
  process.env.AGENDEX_DEV = '1';
  process.env.AGENDEX_DISABLE_LOCAL_IP = '1';
  process.env.AGENDEX_PLANNOTATOR_SYNC = '0';
  process.env.HOME = tempHome;
  process.env.USERPROFILE = tempHome;
  process.env.HOMEDRIVE = parsedHome.root.slice(0, 2);
  process.env.HOMEPATH = tempHome.slice(parsedHome.root.length - 1);
  return tempHome;
}

function startSyncApi(failure?: (request: number) => 'disconnect' | 503 | undefined) {
  const requests: SyncPlanPayload[] = [];
  server = createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer token') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    if (req.url === '/api/cli/sync' && req.method === 'POST') {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
      });
      req.on('end', () => {
        let payload: SyncPlanPayload;
        try {
          payload = JSON.parse(raw) as SyncPlanPayload;
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
          return;
        }
        requests.push(payload);
        const fault = failure?.(requests.length);
        if (fault === 'disconnect') return res.destroy();
        if (fault === 503) {
          res.writeHead(503);
          res.end('temporary');
          return;
        }
        const lowValue = payload.metadata?.lowValue === true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, skippedLowValue: lowValue, deleted: lowValue }));
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  return new Promise<{ url: string; requests: SyncPlanPayload[] }>((resolve) => {
    server?.listen(0, '127.0.0.1', () => {
      const address = server?.address();
      if (!address || typeof address === 'string') throw new Error('No address');
      resolve({ url: `http://127.0.0.1:${address.port}`, requests });
    });
  });
}

test('syncAll sends low-value local plans only as prune payloads and caches them', async () => {
  const home = await useTempHome();
  const customDir = join(home, 'custom-plans');
  await mkdir(customDir, { recursive: true });
  await writeFile(
    join(customDir, 'real-plan.md'),
    '# Plan\n\n## Approach\nAdd validation.\n\n## Steps\n- [ ] Implement helper\n- [ ] Add tests\n',
    'utf-8',
  );
  await writeFile(join(customDir, 'code-only.md'), '```ts\nexport const x = 1;\n```', 'utf-8');

  const cloud = await startSyncApi();
  saveConfig({
    configVersion: CURRENT_CONFIG_VERSION,
    cloudToken: 'token',
    convexUrl: cloud.url,
    enabledAdapters: ['antigravity'],
    customPlanDirs: [customDir],
  });

  await syncAll();

  expect(cloud.requests).toHaveLength(2);
  const normalPayload = cloud.requests.find((payload) => payload.title === 'Plan');
  const prunePayload = cloud.requests.find((payload) => payload.title === 'code-only');

  expect(normalPayload?.metadata?.lowValue).toBeUndefined();
  expect(normalPayload?.syncIdentityKey).toContain(':custom-dir:path:real-plan.md');
  expect(normalPayload?.contentHash).toBeDefined();
  expect(normalPayload?.identityStrength).toBe('path');
  expect(prunePayload?.metadata?.lowValue).toBe(true);
  expect(prunePayload?.metadata?.lowValueReasons).toContain('code-only');
  expect(prunePayload?.syncIdentityKey).toContain(':custom-dir:path:code-only.md');
  expect(prunePayload?.contentHash).toBeDefined();

  await syncAll();
  expect(cloud.requests).toHaveLength(2);

  await syncAll(true);
  expect(cloud.requests).toHaveLength(4);
  expect(cloud.requests.filter((payload) => payload.metadata?.lowValue === true)).toHaveLength(2);
});

async function prepareSync(failure: Parameters<typeof startSyncApi>[0]) {
  const customDir = join(await useTempHome(), 'custom-plans');
  await mkdir(customDir);
  for (let i = 0; i < 4; i++) {
    await writeFile(
      join(customDir, `plan-${i}.md`),
      `# Plan ${i}\n\n## Approach\nAdd validation.\n\n## Steps\n- [ ] Implement helper\n- [ ] Add tests\n`,
    );
  }
  const cloud = await startSyncApi(failure);
  saveConfig({
    configVersion: CURRENT_CONFIG_VERSION,
    cloudToken: 'token',
    convexUrl: cloud.url,
    enabledAdapters: ['antigravity'],
    customPlanDirs: [customDir],
  });
  const scope = getDaemonCloudScope();
  if (!scope) throw new Error('Missing fixture credentials');
  return { scope, requests: cloud.requests };
}

test('syncAll aborts on disconnect and retries only unacknowledged plans', async () => {
  const { requests, scope } = await prepareSync((n) => (n === 3 ? 'disconnect' : undefined));
  saveSyncCache({ absent: 'keep-until-complete' }, { scope });
  await expect(syncAll()).rejects.toThrow();
  expect(requests).toHaveLength(3);
  const acknowledged = requests.slice(0, 2).map((p) => p.localPlanId);
  expect(Object.keys(loadSyncCache(scope)).sort()).toEqual(['absent', ...acknowledged].sort());

  await syncAll();
  const retried = requests.slice(3);
  expect(retried).toHaveLength(2);
  expect(retried.some((p) => p.localPlanId === requests[2]?.localPlanId)).toBe(true);
  for (const plan of retried) expect(acknowledged).not.toContain(plan.localPlanId);
  expect(loadSyncCache(scope).absent).toBeUndefined();
});

test('interrupted force sync invalidates failed attempts but keeps unvisited entries', async () => {
  const { requests } = await prepareSync((n) =>
    n === 6 ? 503 : n === 7 ? 'disconnect' : undefined,
  );
  await syncAll();
  await expect(syncAll(true)).rejects.toThrow();
  expect(requests).toHaveLength(7);
  const failedIds = requests.slice(5).map((p) => p.localPlanId);
  await syncAll();
  expect(
    requests
      .slice(7)
      .map((p) => p.localPlanId)
      .sort(),
  ).toEqual(failedIds.sort());
});

test.each([false, true])(
  'interrupted sync preserves concurrent cache updates (force=%s)',
  async (force) => {
    const newer: Record<string, string> = {};
    const { scope, requests } = await prepareSync((n) => {
      if (n !== 3) return;
      // Another sync finished these plans while the third request was in flight.
      for (const plan of requests) newer[plan.localPlanId] = 'newer-hash';
      saveSyncCache(newer, { scope });
      return 'disconnect';
    });
    await expect(syncAll(force)).rejects.toThrow();
    expect(requests).toHaveLength(3);
    expect(loadSyncCache(scope)).toEqual(newer);
  },
);

test('disconnect after an account switch does not checkpoint either account', async () => {
  const { scope } = await prepareSync((n) => {
    if (n !== 2) return;
    updateConfig((config) => (config ? { ...config, cloudToken: 'another' } : null));
    return 'disconnect';
  });
  await expect(syncAll()).rejects.toThrow();
  const nextScope = getDaemonCloudScope();
  if (!nextScope || nextScope === scope) throw new Error('Account switch failed');
  expect(loadSyncCache(scope)).toEqual({});
  expect(loadSyncCache(nextScope)).toEqual({});
});

afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = undefined;
  }
  restoreEnv('AGENDEX_CONFIG_DIR');
  restoreEnv('AGENDEX_DEV');
  restoreEnv('AGENDEX_DISABLE_LOCAL_IP');
  restoreEnv('AGENDEX_PLANNOTATOR_SYNC');
  restoreEnv('HOME');
  restoreEnv('USERPROFILE');
  restoreEnv('HOMEDRIVE');
  restoreEnv('HOMEPATH');
  if (tempHome) {
    await rm(tempHome, { recursive: true, force: true });
    tempHome = undefined;
  }
});
