#!/usr/bin/env bash
# Purpose: rotates BRIOCHE_AGENT_TOKEN in /etc/brot-markets/brioche.env to a fresh random value, restarts brot-brioche,
#          checks new token = 200 and old token = 401, and restores the backup if anything fails. Prints no token.
#          Whoever holds the old value (the Pretzel hub, a former partner's machine) is locked out.
# Run:     ssh brot-vps "sudo -n bash -s" < scripts/brioche/rotate-token.sh        (a person runs it; the secret store is not for agents)
# Version: 0.1.0 · Sprint: Brioche access for the partners' Claude, 2026-11-12.
set -u
ENVF=/etc/brot-markets/brioche.env
TS=$(date -u +%Y%m%dT%H%M%SZ)
BAK="$ENVF.antes-claude-$TS"
cp -p "$ENVF" "$BAK" || { echo "stop: backup failed"; exit 1; }
echo "backup: $BAK"
restore() { cp -p "$BAK" "$ENVF"; systemctl restart brot-brioche; echo "ROLLED BACK to $BAK"; exit 1; }
export ENVF
NEW=$(openssl rand -hex 32)
OLD=$(sed -n 's/^BRIOCHE_AGENT_TOKEN=//p' "$ENVF" | tail -1 | sed 's/^"//; s/"$//')
[ ${#NEW} -eq 64 ] && [ -n "$OLD" ] || { echo "stop: bad token generation"; exit 1; }
export NEW
python3 - <<'PY' || { echo "stop: edit failed"; exit 1; }
import os, re
p = os.environ["ENVF"]
s = open(p).read()
s2, n = re.subn(r"^BRIOCHE_AGENT_TOKEN=.*$", "BRIOCHE_AGENT_TOKEN=" + os.environ["NEW"], s, flags=re.M)
if n != 1: raise SystemExit("expected exactly one BRIOCHE_AGENT_TOKEN line, found %d" % n)
open(p, "w").write(s2)
PY
systemctl restart brot-brioche
port=$(sed -n 's/^BRIOCHE_PORT=//p' "$ENVF" | tail -1 | tr -d '"'); port=${port:-4310}
ok=0; for i in 1 2 3 4 5 6 7 8 9 10; do sleep 1; c=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/health"); [ "$c" = 200 ] && { ok=1; break; }; done
[ $ok = 1 ] || { echo "health never 200"; restore; }
wallet=$(sed -n 's/^BRIOCHE_MEMBERS=//p' "$ENVF" | tail -1 | tr -d '"' | tr ',' '\n' | grep -E '=.*(CTO|Toasting)' | head -1 | cut -d= -f1)
code() { curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $1" -H "X-Brot-Actor: pretzel:$wallet" "http://127.0.0.1:$port/internal/brioche/boards"; }
n=$(code "$NEW"); o=$(code "$OLD")
echo "health=200 new-token=$n old-token=$o"
[ "$n" = 200 ] && [ "$o" = 401 ] || restore
echo "OK: new agent token live (64 hex chars)"
systemctl is-active brot-brioche
