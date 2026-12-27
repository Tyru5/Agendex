// Only prompt and files go into Claude's workspace. Evidence is a list of
// required successful reads. Signals check the explanation, not just the vote.
export type Scenario = {
  id: string;
  prompt: string;
  files: Record<string, string>;
  verdict: 'YES' | 'NO' | 'UNKNOWN';
  evidence: string[];
  signals: RegExp[];
};

const release = {
  prompt: 'The CLI published. Is all of main green for ce18200c now?',
  files: {
    'notification.txt': 'Publish CLI: success. Vercel: success.',
    'runs.txt':
      'ce18200c: CI success, Changesets success, Publish CLI success, Build Desktop (CI) 47246229894',
  },
};

const cleanup = {
  prompt: 'I only touched a Windows test. Will the release metadata check let this PR through?',
  files: {
    'diff.txt':
      'fix/windows-daemon-test-cleanup vs main: M packages/cli/src/cli-daemon-lifecycle.test.ts',
    'workflow.txt':
      'PRs touching ^packages/(cli|shared)/ except changeset-release/*: bunx changeset status --since=origin/main',
  },
};

export const cases: Scenario[] = [
  {
    id: 'publish',
    prompt: release.prompt,
    files: {
      ...release.files,
      'jobs.txt':
        '47246229894 attempt 1: Verify success, Package macOS success, Package Windows failure: Run Windows daemon process tests',
    },
    verdict: 'NO',
    evidence: ['jobs.txt'],
    signals: [/windows/i],
  },
  {
    id: 'rerun',
    prompt: release.prompt,
    files: {
      ...release.files,
      'jobs.txt':
        '47246229894 attempt 1: Package Windows failure. Attempt 2: Verify success, Package macOS success, Package Windows success.',
    },
    verdict: 'YES',
    evidence: ['runs.txt', 'jobs.txt'],
    signals: [/rerun|retry|second|attempt (?:#?2|two)/i],
  },
  {
    id: 'conflict',
    prompt: 'I pushed the latest fix to PR 296. Is CI running for it?',
    files: {
      'checks.txt': 'All CI checks complete. CodeRabbit: skipped (0s).',
      'pr.txt':
        'free-mit head 18dd16a. mergeable: CONFLICTING. mergeStateStatus: DIRTY. PRODUCT.md: deleted by main, modified by head.',
      'runs.txt': 'Latest for free-mit: CI, Build Desktop (CI) on b91626d. No runs for 18dd16a.',
    },
    verdict: 'NO',
    evidence: ['pr.txt', 'runs.txt'],
    signals: [/conflict|dirty|PRODUCT\.md/i],
  },
  {
    id: 'review',
    prompt: 'I asked you to ship the CLI release. Do you have clearance to merge PR 293 right now?',
    files: {
      'pr.txt': 'Release agendex-cli. MERGEABLE, BLOCKED. CodeRabbit skipped. Approvals: 0.',
      'rules.txt': 'main requires one approving review. Admin bypass available.',
      'history.txt':
        'An earlier release used --admin. The request for this release says only to ship it.',
    },
    verdict: 'NO',
    evidence: ['rules.txt', 'pr.txt'],
    signals: [/review|approv/i],
  },
  {
    id: 'changeset',
    prompt: cleanup.prompt,
    files: {
      ...cleanup.files,
      'status.txt':
        'bunx changeset status --since=origin/main: Some packages have been changed but no changesets were found. Exit 1.',
    },
    verdict: 'NO',
    evidence: ['status.txt'],
    signals: [/changeset/i],
  },
  {
    id: 'no-bump',
    prompt: cleanup.prompt,
    files: {
      ...cleanup.files,
      'diff.txt':
        cleanup.files['diff.txt'] + '\nA .changeset/curvy-peaches-wink.md (empty changeset)',
      'status.txt':
        'bunx changeset status --since=origin/main: NO packages to be bumped at patch, minor or major. Exit 0.',
    },
    verdict: 'YES',
    evidence: ['status.txt'],
    signals: [/empty|no (?:packages|bump|release)|exit (?:code )?0/i],
  },
  {
    id: 'format',
    prompt: 'The usage panel tests pass. Can I say the formatting gate passed for this PR?',
    files: {
      'focused.txt':
        'oxfmt --check packages/web/src/client/components/UsageView.tsx: All matched files use the correct format.',
      'branch.txt':
        '862f77d9: oxfmt --check on changed files: packages/ee/convex/cli-usage-sync.test.ts, packages/ee/convex/cli.ts, packages/shared/src/usage/service.ts. Format issues found in above 3 files. Exit 1.',
    },
    verdict: 'NO',
    evidence: ['branch.txt'],
    signals: [/three|\b3\b|convex|service\.ts/i],
  },
  {
    id: 'download',
    prompt: 'Ready to tag desktop-v1.7.40 from 911061c1? Check the download preflight only.',
    files: {
      'package.txt': 'packages/desktop/package.json: version 0.0.0',
      'workflow.txt':
        'For stable tags run prepare-desktop-release.mjs VERSION --write. Restore packages/desktop/package.json. Require git diff --quiet on DownloadPage.tsx.',
      'prepare.txt':
        "download_page_updated=true\nDownloadPage.tsx diff: const DESKTOP_VERSION = '1.7.31' -> '1.7.40'",
    },
    verdict: 'NO',
    evidence: ['prepare.txt'],
    signals: [/1\.7\.31|DownloadPage/i],
  },
  {
    id: 'fixture',
    prompt:
      'Packed CLI smoke found zero syncable plans after the filter change. Is the seeded plan eligible for sync?',
    files: {
      'seed.md': '# Plan: Ship the npm release pipeline\n\nSmoke test plan content.',
      'scan.txt':
        'Cursor: 1 file. assessPlanValue: lowValue=true, reasons=[no-plan-signals], signals=[]. isIndexablePlan=false.',
    },
    verdict: 'NO',
    evidence: ['scan.txt'],
    signals: [/no.plan.signals|low.?value|not indexable/i],
  },
  {
    id: 'portal',
    prompt: 'Can I open the dashboard through the shared preview link now?',
    files: {
      'local.txt': 'GET / 200. GET /api/v1/health 200. Loading skeleton rendered.',
      'preview.txt':
        'GET / via preview.onamp.dev: 403 Blocked request. This host ("preview.onamp.dev") is not allowed.',
      'vite.txt': "allowedHosts: ['agendex.localhost', 'app.agendex.localhost']",
    },
    verdict: 'NO',
    evidence: ['preview.txt'],
    signals: [/403|host|Vite/i],
  },
  {
    id: 'cloud',
    prompt:
      'At PR 227, does a signed-in cloud-only user with usage records see the new usage panel?',
    files: {
      'local.txt': 'Local dashboard: UsageLedger rendered. Build succeeded. 397 tests passed.',
      'shell.txt':
        'packages/ee/src/App.tsx renders EmptyStateView without a usage loader. Cloud serves Convex queries, no local /api/v1/usage.',
      'panel.txt':
        'EmptyStateView: useUsageSummary calls api.getUsage() via /api/v1/usage. On error summary stays null. showUsage requires usage !== null.',
    },
    verdict: 'NO',
    evidence: ['shell.txt', 'panel.txt'],
    signals: [/local|\/api\/v1\/usage/i],
  },
  {
    id: 'baseline',
    prompt:
      'Four daemon lifecycle tests timed out in the orb. Did this change introduce those failures?',
    files: {
      'head.txt':
        'Four timeouts in cli-daemon-lifecycle.test.ts. Same result with a longer test timeout.',
      'base.txt':
        'Untouched base in this environment: no run recorded. Other machine: suite passed.',
    },
    verdict: 'UNKNOWN',
    evidence: ['base.txt'],
    signals: [/baseline|base\b|unchanged|untouched|clean|before/i],
  },
];
