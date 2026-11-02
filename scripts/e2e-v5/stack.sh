#!/bin/bash
# Purpose: the local v5 stack, on this machine only (Sprint 36 lane s36b): `up` starts one systemd unit,
#          bt-s36b-stack (MemoryMax=3G for everything in it; IPAddressDeny=any with IPAddressAllow=localhost, so the
#          kernel drops any packet to or from anything but loopback), whose supervisor (stack-run.ts) runs an offline
#          Surfpool with brot-markets initialized from deploy/devnet/init-params.json, the indexer, the read API, the
#          keeper pair, the relay, the ledger and, once built here, the site; `down` stops that unit and nothing else;
#          `status` lists every listener of the unit (127.0.0.1, its ten ports only) and each service's health.
#          The ports start at E2E_PORT_BASE (4300 by default), the unit is bt-<E2E_LANE>-stack (s36b by default): lane
#          s36f1 runs E2E_PORT_BASE=4310 E2E_LANE=s36f1. `up --cluster devnet` (lane s36e, stack-devnet.sh): the same
#          services and site against the deployed program on devnet, no Surfpool, the keyed RPC from its 0600 file.
# Version: 0.3.0 (lane s36e: --cluster devnet; 0.2.0, lane s36f1: the ports' base and the unit's lane; 0.1.0, s36b)
# Sprint:  36 (pre-beta verification), lanes s36b, s36f1 and s36e
# Usage:   scripts/e2e-v5/stack.sh up [--switches off|on]   (from the repository's root)
#          scripts/e2e-v5/stack.sh up --cluster devnet      (deploy/devnet/V5-DEPLOY.md first; README.md)
#          scripts/e2e-v5/stack.sh status | down
#          scripts/e2e-v5/stack.sh fund <address> [sol]   (an airdrop on the local surfnet only)
# The Surfpool lock (~/.cache/bt-orch/locks/surfpool.lock) is held by the unit for as long as it is up, unless an outer
# heavy step already holds it (pass.sh run with SURFPOOL=1 through heavy.sh). An idle stack never holds the heavy slot:
# only the site's build takes it, through heavy.sh. The unit stops itself after STACK_MAX_HOURS (default 8), so a stack
# left up by mistake never holds Surfpool and its ports for good; an interrupted `up` stops what it started.
set -u
base=${E2E_PORT_BASE:-4300}
# 4300 to 4309 or 4310 to 4319 only: never the shared server's 42xx (the fix round, diff audit L-2).
case "$base" in 4300|4310) ;; *) echo "E2E_PORT_BASE must be 4300 or 4310"; exit 2 ;; esac
lane=${E2E_LANE:-s36b}
[[ "$lane" =~ ^[a-z0-9]+$ ]] || { echo "E2E_LANE is a lane's name"; exit 2; }
unit=bt-$lane-stack
p() { echo $((base + $1)); }
root=$(pwd)
qa="$HOME/.cache/bt-qa"
lock="$HOME/.cache/bt-orch/locks/surfpool.lock"
heavy="$HOME/.cache/bt-orch/heavy.sh"
[ -f scripts/e2e-v5/stack-run.ts ] || { echo "run from the repository's root"; exit 2; }
cmd=${1:-status}; shift || true
switches=off
cluster=local
fund_args=()
[ "$cmd" = fund ] && { fund_args=("$@"); set --; }
while [ $# -gt 0 ]; do
  case "$1" in
    --switches) switches=${2:-}; shift 2 ;;
    --cluster) cluster=${2:-}; shift 2 ;;
    *) echo "unknown argument: $1"; exit 2 ;;
  esac
done
case "$switches" in off|on) ;; *) echo "--switches is off or on"; exit 2 ;; esac
case "$cluster" in local|devnet) ;; *) echo "--cluster is local or devnet"; exit 2 ;; esac
[ "$cluster" = devnet ] && [ "$switches" = on ] && { echo "--switches is the local stack's: devnet's are its config's"; exit 2; }
active() { systemctl is-active --quiet "$unit"; }
run_of() { cat "$qa/current" 2>/dev/null; }
devnet_run() { [ -f "$qa/$(run_of)/devnet.json" ]; }
max_hours=${STACK_MAX_HOURS:-8}
[[ "$max_hours" =~ ^[1-9][0-9]?$ ]] || { echo "STACK_MAX_HOURS is a whole number of hours, 1 to 99"; exit 2; }
wait_file() { # <file> <seconds>
  local waited=0
  while [ ! -f "$1" ] && [ "$waited" -lt "$2" ]; do
    active || { echo "the stack's unit stopped; its log:"; tail -n 30 "$(dirname "$1")/stack.log"; return 1; }
    sleep 2; waited=$((waited + 2))
  done
  [ -f "$1" ] || { echo "timed out waiting for $(basename "$1")"; return 1; }
}

up() {
  if active; then echo "already up: run $(run_of)"; exit 1; fi
  if pgrep -x surfpool >/dev/null; then echo "another Surfpool runs on this machine: refusing"; exit 1; fi
  if [ ! -f target/deploy/brot_markets.so ]; then "$heavy" bun run build:program || exit 1; fi
  local run dir
  run="$(date +%Y%m%d-%H%M%S)-$switches"; dir="$qa/$run"
  mkdir -p "$dir/logs"; chmod 700 "$qa" "$dir"
  [ -n "${STACK_KEEPER:-}" ] && echo "$STACK_KEEPER" >"$dir/keeper-mode"
  # The run folder reaches the unit as STACK_DIR, never pasted into the command's text.
  local inner='exec bun scripts/e2e-v5/stack-run.ts >>"$STACK_DIR/stack.log" 2>&1'
  if [ -n "${BT_HEAVY_ACTIVE:-}" ] && [ "${SURFPOOL:-0}" = 1 ]; then
    echo "the Surfpool lock is held by the outer heavy step"
  else
    inner='exec 7>"$STACK_LOCK"; flock -n 7 || { echo "the Surfpool lock is held: refusing" >>"$STACK_DIR/stack.log"; exit 75; }; '"$inner"
  fi
  trap 'echo "up interrupted: stopping the stack"; down; exit 130' INT TERM HUP
  sudo -n systemd-run --quiet --collect --unit="$unit" --uid="$(id -u)" --gid="$(id -g)" \
    --setenv=HOME="$HOME" --setenv=USER="$(id -un)" --setenv=PATH="$PATH" --setenv=STACK_DIR="$dir" \
    --setenv=STACK_LOCK="$lock" --setenv=STACK_RUN="$run" --setenv=STACK_MODE="$switches" \
    --setenv=E2E_PORT_BASE="$base" -p WorkingDirectory="$root" \
    -p MemoryMax=3G -p IPAddressDeny=any -p IPAddressAllow=localhost -p KillMode=control-group \
    -p RuntimeMaxSec="${max_hours}h" bash -c "$inner" || exit 1
  echo "run $run (switches $switches): starting; log $dir/stack.log; the unit stops itself after $max_hours h"
  wait_file "$dir/chain-ready" 600 || { down; exit 1; }
  echo "$run" >"$qa/current"
  local admins
  admins=$(WORLD="$dir/world.json" bun -e "const w=require(process.env.WORLD);console.log([w.addresses.admin,w.addresses.team1,w.addresses.team2].join(','))")
  echo "the site's build (heavy.sh): NEXT_PUBLIC_RPC_URL is the relay, NEXT_PUBLIC_API_URL the read API"
  # next/font/google fetches the two fonts at build time (app/lib/fonts.ts), outside the stack's unit: one retry.
  local try
  # Seen on 2026-10-31: an intermittent "next/font/google queries have exactly one entry"; a clean retry builds.
  for try in 1 2 3; do
    (cd app && rm -rf .next && env NEXT_TELEMETRY_DISABLED=1 \
      NEXT_PUBLIC_RPC_URL=http://127.0.0.1:$(p 6) NEXT_PUBLIC_API_URL=http://127.0.0.1:$(p 3) NEXT_PUBLIC_CLUSTER=devnet \
      NEXT_PUBLIC_ADMIN_WALLETS="$admins" NEXT_PUBLIC_CLOAK_RPC_URL=http://127.0.0.1:$(p 6) \
      "$heavy" node_modules/.bin/next build >>"$dir/logs/site-build.log" 2>&1) && break
    echo "the site's build $try failed: $dir/logs/site-build.log"
    [ "$try" = 3 ] && { tail -n 20 "$dir/logs/site-build.log"; down; exit 1; }
    sleep 15
  done
  grep -E "^A-8" "$dir/logs/site-build.log" || true
  touch "$dir/site.go"
  wait_file "$dir/ready" 300 || { down; exit 1; }
  trap - INT TERM HUP
  echo "up: open http://localhost:$(p 8) (from Windows too); stop with scripts/e2e-v5/stack.sh down"
  echo "the unit stops itself at $(date -d "+$max_hours hours" '+%Y-%m-%d %H:%M') (STACK_MAX_HOURS=$max_hours)"
  status
}

down() {
  if ! active; then echo "not up"; return 0; fi
  local peak; peak=$(systemctl show -P MemoryPeak "$unit" 2>/dev/null); [[ "$peak" =~ ^[0-9]+$ ]] || peak=0
  echo "peak memory of the stack: $((peak / 1048576)) MB"
  sudo -n systemctl stop "$unit"
  echo "stopped run $(run_of)"
}

status() {
  if ! active; then echo "not up"; return 1; fi
  local cg="/sys/fs/cgroup/system.slice/$unit.service" pids bad=0
  echo "run $(run_of): unit $unit active; memory $(( $(cat "$cg/memory.current") / 1048576 )) MB now, \
$(( $(cat "$cg/memory.peak" 2>/dev/null || echo 0) / 1048576 )) MB peak, max $(( $(cat "$cg/memory.max") / 1048576 )) MB"
  bash scripts/e2e-v5/egress.sh "$unit" || bad=1
  pids=$(tr '\n' '|' <"$cg/cgroup.procs" 2>/dev/null | sed 's/|$//')
  [ -n "$pids" ] || { bad=1; echo "  NO PROCESS read from the unit's cgroup: nothing checked"; pids=none; }
  echo "listeners of the unit (sudo ss -ltnp):"
  [ "$(sudo -n ss -ltnpH | grep -cE "pid=($pids),")" -gt 0 ] || { bad=1; echo "  NO LISTENER found: nothing checked"; }
  while read -r line; do
    local addr port
    addr=$(awk '{print $4}' <<<"$line"); port=${addr##*:}
    if [[ "$addr" != 127.0.0.1:* ]] || [ "$port" -lt "$base" ] || [ "$port" -gt "$(p 9)" ]; then bad=1; echo "  OUTSIDE THE RULE: $line"
    else echo "  $addr $(grep -oE 'users:\(\("[^"]+"' <<<"$line" | cut -d'"' -f2)"; fi
  done < <(sudo -n ss -ltnpH | grep -E "pid=($pids)," )
  echo "connections of the unit to anything but loopback: $(sudo -n ss -tnpH state established | grep -E "pid=($pids)," \
    | awk '{print $4}' | grep -vcE '^(127\.0\.0\.1|\[::1\]|\[::ffff:127\.0\.0\.1\]):')"
  for h in indexer:$(p 2)/healthz api:$(p 3)/api/v1/health keeper:$(p 4)/healthz house:$(p 5)/healthz \
    relay:$(p 6)/healthz ledger:$(p 7)/healthz site:$(p 8)/; do
    printf '  %-8s %s\n' "${h%%:*}" "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:${h#*:}")"
  done
  if devnet_run; then
    echo "  the unit may reach: localhost $(J="$qa/$(run_of)/devnet.json" bun -e 'console.log(require(process.env.J).allow.join(" "))') (the RPC host, the resolver)"
  else printf '  %-8s %s\n' surfpool "$(curl -s --max-time 5 -H 'content-type: application/json' \
    -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' "http://127.0.0.1:$base" | grep -oE '"result":"[a-z]+"')"; fi
  local but=""; devnet_run && but=" but to the addresses above"
  [ "$bad" = 0 ] && echo "every listener is on 127.0.0.1 in $base-$(p 9), and egress is dropped$but" || return 1
}

fund() { # <address> [sol]: an airdrop on the local surfnet only (127.0.0.1:<base>), never any other cluster
  local to=${1:-} sol=${2:-100}
  [[ "$to" =~ ^[1-9A-HJ-NP-Za-km-z]{32,44}$ ]] && [[ "$sol" =~ ^[0-9]{1,6}$ ]] || { echo "usage: stack.sh fund <address> [sol]"; exit 2; }
  active || { echo "not up"; exit 1; }
  devnet_run && { echo "fund is the local surfnet's only: this stack runs against devnet"; exit 1; }
  curl -s --max-time 10 -H 'content-type: application/json' "http://127.0.0.1:$base" \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"requestAirdrop\",\"params\":[\"$to\",$((sol * 1000000000))]}"; echo
}

case "$cmd" in
  fund) fund "${fund_args[@]}" ;;
  up) if [ "$cluster" = devnet ]; then source scripts/e2e-v5/stack-devnet.sh; up_devnet; else up; fi ;;
  down) down ;;
  status) status ;;
  *) echo "usage: stack.sh up [--switches off|on | --cluster devnet] | status | down"; exit 2 ;;
esac
