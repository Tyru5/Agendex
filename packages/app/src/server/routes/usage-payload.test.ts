import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { UsageSummary } from '@agendex/shared';
import { usage } from './usage.ts';

test('summary requests omit sync fields without stripping them from the shared scan or cache', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agendex-usage-route-'));
  const env = ['AGENDEX_HOME', 'AGENDEX_CONFIG_DIR', 'CLAUDE_CONFIG_DIR'];
  const previous = env.map((key) => process.env[key]);
  try {
    for (const key of env) process.env[key] = root;
    await mkdir(join(root, 'projects'));
    await writeFile(
      join(root, 'usage-model-rates.json'),
      JSON.stringify({ fetchedAt: Date.now(), raw: {} }),
    );
    await writeFile(
      join(root, 'projects', 'session.jsonl'),
      JSON.stringify({
        type: 'assistant',
        timestamp: new Date().toISOString(),
        message: { id: 'm1', model: 'claude-sonnet-4', usage: { input_tokens: 100 } },
      }),
    );

    async function get(path: string) {
      const response = await usage.request(path);
      expect(response.status).toBe(200);
      return (await response.json()) as UsageSummary;
    }
    const [cold, full] = await Promise.all([
      get('/usage?days=23&summary=1&refresh=1'),
      get('/usage?days=23'),
    ]);
    const { dedupeKeys, events, ...visible } = full;
    expect(dedupeKeys).toHaveLength(1);
    expect(events).toHaveLength(1);
    expect(cold).toEqual(visible);
    expect(await get('/usage?days=23&summary=1')).toEqual(visible);
    expect(await get('/usage?days=23')).toEqual(full);
  } finally {
    for (const [i, key] of env.entries()) {
      const value = previous[i];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  }
});
