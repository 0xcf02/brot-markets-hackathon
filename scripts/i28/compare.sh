#!/usr/bin/env bash
# Purpose: I28 (QUESTION-FORMATS-SPEC section 12): the mainnet build of the base and of the head, in one job with one
#          toolchain, compared byte for byte; a difference fails. The base is the commit `scripts/i28/BASE` names, and
#          moves only by a named commit outside the question expansion, reviewed and recorded in the session log.
# Version: 0.1.0
# Sprint:  44 (the question expansion's scaffold and mainnet guard)
#
# Usage, from the repository root of a checkout with the base commit in its history (CI: fetch-depth 0):
#   bash scripts/i28/compare.sh [<head commit, default HEAD>]
# Needs the pinned Solana CLI (cargo build-sbf). Prints both SHA-256 values; on a difference, the sizes and the first
# differing offsets. Sprint 44 measured that a gated line inserted mid-file moves no `Location` record of the mainnet
# build (only two of its files carry any), so the comparison is exact, with no mask.
# shellcheck disable=SC2312
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
head="${1:-HEAD}"
base="$(grep -v '^#' "$here/BASE" | grep -m1 -E '^[0-9a-f]{40}$' || true)"
[ -n "$base" ] || {
  echo "::error::scripts/i28/BASE names no commit" >&2
  exit 2
}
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
bash "$here/mainnet-build.sh" "$head" "$out/head" "$out/src"
a="$out/base/brot_markets.so"
b="$out/head/brot_markets.so"
if cmp -s "$a" "$b"; then
  echo "I28 holds: the mainnet build of $(git rev-parse --short "$head") is byte for byte the base's ($(git rev-parse --short "$base"))"
  exit 0
fi
echo "::error::I28 fails: the mainnet build of $head differs from the base $base" >&2
printf 'sizes: base %s, head %s\n' "$(stat -c %s "$a")" "$(stat -c %s "$b")" >&2
cmp -l "$a" "$b" 2>/dev/null | head -n 20 >&2 || true
exit 1
