import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, sep } from 'node:path';
import {
  antigravityAdapter,
  codeBuddyAdapter,
  commandCodeAdapter,
  droidAdapter,
  geminiCliAdapter,
  githubCopilotAdapter,
  junieAdapter,
  kiloAdapter,
  kimiCodeAdapter,
  kiroAdapter,
  muxAdapter,
  qwenCodeAdapter,
  windsurfAdapter,
} from './file-artifact-adapters.ts';
import { ohMyOpencodeAdapter } from './oh-my-opencode.ts';

const ENV_NAMES = [
  'HOME',
  'XDG_DATA_HOME',
  'AGENDEX_HOME',
  'AGENDEX_ANTIGRAVITY_PLAN_DIRS',
  'AGENDEX_CODEBUDDY_PLAN_DIRS',
  'AGENDEX_COMMAND_CODE_PLAN_DIRS',
  'AGENDEX_DROID_PLAN_DIRS',
  'AGENDEX_GEMINI_CLI_PLAN_DIRS',
  'AGENDEX_GITHUB_COPILOT_PLAN_DIRS',
  'AGENDEX_JUNIE_PLAN_DIRS',
  'AGENDEX_KILO_PLAN_DIRS',
  'AGENDEX_KIRO_PLAN_DIRS',
  'AGENDEX_KIMI_CODE_PLAN_DIRS',
  'AGENDEX_MUX_PLAN_DIRS',
  'AGENDEX_QWEN_CODE_PLAN_DIRS',
  'AGENDEX_WINDSURF_PLAN_DIRS',
] as const;

const originalEnv = Object.fromEntries(ENV_NAMES.map((name) => [name, process.env[name]]));
let tempRoot: string | undefined;

afterEach(async () => {
  for (const name of ENV_NAMES) {
    const value = originalEnv[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
  tempRoot = undefined;
});

async function createPlan(path: string): Promise<void> {
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, '# Authentication Plan\n\n- [ ] Add OAuth callback\n- [ ] Add tests\n');
}

test('documented Markdown artifact adapters parse only their plan locations', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-artifact-adapters-'));
  const copilotRoot = join(tempRoot, 'copilot-plans');
  const antigravityRoot = join(tempRoot, 'antigravity-plans');
  const kimiRoot = join(tempRoot, 'kimi', 'plans');
  const muxRoot = join(tempRoot, 'mux-plans');
  const windsurfRoot = join(tempRoot, 'windsurf-plans');
  const commandCodeRoot = join(tempRoot, 'commandcode-plans');
  process.env.AGENDEX_ANTIGRAVITY_PLAN_DIRS = antigravityRoot;
  process.env.AGENDEX_GITHUB_COPILOT_PLAN_DIRS = copilotRoot;
  process.env.AGENDEX_KIMI_CODE_PLAN_DIRS = kimiRoot;
  process.env.AGENDEX_MUX_PLAN_DIRS = muxRoot;
  process.env.AGENDEX_WINDSURF_PLAN_DIRS = windsurfRoot;
  process.env.AGENDEX_COMMAND_CODE_PLAN_DIRS = commandCodeRoot;

  const cases = [
    [
      antigravityAdapter,
      join(antigravityRoot, 'conversation-1', 'implementation_plan.md'),
      antigravityRoot,
    ],
    [
      codeBuddyAdapter,
      join(tempRoot, 'repo', '.codebuddy', 'plans', 'auth.md'),
      join(tempRoot, 'repo', '.codebuddy', 'plans'),
    ],
    [
      droidAdapter,
      join(tempRoot, 'repo', '.factory', 'docs', '2026-07-09-auth.md'),
      join(tempRoot, 'repo', '.factory', 'docs'),
    ],
    [
      geminiCliAdapter,
      join(tempRoot, 'repo', '.gemini', 'plans', 'auth.md'),
      join(tempRoot, 'repo', '.gemini', 'plans'),
    ],
    [githubCopilotAdapter, join(copilotRoot, 'session-1', 'plan.md'), copilotRoot],
    [
      junieAdapter,
      join(tempRoot, 'repo', '.junie', 'plans', 'auth.md'),
      join(tempRoot, 'repo', '.junie', 'plans'),
    ],
    [
      kiloAdapter,
      join(tempRoot, 'repo', '.kilo', 'plans', 'auth.md'),
      join(tempRoot, 'repo', '.kilo', 'plans'),
    ],
    [kimiCodeAdapter, join(kimiRoot, 'auth.md'), kimiRoot],
    [muxAdapter, join(muxRoot, 'project', 'workspace-a.md'), muxRoot],
    [
      qwenCodeAdapter,
      join(tempRoot, 'repo', '.qwen', 'plans', 'auth.md'),
      join(tempRoot, 'repo', '.qwen', 'plans'),
    ],
    [windsurfAdapter, join(windsurfRoot, 'auth.md'), windsurfRoot],
    [commandCodeAdapter, join(commandCodeRoot, 'auth.md'), commandCodeRoot],
  ] as const;

  for (const [adapter, path, scanRoot] of cases) {
    await createPlan(path);
    expect(adapter.matches(path, scanRoot)).toBe(true);
    const plans = await adapter.parse(path, scanRoot);
    expect(plans).toHaveLength(1);
    expect(plans[0]?.agent).toBe(adapter.agent);
    expect(plans[0]?.title).toBe('Authentication Plan');
    expect(plans[0]?.metadata.source).toBe('markdown-artifact');
    expect(plans[0]?.metadata.revision).toMatch(/^[a-f0-9]{64}$/);
    expect(plans[0]?.metadata.sourcePaths).toEqual([path]);
  }
});

test('Command Code indexes live plans and ignores review-round snapshots', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-commandcode-'));
  const plansRoot = join(tempRoot, '.commandcode', 'plans');
  process.env.HOME = tempRoot;
  delete process.env.AGENDEX_COMMAND_CODE_PLAN_DIRS;

  const livePlan = join(plansRoot, 'rate-limiter.md');
  const versionSnapshot = join(plansRoot, 'versions', 'rate-limiter-v1.md');
  await createPlan(livePlan);
  await createPlan(versionSnapshot);

  expect(commandCodeAdapter.getSearchPaths()).toEqual([plansRoot]);
  expect(commandCodeAdapter.matches(livePlan)).toBe(true);
  expect(commandCodeAdapter.matches(versionSnapshot)).toBe(false);

  const plans = await commandCodeAdapter.parse(livePlan);
  expect(plans).toHaveLength(1);
  expect(plans[0]?.agent).toBe('commandcode');
  expect(plans[0]?.metadata.product).toBe('Command Code');
  expect(await commandCodeAdapter.parse(versionSnapshot)).toEqual([]);
});

test('Antigravity rejects marker-shaped paths outside its declared roots', () => {
  const archivedPlan = join(
    tmpdir(),
    'export',
    '.gemini',
    'antigravity',
    'old',
    'implementation_plan.md',
  );

  expect(antigravityAdapter.matches(archivedPlan)).toBe(false);
});

test('Antigravity accepts plans under a discovered project marker root', () => {
  const markerRoot = join(tmpdir(), 'repo', '.gemini', 'antigravity', 'artifacts');
  const discoveredPlan = join(markerRoot, 'implementation_plan.md');

  expect(antigravityAdapter.matches(discoveredPlan, markerRoot)).toBe(true);
});

test('Gemini rejects Markdown outside a plans directory under its temp root', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-gemini-temp-root-'));
  process.env.HOME = tempRoot;
  const tempPlansRoot = join(tempRoot, '.gemini', 'tmp');

  expect(geminiCliAdapter.matches(join(tempPlansRoot, 'session', 'notes.md'))).toBe(false);
  expect(
    geminiCliAdapter.matches(join(tempPlansRoot, 'project', 'session', 'plans', 'auth.md')),
  ).toBe(true);

  const configuredRoot = join(tempPlansRoot, 'custom');
  process.env.AGENDEX_GEMINI_CLI_PLAN_DIRS = configuredRoot;
  expect(geminiCliAdapter.matches(join(configuredRoot, 'notes.md'))).toBe(true);
});

test('marker-based adapters accept concrete roots and reject arbitrary marker paths', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-marker-roots-'));
  process.env.XDG_DATA_HOME = join(tempRoot, 'data');
  const exportRoot = join(tmpdir(), 'export');
  const cases = [
    [codeBuddyAdapter, join(exportRoot, '.codebuddy', 'plans', 'auth.md')],
    [droidAdapter, join(exportRoot, '.factory', 'docs', 'auth.md')],
    [geminiCliAdapter, join(exportRoot, '.gemini', 'plans', 'auth.md')],
    [junieAdapter, join(exportRoot, '.junie', 'plans', 'auth.md')],
    [kiloAdapter, join(exportRoot, '.kilo', 'plans', 'auth.md')],
    [kiroAdapter, join(exportRoot, '.kiro', 'specs', 'oauth-login', 'tasks.md')],
    [qwenCodeAdapter, join(exportRoot, '.qwen', 'plans', 'auth.md')],
    [ohMyOpencodeAdapter, join(exportRoot, '.sisyphus', 'plans', 'auth.md')],
  ] as const;

  for (const [adapter, archivedPlan] of cases) {
    expect(adapter.matches(archivedPlan, exportRoot)).toBe(false);
  }

  const markerRoot = join(tempRoot, 'repo', '.sisyphus', 'plans');
  const planPath = join(markerRoot, 'auth.md');
  await createPlan(planPath);
  for (const scanRoot of [markerRoot, `${markerRoot.toUpperCase()}/nested/..`]) {
    expect(ohMyOpencodeAdapter.matches(planPath, scanRoot)).toBe(true);
    expect(await ohMyOpencodeAdapter.parse(planPath, scanRoot)).toHaveLength(1);
  }

  const sessionRoot = join(process.env.XDG_DATA_HOME, 'opencode', 'storage', 'session', 'project');
  await mkdir(sessionRoot, { recursive: true });
  await writeFile(
    join(sessionRoot, 'session.json'),
    JSON.stringify({ id: 'session', directory: join(tempRoot, 'repo') }),
  );
  expect(ohMyOpencodeAdapter.getSearchPaths()).toContain(markerRoot);
  for (const scanRoot of [exportRoot, undefined]) {
    expect(ohMyOpencodeAdapter.matches(planPath, scanRoot)).toBe(true);
    expect(await ohMyOpencodeAdapter.parse(planPath, scanRoot)).toHaveLength(1);
    const arbitraryPlan = join(exportRoot, '.sisyphus', 'plans', 'auth.md');
    expect(ohMyOpencodeAdapter.matches(arbitraryPlan, scanRoot)).toBe(false);
    expect(await ohMyOpencodeAdapter.parse(arbitraryPlan, scanRoot)).toEqual([]);
  }

  expect(
    kimiCodeAdapter.matches(
      join(exportRoot, 'sessions', 'project', 'session', 'agents', 'main', 'plans', 'auth.md'),
      exportRoot,
    ),
  ).toBe(false);
});

test('simple project roots follow environment, home and cwd without widening marker access', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-roots-'));
  const cwd = process.cwd();
  const cases = [
    [codeBuddyAdapter, 'AGENDEX_CODEBUDDY_PLAN_DIRS', '.codebuddy/plans'],
    [droidAdapter, 'AGENDEX_DROID_PLAN_DIRS', '.factory/docs'],
    [junieAdapter, 'AGENDEX_JUNIE_PLAN_DIRS', '.junie/plans'],
    [kiloAdapter, 'AGENDEX_KILO_PLAN_DIRS', '.kilo/plans'],
  ] as const;
  try {
    for (const [adapter, env, marker] of cases) {
      process.chdir(cwd);
      process.env.AGENDEX_HOME = tempRoot;
      process.env[env] = ['~/exports', 'relative'].join(delimiter);
      const root = join(tempRoot, 'exports');
      const file = join(root, 'auth.MD');
      expect(adapter.matches(file)).toBe(true);
      expect(adapter.matches(`${root}${sep}..${sep}outside.md`, root)).toBe(false);
      expect(adapter.matches(join(`${root}-copy`, 'auth.md'), root)).toBe(false);
      expect(adapter.matches(join(cwd, 'relative', 'auth.md'))).toBe(true);

      process.chdir(tempRoot);
      expect(adapter.matches(join(cwd, 'relative', 'auth.md'))).toBe(false);
      expect(adapter.matches(join(process.cwd(), 'relative', 'auth.md'))).toBe(true);
      const newHome = join(tempRoot, 'alternate');
      process.env.AGENDEX_HOME = newHome;
      expect(adapter.matches(file)).toBe(false);
      expect(adapter.getWatchPaths()).toContain(join(newHome, 'exports'));
      if (adapter === droidAdapter) {
        expect(adapter.getSearchPaths()[0]).toBe(join(newHome, marker));
        expect(adapter.matches(join(tempRoot, marker, 'auth.md'))).toBe(false);
      }

      process.env[env] = root;
      expect(adapter.matches(file)).toBe(true);
      delete process.env[env];
      expect(adapter.matches(file, root)).toBe(false);
      const project = join(tempRoot, 'repo', marker);
      const plan = join(project, 'auth.md');
      expect(adapter.matches(plan, project)).toBe(true);
      expect(adapter.matches(plan, tempRoot)).toBe(false);
      expect(adapter.matches(`${project}${sep}..${sep}outside.md`, project)).toBe(false);
    }
  } finally {
    process.chdir(cwd);
  }
});

test('overlapping roots keep the first configured native path in plan metadata', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-root-order-'));
  const nested = join(tempRoot, 'nested');
  const path = join(nested, 'plan.md');
  await createPlan(path);
  for (const roots of [
    [tempRoot, nested],
    [nested, tempRoot],
  ]) {
    process.env.AGENDEX_KILO_PLAN_DIRS = roots.join(delimiter);
    expect((await kiloAdapter.parse(path))[0]?.metadata.artifactRoot).toBe(roots[0]);
  }
});

test('Kiro combines requirements, design, and tasks into one plan', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-kiro-adapter-'));
  const specDir = join(tempRoot, 'repo', '.kiro', 'specs', 'oauth-login');
  const requirements = join(specDir, 'requirements.md');
  const design = join(specDir, 'design.md');
  const tasks = join(specDir, 'tasks.md');
  await mkdir(specDir, { recursive: true });
  await writeFile(requirements, '# Requirements\n\nUsers can sign in.');
  await writeFile(design, '# Design\n\nUse OAuth PKCE.');
  await writeFile(tasks, '# Tasks\n\n- [ ] Implement callback');

  const markerRoot = join(tempRoot, 'repo', '.kiro', 'specs');
  const [fromRequirements] = await kiroAdapter.parse(requirements, markerRoot);
  const [fromTasks] = await kiroAdapter.parse(tasks, markerRoot);

  expect(fromRequirements?.id).toBe(fromTasks?.id);
  expect(fromTasks?.title).toBe('Oauth Login');
  expect(fromTasks?.content).toContain('## Requirements');
  expect(fromTasks?.content).toContain('## Design');
  expect(fromTasks?.content).toContain('## Tasks');
  expect(fromTasks?.filePath).toBe(tasks);
  expect(fromTasks?.metadata.sourcePaths).toEqual([requirements, design, tasks]);
  // Adapters report workspaces with POSIX separators (see normalizePath in
  // file-artifact-adapters.ts) so identity keys match across platforms.
  expect(fromTasks?.workspace).toBe(join(tempRoot, 'repo').replaceAll('\\', '/'));
});

test('writable artifact adapters persist edits', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-writable-adapter-'));
  const path = join(tempRoot, 'repo', '.codebuddy', 'plans', 'auth.md');
  await createPlan(path);
  const [plan] = await codeBuddyAdapter.parse(path, join(tempRoot, 'repo', '.codebuddy', 'plans'));
  expect(plan).toBeDefined();
  if (!plan) throw new Error('Expected CodeBuddy plan');

  expect(await codeBuddyAdapter.write(plan, '# Revised Plan\n\n- [ ] Ship')).toBe(true);
  expect(await Bun.file(path).text()).toContain('Revised Plan');
});

test('Gemini and Qwen honor configured plan directories', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-configured-plan-roots-'));
  process.env.HOME = tempRoot;
  const geminiSettingsDir = join(tempRoot, '.gemini');
  const qwenSettingsDir = join(tempRoot, '.qwen');
  const qwenPlans = join(tempRoot, 'qwen-custom-plans');
  await mkdir(geminiSettingsDir, { recursive: true });
  await mkdir(qwenSettingsDir, { recursive: true });
  await writeFile(
    join(geminiSettingsDir, 'settings.json'),
    JSON.stringify({ general: { plan: { directory: '.gemini/custom-plans' } } }),
  );
  await writeFile(
    join(qwenSettingsDir, 'settings.json'),
    JSON.stringify({ plansDirectory: qwenPlans }),
  );

  expect(geminiCliAdapter.getSearchPaths()).toContain(
    join(process.cwd(), '.gemini', 'custom-plans'),
  );
  expect(qwenCodeAdapter.getSearchPaths()).toContain(qwenPlans);
});
