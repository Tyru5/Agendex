# agendex-cli

## 5.15.1

### Patch Changes

- a735020: Speed up file plan counts by looking up each repository once per batch.
- a735020: Speed up background usage scans by checking transcript modification times in small batches.
- a735020: Sync the batch of changed files without rebuilding every plan's payload for each file save.
- a735020: Speed up `agendex browse` when later pages link previously separate groups of duplicate plans.
- a735020: Speed up `agendex browse` by reusing the cloud connection between pages when the server allows it.
- a735020: Reduce data transfer while `agendex review-plan` waits for approval from a local server that supports compact heartbeat replies.
- a735020: Speed up indexing when several plan directories are configured for CodeBuddy, Droid, Junie or Kilo.
- a735020: Speed up Continue scans by reading the session index only for conversations that contain a plan.
- a735020: Calculate how many plans share a session faster in large local libraries.
- a735020: Speed up file updates by skipping Cursor workspace discovery for files that don't end in `.plan.md`.
- a735020: Avoid uploading the same plan edit twice when the daemon's file watcher or safety scan queues it again during an upload.
- a735020: `agendex start` now recognizes its background supervisor and worker even when the CLI path does not contain `agendex`, avoiding a 30-second startup timeout.
- a735020: Speed up indexing Claude Code plans with many blank lines and no closing frontmatter delimiter.
- a735020: Speed up checklist scans in plan lists and the morning brief, especially for plans without tasks or with many blank lines.
- a735020: Speed up local `GET /plans` searches by applying agent and workspace filters before ranking matches.
- a735020: Stop uploading the rest of a sync batch when hosted cloud access requires a subscription. The daemon retries pending plans automatically. Ended Plannotator sessions get one extra retry after a minute, only for the original account.
- a735020: Reduce idle daemon CPU and disk use by skipping the 20-second Plannotator rescan when there are no sessions and the safety scan runs at least once a minute.
- a735020: Speed up repeated lookups of partial file paths in large workspaces.
- a735020: Find overlapping plans faster when calculating receipts for large repositories.
- a735020: Speed up CLI startup by loading the MCP server only when you run `agendex mcp`.
- a735020: Speed up plan checks and source lookups in workspaces where many files share a name.
- a735020: Speed up plan scans and watcher setup by checking for project markers at the discovery depth limit without listing the directory's contents.
- a735020: Reduce daemon CPU and disk use during live Plannotator reviews by polling session files instead of rescanning every plan folder every two seconds.
- a735020: Start uploading large plan libraries sooner by looking up pending daemon uploads by plan ID.
- a735020: Speed up OpenCode plan scans and updates by skipping tool output from unrelated messages.
- a735020: The CLI checks the standard sync limits before uploading, so oversized plans no longer consume bandwidth or delay the next sync. If your fork raises these limits, build the CLI and server from the same checkout.
- a735020: Speed up repeated usage scans by dropping removed transcripts from the cache and skipping unchanged cache writes.
- a735020: Open the `agendex configure` adapter picker without waiting for the npm registry. Show cached update notices before selection and fresh notices after selection if they're ready.
- a735020: Load annotations faster when switching between local plans by reusing the parsed annotation file until it changes.
- a735020: Avoid repeatedly reading OpenCode session metadata when indexing plans from an exact Oh My OpenCode plan root.
- a735020: Log the indexed plan summary on the first scan and when its counts change, instead of repeating it on every successful scan. Indexing and change notifications still run on every scan.
- a735020: Avoid rewriting the usage scan cache when all transcript files are unchanged.
- a735020: Reduce the time to save a large read snapshot when the local store needs to evict many older entries.
- a735020: After a connection drops, rerunning `agendex sync` skips unchanged plans the cloud already acknowledged before the interruption.
- a735020: Speed up repeat scans of local plans by reusing the classification of unchanged files.
- a735020: Refresh plan receipts faster after local file edits by reusing unchanged Git history.
- a735020: Reduce daemon CPU use during periodic rescans by skipping repeated content hashing for unchanged plans already synced to the current account.
- a735020: Speed up MCP plan searches and recent plan lists by skipping workspace checks for plans excluded by the agent or date filter.
- a735020: Use less memory when caching session costs across plans in the local dashboard.
- a735020: Speed up indexing when many OpenCode sessions point to the same Sisyphus plans.
- a735020: Speed up startup and periodic scans by skipping Command Code's plan history directories.
- a735020: Speed up startup and periodic plan scans by skipping unrelated subdirectories in OpenCode's data directory.
- a735020: Avoid retrying every suffix of a long identifier when finding file references in Markdown.
- a735020: Speed up plan scans in directories with many unrelated files by skipping unnecessary file metadata checks.
- a735020: Reuse cached plan receipts when a fetch updates only remote branches outside the default branch.
- a735020: Skip project directory discovery during scans and watcher startup when none of the enabled adapters uses it.
- a735020: `agendex sync` now stops and asks you to log in if the cloud rejects your session after a refresh attempt. Run it again after login to resume without resending unchanged plans the cloud already accepted.
- a735020: Reduce peak memory when indexing large Codex rollouts by streaming session records and skipping unrelated tool output.
- a735020: Reduce memory use when indexing omp plans by reading only the session header instead of the entire transcript.
- a735020: Speed up T3 Code scans by reading thread, session, and project metadata only for proposed plans.
- a735020: Sync only the updated plan after the daemon delivers Plannotator feedback.

## 5.15.0

### Minor Changes

- 9b065d4: After updating the Windows desktop app, the plan outline waveform now follows the music: each tick tracks one frequency band of what your speakers are playing, bass at the top, so the bars pulse with the beat instead of looping a fixed animation. The audio is analysed in the app and never recorded or sent anywhere. Elsewhere the outline keeps the animated wave while music plays.

## 5.14.0

### Minor Changes

- c4bc3a2: Agendex is free. Agendex Desktop opens the local dashboard without signing in, and every local feature is included: creating and editing plans, pins, folders, split view, unseen tracking, and the tech chart. Signing in from the account menu switches to cloud mode for sync, sharing, and plan history.

### Patch Changes

- db1a10f: Agendex is now MIT licensed. The published CLI package declares `MIT` instead of `AGPL-3.0-only` and ships the MIT license text.
- 4b96cb8: `agendex -h` and `agendex status` now describe `agendex open` as opening the cloud web app, which shows plans after `agendex login`. Help lists it under Cloud account instead of Quick start. Help also lists `agendex stop`.

## 5.13.0

### Minor Changes

- f343841: The plan outline turns into an animated audio waveform while music is playing on your machine, including browser audio such as YouTube Music. The local API asks the OS media session whether anything is playing (macOS Now Playing, `playerctl` on Linux, system media sessions on Windows); it never records audio. Hovering the outline pauses the wave, and reduced motion turns it off.

## 5.12.0

### Minor Changes

- ae3556a: Plan receipts now report drift: mentioned files that later work changed or deleted after the plan's window closed, the commits that did it, and how many commits reached the default branch since the plan. The MCP `get_plan` result includes it as `receipt.drift`, so agents can check whether an older plan is still safe to resume.

## 5.11.0

### Minor Changes

- d02ed44: `agendex status` detects a stale daemon left on this machine (a leftover PID file, such as one from before a WSL restart, or this device's stale cloud record), shows it on the Daemon row, and in a terminal asks whether to reconnect it. Reconnecting restarts the daemon under the same device ID, so when logged in its cloud record turns alive again.

## 5.10.5

### Patch Changes

- 67794b2: Cheaper local indexing: periodic daemon rescans reuse the home-directory project discovery for up to five minutes instead of walking `$HOME` on every pass, and the OpenCode adapter filters plan messages inside SQLite instead of loading the whole session database into memory on every change.
- 67794b2: The sync daemon now backs off when a sync request throws (network errors, logged out) instead of retrying the batch in a tight loop.
- 67794b2: Dependency security upgrades (`@modelcontextprotocol/sdk` 1.32, `zod` 4.6.7, `hono` 4.13, `@hono/node-server` 2.1).
- 67794b2: `agendex view` only opens canonical `/shared/<token>` links on the configured or default Agendex site, and the browser opener accepts only http(s) URLs and no longer runs them through `cmd /c start` on Windows.

## 5.10.4

### Patch Changes

- c8fbea7: `agendex login` now binds the browser callback to a random per-login `state` nonce and only accepts a trusted Convex site URL (`https://*.convex.site` or the local `http://127.0.0.1:3211`), so a forged local callback can no longer complete a login or point later syncs at another server. `agendex upgrade` on Windows runs the npm/pnpm/yarn `.cmd` shims through the shell instead of failing with `EINVAL` on current Node releases, and it installs the version it reports (`agendex-cli@<version>`) instead of `@latest`. `agendex login --url` and `agendex open --url` reject a missing value instead of treating the next flag (such as `--dev`) as the URL. When `agendex start` can't start the daemon, it now prints the reason.

## 5.10.3

### Patch Changes

- 7e2084b: `agendex upgrade` on Deno installs the newest JSR release that Deno's default 24-hour minimum dependency age allows, and explains when a fresher release becomes installable instead of failing.

## 5.10.2

### Patch Changes

- 854dce1: The CLI is now also published to JSR as `@agendex/cli`, installable with `deno install -g -A -n agendex jsr:@agendex/cli`. `agendex upgrade` recognizes Deno installs and reinstalls from JSR.

## 5.10.1

### Patch Changes

- 4e64c37: `agendex status` on WSL now lists the Windows desktop-app daemon beside a running CLI daemon instead of hiding it, detects WSL via /proc/version when the shell lacks `WSL_*` env vars (so heartbeats report `wsl` and the Windows probe still runs), and falls back to the absolute PowerShell path when it is not on PATH.

## 5.10.0

### Minor Changes

- 2c05f2a: `agendex status` lists other running daemons grouped by machine, with platform and launcher

## 5.9.0

### Minor Changes

- dc6e09d: T3.codes plan sync support

## 5.8.0

### Minor Changes

- f7ff140: Add `agendex mcp`, a read-only MCP server that lets coding agents search local plans across agents, list plans that touched a file, and see each plan's receipt.
- 096b59d: Show changes since the last revision opened in the local or cloud plan viewer. Remember bounded local content snapshots and exact cloud history versions, preserve the earlier baseline before advancing it, and report first reads, unavailable history, and oversized plans explicitly.
- 91d267c: Suggest related plans from different agents using explainable workspace-scoped content and reference matches. Add a Markdown handoff export and reviewable new-session commands for locally detected Codex and Claude Code CLIs.
- 103eab0: Add `agendex why <file>`, paged local file history, and dashboard `file:` filters. File links show batched related-plan counts and open workspace-scoped file searches, including planned files not created yet. Cloud file lookup indexes authorized synced mentions with pagination and bounded migration of old plans. Local results distinguish mentions from attributed Git changes.
- 10d420b: Add an authenticated live plan review queue and Claude Code ExitPlanMode permission hook. Review exact snapshots across devices, approve or return feedback, and invalidate disconnected, expired, cancelled or changed reviews. Add manual file review and preserve legacy Plannotator integration.
- 26f7e4c: Add advisory plan checks in the viewer and local API for missing or ambiguous file references, verification steps, acceptance criteria, and file counts.

  Add authenticated local hidden-plan recovery with classifier explanations, intentional content
  inspection, and persistent reversible manual visibility overrides. Local sidebar recovery remains
  available when all plans are hidden; cloud recovery points to the source device because low-value
  sync content is pruned.

- f7ff140: Add plan receipts: plans with trackable file mentions in a readable git repository get a planned, in-progress, landed, or stalled status from git evidence, with changed, untouched, and unplanned files. Other plans return an unavailable receipt. Expand Receipt in the plan viewer to inspect the evidence; active status tags also appear on plan rows, and the EE activity brief includes landings when local receipts are available. The local API serves receipts at `GET /api/v1/plans/:id/receipt` and `GET /api/v1/receipts`.
- df3abb8: Show observed session cost in the plan viewer for verified Claude Code, Codex CLI, and Grok session IDs. The local API filters native transcripts to the matched session; Cloud reads complete, deduplicated owner-only usage events. Amounts are USD API-equivalent estimates for the last 90 days, shared by every plan from that session, with unknown prices and incomplete usage explicitly disclosed.
- d7e8d93: Add cloud team review requests: owners assign workspace members to an exact plan revision, reviewers approve or request changes from an in-app inbox, and both sides track unread updates and cancellation. Editing or removing access invalidates earlier decisions; team reviews do not resume an agent.

### Patch Changes

- f7ff140: Show checklist progress, next steps, and closed loops for synced plans in the cloud Morning Brief.
- f7ff140: Hook-captured plans now keep their session id for lineage, and `agendex hooks install codex` requires `--preview` like claude-code because hook-native review is not implemented yet.
- f7ff140: Local plan search now finds terms anywhere in a plan, requires every term to match, and ranks results by relevance.

## 5.7.4

### Patch Changes

- a9e0324: Handle cleaning up stale daemons

## 5.7.3

### Patch Changes

- d6d28ba: Update 'status' command to show more info

## 5.7.2

### Patch Changes

- c582062: Keep live CLI daemons recognized when macOS reports small boot-time timestamp drift.

## 5.7.1

### Patch Changes

- c3526f9: Keep cloud usage heartbeats under the server payload limit, surface failed syncs, and avoid double-counting multi-device usage.

## 5.7.0

### Minor Changes

- 21b78ca: Add an omp (oh-my-pi) adapter that indexes Plan-mode draft artifacts from omp session directories (`~/.omp/agent/sessions/**/local/*-plan.md`), with session metadata (workspace, session id, title) read from the session JSONL header. The adapter is default-enabled; existing installs pick it up via a v7 config migration. Landing page and agent color catalog now list omp.

## 5.6.0

### Minor Changes

- 92f63a1: Usage stats

## 5.5.0

### Minor Changes

- ec873a4: Add `agendex browse` to interactively select, view, save, or open a cloud plan on this machine

## 5.4.0

### Minor Changes

- 888c17f: Better WSL daemon detection

## 5.3.0

### Minor Changes

- 0ed676e: Add `agendex download` to fetch a cloud plan by id, name, or name + agent as Markdown or HTML

## 5.2.1

### Patch Changes

- 4d48347: Add Windows desktop native vs WSL plan environment selection (AGENDEX_HOME) and keep adapter home resolution cycle-free.

## 5.2.0

### Minor Changes

- 19cca5e: Add Command Code as a durable plan adapter for `~/.commandcode/plans`

## 5.1.0

### Minor Changes

- 232e555: Jump-to-source for validated plan path mentions, with forge source-file links when local validation is unavailable

## 5.0.0

### Major Changes

- 25ea538: Add remote UI updates to desktop application

## 4.2.1

### Patch Changes

- 5fd9cb1: handle character encodings on windows

## 4.2.0

### Minor Changes

- 57109b5: Git/PR plan linkage

## 4.1.5

### Patch Changes

- 3fccec6: Better handling of quitting the application

## 4.1.4

### Patch Changes

- e6fd096: desktop udpate controls to renderer process

## 4.1.3

### Patch Changes

- bc8272f: Updates to how we render daemon registry info

## 4.1.2

### Patch Changes

- 04a0e7a: bypass plan upload option and updates to plan integrity value proposition

## 4.1.1

### Patch Changes

- aa76aef: intelligence updates around plan quality

## 4.1.0

### Minor Changes

- 1511295: expanded plan ingestion

## 4.0.0

### Major Changes

- b7c73f0: add desktop-owned daemon worker

### Patch Changes

- d48db98: Fix v4 adapter migration so empty enabledAdapters lists stay empty (login no longer freezes installs to grok-only and skips catalog defaults).

## 3.4.0

### Minor Changes

- 1ced684: grok adapter addition

## 3.3.0

### Minor Changes

- 6063c6a: Make local bun redirection of agendex-cli always pick up global package manager installs

## 3.2.0

### Minor Changes

- 636a26d: resolved global cursor plan syncing issues

## 3.1.0

### Minor Changes

- 0e2396d: duplication of mutli-daemon filtering logic

## 3.0.0

### Major Changes

- 0d4d4aa: Logic to remove custom sync dirs via UI and cli

## 2.0.1

### Patch Changes

- f04249d: CLI status and help rendering layout changes

## 2.0.0

### Major Changes

- f2cf688: Complete refactor of UI, install scripts, docs route added, cloud sync logic updates, QoL changes

## 1.4.0

### Minor Changes

- 501c238: Upload fixes to the plan upload command

## 1.3.0

### Minor Changes

- b2eda4d: Better plan detection and syncing capabilities

## 1.2.0

### Minor Changes

- 1d12c82: upload command addition
- ef2e589: Add `agendex upload <path>` to push a single existing Markdown plan file directly to the cloud webapp via the authenticated sync flow, without running a full adapter scan. The plan id is derived from the absolute file path so re-uploading the same file updates the same cloud plan. Supports `--agent <name>` to override the plan's agent label and `--open` to open the uploaded plan in the browser. On success it prints a direct dashboard URL (`/dashboard?plan=<id>`); when not logged in or lacking a Cloud Pro subscription it fails fast with a clear, actionable message (including a pricing link), and low-value plans skipped by the server are reported explicitly.

## 1.1.0

### Minor Changes

- 29587bd: plannotator integration fixes

## 1.0.0

### Major Changes

- 754489b: Better integration with plannotator. QoL features and updates. New cli hooks and params

## 0.18.0

### Minor Changes

- 0f68ef9: Added sync provenance that includes the host machine's local IP address by default. Users can disable this in Account settings or by setting `AGENDEX_DISABLE_LOCAL_IP=1`.

### Patch Changes

- 83295a5: Updated auth callback page styling

## 0.17.0

### Minor Changes

- d051299: Added the ability for the cli to collect the IP address of the host machine from which the plan was sync'd to.

## 0.16.0

### Minor Changes

- 5bec2b5: upgrade cli option

## 0.15.0

### Minor Changes

- 7f42cc5: Plannotator integration cli updates

## 0.14.0

### Minor Changes

- 896f2d9: Updates to the filtering of plans/sessions with no content; prune logic.

## 0.13.0

### Minor Changes

- d108217: Updates to sync logic

## 0.12.0

### Minor Changes

- c3c4113: ability to add a new dir to sync

## 0.11.0

### Minor Changes

- 2801218: convex auth refresh update

## 0.10.1

### Patch Changes

- c0c7cf0: View shared plan url command addition

## 0.10.0

### Minor Changes

- 8197510: added open command

## 0.9.1

### Patch Changes

- 1baf3c6: daemon sync logic updates

## 0.9.0

### Minor Changes

- 27441e0: updates to config paths, env differences, fixes

## 0.8.5

### Patch Changes

- 31581a6: refactor sync logic, addedec chaching mechanism, pruning as well

## 0.8.4

### Patch Changes

- 153866d: smoke test update from cursor plan sync changes

## 0.8.3

### Patch Changes

- 1c65642: bugfix for deletion logic

## 0.8.2

### Patch Changes

- cefe824: update to the update logic hehe

## 0.8.1

### Patch Changes

- d2c15b8: Updadted README.md

## 0.8.0

### Minor Changes

- b15193c: Deletion of stale daemons

### Patch Changes

- cf04213: Updated smoke-release script

## 0.7.0

### Minor Changes

- f97ffb1: Daemon status info/view

## 0.6.0

### Minor Changes

- c4a0a86: mutli-daemon support

## 0.5.0

### Minor Changes

- 237a15d: Added Version flag and added daemon logic for more info on status flag

### Patch Changes

- 70d180e: Updated README

## 0.4.0

### Minor Changes

- d7c9505: updater lgoic

## 0.3.2

### Patch Changes

- ee62b2a: Updates to daemon logic and cli auth page

## 0.3.1

### Patch Changes

- aa704f3: Updated site URLS to new sub-domain

## 0.3.0

### Minor Changes

- f9089b8: Added new 'configure' command

## 0.2.0

### Minor Changes

- 9508283: Ship a production-ready npm release flow for `agendex-cli` with a Node-compatible runtime, clean generated publish artifact, Changesets release management, and GitHub Actions publish automation.
