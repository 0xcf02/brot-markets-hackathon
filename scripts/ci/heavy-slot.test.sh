#!/usr/bin/env bash
# Purpose: tests scripts/ci/heavy-slot.sh on a throwaway lock file, as two or three jobs would use it: an exclusive
#          holder keeps a shared one and another exclusive one waiting; two shared holders run together; a shared
#          holder keeps an exclusive one waiting; release frees the slot at once; a wait past its limit goes on without
#          the slot and leaves no holder behind; a GitHub runner or an unwritable lock skips the slot. About 15 s.
# Version: 0.1.0
# Sprint:  CI on our own runners (2026-11-20)
# Usage:   bash scripts/ci/heavy-slot.test.sh   (any Linux with flock; the Repo job runs it)
set -uo pipefail
SLOT="$(cd "$(dirname "$0")" && pwd)/heavy-slot.sh"
T=$(mktemp -d)
cleanup() {
  for j in "$T"/job-*; do RUNNER_TEMP=$j BROT_HEAVY_SLOT=$T/lock bash "$SLOT" release >/dev/null 2>&1; done
  rm -rf "$T"
}
trap cleanup EXIT
export BROT_HEAVY_SLOT=$T/lock
unset RUNNER_ENVIRONMENT
fails=0

slot() { # job, then the script's arguments; each job has its own RUNNER_TEMP, as on a runner
  mkdir -p "$T/job-$1"
  RUNNER_TEMP=$T/job-$1 bash "$SLOT" "${@:2}"
}
check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; fails=$((fails + 1)); fi; }
taken() { [ -s "$T/job-$1/heavy-slot/ready" ]; }
holder_gone() { ! { [ -s "$T/job-$1/heavy-slot/pid" ] && kill -0 "$(cat "$T/job-$1/heavy-slot/pid")" 2>/dev/null; }; }

# 1. Exclusive first: a shared and an exclusive taker both wait until it is released.
slot a take exclusive >/dev/null
slot b take shared >"$T/b.out" 2>&1 &
pb=$!
slot c take exclusive >"$T/c.out" 2>&1 &
pc=$!
sleep 2
check "an exclusive holder keeps a shared taker waiting" "! taken b"
check "an exclusive holder keeps another exclusive taker waiting" "! taken c"
slot a release >/dev/null
# Whichever waiter wins returns first; only then is it released (as a job's last step comes after its first), and
# the other one returns after that.
while kill -0 $pb 2>/dev/null && kill -0 $pc 2>/dev/null; do sleep 0.2; done
if kill -0 $pb 2>/dev/null; then first=c; second=b; p2=$pb; else first=b; second=c; p2=$pc; fi
check "once released, exactly one waiter has the slot" "taken $first && ! taken $second"
slot $first release >/dev/null
wait $p2
check "the other waiter gets it after that" "taken $second"
slot $second release >/dev/null
check "both took it, each in its own mode" "grep -q 'taken (shared)' $T/b.out && grep -q 'taken (exclusive)' $T/c.out"

# 2. Shared with shared: both at once; an exclusive taker waits for both.
slot d take shared >/dev/null
slot e take shared >"$T/e.out" 2>&1
check "two shared holders run together" "taken d && taken e && grep -qE 'after [01] s' $T/e.out" # 1 s = one poll
slot f take exclusive >"$T/f.out" 2>&1 &
pf=$!
sleep 2
check "an exclusive taker waits for shared holders" "! taken f"
slot d release >/dev/null
sleep 2
check "it still waits while one shared holder remains" "! taken f"
slot e release >/dev/null
wait $pf
check "it takes the slot when the last shared holder leaves" "taken f"
slot f release >/dev/null
check "release leaves no holder" "holder_gone f"

# 3. A wait past its limit goes on without the slot and leaves no holder that could take it later.
slot g take exclusive >/dev/null
BROT_HEAVY_SLOT_WAIT=2 slot h take shared >"$T/h.out" 2>&1
check "a wait past its limit returns with a warning" \
  "grep -q 'no slot after 2 s' $T/h.out && ! taken h && holder_gone h"
slot g release >/dev/null
slot i take exclusive >"$T/i.out" 2>&1
check "after that, the slot is free at once" "grep -qE 'after [01] s' $T/i.out"
slot i release >/dev/null

# 4. Where there is nothing to share, or no lock to use, the job just runs.
check "a GitHub runner skips the slot" \
  "RUNNER_ENVIRONMENT=github-hosted slot j take exclusive | grep -q 'no slot needed' && ! taken j"
check "an unwritable lock skips the slot" \
  "BROT_HEAVY_SLOT=/proc/heavy-slot.lock slot k take exclusive | grep -q 'runs without the slot' && ! taken k"
check "release with nothing taken is fine" "slot l release | grep -q 'nothing to release'"

echo "heavy-slot: $fails failure(s)"
[ "$fails" -eq 0 ]
