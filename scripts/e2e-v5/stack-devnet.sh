#!/bin/bash
# Purpose: `stack.sh up --cluster devnet` (Sprint 36, lane s36e), sourced by stack.sh, whose helpers it uses (p,
#          active, wait_file, down, status, the unit's name and the run folder's root): the same services and site as
#          the loopback stack, on 127.0.0.1 in the same ten ports, with no Surfpool, against the keyed devnet RPC read
#          from its 0600 file. devnet-preflight.ts first refuses an RPC that is not devnet, a program not deployed at
#          its id, a config not initialized; then one systemd unit (MemoryMax=3G, RuntimeMaxSec, KillMode) whose
#          address filter allows loopback and only the RPC host's and the resolver's addresses (IPAddressDeny=any),
#          runs stack-devnet.ts; then the site's build for devnet (outside the unit, through heavy.sh), then the site.
# Version: 0.1.0
# Sprint:  36 (pre-beta verification), lane s36e
# The URL never reaches a command line, an environment variable of systemd-run or a log: the unit gets the file's
# path inside devnet.json, and every service reads the file itself (the read API alone, in its environment).

up_devnet() {
  if active; then echo "already up: run $(run_of)"; exit 1; fi
  local run dir allow admins
  run="$(date +%Y%m%d-%H%M%S)-devnet"; dir="$qa/$run"
  mkdir -p "$dir/logs"; chmod 700 "$qa" "$dir"
  # DEVNET_RPC_URL is not read here: the stack takes the URL from its file only, the same one inside the unit.
  env -u DEVNET_RPC_URL bun scripts/e2e-v5/devnet-preflight.ts "$dir" || { echo "nothing started"; exit 1; }
  allow=$(J="$dir/devnet.json" bun -e 'console.log(require(process.env.J).allow.join(" "))') || exit 1
  admins=$(J="$dir/devnet.json" bun -e 'const a=require(process.env.J).addresses;console.log([a.admin,a["team-1"],a["team-2"],a["team-3"]].join(","))') || exit 1
  local inner='exec bun scripts/e2e-v5/stack-devnet.ts >>"$STACK_DIR/stack.log" 2>&1'
  # One IPAddressAllow= per prefix: systemd-run takes the keyword `localhost` only as a value of its own.
  local filter=(-p IPAddressDeny=any -p IPAddressAllow=localhost) ip
  for ip in $allow; do filter+=(-p "IPAddressAllow=$ip"); done
  local schedule=()
  if [ -n "${STACK_HOUSE_SCHEDULE:-}" ]; then
    [ -f "$STACK_HOUSE_SCHEDULE" ] || { echo "STACK_HOUSE_SCHEDULE is not a file"; exit 2; }
    schedule=(--setenv=STACK_HOUSE_SCHEDULE="$(realpath "$STACK_HOUSE_SCHEDULE")")
  fi
  trap 'echo "up interrupted: stopping the stack"; down; exit 130' INT TERM HUP
  sudo -n systemd-run --quiet --collect --unit="$unit" --uid="$(id -u)" --gid="$(id -g)" \
    --setenv=HOME="$HOME" --setenv=USER="$(id -un)" --setenv=PATH="$PATH" --setenv=STACK_DIR="$dir" \
    --setenv=STACK_RUN="$run" --setenv=E2E_PORT_BASE="$base" "${schedule[@]}" -p WorkingDirectory="$root" \
    -p MemoryMax=3G "${filter[@]}" -p KillMode=control-group \
    -p RuntimeMaxSec="${max_hours}h" bash -c "$inner" || exit 1
  echo "run $run (devnet): starting; log $dir/stack.log; the unit stops itself after $max_hours h"
  wait_file "$dir/chain-ready" 600 || { down; exit 1; }
  echo "$run" >"$qa/current"
  echo "the site's build for devnet (heavy.sh): its RPC is the relay, its API the read API, no Umami"
  # The fix round, L5: Next.js fills a key missing from the environment from app/.env*, never one set, even empty: Umami
  # and the base path are set empty; the deploy slot stays unset (read through the relay), so a file naming it stops it.
  if grep -lsE '^\s*(export\s+)?NEXT_PUBLIC_PROGRAM_DEPLOY_SLOT=' app/.env app/.env.local app/.env.production \
    app/.env.production.local; then echo "that file sets the deploy slot: move it aside"; down; exit 1; fi
  local try
  for try in 1 2 3; do
    (cd app && rm -rf .next && env -u NEXT_PUBLIC_PROGRAM_DEPLOY_SLOT -u DEVNET_RPC_URL NEXT_PUBLIC_UMAMI_HOST= \
      NEXT_PUBLIC_UMAMI_WEBSITE_ID= NEXT_PUBLIC_BASE_PATH= NEXT_TELEMETRY_DISABLED=1 \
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
  echo "up: open http://localhost:$(p 8) (from Windows too), your wallet on devnet; stop with scripts/e2e-v5/stack.sh down"
  echo "the unit stops itself at $(date -d "+$max_hours hours" '+%Y-%m-%d %H:%M') (STACK_MAX_HOURS=$max_hours)"
  status
}
