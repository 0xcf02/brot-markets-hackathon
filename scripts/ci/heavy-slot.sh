#!/usr/bin/env bash
# Purpose: one machine-wide slot for CI's two heavy jobs on the founder's self-hosted runners, whichever runs they
#          belong to. The Program job takes it whole (exclusive); a TypeScript job shares it with other TypeScript
#          jobs. So Program never runs beside TypeScript or another Program on that PC: together they filled the
#          runners' shared 7 GB and stalled the disk (docs/technical/ci-runner.md). `needs: program` already orders
#          the two inside one run; this covers two runs at once. A background holder keeps the lock from `take` to
#          `release`, and the runner's orphan cleanup kills it at the job's end whatever happens.
# Version: 0.1.0
# Sprint:  CI on our own runners (2026-11-20)
# Usage:   bash scripts/ci/heavy-slot.sh take exclusive|shared   (waits for the slot, then returns)
#          bash scripts/ci/heavy-slot.sh release
#          BROT_HEAVY_SLOT: the lock file (default /var/lib/github-runner/heavy-slot.lock, which both runners write);
#          BROT_HEAVY_SLOT_WAIT: the longest wait in seconds (default 1500, so a wait and the job fit their timeouts),
#          after which the job goes on without the slot.
#          On GitHub's runners, or where the lock file cannot be written, it does nothing.
set -euo pipefail
LOCK=${BROT_HEAVY_SLOT:-/var/lib/github-runner/heavy-slot.lock}
STATE=${RUNNER_TEMP:-${TMPDIR:-/tmp}}/heavy-slot
WAIT=${BROT_HEAVY_SLOT_WAIT:-1500}

usable() {
  if [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ]; then
    echo "heavy-slot: a GitHub runner has the machine to itself; no slot needed"
    return 1
  fi
  if ! command -v flock >/dev/null || ! { : >>"$LOCK"; } 2>/dev/null; then
    echo "::warning::heavy-slot: cannot use $LOCK here; the job runs without the slot"
    return 1
  fi
}

# Kills the holder (and a flock still waiting under it), which closes its descriptor and so frees the lock.
stop_holder() {
  local pid
  pid=$(cat "$STATE/pid" 2>/dev/null) || return 0
  pkill -P "$pid" 2>/dev/null || true
  kill "$pid" 2>/dev/null || true
  rm -f "$STATE/pid" "$STATE/ready"
}

take() {
  local mode
  case "${1:-}" in
    exclusive) mode=-x ;;
    shared) mode=-s ;;
    *) echo "usage: heavy-slot.sh take exclusive|shared" >&2; exit 2 ;;
  esac
  usable || return 0
  mkdir -p "$STATE"
  stop_holder
  # The holder writes its pid, opens the lock as fd 9, waits for it, says so, then sleeps holding it. `exec` keeps the
  # pid and fd 9, so killing that pid frees the lock. Its output goes nowhere, so the step's log closes on time.
  bash -c 'echo $$ >"$2"; exec 9>>"$1"; flock "$4" 9; echo taken >"$3"; exec sleep 14400' \
    heavy-slot "$LOCK" "$STATE/pid" "$STATE/ready" "$mode" </dev/null >/dev/null 2>&1 &
  local waited=0 pid=""
  until [ -s "$STATE/ready" ]; do
    [ -z "$pid" ] && [ -s "$STATE/pid" ] && pid=$(cat "$STATE/pid")
    if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
      echo "::error::heavy-slot: the holder stopped before it took the slot"
      exit 1
    fi
    if [ "$waited" -ge "$WAIT" ]; then
      stop_holder
      echo "::warning::heavy-slot: no slot after ${WAIT} s; the job runs without it"
      return 0
    fi
    if [ "$waited" -gt 0 ] && [ $((waited % 60)) -eq 0 ]; then
      echo "heavy-slot: waiting for the other heavy job on this machine ($((waited / 60)) min)"
    fi
    sleep 1
    waited=$((waited + 1))
  done
  echo "heavy-slot: taken ($1) after ${waited} s"
}

release() {
  if [ -s "$STATE/pid" ]; then
    stop_holder
    echo "heavy-slot: released"
  else
    echo "heavy-slot: nothing to release"
  fi
}

case "${1:-}" in
  take) take "${2:-}" ;;
  release) release ;;
  *) echo "usage: heavy-slot.sh take exclusive|shared | release" >&2; exit 2 ;;
esac
