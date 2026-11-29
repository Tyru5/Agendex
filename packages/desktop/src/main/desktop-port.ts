import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname } from 'node:path';

/**
 * Port the packaged app's local server prefers. Fixed, so the renderer origin
 * (`http://localhost:<port>`) and with it localStorage (folders, pins, theme,
 * sidebar prefs) survive relaunches. Below the OS ephemeral ranges (Linux
 * 32768+, macOS/Windows 49152+) so outgoing connections never hold it.
 */
export const DEFAULT_DESKTOP_PORT = 31_890;

function isValidPort(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 65_536;
}

/** The port last bound (persisted), else the default. */
export function readPreferredDesktopPort(file: string): number {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { port?: unknown };
    if (isValidPort(parsed.port)) return parsed.port;
  } catch {
    // Missing or unreadable: fall through to the default.
  }
  return DEFAULT_DESKTOP_PORT;
}

/** Remembers the bound port so a fallback port, once used, stays stable too. */
export function writePreferredDesktopPort(file: string, port: number): void {
  if (!isValidPort(port)) return;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ port })}\n`, 'utf8');
  } catch {
    // Best effort: the next launch simply uses the default again.
  }
}

/** `port` when it can be bound on `hostname` right now, else `0` (ephemeral). */
export function pickAvailablePort(port: number, hostname: string): Promise<number> {
  if (!isValidPort(port)) return Promise.resolve(0);
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(0));
    probe.listen({ port, host: hostname, exclusive: true }, () => {
      probe.close(() => resolve(port));
    });
  });
}
