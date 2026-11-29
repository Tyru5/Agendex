import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildContentSecurityPolicy,
  inlineScriptHashes,
} from '../../app/src/server/http-security.ts';

const root = join(import.meta.dir, '..', '..', '..');

function directives(policy: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const part of policy.split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) map.set(name, sources);
  }
  return map;
}

function cloudPolicy(): Map<string, string[]> {
  const config = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as {
    headers: Array<{ headers: Array<{ key: string; value: string }> }>;
  };
  const header = config.headers
    .flatMap((entry) => entry.headers)
    .find((h) => h.key === 'Content-Security-Policy');
  if (!header) throw new Error('vercel.json has no CSP header');
  return directives(header.value);
}

test('every inline script in the cloud index.html is allowed by the vercel.json CSP', () => {
  const html = readFileSync(join(import.meta.dir, '..', 'index.html'), 'utf8');
  const scriptSrc = cloudPolicy().get('script-src') ?? [];
  expect(scriptSrc).not.toContain("'unsafe-inline'");
  for (const hash of inlineScriptHashes(html)) expect(scriptSrc).toContain(hash);
});

test('the pre-paint theme script is a same-origin file served from public/', () => {
  const html = readFileSync(join(import.meta.dir, '..', 'index.html'), 'utf8');
  expect(html).toContain('<script src="/theme-init.js"></script>');
  expect(existsSync(join(import.meta.dir, '..', 'public', 'theme-init.js'))).toBe(true);
});

test('cloud and local CSPs allow inline style elements (Mermaid diagram styles)', () => {
  const local = directives(buildContentSecurityPolicy([], {}));
  expect(cloudPolicy().get('style-src')).toEqual(local.get('style-src'));
  expect(local.get('style-src')).toContain("'unsafe-inline'");
  expect(local.get('script-src')).toEqual(["'self'"]);
});
