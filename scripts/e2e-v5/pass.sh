#!/bin/bash
# Purpose: the whole v5 pre-beta pass in one command (Sprint 36 lane s36b), so a later head re-runs it unchanged: the
#          stack up (stack.sh, the keeper in "resolve" mode until the pass hands it the settlement), the Playwright
#          journeys of tests/e2e-v5 against it, the gallery of the screenshots, the stack's status, then the stack down,
#          whatever the result. Everything it writes goes to ~/.cache/bt-qa/<run>/, never the repository.
# Version: 0.1.0
# Sprint:  36 (pre-beta verification), lane s36b
# Usage:   SURFPOOL=1 ~/.cache/bt-orch/job.sh start s36b-pass-off scripts/e2e-v5/pass.sh --switches off
#          (job.sh runs it through heavy.sh, which holds the heavy slot and the Surfpool lock for the whole pass)
#          scripts/e2e-v5/pass.sh [--switches off|on] [--keep] [-- <playwright arguments>]
set -u
[ -f scripts/e2e-v5/stack.sh ] || { echo "run from the repository's root"; exit 2; }
switches=off; keep=0; extra=()
while [ $# -gt 0 ]; do
  case "$1" in
    --switches) switches=${2:-}; shift 2 ;;
    --keep) keep=1; shift ;;
    --) shift; extra=("$@"); break ;;
    *) echo "unknown argument: $1"; exit 2 ;;
  esac
done
STACK_KEEPER=resolve bash scripts/e2e-v5/stack.sh up --switches "$switches" || exit 1
run=$(cat "$HOME/.cache/bt-qa/current"); dir="$HOME/.cache/bt-qa/$run"
echo "pass: run $run, switches $switches, commit $(git rev-parse --short HEAD)" | tee "$dir/pass.txt"
STACK_RUN="$run" node_modules/.bin/playwright test -c tests/e2e-v5/playwright.config.ts "${extra[@]}" 2>&1 \
  | tee "$dir/playwright.log"
rc=${PIPESTATUS[0]}
for f in $(git ls-files --others --exclude-standard content/void-log); do mv "$f" "$dir/logs/"; done  # void.ts writes its note there
bun scripts/e2e-v5/gallery.ts "$dir" || true
bun scripts/e2e-v5/summary.ts "$dir" | tee -a "$dir/pass.txt" || true
bash scripts/e2e-v5/stack.sh status >"$dir/status-end.txt" 2>&1; cat "$dir/status-end.txt"
[ "$keep" = 1 ] || bash scripts/e2e-v5/stack.sh down | tee -a "$dir/pass.txt"
echo "pass: playwright exit $rc; gallery $dir/index.html"
exit "$rc"
