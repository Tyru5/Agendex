import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..', '..', '..');

// oxfmt exits non-zero on a path that matches nothing, so a stale path breaks the release check.
test('every path in check:cli:release exists', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  const script = pkg.scripts['check:cli:release'] ?? '';
  const paths = script
    .split(/\s+/)
    .filter((token) => /^(\.|packages\/|README|docs\/|package\.json)/.test(token));
  expect(paths.length).toBeGreaterThan(0);
  for (const path of paths) expect(existsSync(join(root, path)), path).toBe(true);
});
