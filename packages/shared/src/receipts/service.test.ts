import { afterEach, beforeEach, describe, expect, setSystemTime, spyOn, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as gitHistory from './git-history.ts';
import { clearPathResolveCache } from '../services/path-resolve.ts';
import { getFilePlanCounts, getFilePlanHistory } from '../services/file-plan-history.ts';
import * as planService from '../services/plan-service.ts';
import type { Plan } from '../types.ts';
import { readRepoState } from './git-history.ts';
import {
  clearPlanReceiptCache,
  findPlansForFile,
  getPlanReceipt,
  getPlanReceipts,
} from './service.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let baseDir: string;
let repo: string;
let planDir: string;

function git(cwd: string, args: string[], atMs?: number): string {
  const date = atMs === undefined ? undefined : `@${Math.floor(atMs / 1000)} +0000`;
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=/dev/null',
      ...args,
    ],
    {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      env: {
        ...process.env,
        ...(date && { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }),
      },
    },
  );
}

function write(path: string, content = `${path}\n`): void {
  const absolute = join(repo, path);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
}

function commitAll(message: string, atMs: number): string {
  git(repo, ['add', '-A']);
  git(repo, ['commit', '-q', '-m', message], atMs);
  return git(repo, ['rev-parse', 'HEAD']).trim();
}

function makePlan(id: string, content: string, createdAt: number, workspace = repo): Plan {
  return {
    id,
    agent: 'claude',
    title: id,
    content,
    filePath: join(planDir, `${id}.md`),
    format: 'md',
    createdAt: new Date(createdAt),
    updatedAt: new Date(createdAt),
    workspace,
    metadata: {},
  };
}

beforeEach(() => {
  clearPlanReceiptCache();
  clearPathResolveCache();
  baseDir = realpathSync(mkdtempSync(join(tmpdir(), 'agendex-receipts-')));
  repo = join(baseDir, 'repo');
  planDir = join(baseDir, 'plans');
  mkdirSync(repo, { recursive: true });
  mkdirSync(planDir, { recursive: true });
  git(repo, ['init', '-q', '-b', 'main']);
});

afterEach(() => {
  rmSync(baseDir, { recursive: true, force: true });
});

describe('getPlanReceipt on a real repository', () => {
  test('edits made only in a merge commit land the plan', async () => {
    const start = Date.now() - DAY;
    write('src/a.ts');
    commitAll('initial', start - HOUR);
    git(repo, ['checkout', '-q', '-b', 'feature']);
    write('docs/feature.md');
    commitAll('unrelated feature', start + HOUR);
    git(repo, ['checkout', '-q', 'main']);
    git(repo, ['merge', '-q', '--no-ff', '--no-commit', 'feature']);
    write('src/a.ts', 'merge-only change\n');
    const sha = commitAll('Merge and adjust a', start + 2 * HOUR);

    const receipt = await getPlanReceipt(makePlan('p', 'Update `src/a.ts`.', start));
    expect(receipt.status).toBe('landed');
    expect(receipt.files.changed).toEqual(['src/a.ts']);
    expect(receipt.commits.map((commit) => commit.sha)).toEqual([sha]);
  });

  test('missing paths and basenames cannot claim commits in sibling packages', async () => {
    const start = Date.now() - DAY;
    write('packages/a/README.md');
    write('packages/b/src/foo.ts');
    commitAll('initial', start - HOUR);
    // Delete the sibling file, so attribution must consider its history rather than
    // finding it in the current working tree.
    unlinkSync(join(repo, 'packages/b/src/foo.ts'));
    commitAll('delete sibling foo', start + HOUR);

    for (const mention of ['src/foo.ts', 'foo.ts']) {
      const receipt = await getPlanReceipt(
        makePlan(mention, `Update \`${mention}\`.`, start, join(repo, 'packages/a')),
      );
      expect(receipt.status).toBe('planned');
      expect(receipt.commits).toEqual([]);
    }
  });

  test('missing suffix matches still find deleted files within the plan workspace', async () => {
    const start = Date.now() - DAY;
    write('packages/a/lib/src/foo.ts');
    commitAll('initial', start - HOUR);
    unlinkSync(join(repo, 'packages/a/lib/src/foo.ts'));
    commitAll('delete workspace foo', start + HOUR);
    const receipt = await getPlanReceipt(
      makePlan('p', 'Update `src/foo.ts`.', start, join(repo, 'packages/a')),
    );
    expect(receipt.status).toBe('landed');
    expect(receipt.files.changed).toEqual(['packages/a/src/foo.ts']);
  });

  test('explicit sibling references retain existing and deleted in-repository files', async () => {
    const start = Date.now() - DAY;
    write('packages/a/README.md');
    write('packages/shared/util.ts');
    write('packages/shared/removed.ts');
    write('packages/shared/untouched.ts');
    commitAll('initial', start - HOUR);
    write('packages/shared/util.ts', 'changed\n');
    unlinkSync(join(repo, 'packages/shared/removed.ts'));
    commitAll('change sibling utilities', start + HOUR);

    for (const prefix of ['../shared', join(repo, 'packages/shared')]) {
      const receipt = await getPlanReceipt(
        makePlan(
          prefix,
          `Edit \`${prefix}/util.ts\`, \`${prefix}/removed.ts\`, and \`${prefix}/untouched.ts\`.`,
          start,
          join(repo, 'packages/a'),
        ),
      );
      expect(receipt.status).toBe('landed');
      expect(receipt.files.changed).toEqual([
        'packages/shared/util.ts',
        'packages/shared/removed.ts',
      ]);
      expect(receipt.files.untouched).toEqual(['packages/shared/untouched.ts']);
      expect(receipt.files.missing).toEqual([]);
    }
  });

  test('missing parent-relative paths keep the plan directory as their base', async () => {
    const start = Date.now() - DAY;
    write('packages/a/config.ts');
    write('packages/a/plans/README.md');
    write('packages/config.ts');
    commitAll('initial', start - HOUR);
    // The intended file disappeared before the plan. Only the wrong same-named
    // file changes after it, which must not count as work on this plan.
    unlinkSync(join(repo, 'packages/a/config.ts'));
    commitAll('remove intended config', start - 1000);
    write('packages/config.ts', 'wrong file changed\n');
    commitAll('edit wrong config', start + HOUR);
    const plan = makePlan('p', 'Update `../config.ts`.', start, join(repo, 'packages/a'));
    plan.filePath = join(repo, 'packages/a/plans/p.md');
    const receipt = await getPlanReceipt(plan);
    expect(receipt.status).toBe('planned');
    expect(receipt.files.missing).toEqual(['packages/a/config.ts']);
    expect(receipt.commits).toEqual([]);

    // A later deletion of the intended file should remain attributable too.
    plan.createdAt = new Date(start - 2000);
    const earlier = await getPlanReceipt(plan);
    expect(earlier.status).toBe('landed');
    expect(earlier.files.changed).toEqual(['packages/a/config.ts']);
    expect(earlier.commits.map((c) => c.subject)).toEqual(['remove intended config']);
  });

  test('nested plans distinguish plan-relative siblings from workspace siblings', async () => {
    const start = Date.now() - DAY;
    write('packages/a/plans/README.md');
    write('packages/a/shared/util.ts');
    write('packages/shared/util.ts');
    commitAll('initial', start - HOUR);
    write('packages/shared/util.ts', 'workspace sibling\n');
    commitAll('change workspace sibling', start + HOUR);
    write('packages/a/shared/util.ts', 'plan sibling\n');
    commitAll('change plan sibling', start + 2 * HOUR);

    for (const [mention, expectedPath, subject] of [
      ['../shared/util.ts', 'packages/a/shared/util.ts', 'change plan sibling'],
      ['../../shared/util.ts', 'packages/shared/util.ts', 'change workspace sibling'],
      [
        join(repo, 'packages/shared/util.ts'),
        'packages/shared/util.ts',
        'change workspace sibling',
      ],
    ] as [string, string, string][]) {
      const plan = makePlan('p', `Update \`${mention}\`.`, start, join(repo, 'packages/a'));
      plan.filePath = join(repo, 'packages/a/plans/p.md');
      const receipt = await getPlanReceipt(plan);
      expect(receipt.status).toBe('landed');
      expect(receipt.files.changed).toEqual([expectedPath]);
      expect(receipt.commits.map((c) => c.subject)).toEqual([subject]);
    }
  });

  test('a planned commit merged into main lands the plan', async () => {
    const start = Date.now() - DAY;
    write('src/a.ts');
    write('src/b.ts');
    commitAll('initial', start - HOUR);
    git(repo, ['checkout', '-q', '-b', 'feature']);
    write('src/a.ts', 'changed\n');
    write('docs/x.md');
    const sha = commitAll('Implement a', start + HOUR);
    git(repo, ['checkout', '-q', 'main']);
    git(repo, ['merge', '-q', '--no-ff', '-m', 'Merge feature', 'feature'], start + 2 * HOUR);

    const receipt = await getPlanReceipt(makePlan('p', 'Update `src/a.ts` and `src/b.ts`.', start));
    expect(receipt).toMatchObject({
      status: 'landed',
      repoRoot: repo,
      defaultBranch: 'main',
      files: { changed: ['src/a.ts'], untouched: ['src/b.ts'], unplanned: ['docs/x.md'] },
    });
    expect(receipt.commits).toHaveLength(1);
    expect(receipt.commits[0]).toMatchObject({
      sha,
      subject: 'Implement a',
      onDefaultBranch: true,
      committedAt: new Date(Math.floor((start + HOUR) / 1000) * 1000).toISOString(),
    });
  });

  test('the same commit only on a feature branch is in progress', async () => {
    const start = Date.now() - DAY;
    write('src/a.ts');
    write('src/b.ts');
    commitAll('initial', start - HOUR);
    git(repo, ['checkout', '-q', '-b', 'feature']);
    write('src/a.ts', 'changed\n');
    write('docs/x.md');
    commitAll('Implement a', start + HOUR);
    git(repo, ['checkout', '-q', 'main']);

    const receipt = await getPlanReceipt(makePlan('p', 'Update `src/a.ts` and `src/b.ts`.', start));
    expect(receipt.status).toBe('in-progress');
    expect(receipt.commits).toHaveLength(1);
    expect(receipt.commits[0]?.onDefaultBranch).toBe(false);
    expect(receipt.files.changed).toEqual(['src/a.ts']);
  });

  test("commits only on another remote-tracking branch are not the plan's work", async () => {
    const start = Date.now() - DAY;
    write('src/a.ts');
    commitAll('initial', start - HOUR);
    git(repo, ['checkout', '-q', '-b', 'teammate']);
    write('src/a.ts', 'teammate change\n');
    commitAll('Teammate edits a', start + HOUR);
    git(repo, ['update-ref', 'refs/remotes/origin/teammate', 'HEAD']);
    git(repo, ['checkout', '-q', 'main']);
    git(repo, ['branch', '-q', '-D', 'teammate']);

    const receipt = await getPlanReceipt(makePlan('p', 'Update `src/a.ts`.', start));
    expect(receipt.status).toBe('planned');
    expect(receipt.commits).toEqual([]);
    expect(receipt.files.untouched).toEqual(['src/a.ts']);
  });

  test('reuses receipts after teammate fetches but follows origin/HEAD and its tip', async () => {
    const start = Date.now() - DAY;
    write('src/a.ts');
    const base = commitAll('initial', start - HOUR);
    git(repo, ['checkout', '-q', '--detach']);
    write('src/a.ts', 'changed\n');
    const change = commitAll('Implement a', start + HOUR);
    git(repo, ['checkout', '-q', 'main']);
    for (const name of ['main', 'release', 'teammate']) {
      git(repo, ['update-ref', `refs/remotes/origin/${name}`, base]);
    }
    git(repo, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main']);
    const plan = makePlan('p', 'Change `src/a.ts`.', start);
    const first = await getPlanReceipt(plan);
    expect(first).toMatchObject({ status: 'planned', defaultBranch: 'origin/main' });

    const refresh = () => {
      setSystemTime(new Date(Date.now() + 6_000)); // Past the fingerprint TTL.
      return getPlanReceipt(plan);
    };
    try {
      git(repo, ['update-ref', 'refs/remotes/origin/teammate', change]);
      expect((await refresh()).computedAt).toBe(first.computedAt);
      git(repo, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/release']);
      expect((await refresh()).defaultBranch).toBe('origin/release');
      git(repo, ['update-ref', 'refs/remotes/origin/release', change]);
      expect((await refresh()).status).toBe('landed');
      git(repo, ['symbolic-ref', '--delete', 'refs/remotes/origin/HEAD']);
      expect(await refresh()).toMatchObject({ status: 'planned', defaultBranch: 'main' });
      git(repo, ['update-ref', 'refs/remotes/origin/main', change]);
      expect((await refresh()).status).toBe('landed');
      git(repo, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main']);
      expect((await refresh()).defaultBranch).toBe('origin/main');
    } finally {
      setSystemTime();
    }
  });

  test('fingerprints detached HEAD, local branches and only the selected fallback remote', async () => {
    write('src/a.ts');
    const base = commitAll('initial', Date.now() - DAY);
    write('src/a.ts', 'changed\n');
    const tip = commitAll('change', Date.now() - HOUR);
    git(repo, ['branch', '-m', 'trunk']);
    const initial = await readRepoState(repo);
    git(repo, ['update-ref', 'refs/remotes/origin/master', base]);
    const fallback = await readRepoState(repo);
    expect(fallback.key).not.toBe(initial.key);
    git(repo, ['update-ref', 'refs/remotes/origin/trunk', tip]);
    const ignored = await readRepoState(repo);
    expect(ignored.refs.get('refs/remotes/origin/trunk')).toBe(tip);
    expect(ignored.key).toBe(fallback.key);
    git(repo, ['branch', 'feature', base]);
    const local = await readRepoState(repo);
    expect(local.key).not.toBe(ignored.key);
    git(repo, ['branch', '-f', 'feature', tip]);
    const moved = await readRepoState(repo);
    expect(moved.key).not.toBe(local.key);
    git(repo, ['checkout', '-q', '--detach', base]);
    expect((await readRepoState(repo)).key).not.toBe(moved.key);
  });

  test('landing is detected through origin/HEAD without a local default branch', async () => {
    const start = Date.now() - DAY;
    const origin = join(baseDir, 'origin.git');
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
    write('src/a.ts');
    commitAll('initial', start - HOUR);
    write('src/a.ts', 'changed\n');
    commitAll('Implement a', start + HOUR);
    git(repo, ['remote', 'add', 'origin', origin]);
    git(repo, ['push', '-q', 'origin', 'main']);
    git(repo, ['remote', 'set-head', 'origin', 'main']);
    git(repo, ['checkout', '-q', '-b', 'dev']);
    git(repo, ['branch', '-q', '-D', 'main']);

    const receipt = await getPlanReceipt(makePlan('p', 'Change `src/a.ts`.', start));
    expect(receipt.status).toBe('landed');
    expect(receipt.defaultBranch).toBe('origin/main');
  });

  test('deleted and newly created mentioned files count as changed', async () => {
    const start = Date.now() - DAY;
    write('src/old.ts');
    commitAll('initial', start - HOUR);
    unlinkSync(join(repo, 'src/old.ts'));
    write('src/new.ts');
    commitAll('Replace old with new', start + HOUR);

    const receipt = await getPlanReceipt(
      makePlan('p', 'Delete `src/old.ts`, add `src/new.ts`, later `src/later.ts`.', start),
    );
    expect(receipt.status).toBe('landed');
    expect(receipt.files.changed).toEqual(['src/old.ts', 'src/new.ts']);
    expect(receipt.files.missing).toEqual(['src/later.ts']);
  });

  test('drift reports a file deleted after the window, not one added on another branch', async () => {
    const start = Date.now() - 40 * DAY;
    write('src/a.ts');
    write('src/old.ts');
    commitAll('initial', start - HOUR);
    git(repo, ['checkout', '-q', '-b', 'side']);
    write('src/side.ts');
    commitAll('Add side file', start + 32 * DAY);
    git(repo, ['checkout', '-q', 'main']);
    unlinkSync(join(repo, 'src/old.ts'));
    write('src/a.ts', 'changed\n');
    commitAll('Drop old and change a', start + 33 * DAY);

    const receipt = await getPlanReceipt(
      makePlan('p', 'Change `src/a.ts`, `src/old.ts`, and `src/side.ts`.', start),
    );
    expect(receipt.drift?.changedFiles).toEqual(['src/a.ts']);
    expect(receipt.drift?.removedFiles).toEqual(['src/old.ts']);
    expect(receipt.drift?.commits.map((c) => c.subject)).toEqual([
      'Drop old and change a',
      'Add side file',
    ]);
  });

  test('uncommitted edits to a mentioned file mean in progress', async () => {
    const start = Date.now() - DAY;
    write('src/a.ts');
    write('src/b.ts');
    commitAll('initial', start - HOUR);
    write('src/b.ts', 'wip\n');

    const receipt = await getPlanReceipt(makePlan('p', 'Update `src/a.ts` and `src/b.ts`.', start));
    expect(receipt.status).toBe('in-progress');
    expect(receipt.files.uncommitted).toEqual(['src/b.ts']);
    expect(receipt.commits).toEqual([]);
  });

  test('an old plan with no follow-up commits is stalled', async () => {
    const start = Date.now() - 10 * DAY;
    write('src/a.ts');
    commitAll('initial', start - HOUR);
    write('README.md');
    commitAll('Unrelated', start + HOUR);

    const receipt = await getPlanReceipt(makePlan('p', 'Change `src/a.ts`.', start));
    expect(receipt.status).toBe('stalled');
  });

  test('plans outside a repository or without file mentions are unavailable', async () => {
    const start = Date.now() - DAY;
    write('src/a.ts');
    commitAll('initial', start - HOUR);
    const outside = join(baseDir, 'plain');
    mkdirSync(outside);
    const noRepo = { ...makePlan('no-repo', 'Change `src/a.ts`.', start, outside) };
    noRepo.filePath = join(outside, 'plan.md');

    const receipts = await getPlanReceipts([
      noRepo,
      makePlan('no-mentions', 'Think about naming.', start),
    ]);
    expect(receipts.get('no-repo')).toMatchObject({
      status: 'unavailable',
      unavailableReason: 'no-repository',
    });
    expect(receipts.get('no-mentions')).toMatchObject({
      status: 'unavailable',
      unavailableReason: 'no-file-mentions',
    });
  });

  test('an edited plan gets a fresh receipt without clearing the cache', async () => {
    const start = Date.now() - DAY;
    write('src/a.ts');
    write('src/b.ts');
    commitAll('initial', start - HOUR);
    write('src/a.ts', 'changed\n');
    commitAll('Implement a', start + HOUR);

    const first = await getPlanReceipt(makePlan('p', 'Change `src/b.ts`.', start));
    expect(first.status).toBe('planned');

    const edited = makePlan('p', 'Change `src/a.ts` instead.', start);
    edited.updatedAt = new Date(start + 2 * HOUR);
    const second = await getPlanReceipt(edited);
    expect(second.status).toBe('landed');
    expect(second.files.changed).toEqual(['src/a.ts']);
  });

  test('same-length content edits invalidate receipts even with unchanged timestamps', async () => {
    const start = Date.now() - DAY;
    write('src/a.ts');
    write('src/b.ts');
    commitAll('initial', start - HOUR);
    write('src/a.ts', 'changed\n');
    commitAll('Implement a', start + HOUR);

    const plan = makePlan('p', 'Change `src/b.ts`.', start);
    expect((await getPlanReceipt(plan)).status).toBe('planned');
    plan.content = 'Change `src/a.ts`.';
    const second = await getPlanReceipt(plan);
    expect(second.status).toBe('landed');
    expect(second.files.changed).toEqual(['src/a.ts']);
  });

  test('a real Git commit in the plan creation second is included', async () => {
    const second = Math.floor((Date.now() - DAY) / 1000) * 1000;
    write('src/a.ts');
    commitAll('initial', second - HOUR);
    write('src/a.ts', 'changed\n');
    const sha = commitAll('Implement a', second + 900);

    const receipt = await getPlanReceipt(makePlan('p', 'Change `src/a.ts`.', second + 500));
    expect(receipt.status).toBe('in-progress');
    expect(receipt.confidence).toBe('low');
    expect(receipt.landedAt).toBeUndefined();
    expect(receipt.commits.map((c) => c.sha)).toEqual([sha]);
  });

  test('a mentioned file created after a receipt resolves once git state changes', async () => {
    const start = Date.now() - DAY;
    write('src/a.ts');
    commitAll('initial', start - HOUR);
    const plan = makePlan('p', 'Add `Button.tsx` beside `src/a.ts`.', start);

    const first = await getPlanReceipt(plan);
    expect(first.files.missing).toEqual(['Button.tsx']);

    write('src/Button.tsx');
    // Past the git fingerprint recheck, still inside the workspace file-list TTL.
    setSystemTime(new Date(Date.now() + 6_000));
    try {
      const second = await getPlanReceipt(plan);
      expect(second.files.missing).toEqual([]);
      expect(second.files.uncommitted).toEqual(['src/Button.tsx']);
      expect(second.status).toBe('in-progress');
    } finally {
      setSystemTime();
    }
  });
});

describe('receipt history reuse', () => {
  afterEach(() => setSystemTime());

  function refresh(plan: Plan) {
    setSystemTime(new Date(Date.now() + 6_000));
    return getPlanReceipt(plan);
  }

  test('refreshes mentions and attribution but only rereads history for a new window or state', async () => {
    const start = Date.now() - DAY;
    write('src/a.ts');
    commitAll('initial', start - HOUR);
    write('src/a.ts', 'implemented\n');
    commitAll('change a', start + HOUR);
    const plan = makePlan('p', 'Add `Button.tsx`.', start);
    const reads = spyOn(gitHistory, 'readRepoHistory');
    try {
      expect((await getPlanReceipt(plan)).files.missing).toEqual(['Button.tsx']);
      write('src/Button.tsx');
      expect((await refresh(plan)).files.uncommitted).toEqual(['src/Button.tsx']);
      unlinkSync(join(repo, 'src/Button.tsx'));
      expect((await refresh(plan)).status).toBe('planned');
      plan.content = 'Change `src/a.ts`.';
      expect((await getPlanReceipt(plan)).status).toBe('landed');
      expect(reads).toHaveBeenCalledTimes(1);

      plan.createdAt = new Date(start + 1);
      await getPlanReceipt(plan);
      expect(reads).toHaveBeenCalledTimes(2);
      plan.createdAt = new Date(start + 2 * HOUR);
      expect((await getPlanReceipt(plan)).status).toBe('planned');
      write('src/a.ts', 'revised\n');
      commitAll('change again', start + 3 * HOUR);
      expect((await refresh(plan)).status).toBe('landed');
      expect(reads).toHaveBeenCalledTimes(4);
      clearPlanReceiptCache();
      await Promise.all([getPlanReceipt(plan), getPlanReceipt(plan)]);
      expect(reads).toHaveBeenCalledTimes(5);
    } finally {
      reads.mockRestore();
    }
  });

  test('deepening and replacing commits change attribution without moving HEAD or branches', async () => {
    const start = Date.now() - DAY;
    write('src/a.ts');
    commitAll('initial', start - HOUR);
    write('src/b.ts');
    const middle = commitAll('add b', start + HOUR);
    write('src/c.ts');
    commitAll('add c', start + 2 * HOUR);
    const clone = join(baseDir, 'shallow');
    git(baseDir, ['clone', '-q', '--no-local', '--depth=1', repo, clone]);
    const plan = makePlan('p', 'Change `src/a.ts`.', start, clone);
    // Git treats the shallow boundary commit as introducing every file in its tree.
    expect((await getPlanReceipt(plan)).commits[0]?.subject).toBe('add c');
    git(clone, ['fetch', '-q', '--deepen=1']);
    expect((await refresh(plan)).commits[0]?.subject).toBe('add b');
    git(clone, ['fetch', '-q', '--unshallow']);
    expect((await refresh(plan)).status).toBe('planned');
    git(clone, ['replace', '--graft', middle]);
    expect((await refresh(plan)).commits[0]?.subject).toBe('add b');
    git(clone, ['replace', '-d', middle]);
    expect((await refresh(plan)).status).toBe('planned');
  });

  test('does not retain failed reads or history read across a ref change', async () => {
    const start = Date.now() - DAY;
    write('src/a.ts');
    commitAll('initial', start - HOUR);
    const plan = makePlan('p', 'Change `src/a.ts`.', start);
    const read = gitHistory.readRepoHistory;
    const reads = spyOn(gitHistory, 'readRepoHistory');
    try {
      reads.mockRejectedValueOnce(new Error('Git unavailable'));
      expect((await getPlanReceipt(plan)).unavailableReason).toBe('git-unavailable');
      setSystemTime(new Date(Date.now() + 31_000));
      reads.mockImplementationOnce((...args) => {
        git(repo, ['branch', 'temporary']);
        return read(...args);
      });
      expect((await getPlanReceipt(plan)).status).toBe('planned');
      git(repo, ['branch', '-D', 'temporary']);
      reads.mockImplementationOnce((...args) => {
        const pending = read(...args);
        clearPlanReceiptCache();
        return pending;
      });
      await getPlanReceipt(plan);
      expect(reads).toHaveBeenCalledTimes(3);
      await getPlanReceipt(plan);
      expect(reads).toHaveBeenCalledTimes(4);
    } finally {
      reads.mockRestore();
    }
  });
});

describe('findPlansForFile', () => {
  async function setupTwoPlans(): Promise<Plan[]> {
    const start = Date.now() - 2 * DAY;
    write('src/a.ts');
    write('src/b.ts');
    commitAll('initial', start - HOUR);
    write('src/a.ts', 'changed\n');
    write('docs/x.md');
    commitAll('Implement a', start + HOUR);
    return [
      makePlan('older', 'Touch `src/a.ts`.', start),
      makePlan('newer', 'Touch `src/a.ts` and `src/b.ts` and `lib/c.ts`.', start + DAY),
    ];
  }

  test('relative, absolute and bare-name inputs find the same plans, newest first', async () => {
    const plans = await setupTwoPlans();
    const relative = await findPlansForFile('src/a.ts', { cwd: repo, plans });
    const absolute = await findPlansForFile(join(repo, 'src/a.ts'), { plans });
    const fromSubdir = await findPlansForFile('a.ts', { cwd: join(repo, 'src'), plans });
    const bare = await findPlansForFile('A.ts', { cwd: repo, plans });

    for (const result of [relative, absolute, fromSubdir, bare]) {
      expect(result.map((match) => match.plan.id)).toEqual(['newer', 'older']);
    }
    expect(relative.map((match) => match.mentioned)).toEqual([true, true]);
  });

  test('flags files changed by plan commits that the plan never mentioned', async () => {
    const plans = await setupTwoPlans();
    const matches = await findPlansForFile('docs/x.md', { cwd: repo, plans });
    expect(matches).toEqual([
      { plan: plans[0] as Plan, mentioned: false, changedByPlanCommits: true },
    ]);
  });

  test('mentions of files that do not exist yet still match', async () => {
    const plans = await setupTwoPlans();
    const matches = await findPlansForFile('lib/c.ts', { cwd: repo, plans });
    expect(matches.map((match) => [match.plan.id, match.mentioned])).toEqual([['newer', true]]);
  });

  test('files outside any repository match nothing', async () => {
    const plans = await setupTwoPlans();
    expect(await findPlansForFile(join(baseDir, 'elsewhere.ts'), { plans })).toEqual([]);
  });

  test('a batch reads indexed peers once and only counts the requested plans', async () => {
    const plans = await setupTwoPlans();
    const peer = makePlan('peer', 'Touch `src/a.ts`.', Date.now() - 2 * DAY + HOUR / 2);
    const index = spyOn(planService, 'getIndexablePlans').mockReturnValue([...plans, peer]);
    try {
      const paths = ['A.ts', 'docs/x.md', 'src/b.ts'];
      const options = { cwd: repo, plans: plans.slice(0, 1) };
      const counts = await getFilePlanCounts(paths, options);
      // The peer supersedes the older plan before its commit adds docs/x.md.
      expect(counts.map(({ count }) => count)).toEqual([1, 0, 0]);
      expect(index).toHaveBeenCalledTimes(1);
      index.mockReturnValue(plans);
      expect((await getFilePlanCounts(paths, options)).map(({ count }) => count)).toEqual([
        1, 1, 0,
      ]);
    } finally {
      index.mockRestore();
    }
  });

  test('mixed batches resolve nested repos and aliases without double-counting plans', async () => {
    const plans = await setupTwoPlans();
    const nested = join(repo, 'nested');
    write('nested/src/a.ts');
    git(nested, ['init', '-q', '-b', 'main']);
    const alias = join(baseDir, 'alias');
    symlinkSync(repo, alias, 'junction');
    plans.push(makePlan('nested', 'Touch `src/a.ts`.', Date.now(), nested));
    plans.push(makePlan('alias', 'Touch `src/a.ts`.', Date.now(), alias));
    const absolute = join(alias, 'src/a.ts');
    const paths = ['src/a.ts', 'nested/src/a.ts', absolute, ' A.ts ', 'src/a.ts'];
    expect(await getFilePlanCounts(paths, { plans, allWorkspaces: true })).toEqual([
      { path: 'src/a.ts', count: 4, exact: true },
      { path: 'nested/src/a.ts', count: 1, exact: true },
      { path: absolute, count: 3, exact: true },
      { path: ' A.ts ', count: 4, exact: true },
    ]);
  });

  test('file history pages across agents with receipt summaries and no plan content', async () => {
    const plans = await setupTwoPlans();
    const newer = plans[1];
    if (!newer) throw new Error('Missing fixture plan');
    newer.agent = 'codex';
    const first = await getFilePlanHistory('src/a.ts', { cwd: repo, plans, limit: 1 });
    const second = await getFilePlanHistory('src/a.ts', { cwd: repo, plans, limit: 1, offset: 1 });
    expect(first.total).toBe(2);
    expect(first.plans.map((plan) => [plan.id, plan.agent])).toEqual([['newer', 'codex']]);
    expect(second.plans.map((plan) => plan.id)).toEqual(['older']);
    expect(first.plans[0]?.mentioned).toBe(true);
    expect(second.plans[0]?.receipt?.status).toBe('landed');
    expect(Object.hasOwn(first.plans[0] ?? {}, 'content')).toBe(false);
    expect((await getFilePlanHistory('src/a.ts', { cwd: repo, plans, offset: 2 })).plans).toEqual(
      [],
    );
  });

  test('file history preserves commit-only evidence', async () => {
    const plans = await setupTwoPlans();
    const result = await getFilePlanHistory('docs/x.md', { cwd: repo, plans });
    expect(
      result.plans.map((plan) => [plan.id, plan.mentioned, plan.changedByPlanCommits]),
    ).toEqual([['older', false, true]]);
  });

  test('file history searches across repositories only when explicitly requested', async () => {
    const plans = await setupTwoPlans();
    const otherRepo = join(baseDir, 'other-repo');
    mkdirSync(join(otherRepo, 'src'), { recursive: true });
    git(otherRepo, ['init', '-q', '-b', 'main']);
    writeFileSync(join(otherRepo, 'src/a.ts'), 'export const other = true;');
    git(otherRepo, ['add', '-A']);
    git(otherRepo, ['commit', '-q', '-m', 'initial']);
    plans.push(makePlan('other', 'Update `src/a.ts`.', Date.now(), otherRepo));
    const scoped = await getFilePlanHistory('src/a.ts', { cwd: repo, plans });
    expect(scoped.plans.map((plan) => plan.id)).toEqual(['newer', 'older']);
    const all = await getFilePlanHistory('src/a.ts', { cwd: baseDir, plans, allWorkspaces: true });
    expect(all.plans.map((plan) => plan.id)).toEqual(['other', 'newer', 'older']);
    expect(all.allWorkspaces).toBe(true);
    const absolute = await getFilePlanHistory(join(otherRepo, 'src/a.ts'), {
      plans,
      allWorkspaces: true,
    });
    expect(absolute.plans.map((plan) => plan.id)).toEqual(['other']);
  });

  test('file history validates paths and pagination before lookup', async () => {
    for (const path of ['', ' ', 'a\0.ts', 'a'.repeat(4097)]) {
      const error = await getFilePlanHistory(path).catch((error: unknown) => error);
      expect(error instanceof Error).toBe(true);
    }
    for (const options of [
      { limit: 0 },
      { limit: 101 },
      { limit: 1.5 },
      { offset: -1 },
      { offset: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      const error = await getFilePlanHistory('src/a.ts', options).catch((error: unknown) => error);
      expect(error instanceof Error).toBe(true);
    }
  });
});
