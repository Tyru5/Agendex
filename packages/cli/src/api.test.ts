import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import { saveConfig, type UsageSummary } from '@agendex/shared';
import {
  fetchCloudPlan,
  listCloudPlans,
  fetchPlannotatorWritebacks,
  getDaemonCloudScope,
  resetDaemonCredentialStore,
  type PlannotatorWritebackJob,
  reportPlannotatorWriteback,
  daemonPlatform,
  sendHeartbeat,
  setDaemonCredentialStore,
  syncPlan,
} from './api.ts';

const originalEnv: Record<string, string | undefined> = {
  AGENDEX_CONFIG_DIR: process.env.AGENDEX_CONFIG_DIR,
  AGENDEX_DEV: process.env.AGENDEX_DEV,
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
  tempHome = await mkdtemp(join(tmpdir(), 'agendex-cli-api-'));
  const parsedHome = parse(tempHome);
  process.env.AGENDEX_CONFIG_DIR = join(tempHome, '.agendex-dev');
  process.env.AGENDEX_DEV = '1';
  process.env.HOME = tempHome;
  process.env.USERPROFILE = tempHome;
  process.env.HOMEDRIVE = parsedHome.root.slice(0, 2);
  process.env.HOMEPATH = tempHome.slice(parsedHome.root.length - 1);
  return tempHome;
}

interface CloudApiOptions {
  heartbeatStatus?: number;
  refreshStatus?: number;
  syncStatus?: number;
  syncBody?: Record<string, unknown>;
  planStatus?: number;
  planBody?: Record<string, unknown>;
  plansStatus?: number;
  plansBody?: Record<string, unknown>;
}

function startCloudApi(writebacks: PlannotatorWritebackJob[], options: CloudApiOptions = {}) {
  const reports: Record<string, unknown>[] = [];
  const heartbeats: Record<string, unknown>[] = [];
  const requests: string[] = [];
  server = createServer((req, res) => {
    requests.push(`${req.method ?? 'GET'} ${req.url ?? '/'}`);
    if (
      req.headers.authorization !== 'Bearer token' &&
      req.headers.authorization !== 'Bearer refreshed-token'
    ) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    if (req.url === '/api/cli/refresh' && req.method === 'POST') {
      const status = options.refreshStatus ?? 200;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          status === 200
            ? {
                token: 'refreshed-token',
                accountId: 'account-1',
                expiresAt: Date.now() + 60_000,
              }
            : { error: 'Unauthorized' },
        ),
      );
      return;
    }

    if (
      (req.url === '/api/cli/plans' || req.url?.startsWith('/api/cli/plans?')) &&
      req.method === 'GET'
    ) {
      const status = options.plansStatus ?? 200;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          options.plansBody ?? {
            status: 'ok',
            plans: [
              {
                id: 'plan-1',
                agent: 'claude-code',
                title: 'Add auth',
                updatedAt: '2026-08-02T00:00:00.000Z',
              },
            ],
            continueCursor: null,
            isDone: true,
          },
        ),
      );
      return;
    }

    if (
      (req.url === '/api/cli/plan' || req.url?.startsWith('/api/cli/plan?')) &&
      req.method === 'GET'
    ) {
      const status = options.planStatus ?? 200;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          options.planBody ?? {
            status: 'found',
            plan: {
              id: 'plan-1',
              agent: 'claude-code',
              title: 'Add auth',
              content: '# Add auth\n',
              format: 'markdown',
              filePath: '/tmp/add-auth.md',
              createdAt: '2026-08-01T00:00:00.000Z',
              updatedAt: '2026-08-02T00:00:00.000Z',
            },
          },
        ),
      );
      return;
    }

    if (req.url === '/api/cli/sync' && req.method === 'POST') {
      const status = options.syncStatus ?? 200;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          options.syncBody ?? (status === 200 ? { ok: true } : { error: 'Forbidden' }),
        ),
      );
      return;
    }

    if (req.url?.startsWith('/api/cli/plannotator/writebacks') && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ writebacks }));
      return;
    }

    if (req.url === '/api/cli/plannotator/writebacks/report' && req.method === 'POST') {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
      });
      req.on('end', () => {
        reports.push(JSON.parse(raw) as Record<string, unknown>);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
      return;
    }

    if (req.url === '/api/cli/heartbeat' && req.method === 'POST') {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
      });
      req.on('end', () => {
        heartbeats.push(JSON.parse(raw) as Record<string, unknown>);
        const status = options.heartbeatStatus ?? 200;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(status === 200 ? { ok: true } : { error: 'Unauthorized' }));
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  return new Promise<{
    url: string;
    reports: typeof reports;
    heartbeats: typeof heartbeats;
    requests: typeof requests;
  }>((resolve) => {
    server?.listen(0, '127.0.0.1', () => {
      const address = server?.address();
      if (!address || typeof address === 'string') throw new Error('No address');
      resolve({
        url: `http://127.0.0.1:${address.port}`,
        reports,
        heartbeats,
        requests,
      });
    });
  });
}

function saveCloudConfig(convexUrl: string) {
  saveConfig({
    configVersion: 3,
    cloudToken: 'token',
    cloudAccountId: 'account-1',
    convexUrl,
    enabledAdapters: [],
    customPlanDirs: [],
  });
}

test('keeps the cloud cache scope stable across token rotation', () => {
  let credentials = {
    token: 'token-a',
    convexUrl: 'https://example.convex.site',
    accountId: 'account-1',
  };
  setDaemonCredentialStore({
    load: () => credentials,
    saveToken: () => true,
  });

  const scope = getDaemonCloudScope();
  credentials = { ...credentials, token: 'token-b' };
  expect(getDaemonCloudScope()).toBe(scope);

  credentials = { ...credentials, accountId: 'account-2' };
  expect(getDaemonCloudScope()).not.toBe(scope);
});

test('an owner-bound sync cannot switch accounts before upload or during token refresh', async () => {
  const cloud = await startCloudApi([], { syncStatus: 401 });
  let credentials = { token: 'token', accountId: 'original', convexUrl: cloud.url };
  setDaemonCredentialStore({
    load: () => credentials,
    saveToken: (_, token, accountId) => {
      credentials = { ...credentials, token, accountId };
      return true;
    },
  });
  const scope = getDaemonCloudScope();
  if (!scope) throw new Error('Missing account scope');
  const plan = {
    localPlanId: 'review',
    agent: 'plannotator',
    title: 'Review',
    content: '# Plan',
    format: 'md',
  };
  // The test server refreshes into account-1, not the original owner.
  expect((await syncPlan(plan, scope)).status).toBe(409);
  expect((await syncPlan(plan, scope)).status).toBe(409);
  expect(cloud.requests).toEqual(['POST /api/cli/sync', 'POST /api/cli/refresh']);
});

test('sends local IP address and daemon platform in heartbeat payload', async () => {
  await useTempHome();
  const cloud = await startCloudApi([]);
  saveCloudConfig(cloud.url);

  await sendHeartbeat('192.168.4.30');

  expect(cloud.heartbeats).toHaveLength(1);
  expect(cloud.heartbeats[0]).toMatchObject({
    ipAddress: '192.168.4.30',
    platform: daemonPlatform(),
  });
});

test('reports WSL separately from plain Linux', () => {
  const plainKernel = () => 'Linux version 6.8.0-45-generic (buildd@lcy02)';
  expect(daemonPlatform('linux', { WSL_DISTRO_NAME: 'Ubuntu' }, plainKernel)).toBe('wsl');
  expect(daemonPlatform('linux', {}, plainKernel)).toBe('linux');
});

test('sends sanitized usage snapshots in the heartbeat payload', async () => {
  await useTempHome();
  const cloud = await startCloudApi([]);
  saveCloudConfig(cloud.url);
  const usage = {
    generatedAt: '2026-08-29T18:00:00.000Z',
    days: 30,
    resolution: 'day',
    buckets: [],
    totals: {},
    totalTokens: 1,
    costUsd: 0,
    cacheSavingsUsd: 0,
    records: 1,
    unpricedRecords: 0,
    sessions: 1,
    agents: [],
    models: [],
    sources: [],
    scanDurationMs: 0,
  } as unknown as UsageSummary;

  await sendHeartbeat(undefined, { '30': usage });

  expect(cloud.heartbeats).toHaveLength(1);
  expect(cloud.heartbeats[0]).toMatchObject({ usageSnapshots: { '30': { days: 30 } } });
});

test('keeps unconfigured usage heartbeats best-effort', async () => {
  setDaemonCredentialStore({
    load: () => null,
    saveToken: () => false,
  });

  await expect(sendHeartbeat(undefined, {})).resolves.toBeUndefined();
});

test('surfaces rejected usage heartbeats instead of silently dropping them', async () => {
  await useTempHome();
  const cloud = await startCloudApi([], { heartbeatStatus: 400 });
  saveCloudConfig(cloud.url);

  await expect(sendHeartbeat(undefined, {})).rejects.toThrow(
    'Cloud rejected usage heartbeat (400): request failed',
  );
});

test('keeps rejected liveness heartbeats best-effort', async () => {
  await useTempHome();
  const cloud = await startCloudApi([], { heartbeatStatus: 400 });
  saveCloudConfig(cloud.url);

  await expect(sendHeartbeat()).resolves.toBeUndefined();
});

test('surfaces usage heartbeats when authentication refresh is rejected', async () => {
  await useTempHome();
  const cloud = await startCloudApi([], { heartbeatStatus: 401, refreshStatus: 401 });
  saveCloudConfig(cloud.url);

  await expect(sendHeartbeat(undefined, {})).rejects.toThrow(
    'Cloud rejected usage heartbeat (401): Cloud authentication rejected',
  );
});

test('surfaces usage heartbeats when refreshed authentication is still rejected', async () => {
  await useTempHome();
  const cloud = await startCloudApi([], { heartbeatStatus: 401 });
  saveCloudConfig(cloud.url);

  await expect(sendHeartbeat(undefined, {})).rejects.toThrow(
    'Cloud rejected usage heartbeat (401): authentication failed after refresh',
  );
  expect(cloud.heartbeats).toHaveLength(2);
});

test('surfaces usage heartbeats when authentication refresh is unavailable', async () => {
  await useTempHome();
  const cloud = await startCloudApi([], { heartbeatStatus: 401, refreshStatus: 500 });
  saveCloudConfig(cloud.url);

  await expect(sendHeartbeat(undefined, {})).rejects.toThrow(
    'Cloud rejected usage heartbeat (503): Cloud session refresh unavailable',
  );
});

test('surfaces usage heartbeats when refreshed credentials cannot be saved', async () => {
  await useTempHome();
  const cloud = await startCloudApi([], { heartbeatStatus: 401 });
  setDaemonCredentialStore({
    load: () => ({ token: 'token', convexUrl: cloud.url }),
    saveToken: () => false,
  });

  await expect(sendHeartbeat(undefined, {})).rejects.toThrow(
    'Cloud rejected usage heartbeat (503): Cloud credentials changed during refresh',
  );
});

/** A loopback URL whose port was just freed, so connecting is refused immediately. */
async function refusedLoopbackUrl(): Promise<string> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  if (!address || typeof address === 'string') throw new Error('Expected a TCP address');
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return `http://127.0.0.1:${address.port}`;
}

test('rethrows transport failures only for usage heartbeats', async () => {
  await useTempHome();
  // Not port 1: some sandboxes filter it, so the connect hangs instead of failing.
  saveCloudConfig(await refusedLoopbackUrl());

  await expect(sendHeartbeat()).resolves.toBeUndefined();
  await expect(sendHeartbeat(undefined, {})).rejects.toThrow();
});

test('fetches and reports Plannotator write-back queue jobs', async () => {
  await useTempHome();
  const jobs: PlannotatorWritebackJob[] = [
    {
      _id: 'job-1',
      localPlanId: 'local-1',
      action: 'approve',
      feedback: 'Please revise',
      source: 'agendex-cloud',
      expiresAt: Date.now() + 60_000,
      annotations: [
        {
          type: 'COMMENT',
          originalText: 'old',
          text: 'new guidance',
          source: 'test',
        },
      ],
    },
  ];
  const cloud = await startCloudApi(jobs);
  saveCloudConfig(cloud.url);

  const fetched = await fetchPlannotatorWritebacks();
  expect(fetched).toHaveLength(1);
  expect(fetched[0]?.action).toBe('approve');
  expect(fetched[0]?.annotations?.[0]?.type).toBe('COMMENT');

  const ok = await reportPlannotatorWriteback('job-1', 'sent');
  expect(ok).toBe(true);
  expect(cloud.reports).toEqual([{ writebackId: 'job-1', status: 'sent' }]);
});

test('uses an injected in-memory credential store for desktop workers', async () => {
  await useTempHome();
  const cloud = await startCloudApi([]);
  setDaemonCredentialStore({
    load: () => ({ token: 'token', convexUrl: cloud.url }),
    saveToken: () => true,
  });

  await sendHeartbeat();

  expect(cloud.heartbeats).toHaveLength(1);
});

test('oversized plans still require a cloud token and URL', async () => {
  const plan = {
    localPlanId: 'plan-1',
    agent: 'codex',
    format: 'markdown',
    title: 'Large plan',
    content: 'x'.repeat(900_001),
  };
  const credentials = { token: '', convexUrl: '' };
  setDaemonCredentialStore({ load: () => credentials, saveToken: () => false });
  await expect(syncPlan(plan)).rejects.toThrow('Not logged in');
  credentials.token = 'token';
  await expect(syncPlan(plan)).rejects.toThrow('No Convex URL configured');
});

test('sync rejects oversized fields locally, then sends a plan exactly at all three limits', async () => {
  await useTempHome();
  const cloud = await startCloudApi([]);
  saveCloudConfig(cloud.url);
  const plan = {
    localPlanId: 'plan-1',
    agent: 'codex',
    format: 'markdown',
    title: '😀'.repeat(500),
    content: '€'.repeat(300_000),
    // JSON adds 11 bytes for {"blob":""}, and escapes the newline as two bytes.
    metadata: { blob: '€'.repeat(21_329) + '\n' },
  };

  expect(await syncPlan({ ...plan, content: plan.content + 'x' })).toEqual({
    ok: false,
    status: 413,
    error:
      '413: {"error":"Plan content exceeds the 900000-byte sync limit","field":"content","limit":900000,"code":"payload_too_large"}',
  });
  expect(await syncPlan({ ...plan, title: plan.title + 'x' })).toMatchObject({
    status: 413,
    error: expect.stringContaining('"field":"title"'),
  });
  expect(await syncPlan({ ...plan, metadata: { blob: plan.metadata.blob + 'x' } })).toMatchObject({
    status: 413,
    error: expect.stringContaining('"field":"metadata"'),
  });
  expect(cloud.requests).toEqual([]);
  expect((await syncPlan(plan)).ok).toBe(true);
  expect(cloud.requests).toEqual(['POST /api/cli/sync']);
});

test('only the exact hosted subscription 403 applies to the whole sync batch', async () => {
  await useTempHome();
  const error = 'Hosted cloud subscription required';
  const options: CloudApiOptions = { syncStatus: 403, syncBody: { error } };
  const cloud = await startCloudApi([], options);
  let authExpiredCount = 0;
  setDaemonCredentialStore({
    load: () => ({ token: 'token', convexUrl: cloud.url }),
    saveToken: () => true,
    onAuthExpired: () => {
      authExpiredCount += 1;
    },
  });

  const plan = {
    localPlanId: 'plan-1',
    agent: 'codex',
    title: 'Free plan',
    content: '# Plan',
    format: 'markdown',
  };

  expect(await syncPlan(plan)).toEqual({
    ok: false,
    status: 403,
    error: `403: ${JSON.stringify({ error })}`,
    subscriptionRequired: true,
  });
  for (const body of [
    { error: 'Forbidden' },
    { error: `${error} for this plan` },
    { error, field: 'plan' },
  ]) {
    options.syncBody = body;
    expect((await syncPlan(plan)).subscriptionRequired).toBeUndefined();
  }
  options.syncStatus = 503;
  options.syncBody = { error };
  expect((await syncPlan(plan)).subscriptionRequired).toBeUndefined();
  expect(authExpiredCount).toBe(0);
  expect(cloud.requests.some((request) => request.endsWith('/api/cli/refresh'))).toBe(false);
});

test('the worker stops a denied batch and retries every pending plan when access returns', async () => {
  const home = await useTempHome();
  const plans = join(home, '.claude', 'plans');
  await mkdir(plans, { recursive: true });
  for (const name of ['one', 'two', 'three']) {
    await writeFile(join(plans, `${name}.md`), `# Plan ${name}\n\n- [ ] Implement ${name}`);
  }
  const options: CloudApiOptions = {
    syncStatus: 403,
    syncBody: { error: 'Hosted cloud subscription required' },
  };
  const cloud = await startCloudApi([], options);
  saveCloudConfig(cloud.url);
  // Keep the worker's usage heartbeat offline.
  await writeFile(
    join(home, '.agendex-dev', 'usage-model-rates.json'),
    JSON.stringify({ fetchedAt: Date.now(), raw: {} }),
  );
  const uploads = () => cloud.requests.filter((request) => request === 'POST /api/cli/sync');
  const worker = Bun.spawn(
    [process.execPath, join(import.meta.dir, 'cli.ts'), 'start', '--worker'],
    {
      cwd: home,
      env: {
        ...process.env,
        AGENDEX_HOME: home,
        AGENDEX_DISABLE_GIT_CONTEXT: '1',
        AGENDEX_DISABLE_LOCAL_IP: '1',
        AGENDEX_PLANNOTATOR_SYNC: '0',
        AGENDEX_SYNC_RESCAN_INTERVAL_MS: '0',
      },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );
  const timeout = setTimeout(() => worker.kill('SIGKILL'), 10_000);
  try {
    let output = '';
    for await (const chunk of worker.stdout) {
      output += Buffer.from(chunk).toString();
      if (options.syncStatus === 403 && output.includes('daemon running.')) {
        expect(uploads()).toHaveLength(1);
        options.syncStatus = 200;
        options.syncBody = { ok: true };
      }
      if (output.includes('sync complete: 3 synced')) break;
    }
    expect(output).toContain('sync complete: 3 synced');
    expect(uploads()).toHaveLength(4);
  } finally {
    clearTimeout(timeout);
    worker.kill('SIGKILL');
    await worker.exited;
  }
}, 15_000);

test('reports authentication expiry when heartbeat token refresh fails', async () => {
  await useTempHome();
  const cloud = await startCloudApi([], { heartbeatStatus: 401, refreshStatus: 401 });
  const expiredTokens: string[] = [];
  setDaemonCredentialStore({
    load: () => ({ token: 'token', convexUrl: cloud.url }),
    saveToken: () => true,
    onAuthExpired: (failedToken) => expiredTokens.push(failedToken),
  });

  await sendHeartbeat();

  expect(expiredTokens).toEqual(['token']);
  expect(cloud.requests.some((request) => request.endsWith('/api/cli/refresh'))).toBe(true);
});

test('does not expire authentication when token refresh is transiently unavailable', async () => {
  await useTempHome();
  const cloud = await startCloudApi([], { heartbeatStatus: 401, refreshStatus: 500 });
  const expiredTokens: string[] = [];
  setDaemonCredentialStore({
    load: () => ({ token: 'token', convexUrl: cloud.url }),
    saveToken: () => true,
    onAuthExpired: (failedToken) => expiredTokens.push(failedToken),
  });

  await sendHeartbeat();

  expect(expiredTokens).toEqual([]);
});

test('does not retry an old account when refreshed credentials fail compare-and-swap', async () => {
  await useTempHome();
  const cloud = await startCloudApi([], { syncStatus: 401 });
  let current = { token: 'token', convexUrl: cloud.url };
  setDaemonCredentialStore({
    load: () => current,
    saveToken: () => {
      current = { token: 'new-account-token', convexUrl: 'https://new.convex.site' };
      return false;
    },
  });

  const result = await syncPlan({
    localPlanId: 'plan-1',
    agent: 'codex',
    title: 'Account switch',
    content: '# Plan',
    format: 'markdown',
  });

  expect(result.status).toBe(503);
  expect(cloud.requests.filter((request) => request === 'POST /api/cli/sync')).toHaveLength(1);
});

test('fetchCloudPlan returns a found plan and sends query params', async () => {
  await useTempHome();
  const cloud = await startCloudApi([]);
  saveCloudConfig(cloud.url);

  const result = await fetchCloudPlan('Add auth', 'claude-code');
  expect(result).toEqual({
    kind: 'found',
    plan: {
      id: 'plan-1',
      agent: 'claude-code',
      title: 'Add auth',
      content: '# Add auth\n',
      format: 'markdown',
      filePath: '/tmp/add-auth.md',
      createdAt: '2026-08-01T00:00:00.000Z',
      updatedAt: '2026-08-02T00:00:00.000Z',
    },
  });
  expect(
    cloud.requests.some((request) =>
      request.includes('GET /api/cli/plan?q=Add+auth&agent=claude-code'),
    ),
  ).toBe(true);
});

test('fetchCloudPlan maps 409 to ambiguous and 404 to not_found', async () => {
  await useTempHome();
  const ambiguous = await startCloudApi([], {
    planStatus: 409,
    planBody: {
      status: 'ambiguous',
      matches: [
        {
          id: 'p1',
          agent: 'claude-code',
          title: 'Add auth',
          updatedAt: '2026-08-02T00:00:00.000Z',
        },
      ],
      pagination: {
        nextCursor: 'cursor-2',
        hasMore: true,
        pageSize: 8,
      },
    },
  });
  saveCloudConfig(ambiguous.url);
  expect(await fetchCloudPlan('Add auth', undefined, 'cursor-1')).toEqual({
    kind: 'ambiguous',
    matches: [
      { id: 'p1', agent: 'claude-code', title: 'Add auth', updatedAt: '2026-08-02T00:00:00.000Z' },
    ],
    pagination: {
      nextCursor: 'cursor-2',
      hasMore: true,
      pageSize: 8,
    },
  });
  expect(
    ambiguous.requests.some((request) =>
      request.includes('GET /api/cli/plan?q=Add+auth&cursor=cursor-1'),
    ),
  ).toBe(true);

  if (server) {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = undefined;
  }

  const missing = await startCloudApi([], {
    planStatus: 404,
    planBody: {
      status: 'not_found',
      suggestions: [
        {
          id: 'p2',
          agent: 'claude-code',
          title: 'Add auth',
          updatedAt: '2026-08-02T00:00:00.000Z',
        },
      ],
    },
  });
  saveCloudConfig(missing.url);
  expect(await fetchCloudPlan('Add autth')).toEqual({
    kind: 'not_found',
    suggestions: [
      {
        id: 'p2',
        agent: 'claude-code',
        title: 'Add auth',
        updatedAt: '2026-08-02T00:00:00.000Z',
      },
    ],
  });
});

test('fetchCloudPlan rejects an ambiguous response without pagination metadata', async () => {
  await useTempHome();
  const malformed = await startCloudApi([], {
    planStatus: 409,
    planBody: { status: 'ambiguous', matches: [] },
  });
  saveCloudConfig(malformed.url);

  expect(await fetchCloudPlan('Add auth')).toEqual({
    kind: 'error',
    status: 409,
    message: 'Cloud returned invalid ambiguity pagination',
  });
});

test('listCloudPlans returns recent plans and sends query params', async () => {
  await useTempHome();
  const cloud = await startCloudApi([]);
  saveCloudConfig(cloud.url);

  const result = await listCloudPlans({ query: 'Add auth', agent: 'claude-code' });
  expect(result).toEqual({
    kind: 'ok',
    plans: [
      {
        id: 'plan-1',
        agent: 'claude-code',
        title: 'Add auth',
        updatedAt: '2026-08-02T00:00:00.000Z',
      },
    ],
    continueCursor: null,
    isDone: true,
  });
  expect(
    cloud.requests.some((request) =>
      request.includes('GET /api/cli/plans?q=Add+auth&agent=claude-code'),
    ),
  ).toBe(true);
});

test('only browse list pages share a connection', async () => {
  await useTempHome();
  const cloud = await startCloudApi([]);
  saveCloudConfig(cloud.url);
  const ports: (number | undefined)[] = [];
  server?.on('request', (req) => ports.push(req.socket.remotePort));

  expect((await listCloudPlans()).kind).toBe('ok');
  expect((await listCloudPlans({ cursor: 'next' })).kind).toBe('ok');
  expect((await fetchCloudPlan('plan-1')).kind).toBe('found');
  expect(ports).toHaveLength(3);
  expect(ports[0]).toBeDefined();
  expect(ports[1]).toBe(ports[0]);
  expect(ports[2]).not.toBe(ports[0]);
});

test('browse retries a reset on a reused connection once and surfaces a second reset', async () => {
  await useTempHome();
  const cloud = await startCloudApi([]);
  saveCloudConfig(cloud.url);
  expect((await listCloudPlans()).kind).toBe('ok');
  server?.prependListener('request', (req) => req.socket.destroy());

  await expect(listCloudPlans({ cursor: 'next' })).rejects.toMatchObject({ code: 'ECONNRESET' });
  expect(cloud.requests).toEqual([
    'GET /api/cli/plans',
    'GET /api/cli/plans?cursor=next',
    'GET /api/cli/plans?cursor=next',
  ]);
});

test('listCloudPlans treats a generic 404 as a missing browse route', async () => {
  await useTempHome();
  const missingRoute = await startCloudApi([], { plansStatus: 404, plansBody: {} });
  saveCloudConfig(missingRoute.url);

  expect(await listCloudPlans()).toEqual({
    kind: 'error',
    status: 404,
    message:
      'Cloud browse is not available on this server. Update the Agendex cloud deployment or check that you are logged into the right host.',
  });
});

test('fetchCloudPlan treats a generic 404 as a server error, not a missing plan', async () => {
  await useTempHome();
  const missingRoute = await startCloudApi([], { planStatus: 404, planBody: {} });
  saveCloudConfig(missingRoute.url);

  expect(await fetchCloudPlan('Add auth')).toEqual({
    kind: 'error',
    status: 404,
    message:
      'Cloud download is not available on this server. Update the Agendex cloud deployment or check that you are logged into the right host.',
  });
});

afterEach(async () => {
  resetDaemonCredentialStore();
  if (server) {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = undefined;
  }
  restoreEnv('AGENDEX_CONFIG_DIR');
  restoreEnv('AGENDEX_DEV');
  restoreEnv('HOME');
  restoreEnv('USERPROFILE');
  restoreEnv('HOMEDRIVE');
  restoreEnv('HOMEPATH');
  if (tempHome) {
    await rm(tempHome, { recursive: true, force: true });
    tempHome = undefined;
  }
});
