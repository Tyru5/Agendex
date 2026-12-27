import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const eeAppSource = readFileSync(join(import.meta.dir, 'App.tsx'), 'utf8');

test('activity brief is integrated into the dashboard', () => {
  expect(eeAppSource).toContain('<MorningBrief');
  expect(eeAppSource).toContain('agendex-brief-trigger');
});

test('cloud usage is loaded from Convex instead of the local API route', () => {
  expect(eeAppSource).toContain('api.cli.getUsage');
  expect(eeAppSource).toContain("usageSummary={mode === 'cloud' ? cloudUsage : undefined}");
  expect(eeAppSource).toContain("usageLoader={mode === 'cloud' ? loadCloudUsage : undefined}");
});
