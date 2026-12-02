import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'bun:test';
import { isRunning, type DaemonPidInfo } from './pid.ts';

const cliEntry = fileURLToPath(new URL('./cli.ts', import.meta.url));
// Must exceed DAEMON_START_TIMEOUT_MS in cli.ts so a slow Windows runner lets the CLI
// finish (or fail) its own start sequence instead of being killed mid-spawn and leaking
// a detached supervisor whose cwd pins the temp root (EBUSY on cleanup).
const CLI_TIMEOUT_MS = 40_000;

async function runCli(
  args: string[],
  cwd: string,
  env: Record<string, string | undefined>,
): Promise<{ code: number; stdout: string; stderr: string }> {
  const child = Bun.spawn([process.execPath, cliEntry, ...args], {
    cwd,
    env,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const code = await Promise.race([child.exited, Bun.sleep(CLI_TIMEOUT_MS).then(() => null)]);
  if (code === null) {
    child.kill();
    await child.exited;
    throw new Error(`Timed out running agendex ${args.join(' ')}`);
  }
  return {
    code,
    stdout: await new Response(child.stdout).text(),
    stderr: await new Response(child.stderr).text(),
  };
}

/** Fails with the CLI's output, which names the reason (e.g. a ready timeout). */
function expectExitCode(
  result: { code: number; stdout: string; stderr: string },
  expected: number,
): void {
  if (result.code === expected) return;
  throw new Error(
    `agendex exited ${result.code}, expected ${expected}\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
}

function readPidInfo(path: string): DaemonPidInfo | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as DaemonPidInfo;
  } catch {
    return null;
  }
}

async function waitForProcessExit(pid: number, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (isRunning(pid) && Date.now() < deadline) await Bun.sleep(20);
  if (isRunning(pid)) throw new Error(`Process ${pid} did not exit`);
}

/**
 * Kills every daemon process the test knows about and removes the temp root.
 *
 * When the test body passed (`bodyPassed`), a leaked process or an undeletable temp root
 * fails the test so leaks surface instead of bleeding into later tests. When the body
 * already failed, cleanup problems are only logged so they do not replace the original
 * assertion/timeout error.
 */
async function cleanupTempRoot(
  tempRoot: string,
  pidPath: string,
  pids: Array<number | undefined>,
  bodyPassed: boolean,
): Promise<void> {
  // A start that the harness timed out may have left a supervisor/worker the test never
  // captured; the PID file is the only place they are recorded.
  const recorded = readPidInfo(pidPath);
  const targets = new Set(
    [...pids, recorded?.pid, recorded?.workerPid].filter(
      (pid): pid is number => Number.isInteger(pid) && (pid as number) > 0,
    ),
  );
  const failures: string[] = [];
  for (const pid of targets) {
    if (!isRunning(pid)) continue;
    try {
      process.kill(pid, 'SIGKILL');
    } catch (error) {
      failures.push(`failed to kill ${pid}: ${String(error)}`);
    }
  }
  for (const pid of targets) {
    try {
      await waitForProcessExit(pid);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  try {
    rmSync(tempRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch (error) {
    failures.push(`failed to remove ${tempRoot}: ${String(error)}`);
  }
  if (failures.length === 0) return;
  const message = `[cli-daemon-lifecycle] cleanup failed:\n${failures.join('\n')}`;
  if (bodyPassed) throw new Error(message);
  console.error(message);
}

async function waitForPidInfo(
  path: string,
  predicate: (info: DaemonPidInfo) => boolean,
  timeoutMs = 5_000,
): Promise<DaemonPidInfo> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const info = readPidInfo(path);
    if (info && predicate(info)) return info;
    await Bun.sleep(20);
  }
  throw new Error('Timed out waiting for daemon PID metadata');
}

test('CLI start and stop terminate both supervisor and worker', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'agendex cli lifecycle '));
  const configDir = join(tempRoot, '.agendex');
  const pidPath = join(configDir, 'daemon.pid');
  const env = {
    ...process.env,
    AGENDEX_CONFIG_DIR: configDir,
    AGENDEX_DISABLE_LOCAL_IP: '1',
    AGENDEX_HTTP_TIMEOUT_MS: '250',
    AGENDEX_LIVE_SESSION_POLL_MS: '0',
    AGENDEX_PLANNOTATOR_SYNC: '0',
    AGENDEX_SYNC_RESCAN_INTERVAL_MS: '0',
    AGENDEX_WATCHER_REFRESH_INTERVAL_MS: '0',
    HOME: tempRoot,
    USERPROFILE: tempRoot,
  };
  let supervisorPid: number | undefined;
  let workerPid: number | undefined;

  let bodyPassed = false;
  try {
    const started = await runCli(['start'], tempRoot, env);
    expectExitCode(started, 0);

    const info = readPidInfo(pidPath);
    supervisorPid = info?.pid;
    workerPid = info?.workerPid;
    expect(info?.launcher).toBe('cli');
    expect(Number.isInteger(supervisorPid) && isRunning(supervisorPid as number)).toBe(true);
    expect(Number.isInteger(workerPid) && isRunning(workerPid as number)).toBe(true);

    const stopped = await runCli(['stop'], tempRoot, env);
    expectExitCode(stopped, 0);
    expect(existsSync(pidPath)).toBe(false);
    expect(supervisorPid !== undefined && isRunning(supervisorPid)).toBe(false);
    expect(workerPid !== undefined && isRunning(workerPid)).toBe(false);
    bodyPassed = true;
  } finally {
    await cleanupTempRoot(tempRoot, pidPath, [workerPid, supervisorPid], bodyPassed);
  }
}, 120_000);

test.skipIf(process.platform !== 'darwin')(
  'macOS legacy boot drift preserves status, singleton start, and stop',
  async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'agendex cli boot drift '));
    const configDir = join(tempRoot, '.agendex');
    const pidPath = join(configDir, 'daemon.pid');
    const env = {
      ...process.env,
      AGENDEX_CONFIG_DIR: configDir,
      AGENDEX_HOME: tempRoot,
      AGENDEX_DISABLE_LOCAL_IP: '1',
      AGENDEX_HTTP_TIMEOUT_MS: '250',
      AGENDEX_LIVE_SESSION_POLL_MS: '0',
      AGENDEX_PLANNOTATOR_SYNC: '0',
      AGENDEX_SYNC_RESCAN_INTERVAL_MS: '0',
      AGENDEX_WATCHER_REFRESH_INTERVAL_MS: '0',
      HOME: tempRoot,
      USERPROFILE: tempRoot,
    };
    let supervisorPid: number | undefined;
    let workerPid: number | undefined;
    let bodyPassed = false;
    try {
      expectExitCode(await runCli(['start'], tempRoot, env), 0);
      const info = await waitForPidInfo(pidPath, (record) => record.ready === true);
      supervisorPid = info.pid;
      workerPid = info.workerPid;
      expect(isRunning(supervisorPid)).toBe(true);
      expect(workerPid !== undefined && isRunning(workerPid)).toBe(true);
      expect(info.bootId).toMatch(/^darwin:bootsessionuuid:[\da-f-]{36}$/);
      expect(info.bootIds?.[0]).toBe(info.bootId);
      const normalStatus = await runCli(['status'], tempRoot, env);
      expectExitCode(normalStatus, 0);
      expect(normalStatus.stdout).toContain(`PID ${supervisorPid}`);
      expect(normalStatus.stdout).toContain('via CLI');
      const legacy = info.bootIds?.find((id) => id.startsWith('darwin:{'));
      if (!legacy) throw new Error('Missing legacy boot timestamp');
      const drifted = legacy.replace(
        /usec = (\d+)/,
        (_match, value) =>
          `usec = ${Number(value) > 500_000 ? Number(value) - 100_000 : Number(value) + 100_000}`,
      );
      expect(drifted).not.toBe(legacy);
      const legacyRecord = JSON.stringify({ ...info, bootId: drifted, bootIds: [drifted] });
      writeFileSync(pidPath, legacyRecord);
      const status = await runCli(['status'], tempRoot, env);
      expectExitCode(status, 0);
      expect(status.stdout).toContain(`PID ${supervisorPid}`);
      expect(status.stdout).toContain('via CLI');
      expect(readFileSync(pidPath, 'utf8')).toBe(legacyRecord);
      const secondStart = await runCli(['start'], tempRoot, env);
      expectExitCode(secondStart, 0);
      expect(secondStart.stdout).toContain(`daemon already running (PID ${supervisorPid})`);
      expect(readPidInfo(pidPath)?.pid).toBe(supervisorPid);
      expect(readPidInfo(pidPath)?.workerPid).toBe(workerPid);
      expect(readFileSync(pidPath, 'utf8')).toBe(legacyRecord);
      expectExitCode(await runCli(['stop'], tempRoot, env), 0);
      expect(isRunning(supervisorPid)).toBe(false);
      expect(workerPid !== undefined && isRunning(workerPid)).toBe(false);
      expect(existsSync(pidPath)).toBe(false);
      bodyPassed = true;
    } finally {
      await cleanupTempRoot(tempRoot, pidPath, [workerPid, supervisorPid], bodyPassed);
    }
  },
  120_000,
);

test('CLI start remains singleton while a ready worker is restarting', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'agendex cli restart '));
  const configDir = join(tempRoot, '.agendex');
  const pidPath = join(configDir, 'daemon.pid');
  const env = {
    ...process.env,
    AGENDEX_CONFIG_DIR: configDir,
    AGENDEX_DISABLE_LOCAL_IP: '1',
    AGENDEX_HTTP_TIMEOUT_MS: '250',
    AGENDEX_LIVE_SESSION_POLL_MS: '0',
    AGENDEX_PLANNOTATOR_SYNC: '0',
    AGENDEX_SYNC_RESCAN_INTERVAL_MS: '0',
    AGENDEX_WATCHER_REFRESH_INTERVAL_MS: '0',
    HOME: tempRoot,
    USERPROFILE: tempRoot,
  };
  let supervisorPid: number | undefined;
  let workerPid: number | undefined;

  let bodyPassed = false;
  try {
    expectExitCode(await runCli(['start'], tempRoot, env), 0);
    const first = readPidInfo(pidPath);
    supervisorPid = first?.pid;
    workerPid = first?.workerPid;
    expect(Number.isInteger(supervisorPid)).toBe(true);
    expect(Number.isInteger(workerPid)).toBe(true);

    process.kill(workerPid as number, 'SIGKILL');
    await waitForProcessExit(workerPid as number);

    const secondStart = await runCli(['start'], tempRoot, env);
    expectExitCode(secondStart, 0);
    expect(secondStart.stdout).toContain(`daemon already running (PID ${supervisorPid})`);
    expect(readPidInfo(pidPath)?.pid).toBe(supervisorPid);

    expectExitCode(await runCli(['stop'], tempRoot, env), 0);
    expect(supervisorPid !== undefined && isRunning(supervisorPid)).toBe(false);
    bodyPassed = true;
  } finally {
    await cleanupTempRoot(tempRoot, pidPath, [workerPid, supervisorPid], bodyPassed);
  }
}, 120_000);

test('initial startup drains an orphaned worker before a replacement starts', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'agendex cli initial crash '));
  const configDir = join(tempRoot, '.agendex');
  const pidPath = join(configDir, 'daemon.pid');
  const env = {
    ...process.env,
    AGENDEX_CONFIG_DIR: configDir,
    AGENDEX_DISABLE_LOCAL_IP: '1',
    AGENDEX_HTTP_TIMEOUT_MS: '250',
    AGENDEX_LIVE_SESSION_POLL_MS: '0',
    AGENDEX_PLANNOTATOR_SYNC: '0',
    AGENDEX_SYNC_RESCAN_INTERVAL_MS: '0',
    AGENDEX_WATCHER_REFRESH_INTERVAL_MS: '0',
    HOME: tempRoot,
    USERPROFILE: tempRoot,
  };
  let oldSupervisorPid: number | undefined;
  let oldWorkerPid: number | undefined;
  let replacementSupervisorPid: number | undefined;
  let replacementWorkerPid: number | undefined;

  let bodyPassed = false;
  try {
    const firstStart = runCli(['start'], tempRoot, {
      ...env,
      AGENDEX_DAEMON_READY_DELAY_MS: '2000',
    });
    const initializing = await waitForPidInfo(pidPath, (info) => info.ready === false);
    oldSupervisorPid = initializing.pid;
    oldWorkerPid = initializing.workerPid;
    expect(Number.isInteger(oldWorkerPid)).toBe(true);

    process.kill(oldSupervisorPid, 'SIGKILL');
    const replacementStart = runCli(['start'], tempRoot, env);

    expectExitCode(await firstStart, 1);
    expectExitCode(await replacementStart, 0);
    expect(oldWorkerPid !== undefined && isRunning(oldWorkerPid)).toBe(false);

    const replacement = await waitForPidInfo(pidPath, (info) => info.ready === true);
    replacementSupervisorPid = replacement.pid;
    replacementWorkerPid = replacement.workerPid;
    expect(replacementSupervisorPid).not.toBe(oldSupervisorPid);
    expect(replacementWorkerPid).not.toBe(oldWorkerPid);

    expectExitCode(await runCli(['stop'], tempRoot, env), 0);
    bodyPassed = true;
  } finally {
    await cleanupTempRoot(
      tempRoot,
      pidPath,
      [oldWorkerPid, oldSupervisorPid, replacementWorkerPid, replacementSupervisorPid],
      bodyPassed,
    );
  }
}, 120_000);

test('CLI stop drains a worker orphaned by a crashed supervisor', async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'agendex cli stop orphan '));
  const configDir = join(tempRoot, '.agendex');
  const pidPath = join(configDir, 'daemon.pid');
  const env = {
    ...process.env,
    AGENDEX_CONFIG_DIR: configDir,
    AGENDEX_DISABLE_LOCAL_IP: '1',
    AGENDEX_HTTP_TIMEOUT_MS: '250',
    AGENDEX_LIVE_SESSION_POLL_MS: '0',
    AGENDEX_PLANNOTATOR_SYNC: '0',
    AGENDEX_SYNC_RESCAN_INTERVAL_MS: '0',
    AGENDEX_WATCHER_REFRESH_INTERVAL_MS: '0',
    HOME: tempRoot,
    USERPROFILE: tempRoot,
  };
  let supervisorPid: number | undefined;
  let workerPid: number | undefined;

  let bodyPassed = false;
  try {
    expectExitCode(await runCli(['start'], tempRoot, env), 0);
    const running = await waitForPidInfo(pidPath, (info) => info.ready === true);
    supervisorPid = running.pid;
    workerPid = running.workerPid;
    expect(Number.isInteger(workerPid)).toBe(true);

    process.kill(supervisorPid, 'SIGKILL');
    const stopped = await runCli(['stop'], tempRoot, env);
    expectExitCode(stopped, 0);
    expect(workerPid !== undefined && isRunning(workerPid)).toBe(false);
    expect(existsSync(pidPath)).toBe(false);
    bodyPassed = true;
  } finally {
    await cleanupTempRoot(tempRoot, pidPath, [workerPid, supervisorPid], bodyPassed);
  }
}, 120_000);
