import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pkg from '../package.json';

export const CLI_VERSION: string = pkg.version;

export interface UpdateResult {
  /** True if the latest version was successfully fetched (from network or cache). */
  checked: boolean;
  updateAvailable: boolean;
  current: string;
  latest: string;
}

const CACHE_FILE =
  process.env.AGENDEX_UPDATE_CACHE_FILE ?? join(tmpdir(), '.agendex-update-cache.json');
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const UPDATE_URL =
  process.env.AGENDEX_UPDATE_URL ?? 'https://registry.npmjs.org/agendex-cli/latest';

export function readCachedUpdate(): UpdateResult | null {
  try {
    if (!existsSync(CACHE_FILE)) return null;
    const { result, ts } = JSON.parse(readFileSync(CACHE_FILE, 'utf8'));
    if (Date.now() - ts > CACHE_TTL_MS) return null;
    return normalizeResult(result as Partial<UpdateResult>, CLI_VERSION);
  } catch {
    return null;
  }
}

function writeCache(result: UpdateResult): void {
  try {
    writeFileSync(CACHE_FILE, JSON.stringify({ result, ts: Date.now() }));
  } catch {
    /* non-fatal */
  }
}

export async function fetchUpdate(): Promise<UpdateResult> {
  const current = CLI_VERSION;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(UPDATE_URL, { signal: controller.signal });

    if (!res.ok) {
      controller.abort();
      return { checked: false, updateAvailable: false, current, latest: current };
    }

    const data = (await res.json()) as { version: string };
    const latest = data.version;

    const result: UpdateResult = {
      checked: true,
      updateAvailable: isNewer(latest, current),
      current,
      latest,
    };
    writeCache(result);
    return result;
  } catch {
    return { checked: false, updateAvailable: false, current, latest: current };
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeResult(result: Partial<UpdateResult>, current: string): UpdateResult | null {
  if (typeof result.latest !== 'string') return null;

  return {
    checked: true,
    updateAvailable: isNewer(result.latest, current),
    current,
    latest: result.latest,
  };
}

export function isNewer(latest: string, current: string): boolean {
  const l = latest.split('.').map(Number);
  const c = current.split('.').map(Number);
  for (let i = 0; i < Math.max(l.length, c.length); i++) {
    const lv = l[i] ?? 0;
    const cv = c[i] ?? 0;
    if (lv > cv) return true;
    if (lv < cv) return false;
  }
  return false;
}
