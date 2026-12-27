import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { getHomeDir } from '../home-dir.ts';
import { hashPath } from '../hash.ts';
import type { AgentAdapter, Plan } from '../types.ts';
import { isRecord, noPlansIfMissing } from './adapter-utils.ts';

function opencodeSessionDir(): string {
  const dataHome = process.env.XDG_DATA_HOME || join(getHomeDir(), '.local', 'share');
  return join(dataHome, 'opencode', 'storage', 'session');
}
const PLAN_PATH_MARKER = '/.sisyphus/plans/';

interface SessionMeta {
  id?: string;
  parentID?: string;
  directory?: string;
}

function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

function isPlanMarkdown(filePath: string, scanRoot?: string): boolean {
  const normalized = normalizePath(filePath).toLowerCase();
  if (!normalized.endsWith('.md')) return false;

  const markerIndex = normalized.lastIndexOf(PLAN_PATH_MARKER);
  if (markerIndex < 0) return false;
  const markerRoot = normalized.slice(0, markerIndex + PLAN_PATH_MARKER.length - 1);
  const matchesRoot = (root: string) => normalizePath(resolve(root)).toLowerCase() === markerRoot;
  if (scanRoot && matchesRoot(scanRoot)) return true;
  return discoverPlanDirectories().some(matchesRoot);
}

function isSessionFile(filePath: string): boolean {
  const normalized = normalizePath(filePath);
  const root = normalizePath(opencodeSessionDir());
  return normalized.startsWith(`${root}/`) && normalized.endsWith('.json');
}

function extractTitle(content: string, filePath: string): string {
  const heading = content.match(/^\s{0,3}#{1,6}\s+(.+?)\s*$/m)?.[1];
  if (heading) return heading.replace(/^Plan:\s*/i, '').trim();

  return basename(filePath, '.md')
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function workspaceFromPlanPath(filePath: string): string | undefined {
  const normalized = normalizePath(filePath);
  const lower = normalized.toLowerCase();
  const markerIndex = lower.lastIndexOf(PLAN_PATH_MARKER);
  if (markerIndex <= 0) return undefined;
  return normalized.slice(0, markerIndex);
}

function parseSessionMeta(raw: string): SessionMeta | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return undefined;
    return {
      id: typeof parsed.id === 'string' ? parsed.id : undefined,
      parentID: typeof parsed.parentID === 'string' ? parsed.parentID : undefined,
      directory: typeof parsed.directory === 'string' ? parsed.directory : undefined,
    };
  } catch {
    return undefined;
  }
}

function discoverPlanDirectories(): string[] {
  // Read the working directory per scan: long-lived callers (e.g. `agendex mcp --workspace`)
  // may change it after this module loads.
  const dirs = new Set<string>([join(process.cwd(), '.sisyphus', 'plans')]);
  const sessionDir = opencodeSessionDir();
  if (!existsSync(sessionDir)) return Array.from(dirs);

  try {
    const projectDirs = readdirSync(sessionDir, { withFileTypes: true });
    for (const projectDir of projectDirs) {
      if (!projectDir.isDirectory()) continue;

      const projectPath = join(sessionDir, projectDir.name);
      let sessionFiles: string[] = [];
      try {
        sessionFiles = readdirSync(projectPath);
      } catch {
        continue;
      }

      for (const file of sessionFiles) {
        if (!file.endsWith('.json')) continue;
        try {
          const raw = readFileSync(join(projectPath, file), 'utf-8');
          const session = parseSessionMeta(raw);
          if (!session?.directory) continue;
          if (session.parentID) continue;

          dirs.add(join(session.directory, '.sisyphus', 'plans'));
        } catch {}
      }
    }
  } catch {
    // ignore path discovery failures
  }

  return Array.from(dirs);
}

async function parsePlanFile(
  filePath: string,
  workspace?: string,
  metadata: Record<string, unknown> = {},
): Promise<Plan[]> {
  try {
    const content = await readFile(filePath, 'utf-8');
    const stats = await stat(filePath);
    return [
      {
        id: hashPath(filePath),
        agent: 'oh-my-opencode',
        title: extractTitle(content, filePath),
        content,
        filePath,
        format: 'md',
        createdAt: stats.birthtime,
        updatedAt: stats.mtime,
        workspace,
        metadata,
      },
    ];
  } catch (err) {
    return noPlansIfMissing(err, []);
  }
}

async function parseSessionFile(
  filePath: string,
  scanCache?: Map<string, Plan[]>,
): Promise<Plan[]> {
  try {
    const raw = await readFile(filePath, 'utf-8');
    const session = parseSessionMeta(raw);
    if (!session?.directory) return [];
    if (session.parentID) return [];

    const plansDir = join(session.directory, '.sisyphus', 'plans');
    // Discovery can miss nested sessions. Keep each session's attribution until a direct plan wins.
    const cached = scanCache?.get(plansDir);
    if (cached) {
      return cached.map((plan) => ({
        ...plan,
        workspace: session.directory,
        metadata: { ...plan.metadata, sessionId: session.id },
      }));
    }
    if (!existsSync(plansDir)) return [];

    const entries = await readdir(plansDir, { withFileTypes: true });
    const plans: Plan[] = [];
    let complete = true;

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      const planPath = join(plansDir, entry.name);
      const parsed = await parsePlanFile(planPath, session.directory, {
        source: 'session-index',
        sessionId: session.id,
      });
      if (!parsed.length) complete = false;
      plans.push(...parsed);
    }

    if (complete) scanCache?.set(plansDir, plans);
    return plans;
  } catch (err) {
    return noPlansIfMissing(err, []);
  }
}

export const ohMyOpencodeAdapter: AgentAdapter = {
  agent: 'oh-my-opencode',
  writable: true,

  getSearchPaths() {
    return [opencodeSessionDir(), ...discoverPlanDirectories()];
  },

  getWatchPaths() {
    return [opencodeSessionDir(), ...discoverPlanDirectories()];
  },

  matches(filePath: string, scanRoot?: string) {
    return isPlanMarkdown(filePath, scanRoot) || isSessionFile(filePath);
  },

  createScanParser(scanRoot) {
    if (scanRoot !== opencodeSessionDir()) return;
    const scanCache = new Map<string, Plan[]>();
    return (filePath) =>
      isSessionFile(filePath)
        ? parseSessionFile(filePath, scanCache)
        : this.parse(filePath, scanRoot);
  },

  async parse(filePath, scanRoot) {
    if (isPlanMarkdown(filePath, scanRoot)) {
      return parsePlanFile(filePath, workspaceFromPlanPath(filePath), {
        source: 'plan-file',
      });
    }

    if (isSessionFile(filePath)) {
      return parseSessionFile(filePath);
    }

    return [];
  },

  async write(plan: Plan, newContent: string): Promise<boolean> {
    try {
      await writeFile(plan.filePath, newContent, 'utf-8');
      return true;
    } catch {
      return false;
    }
  },
};
