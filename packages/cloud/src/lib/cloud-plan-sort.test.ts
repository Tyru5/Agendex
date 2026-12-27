import { expect, test } from 'bun:test';
import type { Plan } from '@agendex/web';
import { sortCloudPlans } from './cloud-plan-sort.ts';

function plan(title: string, createdAt: number, updatedAt: number): Plan {
  return {
    id: title,
    title,
    agent: 'codex',
    content: '',
    filePath: '',
    format: 'md',
    metadata: {},
    createdAt: new Date(createdAt).toISOString(),
    updatedAt: new Date(updatedAt).toISOString(),
  };
}

test('Cloud dates sort newest first across extended years and preserve ties and input order', () => {
  const limit = 8_640_000_000_000_000;
  const first = plan('C', 0, 2);
  const last = plan('B', -limit, -limit);
  const tied = plan('A', 1, 2);
  const newest = plan('D', limit, limit);
  const plans = Object.freeze([first, last, tied, newest]);

  expect(sortCloudPlans(plans, 'updatedAt')).toEqual([newest, first, tied, last]);
  expect(sortCloudPlans(plans, 'createdAt')).toEqual([newest, tied, first, last]);
});

test('A pending collection uses updated order, while title order remains alphabetical', () => {
  const a = plan('Alpha', 1, 2);
  const b = plan('Beta', 0, 3);
  const c = plan('Charlie', 2, 2);
  const plans = [c, a, b];

  expect(sortCloudPlans(plans, 'collection')).toEqual([b, c, a]);
  expect(sortCloudPlans(plans, 'title')).toEqual([a, b, c]);
});
