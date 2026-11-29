# Round 2: push it further

Round 1 (01–05) was rejected. Diagnosis: five costumes on one template. Same
face (Schibsted Grotesk), same violet on near-white, same toolbar → hero with
install box → features → sources grid → two pricing cards → FAQ accordion →
footer, and three of five heroes were "a filename list beside a detail panel".
Every one was "the page pretends to be a UI object" (file browser, man page,
markdown file, card catalog, search box).

Round 2 rules: **nothing visual is inherited.** Typeface, palette (violet
included), light/dark, nav shape, section order, headline and voice are free
per concept. What stays fixed is listed under "Fixed" below.

## Rejected mechanics (do not reuse)

- A list of filenames with a preview/detail panel.
- Items sorting/filing/collating into a list or drawer.
- The page as a monospace document (man page, markdown file, terminal transcript).
- Bordered "listing" boxes with a grey header strip; two side-by-side pricing cards with checkmark lists; a plain FAQ accordion of bordered rows; a 3-up "Step 1 / 2 / 3" card row; an icon grid of 22 agents in bordered cells.
- Schibsted Grotesk, JetBrains Mono as a structural face, near-white `#f8fafc` ground with a violet accent as the whole palette.

---

## 06 · Charted — a star atlas of everything your agents planned

**One line:** your agents' plans as a celestial chart; Agendex is the atlas.

- **Ground & palette:** deep ink-navy night (`oklch(19% 0.045 262)`), cream linework and type (`oklch(93% 0.03 85)`), muted cream for secondary (`oklch(78% 0.03 85)` — check AA), one warm gold for "landed" receipts and the selected star (`oklch(82% 0.12 82)`). The Agendex mark in cream. No neon, no glow bloom — fine engraved lines, like an 18th-century atlas plate printed in negative. Single dark scene (`color-scheme: dark`); a theme toggle is optional and may be omitted.
- **Type:** *Cormorant Garamond* (italic 500 for constellation names and the headline; roman 600 for plate titles) + *IBM Plex Sans Condensed* (500, uppercase, tracked +0.12em, small) for coordinates, labels, legends. Body in *IBM Plex Sans* 400. Big headline: clamp(44px, 6vw, 96px), italic.
- **First screen (signature):** a full-viewport SVG chart. A curved graticule (great circles / declination arcs, hairline cream at 18% opacity) is the chart itself, not wallpaper. ~50–70 plan "stars" from the example data, clustered into four constellations named after workspaces, labelled in italic serif like an atlas: *Api*, *Web*, *Cli*, *Desktop*. Star size = recency (newer = brighter, larger). Each agent gets an atlas symbol (filled dot, ringed dot, dot with cross, open diamond, double ring…) explained in the legend. Faint constellation lines join plans in a workspace. Hover/focus a star → a label appears (plan title, agent, age) and gold arcs run from it to tiny commit "satellites" labelled `landed on main` (receipts). Pointer moves the sky with gentle parallax. On load: stars fade in by magnitude, then constellation lines draw (stroke-dashoffset). **Poster frame = fully drawn chart**; reduced motion shows it immediately. Caption once, in an atlas corner: "Example sky · plans and commits are illustrative".
- **Headline block:** set in a **cartouche** on the chart (double-rule frame, small caps title line above, like a map's title block): headline (e.g. *"Every plan your agents write, charted."*), one-sentence lede, install command with macOS/Linux | Windows tabs and a copy control styled as an engraved label, and "Connect a running dashboard" as a quiet text link.
- **Nav:** a thin top rule with tiny tracked caps: mark + AGENDEX · DOWNLOAD · DOCS · CHANGELOG · STACK · GITHUB · SIGN IN. Transparent over the chart.
- **Below the chart, the atlas continues as numbered plates:**
  - **Plate II — How the sky is made** (`#features`): three small engraved diagrams side by side or stacked: observatory (agent folders) → light (plans written) → atlas (Agendex index). Then the four features (Search, Receipts, MCP server, Your folders) as an annotated star diagram: one large star with four labelled callouts.
  - **Legend** (sources): all 22 agents as an atlas legend: real icon, atlas symbol, name, set in two/three columns with fine dotted leaders; last row "Any folder · `agendex add-dir <path>`".
  - **Plate III — Receipts**: one star enlarged with its commit satellites and orbit arcs, captions in condensed caps.
  - **Two editions** (`#pricing`): *Field Edition — $0, on your machine* and *Observatory Edition — $7/month or $69/year, a shared sky for five*, styled as bookplates / edition labels, side by side, divided by a vertical engraved rule (no cards). Monthly/Yearly as a small engraved switch. CTAs as text-link buttons. Money-back note as a footnote.
  - **Notes on the plates** (`#faq`): FAQ as numbered footnotes (`<details>`, summary = superscript number + question in italic serif).
  - **Colophon** (footer): "Charted by Agendex. Set in Cormorant Garamond and IBM Plex." plus all footer links, closing install with package-manager options.

## 07 · Intent — the page is set in giant moving type

**One line:** before an agent writes code it writes an intention; the page is those intentions, set enormous.

- **Carried by type and motion, not a prop.** No UI mockups, no cards, no boxes, no bordered anything. Every section is a full-bleed color field with monumental type.
- **Type:** *Bricolage Grotesque* (variable: `opsz` 12–96, `wdth` 75–100, `wght` 200–800). Display at clamp(56px, 11vw, 210px), line-height 0.86, letter-spacing −0.04em. Body 18–20px in Bricolage at opsz 14. Animate `font-variation-settings` (wdth/wght) on scroll — words stretch from condensed to wide as they enter.
- **Palette as sections:** the background color changes per section as you scroll (scroll-driven; CSS `animation-timeline: view()` where supported with a JS IntersectionObserver fallback). Fields: **violet** `oklch(52% 0.24 285)` with bone type; **bone** `oklch(95% 0.02 90)` with ink type; **ink** `oklch(16% 0.02 280)` with bone type and violet; one **signal orange** `oklch(72% 0.18 45)` reserved for the single most important moment (the "$0"). Check AA everywhere.
- **First screen (signature):** a giant sentence filling the viewport that rewrites itself every few seconds through real intents from the example data, with the agent's real icon inline at cap height:
  "*[Claude Code icon] Claude Code* intends to **roll out rate limiting**." → "*Codex* intends to **back off daemon retries**." → "*Cursor* intends to **fix the pricing toggle for screen readers**." … The changing clause animates by variable-font width (collapses to wdth 75 / wght 200, swaps, expands back). Beneath, small: "Agendex keeps every one of them — searchable, on your machine. Free and open source." + install (tabs + copy) set as plain type with an underline, no box. The `h1` is static text for assistive tech (e.g. "Agendex keeps every plan your agents write."), the rotating sentence is `aria-hidden` with a visually-hidden static equivalent. **Poster frame = first sentence complete.** Reduced motion: no rotation; show three sentences stacked.
- **Nav:** just the mark + "Agendex" top-left and a single "Menu" button top-right that opens a full-screen type menu (Download, Docs, Changelog, Stack, GitHub, Sign in, theme toggle not needed). Sign in also visible next to Menu.
- **Sections:**
  - `#features`: four giant verbs, one per screen-height band, each stretching in on scroll: **Search.** **Trace.** **Ask.** **Add.** — each with a single supporting sentence and one real command or example underneath (`agendex why api/middleware/rate-limit.ts`, `claude mcp add agendex -- agendex mcp`, `agendex add-dir ~/plans --live`).
  - Sources: an enormous numeral **22** then the agent names set as one continuous justified paragraph in display type, real icons inline as glyphs between names: "Claude Code ◦ Codex ◦ Cursor ◦ …" ending "and any folder you point it at."
  - `#pricing`: two monumental numerals filling the width: **$0** (signal orange field moment) "on your machine" and **$7** "a month to share" (toggle swaps to **$69** "a year" with a wdth morph). Feature lists as single run-on sentences under each numeral, not checklists. CTAs as big underlined words.
  - `#faq`: questions as large type lines (`<details>`, summary ~clamp(28px,4vw,56px)), answers at body size, separated by whitespace only.
  - Closing: "One command." + package-manager options as a row of words; selecting one swaps the command. Footer: the word **Agendex** set so large it is cropped by the bottom edge, links above it.

## 08 · Spindle — one rod through every agent's work

**One line:** each agent writes on its own sheet; Agendex is the spindle threaded through all of them — shown as a precise, physical, industrial-design object you can turn and explode.

- **Ground:** a light product-photography sweep (warm grey `oklch(95% 0.008 80)` fading to `oklch(89% 0.012 80)`), soft realistic contact shadows. A light scene; dark mode optional (a dark "studio" variant is welcome if it stays refined).
- **Type:** *Archivo* (variable `wdth` 62–125, `wght` 100–900). Headlines in Archivo Expanded-ish (`wdth` 125, wght 800), technical callouts in Archivo Narrow-ish (`wdth` 62, wght 500, uppercase, tracked). Body Archivo wdth 100.
- **Palette:** warm greys, graphite ink `oklch(22% 0.01 80)`, the spindle in Agendex violet `oklch(48% 0.22 285)` as the single saturated object; sheets are off-white paper with each agent's real icon printed small in a corner.
- **First screen (signature):** a large CSS-3D (`transform-style: preserve-3d`, perspective) isometric stack of ~8 thin sheets (labelled by agent folder: `~/.claude/plans`, `~/.codex/tasks`, `.cursor/plans`, `~/.gemini`, …) pierced vertically by one violet rod. Technical callouts with leader lines in narrow caps: "SHEET 01 · CLAUDE CODE · ~/.claude/plans", "SPINDLE · AGENDEX INDEX · LOCAL". Pointer turns the sculpture a few degrees. Scrolling the first ~120% of the page **explodes** the stack (sheets separate along the rod, each revealing one example plan title written on it), then it re-assembles. Headline left (e.g. "One index through everything your agents plan."), lede, install with tabs + copy, "Connect a running dashboard". **Poster frame = assembled stack at a 3/4 angle**; reduced motion shows a static exploded view.
- **Nav:** spec-sheet header: mark, "Agendex", a row of small links, Sign in, all separated by thin vertical rules like a technical drawing title block.
- **Sections:**
  - `#features` as an **exploded-view diagram**: numbered parts with leader lines — ① sheets (agent folders), ② spindle (index), ③ the lens (search), ④ the tag (receipts: commits that landed), ⑤ the port (MCP server) — each with a one-line spec.
  - Sources: the 22 agents as a fanned arc of small sheets (CSS transforms), each with its real icon and name; hover/focus lifts one.
  - "Pull a sheet": one sheet slides out of the stack showing a plan and its receipts (`a41c9e2 · landed on main`), drawn as an object, not a UI panel.
  - `#pricing` as two **kits**, each a small isometric illustration with a parts list: *Desk kit — $0* (one spindle, your machine) and *Studio kit — $7/mo or $69/yr* (spindle + sync cable + five seats + desktop app). Monthly/Yearly as a physical toggle switch. Money-back as a small stamped tag.
  - `#faq` as **assembly notes**: numbered, technical, `<details>`.
  - Footer: a title block (drawing number, date, "Scale 1:1", links).

---

## Fixed (all three)

- **Truth:** facts and prices from `BRIEF.md` ("Facts" and the FAQ answers). Real commands only: the install one-liners, `agendex configure`, `agendex add-dir <path> --live`, `agendex open`, `agendex login`, `agendex start`, `agendex status`, `agendex why <file>`, `agendex mcp` / `claude mcp add agendex -- agendex mcp`, and `bun|npm|yarn|pnpm` global installs of `agendex-cli`. **No** search operators (`agent:`, `ws:`), **no** invented share URLs, **no** testimonials, user counts, stars, logos of customers or benchmarks. Example plans/commits captioned once as illustrative.
- **Port points** (so the winner can be built in React): a Sign in control in the nav; a hero secondary CTA "Connect a running dashboard"; a Cloud Pro CTA "Sign up for Cloud Pro"; anchors `#features`, `#pricing`, `#faq`; footer links Features, Pricing, Download, Docs, Changelog, Stack, Terms, Privacy, GitHub (https://github.com/tyru5/agendex); © 2026 Agendex; install with macOS/Linux and Windows variants + copy; package-manager options (curl, PowerShell, bun, npm, yarn, pnpm); Monthly/Yearly toggle ($7/month ↔ $69/year, "Save 17%"); 14-day money-back guarantee; all 22 agents with real icons; the logo mark.
- **Accessibility floor:** one `h1`; `header`/`nav`/`main`/`footer`; skip link; content readable with JS off; `:focus-visible` everywhere; AA contrast; `prefers-reduced-motion` gets a designed static frame; animate transform/opacity/font-variation/stroke only; no horizontal scroll at 360px; WAI-ARIA tabs (roving tabindex) for the install/package-manager switches; copy confirms via an `aria-live` region; FAQ uses native `<details>`.
- **Tech:** single self-contained HTML file. Google Fonts with `preconnect`, `display=swap`, only the axes/weights used. No external JS unless essential (then cdnjs/jsdelivr, exact pinned version). Viewport units are allowed. Scope `font-variant-numeric: tabular-nums` to numbers only (tnum widens periods in some faces). Use `color-mix(in oklab, …)` — never `in oklch` across distant hues (it swings through other hues). Icons come from the shared sprite: put `<!-- agent-sprite:start --><!-- agent-sprite:end -->` right after `<body>`, run `bun designs/landing/shared/build-sprite.ts <file>` from the repo root, then use `<svg><use href="#agent-claude-code"/></svg>` (ids: antigravity, claude-code, codebuddy, codex-cli, commandcode, cursor, droid, gemini-cli, copilot-chat, grok, junie, kilo-cli, kimi-cli, kiro-cli, mux, omp, opencode, oh-my-opencode, plannotator, qwen-code, t3-code, windsurf) and `<use href="#agendex-mark"/>` for the logo (it takes `currentColor`). Dark-ink agent icons use `currentColor`, so set `color` on their `<svg>`.
- **Motion QA hook:** if `window.__QA_PROGRESS` (0..1) is defined before your script runs, render that frame of the signature animation statically (no timers), so screenshots can show start / middle / end.
