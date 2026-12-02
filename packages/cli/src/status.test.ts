import { expect, test } from 'bun:test';
import type { AgendexConfig } from '@agendex/shared';
import type { DeviceInfo } from './api.ts';
import {
  findStaleLocalDaemon,
  formatDuration,
  renderStatus,
  staleDaemonSummary,
} from './status.ts';
import { isDaemonPidInfoRunning } from './pid.ts';

const NOW = 1_700_000_000_000;

function config(overrides: Partial<AgendexConfig> = {}): AgendexConfig {
  return {
    configVersion: 3,
    token: 'local-token',
    cloudToken: 'cloud-token',
    convexUrl: 'https://agendex.example',
    siteUrl: 'https://app.agendex.example',
    deviceId: 'local-device',
    enabledAdapters: ['claude-code', 'codex'],
    customPlanDirs: ['/plans/team', '/plans/personal'],
    ...overrides,
  };
}

test('formats durations compactly for status rows', () => {
  expect(formatDuration(15_000)).toBe('15s');
  expect(formatDuration(90_000)).toBe('1m 30s');
  expect(formatDuration(3_900_000)).toBe('1h 5m');
  expect(formatDuration(93_600_000)).toBe('1d 2h');
});

test('renders grouped status with daemon, cloud, and source summaries', () => {
  const devices: DeviceInfo[] = [
    {
      deviceId: 'local-device',
      hostname: 'workstation',
      ipAddress: '10.0.0.4',
      pid: 123,
      startedAtMs: NOW - 90_000,
      lastSeenAt: NOW - 5_000,
    },
    {
      deviceId: 'old-device',
      hostname: 'oldbox',
      ipAddress: null,
      pid: null,
      startedAtMs: null,
      lastSeenAt: NOW - 10_000_000,
    },
  ];

  const output = renderStatus({
    config: config(),
    configPath: '/tmp/agendex/config.json',
    pidInfo: { pid: 123, startedAtMs: NOW - 90_000, hostname: 'workstation', launcher: 'cli' },
    running: true,
    cliVersion: '2.0.0',
    devices,
    now: NOW,
    color: false,
  });

  expect(output).toContain('Agendex status');
  expect(output).toContain('Local:');
  expect(output).toContain('Cloud:');
  expect(output).toContain('Plan sources:');
  expect(output).toContain('✓ running');
  expect(output).toContain('PID 123 • up 1m 30s • host workstation • via CLI');
  expect(output).toContain('✓ 2 daemons on 2 machines');
  expect(output).toContain('1 alive • 1 stale');
  expect(output).toMatch(/This machine:\n {4}✓ alive {5}workstation\n/);
  expect(output).toMatch(/Other daemons:\n {4}! stale {5}oldbox\n/);
  expect(output).toContain('! stale');
  expect(output).toContain('✓ 2 enabled');
  expect(output).toContain('claude-code, codex');
  expect(output).toContain('/plans/team');
  expect(output).toContain('agendex cleanup --stale');
  expect(output).toContain('Plan download');
  expect(output).toContain('• never used');
  expect(output).toContain('agendex download <query>');
});

test('lists other daemons with their machine, platform, and launcher', () => {
  const devices: DeviceInfo[] = [
    {
      deviceId: 'mac-device',
      hostname: 'macbook',
      ipAddress: '10.0.0.9',
      pid: 77,
      startedAtMs: NOW - 3_900_000,
      lastSeenAt: NOW - 20_000,
      launcher: 'cli',
      platform: 'darwin',
    },
    {
      deviceId: 'windows-device',
      hostname: 'yeet',
      ipAddress: '10.0.0.207',
      pid: 30788,
      startedAtMs: NOW - 90_000,
      lastSeenAt: NOW - 5_000,
      launcher: 'desktop',
      platform: 'win32',
    },
    {
      deviceId: 'local-device',
      hostname: 'yeet',
      ipAddress: '10.0.0.207',
      pid: 123,
      startedAtMs: NOW - 90_000,
      lastSeenAt: NOW - 5_000,
      launcher: 'cli',
      platform: 'wsl',
    },
  ];

  const output = renderStatus({
    config: config(),
    configPath: '/tmp/agendex/config.json',
    pidInfo: { pid: 123, startedAtMs: NOW - 90_000, hostname: 'yeet', launcher: 'cli' },
    running: true,
    cliVersion: '2.0.0',
    devices,
    now: NOW,
    color: false,
  });

  expect(output).toContain('✓ 3 daemons on 2 machines');
  expect(output).toContain('3 alive • 0 stale');
  expect(output).toMatch(/This machine:\n {4}✓ alive {5}yeet \(WSL CLI\)\n/);
  expect(output).toContain('Other daemons:');
  expect(output).toContain('✓ alive     macbook (macOS CLI)\n');
  expect(output).toContain('✓ alive     yeet (Windows desktop app) (same host)');
  expect(output).toContain('PID 30788 • up 1m 30s • seen 5s ago • 10.0.0.207');
  expect(output.indexOf('macbook')).toBeLessThan(output.indexOf('yeet (Windows'));
});

test('detects a stale daemon left on this machine so the CLI can reconnect it', () => {
  const staleLocal: DeviceInfo = {
    deviceId: 'local-device',
    hostname: 'yeet',
    ipAddress: null,
    pid: 2238340,
    startedAtMs: NOW - 85_000_000,
    lastSeenAt: NOW - 6_240_000,
    launcher: 'cli',
    platform: 'wsl',
  };
  const otherStale: DeviceInfo = {
    ...staleLocal,
    deviceId: 'old-device',
    hostname: 'oldbox',
    pid: 99,
    lastSeenAt: NOW - 60_000,
  };
  const deadPidFile = { pid: 2238340, hostname: 'yeet', launcher: 'cli' as const };
  const base = {
    config: config(),
    localHostname: 'yeet',
    now: NOW,
    running: false,
    pidFileDead: true,
  };

  // Dead PID file (e.g. from before a WSL restart) plus this device's stale cloud record.
  const output = renderStatus({
    ...base,
    configPath: '/tmp/agendex/config.json',
    pidInfo: deadPidFile,
    cliVersion: '2.0.0',
    devices: [staleLocal, otherStale],
    color: false,
  });
  expect(output).toContain('! not running  found stale daemon (PID 2238340, last seen 1h 44m ago)');
  expect(output).toContain('Reconnect the stale daemon on this machine');

  // Cloud record alone still counts; another device's stale record does not.
  expect(findStaleLocalDaemon({ ...base, pidInfo: null, devices: [staleLocal] })).toEqual({
    pid: 2238340,
    lastSeenAt: NOW - 6_240_000,
  });
  expect(findStaleLocalDaemon({ ...base, pidInfo: null, devices: [otherStale] })).toBeNull();
  expect(
    findStaleLocalDaemon({ ...base, pidInfo: deadPidFile, devices: [], running: true }),
  ).toBeNull();
  // A PID file another host wrote into a shared home dir is not this machine's daemon.
  expect(
    findStaleLocalDaemon({ ...base, pidInfo: { ...deadPidFile, hostname: 'other' }, devices: [] }),
  ).toBeNull();
  // Same for a cloud record another host wrote under a shared deviceId.
  expect(
    findStaleLocalDaemon({ ...base, pidInfo: null, devices: [{ ...staleLocal, hostname: 'B' }] }),
  ).toBeNull();
  // The PID file's process is alive but unrecognized (or in another OS's PID space): it may be
  // our daemon, so never offer to replace it, with or without cloud data.
  expect(
    findStaleLocalDaemon({ ...base, pidInfo: deadPidFile, pidFileDead: false, devices: [] }),
  ).toBeNull();
  // This device still heartbeats, so the local check missed a live daemon: never offer a restart.
  expect(
    findStaleLocalDaemon({
      ...base,
      pidInfo: deadPidFile,
      pidFileDead: false,
      devices: [{ ...staleLocal, lastSeenAt: NOW - 5_000 }],
    }),
  ).toBeNull();
  // ...and status must not suggest the duplicate start either.
  const heartbeating = renderStatus({
    ...base,
    configPath: '/tmp/agendex/config.json',
    pidInfo: deadPidFile,
    pidFileDead: false,
    cliVersion: '2.0.0',
    devices: [{ ...staleLocal, lastSeenAt: NOW - 5_000 }],
    color: false,
  });
  expect(heartbeating).toContain('! not running  this device is still heartbeating');
  expect(heartbeating).not.toContain('agendex start');
  // Just after a WSL restart or crash the dead run's own last heartbeat is still fresh; with the
  // PID file proven dead it is not a live daemon, so the reconnect offer stays.
  expect(
    findStaleLocalDaemon({
      ...base,
      pidInfo: deadPidFile,
      pidFileDead: true,
      devices: [{ ...staleLocal, lastSeenAt: NOW - 60_000 }],
    }),
  ).toEqual({ pid: 2238340, lastSeenAt: NOW - 60_000 });
  // A fresh heartbeat from a different PID is another daemon, dead PID file or not.
  expect(
    findStaleLocalDaemon({
      ...base,
      pidInfo: deadPidFile,
      pidFileDead: true,
      devices: [{ ...staleLocal, pid: 777, lastSeenAt: NOW - 5_000 }],
    }),
  ).toBeNull();
  // Another host owning the heartbeat is named instead of blaming this machine.
  const elsewhere = renderStatus({
    ...base,
    configPath: '/tmp/agendex/config.json',
    pidInfo: null,
    cliVersion: '2.0.0',
    devices: [{ ...staleLocal, hostname: 'B', lastSeenAt: NOW - 5_000 }],
    color: false,
  });
  expect(elsewhere).toContain('! not running  device ID is heartbeating from B');
  expect(elsewhere).not.toContain('agendex start');
  // Another host heartbeating under a copied deviceId also blocks the offer.
  expect(
    findStaleLocalDaemon({
      ...base,
      pidInfo: deadPidFile,
      devices: [{ ...staleLocal, hostname: 'B', lastSeenAt: NOW - 5_000 }],
    }),
  ).toBeNull();
  // A record from an earlier run (different PID) must not lend its last-seen time.
  expect(
    findStaleLocalDaemon({ ...base, pidInfo: { ...deadPidFile, pid: 500 }, devices: [staleLocal] }),
  ).toEqual({ pid: 500, lastSeenAt: null });
  const pidFileOnly = findStaleLocalDaemon({ ...base, pidInfo: deadPidFile, devices: [] });
  expect(pidFileOnly).toEqual({ pid: 2238340, lastSeenAt: null });
  expect(pidFileOnly && staleDaemonSummary(pidFileOnly, NOW)).toBe(
    'PID 2238340, no longer running',
  );
});

test('points at daemons alive elsewhere when the local daemon is not running', () => {
  const devices: DeviceInfo[] = [
    {
      deviceId: 'windows-device',
      hostname: 'yeet',
      ipAddress: null,
      pid: 30788,
      startedAtMs: NOW - 90_000,
      lastSeenAt: NOW - 5_000,
      launcher: 'desktop',
      platform: 'win32',
    },
    {
      deviceId: 'old-device',
      hostname: 'oldbox',
      ipAddress: null,
      pid: null,
      startedAtMs: null,
      lastSeenAt: NOW - 10_000_000,
    },
  ];

  const output = renderStatus({
    config: config(),
    configPath: '/tmp/agendex/config.json',
    pidInfo: null,
    running: false,
    cliVersion: '2.0.0',
    devices,
    localHostname: 'yeet',
    now: NOW,
    color: false,
  });

  expect(output).toContain('! not running  alive elsewhere: yeet (Windows desktop app)');
  expect(output).not.toContain('alive elsewhere: yeet (Windows desktop app), oldbox');
  expect(output).toMatch(/This machine:\n {4}not registered/);
  expect(output).toContain('yeet (Windows desktop app) (same host)');
  expect(output).toContain('agendex start');
});

test('treats blank hostnames as unknown machines instead of counting them twice', () => {
  const devices: DeviceInfo[] = [
    {
      deviceId: 'blank-device',
      hostname: '  ',
      ipAddress: null,
      pid: 9,
      startedAtMs: NOW - 90_000,
      lastSeenAt: NOW - 5_000,
    },
    {
      deviceId: 'empty-device',
      hostname: '',
      ipAddress: null,
      pid: 10,
      startedAtMs: NOW - 90_000,
      lastSeenAt: NOW - 5_000,
    },
  ];

  const output = renderStatus({
    config: config(),
    configPath: '/tmp/agendex/config.json',
    pidInfo: null,
    running: false,
    cliVersion: '2.0.0',
    devices,
    localHostname: '',
    now: NOW,
    color: false,
  });

  expect(output).toContain('✓ 2 daemons on 2 machines');
  expect(output).toContain('✓ alive     unknown host\n');
  expect(output).not.toContain('(same host)');
});

test('renders the last plan download when the CLI download command was used', () => {
  const output = renderStatus({
    config: config({
      lastPlanDownload: {
        at: NOW - 3_900_000,
        title: 'Add auth\u001b[31m',
        agent: 'claude-code',
        format: 'md',
        destination: '/plans/Add auth.md',
      },
    }),
    configPath: '/tmp/agendex/config.json',
    pidInfo: null,
    running: false,
    cliVersion: '2.0.0',
    devices: [],
    now: NOW,
    color: false,
  });

  expect(output).toContain('✓ used 1h 5m ago');
  expect(output).toContain('"Add auth" (claude-code) → /plans/Add auth.md');
  expect(output).not.toContain('\u001b[31m');
  expect(output).not.toContain('agendex download <query>');
});

test('renders stdout plan downloads without a file destination', () => {
  const output = renderStatus({
    config: config({
      lastPlanDownload: {
        at: NOW - 15_000,
        title: 'Deploy',
        agent: 'codex',
        format: 'html',
        destination: null,
      },
    }),
    configPath: '/tmp/agendex/config.json',
    pidInfo: null,
    running: false,
    cliVersion: '2.0.0',
    devices: [],
    now: NOW,
    color: false,
  });

  expect(output).toContain('✓ used 15s ago');
  expect(output).toContain('"Deploy" (codex) → stdout');
});

test('renders desktop spawn origin for Electron-launched daemons', () => {
  const output = renderStatus({
    config: config(),
    configPath: '/tmp/agendex/config.json',
    pidInfo: {
      pid: 456,
      startedAtMs: NOW - 30_000,
      hostname: 'workstation',
      launcher: 'desktop',
      parentPid: 100,
    },
    running: true,
    cliVersion: '2.0.0',
    devices: [],
    now: NOW,
    color: false,
  });

  expect(output).toContain('✓ running');
  expect(output).toContain('PID 456 • up 30s • host workstation • via desktop app');
});

test('lists a Windows desktop daemon beside a running WSL CLI daemon', () => {
  const output = renderStatus({
    config: config(),
    configPath: '/tmp/agendex/config.json',
    pidInfo: {
      pid: 64913,
      startedAtMs: NOW - 180_000,
      hostname: 'yeet',
      launcher: 'cli',
      workerPid: 64925,
    },
    running: true,
    desktopPidInfo: {
      pid: 30788,
      startedAtMs: NOW - 109_800_000,
      hostname: 'yeet',
      launcher: 'desktop',
      parentPid: 15348,
    },
    cliVersion: '2.0.0',
    devices: [],
    now: NOW,
    color: false,
  });

  const lines = output.split('\n');
  const daemonLine = lines.find((line) => line.trimStart().startsWith('Daemon '));
  const desktopLine = lines.find((line) => line.trimStart().startsWith('Desktop daemon'));
  expect(daemonLine).toContain('✓ running  PID 64913 • up 3m 0s • host yeet • via CLI');
  expect(desktopLine).toContain('✓ running  PID 30788 • up 1d 6h • host yeet • via desktop app');
  expect(lines.indexOf(desktopLine!)).toBe(lines.indexOf(daemonLine!) + 1);
  expect(output).not.toContain('agendex start');
});

test('omits the desktop daemon row when none is detected', () => {
  const output = renderStatus({
    config: config(),
    configPath: '/tmp/agendex/config.json',
    pidInfo: { pid: 1, startedAtMs: NOW - 1_000, hostname: 'yeet', launcher: 'cli' },
    running: true,
    desktopPidInfo: null,
    cliVersion: '2.0.0',
    devices: [],
    now: NOW,
    color: false,
  });

  expect(output).not.toContain('Desktop daemon');
});

test('renders detected CLI and desktop origins despite macOS boot timestamp drift', () => {
  for (const launcher of ['cli', 'desktop'] as const) {
    const pidInfo = {
      pid: 456,
      launcher,
      parentPid: 100,
      hostname: 'workstation',
      bootId: 'darwin:{ sec = 1788278233, usec = 971069 }',
    };
    for (const validBoot of [true, false]) {
      const running = isDaemonPidInfoRunning(pidInfo, {
        currentHostname: 'workstation',
        currentBootId: validBoot
          ? 'darwin:{ sec = 1788278233, usec = 900798 }'
          : 'darwin:{ sec = 1788278000, usec = 900798 }',
        processRunning: true,
        parentProcessRunning: true,
        processCommand:
          launcher === 'cli'
            ? 'agendex start --daemon'
            : 'Agendex Helper --utility-sub-type=node.mojom.NodeService',
      });
      const output = renderStatus({
        config: config(),
        configPath: '/config.json',
        pidInfo,
        running,
        cliVersion: '5.7.1',
        devices: [],
        now: NOW,
        color: false,
      });
      const origin = launcher === 'cli' ? 'via CLI' : 'via desktop app';
      if (validBoot) {
        expect(output).toContain('✓ running');
        expect(output).toContain('PID 456');
        expect(output).toContain(origin);
      } else {
        expect(output).toContain('! not running');
        expect(output).not.toContain(origin);
      }
    }
  }
});

test('renders actionable setup guidance when config is missing', () => {
  const output = renderStatus({
    config: null,
    configPath: '/tmp/agendex/config.json',
    pidInfo: null,
    running: false,
    cliVersion: '2.0.0',
    devices: null,
    now: NOW,
    color: false,
  });

  expect(output).toContain('! not running');
  expect(output).toContain('! missing');
  expect(output).toContain('! not logged in');
  expect(output).toContain('! offline');
  expect(output).toContain('! none enabled');
  expect(output).toContain('agendex start');
  expect(output).toContain('agendex login');
  expect(output).toContain('agendex configure');
  expect(output).toContain('agendex open');
  expect(output).toContain('• never used');
  expect(output).toContain('log in, then run `agendex download <query>`');
  expect(output).not.toContain('agendex download <query>  ');
});
