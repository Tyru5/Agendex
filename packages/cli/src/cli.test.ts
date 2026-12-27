import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let tempRoot: string | undefined;

afterEach(async () => {
  if (tempRoot) {
    await rm(tempRoot, { recursive: true, force: true });
    tempRoot = undefined;
  }
});

function requestBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => resolvePromise(body));
    req.on('error', reject);
  });
}

test('remove-dir --live authenticates with AGENDEX_TOKEN when config has another token', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-cli-'));
  const configDir = join(tempRoot, '.agendex-test');
  const planDir = join(tempRoot, 'plans');
  await mkdir(configDir, { recursive: true });
  await mkdir(planDir);
  await writeFile(
    join(configDir, 'config.json'),
    JSON.stringify(
      {
        configVersion: 3,
        token: 'persisted-token',
        enabledAdapters: [],
        customPlanDirs: [planDir],
      },
      null,
      2,
    ),
  );

  let requestAuthorization = '';
  let requestMethod = '';
  let requestPayload = '';
  const server = createServer(async (req, res) => {
    requestAuthorization = req.headers.authorization ?? '';
    requestMethod = req.method ?? '';
    requestPayload = await requestBody(req);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ customPlanDirs: [] }));
  });

  await new Promise<void>((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, resolvePromise);
  });

  try {
    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('Expected a TCP server address');
    }

    const proc = Bun.spawn({
      cmd: ['bun', 'packages/cli/src/cli.ts', 'remove-dir', planDir, '--live'],
      env: {
        ...process.env,
        AGENDEX_CONFIG_DIR: configDir,
        AGENDEX_TOKEN: 'env-token',
        PORT: String(address.port),
      },
      stdout: 'pipe',
      stderr: 'pipe',
    });

    const [exitCode, stdout, stderr] = await Promise.all([
      proc.exited,
      Bun.readableStreamToText(proc.stdout),
      Bun.readableStreamToText(proc.stderr),
    ]);

    expect(exitCode).toBe(0);
    expect(stderr).toBe('');
    expect(stdout).toContain('[agendex] removed custom plan dir:');
    expect(requestMethod).toBe('DELETE');
    expect(requestAuthorization).toBe('Bearer env-token');
    expect(JSON.parse(requestPayload)).toEqual({ path: planDir });
  } finally {
    server.close();
  }
});

test('browse --help renders help without requiring login', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-cli-browse-help-'));
  const configDir = join(tempRoot, '.agendex-test');

  const proc = Bun.spawn({
    cmd: ['bun', 'packages/cli/src/cli.ts', 'browse', '--help'],
    env: {
      ...process.env,
      HOME: tempRoot,
      AGENDEX_CONFIG_DIR: configDir,
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    Bun.readableStreamToText(proc.stdout),
    Bun.readableStreamToText(proc.stderr),
  ]);

  expect(exitCode).toBe(0);
  expect(stderr).toBe('');
  expect(stdout).toContain('browse');
  expect(stdout).toContain('Interactively select, view, save, or open a cloud plan');
  expect(stdout).toContain('Usage: agendex [OPTIONS] [COMMAND]');
  expect(await Bun.file(join(configDir, 'config.json')).exists()).toBe(false);
});

test('download --help renders help without requiring login', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-cli-download-help-'));
  const configDir = join(tempRoot, '.agendex-test');

  const proc = Bun.spawn({
    cmd: ['bun', 'packages/cli/src/cli.ts', 'download', '--help'],
    env: {
      ...process.env,
      HOME: tempRoot,
      AGENDEX_CONFIG_DIR: configDir,
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    Bun.readableStreamToText(proc.stdout),
    Bun.readableStreamToText(proc.stderr),
  ]);

  expect(exitCode).toBe(0);
  expect(stderr).toBe('');
  expect(stdout).toContain('download <query>');
  expect(stdout).toContain('Usage: agendex [OPTIONS] [COMMAND]');
  expect(await Bun.file(join(configDir, 'config.json')).exists()).toBe(false);
});

test.skipIf(process.platform === 'win32')(
  'configure opens and exits while the registry response is stalled',
  async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'agendex-cli-configure-'));
    const requested = Promise.withResolvers<void>();
    const prompted = Promise.withResolvers<void>();
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{');
      requested.resolve();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP server address');
    let output = '';
    const proc = Bun.spawn(['bun', 'packages/cli/src/cli.ts', 'configure'], {
      env: {
        ...process.env,
        HOME: tempRoot,
        AGENDEX_HOME: tempRoot,
        AGENDEX_CONFIG_DIR: join(tempRoot, '.agendex'),
        AGENDEX_TOKEN: 'test',
        AGENDEX_UPDATE_CACHE_FILE: join(tempRoot, 'cache.json'),
        AGENDEX_UPDATE_URL: `http://127.0.0.1:${address.port}/latest`,
      },
      terminal: {
        data(_term, data) {
          output += Buffer.from(data).toString();
          if (output.includes('Which adapters do you want to enable?')) prompted.resolve();
        },
      },
    });
    try {
      // Both the request and prompt must start, and saving must beat the 3s advisory timeout.
      const timeout = Bun.sleep(2000).then(() => 'timeout');
      const ready = Promise.all([requested.promise, prompted.promise]);
      expect(await Promise.race([ready, timeout])).not.toBe('timeout');
      proc.terminal?.write('\r');
      expect(await Promise.race([proc.exited, timeout])).toBe(0);
    } finally {
      if (proc.exitCode === null) proc.kill();
      await proc.exited;
      proc.terminal?.close();
      server.closeAllConnections();
      server.close();
    }
  },
);

test('sync --help renders help without running sync', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-cli-help-'));
  const configDir = join(tempRoot, '.agendex-test');

  const proc = Bun.spawn({
    cmd: ['bun', 'packages/cli/src/cli.ts', 'sync', '--help'],
    env: {
      ...process.env,
      HOME: tempRoot,
      AGENDEX_CONFIG_DIR: configDir,
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    Bun.readableStreamToText(proc.stdout),
    Bun.readableStreamToText(proc.stderr),
  ]);

  expect(exitCode).toBe(0);
  expect(stderr).toBe('');
  expect(stdout).toContain('Usage: agendex [OPTIONS] [COMMAND]');
  expect(stdout).not.toContain('[agendex] Scanning local plans...');
  expect(await Bun.file(join(configDir, 'config.json')).exists()).toBe(false);
});

test('cleanup --stale removes anonymous records and legacy devices, but not live daemons', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-cleanup-'));
  const requests: unknown[] = [];
  const server = createServer(async (req, res) => {
    expect(req.headers.authorization).toBe('Bearer test-token');
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET') {
      res.end(
        JSON.stringify({
          devices: [
            { recordId: 'anonymous-row', deviceId: null, lastSeenAt: Date.now() - 300_000 },
            { deviceId: 'old-server-device', lastSeenAt: Date.now() - 300_000 },
            { recordId: 'live-row', deviceId: 'live-device', lastSeenAt: Date.now() },
          ],
        }),
      );
    } else {
      requests.push(JSON.parse(await requestBody(req)));
      res.end(JSON.stringify({ ok: true, deleted: 2 }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing TCP address');
    await writeFile(
      join(tempRoot, 'config.json'),
      JSON.stringify({
        configVersion: 7,
        cloudToken: 'test-token',
        convexUrl: `http://127.0.0.1:${address.port}`,
        enabledAdapters: [],
      }),
    );
    const proc = Bun.spawn({
      cmd: ['bun', 'packages/cli/src/cli.ts', 'cleanup', '--stale'],
      env: { ...process.env, AGENDEX_CONFIG_DIR: tempRoot },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
      proc.exited,
      Bun.readableStreamToText(proc.stdout),
      Bun.readableStreamToText(proc.stderr),
    ]);
    expect(code).toBe(0);
    expect(stderr).toBe('');
    expect(stdout).toContain('removed 2 stale daemon(s)');
    expect(requests).toEqual([{ deviceIds: ['old-server-device'], recordIds: ['anonymous-row'] }]);
  } finally {
    server.close();
  }
});

test('cleanup --stale fails when an older backend deletes only part of the request', async () => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-cleanup-partial-'));
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET') {
      res.end(
        JSON.stringify({
          devices: [
            { recordId: 'anonymous-row', deviceId: null, lastSeenAt: Date.now() - 300_000 },
            { deviceId: 'old-server-device', lastSeenAt: Date.now() - 300_000 },
          ],
        }),
      );
    } else {
      // An older backend ignores recordIds and deletes only the legacy device row.
      await requestBody(req);
      res.end(JSON.stringify({ ok: true, deleted: 1 }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing TCP address');
    await writeFile(
      join(tempRoot, 'config.json'),
      JSON.stringify({
        configVersion: 7,
        cloudToken: 'test-token',
        convexUrl: `http://127.0.0.1:${address.port}`,
        enabledAdapters: [],
      }),
    );
    const proc = Bun.spawn({
      cmd: ['bun', 'packages/cli/src/cli.ts', 'cleanup', '--stale'],
      env: { ...process.env, AGENDEX_CONFIG_DIR: tempRoot },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
      proc.exited,
      Bun.readableStreamToText(proc.stdout),
      Bun.readableStreamToText(proc.stderr),
    ]);
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toContain('removed 1 of 2 stale daemon(s)');
    expect(stderr).toContain('upgrade the cloud backend');
  } finally {
    server.close();
  }
});

test.each<string[]>([
  ['login', '--url', '--dev'],
  ['open', '--url', '--dev'],
  ['open', '--url'],
])('%s %s rejects a missing --url value instead of consuming the next flag', async (...argv) => {
  tempRoot = await mkdtemp(join(tmpdir(), 'agendex-cli-url-flag-'));

  const proc = Bun.spawn({
    cmd: ['bun', 'packages/cli/src/cli.ts', ...argv],
    env: {
      ...process.env,
      HOME: tempRoot,
      AGENDEX_CONFIG_DIR: join(tempRoot, '.agendex-test'),
      AGENDEX_DISABLE_BROWSER: '1',
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    Bun.readableStreamToText(proc.stdout),
    Bun.readableStreamToText(proc.stderr),
  ]);

  expect(exitCode).toBe(1);
  expect(stderr).toContain('--url requires a value');
  expect(stdout).not.toContain('Opening');
});
