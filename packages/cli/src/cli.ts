#!/usr/bin/env node

import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { hostname as osHostname } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CURRENT_CONFIG_VERSION,
  getConfigPath,
  loadConfig,
  loadOrInitConfig,
  normalizeCustomPlanDirs,
  removeCustomPlanDir,
  resolveCustomPlanDirPath,
  setDevMode,
  updateConfig,
} from '@agendex/shared';
import { CLI_DAEMON_STALE_AFTER_MS } from '@agendex/shared/daemon-status';
import type { DeviceInfo } from './api.ts';
import { AuthExpiredError, deleteDaemons, fetchDevices, sendShutdown } from './api.ts';
import { login, logout } from './auth.ts';
import { runCapturePlanCommand } from './capture-plan.ts';
import { renderHelp } from './help.ts';
import { requestWorkerShutdown, runWorker, startSupervisor } from './daemon.ts';
import { runHookReviewCommand, runHooksCommand } from './hooks.ts';
import { writeStderr, writeStdout } from './stdio.ts';
import {
  acquireDaemonStartLock,
  type DaemonPidInfo,
  isAgendexDaemonProcess,
  isDaemonPidInfoCurrent,
  isDaemonPidInfoFromThisOs,
  isDaemonPidInfoRunning,
  isRunning,
  readPidInfo,
  readWindowsDesktopDaemonInfoFromWsl,
  removePid,
  requestDaemonStop,
  writePidForProcess,
} from './pid.ts';
import {
  findStaleLocalDaemon,
  renderStatus,
  staleDaemonSummary,
  type CloudDaemonStatusError,
} from './status.ts';
import { syncAll } from './sync.ts';
import { runBrowse } from './browse.ts';
import { runDownload } from './download.ts';
import { runUpgrade } from './upgrade.ts';
import { runUpload } from './upload.ts';
import { runWhyCommand } from './why.ts';
import { CLI_VERSION, fetchUpdate, readCachedUpdate, type UpdateResult } from './version.ts';
import { openAgendexWeb, openSharedPlan } from './web.ts';

const args = process.argv.slice(2);
const devFlag = args.includes('--dev');
if (devFlag) setDevMode(true);

/** Global flags that may appear before the subcommand; excluded from command resolution. */
function firstCommandToken(argv: string[]): string | undefined {
  for (const a of argv) {
    if (a === '--dev') continue;
    return a;
  }
  return undefined;
}

const command = firstCommandToken(args) ?? 'start';

/**
 * Value of `--url <value>`: undefined when absent; null (after printing an error)
 * when the flag has no value or is followed by another flag such as `--dev`.
 */
function urlFlagValue(commandName: string): string | undefined | null {
  const idx = args.indexOf('--url');
  if (idx === -1) return undefined;
  const value = args[idx + 1];
  if (value !== undefined && !value.startsWith('--')) return value;
  writeStderr(`[agendex] --url requires a value, e.g. \`agendex ${commandName} --url <url>\``);
  return null;
}

const cliEntry = resolve(process.argv[1] ?? fileURLToPath(import.meta.url));
const DAEMON_START_TIMEOUT_MS = 30_000;
const DAEMON_ORPHAN_DRAIN_TIMEOUT_MS = 3_000;
const DAEMON_START_CLEANUP_TIMEOUT_MS = 4_000;
const DAEMON_START_FORCE_KILL_TIMEOUT_MS = 2_000;

function showUpdateNotice({ checked, updateAvailable, current, latest }: UpdateResult): void {
  if (!checked || !updateAvailable) return;
  writeStderr(`[agendex] update available: v${current} → v${latest}`);
  writeStderr(`[agendex] run: agendex upgrade`);
}

async function main(): Promise<number> {
  const isInternal = args.includes('--daemon') || args.includes('--worker');
  if (command === '--version' || command === '-v') {
    writeStdout(CLI_VERSION);
    return 0;
  }

  if (command === 'help' || args.includes('--help') || args.includes('-h')) {
    writeStdout(renderHelp({ cliVersion: CLI_VERSION }));
    return 0;
  }

  const isPassthrough = [
    'stop',
    'status',
    'login',
    'logout',
    'open',
    'view',
    'cleanup',
    'hooks',
    'review-plan',
    'capture-plan',
    'add-dir',
    'remove-dir',
    'list-dirs',
    'upload',
    'download',
    'browse',
    'mcp',
    'why',
    'upgrade',
    'help',
    '--help',
    '-h',
  ].includes(command);

  let refreshedUpdate: UpdateResult | undefined;
  if (!isInternal && !isPassthrough) {
    const cached = readCachedUpdate();
    if (!cached && command === 'configure') {
      // Refresh during selection, but never write over the interactive picker.
      void fetchUpdate().then((result) => {
        refreshedUpdate = result;
      });
    } else {
      showUpdateNotice(cached ?? (await fetchUpdate()));
    }
  }

  switch (command) {
    case 'open': {
      const siteUrl = urlFlagValue('open');
      if (siteUrl === null) return 1;
      await openAgendexWeb(siteUrl);
      return 0;
    }

    case 'view': {
      const url = args.find((a) => a !== 'view' && a !== '--dev' && !a.startsWith('--'));
      if (!url) {
        writeStderr('[agendex] usage: agendex view <shared-plan-url>');
        return 1;
      }
      if (!(await openSharedPlan(url))) return 1;
      return 0;
    }

    case 'start': {
      if (args.includes('--daemon')) {
        await startSupervisor();
        return 0;
      }

      if (args.includes('--worker')) {
        const supervisorPid = Number(process.env.AGENDEX_DAEMON_SUPERVISOR_PID);
        const supervisorWatchdog =
          Number.isInteger(supervisorPid) && supervisorPid > 0
            ? setInterval(() => {
                if (!isRunning(supervisorPid)) void requestWorkerShutdown({ skipRemote: true });
              }, 250)
            : null;
        supervisorWatchdog?.unref();
        try {
          await runWorker({
            onReady: () => {
              const readyDelayMs = Number(process.env.AGENDEX_DAEMON_READY_DELAY_MS ?? 0);
              const reportReady = () => process.send?.({ type: 'ready' });
              if (Number.isFinite(readyDelayMs) && readyDelayMs > 0) {
                setTimeout(reportReady, readyDelayMs);
              } else {
                reportReady();
              }
            },
          });
        } finally {
          if (supervisorWatchdog) clearInterval(supervisorWatchdog);
        }
        return 0;
      }

      return startBackgroundDaemon();
    }

    case 'stop': {
      const releaseStartLock = await waitForDaemonStartLock(DAEMON_START_TIMEOUT_MS);
      if (!releaseStartLock) {
        writeStderr('[agendex] daemon startup is still in progress');
        return 1;
      }

      try {
        const pidInfo = readPidInfo();
        const pid = pidInfo?.pid ?? null;
        if (!pidInfo || !isDaemonPidInfoRunning(pidInfo)) {
          const workerPid = pidInfo?.workerPid;
          const ownedWorkerIsRunning =
            pidInfo?.launcher === 'cli' &&
            isDaemonPidInfoCurrent(pidInfo) &&
            Number.isInteger(workerPid) &&
            (workerPid as number) > 0 &&
            isAgendexDaemonProcess(workerPid as number);
          if (
            ownedWorkerIsRunning &&
            !(await waitForProcessExit(workerPid as number, DAEMON_ORPHAN_DRAIN_TIMEOUT_MS))
          ) {
            writeStderr('[agendex] daemon worker is still shutting down');
            return 1;
          }
          if (pid) removePid(pid);
          writeStdout('[agendex] daemon is not running');
          return 0;
        }
        const runningPid = pidInfo.pid;

        if (process.platform === 'win32') {
          requestDaemonStop(runningPid);
        } else {
          process.kill(runningPid, 'SIGTERM');
        }
        const stopped = await waitForProcessExit(runningPid, 5_000);

        if (!stopped) {
          writeStderr('[agendex] daemon did not stop in time');
          return 1;
        }

        const workerPid = pidInfo.workerPid;
        if (
          Number.isInteger(workerPid) &&
          (workerPid as number) > 0 &&
          isAgendexDaemonProcess(workerPid as number) &&
          !(await waitForProcessExit(workerPid as number, DAEMON_ORPHAN_DRAIN_TIMEOUT_MS))
        ) {
          writeStderr('[agendex] daemon worker did not stop in time');
          return 1;
        }

        removePid(runningPid);
        await sendShutdown();
        writeStdout(`[agendex] daemon stopped (PID ${runningPid})`);
        return 0;
      } finally {
        releaseStartLock();
      }
    }

    case 'login': {
      const siteUrl = urlFlagValue('login');
      if (siteUrl === null) return 1;
      await login(siteUrl);
      return 0;
    }

    case 'logout': {
      logout();
      return 0;
    }

    case 'configure': {
      const config = await loadOrInitConfig({ configureAdapters: true });
      writeStdout(`[agendex] adapters updated: ${config.enabledAdapters.join(', ')}`);
      if (refreshedUpdate) showUpdateNotice(refreshedUpdate);
      return 0;
    }

    case 'sync': {
      const force = args.includes('--force');
      await syncAll(force);
      return 0;
    }

    case 'upload': {
      return runUpload(args);
    }

    case 'download': {
      return runDownload(args);
    }

    case 'browse': {
      return runBrowse(args);
    }

    case 'hooks': {
      return runHooksCommand(args, cliEntry);
    }

    case 'review-plan': {
      return runHookReviewCommand(args);
    }

    case 'capture-plan': {
      const result = await runCapturePlanCommand(args);
      if (result === 0) writeStdout('{}');
      return result;
    }

    case 'cleanup': {
      return runCleanupCommand(args);
    }

    case 'add-dir': {
      return runAddDirCommand(args);
    }

    case 'remove-dir': {
      return runRemoveDirCommand(args);
    }

    case 'list-dirs': {
      const cfg = loadConfig();
      const dirs = cfg?.customPlanDirs ?? [];
      if (dirs.length === 0) {
        writeStdout('[agendex] no custom plan directories configured');
      } else {
        writeStdout(`[agendex] custom plan directories (${dirs.length}):`);
        for (const dir of dirs) {
          writeStdout(`  - ${dir}`);
        }
      }
      return 0;
    }

    case 'status': {
      const config = loadConfig();
      let pidInfo = readPidInfo();
      let running = pidInfo ? isDaemonPidInfoRunning(pidInfo) : false;
      // The Windows desktop app keeps its own daemon beside a WSL CLI daemon; surface
      // both instead of hiding the desktop one whenever the CLI daemon is up.
      let desktopPidInfo: DaemonPidInfo | null = null;
      const windowsDesktopPidInfo = readWindowsDesktopDaemonInfoFromWsl({ dev: devFlag });
      if (windowsDesktopPidInfo) {
        if (running) {
          desktopPidInfo = windowsDesktopPidInfo;
        } else {
          pidInfo = windowsDesktopPidInfo;
          running = true;
        }
      }
      let devices: DeviceInfo[] | null = null;
      let cloudDaemonError: CloudDaemonStatusError | null = null;

      if (config?.cloudToken && config?.convexUrl) {
        try {
          devices = await fetchDevices();
        } catch (err) {
          if (err instanceof AuthExpiredError) {
            cloudDaemonError = { kind: 'auth-expired' };
          } else {
            cloudDaemonError = {
              kind: 'unavailable',
              message: err instanceof Error ? err.message : String(err),
            };
          }
        }
      }

      const statusOptions = {
        config,
        configPath: getConfigPath(),
        pidInfo,
        // Only a gone process in this OS's PID space proves it: a failed boot-ID probe or an
        // unrecognized live process (e.g. a desktop worker) also fails the running check.
        pidFileDead:
          !running &&
          pidInfo !== null &&
          isDaemonPidInfoFromThisOs(pidInfo) &&
          !isRunning(pidInfo.pid),
        running,
        desktopPidInfo,
        cliVersion: CLI_VERSION,
        devices,
        cloudDaemonError,
        localHostname: osHostname(),
        // One clock for the rendered rows and the prompt so they cannot disagree.
        now: Date.now(),
      };
      writeStdout(renderStatus(statusOptions));

      // Scripts get the stale-daemon hint in the rendered status; only ask in a terminal.
      const staleDaemon = findStaleLocalDaemon(statusOptions);
      if (!staleDaemon || !process.stdin.isTTY || !process.stdout.isTTY) return 0;
      writeStdout('');
      const { confirmStaleDaemonReconnect } = await import('./cleanup.ts');
      const reconnect = await confirmStaleDaemonReconnect(
        staleDaemonSummary(staleDaemon, statusOptions.now),
        // Without the registry we cannot rule out a live daemon the local check missed.
        { defaultYes: cloudDaemonError === null },
      );
      if (!reconnect) return 0;
      return startBackgroundDaemon();
    }

    case 'upgrade': {
      return runUpgrade({ force: args.includes('--force') });
    }

    case 'mcp': {
      const { runMcpServer } = await import('./mcp.ts');
      return runMcpServer(args);
    }

    case 'why': {
      return runWhyCommand(args.slice(args.indexOf(command) + 1));
    }

    default: {
      writeStderr(`Unknown command: ${command}`);
      writeStderr(`Run "agendex help" for usage.`);
      return 1;
    }
  }
}

/** Spawns the detached supervisor unless one is already running; returns an exit code. */
async function startBackgroundDaemon(): Promise<number> {
  const releaseStartLock =
    acquireDaemonStartLock() ?? (await waitForDaemonStartLock(DAEMON_START_TIMEOUT_MS));
  if (!releaseStartLock) {
    writeStderr('[agendex] daemon startup is already in progress');
    return 1;
  }

  try {
    const current = readPidInfo();
    const currentPid = current?.pid ?? null;
    const currentPidInfoIsTrusted = current ? isDaemonPidInfoCurrent(current) : false;
    if (current && isDaemonPidInfoRunning(current)) {
      const desktopOrphan =
        current?.launcher === 'desktop' &&
        current.parentPid !== undefined &&
        !isRunning(current.parentPid);
      if (
        !desktopOrphan ||
        !(await waitForProcessExit(current.pid, DAEMON_ORPHAN_DRAIN_TIMEOUT_MS))
      ) {
        if (desktopOrphan) {
          writeStderr('[agendex] previous desktop daemon worker is still shutting down');
          return 1;
        }
        writeStdout(`[agendex] daemon already running (PID ${currentPid})`);
        return 0;
      }
    }
    if (
      currentPidInfoIsTrusted &&
      current?.launcher === 'cli' &&
      Number.isInteger(current.workerPid) &&
      (current.workerPid as number) > 0 &&
      isAgendexDaemonProcess(current.workerPid as number) &&
      !(await waitForProcessExit(current.workerPid as number, DAEMON_ORPHAN_DRAIN_TIMEOUT_MS))
    ) {
      writeStderr('[agendex] previous daemon worker is still shutting down');
      return 1;
    }
    if (currentPid) removePid(currentPid);

    // PID checks need an Agendex marker even when the checkout is named "repo".
    const daemonArgs = [cliEntry, 'start', '--daemon', '--agendex-cli'];
    if (devFlag) daemonArgs.push('--dev');

    const child = spawn(process.execPath, daemonArgs, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, ...(devFlag ? { AGENDEX_DEV: '1' } : {}) },
    });
    const spawned = await waitForSpawnedDaemon(child, DAEMON_START_TIMEOUT_MS);
    if (!spawned.ok) {
      const stopped = await stopFailedDaemonStart(child);
      if (child.pid && stopped) {
        removePid(child.pid);
      } else if (child.pid) {
        const current = readPidInfo();
        writePidForProcess(child.pid, {
          launcher: 'cli',
          ...(current?.pid === child.pid && current.workerPid
            ? { workerPid: current.workerPid }
            : {}),
          ...(current?.pid === child.pid && current.ready !== undefined
            ? { ready: current.ready }
            : { ready: false }),
        });
        child.unref();
      }
      writeStderr(
        stopped
          ? '[agendex] daemon failed to start'
          : '[agendex] daemon failed to start and could not be terminated',
      );
      writeStderr(`[agendex] reason: ${spawned.reason}`);
      writeStderr(
        '[agendex] run `agendex start --daemon` to run the daemon in the foreground and see its output',
      );
      return 1;
    }
    child.unref();
    writeStdout(`[agendex] daemon started (PID ${spawned.pid})`);
    return 0;
  } finally {
    releaseStartLock();
  }
}

function waitForProcessExit(pid: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;
    const interval = setInterval(() => {
      if (!isRunning(pid)) {
        clearInterval(interval);
        resolve(true);
        return;
      }

      if (Date.now() >= deadline) {
        clearInterval(interval);
        resolve(false);
      }
    }, 200);
  });
}

async function stopFailedDaemonStart(child: ChildProcess): Promise<boolean> {
  const pid = child.pid;
  if (!pid) return true;
  const observed = readPidInfo();
  const workerPid = observed?.pid === pid ? observed.workerPid : undefined;

  if (child.exitCode === null && child.signalCode === null && isRunning(pid)) {
    if (process.platform === 'win32') requestDaemonStop(pid);
    else child.kill('SIGTERM');
    if (!(await waitForProcessExit(pid, DAEMON_START_CLEANUP_TIMEOUT_MS))) {
      child.kill('SIGKILL');
      if (!(await waitForProcessExit(pid, DAEMON_START_FORCE_KILL_TIMEOUT_MS))) return false;
    }
  }

  if (!workerPid || !isAgendexDaemonProcess(workerPid)) return true;
  if (await waitForDaemonProcessExit(workerPid, DAEMON_START_FORCE_KILL_TIMEOUT_MS)) return true;
  if (!isAgendexDaemonProcess(workerPid)) return true;
  try {
    process.kill(workerPid, 'SIGKILL');
  } catch {}
  return await waitForDaemonProcessExit(workerPid, DAEMON_START_FORCE_KILL_TIMEOUT_MS);
}

function waitForDaemonProcessExit(pid: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;
    const check = () => {
      if (!isAgendexDaemonProcess(pid)) {
        resolve(true);
        return;
      }
      if (Date.now() >= deadline) {
        resolve(false);
        return;
      }
      setTimeout(check, 100);
    };
    check();
  });
}

async function waitForDaemonStartLock(timeoutMs: number): Promise<(() => void) | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const release = acquireDaemonStartLock();
    if (release) return release;
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 50));
  }
  return null;
}

type SpawnedDaemonResult = { ok: true; pid: number } | { ok: false; reason: string };

async function waitForSpawnedDaemon(
  child: ChildProcess,
  timeoutMs: number,
): Promise<SpawnedDaemonResult> {
  let spawnError: Error | null = null;
  child.once('error', (error) => {
    spawnError = error;
  });

  const deadline = Date.now() + timeoutMs;
  let unrecognizedReadyDaemon = false;
  while (Date.now() < deadline) {
    if (spawnError) {
      return { ok: false, reason: `could not spawn the daemon: ${(spawnError as Error).message}` };
    }
    if (child.exitCode !== null || child.signalCode !== null) {
      const exit =
        child.signalCode !== null ? `signal ${child.signalCode}` : `code ${child.exitCode}`;
      return { ok: false, reason: `the daemon process exited during startup (${exit})` };
    }
    const pidInfo = readPidInfo();
    if (pidInfo && pidInfo.pid === child.pid && pidInfo.ready === true) {
      if (
        isDaemonPidInfoRunning(pidInfo) &&
        Number.isInteger(pidInfo.workerPid) &&
        (pidInfo.workerPid as number) > 0 &&
        isAgendexDaemonProcess(pidInfo.workerPid as number)
      ) {
        return { ok: true, pid: pidInfo.pid };
      }
      unrecognizedReadyDaemon = true;
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 50));
  }
  const seconds = Math.round(timeoutMs / 1000);
  return {
    ok: false,
    reason: unrecognizedReadyDaemon
      ? 'the daemon reported ready, but its supervisor/worker process command line was not recognized as an Agendex daemon'
      : `timed out after ${seconds}s waiting for the daemon to report ready`,
  };
}

async function runCleanupCommand(commandArgs: string[]): Promise<number> {
  const config = loadConfig();
  if (!config?.cloudToken || !config?.convexUrl) {
    writeStderr('[agendex] not logged in. Run `agendex login` first.');
    return 1;
  }

  let allDevices: DeviceInfo[];
  try {
    allDevices = await fetchDevices();
  } catch (err) {
    if (err instanceof AuthExpiredError) {
      writeStderr('[agendex] cloud token expired. Run `agendex login` to re-authenticate.');
      return 1;
    }
    throw err;
  }
  if (allDevices.length === 0) {
    writeStdout('[agendex] no daemons found');
    return 0;
  }

  const now = Date.now();
  const staleDevices = allDevices.filter((device) => {
    const age = device.lastSeenAt !== null ? now - device.lastSeenAt : Number.POSITIVE_INFINITY;
    return age >= CLI_DAEMON_STALE_AFTER_MS;
  });

  if (commandArgs.includes('--stale')) {
    if (staleDevices.length === 0) {
      writeStdout('[agendex] no stale daemons to remove');
      return 0;
    }
    const staleIds = staleDevices.flatMap((device) =>
      device.recordId || device.deviceId === null ? [] : [device.deviceId],
    );
    const recordIds = staleDevices.flatMap((device) => (device.recordId ? [device.recordId] : []));
    if (staleIds.length + recordIds.length < staleDevices.length) {
      writeStderr(
        '[agendex] some stale records have no identifiers; upgrade the cloud backend to remove them',
      );
    }
    if (staleIds.length + recordIds.length === 0) {
      return 1;
    }
    const requested = staleIds.length + recordIds.length;
    const result = await deleteDaemons(staleIds, recordIds);
    if (!result.ok) {
      writeStderr('[agendex] failed to remove stale daemons');
      return 1;
    }
    if (result.deleted < requested) {
      // An older backend ignores recordIds, so a mixed request deletes only legacy rows.
      writeStderr(
        `[agendex] removed ${result.deleted} of ${requested} stale daemon(s); upgrade the cloud backend to remove the rest`,
      );
      return 1;
    }
    writeStdout(`[agendex] removed ${result.deleted} stale daemon(s)`);
    return requested < staleDevices.length ? 1 : 0;
  }

  // Interactive mode: use @clack/prompts multiselect (same pattern as configure)
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    writeStderr(
      '[agendex] interactive cleanup requires a TTY. Use --stale to auto-remove stale daemons.',
    );
    return 1;
  }

  const { promptForDaemonCleanup } = await import('./cleanup.ts');
  const deviceIds = allDevices.flatMap((device, index) => {
    if (!device.recordId && device.deviceId === null) return [];
    const age = device.lastSeenAt !== null ? now - device.lastSeenAt : Number.POSITIVE_INFINITY;
    const status = age < CLI_DAEMON_STALE_AFTER_MS ? 'alive' : 'stale';
    return [
      {
        deviceId: String(index),
        hostname: device.hostname ?? 'unknown',
        pid: device.pid,
        status: status as 'alive' | 'stale',
      },
    ];
  });

  if (deviceIds.length === 0) {
    writeStderr('[agendex] records have no identifiers; upgrade the cloud backend to remove them');
    return 1;
  }

  const selected = await promptForDaemonCleanup(deviceIds);
  if (!selected) return 0;

  const selectedDevices = allDevices.filter((_, index) => selected.includes(String(index)));
  const selectedIds = selectedDevices.flatMap((device) =>
    device.recordId || device.deviceId === null ? [] : [device.deviceId],
  );
  const selectedRecordIds = selectedDevices.flatMap((device) =>
    device.recordId ? [device.recordId] : [],
  );
  const requested = selectedIds.length + selectedRecordIds.length;
  const result = await deleteDaemons(selectedIds, selectedRecordIds);
  if (!result.ok) {
    writeStderr('[agendex] failed to remove daemons');
    return 1;
  }
  if (result.deleted < requested) {
    writeStderr(
      `[agendex] removed ${result.deleted} of ${requested} daemon(s); upgrade the cloud backend to remove the rest`,
    );
    return 1;
  }
  writeStdout(`[agendex] removed ${result.deleted} daemon(s)`);
  return 0;
}

/**
 * Notifies the running local server about a plan-source change so it scans +
 * (re)watches immediately. Returns an exit code (0 on success).
 */
async function notifyServerPlanSource(
  method: 'POST' | 'DELETE',
  resolved: string,
): Promise<number> {
  const cfg = loadConfig();
  const token = process.env.AGENDEX_TOKEN || cfg?.token;
  if (!token) {
    writeStderr('[agendex] no local token found in config — is the server running?');
    return 1;
  }
  const port = process.env.PORT ?? '4890';
  const { request } = await import('node:http');
  const body = JSON.stringify({ path: resolved });
  try {
    const res = await new Promise<{ status: number; body: string }>((resolvePromise, reject) => {
      const req = request(
        `http://localhost:${port}/api/v1/plan-sources`,
        {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            'Content-Length': String(Buffer.byteLength(body)),
          },
        },
        (res) => {
          let data = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            data += chunk;
          });
          res.on('end', () => resolvePromise({ status: res.statusCode ?? 0, body: data }));
          res.on('error', reject);
        },
      );
      req.on('error', reject);
      req.write(body);
      req.end();
    });
    if (res.status >= 200 && res.status < 300) {
      const verb = method === 'POST' ? 'added' : 'removed';
      writeStdout(`[agendex] ${verb} custom plan dir: ${resolved}`);
      writeStdout(`[agendex] server notified — rescanning now`);
      return 0;
    }
    writeStderr(`[agendex] server returned ${res.status}: ${res.body}`);
    return 1;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    writeStderr(`[agendex] could not reach local server on port ${port}: ${msg}`);
    return 1;
  }
}

async function runAddDirCommand(commandArgs: string[]): Promise<number> {
  const dirPath = commandArgs.find(
    (arg) => arg !== 'add-dir' && arg !== '--dev' && !arg.startsWith('--'),
  );
  if (dirPath === undefined || dirPath.trim() === '') {
    writeStderr('[agendex] usage: agendex add-dir <path>');
    return 1;
  }
  const resolved = resolveCustomPlanDirPath(dirPath);
  if (!existsSync(resolved)) {
    writeStderr(`[agendex] path does not exist: ${resolved}`);
    return 1;
  }
  if (!statSync(resolved).isDirectory()) {
    writeStderr(`[agendex] path is not a directory: ${resolved}`);
    return 1;
  }

  if (commandArgs.includes('--live')) {
    // POST to the running local server so it scans + watches immediately
    return notifyServerPlanSource('POST', resolved);
  }

  updateConfig((config) => ({
    ...(config ?? { configVersion: CURRENT_CONFIG_VERSION, enabledAdapters: [] }),
    customPlanDirs: normalizeCustomPlanDirs([...(config?.customPlanDirs ?? []), resolved]),
  }));
  writeStdout(`[agendex] added custom plan dir: ${resolved}`);
  writeStdout(`[agendex] daemon will pick up the change automatically`);
  return 0;
}

async function runRemoveDirCommand(commandArgs: string[]): Promise<number> {
  const dirPath = commandArgs.find(
    (arg) => arg !== 'remove-dir' && arg !== '--dev' && !arg.startsWith('--'),
  );
  if (dirPath === undefined || dirPath.trim() === '') {
    writeStderr('[agendex] usage: agendex remove-dir <path> [--live]');
    return 1;
  }
  const resolved = resolveCustomPlanDirPath(dirPath);

  if (commandArgs.includes('--live')) {
    // DELETE on the running local server so it rescans + rewatches immediately
    return notifyServerPlanSource('DELETE', resolved);
  }

  let updated: string[] | null = null;
  updateConfig((config) => {
    updated = removeCustomPlanDir(config?.customPlanDirs ?? [], dirPath);
    if (updated === null) return null;
    return {
      ...(config ?? { configVersion: CURRENT_CONFIG_VERSION, enabledAdapters: [] }),
      customPlanDirs: updated,
    };
  });
  if (updated === null) {
    writeStderr(`[agendex] directory not in custom plan dirs: ${resolved}`);
    return 1;
  }
  writeStdout(`[agendex] removed custom plan dir: ${resolved}`);
  writeStdout(`[agendex] daemon will pick up the change automatically`);
  return 0;
}

const exitCode = await main().catch((err) => {
  writeStderr(`[agendex] ${err instanceof Error ? err.message : err}`);
  return 1;
});

await Promise.all([flushStream(process.stdout), flushStream(process.stderr)]);

// Don't wait for abandoned MCP watchers or a pending registry connection after configure.
// Even aborting fetch can leave a TCP connection attempt alive in Node.
if (exitCode !== 0 || command === 'mcp' || command === 'configure') {
  process.exit(exitCode);
}

function flushStream(stream: NodeJS.WriteStream): Promise<void> {
  if (stream.destroyed || !stream.writable) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    stream.write('', (error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}
