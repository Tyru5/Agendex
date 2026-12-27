import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import {
  clearPathResolveCache,
  clearPlanReceiptCache,
  getIndexablePlans,
  scan,
  setActiveAdapters,
} from '@agendex/shared';
import type { PlanReceipt, PlanReceiptSummary } from '@agendex/shared/receipts';
import type { FilePlanHistory } from '@agendex/shared/file-plan-history';
import { junieAdapter } from '../../../../shared/src/adapters/file-artifact-adapters.ts';
import { plans } from './plans.ts';

const originalConfigDir = process.env.AGENDEX_CONFIG_DIR;
let workspace: string;
let outside: string;
let planId: string;
let planFilePath: string;
let ledgerPlanId: string;
let ledgerPlanCreatedAt: Date;

// The only plan that mentions src/ledger.ts, so no other fixture plan supersedes it.
const LEDGER_PLAN_CONTENT = `# Record ledger totals

## Steps

1. Sum the entries in \`src/ledger.ts\` before writing them.
`;

function git(args: string[], env?: Record<string, string>) {
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Agendex Test',
      '-c',
      'user.email=test@agendex.dev',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd: workspace, env: { ...process.env, ...env }, stdio: 'ignore' },
  );
}

const PLAN_CONTENT = `# Improve startup flow

## Context

The boot sequence in \`src/main.ts\` re-reads configuration on every request,
which slows the first paint. We will cache it during startup instead.

## Steps

1. Add a config cache to src/main.ts and invalidate it on file change.
2. Update \`packages/a/App.tsx\` to consume the cached value.
3. Verify the fallback path still works when the cache is cold.

## Verification

- [ ] Startup completes without re-reading configuration
- [ ] Existing tests continue to pass
`;

// Only mention of "rate limiting" sits deep in the body, past the first 650 characters.
const DEEP_RATE_LIMIT_CONTENT = `# Harden the public gateway

## Context

${'The gateway forwards every request to the upstream service without any guard. '.repeat(9)}

## Steps

1. Add rate limiting to the gateway middleware in src/main.ts.
2. Return a clear error when a client exceeds its budget.

## Verification

- [ ] Burst traffic is rejected with a clear error
`;

const TITLE_RATE_LIMIT_CONTENT = `# Rate limiting for uploads

## Context

Uploads can flood the worker queue.

## Steps

1. Cap concurrent uploads per user in src/main.ts.
2. Queue the overflow instead of dropping it.

## Verification

- [ ] Excess uploads wait in the queue
`;

beforeAll(async () => {
  clearPathResolveCache();
  workspace = await mkdtemp(join(tmpdir(), 'agendex-plans-route-ws-'));
  outside = await mkdtemp(join(tmpdir(), 'agendex-plans-route-out-'));
  process.env.AGENDEX_CONFIG_DIR = join(outside, 'config');

  await mkdir(join(workspace, 'src'), { recursive: true });
  await mkdir(join(workspace, 'packages', 'a'), { recursive: true });
  await mkdir(join(workspace, 'packages', 'b'), { recursive: true });
  await mkdir(join(workspace, '.junie', 'plans'), { recursive: true });
  // Written first so the receipt tests rarely need to wait for its birthtime's next second.
  await writeFile(join(workspace, '.junie', 'plans', 'ledger-totals.md'), LEDGER_PLAN_CONTENT);

  await writeFile(join(workspace, 'src', 'main.ts'), 'export {};');
  await writeFile(join(workspace, 'packages', 'a', 'App.tsx'), 'export {};');
  await writeFile(join(workspace, 'packages', 'b', 'App.tsx'), 'export {};');
  await writeFile(join(workspace, 'src', 'ledger.ts'), 'export const total = 0;\n');
  await writeFile(join(outside, 'secret.ts'), 'export {};');
  // The workspace is a git repo whose history predates every fixture plan.
  git(['init', '-q', '-b', 'main']);
  git(['add', 'src', 'packages']);
  git(['commit', '-q', '--no-verify', '-m', 'Initial commit'], {
    GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
    GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
  });
  await writeFile(join(workspace, '.junie', 'plans', 'startup-flow.md'), PLAN_CONTENT);
  const deepPath = join(workspace, '.junie', 'plans', 'gateway-hardening.md');
  const titlePath = join(workspace, '.junie', 'plans', 'upload-limits.md');
  await writeFile(deepPath, DEEP_RATE_LIMIT_CONTENT);
  await writeFile(titlePath, TITLE_RATE_LIMIT_CONTENT);
  // The deep-content plan is the most recent, so relevance must beat recency.
  await utimes(titlePath, new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T00:00:00Z'));
  await utimes(deepPath, new Date('2026-06-01T00:00:00Z'), new Date('2026-06-01T00:00:00Z'));

  process.env.AGENDEX_JUNIE_PLAN_DIRS = join(workspace, '.junie', 'plans');
  setActiveAdapters([junieAdapter]);
  await scan();

  const plan = getIndexablePlans().find((p) => p.filePath.endsWith('startup-flow.md'));
  if (!plan) throw new Error('Expected the fixture plan to be indexed');
  if (!plan.workspace) throw new Error('Expected the fixture plan to carry a workspace');
  planId = plan.id;
  planFilePath = plan.filePath;

  const ledgerPlan = getIndexablePlans().find((p) => p.filePath.endsWith('ledger-totals.md'));
  if (!ledgerPlan) throw new Error('Expected the ledger plan to be indexed');
  ledgerPlanId = ledgerPlan.id;
  ledgerPlanCreatedAt = ledgerPlan.createdAt;
});

afterAll(async () => {
  delete process.env.AGENDEX_JUNIE_PLAN_DIRS;
  if (originalConfigDir === undefined) delete process.env.AGENDEX_CONFIG_DIR;
  else process.env.AGENDEX_CONFIG_DIR = originalConfigDir;
  await rm(workspace, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

async function postJson(path: string, body: unknown) {
  return plans.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('GET /file-plans', () => {
  test('searches all indexed repositories without asking the browser for local directories', async () => {
    const response = await plans.request('/file-plans?path=src%2Fmain.ts&allWorkspaces=true');
    expect(response.status).toBe(200);
    expect(((await response.json()) as FilePlanHistory).total).toBe(3);
    expect((await plans.request('/file-plans?path=a.ts&allWorkspaces=yes')).status).toBe(400);
    expect(
      (
        await plans.request(
          `/file-plans?${new URLSearchParams({ path: 'a.ts', workspace, allWorkspaces: 'true' })}`,
        )
      ).status,
    ).toBe(400);
  });
  test('finds plans for a source file without returning their content', async () => {
    const query = new URLSearchParams({ path: 'src/main.ts', workspace });
    const response = await plans.request(`/file-plans?${query}`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as FilePlanHistory;
    expect(body.total).toBe(3);
    expect(body.plans.some((plan) => plan.id === planId && plan.mentioned)).toBe(true);
    expect(body.plans.every((plan) => plan.receipt !== null && !('content' in plan))).toBe(true);
  });

  test('absolute paths and pagination preserve the total', async () => {
    const query = new URLSearchParams({
      path: join(workspace, 'src/main.ts'),
      limit: '1',
      offset: '1',
    });
    const response = await plans.request(`/file-plans?${query}`);
    const body = (await response.json()) as FilePlanHistory;
    expect(response.status).toBe(200);
    expect(body.total).toBe(3);
    expect(body.plans).toHaveLength(1);
    expect(body.limit).toBe(1);
    expect(body.offset).toBe(1);
  });

  test('returns a successful empty result for an unrelated file', async () => {
    const query = new URLSearchParams({ path: 'src/unrelated.ts', workspace });
    const response = await plans.request(`/file-plans?${query}`);
    expect(response.status).toBe(200);
    expect(((await response.json()) as FilePlanHistory).plans).toEqual([]);
  });

  test('rejects invalid paths, workspaces and pagination', async () => {
    for (const query of [
      new URLSearchParams(),
      new URLSearchParams({ path: ' ' }),
      new URLSearchParams({ path: 'a\0.ts' }),
      new URLSearchParams({ path: 'a'.repeat(4097) }),
      new URLSearchParams({ path: 'a.ts', workspace: join(workspace, 'absent') }),
      new URLSearchParams({ path: 'a.ts', workspace: join(workspace, 'src/main.ts') }),
      ...['0', '101', '1.5', '2foo', ''].map(
        (limit) => new URLSearchParams({ path: 'a.ts', limit }),
      ),
      ...['-1', '1.5', '9007199254740992'].map(
        (offset) => new URLSearchParams({ path: 'a.ts', offset }),
      ),
    ]) {
      expect((await plans.request(`/file-plans?${query}`)).status).toBe(400);
    }
  });
});

describe('GET /plans/:id/check', () => {
  test('shares the viewer checks with API consumers', async () => {
    const response = await plans.request(`/plans/${planId}/check`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      check: {
        fileCount: number;
        verificationDetected: boolean;
        findings: Array<{ code: string }>;
      };
    };
    expect(body.check.fileCount).toBe(2);
    expect(body.check.verificationDetected).toBe(true);
    expect(body.check.findings.map((finding) => finding.code)).toContain('acceptance-criteria');
    expect(body.check.findings.map((finding) => finding.code)).not.toContain('missing-files');
    expect((await plans.request('/plans/no-such-plan/check')).status).toBe(404);
  });
});

describe('GET /plans?q=', () => {
  async function searchTitles(query: string) {
    const res = await plans.request(`/plans?${query}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { plans: Array<{ title: string }>; total: number };
    return { titles: body.plans.map((p) => p.title), total: body.total };
  }

  // User story: a search finds text deep in a plan and ranks the best match first.
  test('returns matches in relevance order, including deep content hits', async () => {
    expect(DEEP_RATE_LIMIT_CONTENT.indexOf('rate limiting')).toBeGreaterThan(650);
    const { titles, total } = await searchTitles('q=rate%20limiting');
    expect(titles).toEqual(['Rate limiting for uploads', 'Harden the public gateway']);
    expect(total).toBe(2);
  });

  test('skips reading plan bodies excluded by agent or workspace', async () => {
    const [plan] = getIndexablePlans();
    if (!plan) throw new Error('Expected an indexed plan');
    const { content } = plan;
    const read = mock(() => content);
    Object.defineProperty(plan, 'content', { get: read });
    try {
      expect((await searchTitles('q=rate+limiting&agent=cursor')).total).toBe(0);
      expect((await searchTitles('q=rate+limiting&workspace=other-project')).total).toBe(0);
      expect(read).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(plan, 'content', { value: content, writable: true });
    }
  });

  test('keeps relevance and totals when paging within a workspace substring', async () => {
    const query = 'q=rate+limiting&agent=junie&workspace=plans-route-ws&offset=1&limit=1';
    expect(await searchTitles(query)).toEqual({ titles: ['Harden the public gateway'], total: 2 });
    expect((await searchTitles('q=rate+limiting&agent=&workspace=')).total).toBe(2);
  });

  // User story: an explicit sort still wins over relevance.
  test('re-sorts search results when sort is given', async () => {
    const { titles } = await searchTitles('q=rate%20limiting&sort=updatedAt');
    expect(titles).toEqual(['Harden the public gateway', 'Rate limiting for uploads']);
  });
});

describe('POST /plans/:id/paths/exists', () => {
  // User story: a local plan can validate exact, ambiguous, missing, and unsafe paths.
  test('reports found, ambiguous, and missing statuses', async () => {
    const res = await postJson(`/plans/${planId}/paths/exists`, {
      paths: ['src/main.ts', 'App.tsx', 'does/not/exist.ts', join(outside, 'secret.ts')],
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: Record<string, { status: string }> };
    expect(body.results['src/main.ts']?.status).toBe('found');
    expect(body.results['App.tsx']?.status).toBe('ambiguous');
    expect(body.results['does/not/exist.ts']?.status).toBe('missing');
    expect(body.results[join(outside, 'secret.ts')]?.status).toBe('missing');
  });

  // User story: malformed browser requests fail without touching the filesystem.
  test('rejects non-array payloads', async () => {
    const res = await postJson(`/plans/${planId}/paths/exists`, { paths: 'src/main.ts' });
    expect(res.status).toBe(400);
  });

  // User story: an unknown plan cannot nominate a local workspace by id alone.
  test('404s for unknown plans', async () => {
    const res = await postJson('/plans/nope/paths/exists', { paths: ['a.ts'] });
    expect(res.status).toBe(404);
  });

  // User story: a cloud Convex id resolves to its already-indexed local source plan.
  test('bridges a cloud plan id through its indexed source file', async () => {
    const res = await postJson('/plans/cloud-plan-id/paths/exists', {
      paths: ['src/main.ts'],
      sourceFilePath: planFilePath,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: Record<string, { status: string }> };
    expect(body.results['src/main.ts']?.status).toBe('found');
  });

  // User story: a cloud plan cannot use an arbitrary file as a local workspace identity.
  test('rejects source files that are not in the local plan index', async () => {
    const res = await postJson('/plans/cloud-plan-id/paths/exists', {
      paths: ['secret.ts'],
      sourceFilePath: join(outside, 'secret.ts'),
    });
    expect(res.status).toBe(404);
  });
});

describe('GET /open-in/apps', () => {
  // User story: the open-with menu always offers the host file manager.
  test('returns a host catalog that always includes reveal', async () => {
    const res = await plans.request('/open-in/apps');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { available: boolean; apps: Array<{ id: string }> };
    expect(body.available).toBe(true);
    expect(body.apps.some((app) => app.id === 'reveal')).toBe(true);
  });
});

describe('POST /plans/:id/open-in', () => {
  // User story: source actions cannot open files outside the plan workspace.
  test('denies paths outside the workspace', async () => {
    const res = await postJson(`/plans/${planId}/open-in`, {
      path: join(outside, 'secret.ts'),
      appId: 'reveal',
    });
    expect(res.status).toBe(404);
  });

  // User story: traversal syntax cannot escape the plan workspace.
  test('denies traversal escapes', async () => {
    const res = await postJson(`/plans/${planId}/open-in`, {
      path: '../../etc/hosts',
      appId: 'reveal',
    });
    expect(res.status).toBe(404);
  });

  // User story: duplicate basenames prompt for a specific match instead of guessing.
  test('reports ambiguous paths instead of guessing', async () => {
    const res = await postJson(`/plans/${planId}/open-in`, { path: 'App.tsx', appId: 'reveal' });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { matches: string[] };
    expect(body.matches).toHaveLength(2);
  });

  // User story: unavailable editors return a useful failure without crashing the server.
  test('fails cleanly for unavailable applications', async () => {
    const res = await postJson(`/plans/${planId}/open-in`, {
      path: 'src/main.ts',
      appId: 'no-such-app',
    });
    expect(res.status).toBe(502);
    const body = (await res.json()) as { ok: boolean; error?: string };
    expect(body.ok).toBe(false);
    expect(body.error).toBeTruthy();
  });

  // User story: an open request must identify the source path to act on.
  test('requires a path', async () => {
    const res = await postJson(`/plans/${planId}/open-in`, { appId: 'reveal' });
    expect(res.status).toBe(400);
  });

  // User story: opening from a cloud plan uses the matching indexed local source safely.
  test('bridges a cloud plan id before opening a source file', async () => {
    const res = await postJson('/plans/cloud-plan-id/open-in', {
      path: 'src/main.ts',
      appId: 'no-such-app',
      sourceFilePath: planFilePath,
    });
    expect(res.status).toBe(502);
  });
});

describe('plan receipts', () => {
  beforeAll(async () => {
    // The plan's createdAt is the fixture file's real birthtime and git timestamps are whole
    // seconds, so the commit lands on the next second boundary. An open receipt window never
    // counts future commits, and fake timers cannot move file birthtimes or the git subprocess
    // clock, so wait for the platform clock to reach that second when it hasn't already.
    const committedAtSec = Math.ceil(ledgerPlanCreatedAt.getTime() / 1000);
    const waitMs = committedAtSec * 1000 - Date.now();
    if (waitMs > 0) await Bun.sleep(waitMs + 20);
    await writeFile(join(workspace, 'src', 'ledger.ts'), 'export const total = 42;\n');
    git(['commit', '-q', '--no-verify', '-am', 'Sum ledger totals'], {
      GIT_AUTHOR_DATE: `@${committedAtSec} +0000`,
      GIT_COMMITTER_DATE: `@${committedAtSec} +0000`,
    });
    clearPlanReceiptCache();
  });

  // User story: an unknown or hidden plan id never reveals repository history.
  test('404s for unknown plans', async () => {
    const res = await plans.request('/plans/nope/receipt');
    expect(res.status).toBe(404);
  });

  // User story: a plan whose file was later committed to main reads as landed, with evidence.
  test('reports a plan as landed once its mentioned file reaches main', async () => {
    const res = await plans.request(`/plans/${ledgerPlanId}/receipt`);
    expect(res.status).toBe(200);
    const { receipt } = (await res.json()) as { receipt: PlanReceipt };
    expect(receipt.planId).toBe(ledgerPlanId);
    expect(receipt.status).toBe('landed');
    expect(receipt.commits.map((commit) => commit.subject)).toEqual(['Sum ledger totals']);
    expect(receipt.commits[0]?.onDefaultBranch).toBe(true);
    expect(receipt.files.changed).toEqual(['src/ledger.ts']);
  });

  // User story: list rows fetch every summary at once and match them to plans by id.
  test('summarizes receipts keyed by plan id and narrows with ?ids=', async () => {
    const all = await plans.request('/receipts');
    expect(all.status).toBe(200);
    const allBody = (await all.json()) as { receipts: Record<string, PlanReceiptSummary> };
    expect(allBody.receipts[ledgerPlanId]).toMatchObject({
      planId: ledgerPlanId,
      status: 'landed',
      changedFiles: 1,
      mentionedFiles: 1,
      commits: 1,
    });
    expect(allBody.receipts[planId]?.planId).toBe(planId);

    const subset = await plans.request(`/receipts?ids=${encodeURIComponent(ledgerPlanId)}`);
    const subsetBody = (await subset.json()) as { receipts: Record<string, PlanReceiptSummary> };
    expect(Object.keys(subsetBody.receipts)).toEqual([ledgerPlanId]);
  });
});

describe('session cost route', () => {
  test('returns explicit unavailable for unsupported agents without scanning usage', async () => {
    const res = await plans.request(`/plans/${planId}/session-cost`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      sessionCost: { status: 'unavailable', reason: 'unsupported-agent', costUsd: null },
    });
  });
  test('unknown plans cannot nominate an arbitrary session', async () => {
    expect((await plans.request('/plans/nope/session-cost')).status).toBe(404);
  });
});

describe('POST /file-plan-counts', () => {
  test('batches unique path counts without full plan or receipt payloads', async () => {
    const response = await postJson('/file-plan-counts', {
      paths: ['src/main.ts', 'src/main.ts', 'src/missing.ts'],
      workspace,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      counts: [
        { path: 'src/main.ts', count: 3, exact: true },
        { path: 'src/missing.ts', count: 0, exact: true },
      ],
    });
  });
  test('rejects invalid scopes and oversized batches before lookup', async () => {
    for (const body of [
      null,
      { paths: 'src/main.ts' },
      { paths: Array(21).fill('src/main.ts') },
      { paths: [''] },
      { paths: ['a\0.ts'] },
      { paths: ['src/main.ts'], workspace: 5 },
      { paths: ['src/main.ts'], workspace, allWorkspaces: true },
      { paths: ['src/main.ts'], workspace: '/does-not-exist' },
    ]) {
      expect((await postJson('/file-plan-counts', body)).status).toBe(400);
    }
  });
});

test('handoff CLI catalog contains only supported target IDs and labels', async () => {
  const res = await plans.request('/open-in/agent-clis');
  expect(res.status).toBe(200);
  const body = (await res.json()) as { apps: { id: string; label: string }[] };
  expect(Array.isArray(body.apps)).toBe(true);
  for (const app of body.apps) {
    expect(['codex', 'claude']).toContain(app.id);
    expect(typeof app.label).toBe('string');
  }
});

describe('read-content baselines', () => {
  async function currentPlan() {
    const response = await plans.request(`/plans/${planId}`);
    return (await response.json()) as { title: string; content: string; updatedAt: string };
  }
  test('records the displayed revision and returns the actual prior content after a scan', async () => {
    const first = await currentPlan();
    const read = await postJson(`/plans/${planId}/read`, first);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ baseline: null, reason: 'first-read' });
    try {
      await writeFile(
        planFilePath,
        PLAN_CONTENT + '\n## Follow-up\n\n1. Add a retry when the cache is cold.\n',
      );
      await scan();
      const next = await currentPlan();
      const nextRead = await postJson(`/plans/${planId}/read`, next);
      expect(nextRead.status).toBe(200);
      expect(await nextRead.json()).toMatchObject({
        reason: 'available',
        baseline: { content: first.content },
      });
      const cleared = await plans.request(`/plans/${planId}/read`, { method: 'DELETE' });
      expect(cleared.status).toBe(200);
      expect(await (await postJson(`/plans/${planId}/read`, next)).json()).toMatchObject({
        baseline: null,
        reason: 'first-read',
      });
    } finally {
      await writeFile(planFilePath, PLAN_CONTENT);
      await scan();
    }
  });
  test('rejects stale/unloaded content without changing the remembered baseline', async () => {
    const current = await currentPlan();
    for (const body of [null, [], 'text', 1, {}]) {
      const malformed = await postJson(`/plans/${planId}/read`, body);
      expect(malformed.status).toBe(400);
    }
    for (const changed of [
      { content: '' },
      { title: 'stale title' },
      { updatedAt: '2000-01-01' },
    ]) {
      const response = await postJson(`/plans/${planId}/read`, { ...current, ...changed });
      expect(response.status).toBe(409);
    }
    expect((await postJson('/plans/unknown/read', current)).status).toBe(404);
    expect((await plans.request('/plans/unknown/read', { method: 'DELETE' })).status).toBe(404);
  });
});

describe('request hardening', () => {
  // User story: a null or non-object body is a client error, not a 500.
  test('rejects null JSON bodies and non-string writeback ids', async () => {
    expect((await postJson(`/plans/${planId}/paths/exists`, null)).status).toBe(400);
    expect((await postJson(`/plans/${planId}/open-in`, null)).status).toBe(400);
    expect((await postJson(`/plans/${planId}/annotations`, null)).status).toBe(400);
    expect((await postJson('/plan-sources', null)).status).toBe(400);
    const patched = await plans.request(`/plans/${planId}/annotations/any`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ writebackId: 42 }),
    });
    expect(patched.status).toBe(400);
  });

  // User story: garbage pagination falls back to defaults instead of an empty NaN page.
  test('ignores non-numeric plan list pagination', async () => {
    const body = (await (await plans.request('/plans?limit=abc&offset=xyz')).json()) as {
      limit: number;
      offset: number;
      plans: unknown[];
    };
    expect(body.limit).toBe(50);
    expect(body.offset).toBe(0);
    expect(body.plans.length).toBeGreaterThan(0);
  });

  // User story: a mistyped plan source cannot make Agendex watch the whole disk or home.
  test('refuses filesystem roots and the home directory as plan sources', async () => {
    for (const path of [parse(workspace).root, homedir()]) {
      const res = await postJson('/plan-sources', { path });
      expect(res.status).toBe(400);
    }
  });
});

describe('local plan authoring', () => {
  // User story: a dashboard user writes a plan, sees it in the list, then edits it on disk.
  test('creates a plan file for a known agent and edits it with PATCH', async () => {
    const created = await postJson('/plans', {
      agent: 'junie',
      title: 'Archive stale sessions',
      content: 'Move sessions older than 90 days to cold storage.',
    });
    expect(created.status).toBe(201);
    const plan = (await created.json()) as { id: string; filePath: string };
    expect(plan.filePath.startsWith(join(workspace, '.junie', 'plans'))).toBe(true);
    expect(await Bun.file(plan.filePath).text()).toBe(
      '# Archive stale sessions\n\nMove sessions older than 90 days to cold storage.',
    );
    // A rescan reloads overrides from config: the short plan must stay visible.
    await scan();
    const listed = (await (await plans.request('/plans?limit=200')).json()) as {
      plans: Array<{ id: string }>;
    };
    expect(listed.plans.some((p) => p.id === plan.id)).toBe(true);

    const edited = await plans.request(`/plans/${plan.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '# Archive stale sessions\n\nKeep 30 days hot.' }),
    });
    expect(edited.status).toBe(200);
    expect(await Bun.file(plan.filePath).text()).toBe(
      '# Archive stale sessions\n\nKeep 30 days hot.',
    );
  });

  // User story: a symlinked plan file in a watched repo cannot redirect a save outside it.
  test('refuses to edit a plan whose source file is a symlink', async () => {
    const created = await postJson('/plans', { agent: 'junie', title: 'Linked', content: 'Body' });
    const plan = (await created.json()) as { id: string; filePath: string };
    const outside = join(workspace, 'outside.txt');
    await writeFile(outside, 'keep me');
    await rm(plan.filePath);
    await symlink(outside, plan.filePath);

    const edited = await plans.request(`/plans/${plan.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'overwritten' }),
    });
    expect(edited.status).toBe(403);
    expect(await Bun.file(outside).text()).toBe('keep me');
  });

  // User story: a crafted request cannot inject frontmatter or write for an unknown agent.
  test('rejects unknown agents, multi-line titles, and empty content', async () => {
    const base = { agent: 'junie', title: 'Plan', content: 'Body' };
    for (const body of [
      { ...base, agent: 'junie\ninjected: true' },
      { ...base, agent: 'not-an-agent' },
      { ...base, title: 'Plan\n---' },
      { ...base, content: '   ' },
      { ...base, title: 42 },
    ]) {
      expect((await postJson('/plans', body)).status).toBe(400);
    }
    const missing = await plans.request('/plans/unknown', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'x' }),
    });
    expect(missing.status).toBe(404);
  });
});
