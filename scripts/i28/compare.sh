#!/usr/bin/env bash
# Purpose: I28 (QUESTION-FORMATS-SPEC section 12): the mainnet build of the base and of the head, in one job with one
#          toolchain, compared byte for byte; a difference fails. The base is the commit `BASE` names, built to the
#          SHA-256 recorded beside it (a toolchain change fails here), and moves only by a named commit outside the
#          question expansion, reviewed and recorded in the session log.
# Version: 0.2.0 (Sprint 44's fix round: the base's recorded hash asserted; the head's hash checked against the binary
#          CI tested; `$MAINNET_FEATURES`, through mainnet-build.sh)
# Sprint:  44 (the question expansion's scaffold and mainnet guard)
#
# Usage, from the repository root of a checkout with the base commit in its history (CI: fetch-depth 0):
#   [TESTED_MAINNET_SHA256=<hex>] bash <folder of BASE and the scripts>/compare.sh [<head commit, default HEAD>]
# On a pull request CI runs the target branch's copies of BASE and of both scripts, so a pull request cannot move its
# own goalpost (the head's copies only when the target has none yet). TESTED_MAINNET_SHA256, when set, is the Program
# job's mainnet binary, which the head's build must equal. Needs the pinned Solana CLI. Sprint 44 measured that a gated
# line inserted mid-file moves no `Location` record of the mainnet build: only `instructions/admin/set_team.rs` and
# `token/escrow.rs` carry any, so no gated line goes above a panic site in those two, and nothing is masked.
# shellcheck disable=SC2312
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
head="${1:-HEAD}"
line="$(grep -v '^#' "$here/BASE" | grep -m1 -E '^[0-9a-f]{40} [0-9a-f]{64}$' || true)"
[ -n "$line" ] || {
  echo "::error::BASE names no base: a line '<commit> <mainnet SHA-256>'" >&2
  exit 2
}
base="${line%% *}"
expected="${line##* }"
git cat-file -e "$base^{commit}" 2>/dev/null || {
  echo "::error::the base commit $base is not in this checkout: fetch the whole history (fetch-depth: 0)" >&2
  exit 2
}
git merge-base --is-ancestor "$base" "$head" || {
  echo "::error::the base commit $base is not an ancestor of $head: it must stay in the branch's history" >&2
  exit 1
}
out="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/i28"
rm -rf "$out"
bash "$here/mainnet-build.sh" "$base" "$out/base" "$out/src"
a="$out/base/brot_markets.so"
built="$(sha256sum "$a" | cut -d' ' -f1)"
if [ "$built" != "$expected" ]; then
  echo "::error::toolchain changed: the base $base built to $built, but BASE records $expected." >&2
  echo "Re-record the base hash in a named commit, with the toolchain change that moved it." >&2
  exit 1
fi
bash "$here/mainnet-build.sh" "$head" "$out/head" "$out/src"
b="$out/head/brot_markets.so"
tested="${TESTED_MAINNET_SHA256:-}"
if [ -n "$tested" ] && [ "$(sha256sum "$b" | cut -d' ' -f1)" != "$tested" ]; then
  echo "::error::the head's mainnet build is not the binary the Program job built and tested ($tested)" >&2
  exit 1
fi
if cmp -s "$a" "$b"; then
  echo "I28 holds: the mainnet build of $(git rev-parse --short "$head") is byte for byte the base's ($(git rev-parse --short "$base"), $expected)"
  [ -n "$tested" ] && echo "and it is the binary the Program job tested"
  exit 0
fi
echo "::error::I28 fails: the mainnet build of $head differs from the base $base" >&2
printf 'sizes: base %s, head %s\n' "$(stat -c %s "$a")" "$(stat -c %s "$b")" >&2
cmp -l "$a" "$b" 2>/dev/null | head -n 20 >&2 || true
exit 1
