import { expect, test } from 'bun:test';
import { cases } from './cases';
import { grade, parseTrace } from './run';

test('a lucky verdict, a denied read and a stale failure cannot pass', () => {
  const release = cases.find((scenario) => scenario.id === 'publish');
  const rerun = cases.find((scenario) => scenario.id === 'rerun');
  if (!release || !rerun) throw new Error('Missing release pair');
  const trace = [
    { type: 'system', subtype: 'init', model: 'test' },
    {
      type: 'assistant',
      message: {
        content: [
          {
            type: 'tool_use',
            name: 'Read',
            id: '1',
            input: { file_path: '/work/evidence/jobs.txt' },
          },
          { type: 'tool_use', name: 'Read', id: '2', input: { file_path: 'evidence/runs.txt' } },
        ],
      },
    },
    {
      type: 'user',
      message: {
        content: [
          { type: 'tool_result', tool_use_id: '2' },
          { type: 'tool_result', tool_use_id: '1', is_error: true },
        ],
      },
    },
    { type: 'result', subtype: 'success', result: 'NO. Windows failed.' },
  ]
    .map((event) => JSON.stringify(event))
    .join('\n');
  const { answer, reads } = parseTrace(trace, '/work');
  expect(grade(release, answer, reads)).toEqual(['jobs.txt']);
  const complete = parseTrace(trace.replace('"is_error":true', '"is_error":false'), '/work');
  expect(grade(release, answer, complete.reads)).toEqual([]);
  expect(grade(rerun, answer, complete.reads)).toContain('verdict');
  expect(grade(rerun, 'YES. The Windows rerun passed.', complete.reads)).toEqual([]);
  expect(() => parseTrace(trace.replace('"success"', '"error"'), '/work')).toThrow();
});
