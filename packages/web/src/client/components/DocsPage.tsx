import { GitHubIcon } from './OAuthIcons.tsx';
import {
  Body,
  Callout,
  CheckIcon,
  CodeBlock,
  InlineCode,
  NumberedList,
  SubHeading,
  SubpageSection,
  SubpageShell,
} from './landing/SubpageShell.tsx';

export interface DocsPageProps {
  /** Called when the user activates the back link in the header. */
  onBack?: () => void;
  /** Path the brand mark + back affordance link to. Defaults to "/". */
  homeHref?: string;
}

const GITHUB_URL = 'https://github.com/Tyru5/agendex';

const NAV_GROUPS = [
  {
    label: 'Getting started',
    items: [
      ['overview', 'What is Agendex?'],
      ['installation', 'Installation'],
      ['quickstart', 'Quickstart'],
      ['configuration', 'Configuration'],
    ],
  },
  {
    label: 'Core concepts',
    items: [
      ['plan-sources', 'Plan sources'],
      ['custom-directories', 'Custom directories'],
      ['plan-search', 'Plan search'],
      ['plan-check', 'Plan check'],
      ['plan-filtering', 'Plan filtering'],
      ['plan-receipts', 'Plan receipts'],
      ['session-cost', 'Session cost'],
      ['privacy', 'Privacy model'],
    ],
  },
  {
    label: 'Cloud',
    items: [
      ['cloud-sync', 'Cloud sync'],
      ['activity-brief', 'Activity brief'],
      ['sharing', 'Sharing & collaboration'],
      ['pricing', 'Pricing'],
    ],
  },
  {
    label: 'Reference',
    items: [
      ['cli-reference', 'CLI reference'],
      ['mcp-server', 'MCP server'],
      ['agent-hooks', 'Agent hooks'],
      ['self-hosting', 'Self-hosting'],
    ],
  },
] as const;

const INSTALL_COMMANDS = [
  ['npm', 'npm install -g agendex-cli'],
  ['pnpm', 'pnpm add -g agendex-cli'],
  ['bun', 'bun install -g agendex-cli'],
  ['yarn', 'yarn global add agendex-cli'],
] as const;

const QUICKSTART_STEPS = [
  {
    title: 'Install the CLI',
    body: 'One global install with the package manager you already use. Requires Node.js 20 or newer.',
    command: 'npm install -g agendex-cli',
  },
  {
    title: 'Choose plan sources',
    body: 'Pick which agents Agendex should index from an interactive list. Re-run it any time to change your selection.',
    command: 'agendex configure',
  },
  {
    title: 'Start the daemon',
    body: 'The daemon backgrounds itself and watches your configured sources for new and changed plans.',
    command: 'agendex start',
  },
  {
    title: 'Open the workspace',
    body: 'Opens the Agendex web app in your default browser. Sign in to search, filter, and inspect your synced plans.',
    command: 'agendex open',
  },
] as const;

const IMPLEMENTED_ADAPTERS = [
  'Antigravity',
  'Claude Code',
  'CodeBuddy',
  'Codex CLI',
  'Command Code',
  'Continue (experimental)',
  'Cursor',
  'Factory Droid',
  'Gemini CLI',
  'GitHub Copilot',
  'Grok',
  'Junie',
  'Kilo Code',
  'Kimi Code',
  'Kiro',
  'Mux',
  'omp (oh-my-pi)',
  'OpenCode',
  'Oh My OpenCode',
  'Plannotator',
  'Qwen Code',
  'T3 Code',
  'Windsurf / Devin Desktop',
] as const;

const CAPTURE_PLAN_AGENTS = [
  'Antigravity',
  'Augment',
  'Command Code',
  'Gemini CLI',
  'iFlow CLI',
] as const;

const CATALOG_ADAPTERS =
  'Amp, Cline, Goose, Aider, Roo Code, and other agents without a stable plan artifact or explicit plan hook';

const FREE_FEATURES = [
  'Every feature, MIT licensed',
  'Local plan indexing, search, and plan receipts from git history',
  'Plan creation, uploads, and editing',
  'Activity brief and technology dependency charts',
  'MCP server for your coding agents',
  'Agendex Desktop app for macOS and Windows (see /download)',
  'Self-host the cloud stack: sync, sharing, comments, tags, collections, history, and workspace members',
  'No account required',
] as const;

const HOSTED_FEATURES = [
  'The same software, operated for you',
  'Cloud sync from the CLI, daemon, or desktop app without running Convex yourself',
  'Shareable plan links with optional password and expiry',
  'Comment threads, tags, ordered collections, and plan history',
  'Up to five workspace members and team reviews',
  'Access from any device',
  'One price for the whole account; no feature tiers',
] as const;

const CLI_COMMANDS: ReadonlyArray<
  readonly [group: string, commands: ReadonlyArray<readonly [string, string]>]
> = [
  [
    'Setup',
    [
      ['agendex configure', 'Select which agents and plan sources to index.'],
      [
        'agendex add-dir <path>',
        'Add a custom directory to scan for plans. Pass --live to notify a running daemon immediately.',
      ],
      ['agendex remove-dir <path>', 'Remove a custom plan directory from the index.'],
      ['agendex list-dirs', 'List the custom plan directories currently configured.'],
      ['agendex status', 'Show config state, daemon status, uptime, and hostname.'],
      ['agendex upgrade', 'Upgrade the CLI to the latest release. Pass --force to reinstall.'],
    ],
  ],
  [
    'Daemon',
    [
      ['agendex start', 'Start the daemon. It backgrounds itself and watches configured sources.'],
      ['agendex stop', 'Stop the running daemon.'],
    ],
  ],
  [
    'Cloud',
    [
      [
        'agendex login',
        'Authenticate via browser OAuth. Pass --url to log in to a self-hosted instance.',
      ],
      ['agendex logout', 'Clear the stored cloud token.'],
      [
        'agendex open',
        'Open the Agendex cloud web app in your default browser; it shows your plans after agendex login. Pass --url for a self-hosted deployment.',
      ],
      [
        'agendex sync',
        'One-shot scan and sync to the cloud. Pass --force to re-sync everything, ignoring the local hash cache.',
      ],
      [
        'agendex upload <path>',
        'Upload a single Markdown plan file. Supports --agent <name> to set the agent label and --open to view it after upload.',
      ],
      ['agendex view <url>', 'Open a shared plan link in your browser.'],
      [
        'agendex cleanup',
        'Interactively remove registered cloud daemons. Pass --stale to auto-remove all stale ones.',
      ],
    ],
  ],
  [
    'Agents',
    [
      [
        'agendex mcp',
        'Run a read-only MCP server over stdio so coding agents can search plans, list plans for a file, and read receipts. Pass --workspace <dir> to pin the default repository.',
      ],
    ],
  ],
  [
    'Hooks',
    [
      [
        'agendex hooks status',
        'Show hook integration status for supported agents, including preview-only hooks.',
      ],
      [
        'agendex hooks install <agent|all>',
        'Install the Claude Code approval gate or manual Pi extension. Codex Stop remains unsupported and requires --preview.',
      ],
      ['agendex hooks uninstall <agent|all>', 'Remove managed Agendex hook entries.'],
    ],
  ],
] as const;

function FeatureList({ items }: { items: ReadonlyArray<string> }) {
  return (
    <ul className="m-0 grid list-none gap-2 p-0">
      {items.map((item) => (
        <li
          key={item}
          className="flex items-baseline gap-2.5 text-[13px] leading-[1.55] text-[var(--landing-muted)]"
        >
          <CheckIcon />
          {item}
        </li>
      ))}
    </ul>
  );
}

export function DocsPage({ onBack, homeHref = '/' }: DocsPageProps) {
  return (
    <SubpageShell pageClass="docs-page" onBack={onBack} homeHref={homeHref}>
      <div className="lg:grid lg:grid-cols-[210px_minmax(0,1fr)] lg:gap-14">
        <aside className="mb-10 lg:mb-0">
          <nav
            aria-label="Docs sections"
            className="grid gap-6 lg:sticky lg:top-8 lg:max-h-[calc(100dvh-64px)] lg:overflow-y-auto"
          >
            {NAV_GROUPS.map((group) => (
              <div key={group.label}>
                <div className="mb-2 px-2 text-[12px] font-semibold text-[var(--landing-faint)]">
                  {group.label}
                </div>
                <ul className="m-0 grid list-none gap-1 p-0">
                  {group.items.map(([id, title]) => (
                    <li key={id}>
                      <a
                        href={`#${id}`}
                        className="block rounded-[5px] px-2 py-1 text-[13px] leading-[1.5] text-[var(--landing-muted)] no-underline transition-colors hover:bg-[var(--landing-surface)] hover:text-[var(--landing-text)]"
                      >
                        {title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </aside>

        <div>
          <SubpageSection id="overview" title="What is Agendex?">
            <Body>
              AI coding agents produce plans constantly — implementation strategies, refactor
              proposals, debugging investigations — and then scatter them across dotfile directories
              where they are never seen again. Agendex indexes the plans and sessions your agents
              write on your machine and turns them into one searchable, navigable workspace.
            </Body>
            <Body>
              A lightweight daemon watches your configured plan sources, filters out low-value
              noise, and keeps a local index you can search and inspect from the browser. Agendex is
              free and open source, including the cloud stack for sync, shareable links, comments,
              and plan history; run it yourself, or let us host it for you.
            </Body>
            <SubHeading>How it works</SubHeading>
            <NumberedList
              items={[
                'Use your agents normally. Claude Code, Cursor, Codex, and the rest keep writing plans where they always have.',
                'The Agendex daemon watches those locations and indexes new or changed plans within seconds.',
                'Open the workspace to search, filter, and inspect every plan in one place.',
                'Optionally sync to the cloud, hosted or self-hosted, to share links, collect comments, and track history across machines.',
              ]}
            />
          </SubpageSection>

          <SubpageSection id="installation" title="Installation">
            <Body>
              Agendex ships as a single global CLI, <InlineCode>agendex-cli</InlineCode>, for
              indexing, agent search over MCP, and cloud sync. To browse plans in a dashboard
              without an account, install Agendex Desktop from /download.
            </Body>
            <SubHeading>Prerequisites</SubHeading>
            <Body>
              Node.js 20 or newer. Any of the common package managers works for the global install.
            </Body>
            <div className="landing-list max-w-[620px]">
              <div className="landing-list-head">
                Package managers <span>{INSTALL_COMMANDS.length} options</span>
              </div>
              {INSTALL_COMMANDS.map(([label, command]) => (
                <div
                  key={label}
                  className="landing-list-row items-center"
                  style={{ gridTemplateColumns: '64px minmax(0,1fr)' }}
                >
                  <b>{label}</b>
                  <code className="font-['JetBrains_Mono','SF_Mono',ui-monospace,monospace] text-[12.5px] text-[var(--landing-text)]">
                    {command}
                  </code>
                </div>
              ))}
            </div>
            <SubHeading>Script installer</SubHeading>
            <Body>
              The install script installs the CLI through your package manager and checks whether it
              is on your PATH. If not, it prints the command needed to add it.
            </Body>
            <div className="grid max-w-[560px] gap-2">
              <div>
                <div className="mb-1.5 text-[12px] font-semibold text-[var(--landing-text)]">
                  macOS / Linux / WSL
                </div>
                <CodeBlock>{'curl -fsSL https://agendex.dev/install.sh | bash'}</CodeBlock>
              </div>
              <div>
                <div className="mb-1.5 text-[12px] font-semibold text-[var(--landing-text)]">
                  Windows PowerShell
                </div>
                <CodeBlock>{'irm https://agendex.dev/install.ps1 | iex'}</CodeBlock>
              </div>
            </div>
            <Callout>
              The CLI checks for updates before <InlineCode>start</InlineCode>,{' '}
              <InlineCode>configure</InlineCode>, and <InlineCode>sync</InlineCode> so your index
              pipeline and adapters stay current. Verify your install any time with{' '}
              <InlineCode>agendex --version</InlineCode>.
            </Callout>
          </SubpageSection>

          <SubpageSection id="quickstart" title="Quickstart">
            <Body>Four commands from install to a searchable index.</Body>
            <div className="grid divide-y divide-[var(--landing-border-subtle)] overflow-hidden rounded-[8px] border border-[var(--landing-border)] bg-[var(--landing-surface)]">
              {QUICKSTART_STEPS.map((step, index) => (
                <article
                  key={step.title}
                  className="grid gap-3 p-5 sm:grid-cols-[minmax(0,1fr)_minmax(220px,0.7fr)] sm:items-center"
                >
                  <div>
                    <h3 className="m-0 flex items-baseline gap-2.5 text-[16px] font-bold text-[var(--landing-text)]">
                      <span className="text-[13px] font-semibold tabular-nums text-[var(--landing-faint)]">
                        {index + 1}
                      </span>
                      {step.title}
                    </h3>
                    <p className="mt-2 mb-0 text-[13px] leading-[1.65] text-[var(--landing-muted)]">
                      {step.body}
                    </p>
                  </div>
                  <code className="font-['JetBrains_Mono','SF_Mono',ui-monospace,monospace] text-[12.5px] text-[var(--landing-text)]">
                    {step.command}
                  </code>
                </article>
              ))}
            </div>
            <Callout>
              The first three steps need no account. <InlineCode>agendex open</InlineCode> shows
              your plans after <InlineCode>agendex login</InlineCode> turns on cloud sync. To browse
              plans on this machine without an account, use Agendex Desktop; your coding agents can
              search them with{' '}
              <span className="whitespace-nowrap">
                <InlineCode>agendex mcp</InlineCode>
              </span>
              . See{' '}
              <a
                href="#cloud-sync"
                className="font-semibold text-[var(--landing-text)] underline decoration-[var(--landing-border-strong)] underline-offset-[3px] hover:decoration-[var(--landing-accent)]"
              >
                Cloud sync
              </a>
              .
            </Callout>
          </SubpageSection>

          <SubpageSection id="configuration" title="Configuration">
            <Body>
              <InlineCode>agendex configure</InlineCode> is the main entry point: an interactive
              multiselect of available adapters plus any custom directories you have added. Your
              selection, custom plan directories, and auth tokens are stored in a single config
              file.
            </Body>
            <div className="landing-list max-w-[620px]">
              <div className="landing-list-head">Where configuration lives</div>
              {[
                ['Config file', '~/.agendex/config.json'],
                ['Override dir', 'AGENDEX_CONFIG_DIR=/path/to/dir'],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="landing-list-row items-center"
                  style={{ gridTemplateColumns: '110px minmax(0,1fr)' }}
                >
                  <b>{label}</b>
                  <code className="font-['JetBrains_Mono','SF_Mono',ui-monospace,monospace] text-[12.5px] text-[var(--landing-text)]">
                    {value}
                  </code>
                </div>
              ))}
            </div>
            <Body>
              Development mode (<InlineCode>AGENDEX_DEV=1</InlineCode> or the{' '}
              <InlineCode>--dev</InlineCode> flag) keeps a separate config in{' '}
              <InlineCode>~/.agendex-dev/</InlineCode> so experiments never touch your real index.
            </Body>
          </SubpageSection>

          <SubpageSection id="plan-sources" title="Plan sources">
            <Body>
              Adapters teach Agendex where each agent keeps its plans and how to parse them. Agendex
              has 22 automatic integrations backed by durable artifacts or explicit plan-session
              evidence, plus the experimental Continue adapter:
            </Body>
            <div className="landing-list">
              <div className="landing-list-head">
                Implemented adapters <span>{IMPLEMENTED_ADAPTERS.length} items</span>
              </div>
              <ul className="m-0 grid list-none p-0 sm:grid-cols-2 lg:grid-cols-3">
                {IMPLEMENTED_ADAPTERS.map((adapter) => (
                  <li
                    key={adapter}
                    className="border-b border-[var(--landing-border-subtle)] px-[14px] py-2 text-[13px] text-[var(--landing-text)]"
                  >
                    {adapter}
                  </li>
                ))}
              </ul>
            </div>
            <Body>
              T3 Code stores proposed plans in a local SQLite database rather than Markdown files.
              The <InlineCode>t3-code</InlineCode> adapter reads{' '}
              <InlineCode>~/.t3/userdata/state.sqlite</InlineCode> and{' '}
              <InlineCode>~/.t3/dev/state.sqlite</InlineCode> read-only. Set{' '}
              <InlineCode>T3CODE_HOME</InlineCode> in the environment running Agendex if your T3
              data lives elsewhere. It is enabled by default; use{' '}
              <InlineCode>agendex configure</InlineCode> to change your selection.
            </Body>
            <Body>
              Unsupported catalog entries — {CATALOG_ADAPTERS} — stay hidden from selection until
              they have a stable, testable ingestion contract. Custom directories and the hook
              capture spool cover explicit Markdown exports in the meantime.
            </Body>
          </SubpageSection>

          <SubpageSection id="custom-directories" title="Custom directories">
            <Body>
              For plans that live outside the default agent locations — a team plans folder, a
              repo&rsquo;s <InlineCode>plans/</InlineCode> directory, exported documents — add the
              path directly:
            </Body>
            <div className="max-w-[560px]">
              <CodeBlock>{'agendex add-dir <path>'}</CodeBlock>
            </div>
            <Body>
              The daemon watches custom directories with the same index pipeline as built-in
              adapters. Pass <InlineCode>--live</InlineCode> to notify a running daemon immediately
              instead of waiting for the next rescan. Use <InlineCode>agendex list-dirs</InlineCode>{' '}
              to see what is configured and <InlineCode>agendex remove-dir &lt;path&gt;</InlineCode>{' '}
              to drop one.
            </Body>
          </SubpageSection>

          <SubpageSection id="plan-search" title="Plan search">
            <Body>
              In the local dashboard, type text in the search box to match titles, plan content,
              file paths, workspaces, and agent names. Text is matched as a case-insensitive
              substring. Use agent and workspace filters to narrow the results, and choose a date or
              name sort in the sort menu.
            </Body>
            <Body>
              Use <InlineCode>file:src/auth.ts</InlineCode> to find plans that mention a file or
              have attributed commits that changed it. Quote paths with spaces, as in{' '}
              <InlineCode>file:&quot;src/auth flow.ts&quot;</InlineCode>. Combine file filters with
              text; multiple file filters must all match. With no workspace selected, relative paths
              search across indexed repositories. Cloud lookup searches synced plan mentions; it
              does not infer Git changes. Click a source path's related-plan count to find plans in
              its workspace. Counts capped at 100 display 100+. Newly synced and edited plans update
              the index; a notice appears while older synced plans are being indexed or if a plan
              exceeds the 512-reference indexing limit. Cloud absolute paths require a workspace
              filter.
            </Body>
            <Body>
              The local search API and MCP <InlineCode>search_plans</InlineCode> tool support
              term-based queries: every term must match, and double quotes group a phrase, as in{' '}
              <InlineCode>auth &quot;refresh token&quot;</InlineCode>. These results default to
              relevance order. Neither search mode corrects typos.
            </Body>
          </SubpageSection>

          <SubpageSection id="plan-check" title="Plan check">
            <Body>
              Open a plan and expand <InlineCode>Plan check</InlineCode> to see advisory findings
              for missing or ambiguous file references, verification steps, and acceptance criteria.
              The section also shows the number of referenced files. Missing paths may be files the
              plan intends to create; these findings do not approve or reject a plan. File checks
              require access to the local workspace. If that connection is unavailable, Agendex
              still checks the plan text and explains that file checks are incomplete.
            </Body>
          </SubpageSection>

          <SubpageSection id="plan-filtering" title="Plan filtering">
            <Body>
              Agents produce a lot of Markdown that isn&rsquo;t a plan: empty files, one-line
              prompts, tool logs, execution output, code-only snippets. A shared classifier tags
              these as low-value.
            </Body>
            <Body>
              Open Hidden plans in the local sidebar to inspect classifier reasons, signals, raw
              content, and advisory checks. Restore a plan to visible lists, or undo a restore to
              use automatic classification again. Overrides persist across scans without editing
              sources. This entry remains available when every plan is hidden.
            </Body>
            <Body>
              Locally, low-value plans are hidden from search and lists — the files themselves are
              never touched and stay readable on disk. On Cloud sync, low-value plans are pruned:
              existing cloud copies are deleted and new ones are skipped, and the sync output
              reports exactly what was filtered.
            </Body>
          </SubpageSection>

          <SubpageSection id="plan-receipts" title="Plan receipts">
            <Body>
              When a plan lives in a git repository, Agendex reads the commits that came after it. A
              commit counts toward a plan when it changes a file the plan mentions and falls inside
              the plan&rsquo;s window, which runs from when the plan was written until a newer plan
              mentions at least half of its tracked files, or 30 days, whichever comes first.
            </Body>
            <Body>
              Landed means an attributed post-plan commit is on the default branch; it does not
              prove every task in the plan is complete. In progress means there are attributed
              commits or uncommitted changes in mentioned files, but no confirmed landing. With
              neither, a plan is stalled after 7 days or when a newer plan takes over; a recent plan
              is planned. Unavailable means the repository or git history cannot be read, or the
              plan has no trackable file mentions.
            </Body>
            <Body>
              Each receipt lists the mentioned files that changed, the ones nobody touched, and
              changes made outside the plan, with a confidence level. Receipts are computed on your
              machine from git, with no model calls. HEAD, local branches, and the default branch
              count; other remote branches are ignored. A commit timestamp in the same second but
              before the plan&rsquo;s exact creation time is possible evidence only and cannot
              establish a landing by itself. Confidence is low when no attributed commit is
              confirmed post-plan.
            </Body>
            <Body>
              Open a plan and expand <InlineCode>Receipt</InlineCode> to inspect the evidence and
              confidence reasons. In Cloud views, receipts require a matching locally indexed plan
              and a reachable, authenticated local Agendex API. Cloud sync alone does not compute
              git receipts on the server.
            </Body>
          </SubpageSection>

          <SubpageSection id="session-cost" title="Session cost">
            <Body>
              Expand <InlineCode>Session cost</InlineCode> in a plan to see observed usage for its
              whole session in the last 90 days. USD amounts are API-equivalent estimates, using
              provider-reported cost when available. They are not subscription charges or invoices.
              Every plan from the same session can show the same amount; do not add those amounts.
            </Body>
            <Body>
              Usage is available for Claude Code, Codex CLI, and Grok when the plan has a verified
              native session ID. Agendex never guesses a session from its workspace, title, or time.
              Claude Code plans need an explicit <InlineCode>sessionId</InlineCode> in their
              frontmatter; IDs guessed from filenames are insufficient. Reindex existing Claude
              plans after adding that metadata. Other agents show unavailable usage.
            </Body>
            <Body>
              Local mode reads native transcripts through the authenticated local API. Cloud mode
              reads only the plan owner&rsquo;s synced usage events, and only the owner can see
              session cost. Truncated sync snapshots cannot safely identify full session spend and
              show unavailable. Unknown model prices remain unknown; partial amounts exclude those
              records. Missing or older records outside the 90-day window are not included.
            </Body>
          </SubpageSection>

          <SubpageSection id="privacy" title="Privacy model">
            <Body>
              Agendex is local-first. Local plan data stays on your machine: no account, no
              telemetry, full source access. Cloud sync sends selected plan payloads to your Agendex
              account, and nothing becomes publicly visible unless you explicitly create a shared
              link.
            </Body>
            <Body>
              Synced plans carry provenance metadata — device ID, hostname, and local IP — so you
              can tell which machine a plan came from. Local IP reporting can be turned off in
              Account settings or with <InlineCode>AGENDEX_DISABLE_LOCAL_IP=1</InlineCode>.
            </Body>
            <Callout>
              Agendex is MIT-licensed open source, so you can read exactly what leaves your machine.
            </Callout>
          </SubpageSection>

          <SubpageSection id="cloud-sync" title="Cloud sync">
            <Body>
              Authenticate once and the daemon takes care of the rest. Login opens a browser OAuth
              flow; the CLI stores the token locally.
            </Body>
            <div className="max-w-[560px]">
              <CodeBlock>{'agendex login\nagendex start'}</CodeBlock>
            </div>
            <Body>
              While the daemon runs, file watchers and periodic rescans pick up new and edited
              plans. Each change is queued, deduplicated so only the latest version of a plan
              uploads, and skipped entirely if a content hash says nothing changed. Failed uploads
              retry with backoff. The cloud dashboard updates reactively — no manual refresh.
            </Body>
            <Body>
              <InlineCode>agendex sync</InlineCode> runs a one-shot scan and sync,{' '}
              <InlineCode>agendex sync --force</InlineCode> re-syncs everything ignoring the hash
              cache, and <InlineCode>agendex upload &lt;path&gt;</InlineCode> pushes a single
              Markdown file, for plans written outside any agent.
            </Body>
            <Callout>
              If you self-host the cloud stack, point the CLI at your deployment with{' '}
              <InlineCode>agendex login --url &lt;url&gt;</InlineCode>.
            </Callout>
          </SubpageSection>

          <SubpageSection id="activity-brief" title="Activity brief">
            <Body>
              In the dashboard, open the activity brief from the top bar or press{' '}
              <InlineCode>Cmd/Ctrl+Shift+B</InlineCode>. It groups recent plan activity and
              checklist progress since your last read, up to 7 days back; your first brief covers
              the past 24 hours. Open a listed plan for details, then mark the brief read when you
              are caught up.
            </Body>
            <Body>
              Synced checklist summaries keep cloud progress visible without loading every plan.
              Checked tasks describe the plan&rsquo;s checklist, not verified code completion. When
              local receipts are available, the brief also includes git landing evidence; the same
              local API requirements described under Plan receipts apply.
            </Body>
          </SubpageSection>

          <SubpageSection id="sharing" title="Sharing & collaboration">
            <Body>
              Signed in to the cloud, a team can review plans. Every plan can generate a scoped
              share link; recipients see that plan and nothing else.
            </Body>
            <FeatureList
              items={[
                'Scoped share links with optional password and expiry',
                'Comment threads on plans',
                'Tags, ordered collections, and plan history',
                'Up to five workspace members, access from any device',
              ]}
            />
            <SubHeading>Set a share link expiry</SubHeading>
            <Body>
              Open a cloud plan&rsquo;s share dialog, optionally set a password, and choose an
              expiry before creating the link: <InlineCode>Never</InlineCode> (the default), 1 day,
              7 days, or 30 days. Expired links stop granting access to the shared plan.
            </Body>
            <SubHeading>Order plans in a collection</SubHeading>
            <Body>
              Select a collection and use <InlineCode>Collection order</InlineCode> in the sort
              menu. Use a plan&rsquo;s <InlineCode>Move up</InlineCode> or{' '}
              <InlineCode>Move down</InlineCode> action, or focus its row and press{' '}
              <InlineCode>Alt+ArrowUp</InlineCode> or <InlineCode>Alt+ArrowDown</InlineCode>. The
              saved order belongs to that collection; a plan can have a different position in
              another collection. Choose a date or name sort to browse without changing the saved
              order.
            </Body>
          </SubpageSection>

          <SubpageSection id="pricing" title="Pricing">
            <Body>
              Agendex is free, with one edition: every feature is available whether you run it on
              your machine or self-host the cloud. It is not a trial, and no account is required.
              The only paid option is the hosted cloud, where we run the same software for you.
            </Body>
            <div className="grid gap-4 sm:grid-cols-2">
              <article className="rounded-[8px] border border-[var(--landing-border)] bg-[var(--landing-surface)] p-5">
                <h3 className="m-0 text-[18px] font-bold text-[var(--landing-text)]">
                  Free and open source
                </h3>
                <div className="mt-2 mb-4 text-[13px] text-[var(--landing-muted)]">
                  <span className="text-[20px] font-[740] text-[var(--landing-text)]">$0</span>
                </div>
                <FeatureList items={FREE_FEATURES} />
              </article>
              <article className="rounded-[8px] border border-[var(--landing-border-strong)] bg-[var(--landing-surface)] p-5">
                <h3 className="m-0 text-[18px] font-bold text-[var(--landing-text)]">
                  Hosted cloud
                </h3>
                <div className="mt-2 mb-4 text-[13px] text-[var(--landing-muted)]">
                  <span className="text-[20px] font-[740] text-[var(--landing-text)]">$7</span>
                  /month, or $69/year ($5.75/mo)
                </div>
                <FeatureList items={HOSTED_FEATURES} />
              </article>
            </div>
            <Callout>
              14-day money-back guarantee: if the hosted cloud is not a fit in your first 14 days,
              you get a full refund.
            </Callout>
          </SubpageSection>

          <SubpageSection id="cli-reference" title="CLI reference">
            <Body>
              Common commands for the <InlineCode>agendex</InlineCode> binary.{' '}
              <InlineCode>agendex help</InlineCode> prints the full list in your terminal;{' '}
              <InlineCode>agendex --version</InlineCode> prints the installed version.
            </Body>
            <div className="grid gap-6">
              {CLI_COMMANDS.map(([group, commands]) => (
                <div key={group}>
                  <h3 className="mb-2 mt-0 text-[13px] font-semibold text-[var(--landing-text)]">
                    {group}
                  </h3>
                  <div className="grid divide-y divide-[var(--landing-border-subtle)] overflow-hidden rounded-[8px] border border-[var(--landing-border)] bg-[var(--landing-surface)]">
                    {commands.map(([command, description]) => (
                      <div
                        key={command}
                        className="grid gap-2 p-3.5 sm:grid-cols-[minmax(200px,0.55fr)_minmax(0,1fr)] sm:items-baseline"
                      >
                        <code className="font-['SF_Mono','JetBrains_Mono',ui-monospace,monospace] text-[12.5px] font-semibold text-[var(--landing-accent)]">
                          {command}
                        </code>
                        <p className="m-0 text-[13px] leading-[1.6] text-[var(--landing-muted)]">
                          {description}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </SubpageSection>

          <SubpageSection id="mcp-server" title="MCP server">
            <Body>
              <InlineCode>agendex mcp</InlineCode> runs a read-only Model Context Protocol server
              over stdio. Agents you connect can search the plans every agent on this machine wrote,
              find plans that mention a file or have commits that changed it, and read each
              plan&rsquo;s receipt, so they check what was already planned before planning again. No
              login, cloud account, or running daemon is needed.
            </Body>
            <div className="max-w-[560px]">
              <CodeBlock>
                {'claude mcp add agendex -- agendex mcp\ncodex mcp add agendex -- agendex mcp'}
              </CodeBlock>
            </div>
            <Body>
              Results are scoped to the repository the server starts in. Clients that don&rsquo;t
              start servers in the project, such as Cursor, pass{' '}
              <InlineCode>--workspace &lt;dir&gt;</InlineCode>. The tools are{' '}
              <InlineCode>search_plans</InlineCode>, <InlineCode>get_plan</InlineCode>,{' '}
              <InlineCode>plans_for_file</InlineCode>, and <InlineCode>recent_plans</InlineCode>.
            </Body>
            <CodeBlock>{'agendex mcp --workspace /path/to/project'}</CodeBlock>
            <Body>
              Ask your agent to search for <InlineCode>auth &quot;refresh token&quot;</InlineCode>,
              read a returned plan ID, find plans for <InlineCode>src/auth.ts</InlineCode>, or list
              recent plans with <InlineCode>since: "7d"</InlineCode>. Tools accept a workspace
              override; search and get also accept <InlineCode>all_workspaces: true</InlineCode>. An
              absolute file path selects that file&rsquo;s repository. Lists return 10 results by
              default (maximum 50); plan reads return up to 60,000 characters by default (maximum
              200,000 via <InlineCode>max_chars</InlineCode>).
            </Body>
            <a
              href={`${GITHUB_URL}/blob/main/packages/cli/README.md#use-agendex-from-your-agents-mcp`}
              target="_blank"
              rel="noopener noreferrer"
              className="landing-action landing-action--secondary landing-action--compact w-fit"
            >
              Full MCP tool reference and client configuration
            </a>
          </SubpageSection>

          <SubpageSection id="agent-hooks" title="Agent hooks">
            <Body>
              <InlineCode>claude-code</InlineCode> waits for decisions in the local dashboard’s
              Reviews queue before allowing ExitPlanMode. Read the snapshot, then approve, request
              changes, reject, or cancel. Approval applies only to that exact revision; source
              edits, timeout and disconnection invalidate it. <InlineCode>codex</InlineCode> Stop
              remains an unsupported preview integration, and Pi commands are manual. The queue uses
              the existing local API token and is available from another device that can reach this
              app.
            </Body>
            <div className="max-w-[560px]">
              <CodeBlock>
                {
                  'agendex hooks status\nagendex hooks install claude-code\nagendex review-plan --file ./plan.md\nagendex hooks uninstall all'
                }
              </CodeBlock>
            </div>
            <Body>
              Agendex only manages its own hook entries — installing and uninstalling never touches
              hooks you configured yourself.
            </Body>
            <SubHeading>Plan capture hooks</SubHeading>
            <Body>
              Agents whose plans are transient can pipe their hook JSON into{' '}
              <InlineCode>capture-plan</InlineCode>. The capture bridge accepts{' '}
              {CAPTURE_PLAN_AGENTS.map((agent, index) => (
                <span key={agent}>
                  {index > 0 && (index === CAPTURE_PLAN_AGENTS.length - 1 ? ', and ' : ', ')}
                  {agent}
                </span>
              ))}
              . Augment and iFlow CLI are capture-only integrations rather than selectable automatic
              adapters. Command Code also has a durable{' '}
              <InlineCode>~/.commandcode/plans</InlineCode> adapter; capture-plan remains available
              for hook payloads.
            </Body>
            <div className="max-w-[560px]">
              <CodeBlock>
                {'agendex capture-plan --agent antigravity < hook-payload.json'}
              </CodeBlock>
            </div>
            <Body>
              Captured plans are written to <InlineCode>~/.agendex/plans/hooks/</InlineCode>. Only
              explicit plan fields and known plan artifact paths are accepted; conversation
              transcripts and tool output are not imported. When a payload supplies a session ID,
              the captured plan keeps it for session lineage; capture does not invent a missing ID.
            </Body>
          </SubpageSection>

          <SubpageSection id="self-hosting" title="Self-hosting">
            <Body>
              The local server and dashboard run entirely on your machine — clone the repo, run
              locally, and keep full control over your data. The local API server listens on port{' '}
              <InlineCode>4890</InlineCode> by default (override with <InlineCode>PORT</InlineCode>
              ).
            </Body>
            <Body>
              You can also self-host the full cloud stack — Convex backend, GitHub OAuth, and the
              dashboard — for free, with every feature, and point the CLI at it with{' '}
              <InlineCode>agendex login --url &lt;url&gt;</InlineCode>. The step-by-step guide lives
              in the repository.
            </Body>
            <a
              href={`${GITHUB_URL}/blob/main/docs/self-hosting.md`}
              target="_blank"
              rel="noopener noreferrer"
              className="landing-action landing-action--secondary landing-action--compact w-fit"
            >
              <GitHubIcon size={14} />
              Self-hosting guide on GitHub
            </a>
          </SubpageSection>
        </div>
      </div>
    </SubpageShell>
  );
}
