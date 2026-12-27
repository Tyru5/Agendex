import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const convexDir = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(convexDir, 'cli.ts'), 'utf8');
const schema = readFileSync(join(convexDir, 'schema.ts'), 'utf8');
const plans = readFileSync(join(convexDir, 'plans.ts'), 'utf8');
const versions = readFileSync(join(convexDir, 'planVersions.ts'), 'utf8');
const crons = readFileSync(join(convexDir, 'crons.ts'), 'utf8');

test('download lookup bounds local ID and search reads and indexes title queries', () => {
  expect(source).toContain('.take(PLAN_DOWNLOAD_LOCAL_ID_READ_LIMIT)');
  expect(source).toContain('.take(PLAN_DOWNLOAD_SEARCH_MAX_RESULTS)');
  expect(source).toContain("withIndex('by_owner_and_titleNormalized_and_agentNormalized'");
});

test('normalized title and agent keys are indexed and maintained by every title write path', () => {
  expect(schema).toContain('titleNormalized: v.optional(v.string())');
  expect(schema).toContain('agentNormalized: v.optional(v.string())');
  expect(schema).toContain("'by_owner_and_titleNormalized_and_agentNormalized'");
  expect(source).toContain('backfillPlanDownloadLookupKeys');
  expect(crons).toContain('internal.cli.backfillPlanDownloadLookupKeys');
  expect(source).toContain("withIndex('by_titleNormalized'");
  expect(source).toContain('titleNormalized: normalizePlanLookupText(args.title)');
  expect(plans.match(/titleNormalized: normalizePlanLookupText/g)).toHaveLength(4);
  expect(versions).toContain('titleNormalized: normalizePlanLookupText(snapshot.title)');
});
