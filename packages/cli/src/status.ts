import type { AgendexConfig } from '@agendex/shared';
import { CLI_DAEMON_STALE_AFTER_MS } from '@agendex/shared/daemon-status';
import type { DeviceInfo } from './api.ts';
import { sanitizeTerminalText } from './download-prompt.ts';
import type { DaemonPidInfo } from './pid.ts';

export interface CloudDaemonStatusError {
  kind: 'auth-expired' | 'unavailable';
  message?: string;
}

export interface RenderStatusOptions {
  config: AgendexConfig | null;
  configPath: string;
  pidInfo: DaemonPidInfo | null;
  /** The PID file was written by this OS and its process is gone (not merely unrecognized). */
  pidFileDead?: boolean;
  running: boolean;
  /** Windows desktop-app daemon seen from WSL while a CLI daemon is also running. */
  desktopPidInfo?: DaemonPidInfo | null;
  cliVersion: string;
  devices?: DeviceInfo[] | null;
  cloudDaemonError?: CloudDaemonStatusError | null;
  /** OS hostname of this machine; used to flag other daemons sharing it (e.g. WSL + Windows). */
  localHostname?: string | null;
  now?: number;
  color?: boolean;
}

type StatusKind = 'success' | 'warning' | 'danger' | 'info' | 'muted';

interface StatusStyles {
  title(text: string): string;
  section(text: string): string;
  key(text: string): string;
  value(text: string): string;
  muted(text: string): string;
  status(kind: StatusKind, text: string): string;
}

const LABEL_WIDTH = 18;
const ACTION_WIDTH = 26;

const ANSI = {
  reset: '\u001b[0m',
  bold: '\u001b[1m',
  dim: '\u001b[2m',
  gray: '\u001b[90m',
  cyan: '\u001b[36m',
  green: '\u001b[32m',
  yellow: '\u001b[33m',
  red: '\u001b[31m',
  blue: '\u001b[34m',
};

function supportsColor(): boolean {
  if (process.env.NO_COLOR) return false;
  if (process.env.FORCE_COLOR && process.env.FORCE_COLOR !== '0') return true;
  return Boolean(process.stdout.isTTY);
}

function paint(enabled: boolean, code: string, text: string): string {
  return enabled ? `${code}${text}${ANSI.reset}` : text;
}

function createStyles(color: boolean): StatusStyles {
  return {
    title: (text) => paint(color, `${ANSI.bold}${ANSI.cyan}`, text),
    section: (text) => paint(color, ANSI.yellow, text),
    key: (text) => paint(color, ANSI.green, text),
    value: (text) => text,
    muted: (text) => paint(color, ANSI.gray, text),
    status(kind, text) {
      if (kind === 'success') return paint(color, ANSI.green, text);
      if (kind === 'warning') return paint(color, ANSI.yellow, text);
      if (kind === 'danger') return paint(color, ANSI.red, text);
      if (kind === 'info') return paint(color, ANSI.blue, text);
      return paint(color, ANSI.gray, text);
    },
  };
}

function badge(styles: StatusStyles, kind: Exclude<StatusKind, 'muted'>, label: string): string {
  let icon = '•';
  if (kind === 'success') icon = '✓';
  else if (kind === 'warning') icon = '!';
  else if (kind === 'danger') icon = '×';
  return styles.status(kind, `${icon} ${label}`);
}

function isPresent<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

function row(styles: StatusStyles, label: string, status: string, detail?: string): string {
  const labelCell = styles.key(label.padEnd(LABEL_WIDTH));
  const suffix = detail ? `  ${styles.muted(detail)}` : '';
  return `  ${labelCell}${status}${suffix}`;
}

function actionRow(styles: StatusStyles, command: string, description: string): string {
  return `  ${styles.key(command.padEnd(ACTION_WIDTH))}${description}`;
}

function listItem(styles: StatusStyles, value: string): string {
  return `    ${styles.muted('•')} ${value}`;
}

function summarizeList(items: string[], maxItems = 4): string {
  if (items.length === 0) return '';
  if (items.length <= maxItems) return items.join(', ');
  const visible = items.slice(0, maxItems).join(', ');
  return `${visible} +${items.length - maxItems} more`;
}

export function formatDuration(ms: number): string {
  const safeMs = Number.isFinite(ms) ? Math.max(0, Math.floor(ms)) : 0;
  const seconds = Math.floor(safeMs / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes < 60) return `${minutes}m ${remainingSeconds}s`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours < 24) return `${hours}h ${remainingMinutes}m`;
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return `${days}d ${remainingHours}h`;
}

function formatLauncherOrigin(launcher: DaemonPidInfo['launcher']): string | null {
  if (launcher === 'desktop') return 'via desktop app';
  if (launcher === 'cli') return 'via CLI';
  return null;
}

type StaleDetectionOptions = Pick<
  RenderStatusOptions,
  'config' | 'pidInfo' | 'pidFileDead' | 'running' | 'devices' | 'localHostname' | 'now'
>;

/** Both hostnames known and different: a shared home dir can hold another host's PID file or deviceId. */
function isOtherHost(
  hostname: string | null | undefined,
  localHostname: string | null | undefined,
) {
  const host = hostKey(hostname)?.toLowerCase();
  const local = hostKey(localHostname)?.toLowerCase();
  return Boolean(host && local && host !== local);
}

/**
 * A live record for this deviceId (on any host sharing it) although the local check found no
 * daemon: starting one would run a second daemon under the same deviceId. The dead run's own
 * last heartbeat (same PID on this host, PID file proven dead) does not count.
 */
function heartbeatingDevice(options: StaleDetectionOptions, now: number): DeviceInfo | undefined {
  const deadPid = options.pidFileDead ? options.pidInfo?.pid : undefined;
  return (options.devices ?? []).find(
    (device) =>
      isLocalDevice(device, options.config?.deviceId) &&
      isDeviceAlive(device, now) &&
      !(
        deadPid !== undefined &&
        device.pid === deadPid &&
        !isOtherHost(device.hostname, options.localHostname)
      ),
  );
}

export interface StaleLocalDaemon {
  pid: number | null;
  lastSeenAt: number | null;
}

/**
 * A daemon this machine ran that died without cleaning up (crash, reboot, WSL shutdown):
 * its PID file or its cloud record is left behind. Restarting reuses `config.deviceId`,
 * so the new daemon's heartbeat revives the same cloud record.
 */
export function findStaleLocalDaemon(options: StaleDetectionOptions): StaleLocalDaemon | null {
  if (options.running) return null;
  const now = options.now ?? Date.now();
  const onThisHost = (hostname: string | null | undefined) =>
    !isOtherHost(hostname, options.localHostname);
  if (heartbeatingDevice(options, now)) return null;
  const deviceRecords = (options.devices ?? []).filter((device) =>
    isLocalDevice(device, options.config?.deviceId),
  );
  const pidFile = options.pidInfo && onThisHost(options.pidInfo.hostname) ? options.pidInfo : null;
  // Its process may still be our daemon (unrecognized, or in another OS's PID space): never
  // offer to replace it.
  if (pidFile && !options.pidFileDead) return null;
  const cloudRecord = deviceRecords
    .filter((device) => onThisHost(device.hostname))
    .sort((a, b) => (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0))[0];
  if (!pidFile && !cloudRecord) return null;
  // Only pair the record's last heartbeat with the PID file when both describe the same run.
  const sameRun = !pidFile || !cloudRecord || cloudRecord.pid === pidFile.pid;
  return {
    pid: pidFile?.pid ?? cloudRecord?.pid ?? null,
    lastSeenAt: sameRun ? (cloudRecord?.lastSeenAt ?? null) : null,
  };
}

/** `PID 123, last seen 1h 44m ago`. */
export function staleDaemonSummary(stale: StaleLocalDaemon, now = Date.now()): string {
  const pid = isPresent(stale.pid) ? `PID ${stale.pid}` : 'PID unknown';
  const seen = isPresent(stale.lastSeenAt)
    ? `last seen ${formatDuration(now - stale.lastSeenAt)} ago`
    : 'no longer running';
  return `${pid}, ${seen}`;
}

function localDaemonDetail(options: RenderStatusOptions, now: number): string {
  if (!options.running) {
    const stale = findStaleLocalDaemon({ ...options, now });
    if (stale) return `found stale daemon (${staleDaemonSummary(stale, now)})`;
    const live = heartbeatingDevice(options, now);
    if (live) {
      return isOtherHost(live.hostname, options.localHostname)
        ? `device ID is heartbeating from ${deviceHostname(live)} (shared or copied config?)`
        : 'this device is still heartbeating, so a daemon may be running untracked';
    }
    const elsewhere = otherDevices(options.devices ?? [], options.config?.deviceId).filter(
      (device) => isDeviceAlive(device, now),
    );
    if (elsewhere.length === 0) return 'run `agendex start` to begin background sync';
    return `alive elsewhere: ${summarizeList(elsewhere.map(deviceSummary), 3)}`;
  }

  return pidInfoDetail(options.pidInfo, now);
}

function pidInfoDetail(pidInfo: DaemonPidInfo | null | undefined, now: number): string {
  const parts: string[] = [];
  if (isPresent(pidInfo?.pid)) parts.push(`PID ${pidInfo.pid}`);
  if (isPresent(pidInfo?.startedAtMs)) {
    parts.push(`up ${formatDuration(now - pidInfo.startedAtMs)}`);
  } else {
    parts.push('uptime unknown');
  }
  if (pidInfo?.hostname) parts.push(`host ${pidInfo.hostname}`);
  else parts.push('host unknown');
  const origin = formatLauncherOrigin(pidInfo?.launcher);
  if (origin) parts.push(origin);
  return parts.join(' • ');
}

function planDownloadRow(styles: StatusStyles, options: RenderStatusOptions, now: number): string {
  const last = options.config?.lastPlanDownload;
  const cloudReady = Boolean(options.config?.cloudToken && options.config.convexUrl);
  if (!last) {
    return row(
      styles,
      'Plan download',
      badge(styles, 'info', 'never used'),
      cloudReady
        ? 'run `agendex download <query>` to save a cloud plan locally'
        : 'log in, then run `agendex download <query>`',
    );
  }
  const ago = formatDuration(Math.max(0, now - last.at));
  const target = last.destination ? sanitizeTerminalText(last.destination) : 'stdout';
  return row(
    styles,
    'Plan download',
    badge(styles, 'success', `used ${ago} ago`),
    `"${sanitizeTerminalText(last.title)}" (${sanitizeTerminalText(last.agent)}) → ${target}`,
  );
}

function isDeviceAlive(device: DeviceInfo, now: number): boolean {
  if (!isPresent(device.lastSeenAt)) return false;
  return now - device.lastSeenAt < CLI_DAEMON_STALE_AFTER_MS;
}

const PLATFORM_LABELS: Record<string, string> = {
  darwin: 'macOS',
  win32: 'Windows',
  linux: 'Linux',
  wsl: 'WSL',
  freebsd: 'FreeBSD',
};

function platformLabel(platform: string | null | undefined): string | null {
  if (!platform) return null;
  return PLATFORM_LABELS[platform] ?? sanitizeTerminalText(platform);
}

function launcherLabel(launcher: DeviceInfo['launcher']): string | null {
  if (launcher === 'desktop') return 'desktop app';
  if (launcher === 'cli') return 'CLI';
  return null;
}

/** Blank hostnames are treated as unknown so they never match or count as a machine. */
function hostKey(hostname: string | null | undefined): string | null {
  return hostname?.trim() || null;
}

function deviceHostname(device: DeviceInfo): string {
  const hostname = hostKey(device.hostname);
  return hostname ? sanitizeTerminalText(hostname) : 'unknown host';
}

/** `host (Platform launcher)`, e.g. `yeet (Windows desktop app)`. */
function deviceSummary(device: DeviceInfo): string {
  const runtime = [platformLabel(device.platform), launcherLabel(device.launcher)]
    .filter(isPresent)
    .join(' ');
  return runtime ? `${deviceHostname(device)} (${runtime})` : deviceHostname(device);
}

function isLocalDevice(device: DeviceInfo, localDeviceId: string | undefined): boolean {
  return localDeviceId !== undefined && device.deviceId === localDeviceId;
}

function otherDevices(devices: DeviceInfo[], localDeviceId: string | undefined): DeviceInfo[] {
  return devices.filter((device) => !isLocalDevice(device, localDeviceId));
}

function countMachines(devices: DeviceInfo[]): number {
  const hosts = devices.map((device) => hostKey(device.hostname));
  return new Set(hosts.filter(isPresent)).size + hosts.filter((host) => host === null).length;
}

function sortDevices(devices: DeviceInfo[], now: number) {
  return [...devices].sort((a, b) => {
    const aliveDiff = Number(isDeviceAlive(b, now)) - Number(isDeviceAlive(a, now));
    if (aliveDiff !== 0) return aliveDiff;

    const hostDiff = (hostKey(a.hostname) ?? '').localeCompare(hostKey(b.hostname) ?? '');
    if (hostDiff !== 0) return hostDiff;

    return (b.lastSeenAt ?? 0) - (a.lastSeenAt ?? 0);
  });
}

interface DeviceLineOptions {
  styles: StatusStyles;
  device: DeviceInfo;
  localHostname: string | null;
  now: number;
}

function deviceLines({ styles, device, localHostname, now }: DeviceLineOptions): string[] {
  const alive = isDeviceAlive(device, now);
  const statusText = alive ? '✓ alive' : '! stale';
  const statusCell = styles.status(alive ? 'success' : 'warning', statusText.padEnd(12));
  const sameHost = localHostname !== null && hostKey(device.hostname) === localHostname;
  const hostMarker = sameHost ? ' (same host)' : '';
  const pid = isPresent(device.pid) ? `PID ${device.pid}` : 'PID unknown';
  const uptime = isPresent(device.startedAtMs)
    ? `up ${formatDuration(now - device.startedAtMs)}`
    : 'uptime unknown';
  const seen = isPresent(device.lastSeenAt)
    ? `seen ${formatDuration(now - device.lastSeenAt)} ago`
    : 'last seen unknown';
  const ip = device.ipAddress ? sanitizeTerminalText(device.ipAddress) : 'IP unknown';

  return [
    `    ${statusCell}${styles.value(deviceSummary(device))}${styles.muted(hostMarker)}`,
    `                ${styles.muted([pid, uptime, seen, ip].join(' • '))}`,
  ];
}

interface CloudDaemonLinesOptions {
  lines: string[];
  styles: StatusStyles;
  options: RenderStatusOptions;
  cloudReady: boolean;
  now: number;
}

function addCloudDaemonLines({ lines, styles, options, cloudReady, now }: CloudDaemonLinesOptions) {
  if (!cloudReady) {
    lines.push(
      row(styles, 'Daemon registry', badge(styles, 'warning', 'offline'), 'login required'),
    );
    return;
  }

  if (options.cloudDaemonError?.kind === 'auth-expired') {
    lines.push(
      row(
        styles,
        'Daemon registry',
        badge(styles, 'danger', 'token expired'),
        'run `agendex login`',
      ),
    );
    return;
  }

  if (options.cloudDaemonError?.kind === 'unavailable') {
    lines.push(
      row(
        styles,
        'Daemon registry',
        badge(styles, 'warning', 'unavailable'),
        options.cloudDaemonError.message ?? 'will retry on the next status check',
      ),
    );
    return;
  }

  const devices = options.devices ?? [];
  if (devices.length === 0) {
    lines.push(
      row(styles, 'Daemon registry', badge(styles, 'info', 'empty'), 'no cloud daemons reported'),
    );
    return;
  }

  const aliveCount = devices.filter((device) => isDeviceAlive(device, now)).length;
  const staleCount = devices.length - aliveCount;
  const machineCount = countMachines(devices);
  lines.push(
    row(
      styles,
      'Daemon registry',
      badge(
        styles,
        'success',
        `${devices.length} daemon${devices.length === 1 ? '' : 's'} on ${machineCount} machine${machineCount === 1 ? '' : 's'}`,
      ),
      `${aliveCount} alive • ${staleCount} stale`,
    ),
  );

  const localDeviceId = options.config?.deviceId;
  const local = devices.filter((device) => isLocalDevice(device, localDeviceId));
  const others = otherDevices(devices, localDeviceId);
  const localHostname =
    hostKey(local[0]?.hostname) ??
    hostKey(options.localHostname) ??
    hostKey(options.pidInfo?.hostname);

  lines.push(`  ${styles.muted('This machine:')}`);
  if (local.length === 0) {
    lines.push(`    ${styles.muted('not registered — no heartbeat from this device yet')}`);
  }
  for (const device of sortDevices(local, now)) {
    lines.push(...deviceLines({ styles, device, localHostname: null, now }));
  }

  lines.push(`  ${styles.muted('Other daemons:')}`);
  if (others.length === 0) {
    lines.push(`    ${styles.muted('none')}`);
  }
  for (const device of sortDevices(others, now)) {
    lines.push(...deviceLines({ styles, device, localHostname, now }));
  }
}

function nextActions(
  options: RenderStatusOptions,
  now: number,
): { command: string; description: string }[] {
  const config = options.config;
  const cloudReady = Boolean(config?.cloudToken && config.convexUrl);
  const adapters = config?.enabledAdapters ?? [];
  const devices = options.devices ?? [];
  const hasStaleDevices = devices.some((device) => !isDeviceAlive(device, now));
  const authExpired = options.cloudDaemonError?.kind === 'auth-expired';

  const actions: { command: string; description: string }[] = [];
  if (!options.running && !heartbeatingDevice(options, now)) {
    actions.push({
      command: 'agendex start',
      description: findStaleLocalDaemon({ ...options, now })
        ? 'Reconnect the stale daemon on this machine'
        : 'Start the background sync daemon',
    });
  }
  if (!cloudReady || authExpired) {
    actions.push({ command: 'agendex login', description: 'Connect or refresh cloud sync' });
  }
  if (adapters.length === 0) {
    actions.push({
      command: 'agendex configure',
      description: 'Choose which agent plan sources to index',
    });
  }
  if (hasStaleDevices) {
    actions.push({
      command: 'agendex cleanup --stale',
      description: 'Remove stale cloud daemon records',
    });
  }
  if (cloudReady) {
    actions.push({
      command: 'agendex sync',
      description: 'Run a one-shot scan and cloud sync now',
    });
  }
  if (cloudReady && !config?.lastPlanDownload) {
    actions.push({
      command: 'agendex download <query>',
      description: 'Save a cloud plan to disk as md or html',
    });
  }
  actions.push({
    command: 'agendex open',
    description: 'Open the Agendex cloud web app (after login)',
  });

  const seen = new Set<string>();
  return actions.filter((action) => {
    if (seen.has(action.command)) return false;
    seen.add(action.command);
    return true;
  });
}

export function renderStatus(options: RenderStatusOptions): string {
  const styles = createStyles(options.color ?? supportsColor());
  const now = options.now ?? Date.now();
  const config = options.config;
  const adapters = config?.enabledAdapters ?? [];
  const customDirs = config?.customPlanDirs ?? [];
  const cloudReady = Boolean(config?.cloudToken && config.convexUrl);
  const lines: string[] = [];

  lines.push(styles.title('Agendex status'));
  lines.push(styles.muted(`Config: ${options.configPath}`));
  lines.push('');

  lines.push(styles.section('Local:'));
  lines.push(
    row(
      styles,
      'Daemon',
      options.running
        ? badge(styles, 'success', 'running')
        : badge(styles, 'warning', 'not running'),
      localDaemonDetail(options, now),
    ),
  );
  if (options.desktopPidInfo) {
    lines.push(
      row(
        styles,
        'Desktop daemon',
        badge(styles, 'success', 'running'),
        pidInfoDetail(options.desktopPidInfo, now),
      ),
    );
  }
  lines.push(
    row(
      styles,
      'Config file',
      config ? badge(styles, 'success', 'found') : badge(styles, 'warning', 'missing'),
      config ? `v${config.configVersion}` : 'created on first start/configure',
    ),
  );
  lines.push(
    row(
      styles,
      'Local API token',
      config?.token ? badge(styles, 'success', 'set') : badge(styles, 'warning', 'missing'),
      config?.token ? 'ready for local API auth' : 'generated when the local app starts',
    ),
  );
  lines.push(row(styles, 'CLI version', styles.value(`v${options.cliVersion}`)));
  lines.push('');

  lines.push(styles.section('Cloud:'));
  lines.push(
    row(
      styles,
      'Account',
      cloudReady
        ? badge(styles, 'success', 'logged in')
        : badge(styles, 'warning', 'not logged in'),
      config?.convexUrl ?? 'run `agendex login` to enable cloud sync',
    ),
  );
  if (config?.siteUrl) {
    lines.push(row(styles, 'Web app', styles.value(config.siteUrl)));
  }
  lines.push(
    row(
      styles,
      'Device ID',
      config?.deviceId
        ? badge(styles, 'success', 'registered')
        : badge(styles, 'warning', 'missing'),
      config?.deviceId ?? 'created on the next daemon heartbeat',
    ),
  );
  addCloudDaemonLines({ lines, styles, options, cloudReady, now });
  lines.push(planDownloadRow(styles, options, now));
  lines.push('');

  lines.push(styles.section('Plan sources:'));
  lines.push(
    row(
      styles,
      'Adapters',
      adapters.length > 0
        ? badge(styles, 'success', `${adapters.length} enabled`)
        : badge(styles, 'warning', 'none enabled'),
      adapters.length > 0 ? summarizeList(adapters) : 'run `agendex configure`',
    ),
  );
  lines.push(
    row(
      styles,
      'Custom dirs',
      customDirs.length > 0
        ? badge(styles, 'info', `${customDirs.length} configured`)
        : badge(styles, 'info', 'none'),
      customDirs.length > 0 ? 'additional scan roots' : 'using built-in agent directories',
    ),
  );
  for (const dir of customDirs) lines.push(listItem(styles, dir));
  lines.push('');

  lines.push(styles.section('Next steps:'));
  for (const action of nextActions(options, now)) {
    lines.push(actionRow(styles, action.command, action.description));
  }

  return lines.join('\n');
}
