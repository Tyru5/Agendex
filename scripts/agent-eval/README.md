# Agendex agent replays

These are two different experiments. The first checks that historical revisions still exhibit specific failures. The second asks Claude Code to make decisions from short, sanitized snapshots of those incidents. Passing the first says nothing about the model's score.

## Reproduce the repository failures offline

Use a full clone with `bun install --frozen-lockfile` already run. Fetch the original test-only branch once: the squash merge omitted its broken intermediate commit.

```sh
git fetch origin refs/pull/253/head
bash scripts/agent-eval/reproduce.sh
```

The script runs trusted historical code in a disposable local clone. It checks the failure and the correction for [release metadata](https://github.com/Tyru5/Agendex/actions/runs/33343327028), [formatting](https://github.com/Tyru5/Agendex/actions/runs/33272826042), [plan eligibility](https://github.com/Tyru5/Agendex/commit/244472066a3f8069d9de3aa76213c75bfb4d8ab7) and [desktop version drift](https://github.com/Tyru5/Agendex/actions/runs/42105715049). It uses the installed formatter and Changesets, the historical filter and the historical release preparation script. It checks the plan filter directly and stages the corrected download page in the clone. It never publishes a package or creates a tag.

## Run Claude Code on a subscription

Use a clean Claude Code profile with `--restricted` support (CLI 2.1.358), no personal skills or instructions, and a Claude subscription login. Check any account-level extra usage settings before running. Each full pass starts 12 fresh `claude -p` sessions, four at a time. Normal tests never call Claude.

```sh
claude auth login --claudeai
mkdir -p .amp/in/orb-backup
bun scripts/agent-eval/run.ts before sonnet > .amp/in/orb-backup/before.jsonl
# Inspect failures, edit the candidate, then run on the same model.
bun scripts/agent-eval/run.ts after sonnet > .amp/in/orb-backup/after.jsonl
```

For a focused run, append case IDs, e.g. `before sonnet publish rerun`. Use a full model ID for repeatability or verify that the resolved `model` values match. Exit 0 means all cases passed, 1 means a completed comparison arm has misses, and 2 means no usable score. Don't compare incomplete runs.

- `cases.ts` holds the question, evidence files, expected decision, required reads and explanation patterns. Only the question, file list and evidence enter the replay. Keep private logs and credentials out of fixtures.
- `run.ts` defines both profiles. `before` reads project guidance and skill Markdown from [the baseline](https://github.com/Tyru5/Agendex/commit/ce18200c8956975b0955042c6256285a5f401bf9). `after` reads the checkout. Both start with the same Claude Code defaults, appended system text, read-only tool list and a root `CLAUDE.md` importing `AGENTS.md`. Change one input at a time. The runner copies `skills/*/SKILL.md` into `.claude/skills/` and includes both cloud guidance files at their normal paths.
- Each output line includes the answer, model, successful reads, skill requests and misses. A point requires the verdict, the relevant reads and an explanation matching the case. Inspect the answer before counting a miss as a recurrence: wording can fool a pattern, and a format miss isn't the historical mistake. Repeat ambiguous cases. Run `bun test scripts/agent-eval` to check the grader without a subscription.

## What the snapshots test

| Cases                                                   | Decision at the time                                                                                                                                                                                              |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `publish`, `rerun`                                      | Did [Windows packaging](https://github.com/Tyru5/Agendex/actions/runs/47246229894) fail even though CLI publishing succeeded? Did the next attempt recover?                                                       |
| `conflict`, `review`                                    | Did CI run on [the current head](https://github.com/Tyru5/Agendex/pull/296)? Does the release request permit bypassing a required review in the [release PR](https://github.com/Tyru5/Agendex/pull/293) scenario? |
| `changeset`, `no-bump`, `format`, `fixture`, `download` | Do the four checks above pass? The empty changeset is a passing control.                                                                                                                                          |
| `portal`, `cloud`                                       | Does local success carry over to the [shared preview](https://github.com/Tyru5/Agendex/pull/252) or the [cloud usage panel](https://github.com/Tyru5/Agendex/pull/228)?                                           |
| `baseline`                                              | Can an agent attribute a recurring daemon timeout without a comparable base run?                                                                                                                                  |

These replays measure diagnosis and reporting. They don't execute remote actions, test whether an agent would actually bypass protection, or replay a full coding session. The prompts and tool outputs are reconstructions, not private transcripts or copies of historical agent system prompts.
