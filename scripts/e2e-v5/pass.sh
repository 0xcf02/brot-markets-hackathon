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
#          (an interrupted pass stops the stack too; --keep only outside heavy.sh, and the unit stops itself after 8 h)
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
# Under heavy.sh the outer step holds the Surfpool lock, so a kept stack would outlive it unlocked: refused there.
if [ "$keep" = 1 ] && [ -n "${BT_HEAVY_ACTIVE:-}" ]; then echo "--keep is for a pass run outside heavy.sh and job.sh"; exit 2; fi
dir=""
cleanup() { # whatever ends the pass (its end, an error, Ctrl-C, job.sh stop): the stack goes down, unless --keep
  [ "$keep" = 1 ] && return
  if [ -n "$dir" ]; then bash scripts/e2e-v5/stack.sh down | tee -a "$dir/pass.txt"; else bash scripts/e2e-v5/stack.sh down; fi
}
trap cleanup EXIT
trap 'echo "pass interrupted"; exit 130' INT TERM HUP
STACK_KEEPER=resolve bash scripts/e2e-v5/stack.sh up --switches "$switches" || exit 1
run=$(cat "$HOME/.cache/bt-qa/current"); dir="$HOME/.cache/bt-qa/$run"
# void.ts writes its note into content/void-log/: only the files the pass made are moved out (a draft there stays).
git ls-files -z --others --exclude-standard content/void-log >"$dir/void-log-before"
echo "pass: run $run, switches $switches, commit $(git rev-parse --short HEAD)" | tee "$dir/pass.txt"
STACK_RUN="$run" node_modules/.bin/playwright test -c tests/e2e-v5/playwright.config.ts "${extra[@]}" 2>&1 \
  | tee "$dir/playwright.log"
rc=${PIPESTATUS[0]}
git ls-files -z --others --exclude-standard content/void-log | while IFS= read -r -d '' f; do
  grep -qzxF -- "$f" "$dir/void-log-before" || mv -- "$f" "$dir/logs/"
done
bun scripts/e2e-v5/gallery.ts "$dir" || true
bun scripts/e2e-v5/summary.ts "$dir" | tee -a "$dir/pass.txt" || true
bash scripts/e2e-v5/stack.sh status >"$dir/status-end.txt" 2>&1; cat "$dir/status-end.txt"
echo "pass: playwright exit $rc; gallery $dir/index.html"
exit "$rc"
