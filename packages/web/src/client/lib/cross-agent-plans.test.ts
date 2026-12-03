import { describe, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import type { PlanReceipt } from '@agendex/shared/receipts';
import type { Plan } from './api.ts';
import {
  buildHandoffCommand,
  copyHandoffCommand,
  createHandoffContext,
  crossAgentCandidateSignature,
  crossAgentCandidates,
  hydrateCrossAgentCandidates,
  loadCrossAgentLinkReferences,
  planLinkWorkReferences,
  sameLinkReferences,
  suggestCrossAgentPlans,
  quotePosix,
} from './cross-agent-plans.ts';
const text =
  'Implement credential rotation with encrypted storage and transactional revocation. Preserve refresh tokens during concurrent authentication requests and validate expiry handling.';
function plan(id: string, extra: Partial<Plan> = {}): Plan {
  return {
    id,
    agent: 'claude',
    title: id,
    content: text,
    filePath: '/plans/a.md',
    format: 'md',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    workspace: '/repo',
    metadata: {},
    ...extra,
  };
}
describe('cross-agent suggestions', () => {
  test('matches substantial content from a different agent with explainable evidence', () => {
    const current = plan('current');
    const match = plan('match', { agent: 'codex' });
    expect(suggestCrossAgentPlans(current, [match])[0]?.evidence.join()).toContain(
      'Content overlap',
    );
  });
  test('workspace, date, title and generic task language alone are insufficient', () => {
    const current = plan('a', {
      content: 'Add a test and update the plan. Verify acceptance criteria.',
      title: 'same',
    });
    expect(
      suggestCrossAgentPlans(current, [
        plan('b', {
          agent: 'codex',
          title: 'same',
          content: 'Implement new steps and run tests. Verify changes.',
        }),
      ]),
    ).toEqual([]);
  });
  test('shared files require content support and work references are typed', () => {
    const current = plan('a', {
      content: 'Rotate credentials in `src/auth.ts` and `src/token.ts` safely.',
      metadata: { issueUrl: 'https://github.com/example/repo/issues/1' },
    });
    const different = plan('b', {
      agent: 'codex',
      content: 'Unrelated implementation details',
      metadata: { issueUrl: 'https://github.com/example/repo/issues/1' },
    });
    expect(suggestCrossAgentPlans(current, [different])[0]?.evidence[0]).toContain(
      'Shared work reference',
    );
    expect(
      suggestCrossAgentPlans({ ...current, metadata: { issueUrl: { id: 1 } } }, [
        { ...different, metadata: { issueUrl: { id: 1 } } },
      ]),
    ).toEqual([]);
  });
  test('excludes same agent, duplicates, other workspaces, owners, missing workspace and content', () => {
    const current = plan('a', { ownerId: 'owner' });
    const good = plan('b', { agent: 'codex', ownerId: 'owner' });
    const candidates = [
      good,
      good,
      plan('a', { agent: 'codex', ownerId: 'owner' }),
      plan('c', { ownerId: 'owner' }),
      plan('d', { agent: 'codex', workspace: '/other', ownerId: 'owner' }),
      plan('e', { agent: 'codex', ownerId: 'another' }),
    ];
    expect(crossAgentCandidates(current, candidates).map((p) => p.id)).toEqual(['b']);
    expect(suggestCrossAgentPlans({ ...current, workspace: undefined }, candidates)).toEqual([]);
    expect(suggestCrossAgentPlans(current, [{ ...good, content: '' }])).toEqual([]);
  });
  test('bounds cloud candidate hydration to twenty recent distinct plans', () => {
    const candidates = Array.from({ length: 100 }, (_, i) =>
      plan(String(i), { agent: 'codex', updatedAt: String(i).padStart(3, '0') }),
    );
    expect(crossAgentCandidates(plan('current'), candidates)).toHaveLength(20);
    expect(crossAgentCandidates(plan('current'), candidates)[0]?.id).toBe('99');
  });
  test('linked pull requests stored outside metadata count as shared work', async () => {
    const pr = 'pullRequestUrl:https://github.com/example/repo/pull/7';
    const current = plan('a', { content: 'Rotate credentials safely.' });
    const linked = plan('b', { agent: 'codex', content: 'Unrelated implementation details' });
    const viaMetadata = plan('c', {
      agent: 'codex',
      content: 'Other unrelated work',
      metadata: { pullRequestUrl: 'https://github.com/example/repo/pull/7' },
    });
    expect(suggestCrossAgentPlans(current, [linked, viaMetadata])).toEqual([]);
    const links = await loadCrossAgentLinkReferences([current, linked, viaMetadata], async (p) => {
      if (p.id === 'c') throw new Error('no access');
      return [pr];
    });
    expect(links?.get('c')).toEqual([]);
    const suggestions = suggestCrossAgentPlans(current, [linked, viaMetadata], links ?? undefined);
    expect(suggestions.map((s) => s.plan.id)).toEqual(['b', 'c']);
    expect(suggestions[0]?.evidence[0]).toBe(`Shared work reference: ${pr}`);
  });
  test('only forge-URL git links become work references', () => {
    expect(
      planLinkWorkReferences([
        { type: 'pr', value: '#7' },
        { type: 'pr', value: '#7', url: 'https://github.com/a/b/pull/7' },
        { type: 'commit', value: 'abc1234' },
        { type: 'commit', value: 'abc1234', url: 'https://github.com/a/b/commit/abc1234' },
        { type: 'branch', value: 'main', url: 'https://github.com/a/b/tree/main' },
      ]),
    ).toEqual([
      'pullRequestUrl:https://github.com/a/b/pull/7',
      'commitUrl:https://github.com/a/b/commit/abc1234',
    ]);
    expect(sameLinkReferences(['b', 'a'], ['a', 'b', 'a'])).toBe(true);
    expect(sameLinkReferences(['a'], [])).toBe(false);
    expect(sameLinkReferences(undefined, [])).toBe(true);
  });
  test('stale link loading is discarded', async () => {
    let current = true;
    const result = await loadCrossAgentLinkReferences(
      [plan('a'), plan('b')],
      async () => {
        current = false;
        return [];
      },
      () => current,
    );
    expect(result).toBeNull();
  });
  test('candidate signature changes when a candidate is edited or removed', () => {
    const current = plan('a');
    const other = plan('b', { agent: 'codex' });
    const base = crossAgentCandidateSignature(current, [current, other]);
    expect(crossAgentCandidateSignature(current, [current, { ...other }])).toBe(base);
    expect(
      crossAgentCandidateSignature(current, [current, { ...other, updatedAt: '2026-02-01' }]),
    ).not.toBe(base);
    expect(crossAgentCandidateSignature(current, [current])).not.toBe(base);
  });
});
describe('reviewable handoff', () => {
  test('round trips shell metacharacters without executing them', () => {
    const root = mkdtempSync(join(tmpdir(), 'agendex-handoff-'));
    const workspace = join(root, "repo ' $(touch BAD) ; `echo bad`");
    mkdirSync(workspace);
    const contextPath = "/tmp/context ' $(touch BAD) ; `echo bad`.md";
    try {
      const command = buildHandoffCommand(
        plan('a', { workspace, title: '$(touch BAD)' }),
        'codex',
        contextPath,
      );
      const result = spawnSync('sh', ['-c', `codex() { printf '%s' "$1"; }; ${command}`], {
        encoding: 'utf8',
      });
      expect(result.status).toBe(0);
      expect(result.stdout).toContain(JSON.stringify(contextPath));
      expect(result.stdout).not.toContain('$(touch BAD)'.repeat(2));
      expect(command).not.toContain('--resume');
      expect(command).not.toContain('--dangerously');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  test('supports Claude positional prompt and rejects invalid targets and paths', () => {
    expect(buildHandoffCommand(plan('a'), 'claude', '/tmp/context.md')).toContain('&& claude ');
    expect(() => buildHandoffCommand(plan('a'), 'amp' as 'codex', '/tmp/a.md')).toThrow(
      'Unsupported',
    );
    expect(() =>
      buildHandoffCommand(plan('a', { workspace: 'relative' }), 'codex', '/tmp/a'),
    ).toThrow('workspace');
    expect(() => buildHandoffCommand(plan('a'), 'codex', 'relative')).toThrow('absolute path');
    for (const value of ['/tmp/a\nb', '/tmp/\x00b', '/tmp/a\rb'])
      expect(() => buildHandoffCommand(plan('a'), 'codex', value)).toThrow('control');
    expect(() => quotePosix('a\x1bb')).toThrow('control');
  });
  test('exports source content even for unsupported source agents and does not invent session state', () => {
    const source = plan('a', {
      agent: 'unsupported',
      content: 'Actual plan',
      metadata: { sessionId: { malformed: true } },
    });
    const exported = createHandoffContext(source);
    expect(exported).toContain('Actual plan');
    expect(exported).toContain('unsupported');
    expect(exported).not.toContain('malformed');
    expect(() => createHandoffContext({ ...source, content: '' })).toThrow('unavailable');
  });
  test('a receipt adds done, remaining, and changed-since sections ahead of the plan', () => {
    const source = plan('a', {
      content: '- [x] Add the store\n- [ ] Wire `retry` into the client\n- [ ] Write docs',
    });
    const receipt: PlanReceipt = {
      planId: 'a',
      status: 'stalled',
      reasons: [],
      defaultBranch: 'origin/main',
      window: { start: '2026-01-01T00:00:00.000Z', end: '2026-01-31T00:00:00.000Z' },
      files: {
        changed: ['src/store.ts'],
        untouched: ['src/client.ts'],
        missing: [],
        ambiguous: [],
        unplanned: [],
        uncommitted: [],
      },
      commits: [
        {
          sha: 'abcdef1234567890',
          subject: 'Add the store',
          authorName: 'Dev',
          committedAt: '2026-01-02T00:00:00.000Z',
          plannedFiles: ['src/store.ts'],
          unplannedFiles: [],
          onDefaultBranch: true,
          sharedWithPlanIds: [],
        },
      ],
      omittedCommitCount: 0,
      drift: {
        defaultBranchCommits: 42,
        changedFiles: ['src/client.ts'],
        removedFiles: ['src/legacy.ts'],
        commits: [],
        omittedCommitCount: 0,
      },
      computedAt: '2026-03-01T00:00:00.000Z',
    };
    const exported = createHandoffContext(source, receipt);
    const done = exported.indexOf('### Done so far');
    const todo = exported.indexOf('### Still to do');
    const since = exported.indexOf('### Since the plan was written');
    const content = exported.indexOf('## Source content');
    expect(done).toBeGreaterThan(0);
    expect(done).toBeLessThan(todo);
    expect(todo).toBeLessThan(since);
    expect(since).toBeLessThan(content);
    expect(exported).toContain('abcdef123456 Add the store');
    // Only unchecked items carry over, as written.
    expect(exported.slice(todo, since)).toContain('- Wire `retry` into the client\n- Write docs');
    expect(exported.slice(todo, since)).not.toContain('Add the store');
    // src/client.ts was changed by later work, so it is drift, not work left to do.
    expect(exported.slice(todo, since)).not.toContain('src/client.ts`\n');
    expect(exported.slice(since)).toContain('Changed by later work:\n\n- `src/client.ts`');
    expect(exported).toContain('42 commits from any work reached main.');
    // A receipt from an older local API has no drift: no section, no claims.
    expect(createHandoffContext(source, { ...receipt, drift: undefined })).not.toContain(
      '### Since the plan was written',
    );
    expect(exported).toContain('- `src/legacy.ts`');
    // The commit list is capped once and reports every omitted commit.
    const many = createHandoffContext(source, {
      ...receipt,
      commits: Array.from({ length: 20 }, (_, i) => ({
        ...(receipt.commits[0] as PlanReceipt['commits'][number]),
        sha: `sha${i}`,
      })),
      omittedCommitCount: 60,
    });
    expect(many).toContain('- …and 60 more');
    // A landed plan reports progress but hands off no leftover work or drift.
    const landed = createHandoffContext(source, { ...receipt, status: 'landed' });
    expect(landed).toContain('### Done so far');
    expect(landed).not.toContain('### Still to do');
    expect(landed).not.toContain('### Since the plan was written');
    // Later commits that matched no current file still count: no "nothing changed" claim.
    const branchOnly = createHandoffContext(source, {
      ...receipt,
      files: { ...receipt.files, missing: ['src/new.ts', 'src/legacy.ts'] },
      drift: {
        changedFiles: [],
        removedFiles: ['src/legacy.ts'],
        commits: [
          {
            sha: 'fedcba9876543210',
            subject: 'Add new on a side branch',
            authorName: 'Dev',
            committedAt: '2026-02-10T00:00:00.000Z',
            files: ['src/new.ts'],
            onDefaultBranch: false,
          },
        ],
        omittedCommitCount: 0,
      },
    });
    expect(branchOnly).toContain('- fedcba987654 Add new on a side branch (src/new.ts)');
    expect(branchOnly).not.toContain('No commits after');
    // Later commits alone, with no changed or removed file, still rule out the quiet claim.
    const commitsOnly = createHandoffContext(source, {
      ...receipt,
      drift: { changedFiles: [], removedFiles: [], commits: [], omittedCommitCount: 0 },
    });
    expect(commitsOnly).toContain(
      "No commits after this plan's window changed the files it mentions.",
    );
    const withCommit = createHandoffContext(source, {
      ...receipt,
      drift: {
        changedFiles: [],
        removedFiles: [],
        commits: [
          {
            sha: 'fedcba9876543210',
            subject: 'Add new on a side branch',
            authorName: 'Dev',
            committedAt: '2026-02-10T00:00:00.000Z',
            files: ['src/new.ts'],
            onDefaultBranch: false,
          },
        ],
        omittedCommitCount: 0,
      },
    });
    expect(withCommit).not.toContain('No commits after');
    expect(withCommit).toContain('Later commits touching paths the plan mentions:');
    // Not-yet-created files are left to do; deleted ones are reported only as drift.
    expect(branchOnly).toContain(
      'Mentioned files not found in this checkout:\n\n- `src/new.ts`\n\n',
    );
    // Unavailable receipts add nothing.
    expect(createHandoffContext(source, { ...receipt, status: 'unavailable' })).not.toContain(
      'Resume status',
    );
  });
});

test('cloud hydration only loads eligible plans, bounds concurrency, reports unavailable content', async () => {
  let active = 0;
  let maxActive = 0;
  const calls: string[] = [];
  const current = plan('a', { ownerId: 'owner' });
  const candidates = Array.from({ length: 30 }, (_, i) =>
    plan(String(i), { agent: 'codex', content: '', ownerId: 'owner' }),
  );
  candidates.push(plan('private', { agent: 'codex', content: '', ownerId: 'other' }));
  const result = await hydrateCrossAgentCandidates(current, candidates, async (candidate) => {
    calls.push(candidate.id);
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 1));
    active--;
    if (candidate.id === '0') throw new Error('Unavailable');
    if (candidate.id === '1') return null;
    return text;
  });
  expect(calls).toHaveLength(20);
  expect(calls).not.toContain('private');
  expect(maxActive).toBe(4);
  expect(result?.unavailable).toBe(2);
  expect(result?.plans).toHaveLength(18);
});
test('stale cloud hydration discards results and starts no further requests', async () => {
  let current = true;
  let calls = 0;
  const candidates = Array.from({ length: 20 }, (_, i) =>
    plan(String(i), { agent: 'codex', content: '' }),
  );
  const result = await hydrateCrossAgentCandidates(
    plan('a'),
    candidates,
    async () => {
      calls++;
      current = false;
      return text;
    },
    () => current,
  );
  expect(result).toBeNull();
  expect(calls).toBe(4);
});

test('stored aliases and missing agent identities are never cross-agent candidates or hydrated', async () => {
  for (const [sourceAgent, alias] of [
    ['codex-cli', 'codex'],
    ['commandcode', 'command-code'],
    [' CODEX-CLI ', 'codex'],
  ]) {
    const current = plan('source', { agent: sourceAgent });
    const peer = plan('peer', { agent: alias });
    expect(suggestCrossAgentPlans(current, [peer])).toEqual([]);
    let calls = 0;
    const result = await hydrateCrossAgentCandidates(
      current,
      [{ ...peer, content: '' }, plan('missing', { agent: '  ', content: '' })],
      async () => {
        calls++;
        return text;
      },
    );
    expect(calls).toBe(0);
    expect(result?.plans).toEqual([]);
  }
  expect(
    crossAgentCandidates(plan('source', { agent: '' }), [plan('peer', { agent: 'codex' })]),
  ).toEqual([]);
});

test('clipboard failure on tailnet HTTP preserves manual-copy fallback without throwing', async () => {
  expect(await copyHandoffCommand('command')).toBe(false);
  expect(
    await copyHandoffCommand('command', {
      writeText: () => {
        throw new Error('sync denial');
      },
    }),
  ).toBe(false);
  expect(
    await copyHandoffCommand('command', {
      writeText: async () => {
        throw new Error('permission denial');
      },
    }),
  ).toBe(false);
  let actual = '';
  expect(
    await copyHandoffCommand('reviewed command', {
      writeText: async (value) => {
        actual = value;
      },
    }),
  ).toBe(true);
  expect(actual).toBe('reviewed command');
});
