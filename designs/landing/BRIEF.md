# Landing page redesign: shared brief

All five prototypes in this folder carry the same facts, the same copy deck and
the same component inventory. Only the structure and visual idea change, so the
comparison is fair and the winner can be ported to `LandingPage.tsx`.

## What is wrong with the current page (agendex.dev, Nov 2026)

1. **The first viewport is 31 fake filenames.** Three source columns of
   synthetic `.md` names take about 60% of the screen; the headline sits in the
   right 40%. A visitor reads a wall of rows before learning what the product is.
2. **The index column is empty on load.** Index rows are hidden until the FLIP
   animation runs (first scroll or a 1.6s idle). At 1280×800 the violet column
   shows a large empty block under the install box.
3. **The EE "Get started" slot breaks the layout.** It renders as a floating
   white button over the row list instead of a row.
4. **"illustrative" appears about nine times** in column heads and feet. It
   protects honesty but reads as noise. One caption per demo is enough.
5. **The same feature list appears four times**: hero lede, review bullets,
   pricing checklists and FAQ. Cloud Pro has 13 checkmarks.
6. **Every section has the same shape**: h2, grey lede, bordered box, 13px
   text. Nothing has more weight than anything else, so nothing stands out.
7. **The copy is long and comma-heavy** ("Share links with optional password
   and expiry, comments, tags, ordered collections, and plan history live on
   Cloud Pro."). Headings like "Every adapter is a folder we watch" make the
   reader work.
8. **The `<title>` contradicts the hero.** The title says "Agendex Pro — One
   dashboard for every coding agent" while the page leads with free and local.

## Facts (do not invent beyond these)

- Agendex indexes the plans and sessions coding agents write and makes them
  searchable. Local OSS app is free and open source. No account needed.
- **22 automatic integrations:** Antigravity, Claude Code, CodeBuddy, Codex,
  Command Code, Cursor, Factory Droid, Gemini CLI, GitHub Copilot, Grok, Junie,
  Kilo Code, Kimi Code, Kiro, Mux, omp (oh-my-pi), OpenCode, Oh My OpenCode,
  Plannotator, Qwen Code, T3 Code, Windsurf / Devin Desktop. Custom folders
  cover everything else.
- Agent plan paths shown as examples: `~/.claude/plans`, `~/.codex/tasks`,
  `.cursor/plans`.
- **Free (Self-hosted, $0):** live local index; search across titles, content,
  paths, agents, workspaces (the API and MCP rank exact terms and quoted
  phrases); plan receipts link files a plan mentions to local git history and
  default-branch commits; read-only MCP server so agents can search past plans;
  custom plan folders; low-value plans hidden while files stay on disk; full
  source; no account.
- **Cloud Pro ($7/month or $69/year, "Save 17%"):** daemon sync from the CLI
  (skips unchanged files, retries failures); share links with optional password
  and expiry; comments; tags, ordered collections and plan history; activity
  brief with plan updates and checklist progress; up to five workspace members;
  Agendex Desktop for macOS and Windows; create, upload and edit plans in the
  dashboard; Plannotator request-changes feedback; technology dependency
  charts. **14-day money-back guarantee.** Do not claim a free trial.
- **No testimonials, customer logos, user counts, stars or benchmarks.** None
  exist. Any sample plans, comments or names must be captioned once as example
  data.

## Copy deck (de-slopped)

Short sentences. Verbs first. No "seamless", "powerful", "supercharge",
"unlock", "AI-powered", "workflow" as filler, no em-dash chains, no
rule-of-three padding. Designs may write their own h1 within these facts.

**Title tag:** `Agendex: search every plan your coding agents write`
**Meta description:** `Agendex indexes the plans Claude Code, Codex, Cursor and 19 other coding agents write, on your machine. Free and open source. Cloud sync when you need to share.`

**Headline options**
- Every plan your agents write, in one place.
- Your agents already write plans. Now you can find them.
- Read what your agents planned.

**Lede:** Agendex watches the folders where Claude Code, Codex, Cursor and 19
other agents save their plans, and indexes them on your machine. Free and open
source. Add Cloud Pro when someone else needs to read along.

**How it works**
1. **Install.** One command. No account.
2. **Keep working.** Agendex watches each agent's plan folder, plus any folder you add.
3. **Search and trace.** Filter by agent or workspace. Receipts show which commits landed each plan.

**Local, free:** Search every plan · Receipts from git · An MCP server for your agents · Your folders too · Noise hidden, files untouched · Open source, no account

Feature one-liners:
- **Search.** Titles, content, paths, agents and workspaces. Quoted phrases work.
- **Receipts.** See the commits that touched the files a plan mentions, and whether they reached main.
- **MCP server.** Your agents can search past plans before they write a new one.
- **Custom folders.** `agendex add-dir ~/plans --live` and they show up next to everything else.

**Cloud Pro:** Share a plan with a link, password and expiry · Comment on it · Keep its history · Tag and collect plans · A brief of what changed · Five seats · Desktop app

**Pricing section heading:** Free on your machine. $7 a month to share.
**Free CTA:** Install · **Pro CTA:** Sign up for Cloud Pro · **Hero secondary CTA:** Connect a running dashboard

**FAQ (tightened)**
- *What is Agendex?* An index of the plans and sessions your coding agents write. Search them, read them, trace them to commits, and optionally sync them to Cloud Pro.
- *Which agents work?* 22 out of the box, including Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, Kiro, OpenCode and T3 Code. Point Agendex at any other folder with `agendex add-dir`.
- *Does my data leave my machine?* Not unless you turn on sync. Synced plans go to your Cloud Pro account and stay private until you share one.
- *Can I start local and move to Cloud later?* Yes. Run `agendex login` and `agendex start`. Your local plans sync. There is no migration.
- *Do I have to pay?* No. The local app is free and open source. Cloud Pro is $7 a month or $69 a year.
- *How does sync work?* The CLI daemon watches the same agents and folders, skips unchanged files, and pushes updates to your account. Local files are never moved.
- *Is there a desktop app?* Yes, for Cloud Pro on macOS and Windows. It bundles the local server and the cloud dashboard. The Windows build is not code-signed yet, so SmartScreen warns on first run.

**Install commands**
- macOS / Linux: `curl -fsSL https://agendex.dev/install.sh | bash`
- Windows: `irm https://agendex.dev/install.ps1 | iex`
- bun `bun install -g agendex-cli` · npm `npm install -g agendex-cli` · yarn `yarn global add agendex-cli` · pnpm `pnpm add -g agendex-cli`
- Then: `agendex configure` · `agendex add-dir ~/plans --live` · `agendex open`
- Cloud: `agendex login` · `agendex start` · `agendex status`

**Example data** (reuse; caption once as "Example plans")
`rate-limit-rollout.md` claude-code · api · 2m — `daemon-retry-backoff.md` codex · cli · 9m —
`pricing-toggle-a11y.md` cursor · web · 18m — `auth-token-refresh.md` claude-code · api · 41m —
`sqlite-vacuum-schedule.md` codex · cli · 1h — `search-index-rebuild.md` claude-code · web · 2h —
`tag-collections-ui.md` cursor · web · 3h — `share-link-scoping.md` codex · api · 4h —
`flaky-ws-tests.md` claude-code · cli · 5h — `comment-threads.md` cursor · api · 7h —
`electron-safe-storage.md` codex · desktop · yesterday — `notarize-mac-build.md` cursor · desktop · yesterday

Sample plan body (`rate-limit-rollout.md`):
```
# Rate limit rollout
## Context
429s spiked after the public API launch. Add a per-user token bucket.
## Steps
- [x] Add token bucket middleware (api/middleware/rate-limit.ts)
- [x] Gate behind RATE_LIMIT_ENABLED
- [ ] Roll out to 10% of workspaces
- [ ] Watch 429 rate for 24h
## Rollback
Flip the flag. Bucket state is in memory, so nothing to migrate.
```
Sample review comments (Cloud Pro, example): Ana — "Can we stage this behind the workspace flag first?" · Sam — "Agreed. Tagging backend before it goes wider."

## Inventory (every design has all of these)

- Toolbar: logo mark + "Agendex", nav (Download, Docs, Changelog, Stack, GitHub), theme toggle, **Sign in** button (auth slot)
- Hero: h1, lede, install command with macOS/Linux and Windows tabs and a copy button, secondary CTA "Connect a running dashboard"
- Product demonstration using the example data (captioned once)
- Sources: all 22 agents with real icons, plus custom folders
- How it works / features (`id="features"`)
- Pricing (`id="pricing"`): Monthly/Yearly toggle, $0 and $7/$69 tiers, money-back note, CTAs
- FAQ (`id="faq"`): native `<details>`/`<summary>`
- Closing install: package-manager tabs (curl, PowerShell, bun, npm, yarn, pnpm) + copy
- Footer: © 2026 Agendex · Features · Pricing · Download · Docs · Changelog · Stack · Terms · Privacy · GitHub

## Standards checklist

- One `h1`; `header`, `nav`, `main`, `footer` landmarks; skip link to `#main`.
- All content readable with JS off; JS only enhances (tabs, copy, toggle, demo interaction).
- Tabs follow WAI-ARIA (roving tabindex, arrow keys); copy buttons announce via `aria-live`.
- `:focus-visible` rings on every control; hit targets ≥ 24px (44px on touch for primary).
- WCAG AA contrast in light and dark. Light/dark via `prefers-color-scheme`, overridable by a toggle that sets `data-theme` on `<html>`; `color-scheme` declared; storage wrapped in try/catch.
- `prefers-reduced-motion` respected; animate only `opacity`/`transform`.
- Fluid type with `clamp()`, no horizontal scroll at 360px, logical properties where natural.
- Fonts from Google Fonts with `preconnect`, `display=swap`, only the weights used.
- No viewport-height units (`vh`/`svh`/`dvh`) — the QA screenshot tool rejects them.
- Real icons from `shared/agent-sprite.html` (see `shared/build-sprite.ts`); no emoji or unicode-as-icon.

## Hard limits from DESIGN.md (all designs)

No dark-ground-plus-neon, no gradient text, glow or glassmorphism, no grid/dot
wallpaper behind content, no centered headline over a framed product
screenshot, no serif or magazine styling, no mascot-led sections, no eyebrow
kickers above headings, no second accent hue (violet `oklch(46% 0.215 285)` is
the brand color). Each design lists which *other* DESIGN.md rules it bends.
