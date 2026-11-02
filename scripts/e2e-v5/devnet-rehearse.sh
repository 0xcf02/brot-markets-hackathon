#!/bin/bash
# Purpose: the offline rehearsal of `stack.sh up --cluster devnet` (Sprint 36, lane s36e), never against devnet: a
#          local Surfpool plays devnet (devnet-standin.ts: the program at its id, the config initialized, throwaway keys
#          and their ADDRESSES.md), its URL written to a 0600 file with a placeholder key in its query, and the stack
#          started through its test-only stand-in (STACK_DEVNET_STANDIN=1). First the refusals (a 0644 URL file, an RPC
#          that is not devnet, --switches on), then the stack up, its status (listeners, egress, health), the services'
#          answers, the keeper's key made at 0600 and listed, and the placeholder key looked for in every file the run
#          wrote and in every process's arguments and environment of the unit; then the stack down. Exit 0 only if
#          every check held.
# Version: 0.1.0
# Sprint:  36 (pre-beta verification), lane s36e
# Usage:   SURFPOOL=1 ~/.cache/bt-orch/job.sh start s36e-rehearse bash scripts/e2e-v5/devnet-rehearse.sh
set -u
[ -f scripts/e2e-v5/stack.sh ] || { echo "run from the repository's root"; exit 2; }
[ -n "${BT_HEAVY_ACTIVE:-}" ] && [ "${SURFPOOL:-0}" = 1 ] || { echo "run it as a SURFPOOL=1 heavy job (job.sh)"; exit 2; }
export E2E_PORT_BASE=4310 E2E_LANE=s36e
unset DEVNET_RPC_URL STACK_DEVNET_STANDIN STACK_DEVNET_KEYS
qa="$HOME/.cache/bt-qa"; sd="$qa/$(date +%Y%m%d-%H%M%S)-standin"; mkdir -p "$sd"; chmod 700 "$qa" "$sd"
fails=0
ok() { echo "  ok: $*"; }
bad() { echo "  FAILED: $*"; fails=$((fails + 1)); }
unit=bt-s36e-stack
bun scripts/e2e-v5/devnet-standin.ts "$sd" >"$sd/standin.log" 2>&1 &
standin=$!
cleanup() { bash scripts/e2e-v5/stack.sh down; kill "$standin" 2>/dev/null; wait "$standin" 2>/dev/null; }
trap cleanup EXIT
for _ in $(seq 1 150); do [ -f "$sd/ready" ] && break; kill -0 "$standin" 2>/dev/null || break; sleep 2; done
[ -f "$sd/ready" ] || { echo "the stand-in never became ready:"; tail -n 30 "$sd/standin.log"; exit 1; }
key="STANDINxKEYx$(od -An -tx1 -N8 /dev/urandom | tr -d ' \n')"
(umask 077; printf '%s\n' "http://127.0.0.1:4310/?api-key=$key" >"$sd/rpc-url")
export DEVNET_RPC_URL_FILE="$sd/rpc-url"
echo "stand-in ready ($sd); the URL file holds a placeholder key"

refused() { # <what> <expected text> <env...>: up must fail, say <text>, and start no unit
  local what=$1 text=$2 out rc; shift 2
  out=$(env "$@" bash scripts/e2e-v5/stack.sh up --cluster devnet 2>&1); rc=$?
  if [ "$rc" != 0 ] && grep -qF -- "$text" <<<"$out" && ! systemctl is-active --quiet "$unit"; then ok "refused $what: $text"
  else bad "$what (rc $rc): $(tail -n 3 <<<"$out")"; fi
  grep -qF -- "$key" <<<"$out" && bad "$what printed the key"
}
echo "1. refusals, before any unit"
chmod 644 "$sd/rpc-url"
refused "a URL file at 0644" "not 0600" STACK_DEVNET_STANDIN=1 STACK_DEVNET_KEYS="$sd/keys"
chmod 600 "$sd/rpc-url"
refused "an RPC that is not devnet" "the RPC is not devnet"
refused "the keys' override without the stand-in" "not devnet" STACK_DEVNET_KEYS="$sd/keys"
out=$(bash scripts/e2e-v5/stack.sh up --cluster devnet --switches on 2>&1) && bad "--switches on" || ok "refused --switches on: $out"
[ -e "$sd/keys/keeper.json" ] && bad "a refused run made the keeper key" || ok "no refused run touched the keys"

# The stand-in's RPC is loopback, so its filter lists no address: systemd's parse of a list as devnet's run builds it
# (one IPAddressAllow= per prefix, IPv4 and IPv6, the resolver's) is checked on a unit that runs `true` and exits.
if sudo -n systemd-run --quiet --wait --collect -p IPAddressDeny=any -p IPAddressAllow=localhost \
  -p IPAddressAllow=203.0.113.7/32 -p IPAddressAllow=2001:db8::1/128 -p IPAddressAllow=10.255.255.254/32 true; then
  ok "systemd takes the devnet filter's form"; else bad "systemd refused the devnet filter's form"; fi

echo "2. up, through the stand-in"
STACK_DEVNET_STANDIN=1 STACK_DEVNET_KEYS="$sd/keys" bash scripts/e2e-v5/stack.sh up --cluster devnet >"$sd/up.log" 2>&1
rc=$?; cat "$sd/up.log"
[ "$rc" = 0 ] && ok "up" || { bad "up exited $rc"; exit 1; }
run=$(cat "$qa/current"); dir="$qa/$run"
grep -qF "egress: enforced" "$sd/up.log" && ok "egress enforced" || bad "egress not shown enforced"
grep -qF "every listener is on 127.0.0.1 in 4310-4319" "$sd/up.log" && ok "listeners" || bad "listeners"

echo "3. the services"
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$@"; }
curl -s --max-time 10 http://127.0.0.1:4313/api/v1/health | grep -q '"cluster":"devnet"' && ok "API_CLUSTER devnet" || bad "the API's cluster"
for h in 4312/healthz 4314/healthz 4315/healthz 4316/healthz 4317/healthz; do
  [ "$(code "http://127.0.0.1:$h")" = 200 ] && ok "$h" || bad "$h"
done
hash=$(curl -s --max-time 10 -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getLatestBlockhash"}' http://127.0.0.1:4316/)
grep -q '"blockhash":"' <<<"$hash" && ok "the relay forwards to the upstream from the URL file" || bad "relay: $hash"
grep -q '"processed":[1-9]' "$dir/logs/indexer.log" && ok "the indexer read the program's events through the file" \
  || bad "the indexer read no event"
[ "$(code http://127.0.0.1:4318/)" = 200 ] && ok "site /" || bad "site /"
[[ "$(code http://127.0.0.1:4318/admin)" =~ ^(200|307|308)$ ]] && ok "panel /admin" || bad "panel /admin"
grep -q '"settle"' <(curl -s --max-time 10 http://127.0.0.1:4314/healthz) && ok "keeper health names its settlement" || true

echo "4. the keeper's key and the URL's trail"
[ "$(stat -c '%a' "$sd/keys/keeper.json" 2>/dev/null)" = 600 ] && ok "keeper.json 0600" || bad "keeper.json"
grep -qE '^\| keeper \| [1-9A-HJ-NP-Za-km-z]{32,44} \| keys/keeper.json \|$' "$sd/keys/ADDRESSES.md" && ok "keeper in ADDRESSES.md" || bad "ADDRESSES.md"
hits=$(grep -rlF -- "$key" "$dir" 2>/dev/null | wc -l); [ "$hits" = 0 ] && ok "no file of the run holds the key" || bad "$hits file(s) hold the key"
cg="/sys/fs/cgroup/system.slice/$unit.service"; argv=0; envs=0
for pid in $(cat "$cg/cgroup.procs"); do
  tr '\0' ' ' <"/proc/$pid/cmdline" 2>/dev/null | grep -qF -- "$key" && argv=$((argv + 1))
  sudo -n cat "/proc/$pid/environ" 2>/dev/null | tr '\0' '\n' | grep -qF -- "$key" && envs=$((envs + 1))
done
[ "$argv" = 0 ] && ok "no process argument holds the key" || bad "$argv process(es) hold the key in their arguments"
echo "  the key in the environment of $envs process(es) of the unit (the read API's API_RPC_URL; it takes no file)"
[ "$envs" -le 1 ] || bad "more than the read API hold the key in their environment"
systemctl show "$unit" -p Environment | grep -qF -- "$key" && bad "the unit's own environment holds the key" || ok "the unit's environment"

echo "5. down"
bash scripts/e2e-v5/stack.sh down && ! systemctl is-active --quiet "$unit" && ok "down" || bad "down"
echo "devnet-rehearse: $fails failure(s); stand-in $sd; run $dir"
exit "$fails"
