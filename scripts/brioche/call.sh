#!/usr/bin/env bash
# Purpose: the partner's side of the Brioche agent door: sends one request over ssh to the server and runs
#          scripts/brioche/call.py there as root, so the token never leaves the server.
# Usage:   scripts/brioche/call.sh <ROLE> <GET|POST|PATCH> <path> [json-body]
#          ROLE is CEO, COO or CTO (the partner who gave the order); path is relative to /internal/brioche/.
# Needs:   ssh to the server with passwordless sudo (host alias in BRIOCHE_SSH_HOST, default "brot-vps").
# Version: 0.1.0 · Sprint: Brioche access for the partners' Claude, 2026-11-12.
set -eu
[ $# -ge 3 ] || { sed -n '2,7p' "$0"; exit 2; }
role=$1; method=$2; path=$3; body=${4:-}
case $role in CEO|COO|CTO) ;; *) echo "stop: ROLE must be CEO, COO or CTO"; exit 2;; esac
case $method in GET|POST|PATCH) ;; *) echo "stop: method must be GET, POST or PATCH"; exit 2;; esac
printf '%s' "$path" | grep -Eq '^[a-z]+(/[A-Za-z0-9_-]+)*(\?[A-Za-z0-9=&_-]*)?$' || { echo "stop: bad path"; exit 2; }
b64=""; [ -z "$body" ] || b64=$(printf '%s' "$body" | base64 | tr -d '\n')
here=$(cd "$(dirname "$0")" && pwd)
ssh "${BRIOCHE_SSH_HOST:-brot-vps}" "sudo -n env BR_ROLE=$role BR_METHOD=$method BR_PATH='$path' BR_BODY_B64='$b64' python3 -" < "$here/call.py"
