# Handoff: landing page redesign (moved from the Mac to yeet-wsl, 2026-11-28)

## The task

The user asked: *"Review the current landing page for this project. I'd like to
update it and unslopify it. Create 5 unique designs that I can evaluate and
choose from. Conform to current web standards and best practices."*

## Where it stands

**Round 1 (done, rejected).** `01-column-view.html` … `05-spotlight.html`,
gallery in `index.html`, screenshots in `shots/`, critique of the live page +
facts + copy deck in `BRIEF.md`. User verdict: *"Honestly don't really like any
of these new designs. Push this further — it should be something totally
unique."* Diagnosis is at the top of `ROUND2.md`: one template in five
costumes (same face, same violet on near-white, same section order, three
heroes were a filename list + detail panel, every page was "the page pretends
to be a UI object").

**Round 2 (specced, not built).** `ROUND2.md` has full art direction for three
new concepts, the rejected mechanics, the fixed constraints (truth, port
points, accessibility floor, tech gotchas). Three builders were started on the
Mac and stopped before writing any file, so **06/07/08 do not exist yet**:

- `06-charted.html` — star atlas of your agents' plans (dark ink-navy, Cormorant Garamond italic + IBM Plex Sans Condensed, engraved SVG chart, hover a star → gold receipt arcs to commits).
- `07-intent.html` — giant variable-font type + full-bleed colour fields per section (Bricolage Grotesque, rotating "Codex intends to …" hero sentence animated on the wdth axis; no boxes/cards anywhere).
- `08-spindle.html` — industrial-design product sheet: CSS-3D stack of paper sheets (one per agent folder) on a violet spindle, scroll explodes it (Archivo with wdth axis).

## Next steps

1. Build 06, 07, 08 per `ROUND2.md`, each **from a blank file** — do not open or reuse 01–05 (they anchor builders back to the rejected template). Parallel subagents work well; give each the spec section + "Fixed" + "Rejected mechanics" and the QA loop below. Fresh agents (not forks of a context that contains 01–05) avoid regression.
2. Review first screens side by side with `shots/00.png`–`05.png`. Anything that reads as a sibling of round 1 gets redone. Hold every page to an art-director bar (hierarchy, rag, label collisions, contrast).
3. Verify interactions (`shared/qa-tests.ts`, adapt `specific` per design), facts (commands exist in `packages/cli/src/help.ts`; no `agent:`/`ws:` search operators exist; no invented URLs, testimonials or metrics), and AA contrast.
4. Add 06–08 to `index.html` with new shots; keep 01–05 there under a "Round 1" heading.
5. Report to the user: per concept, the idea, what it breaks in `DESIGN.md` (adopting any of these means rewriting `DESIGN.md`, which the dashboard shares), and how it squares with `PRODUCT.md`'s "restraint, no novelty" stance. Ask what missed in round 1 (layout? palette/type? copy? too safe?) — the user has not answered that yet.

Nothing in `designs/` is wired into the app. When the user picks a direction, port it into `packages/web/src/client/components/LandingPage.tsx`, keeping the slots `NavbarAuth`, `HeroCta`, `PricingCta`, the `#features/#pricing/#faq` anchors and the login modal.

## Tooling and workflow

- **Icons/logo:** `shared/agent-sprite.html` is a prebuilt inline SVG sprite (logo mark + 22 agent icons, from `packages/web/src/client/lib/agent-colors.ts`). Put `<!-- agent-sprite:start --><!-- agent-sprite:end -->` after `<body>` and run `bun designs/landing/shared/build-sprite.ts <file.html>` from the repo root to inline it. Use `<svg><use href="#agent-claude-code"/></svg>` / `#agendex-mark` (takes `currentColor`). Regenerate the sprite with `bun designs/landing/shared/build-sprite.ts` (no args); set `ICON_DIR` to a folder of ≤64px PNGs to keep it small (the prebuilt one used 64px downscales).
- **Screenshots:** the T3 `html_preview` tool (via ToolSearch) renders a file at a given width/appearance and returns console output. It rejects `vh/svh/dvh` units and only shows first paint, so always preview a QA copy: `sh designs/landing/shared/qa-copy.sh <design.html> <out.html> [progress]` rewrites viewport units to px (800px viewport), sets `window.__QA_PROGRESS` (designs must honour it to pin animation frames), and logs `QA overflow: none|YES` for horizontal-scroll checks (run at 360px). Captures stop at 4000px; to see a page's bottom, inject `body{margin-top:-3600px}` in a copy. Full-page screenshots for the gallery go in `shots/`; the gallery crops them with `object-fit: cover; object-position: top` (macOS `sips` could not crop by offset).
- **Interaction tests:** `bun designs/landing/shared/qa-tests.ts designs/landing <outdir>` writes `tNN.html` copies with an injected test script; preview them and read the `TEST PASS/FAIL …` console line. Gotcha already fixed: use a replacer *function* in `String.replace` (a `$$` in a replacement string collapses to `$`). Selectors in `specific` are for 01–05; write new ones for 06–08.
- **CSS gotchas:** scope `font-variant-numeric: tabular-nums` to numbers (global tnum widens periods in Schibsted and others); use `color-mix(in oklab, …)` — `in oklch` between distant hues swings through other hues (it turned 04's violet tints peach/red).
- **Formatting:** `.oxfmtrc.json` does not ignore `designs/`; if CI format checks start covering it, add `designs/**` to `ignorePatterns` rather than reformatting the prototypes.
- No `frontend-design` skill was found on the Mac; check whether yeet-wsl has one.
