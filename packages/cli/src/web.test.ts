import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { saveConfig } from '@agendex/shared';
import { browserLaunchCommand, parseBrowserUrl } from './auth.ts';
import { openAgendexWeb, openSharedPlan, resolveSharedPlanUrl } from './web.ts';

let dir: string;
let prevConfigDir: string | undefined;
let prevSiteUrl: string | undefined;
let prevDisableBrowser: string | undefined;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'agendex-web-'));
  prevConfigDir = process.env.AGENDEX_CONFIG_DIR;
  prevSiteUrl = process.env.AGENDEX_SITE_URL;
  prevDisableBrowser = process.env.AGENDEX_DISABLE_BROWSER;
  process.env.AGENDEX_CONFIG_DIR = join(dir, 'config');
  process.env.AGENDEX_DISABLE_BROWSER = '1';
});

afterEach(() => {
  if (prevConfigDir === undefined) delete process.env.AGENDEX_CONFIG_DIR;
  else process.env.AGENDEX_CONFIG_DIR = prevConfigDir;
  if (prevSiteUrl === undefined) delete process.env.AGENDEX_SITE_URL;
  else process.env.AGENDEX_SITE_URL = prevSiteUrl;
  if (prevDisableBrowser === undefined) delete process.env.AGENDEX_DISABLE_BROWSER;
  else process.env.AGENDEX_DISABLE_BROWSER = prevDisableBrowser;
  rmSync(dir, { recursive: true, force: true });
});

test('open uses stored login site URL when no override is provided', async () => {
  saveConfig({
    configVersion: 3,
    enabledAdapters: [],
    customPlanDirs: [],
    cloudToken: 'tok',
    convexUrl: 'https://example.convex.cloud',
    siteUrl: 'https://self-hosted.example.com',
  });
  delete process.env.AGENDEX_SITE_URL;

  const logs: string[] = [];
  const originalLog = console.log;
  console.log = (message?: unknown) => {
    if (typeof message === 'string') logs.push(message);
  };
  try {
    await openAgendexWeb();
  } finally {
    console.log = originalLog;
  }

  expect(logs.some((line) => line.includes('https://self-hosted.example.com/dashboard'))).toBe(
    true,
  );
});

test('open prefers stored login site URL over AGENDEX_SITE_URL', async () => {
  saveConfig({
    configVersion: 3,
    enabledAdapters: [],
    customPlanDirs: [],
    cloudToken: 'tok',
    convexUrl: 'https://example.convex.cloud',
    siteUrl: 'https://self-hosted.example.com',
  });
  process.env.AGENDEX_SITE_URL = 'https://app.agendex.dev';

  const logs: string[] = [];
  const originalLog = console.log;
  console.log = (message?: unknown) => {
    if (typeof message === 'string') logs.push(message);
  };
  try {
    await openAgendexWeb();
  } finally {
    console.log = originalLog;
  }

  expect(logs.some((line) => line.includes('https://self-hosted.example.com/dashboard'))).toBe(
    true,
  );
  expect(logs.some((line) => line.includes('https://app.agendex.dev'))).toBe(false);
});

async function captureOpenLogs(): Promise<string[]> {
  const logs: string[] = [];
  const originalLog = console.log;
  console.log = (message?: unknown) => {
    if (typeof message === 'string') logs.push(message);
  };
  try {
    await openAgendexWeb();
  } finally {
    console.log = originalLog;
  }
  return logs;
}

test('open targets the authed dashboard, not the landing page (prod default)', async () => {
  delete process.env.AGENDEX_SITE_URL;

  const logs = await captureOpenLogs();

  expect(logs.some((line) => line.includes('https://app.agendex.dev/dashboard'))).toBe(true);
});

test('open targets the authed dashboard, not the landing page (dev default)', async () => {
  delete process.env.AGENDEX_SITE_URL;
  const prevDev = process.env.AGENDEX_DEV;
  process.env.AGENDEX_DEV = '1';
  try {
    const logs = await captureOpenLogs();
    expect(logs.some((line) => line.includes('http://app.agendex.localhost:5174/dashboard'))).toBe(
      true,
    );
  } finally {
    if (prevDev === undefined) delete process.env.AGENDEX_DEV;
    else process.env.AGENDEX_DEV = prevDev;
  }
});

test('open appends /dashboard to a stored site URL with a trailing slash', async () => {
  saveConfig({
    configVersion: 3,
    enabledAdapters: [],
    customPlanDirs: [],
    cloudToken: 'tok',
    convexUrl: 'https://example.convex.cloud',
    siteUrl: 'https://self-hosted.example.com/',
  });
  delete process.env.AGENDEX_SITE_URL;

  const logs = await captureOpenLogs();

  expect(logs.some((line) => line.includes('https://self-hosted.example.com/dashboard'))).toBe(
    true,
  );
});

test('view accepts only canonical shared plan URLs on the Agendex site', () => {
  delete process.env.AGENDEX_SITE_URL;
  const token = '3f1c2b9a-1111-4222-8333-944445555666-mabc123';

  expect(resolveSharedPlanUrl(`https://app.agendex.dev/shared/${token}`)).toBe(
    `https://app.agendex.dev/shared/${token}`,
  );
  // Query strings and fragments are dropped, not forwarded to the opener.
  expect(resolveSharedPlanUrl(`https://app.agendex.dev/shared/${token}/?x=1#y`)).toBe(
    `https://app.agendex.dev/shared/${token}`,
  );

  for (const bad of [
    `https://evil.example/shared/${token}`,
    `http://app.agendex.dev/shared/${token}`,
    `https://app.agendex.dev.evil.example/shared/${token}`,
    `https://user:pw@app.agendex.dev/shared/${token}`,
    `https://app.agendex.dev/x/shared/${token}`,
    `https://app.agendex.dev/shared/${token}&calc.exe`,
    'https://app.agendex.dev/shared/a%26calc',
    'https://app.agendex.dev/shared/',
    `file:///C:/shared/${token}`,
    `javascript:alert(1)//shared/${token}`,
    'not a url',
  ]) {
    expect(resolveSharedPlanUrl(bad)).toBeNull();
  }
});

test('view also accepts the self-hosted site from login config', () => {
  saveConfig({
    configVersion: 3,
    enabledAdapters: [],
    customPlanDirs: [],
    cloudToken: 'tok',
    convexUrl: 'https://example.convex.cloud',
    siteUrl: 'https://self-hosted.example.com/',
  });
  delete process.env.AGENDEX_SITE_URL;

  expect(resolveSharedPlanUrl('https://self-hosted.example.com/shared/abc-123')).toBe(
    'https://self-hosted.example.com/shared/abc-123',
  );
});

test('view rejects a URL with cmd metacharacters before launching anything', async () => {
  delete process.env.AGENDEX_SITE_URL;
  const errors: string[] = [];
  const originalError = console.error;
  console.error = (message?: unknown) => {
    if (typeof message === 'string') errors.push(message);
  };
  try {
    expect(await openSharedPlan('https://evil.example/shared/x" & calc & "')).toBe(false);
  } finally {
    console.error = originalError;
  }
  expect(errors[0]).toContain('not a shared plan URL');
});

test('the browser opener never goes through a shell and only takes http(s)', () => {
  const url = parseBrowserUrl('https://app.agendex.dev/shared/a?b=1&c=%25PATH%25');
  if (!url) throw new Error('expected a URL');

  expect(browserLaunchCommand(url, 'win32')).toEqual({
    command: 'rundll32.exe',
    args: ['url.dll,FileProtocolHandler', 'https://app.agendex.dev/shared/a?b=1&c=%25PATH%25'],
  });
  expect(browserLaunchCommand(url, 'darwin').command).toBe('open');
  expect(browserLaunchCommand(url, 'linux').command).toBe('xdg-open');
  for (const platform of ['win32', 'darwin', 'linux'] as const) {
    expect(browserLaunchCommand(url, platform).command).not.toMatch(/^(cmd|sh|bash)/);
  }

  expect(parseBrowserUrl('file:///etc/passwd')).toBeNull();
  expect(parseBrowserUrl('ms-settings:')).toBeNull();
  expect(parseBrowserUrl('http://127.0.0.1:4890/callback')?.href).toBe(
    'http://127.0.0.1:4890/callback',
  );
});
