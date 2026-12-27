import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import { mkdir, mkdtemp, realpath, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import { cursorAdapter } from '../adapters/cursor.ts';
import { commandCodeAdapter, droidAdapter } from '../adapters/file-artifact-adapters.ts';
import { ohMyOpencodeAdapter } from '../adapters/oh-my-opencode.ts';
import { openCodeAdapter } from '../adapters/opencode.ts';
import { plannotatorAdapter } from '../adapters/plannotator.ts';
import { getActiveAdapters, resolveAdapters, setActiveAdapters } from '../adapters/registry.ts';
import { getConfigDir, loadConfig, saveConfig } from '../config.ts';
import { hashPath } from '../hash.ts';
import type { AgentAdapter, Plan } from '../types.ts';
import {
  create,
  discoverProjectPlanDirs,
  getAgentStats,
  getAll,
  getIndexableById,
  getIndexablePlans,
  requestChanges,
  rescanFile,
  scan,
  setOnPlansChanged,
  setPlanValueOverride,
  update,
} from './plan-service.ts';
import * as planValue from './plan-value.ts';
import { collectWatchPaths, startWatching } from './watcher.ts';

const originalAdapters = getActiveAdapters();
const originalCwd = process.cwd();
const originalEnv: Record<string, string | undefined> = {
  AGENDEX_COMMAND_CODE_PLAN_DIRS: process.env.AGENDEX_COMMAND_CODE_PLAN_DIRS,
  AGENDEX_CONFIG_DIR: process.env.AGENDEX_CONFIG_DIR,
  AGENDEX_DEV: process.env.AGENDEX_DEV,
  AGENDEX_DROID_PLAN_DIRS: process.env.AGENDEX_DROID_PLAN_DIRS,
  HOME: process.env.HOME,
  USERPROFILE: process.env.USERPROFILE,
  HOMEDRIVE: process.env.HOMEDRIVE,
  HOMEPATH: process.env.HOMEPATH,
  XDG_DATA_HOME: process.env.XDG_DATA_HOME,
};

let tempHome: string | undefined;

function restoreEnv(name: keyof typeof originalEnv) {
  const value = originalEnv[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

afterEach(async () => {
  setActiveAdapters(originalAdapters);
  setOnPlansChanged(() => {});
  process.chdir(originalCwd);
  restoreEnv('AGENDEX_COMMAND_CODE_PLAN_DIRS');
  restoreEnv('AGENDEX_CONFIG_DIR');
  restoreEnv('AGENDEX_DEV');
  restoreEnv('AGENDEX_DROID_PLAN_DIRS');
  restoreEnv('HOME');
  restoreEnv('USERPROFILE');
  restoreEnv('HOMEDRIVE');
  restoreEnv('HOMEPATH');
  restoreEnv('XDG_DATA_HOME');

  if (tempHome) {
    await rm(tempHome, { recursive: true, force: true });
    tempHome = undefined;
  }
});

async function useTempHome(prefix: string): Promise<string> {
  tempHome = await mkdtemp(join(tmpdir(), prefix));
  const parsedHome = parse(tempHome);

  process.env.AGENDEX_CONFIG_DIR = join(tempHome, '.agendex-dev');
  process.env.AGENDEX_DEV = '1';
  process.env.HOME = tempHome;
  process.env.USERPROFILE = tempHome;
  process.env.HOMEDRIVE = parsedHome.root.slice(0, 2);
  process.env.HOMEPATH = tempHome.slice(parsedHome.root.length - 1);

  return tempHome;
}

test('a daemon writeback updates the plan without silencing other store notifications', async () => {
  await useTempHome('agendex-writeback-');
  setActiveAdapters([{ ...plannotatorAdapter, requestChanges: async () => true }]);
  await scan();
  const plan = await create('plannotator', 'Review', 'Initial draft');
  plan.metadata.plannotator = { kind: 'live-session', status: 'pending' };
  const snapshots: Plan[][] = [];
  setOnPlansChanged((plans) => snapshots.push(plans));

  const approval = { action: 'approve', feedback: '' } as const;
  expect(await requestChanges(plan.id, approval, { notifyStore: false })).toBe(true);
  expect(plan.metadata.plannotator).toMatchObject({
    status: 'approved',
    lastWritebackStatus: 'sent',
  });
  expect(snapshots).toHaveLength(0);

  expect(await requestChanges(plan.id, { feedback: 'Please revise' })).toBe(true);
  expect(snapshots).toEqual([[plan]]);
  expect(await update(plan.id, 'Revised draft')).toBe(true);
  expect(snapshots).toEqual([[plan], [plan]]);
});

// Adding a plan source during a scan should be indexed before the mutating request returns.
test('overlapping scan requests queue one serialized follow-up traversal', async () => {
  const home = await useTempHome('agendex-serialized-scan-');
  const plansDir = join(home, 'agent-plans');
  const planPath = join(plansDir, 'first.md');
  const addedPlanPath = join(plansDir, 'added.md');
  await mkdir(plansDir, { recursive: true });
  await writeFile(planPath, '# Plan', 'utf8');

  const parsedPaths: string[] = [];
  let releaseParse: (() => void) | undefined;
  const parseGate = new Promise<void>((resolve) => {
    releaseParse = resolve;
  });
  const adapter: AgentAdapter = {
    agent: 'test',
    writable: false,
    getSearchPaths: () => [plansDir],
    getWatchPaths: () => [],
    matches: (filePath) => filePath.endsWith('.md'),
    parse: async (filePath) => {
      parsedPaths.push(filePath);
      if (filePath === planPath && parsedPaths.length === 1) await parseGate;
      return [
        {
          id: hashPath(filePath),
          agent: 'test',
          title: 'Indexed plan',
          content: '# Indexed plan\n\nImplement the complete change and verify it.',
          filePath,
          format: 'md',
          createdAt: new Date(0),
          updatedAt: new Date(0),
          metadata: {},
        },
      ];
    },
    write: async () => false,
  };
  setActiveAdapters([adapter]);

  const first = scan();
  while (parsedPaths.length === 0) await Bun.sleep(1);
  await writeFile(addedPlanPath, '# Added plan', 'utf8');
  const second = scan();
  expect(second).toBe(first);
  releaseParse?.();
  await Promise.all([first, second]);

  expect(parsedPaths.filter((filePath) => filePath === planPath)).toHaveLength(2);
  expect(parsedPaths).toContain(addedPlanPath);
  expect(getAll().map((plan) => plan.filePath)).toContain(addedPlanPath);
});

// Slow WSL safety polls must not keep extending a scan queue that can never drain.
test('passive polling coalesces without queuing a follow-up traversal', async () => {
  const home = await useTempHome('agendex-passive-scan-');
  const plansDir = join(home, 'agent-plans');
  const planPath = join(plansDir, 'plan.md');
  await mkdir(plansDir, { recursive: true });
  await writeFile(planPath, '# Plan', 'utf8');

  let parseCalls = 0;
  let releaseParse: (() => void) | undefined;
  const parseGate = new Promise<void>((resolve) => {
    releaseParse = resolve;
  });
  const adapter: AgentAdapter = {
    agent: 'test',
    writable: false,
    getSearchPaths: () => [plansDir],
    getWatchPaths: () => [],
    matches: (filePath) => filePath === planPath,
    parse: async () => {
      parseCalls += 1;
      await parseGate;
      return [];
    },
    write: async () => false,
  };
  setActiveAdapters([adapter]);

  const first = scan();
  while (parseCalls === 0) await Bun.sleep(1);
  const passive = scan({ queueIfBusy: false });
  releaseParse?.();
  await Promise.all([first, passive]);

  expect(parseCalls).toBe(1);
});

// A failed traversal must release queued callers and allow the next refresh to recover.
test('scan queue clears after a traversal failure', async () => {
  const home = await useTempHome('agendex-failed-scan-');
  const plansDir = join(home, 'agent-plans');
  const planPath = join(plansDir, 'plan.md');
  await mkdir(plansDir, { recursive: true });
  await writeFile(planPath, '# Plan', 'utf8');

  let attempts = 0;
  let releaseFailure: (() => void) | undefined;
  const failureGate = new Promise<void>((resolve) => {
    releaseFailure = resolve;
  });
  const adapter: AgentAdapter = {
    agent: 'test',
    writable: false,
    getSearchPaths: () => [plansDir],
    getWatchPaths: () => [],
    matches: (filePath) => filePath === planPath,
    parse: async () => {
      attempts += 1;
      if (attempts === 1) await failureGate;
      return [];
    },
    write: async () => false,
  };
  setActiveAdapters([adapter]);
  // A single unreadable source no longer fails a scan (its plans are kept), so
  // fail the traversal from the change notification instead.
  let failNotification = true;
  setOnPlansChanged(() => {
    if (!failNotification) return;
    failNotification = false;
    throw new Error('scan failed');
  });

  const first = scan();
  while (attempts === 0) await Bun.sleep(1);
  const queued = scan();
  expect(queued).toBe(first);
  const outcome = first.then(
    () => null,
    (error: unknown) => error,
  );
  releaseFailure?.();

  const failure = await outcome;
  expect(failure instanceof Error).toBe(true);
  expect((failure as Error).message).toBe('scan failed');
  await scan();
  expect(attempts).toBe(2);
});

test('discovers documented project-local plan markers', async () => {
  const home = await useTempHome('agendex-project-markers-');
  const workspace = join(home, 'workspace');
  const markers = [
    ['.codebuddy/plans', 'codebuddy'],
    ['.factory/docs', 'droid'],
    ['.gemini/antigravity/artifacts', 'antigravity'],
    ['.gemini/plans', 'gemini-cli'],
    ['.junie/plans', 'junie'],
    ['.kilo/plans', 'kilo-cli'],
    ['.kiro/specs', 'kiro-cli'],
    ['.qwen/plans', 'qwen-code'],
  ] as const;
  for (const [marker] of markers) await mkdir(join(workspace, marker), { recursive: true });
  process.chdir(workspace);

  const discovered = discoverProjectPlanDirs();
  for (const [marker, agent] of markers) {
    const dir = await realpath(join(workspace, marker));
    expect(discovered.find((entry) => entry.agent === agent && entry.dir === dir)).toEqual({
      dir,
      agent,
    });
  }
});

test('home discovery includes project markers at depth four but not deeper', async () => {
  const home = await useTempHome('agendex-discovery-depth-');
  process.chdir(home);
  const repo = join(home, 'dev', 'team', 'repo');
  const plans = join(repo, 'src', '@plans');
  await mkdir(plans, { recursive: true });
  await mkdir(join(repo, 'other', 'nested', '@plans'), { recursive: true });

  expect(discoverProjectPlanDirs()).toEqual([{ dir: await realpath(plans), agent: 'plannotator' }]);
});

async function setupSisyphus(projectPath: string) {
  const home = await useTempHome('agendex-sisyphus-');
  process.chdir(home);
  const data = join(home, '.data');
  process.env.XDG_DATA_HOME = data;
  const project = join(data, 'opencode', 'storage', 'session', projectPath);
  const workspace = join(home, '.workspace');
  const plansDir = join(workspace, '.sisyphus', 'plans');
  const plan = join(plansDir, 'task.md');
  await mkdir(project, { recursive: true });
  await mkdir(plansDir, { recursive: true });
  await writeFile(plan, '# Plan: First');
  const sessions = ['a', 'b', 'c'].map((id) => join(project, `${id}.json`));
  for (const path of sessions) {
    await writeFile(path, JSON.stringify({ id: path, directory: workspace }));
  }
  setActiveAdapters([ohMyOpencodeAdapter]);
  return { project, plansDir, plan, sessions };
}

test('Sisyphus scans share workspace reads but watcher events parse their own session', async () => {
  const { plan, sessions } = await setupSisyphus('project');
  const discovery = spyOn(fsSync, 'readFileSync');
  const reads = spyOn(fs, 'readFile');
  try {
    await scan();
    expect(getAll()).toMatchObject([{ title: 'First', metadata: { source: 'plan-file' } }]);
    expect(reads.mock.calls.filter(([file]) => file === plan).length).toBeLessThanOrEqual(2);
    const jsonReads = discovery.mock.calls.filter(([file]) => sessions.includes(String(file)));
    expect(jsonReads).toHaveLength(sessions.length);
  } finally {
    reads.mockRestore();
    discovery.mockRestore();
  }

  await writeFile(plan, '# Plan: Edited');
  for (const path of sessions) {
    expect(await rescanFile(path)).toMatchObject([
      { title: 'Edited', metadata: { source: 'session-index', sessionId: path } },
    ]);
  }
  await scan();
  expect(getAll()).toMatchObject([{ title: 'Edited', metadata: { source: 'plan-file' } }]);
});

test('Sisyphus keeps session-only plans when direct discovery misses nested sessions', async () => {
  const { project, plansDir } = await setupSisyphus(join('project', 'sub'));
  expect(ohMyOpencodeAdapter.getSearchPaths()).not.toContain(plansDir);
  const order = await fs.readdir(project, { withFileTypes: true });
  const sessionId = order.map((entry) => join(project, entry.name)).at(-1);
  await scan();
  expect(getAll()).toMatchObject([
    { title: 'First', metadata: { source: 'session-index', sessionId } },
  ]);
  await rm(plansDir, { recursive: true });
  await scan();
  expect(getAll()).toEqual([]);
});

test('scan keeps adapter-parsed plans when a custom dir overlaps a discovered project dir', async () => {
  tempHome = await mkdtemp(join(tmpdir(), 'agendex-plan-service-'));
  const parsedHome = parse(tempHome);

  process.env.AGENDEX_CONFIG_DIR = join(tempHome, '.agendex-dev');
  process.env.AGENDEX_DEV = '1';
  process.env.HOME = tempHome;
  process.env.USERPROFILE = tempHome;
  process.env.HOMEDRIVE = parsedHome.root.slice(0, 2);
  process.env.HOMEPATH = tempHome.slice(parsedHome.root.length - 1);

  const workspaceDir = join(tempHome, 'workspace');
  const discoveredDir = join(workspaceDir, '.sisyphus', 'plans');
  const planPath = join(discoveredDir, 'roadmap.md');

  await mkdir(discoveredDir, { recursive: true });
  await writeFile(planPath, '# Generic title\n\nGeneric content\n', 'utf-8');
  const canonicalPlanPath = await realpath(planPath);
  process.chdir(workspaceDir);

  saveConfig({
    configVersion: 3,
    enabledAdapters: [],
    customPlanDirs: [discoveredDir],
  });

  const adapterPlan: Plan = {
    id: hashPath(planPath),
    agent: 'oh-my-opencode',
    title: 'Adapter Title',
    content: 'Adapter Content',
    filePath: planPath,
    format: 'md',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    workspace: workspaceDir,
    metadata: { source: 'adapter', rich: true },
  };

  const adapter: AgentAdapter = {
    agent: 'oh-my-opencode',
    writable: false,
    getSearchPaths: () => [],
    getWatchPaths: () => [],
    matches: (filePath) => filePath.endsWith('.md'),
    parse: async (filePath) =>
      (await realpath(filePath)) === canonicalPlanPath ? [adapterPlan] : [],
    write: async () => false,
  };

  setActiveAdapters([adapter]);

  await scan();

  const plans = getAll();
  expect(plans).toHaveLength(1);
  expect(plans[0]).toMatchObject({
    id: adapterPlan.id,
    title: adapterPlan.title,
    content: adapterPlan.content,
    workspace: workspaceDir,
    metadata: adapterPlan.metadata,
  });
});

test('scan keeps adapter-parsed plans when custom dir is a parent of adapter/discovered coverage', async () => {
  tempHome = await mkdtemp(join(tmpdir(), 'agendex-plan-service-parent-'));
  const parsedHome = parse(tempHome);

  process.env.AGENDEX_CONFIG_DIR = join(tempHome, '.agendex-dev');
  process.env.AGENDEX_DEV = '1';
  process.env.HOME = tempHome;
  process.env.USERPROFILE = tempHome;
  process.env.HOMEDRIVE = parsedHome.root.slice(0, 2);
  process.env.HOMEPATH = tempHome.slice(parsedHome.root.length - 1);

  const workspaceDir = join(tempHome, 'workspace');
  const discoveredDir = join(workspaceDir, '.sisyphus', 'plans');
  const planPath = join(discoveredDir, 'roadmap.md');

  await mkdir(discoveredDir, { recursive: true });
  await writeFile(planPath, '# Generic title\n\nGeneric content\n', 'utf-8');
  const canonicalPlanPath = await realpath(planPath);
  process.chdir(workspaceDir);

  saveConfig({
    configVersion: 3,
    enabledAdapters: [],
    customPlanDirs: [workspaceDir],
  });

  const adapterPlan: Plan = {
    id: hashPath(planPath),
    agent: 'oh-my-opencode',
    title: 'Adapter Title',
    content: 'Adapter Content',
    filePath: planPath,
    format: 'md',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    workspace: workspaceDir,
    metadata: { source: 'adapter', rich: true },
  };

  const adapter: AgentAdapter = {
    agent: 'oh-my-opencode',
    writable: false,
    getSearchPaths: () => [],
    getWatchPaths: () => [],
    matches: (filePath) => filePath.endsWith('.md'),
    parse: async (filePath) =>
      (await realpath(filePath)) === canonicalPlanPath ? [adapterPlan] : [],
    write: async () => false,
  };

  setActiveAdapters([adapter]);

  await scan();

  const plans = getAll();
  expect(plans).toHaveLength(1);
  expect(plans[0]).toMatchObject({
    id: adapterPlan.id,
    title: adapterPlan.title,
    content: adapterPlan.content,
    workspace: workspaceDir,
    metadata: adapterPlan.metadata,
  });
});

test('concurrent getAll during scan sees previous snapshot until scan completes', async () => {
  tempHome = await mkdtemp(join(tmpdir(), 'agendex-plan-service-race-'));
  const parsedHome = parse(tempHome);

  process.env.AGENDEX_CONFIG_DIR = join(tempHome, '.agendex-dev');
  process.env.AGENDEX_DEV = '1';
  process.env.HOME = tempHome;
  process.env.USERPROFILE = tempHome;
  process.env.HOMEDRIVE = parsedHome.root.slice(0, 2);
  process.env.HOMEPATH = tempHome.slice(parsedHome.root.length - 1);

  const plansDir = join(tempHome, 'plans');
  const planPath = join(plansDir, 'p.md');
  await mkdir(plansDir, { recursive: true });
  await writeFile(planPath, '# T\n\nbody\n', 'utf-8');

  const adapterPlan: Plan = {
    id: hashPath(planPath),
    agent: 'test-agent',
    title: 'T',
    content: 'body',
    filePath: planPath,
    format: 'md',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    metadata: {},
  };

  let parseCalls = 0;
  const parseStarted = Promise.withResolvers<void>();
  const parseGate = Promise.withResolvers<void>();
  const adapter: AgentAdapter = {
    agent: 'test-agent',
    writable: false,
    getSearchPaths: () => [plansDir],
    getWatchPaths: () => [],
    matches: (filePath) => filePath.endsWith('.md'),
    parse: async (filePath) => {
      parseCalls += 1;
      if (parseCalls > 1) {
        parseStarted.resolve();
        await parseGate.promise;
      }
      return filePath === planPath
        ? [{ ...adapterPlan, title: parseCalls > 1 ? 'Updated' : 'T' }]
        : [];
    },
    write: async () => false,
  };

  setActiveAdapters([adapter]);
  await scan();
  expect(getAll()).toHaveLength(1);

  const second = scan();
  await parseStarted.promise;
  try {
    expect(getAll().map((plan) => plan.title)).toEqual(['T']);
  } finally {
    parseGate.resolve();
  }
  await second;
  expect(getAll().map((plan) => plan.title)).toEqual(['Updated']);
});

test('rescanFile skips Cursor workspace discovery for unrelated Droid updates', async () => {
  const home = await useTempHome('agendex-rescan-droid-');
  const docs = join(home, '.factory', 'docs');
  const planPath = join(docs, 'cache.md');
  await mkdir(docs, { recursive: true });
  await writeFile(planPath, '# Cache');
  const getSearchPaths = mock(cursorAdapter.getSearchPaths);
  setActiveAdapters([{ ...cursorAdapter, getSearchPaths }, droidAdapter]);

  expect((await rescanFile(planPath))[0]?.agent).toBe('droid');
  expect(getSearchPaths).not.toHaveBeenCalled();
});

test('rescanFile checks current Cursor workspace trust for plan updates and deletions', async () => {
  const home = await useTempHome('agendex-rescan-cursor-');
  const workspacePath = join(home, 'repo');
  const plans = join(workspacePath, '.cursor', 'plans');
  const planPath = join(plans, 'cache.plan.md');
  const project = join(home, '.cursor', 'projects', 'repo');
  const trust = join(project, '.workspace-trusted');
  await mkdir(plans, { recursive: true });
  await mkdir(project, { recursive: true });
  await writeFile(planPath, '# Cache');
  setActiveAdapters([cursorAdapter]);

  expect(await rescanFile(planPath)).toEqual([]);
  await writeFile(trust, JSON.stringify({ workspacePath }));
  expect((await rescanFile(planPath))[0]?.agent).toBe('cursor');
  await rm(planPath);
  expect((await rescanFile(planPath))[0]?.filePath).toBe(planPath);
  expect(getAll().some((plan) => plan.filePath === planPath)).toBe(false);
  await rm(trust);
  await writeFile(planPath, '# Untrusted');
  expect(await rescanFile(planPath)).toEqual([]);
});

test('rescanFile continues to later matching adapters when an empty adapter does not own the stored plan', async () => {
  tempHome = await mkdtemp(join(tmpdir(), 'agendex-plan-service-rescan-'));
  const parsedHome = parse(tempHome);

  process.env.AGENDEX_CONFIG_DIR = join(tempHome, '.agendex-dev');
  process.env.AGENDEX_DEV = '1';
  process.env.HOME = tempHome;
  process.env.USERPROFILE = tempHome;
  process.env.HOMEDRIVE = parsedHome.root.slice(0, 2);
  process.env.HOMEPATH = tempHome.slice(parsedHome.root.length - 1);

  const plansDir = join(tempHome, 'plans');
  const planPath = join(plansDir, 'p.md');
  await mkdir(plansDir, { recursive: true });
  await writeFile(planPath, '# T\n\nbody\n', 'utf-8');

  const adapterPlan: Plan = {
    id: hashPath(planPath),
    agent: 'second-agent',
    title: 'T',
    content: 'body',
    filePath: planPath,
    format: 'md',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    metadata: {},
  };

  const emptyAdapter: AgentAdapter = {
    agent: 'first-agent',
    writable: false,
    getSearchPaths: () => [plansDir],
    getWatchPaths: () => [],
    matches: (filePath) => filePath.endsWith('.md'),
    parse: async () => [],
    write: async () => false,
  };
  const owningAdapter: AgentAdapter = {
    agent: 'second-agent',
    writable: false,
    getSearchPaths: () => [plansDir],
    getWatchPaths: () => [],
    matches: (filePath) => filePath.endsWith('.md'),
    parse: async (filePath) => (filePath === planPath ? [adapterPlan] : []),
    write: async () => false,
  };

  setActiveAdapters([emptyAdapter, owningAdapter]);
  await scan();
  expect(getAll()).toHaveLength(1);

  const rescanned = await rescanFile(planPath);

  expect(rescanned).toHaveLength(1);
  expect(getAll()).toHaveLength(1);
  expect(getAll()[0]).toMatchObject({ id: adapterPlan.id, agent: 'second-agent' });
});

test('rescanFile removes empty results owned by the matching adapter', async () => {
  tempHome = await mkdtemp(join(tmpdir(), 'agendex-plan-service-rescan-owned-'));
  const parsedHome = parse(tempHome);

  process.env.AGENDEX_CONFIG_DIR = join(tempHome, '.agendex-dev');
  process.env.AGENDEX_DEV = '1';
  process.env.HOME = tempHome;
  process.env.USERPROFILE = tempHome;
  process.env.HOMEDRIVE = parsedHome.root.slice(0, 2);
  process.env.HOMEPATH = tempHome.slice(parsedHome.root.length - 1);

  const plansDir = join(tempHome, 'plans');
  const planPath = join(plansDir, 'p.md');
  await mkdir(plansDir, { recursive: true });
  await writeFile(planPath, '# T\n\nbody\n', 'utf-8');

  const adapterPlan: Plan = {
    id: hashPath(planPath),
    agent: 'owned-agent',
    title: 'T',
    content: 'body',
    filePath: planPath,
    format: 'md',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    metadata: {},
  };

  let shouldParse = true;
  const adapter: AgentAdapter = {
    agent: 'owned-agent',
    writable: false,
    getSearchPaths: () => [plansDir],
    getWatchPaths: () => [],
    matches: (filePath) => filePath.endsWith('.md'),
    parse: async (filePath) => (shouldParse && filePath === planPath ? [adapterPlan] : []),
    write: async () => false,
  };

  setActiveAdapters([adapter]);
  await scan();
  expect(getAll()).toHaveLength(1);

  shouldParse = false;
  const rescanned = await rescanFile(planPath);

  expect(rescanned).toHaveLength(1);
  expect(rescanned[0]).toMatchObject({ id: adapterPlan.id, agent: 'owned-agent' });
  expect(getAll()).toHaveLength(0);
});

test('rescanFile removes plans that disappear from a multi-plan source', async () => {
  const home = await useTempHome('agendex-plan-service-multi-source-');
  const plansDir = join(home, 'structured');
  const sourcePath = join(plansDir, 'sessions.db');
  await mkdir(plansDir, { recursive: true });
  await writeFile(sourcePath, 'fixture');

  const plan = (id: string): Plan => ({
    id,
    agent: 'structured-agent',
    title: id,
    content: `# ${id}`,
    filePath: sourcePath,
    format: 'sqlite',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    metadata: { sourcePaths: [sourcePath] },
  });
  let plans = [plan('a'), plan('b')];
  const adapter: AgentAdapter = {
    agent: 'structured-agent',
    writable: false,
    getSearchPaths: () => [plansDir],
    getWatchPaths: () => [plansDir],
    getSourcePath: () => sourcePath,
    matches: (filePath) => filePath === sourcePath || filePath === `${sourcePath}-wal`,
    parse: async () => plans,
    write: async () => false,
  };

  setActiveAdapters([adapter]);
  await scan();
  expect(
    getAll()
      .map(({ id }) => id)
      .sort(),
  ).toEqual(['a', 'b']);

  plans = [plan('a')];
  await rescanFile(`${sourcePath}-wal`);

  expect(getAll().map(({ id }) => id)).toEqual(['a']);
});

test('discoverProjectPlanDirs keeps the nearest current-project marker when ancestors also match', async () => {
  tempHome = await mkdtemp(join(tmpdir(), 'agendex-plan-service-nearest-marker-'));
  const parsedHome = parse(tempHome);

  process.env.AGENDEX_CONFIG_DIR = join(tempHome, '.agendex-dev');
  process.env.AGENDEX_DEV = '1';
  process.env.HOME = tempHome;
  process.env.USERPROFILE = tempHome;
  process.env.HOMEDRIVE = parsedHome.root.slice(0, 2);
  process.env.HOMEPATH = tempHome.slice(parsedHome.root.length - 1);

  const workspaceDir = join(tempHome, 'workspace');
  const projectDir = join(workspaceDir, 'project');
  const cwd = join(projectDir, 'src');
  const parentPlansDir = join(workspaceDir, '@plans');
  const projectPlansDir = join(projectDir, '@plans');

  await mkdir(parentPlansDir, { recursive: true });
  await mkdir(projectPlansDir, { recursive: true });
  await mkdir(cwd, { recursive: true });
  process.chdir(cwd);

  const discovered = discoverProjectPlanDirs()
    .filter((dir) => dir.agent === 'plannotator')
    .map((dir) => dir.dir);

  expect(discovered).toContain(await realpath(projectPlansDir));
  expect(discovered).not.toContain(await realpath(parentPlansDir));
});

test('scan annotates low-value adapter-derived plans while excluding them from indexable results', async () => {
  const home = await useTempHome('agendex-plan-service-low-value-');
  const plansDir = join(home, 'adapter-plans');
  const planPath = join(plansDir, 'prompt.md');
  await mkdir(plansDir, { recursive: true });
  await writeFile(planPath, 'Please fix the login bug', 'utf-8');

  saveConfig({
    configVersion: 3,
    enabledAdapters: [],
    customPlanDirs: [],
  });

  const adapterPlan: Plan = {
    id: hashPath(planPath),
    agent: 'test-agent',
    title: 'Prompt',
    content: 'Please fix the login bug',
    filePath: planPath,
    format: 'md',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    metadata: { source: 'adapter' },
  };

  const adapter: AgentAdapter = {
    agent: 'test-agent',
    writable: false,
    getSearchPaths: () => [plansDir],
    getWatchPaths: () => [],
    matches: (filePath) => filePath.endsWith('.md'),
    parse: async (filePath) => (filePath === planPath ? [adapterPlan] : []),
    write: async () => false,
  };

  setActiveAdapters([adapter]);
  // An uncached adapter can return the same object with fresh metadata.
  adapterPlan.metadata.planBlocks = 1;
  await scan();
  expect(getIndexableById(adapterPlan.id)?.metadata.planBlocks).toBe(1);
  delete adapterPlan.metadata.planBlocks;
  await scan();

  const plans = getAll();
  expect(plans).toHaveLength(1);
  expect(plans[0]?.metadata.source).toBe('adapter');
  expect(plans[0]?.metadata.lowValue).toBe(true);
  expect(plans[0]?.metadata.lowValueReasons).toContain('prompt-like');
  expect(getIndexablePlans()).toHaveLength(0);
  expect(getIndexableById(adapterPlan.id)).toBeUndefined();
  expect(getAgentStats().find((stat) => stat.agent === 'test-agent')?.planCount).toBe(0);
});

test('rescanFile annotates low-value adapter-derived plans', async () => {
  const home = await useTempHome('agendex-plan-service-rescan-low-value-');
  const plansDir = join(home, 'adapter-plans');
  const planPath = join(plansDir, 'prompt.md');
  await mkdir(plansDir, { recursive: true });
  await writeFile(planPath, 'Please update the README', 'utf-8');

  const adapterPlan: Plan = {
    id: hashPath(planPath),
    agent: 'test-agent',
    title: 'Prompt',
    content: 'Please update the README',
    filePath: planPath,
    format: 'md',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    metadata: { source: 'adapter' },
  };

  const adapter: AgentAdapter = {
    agent: 'test-agent',
    writable: false,
    getSearchPaths: () => [plansDir],
    getWatchPaths: () => [],
    matches: (filePath) => filePath.endsWith('.md'),
    parse: async (filePath) => (filePath === planPath ? [adapterPlan] : []),
    write: async () => false,
  };

  setActiveAdapters([adapter]);

  const plans = await rescanFile(planPath);

  expect(plans).toHaveLength(1);
  expect(plans[0]?.metadata.lowValue).toBe(true);
  expect(getAll().find((plan) => plan.id === adapterPlan.id)?.metadata.lowValue).toBe(true);
  expect(getIndexablePlans()).toHaveLength(0);
  expect(getIndexableById(adapterPlan.id)).toBeUndefined();
});

test('scan annotates low-value user-created and custom markdown plans', async () => {
  const home = await useTempHome('agendex-plan-service-source-scope-');
  const userPlansDir = join(getConfigDir(), 'plans');
  const userPlanPath = join(userPlansDir, 'heading-only.md');
  const customDir = join(home, 'custom-plans');
  const customPlanPath = join(customDir, 'prompt.md');

  await mkdir(userPlansDir, { recursive: true });
  await mkdir(customDir, { recursive: true });
  await writeFile(userPlanPath, '# Heading Only\n', 'utf-8');
  await writeFile(customPlanPath, 'Please fix login', 'utf-8');

  saveConfig({
    configVersion: 3,
    enabledAdapters: [],
    customPlanDirs: [customDir],
  });
  setActiveAdapters([]);

  await scan();

  const plans = getAll();
  expect(plans).toHaveLength(2);

  const userPlan = plans.find((plan) => plan.filePath === userPlanPath);
  const customPlan = plans.find((plan) => plan.filePath === customPlanPath);

  expect(userPlan?.metadata.userCreated).toBe(true);
  expect(userPlan?.metadata.lowValue).toBe(true);
  expect(userPlan?.metadata.lowValueReasons).toContain('heading-only');
  expect(customPlan?.metadata.source).toBe('custom-dir');
  expect(customPlan?.metadata.lowValue).toBe(true);
  expect(customPlan?.metadata.lowValueReasons).toContain('prompt-like');
  expect(getIndexablePlans()).toHaveLength(0);
});

test('scan reads hook-captured sessionId frontmatter and ignores the legacy latest placeholder', async () => {
  await useTempHome('agendex-plan-service-session-frontmatter-');
  const hooksDir = join(getConfigDir(), 'plans', 'hooks', 'codex');
  const sessionPlanPath = join(hooksDir, 'session-1', 'plan.md');
  const latestPlanPath = join(hooksDir, 'latest', 'plan.md');
  const emptyAgentPlanPath = join(hooksDir, 'session-2', 'plan.md');
  const body = '# Ship lineage\n\n- [ ] Parse session frontmatter\n- [ ] Add tests\n';

  await mkdir(join(hooksDir, 'session-1'), { recursive: true });
  await mkdir(join(hooksDir, 'latest'), { recursive: true });
  await mkdir(join(hooksDir, 'session-2'), { recursive: true });
  // An empty `agent:` must not capture the following frontmatter line as the agent.
  await writeFile(emptyAgentPlanPath, `---\nagent:\nsessionId: session-2\n---\n${body}`, 'utf-8');
  await writeFile(
    sessionPlanPath,
    `---\nagent: codex\nsource: hook\nsessionId: session-1\n---\n${body}`,
    'utf-8',
  );
  await writeFile(
    latestPlanPath,
    `---\nagent: codex\nsource: hook\nsessionId: latest\n---\n${body}`,
    'utf-8',
  );

  saveConfig({ configVersion: 3, enabledAdapters: [], customPlanDirs: [] });
  setActiveAdapters([]);

  await scan();

  const sessionPlan = getAll().find((plan) => plan.filePath === sessionPlanPath);
  const latestPlan = getAll().find((plan) => plan.filePath === latestPlanPath);
  expect(sessionPlan?.agent).toBe('codex');
  expect(sessionPlan?.metadata.sessionId).toBe('session-1');
  expect(sessionPlan?.metadata.sessionIdSource).toBe('frontmatter');
  expect(latestPlan).toBeDefined();
  expect(latestPlan?.metadata.sessionId).toBeUndefined();
  const emptyAgentPlan = getAll().find((plan) => plan.filePath === emptyAgentPlanPath);
  expect(emptyAgentPlan?.agent).toBe('unknown');
  expect(emptyAgentPlan?.metadata.sessionId).toBe('session-2');
});

test('scan keeps valuable user-created and custom markdown plans indexable', async () => {
  const home = await useTempHome('agendex-plan-service-valuable-source-scope-');
  const userPlansDir = join(getConfigDir(), 'plans');
  const userPlanPath = join(userPlansDir, 'checklist.md');
  const customDir = join(home, 'custom-plans');
  const customPlanPath = join(customDir, 'structured.md');

  await mkdir(userPlansDir, { recursive: true });
  await mkdir(customDir, { recursive: true });
  await writeFile(userPlanPath, '- [ ] Fix login bug\n', 'utf-8');
  await writeFile(
    customPlanPath,
    '# Plan\n\n## Approach\nAdd validation.\n\n## Steps\n- [ ] Implement helper\n- [ ] Add tests\n',
    'utf-8',
  );

  saveConfig({
    configVersion: 3,
    enabledAdapters: [],
    customPlanDirs: [customDir],
  });
  setActiveAdapters([]);

  await scan();

  const plans = getAll();
  expect(plans).toHaveLength(2);
  expect(plans.every((plan) => plan.metadata.lowValue !== true)).toBe(true);
  expect(getIndexablePlans()).toHaveLength(2);
  // Dashboard totals sum these counts, so plans with no adapter must still be counted.
  expect(getAgentStats().reduce((sum, stat) => sum + stat.planCount, 0)).toBe(2);
});

test('scan skips lstat for unrelated files but checks directories and candidate plans', async () => {
  const home = await useTempHome('agendex-plan-walk-');
  const root = join(home, 'custom');
  const nested = join(root, 'src');
  const plan = join(nested, 'plan.md');
  const unrelated = join(nested, 'app.ts');
  await mkdir(nested, { recursive: true });
  await writeFile(plan, '# Plan\n\n- [ ] Fix login bug\n');
  await writeFile(unrelated, 'export default true;');
  await fs.symlink(plan, join(root, 'alias.md'));
  await fs.symlink(nested, join(root, 'alias'), 'dir');
  saveConfig({ configVersion: 3, enabledAdapters: [], customPlanDirs: [root] });
  setActiveAdapters([]);

  using lstat = spyOn(fs, 'lstat');
  await scan();

  expect(lstat).not.toHaveBeenCalledWith(unrelated);
  expect(lstat).toHaveBeenCalledWith(nested);
  expect(lstat).toHaveBeenCalledWith(plan);
  expect(getAll().map((p) => p.filePath)).toEqual([plan]);
});

test('rescanFile annotates user-created and custom markdown plans', async () => {
  const home = await useTempHome('agendex-plan-service-rescan-source-scope-');
  const userPlansDir = join(getConfigDir(), 'plans');
  const userPlanPath = join(userPlansDir, 'heading-only.md');
  const customDir = join(home, 'custom-plans');
  const customPlanPath = join(customDir, 'code.md');

  await mkdir(userPlansDir, { recursive: true });
  await mkdir(customDir, { recursive: true });
  await writeFile(userPlanPath, '# Heading Only\n', 'utf-8');
  await writeFile(customPlanPath, '```ts\nexport const x = 1;\n```', 'utf-8');

  saveConfig({
    configVersion: 3,
    enabledAdapters: [],
    customPlanDirs: [customDir],
  });
  setActiveAdapters([]);
  await scan();

  const snapshots: Plan[][] = [];
  setOnPlansChanged((plans) => snapshots.push(plans));
  const userPlans = await rescanFile(userPlanPath);
  const customPlans = await rescanFile(customPlanPath, { notifyStore: false });
  expect(snapshots.map((plans) => plans.length)).toEqual([2]);

  expect(userPlans[0]?.metadata.lowValue).toBe(true);
  expect(userPlans[0]?.metadata.lowValueReasons).toContain('heading-only');
  expect(customPlans[0]?.metadata.lowValue).toBe(true);
  expect(customPlans[0]?.metadata.lowValueReasons).toContain('code-only');
  expect(getIndexablePlans()).toHaveLength(0);
  // Rescans attribute custom-dir plans exactly like the full scan does.
  expect(customPlans[0]?.agent).toBe('custom-plans');
  expect(customPlans[0]?.metadata).toMatchObject({
    source: 'custom-dir',
    customDir,
    agentHint: 'custom-plans',
  });

  await rm(userPlanPath);
  await rm(customPlanPath);
  expect((await rescanFile(userPlanPath)).map((plan) => plan.filePath)).toEqual([userPlanPath]);
  const removed = await rescanFile(customPlanPath, { notifyStore: false });
  expect(removed.map((plan) => plan.filePath)).toEqual([customPlanPath]);
  expect(snapshots.map((plans) => plans.length)).toEqual([2, 1]);
  expect(getAll()).toHaveLength(0);
});

test('a source that fails to parse keeps its previous plans in scans and rescans', async () => {
  const home = await useTempHome('agendex-plan-service-parse-failure-');
  const plansDir = join(home, 'plans');
  const planPath = join(plansDir, 'p.md');
  await mkdir(plansDir, { recursive: true });
  await writeFile(planPath, '# Plan\n\n- [ ] Step one\n- [ ] Step two\n', 'utf-8');

  const adapterPlan: Plan = {
    id: hashPath(planPath),
    agent: 'flaky-agent',
    title: 'Plan',
    content: '# Plan\n\n- [ ] Step one\n- [ ] Step two\n',
    filePath: planPath,
    format: 'md',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    metadata: {},
  };
  let failure: Error | undefined;
  const adapter: AgentAdapter = {
    agent: 'flaky-agent',
    writable: false,
    getSearchPaths: () => [plansDir],
    getWatchPaths: () => [],
    matches: (filePath) => filePath === planPath,
    parse: async () => {
      if (failure) throw failure;
      return [adapterPlan];
    },
    write: async () => false,
  };
  setActiveAdapters([adapter]);
  await scan();
  expect(getAll().map((plan) => plan.id)).toEqual([adapterPlan.id]);

  failure = Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' });
  await scan();
  expect(getAll().map((plan) => plan.id)).toEqual([adapterPlan.id]);
  expect(await rescanFile(planPath)).toEqual([]);
  expect(getAll().map((plan) => plan.id)).toEqual([adapterPlan.id]);

  // Once the source reads cleanly and is genuinely empty, its plans go.
  failure = undefined;
  adapter.parse = async () => [];
  await scan();
  expect(getAll()).toHaveLength(0);
});

test('a rescan that lands while a full scan is in flight survives the index swap', async () => {
  const home = await useTempHome('agendex-plan-service-scan-race-');
  const firstDir = join(home, 'first');
  const secondDir = join(home, 'second');
  const changedPath = join(firstDir, 'changed.md');
  const slowPath = join(secondDir, 'slow.md');
  await mkdir(firstDir, { recursive: true });
  await mkdir(secondDir, { recursive: true });
  await writeFile(changedPath, 'v1', 'utf-8');
  await writeFile(slowPath, 'slow', 'utf-8');

  let version = 'v1';
  let gate: Promise<void> | undefined;
  let slowParseStarted = false;
  const planFor = (filePath: string, content: string): Plan => ({
    id: hashPath(filePath),
    agent: 'race-agent',
    title: content,
    content: `# ${content}\n\n- [ ] Step one\n- [ ] Step two\n`,
    filePath,
    format: 'md',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    metadata: {},
  });
  const adapter: AgentAdapter = {
    agent: 'race-agent',
    writable: false,
    // Search paths are traversed in order, so `changed.md` is read before the scan blocks.
    getSearchPaths: () => [firstDir, secondDir],
    getWatchPaths: () => [],
    matches: (filePath) => filePath.endsWith('.md'),
    parse: async (filePath) => {
      if (filePath === slowPath) {
        slowParseStarted = true;
        if (gate) await gate;
        return [planFor(slowPath, 'slow')];
      }
      return [planFor(changedPath, version)];
    },
    write: async () => false,
  };
  setActiveAdapters([adapter]);
  await scan();

  let release: (() => void) | undefined;
  gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  slowParseStarted = false;
  const inFlight = scan();
  while (!slowParseStarted) await Bun.sleep(1);

  // The file changes after the traversal read it; the watcher rescans it.
  const snapshots: Plan[][] = [];
  setOnPlansChanged((plans) => snapshots.push(plans));
  version = 'v2';
  await rescanFile(changedPath, { notifyStore: false });
  expect(getIndexableById(hashPath(changedPath))?.title).toBe('v2');
  expect(snapshots).toHaveLength(0);

  release?.();
  await inFlight;
  // The replay and the completed scan still publish full snapshots.
  expect(snapshots).toEqual([getAll(), getAll()]);
  expect(getIndexableById(hashPath(changedPath))?.title).toBe('v2');
  expect(getIndexableById(hashPath(slowPath))?.title).toBe('slow');
});

test('OpenCode scans only root files and deduplicates the database and its sidecars', async () => {
  const home = await useTempHome('agendex-opencode-scan-');
  process.env.XDG_DATA_HOME = join(home, '.data');
  const root = join(process.env.XDG_DATA_HOME, 'opencode');
  const db = join(root, 'opencode.db');
  const files = [db, `${db}-wal`, `${db}-shm`];
  await mkdir(join(root, 'storage'), { recursive: true });
  await writeFile(join(root, 'storage', 'message.json'), '{}');
  for (const file of files) await writeFile(file, '');
  if (process.platform !== 'win32') await symlink(db, join(root, 'linked.db'));

  setActiveAdapters([openCodeAdapter]);
  const matches = spyOn(openCodeAdapter, 'matches');
  const parseSource = spyOn(openCodeAdapter, 'parse').mockResolvedValue([]);
  try {
    await scan();
    expect(matches.mock.calls.map(([path]) => path).sort()).toEqual(files.sort());
    expect(parseSource).toHaveBeenCalledTimes(1);
    expect(parseSource).toHaveBeenCalledWith(db, root);
    await scan({ queueIfBusy: false, reuseDiscoveredDirs: true });
    expect(parseSource).toHaveBeenCalledTimes(1);
    await writeFile(`${db}-wal`, 'updated');
    await scan();
    expect(parseSource).toHaveBeenCalledTimes(2);
  } finally {
    matches.mockRestore();
    parseSource.mockRestore();
  }
});

test('Command Code scans each configured root once without descending into plan history', async () => {
  const home = await useTempHome('agendex-commandcode-scan-');
  const root = join(home, '.commandcode', 'plans');
  const nested = join(root, 'team');
  process.env.AGENDEX_COMMAND_CODE_PLAN_DIRS = nested;
  delete process.env.AGENDEX_DROID_PLAN_DIRS;
  const live = join(root, 'live.md');
  const team = join(nested, 'team.md');
  const droid = join(home, '.factory', 'docs', 'versions', 'droid.md');
  for (const file of [live, team, join(root, 'versions', 'old.md'), droid]) {
    await mkdir(join(file, '..'), { recursive: true });
    await writeFile(file, '# Plan\n\n- [ ] Implement the change\n- [ ] Run tests\n');
  }
  if (process.platform !== 'win32') await symlink(live, join(root, 'linked.md'));

  setActiveAdapters([commandCodeAdapter, droidAdapter]);
  const matches = spyOn(commandCodeAdapter, 'matches');
  try {
    await scan();
    expect(matches.mock.calls).toEqual([
      [live, root],
      [team, nested],
    ]);
    const indexed = getAll().map((plan) => plan.filePath);
    expect(indexed.sort()).toEqual([live, team, droid].sort());
  } finally {
    matches.mockRestore();
  }
});

test('full scans reuse unchanged markdown parses and re-read changed files', async () => {
  const home = await useTempHome('agendex-plan-service-parse-cache-');
  const customDir = join(home, 'custom-plans');
  const planPath = join(customDir, 'plan.md');
  await mkdir(customDir, { recursive: true });
  await writeFile(planPath, '# First title\n\n- [ ] Step one\n- [ ] Step two\n', 'utf-8');
  saveConfig({ configVersion: 3, enabledAdapters: [], customPlanDirs: [customDir] });
  setActiveAdapters([]);

  await scan();
  expect(getAll().map((plan) => plan.title)).toEqual(['First title']);
  await scan();
  expect(getAll().map((plan) => plan.title)).toEqual(['First title']);

  await writeFile(planPath, '# A longer second title\n\n- [ ] Step one\n', 'utf-8');
  await scan();
  expect(getAll().map((plan) => plan.title)).toEqual(['A longer second title']);

  await rm(planPath);
  await scan();
  expect(getAll()).toHaveLength(0);
});

test('unchanged scans reuse private assessments but refresh metadata, workspace and overrides', async () => {
  const home = await useTempHome('agendex-plan-value-cache-');
  const dir = join(home, 'custom');
  const file = join(dir, 'draft.md');
  await mkdir(dir);
  await writeFile(file, '# Draft\n');
  saveConfig({ configVersion: 3, enabledAdapters: [], customPlanDirs: [dir] });
  setActiveAdapters([]);

  const assess = spyOn(planValue, 'assessPlanValue');
  try {
    await scan();
    expect(assess).toHaveBeenCalledTimes(1);
    const [draft] = getAll();
    if (!draft) throw new Error('Missing draft');
    const original = structuredClone(draft.metadata);
    draft.content = '- [ ] Tampered';
    draft.metadata.lowValue = false;
    draft.metadata.planBlocks = 1;
    for (const list of [draft.metadata.lowValueReasons, draft.metadata.lowValueSignals]) {
      if (Array.isArray(list)) list.push('tampered');
    }
    await mkdir(join(dir, '.git'));
    await scan();
    expect(assess).toHaveBeenCalledTimes(1);
    expect(getAll()[0]).toMatchObject({ content: '# Draft\n', workspace: dir });
    expect(getAll()[0]?.metadata).toEqual(original);
    expect(getIndexablePlans()).toHaveLength(0);

    await rm(join(dir, '.git'), { recursive: true });
    await setPlanValueOverride(draft.id, true);
    expect(getIndexableById(draft.id)?.metadata.localPlanValueOverride).toBe(true);
    expect(getIndexableById(draft.id)?.metadata.lowValueReasons).toBeUndefined();
    expect(getIndexableById(draft.id)?.workspace).toBe(draft.workspace);
    await setPlanValueOverride(draft.id, false);
    expect(getAll()[0]?.metadata).toEqual(original);

    await writeFile(file, '# Draft\n- [ ] Add tests\n');
    await scan();
    expect(getIndexableById(draft.id)?.title).toBe('Draft');
  } finally {
    assess.mockRestore();
  }
});

test('a watcher rescan invalidates classification even when size and mtime match', async () => {
  await useTempHome('agendex-plan-value-watcher-');
  const dir = join(getConfigDir(), 'plans');
  const file = join(dir, 'draft.md');
  await mkdir(dir, { recursive: true });
  setActiveAdapters([]);
  const stamp = new Date('2025-01-01T00:00:00Z');
  await writeFile(file, '# One title\n');
  await utimes(file, stamp, stamp);
  await scan();
  expect(getAll()[0]?.metadata.lowValue).toBe(true);

  await writeFile(file, '- [ ] First\n');
  await utimes(file, stamp, stamp);
  await rescanFile(file);
  expect(getIndexableById(hashPath(file))?.content).toBe('- [ ] First\n');
  await scan();
  expect(getIndexableById(hashPath(file))?.content).toBe('- [ ] First\n');
});

test('an indexed plan keeps its restore when its reported source path is not on disk', async () => {
  const home = await useTempHome('agendex-live-restore-');
  const sessionDir = join(home, 'sessions');
  await mkdir(sessionDir, { recursive: true });
  await writeFile(join(sessionDir, 'session.json'), '{}', 'utf8');
  const reportedPath = join(home, 'unavailable', 'plan.md');
  const id = hashPath(reportedPath);
  const adapter: AgentAdapter = {
    agent: 'test',
    writable: false,
    getSearchPaths: () => [sessionDir],
    getWatchPaths: () => [],
    matches: (filePath) => filePath.endsWith('.json'),
    parse: async () => [
      {
        id,
        agent: 'test',
        title: 'Live draft',
        content: '# Live draft',
        filePath: reportedPath,
        format: 'md',
        createdAt: new Date(0),
        updatedAt: new Date(0),
        metadata: {},
      },
    ],
    write: async () => false,
  };
  setActiveAdapters([adapter]);
  process.env.AGENDEX_OVERRIDE_DELETE_GRACE_MS = '0';
  try {
    await scan();
    expect(getIndexableById(id)).toBeUndefined();
    expect(await setPlanValueOverride(id, true)).toBeDefined();
    await scan();
    await scan();
    expect(loadConfig()?.planValueOverrides?.[id]).toBe(reportedPath);
    expect(getIndexableById(id)?.metadata.localPlanValueOverride).toBe(true);
  } finally {
    delete process.env.AGENDEX_OVERRIDE_DELETE_GRACE_MS;
  }
});

test('scan, rescan and watching skip discovery until a marker owner is enabled', async () => {
  const home = await useTempHome('agendex-marker-owner-');
  process.chdir(home);
  const dir = join(home, 'project', '@plans');
  const file = join(dir, 'release.md');
  setActiveAdapters(resolveAdapters(['cursor']));
  await scan();
  await rescanFile(file);
  startWatching();
  expect(collectWatchPaths()).toEqual([]);

  // Any earlier walk would have cached an empty list before this marker existed.
  await mkdir(dir, { recursive: true });
  await writeFile(file, '# Release');
  const projectDir = await realpath(dir);
  expect(discoverProjectPlanDirs({ useCache: true })).toEqual([
    { dir: projectDir, agent: 'plannotator' },
  ]);

  setActiveAdapters(resolveAdapters(['plannotator']));
  expect(collectWatchPaths()).toContain(projectDir);
  expect(await rescanFile(await realpath(file))).toMatchObject([{ title: 'Release' }]);

  setActiveAdapters(resolveAdapters(['cursor']));
  expect(collectWatchPaths()).not.toContain(projectDir);
  await scan();
  expect(getAll()).toEqual([]);
});

// Periodic polls ran a synchronous `$HOME` walk on every pass (every 2-60 s).
test('periodic scans reuse a recent project discovery walk; explicit scans re-walk', async () => {
  const home = await useTempHome('agendex-discovery-reuse-');
  process.chdir(home);
  const parsedDirs: string[] = [];
  const adapter: AgentAdapter = {
    agent: 'plannotator',
    writable: false,
    getSearchPaths: () => [],
    getWatchPaths: () => [],
    matches: (filePath) => filePath.endsWith('.md'),
    parse: async (filePath) => {
      parsedDirs.push(parse(filePath).dir);
      return [];
    },
    write: async () => false,
  };
  setActiveAdapters([adapter]);

  await mkdir(join(home, 'first', '@plans'), { recursive: true });
  await writeFile(join(home, 'first', '@plans', 'a.md'), '# A', 'utf-8');
  await scan();
  const firstDir = await realpath(join(home, 'first', '@plans'));
  expect(parsedDirs).toContain(firstDir);

  // A project created after the last walk: a poll keeps using the cached walk...
  await mkdir(join(home, 'second', '@plans'), { recursive: true });
  await writeFile(join(home, 'second', '@plans', 'b.md'), '# B', 'utf-8');
  const secondDir = await realpath(join(home, 'second', '@plans'));
  parsedDirs.length = 0;
  await scan({ queueIfBusy: false, reuseDiscoveredDirs: true });
  expect(parsedDirs).toContain(firstDir);
  expect(parsedDirs).not.toContain(secondDir);

  // ...while an explicit scan re-walks and finds it.
  parsedDirs.length = 0;
  await scan();
  expect(parsedDirs).toContain(secondDir);
});

test('discoverProjectPlanDirs reuses a walk only within maxAgeMs', async () => {
  const home = await useTempHome('agendex-discovery-age-');
  process.chdir(home);
  await mkdir(join(home, 'one', '@plans'), { recursive: true });
  expect(discoverProjectPlanDirs()).toHaveLength(1);

  await mkdir(join(home, 'two', '@plans'), { recursive: true });
  expect(discoverProjectPlanDirs({ maxAgeMs: 60_000 })).toHaveLength(1);
  expect(discoverProjectPlanDirs({ maxAgeMs: 0 })).toHaveLength(2);
});
