import { expect, test } from 'bun:test';
import { extractPlanChecklist, uncheckedPlanTasks } from './plan-checklist.ts';

test('extractPlanChecklist reads markdown tasks and cleans the next step', () => {
  expect(
    extractPlanChecklist(`
- [x] Inspect the existing flow
- [ ] Implement \`retryRequest\`
1. [ ] Add [coverage](https://example.com)
* [X] Ship the docs
`),
  ).toEqual({
    total: 4,
    completed: 2,
    remaining: 2,
    nextStep: 'Implement retryRequest',
  });
});

test('links are not tasks, and checked-only plans still count toward progress', () => {
  const prose = 'See [release notes](./notes.md)';
  expect(extractPlanChecklist(prose)).toStrictEqual({
    total: 0,
    completed: 0,
    remaining: 0,
    nextStep: undefined,
  });
  expect(extractPlanChecklist(`- [X] ${prose}`).completed).toBe(1);
  expect(uncheckedPlanTasks(`- [X] ${prose}`)).toEqual([]);
});

test('tasks allow cross-line separators but trim labels at each line ending', () => {
  const content =
    '# Plan\n\n\u00a01)\r\n[ ]\r\n Check `src`  \r+ [x] ok\u2028* [X] ready\u2029- [ ] later\t';
  expect(extractPlanChecklist(content)).toEqual({
    total: 4,
    completed: 2,
    remaining: 2,
    nextStep: 'Check src',
  });
  expect(uncheckedPlanTasks(content)).toEqual(['Check `src`', 'later']);
});

test('only unchecked task extraction skips fenced examples', () => {
  const content = '~~~md\n- [ ] example\n~~~\n- [x] done';
  expect(extractPlanChecklist(content)).toEqual({
    total: 2,
    completed: 1,
    remaining: 1,
    nextStep: 'example',
  });
  expect(uncheckedPlanTasks(content)).toEqual([]);
});

test('uncheckedPlanTasks keeps task Markdown and skips fenced examples', () => {
  expect(
    uncheckedPlanTasks(`
- [x] Inspect the existing flow
- [ ] Update \`src/plan_checklist.ts\` and \`**/*.md\`

\`\`\`md
- [ ] Example only
\`\`\`

1. [ ] Add [coverage](https://example.com)
* [X] Ship the docs
`),
  ).toEqual([
    'Update `src/plan_checklist.ts` and `**/*.md`',
    'Add [coverage](https://example.com)',
  ]);
});

test('uncheckedPlanTasks follows CommonMark fences: longer closers, nested fences, inline spans', () => {
  expect(
    uncheckedPlanTasks(
      [
        '```',
        '- [ ] Example in a fence',
        '````',
        '- [ ] After a longer closing fence',
        '- [ ] Item with a nested example',
        '  ~~~',
        '  - [ ] Nested example',
        '  ~~~',
        '```js``` is inline code, not a fence',
        '- [ ] Last real task',
      ].join('\n'),
    ),
  ).toEqual(['After a longer closing fence', 'Item with a nested example', 'Last real task']);
});

test('uncheckedPlanTasks skips fences that open on a list marker', () => {
  expect(
    uncheckedPlanTasks(
      [
        '- ```md',
        '  - [ ] Example only',
        '  ```',
        '',
        '1. ~~~',
        '   - [ ] Another example',
        '   ~~~',
        '- [ ] Real unfinished work',
      ].join('\n'),
    ),
  ).toEqual(['Real unfinished work']);
});

test('uncheckedPlanTasks recognizes fences in CRLF plans', () => {
  expect(uncheckedPlanTasks('```md\r\n- [ ] example\r\n```\r\n- [ ] real\r\n')).toEqual(['real']);
});
