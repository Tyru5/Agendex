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
