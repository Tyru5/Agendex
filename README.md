# Agendex

Agendex indexes and explores plans and sessions produced by coding agents across your local machine, with optional cloud sync and collaboration features.

## Monorepo Layout

Agendex is a Bun workspaces monorepo:

- `packages/shared` - shared domain logic, types, config, scanning, watcher, setup helpers, and daemon status helpers
- `packages/app` - local API server (`@agendex/app`, Hono) that also serves the built dashboard
- `packages/web` - shared React/web UI package used by the dashboard
- `packages/cloud` - the dashboard client (`@agendex/cloud`) and the Convex backend for cloud features: auth, sync, sharing, comments, and hosted billing
- `packages/cli` - CLI (`agendex-cli`) for login, sync, daemon, and status workflows
- `packages/desktop` - Electron app with an embedded local API and app-owned cloud sync worker

## Features

Agendex is free and open source, and every feature is available to everyone. You can run the local app, the desktop app, and the CLI on your own machine, and self-host the cloud stack (`packages/cloud`) with your own Convex deployment. The only paid offering is the optional hosted cloud, where Agendex runs that stack for you.

### On your machine (no account)

- Local plan indexing, full-text search, and automatic low-value plan hiding (empty files, code dumps, logs, prompt-only artifacts, and other non-plans)
- Live file watching with a polling fallback, and live dashboard updates over a WebSocket
- Offline-aware client that surfaces a backend-unreachable state and recovers automatically
- Agent and workspace filtering, folders, pins, unread markers, split view, and a technology dependency chart
- Plan creation, uploads, and editing: new plans are written as Markdown files, and edits rewrite plans you created or plans from writable adapters
- Activity brief with recent plan updates, checklist progress, and git landing evidence
- Session cost: observed USD API-equivalent usage estimates for verified Claude Code, Codex CLI, and Grok sessions, with shared-session and unknown-price disclosures
- Cross-agent [comparison and handoff](docs/cross-agent-handoff.md): workspace-scoped suggestions with matching evidence, Markdown context export, and reviewable commands for installed Codex and Claude Code CLIs
- [Changes since last read](docs/changes-since-last-read.md): compare a plan's title and body with the exact revision previously opened, independently of unread badges
- [Live plan approval](docs/plan-approval-gates.md): review Claude Code ExitPlanMode snapshots or manually submitted files through the local Reviews queue
- Plan receipts: what happened in git after each plan (attributed commits, planned vs. unplanned file changes, whether it landed on the default branch) with a planned, in progress, landed, stalled, or unavailable status; for unlanded plans, a resume check shows mentioned files later work changed or deleted, and the cross-agent handoff export starts with what is done, what is left, and what changed since the plan
- File provenance: search `file:src/auth.ts` in the dashboard or run `agendex why src/auth.ts` to find plans that mentioned or changed a file; cloud lookup uses synced mentions, and source links show related-plan counts
- Advisory plan checks in the viewer for missing or ambiguous file references, verification steps, and acceptance criteria
- Read-only [MCP server](packages/cli/README.md#use-agendex-from-your-agents-mcp) for coding agents to search local plans and inspect receipts, without a cloud account or daemon
- Local API with token-based auth, adapter selection, rescanning, and custom plan source directories
- Guided product tour on first visit, replayable from the top bar or Settings → Account
- No Convex or Stripe required

### Cloud (signed in; hosted or self-hosted)

- GitHub/Google sign-in and a cloud dashboard reachable from any device
- Cloud sync via CLI, daemon, or the desktop app, with hash-based skip for unchanged plans, a real-time upload queue with retries, and automatic low-value pruning on the cloud side
- Automatic Git repository, branch, and commit detection during sync/upload, plus branch, commit, and pull-request links in dashboard and shared plan views
- Shareable plan links with optional password and expiry, comment threads, tags, collections with their own reorderable plan order, and plan history (the newest 100 versions per plan, plus your last-read baseline)
- Workspace members, daemon status/cleanup, and [team review requests](docs/team-review-requests.md) with assigned workspace reviewers, revision-bound decisions, and an in-app inbox
- Plannotator sync and daemon-mediated request-changes write-back

Self-hosted deployments leave `BILLING_ENABLED` unset, so every signed-in user gets every cloud feature with no subscription. The hosted Agendex cloud sets it and charges for the account as a whole; there are no per-feature tiers.

The Electron app starts its cloud sync worker automatically after desktop sign-in when no
CLI daemon is already running. The worker uses the encrypted desktop session, requires no
separate CLI login, and stops with the Electron application. Existing CLI daemons remain
independently owned and are never stopped by desktop logout or shutdown.

For usage instructions, see the in-app **Docs** entries for **Plan search**, **Plan receipts**, **Session cost**,
**Activity brief**, **Sharing & collaboration**, and **MCP server**.

## Adapter Status

Agendex currently has **23 implemented adapters**. Twenty-two use durable plan artifacts or
explicit Plan-mode session state; Continue is retained as an experimental session adapter:

- `antigravity`
- `claude-code`
- `codebuddy`
- `codex`
- `commandcode`
- `cursor`
- `droid`
- `gemini-cli`
- `github-copilot`
- `grok`
- `junie`
- `kilo`
- `kimi-cli`
- `kiro-cli`
- `mux`
- `omp` (oh-my-pi)
- `opencode`
- `oh-my-opencode`
- `plannotator`
- `qwen-code`
- `t3-code`
- `windsurf`
- `continue` (experimental; requires explicit Plan-mode evidence)

`plannotator` is implemented but not default-enabled in the local app. CLI sync and daemon workflows auto-enable it when a cloud login target is configured; set `AGENDEX_PLANNOTATOR_SYNC=0` to opt out or `AGENDEX_PLANNOTATOR_SYNC=1` to force it on.

Unsupported catalog entries are retained for ecosystem tracking but are hidden from adapter selection
and cannot be enabled. Stock OpenCode session plans and Oh My OpenCode Markdown plans are separate
adapters.

The `t3-code` adapter indexes [T3 Code](https://github.com/pingdotgg/t3code) proposed plans. T3 Code
keeps no plan files; plans are rows in its local SQLite projection database
(`~/.t3/userdata/state.sqlite`, or `~/.t3/dev/state.sqlite` for dev servers). The adapter reads that
database read-only, honoring `T3CODE_HOME`, and attributes each plan to the T3 project workspace,
branch, and worktree.

The `omp` adapter indexes [omp (oh-my-pi)](https://omp.sh/docs/plan) Plan-mode draft artifacts stored
inside omp session directories (`~/.omp/agent/sessions/**/local/*-plan.md`), honoring omp's
`PI_CODING_AGENT_SESSION_DIR`, `PI_CODING_AGENT_DIR`, and `XDG_DATA_HOME` overrides.

File adapters honor the agents' documented roots and these optional path-list overrides (use the
platform path delimiter): `AGENDEX_ANTIGRAVITY_PLAN_DIRS`, `AGENDEX_CODEBUDDY_PLAN_DIRS`,
`AGENDEX_COMMAND_CODE_PLAN_DIRS`, `AGENDEX_DROID_PLAN_DIRS`, `AGENDEX_GEMINI_CLI_PLAN_DIRS`,
`AGENDEX_GITHUB_COPILOT_PLAN_DIRS`, `AGENDEX_JUNIE_PLAN_DIRS`, `AGENDEX_KILO_PLAN_DIRS`,
`AGENDEX_KIMI_CODE_PLAN_DIRS`, `AGENDEX_KIRO_PLAN_DIRS`, `AGENDEX_MUX_PLAN_DIRS`,
`AGENDEX_QWEN_CODE_PLAN_DIRS`, and `AGENDEX_WINDSURF_PLAN_DIRS`.

Agents with transient or hook-only plans can send their hook JSON payload to the durable local spool:

```bash
agendex capture-plan --agent antigravity < hook-payload.json
```

The capture command accepts `antigravity`, `augment`, `commandcode`, `gemini-cli`, and `iflow-cli`.
It copies only explicit plan fields or known plan paths into `~/.agendex/plans/hooks/`; it never imports
the transcript path from a hook payload. Command Code also has a durable file adapter for
`~/.commandcode/plans/*.md`; capture-plan remains available for hook-based workflows.

## Quick Start (Cloud CLI)

Install the published CLI with the one-line installer:

```bash
# macOS / Linux
curl -fsSL https://agendex.dev/install.sh | bash
```

```powershell
# Windows (PowerShell)
irm https://agendex.dev/install.ps1 | iex
```

Then authenticate, choose which agents to index, and start syncing:

```bash
agendex login
agendex configure
agendex start
```

You can also install directly with `npm install -g agendex-cli`, `pnpm add -g agendex-cli`, `yarn global add agendex-cli`, or `bun install -g agendex-cli`. Installer flags are documented in [`packages/cli/README.md`](./packages/cli/README.md).

## Quick Start (Local)

### 1. Install dependencies

```bash
bun install
```

### 2. Start server and client

Run these in separate terminals:

```bash
# Local API server (http://localhost:4890)
bun run dev

# Dashboard client with HMR (http://agendex.localhost:5174)
bun run dev:client
```

Or run `bun run build` once and open `http://localhost:4890`, where the API server serves the built dashboard.

### 3. Connect with your token

On server startup, Agendex prints a local auth token. Choose **Connect a running dashboard** on the landing page and paste it; a stored token opens the dashboard directly next time. A setup link of the form `http://localhost:4890/#token=<token>` connects without pasting.

## Adapter Selection

On first server startup, Agendex prompts for enabled adapters and stores the result in the shared config file (see [Configuration and Environment](#configuration-and-environment) for prod vs dev paths).

In non-interactive environments, Agendex auto-enables default adapters.

Re-open adapter selection:

```bash
bun run dev -- --configure-adapters
bun run --cwd ./packages/app start -- --configure-adapters
```

## Custom Plan Sources

Agendex also scans:

- User-created fallback plans in `<config-dir>/plans/`
- Project-local plan directories discovered as `.sisyphus/plans` and `@plans`
- User-configured custom plan directories

Manage custom directories from the local app's plan sources dialog, the local API, or the CLI:

```bash
bun run cli -- add-dir ~/path/to/plans
bun run cli -- add-dir ~/path/to/plans --live
bun run cli -- list-dirs
bun run cli -- remove-dir ~/path/to/plans
```

`--live` notifies a running local server so it scans and watches the new directory immediately.

## Useful Commands

From repo root:

```bash
bun run dev                 # run the local API server (@agendex/app) on :4890
bun run dev:client       # run the dashboard client on :5174
bun run build               # build the dashboard client the API server and desktop serve
bun run build:cloud         # deploy Convex and build the hosted dashboard
bun run desktop:dev         # run Electron with renderer HMR
bun run desktop:build       # build the dashboard client and Electron bundles
bun run desktop:dist:mac    # build an unsigned macOS package
bun run desktop:dist:win    # build an unsigned Windows package

bun run cli:start           # start cloud sync daemon
bun run cli:login           # browser login using https://app.agendex.dev
bun run cli:login --url https://example.com
bun run cli:login --dev     # login using dev config dir (~/.agendex-dev) + dev default site URL
bun run cli:open            # open the Agendex web app in your default browser
bun run cli:open --url https://example.com
bun run cli:view https://app.agendex.dev/shared/<token>
bun run cli:logout          # clear stored cloud token
bun run cli:configure       # select which agents/adapters to index
bun run cli:hooks -- status            # show Claude Code, Codex, and Pi hook status (flags preview-only hooks)
bun run cli:hooks -- install <agent|all>   # install Claude approval gate or Pi extension (Codex Stop remains unsupported --preview)
bun run cli:hooks -- uninstall <agent|all> # remove managed Agendex hook entries
bun run cli:review-plan --file ./plan.md  # wait for review in the authenticated local Reviews queue
bun run cli -- capture-plan --agent <agent> < hook-payload.json
bun run cli:sync            # one-shot cloud sync
bun run cli:sync --force    # re-sync all plans, ignoring cache
bun run cli:upload ~/path/to/plan.md          # upload a single Markdown plan to the cloud
bun run cli:upload ~/path/to/plan.md --agent codex  # override the plan's agent label
bun run cli:upload ~/path/to/plan.md --open   # upload and open the plan in the browser
bun run cli:download <query>                  # download a cloud plan by id, name, or name + agent
bun run cli:download "Add auth" --agent claude-code --format md
bun run cli:download "Add auth" --force    # overwrite an existing destination file
bun run cli:browse                            # interactively select, view, save, or open a cloud plan
bun run cli:browse --agent claude-code
bun run cli -- mcp                           # serve local plans + receipts to coding agents over MCP (stdio)
bun run cli:stop            # stop daemon
bun run cli:cleanup         # interactively remove cloud daemon records
bun run cli:cleanup --stale
bun run cli:status          # print current local/cloud config state
bun run cli:upgrade         # upgrade the globally installed CLI
# Append `--dev` to any `cli:*` script to use ~/.agendex-dev (see packages/cli README)

bun run changeset           # create a release note for agendex-cli
bun run version-packages    # apply pending Changesets versions
bun run build:cli:release   # generate packages/cli/.release
bun run pack:cli:dry-run    # inspect the generated npm tarball
bun run smoke:cli:release   # smoke-test the packed CLI under Node

bun run fmt                 # oxfmt
bun run fmt:check
bun run lint
bun run lint:fix
bun run check
bun run check:fix
bun test                    # run Bun's built-in test runner

bun run ci:local            # host checks plus the safe act workflow; never publishes
bun run ci:local:quick      # quick host checks plus the quick act workflow
bun run ci:local -- --release 1.2.3  # also validate desktop release readiness
```

Live Claude approvals, cross-device access, revision checks, timeouts, and agent limitations are documented in [plan approval gates](docs/plan-approval-gates.md).

## Local CI/CD

In addition to GitHub Actions, you can run the same release-readiness checks locally through
[`scripts/local-ci.sh`](./scripts/local-ci.sh). The script validates the current worktree directly
and then executes [`.act/workflows/local-ci.yml`](./.act/workflows/local-ci.yml) with
[`act`](https://github.com/nektos/act) in an isolated Linux container.

GitHub Actions continues to run the hosted pipelines:

- [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) — PR/main CLI verification and Changeset checks
- [`.github/workflows/changesets.yml`](./.github/workflows/changesets.yml) — Changesets release PR on `main`
- [`.github/workflows/publish-cli.yml`](./.github/workflows/publish-cli.yml) — npm publish for `agendex-cli`
- [`.github/workflows/desktop-build.yml`](./.github/workflows/desktop-build.yml) — unsigned desktop CI builds
- [`.github/workflows/desktop-release.yml`](./.github/workflows/desktop-release.yml) — signed desktop release
- [`.github/workflows/ui-release.yml`](./.github/workflows/ui-release.yml) — signed remote UI channel publish

The isolated run needs `act`, GNU or BSD `tar` for the worktree snapshot, and a running
Docker-compatible container daemon. On macOS, `tar` is built in. Install `act` with `brew install act`
and start Docker Desktop. The first act run downloads its runner image and is slower than subsequent runs.

### Running local validation

```bash
# Complete CI/CD validation (default)
bun run ci:local

# Faster feedback: frozen install, formatting, lint, and tests only
bun run ci:local:quick

# Complete validation plus desktop release-readiness checks
bun run ci:local -- --release 1.2.3

# Reuse the host dependency installation (the isolated act run still installs dependencies)
bun run ci:local -- --skip-install

# Run only the direct host checks when Docker/act is intentionally unavailable
bun run ci:local -- --skip-act

# Show every option
scripts/local-ci.sh --help
```

The full validation performs the following checks in order:

1. Installs dependencies with `bun install --frozen-lockfile`.
2. Requires a Changeset when CLI/shared changes differ from `origin/main`.
3. Checks repository formatting/lint and the CLI release surfaces.
4. Runs the complete Bun test suite.
5. Builds the dashboard client.
6. Builds the desktop application and packages an unsigned native artifact on macOS or Windows.
7. Builds the Node-compatible CLI release artifact, dry-runs its npm package, and smoke-tests it.
8. Generates a temporary unsigned desktop UI release bundle and verifies its manifest and archive.
9. Runs the same selected mode again through the act-only workflow in an isolated Linux runner.

The act workflow lives under `.act/workflows`, outside GitHub's `.github/workflows` discovery path,
so GitHub never schedules it. The wrapper snapshots all tracked and unignored worktree files into a
temporary Git repository before mounting it into act; ignored credentials, dependencies, and build
output are excluded. The workflow receives no publishing credentials and invokes the validation
script with recursion disabled. The overall command is validation-only: it never publishes npm
packages, pushes tags, uploads assets, or creates GitHub releases. Temporary UI release artifacts
are deleted automatically. A local unsigned UI bundle warning is expected because installed desktop
applications reject unsigned manifests. Production signing remains part of the official release
process.

Pass `--release <version>` before creating an official desktop release. This validates release
metadata and, for a stable release, confirms that the download page already advertises that version.
It does not modify the version or trigger the release.

Native packaging remains host-specific: macOS produces the unsigned universal DMG/ZIP, Windows
produces and verifies the unsigned setup/portable executables and smoke-tests the packaged daemon,
and Linux performs the desktop build without packaging. Matching the full two-runner desktop matrix
therefore requires running `bun run ci:local` on both macOS and Windows; act cannot emulate those
native packaging toolchains. The official release workflow remains the final signed cross-platform
check.

See [`docs/desktop-release.md`](./docs/desktop-release.md) for the release runbook and
[`docs/code-signing.md`](./docs/code-signing.md) for signing configuration.

The published CLI is Node-compatible and can be installed with `curl -fsSL https://agendex.dev/install.sh | bash` or directly with `npm`, `pnpm`, `yarn`, or `bun`. The default `agendex login` target is `https://app.agendex.dev`. For self-hosted logins, use `agendex login --url <site>` or `bun run cli:login -- --url <site>`. For a separate dev config directory and dev default login URL, use `agendex --dev ...` or `AGENDEX_DEV=1` (documented in [`packages/cli/README.md`](./packages/cli/README.md)).

For saved read comparisons, see [Changes since last read](docs/changes-since-last-read.md).

## Local API

Server routes are under `/api/v1` and require `Authorization: Bearer <token>`.

The local API server listens on `127.0.0.1` only; set `AGENDEX_HOST` to bind another interface (for example a tailnet IP). Cross-origin browser calls are answered only for the same origin and the dev clients (`http://agendex.localhost:5174`, `http://app.agendex.localhost:5174`); add more with `AGENDEX_CORS_ORIGINS` (comma-separated). The served client sends a Content-Security-Policy; add `connect-src` hosts such as a self-hosted Convex URL with `AGENDEX_CSP_CONNECT_SRC`. The token is printed only when first generated; afterwards read `token` from `~/.agendex/config.json`, which is written owner-only (`0600`). A config file that is not valid JSON is moved to `config.json.corrupt-<timestamp>` instead of being overwritten.

Key endpoints:

- `GET /api/v1/health`
- `GET /api/v1/plans` (`agent`, `workspace`, `q`, `sort`, `limit`, `offset`). With `q`, a plan
  matches only when every term (whitespace-separated; `"quoted phrase"` counts as one) appears,
  case-insensitively, in its title, content, file path, workspace, or agent. Results come back in
  relevance order unless `sort=updatedAt|createdAt|title` is set. To refresh the same page, send
  its `ETag` in `If-None-Match` with the same authorization. An unchanged response returns `304`
  with no body. Otherwise the server returns the full page and its new `ETag`.
- `GET /api/v1/plans/:id`
- `GET /api/v1/plans/:id/raw`
- `GET /api/v1/plans/:id/session-cost` -> `{ sessionCost }`: observed session usage for the last
  90 days, joined only by a verified native session ID. `status: unavailable` explains missing,
  conflicting, or unverified identity and missing usage. `costUsd` is `null` when every record has
  unknown pricing; `pricing: partial` means the amount excludes unpriced records. This whole-session
  USD API-equivalent estimate is not individual plan spend or an invoice. Multiple plans may show
  the same session amount; never add those amounts together.
- `GET /api/v1/file-plans` (`path` required; `workspace` or `allWorkspaces=true`, `limit=1..100`, `offset` optional)
  returns newest-first plan summaries that mention a file or have attributed commits that changed
  it. Relative paths resolve from the workspace or server directory; `allWorkspaces=true` searches
  relative paths across indexed repositories and cannot be combined with `workspace`.
- `POST /api/v1/file-plan-counts` (up to 20 `paths`; optional `workspace` or `allWorkspaces`)
  returns `{ counts: [{ path, count, exact }] }` using the same file attribution and workspace rules.
- `GET /api/v1/plans/:id/check` returns advisory findings for missing or ambiguous file references,
  verification steps, acceptance criteria, and file counts. Missing paths may be intended new files;
  checks do not approve a plan. `404` for unknown or hidden plans.
- `GET /api/v1/hidden-plans` — authenticated local recovery summaries (no content), paginated with
  `limit=1..100` and nonnegative `offset`; includes classifier reasons/signals and manually restored
  plans. `hiddenCount` counts only currently hidden plans.
- `GET /api/v1/hidden-plans/:id` — intentional authenticated inspection of a hidden or locally restored
  plan, including content and advisory checks. Plans that remain hidden are excluded from normal
  list/search/raw/MCP endpoints; restored plans become visible there.
- `PUT /api/v1/hidden-plans/:id/override` — `{ "restore": true }` restores visibility via the existing
  manual value override; `{ "restore": false }` reclassifies automatically. The override persists in
  local config across scans without editing source files. Unknown or stale sources return `404`.
- `POST /api/v1/plans/:id/read` verifies the displayed revision, returns its previous `{ baseline, reason }`, and remembers the current revision; stale content returns `409`. `DELETE /api/v1/plans/:id/read` forgets the baseline. See [read comparisons](docs/changes-since-last-read.md) for request fields and retention limits.
- `GET /api/v1/plans/:id/receipt` -> `{ receipt }`: commits attributed to the plan, file groups
  (changed, untouched, missing, ambiguous, unplanned, uncommitted), status (`planned`,
  `in-progress`, `landed`, `stalled`, `unavailable`), confidence, and reasons. Computed locally
  from git history, no LLM. Only commits on local branches, HEAD, and the default branch
  (`origin/HEAD`, else `main`, `master`, or `trunk`) count; other remote branches are ignored.
  Attribution ends at 30 days or when a newer plan mentions at least half of the earlier plan's
  tracked files. `landed` requires an attributed post-plan commit on the default branch, not
  completion of every task. A commit timestamp within the plan's creation second but before its
  exact creation time is uncertain evidence and cannot establish a landing by itself. Confidence
  is low when no attributed commit is confirmed post-plan. `unavailable` covers missing repository
  access, unreadable git history, or no trackable file mentions.
  Explicit `./` and `../` file mentions use the plan file's directory when it is inside the
  workspace, including after the mentioned file is deleted. For example, a plan at
  `packages/a/plans/task.md` uses `../../shared/util.ts` to reference `packages/shared/util.ts`;
  `../shared/util.ts` instead references `packages/a/shared/util.ts`. An absolute path inside
  the repository also works. Without a usable plan directory, `../` uses the workspace.
  `404` for unknown or hidden plans.
- `GET /api/v1/receipts` (`ids=a,b` optional) -> `{ receipts: { [planId]: summary } }` with
  status, confidence, changed/mentioned file counts, commit count, and landing time for every
  indexed plan (or just the listed ids).
- `GET /api/v1/agents`
- `GET /api/v1/open-in/agent-clis` -> `{ apps: [{ id, label }] }`: installed Codex and Claude Code CLIs available for preparing handoff commands; returns an empty list on Windows. Detection does not launch a CLI.
- `GET /api/v1/review-sessions` lists live and retained review snapshots; `POST /api/v1/review-sessions` creates a request.
- `POST /api/v1/review-sessions/:id/decision` submits the snapshot revision and decision; feedback is required for changes or rejection.
- `POST /api/v1/review-sessions/:id/heartbeat`, `/ack`, and `/cancel` coordinate the waiting client and review lifecycle. See [plan approval gates](docs/plan-approval-gates.md) for input requirements and limits.
- `POST /api/v1/rescan`
- `GET /api/v1/plan-sources`
- `POST /api/v1/plan-sources` with `{ "path": "/path/to/plans" }`
- `DELETE /api/v1/plan-sources` with `{ "path": "/path/to/plans" }`
- `POST /api/v1/plans` with `{ "agent", "title", "content" }` writes a new plan file for an indexed agent (into that agent's plan directory when it is writable, otherwise into the config directory's `plans/`) and returns it with `201`. Plans you create are never hidden by the low-value classifier.
- `PATCH /api/v1/plans/:id` (or `PUT`) with `{ "content" }` rewrites a plan you created or one from a writable adapter; other plans return `403`.

WebSocket updates (the dashboard subscribes in local mode):

- `GET /api/v1/ws?token=<token>`

## Configuration and Environment

Local config (from `@agendex/shared`, used by the local API and the CLI):

- **Prod (default):** `~/.agendex/config.json`
- **Dev:** `~/.agendex-dev/config.json` when `AGENDEX_DEV=1` is set in the process environment (the CLI also accepts a `--dev` flag; see [`packages/cli/README.md`](./packages/cli/README.md))
- **Override:** `AGENDEX_CONFIG_DIR=/custom/path`

The same config directory also contains CLI/runtime files such as `daemon.pid`, `sync-cache.json`, `plannotator-writebacks-delivered.json`, `plan-read-snapshots.json`, and the `plans/` fallback directory.

Config fields:

- `token` (local API auth token)
- `cloudToken` and `convexUrl` (after CLI login)
- `deviceId` (cloud daemon identity)
- `enabledAdapters`
- `customPlanDirs`
- `planValueOverrides` (local plan IDs explicitly restored through the recovery UI)

Common environment variables:

- Local API server:
  - `PORT` (default `4890`)
  - `AGENDEX_HOST` (bind address, default `127.0.0.1`)
  - `AGENDEX_CORS_ORIGINS` (comma-separated extra allowed browser origins)
  - `AGENDEX_CSP_CONNECT_SRC` (extra CSP `connect-src` sources for the served client)
  - `AGENDEX_TOKEN` (override generated local token)
  - `AGENDEX_DEV=1` (use `~/.agendex-dev/` for shared config; align with `agendex --dev` when running both server and CLI)
  - `AGENDEX_CONFIG_DIR` (override the config directory)
  - `VITE_ALLOWED_HOSTS` (comma-separated extra Vite allowed hosts)
- CLI (see `packages/cli/README.md` for full list):
  - `AGENDEX_DEV=1` or `agendex --dev` - dev config directory and dev default login URL
  - `AGENDEX_CONFIG_DIR` - override the config directory
  - `AGENDEX_SITE_URL` - override login and `agendex open` site URL
  - `AGENDEX_DISABLE_BROWSER=1` - skip launching the browser for `login` and `open` (URL is still printed)
  - `AGENDEX_TOKEN` - override local token read from config
  - `AGENDEX_REVIEW_URL` - existing HTTP(S) server origin for waiting plan-review commands (default `http://127.0.0.1:4890`; overridden by `--server`)
  - `AGENDEX_PLANNOTATOR_SYNC=0|1` - disable or force Plannotator sync/write-back polling
  - `AGENDEX_LIVE_SESSION_POLL_MS` - Plannotator live-session poll interval (daemon; `0` disables)
  - `AGENDEX_SYNC_RESCAN_INTERVAL_MS` - safety-net rescan interval (daemon; `0` disables)
  - `AGENDEX_WATCHER_REFRESH_INTERVAL_MS` - watch-path rediscovery interval (daemon; `0` disables)
  - `AGENDEX_DISABLE_LOCAL_IP=1` - omit local IP from sync provenance metadata
  - `AGENDEX_DISABLE_GIT_CONTEXT=1` - omit Git repository, branch, and commit context from sync/upload metadata
- Dashboard client:
  - `VITE_CONVEX_URL`
  - `VITE_CONVEX_SITE_URL`
  - optional `VITE_APP_URL`
- Cloud backend/auth:
  - `SITE_URL`
  - `APP_URL`
  - `BETTER_AUTH_BASE_URL` - optional public auth origin override for proxied/tunneled deployments
  - `BETTER_AUTH_SECRET`
  - `BETTER_AUTH_ENVIRONMENT=production|development` - defaults to production; local origins are enabled only by the explicit `development` value
  - `BETTER_AUTH_TRUSTED_ORIGINS` - required in production; comma-separated exact owned origins with no wildcards, paths, queries, or hashes
  - `GITHUB_CLIENT_ID`
  - `GITHUB_CLIENT_SECRET`
  - `GOOGLE_CLIENT_ID`
  - `GOOGLE_CLIENT_SECRET`

`CONVEX_SITE_URL` is provided by Convex. Read it in backend code, but do not try to set it with `convex env set`.
When the local Convex site is exposed through a stable same-origin proxy, set
`BETTER_AUTH_BASE_URL` to that public application origin so OAuth callbacks do
not point at Convex's private loopback URL.

- Cloud billing (only when `BILLING_ENABLED=1`, which the hosted deployment sets; unset, every signed-in user gets every feature):
  - `BILLING_ENABLED`
  - `STRIPE_SECRET_KEY`
  - `STRIPE_WEBHOOK_SECRET`
  - `STRIPE_MONTHLY_PRICE_ID`
  - `STRIPE_YEARLY_PRICE_ID`

## Cloud Development

The cloud stack can run locally without a Convex account. Start an isolated local backend in anonymous agent mode and leave it running:

```bash
cd packages/cloud
CONVEX_AGENT_MODE=anonymous npx convex dev
```

On first startup, Convex writes `packages/cloud/.env.local` with local client and site URLs. In another shell, configure the local deployment:

```bash
cd packages/cloud
CONVEX_AGENT_MODE=anonymous npx convex env set BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
CONVEX_AGENT_MODE=anonymous npx convex env set SITE_URL http://agendex.localhost:5174
CONVEX_AGENT_MODE=anonymous npx convex env set APP_URL http://agendex.localhost:5174
CONVEX_AGENT_MODE=anonymous npx convex env set BETTER_AUTH_ENVIRONMENT development
CONVEX_AGENT_MODE=anonymous npx convex env set BETTER_AUTH_TRUSTED_ORIGINS http://agendex.localhost:5174,http://app.agendex.localhost:5174
```

Then start the local API and the dashboard client in separate terminals from the repo root:

```bash
bun run dev
```

```bash
bun run dev:client
```

This gives you:

- Local Convex API on `http://127.0.0.1:3210`
- Local Convex HTTP/auth routes on `http://127.0.0.1:3211`
- Local API on `http://localhost:4890`
- Dashboard Vite client on `http://agendex.localhost:5174`
- `/api` requests from the dashboard client proxied to the local API on `:4890`

The landing, dashboard, and sign-in pages work without OAuth credentials, but login is GitHub/Google OAuth only. To complete a local login, configure the matching client ID/secret as Convex deployment environment variables and use `http://127.0.0.1:3211/api/auth/callback/github` or `http://127.0.0.1:3211/api/auth/callback/google` as the OAuth callback. Stripe variables are only needed for billing flows.

For self-hosting, production auth setup, and maintainer-level billing notes, see [docs/self-hosting.md](./docs/self-hosting.md).

## License

Agendex is available under the [MIT](./LICENSE) license. That covers the whole repository, including `packages/cloud`.

### Recover classifier-filtered plans

Open **Hidden plans** in the local dashboard sidebar, even when no visible plans remain. Select a
summary to inspect content, classifier reasons/signals, and advisory checks, then restore it or undo a
previous restore. The same recovery panel is available under **Plan sources and recovery**. Visibility
and counts update after recovery. Undo uses the current automatic assessment; an improved plan can
remain visible. Cloud sync prunes low-value content, so cloud recovery requires the source device and a
subsequent sync. Existing published copies are not revoked by changing local visibility.
