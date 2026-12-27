#!/usr/bin/env bash
# Run the repository checks, not the model. Never run a historical release workflow.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
root=$PWD
mkdir -p .amp/in/orb-backup
dir=$(mktemp -d "$root/.amp/in/orb-backup/repro.XXXXXXXX")
trap 'rm -rf "$dir"' EXIT
git clone --quiet --shared --no-checkout . "$dir/repo"
cd "$dir/repo"

expect_failure() {
  local message=$1 status=0
  shift
  "$@" >"$dir/check.log" 2>&1 || status=$?
  if [[ $status != 1 ]] || ! grep -Fq "$message" "$dir/check.log"; then
    cat "$dir/check.log" >&2
    echo "Expected exit 1 and '$message', got $status" >&2
    exit 1
  fi
}

# PR 253 was squash-merged. A clone may need to fetch the original PR ref first.
git update-ref refs/remotes/origin/main "$(git rev-parse 955fd5f8^)"
git checkout -q --detach 955fd5f8
changeset=(node "$root/node_modules/@changesets/cli/bin.js" status --since=origin/main)
expect_failure 'no changesets were found' "${changeset[@]}"
git checkout -q --detach 9e3a2f01
"${changeset[@]}" >/dev/null
echo 'PR 253     Missing CLI changeset  ->  empty changeset accepted'

git checkout -q --detach 862f77d9
format=("$root/node_modules/.bin/oxfmt" --check packages/ee/convex/cli-usage-sync.test.ts packages/ee/convex/cli.ts packages/shared/src/usage/service.ts packages/web/src/client/components/UsageView.tsx)
expect_failure 'Format issues found' "${format[@]}"
git checkout -q --detach 3d5bb7fc
"${format[@]}" >/dev/null
echo 'PR 228     Formatting rejected    ->  corrected files pass'

git checkout -q --detach fc8a5969
bun -e '
  import { strict as assert } from "node:assert";
  import { execFileSync } from "node:child_process";
  import { assessPlanValue } from "./packages/shared/src/services/plan-value.ts";
  for (const [rev, reasons] of [["fc8a5969", ["no-plan-signals"]], ["24447206", []]]) {
    const source = execFileSync("git", ["show", rev + ":packages/cli/scripts/pack-and-smoke.mjs"], {encoding:"utf8"});
    const [, content] = source.match(/smoke-test\.plan\.md.\),\s*.(# Plan:[\s\S]*?).,\n\s+\);/);
    assert.deepEqual(assessPlanValue({content: content.replaceAll("\\n", "\n")}).reasons, reasons);
  }'
echo 'CLI smoke  No plan signals        ->  structured fixture accepted'

git checkout -q --detach 911061c1
page=packages/web/src/client/components/DownloadPage.tsx
node scripts/prepare-desktop-release.mjs 1.7.40 --write >/dev/null
git diff -- "$page" | grep -F "const DESKTOP_VERSION = '1.7.40'" >/dev/null
git add "$page"
node scripts/prepare-desktop-release.mjs 1.7.40 --write >/dev/null
git diff --quiet -- "$page"
echo 'Desktop    1.7.31 on /download    ->  1.7.40 rewrite is stable'
