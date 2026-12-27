import { expect, test } from 'bun:test';
import { extractTechnologies } from './tech-extract.ts';

test('checklist paths and partial words do not count as aliases', () => {
  expect(extractTechnologies('- [ ] Update `src/file.tsx` and review the changes.')).toEqual([]);
});

test('Markdown boundaries and decoding can expose an alias', () => {
  for (const [markdown, canonical] of [
    ['# -__RuSt__-', 'Rust'],
    ['- [x] GitHub**Actions**', 'GitHub Actions'],
    ['`Kotlin`', 'Kotlin'],
    ['[docs](./@reduxjs/toolkit)', 'Redux'],
    ['[docs](./r&#101;act)', 'React'],
    ['C\\#', 'C#'],
    ['HTML5https://example.org', 'HTML'],
  ] as const) {
    expect(extractTechnologies(markdown).map((tech) => tech.canonical)).toEqual([canonical]);
  }
});

test('code blocks can introduce packages absent from the dictionary', () => {
  for (const markdown of [
    '```\n"unlisted": "^1.0"\n```',
    '~~~\nimport "unlisted"\n~~~',
    '-     require("unlisted")',
    '\tnpm i unlisted',
  ]) {
    expect(extractTechnologies(markdown)).toMatchObject([
      {
        canonical: 'unlisted',
        confidence: 1,
        sources: [{ type: 'fenced-code', text: 'unlisted' }],
      },
    ]);
  }
});
