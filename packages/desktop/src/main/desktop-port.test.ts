import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_DESKTOP_PORT,
  pickAvailablePort,
  readPreferredDesktopPort,
  writePreferredDesktopPort,
} from './desktop-port.ts';

let dir: string | undefined;
let held: Server | undefined;

afterEach(async () => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
  if (held) await new Promise<void>((resolve) => held?.close(() => resolve()));
  held = undefined;
});

function portFile(): string {
  dir = mkdtempSync(join(tmpdir(), 'agendex-desktop-port-'));
  return join(dir, 'nested', 'local-port.json');
}

test('preferred port defaults to a fixed port and then remembers the bound one', () => {
  const file = portFile();
  expect(readPreferredDesktopPort(file)).toBe(DEFAULT_DESKTOP_PORT);
  expect(DEFAULT_DESKTOP_PORT).toBeLessThan(32_768);

  writePreferredDesktopPort(file, 51_234);
  expect(readPreferredDesktopPort(file)).toBe(51_234);

  writePreferredDesktopPort(file, 0);
  expect(readPreferredDesktopPort(file)).toBe(51_234);
});

test('a corrupt or out-of-range port file falls back to the default', () => {
  const file = portFile();
  writePreferredDesktopPort(file, 40_000);
  for (const content of ['not json', '{"port":70000}', '{"port":"4000"}', '{}']) {
    writeFileSync(file, content);
    expect(readPreferredDesktopPort(file)).toBe(DEFAULT_DESKTOP_PORT);
  }
});

test('pickAvailablePort keeps a free port and falls back to ephemeral when taken', async () => {
  held = createServer();
  await new Promise<void>((resolve) => held?.listen(0, '127.0.0.1', resolve));
  const address = held.address();
  if (!address || typeof address === 'string') throw new Error('Expected a TCP address');

  expect(await pickAvailablePort(address.port, '127.0.0.1')).toBe(0);
  await new Promise<void>((resolve) => held?.close(() => resolve()));
  held = undefined;
  expect(await pickAvailablePort(address.port, '127.0.0.1')).toBe(address.port);
  expect(await pickAvailablePort(0, '127.0.0.1')).toBe(0);
});
