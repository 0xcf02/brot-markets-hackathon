#!/usr/bin/env bash
# Purpose: I28 across a merge of `main` into `questions/integration` that changes the mainnet build (BASE's header,
#          the rule): builds main's tip with the named commits outside the expansion applied, in a scratch worktree,
#          and the merge commit, both for mainnet, and passes only when the two are byte for byte the same. It prints
#          the line to record; BASE then moves to the merge commit in a named commit of its own.
# Version: 0.1.0
# Sprint:  44 (the question expansion's scaffold and mainnet guard; its fix round)
#
# Usage, from the repository root (needs the pinned Solana CLI; sends nothing anywhere):
#   MAINNET_FEATURES=mainnet bash scripts/i28/main-merge.sh <main's tip> <merge commit>
# Exit 0 with the record line when equal; 1 when they differ, when a named commit does not apply on main's tip, or when
# the merge commit does not contain main's tip.
# shellcheck disable=SC2312
set -euo pipefail

# The named commits outside the expansion, in order (spec section 12): T-3b, and kind 6 retired. A later named commit
# is appended here in the commit that names it.
NAMED=(f95b3e6922cae82a655352473f8fb6c7056faec8 538787754055fdc83138e965642bb33fde2fdbd5)

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tip="$(git rev-parse --verify "${1:?usage: main-merge.sh <main tip> <merge commit>}^{commit}")"
merge="$(git rev-parse --verify "${2:?usage: main-merge.sh <main tip> <merge commit>}^{commit}")"
git merge-base --is-ancestor "$tip" "$merge" || {
  echo "::error::$merge does not contain main's tip $tip" >&2
  exit 1
}
out="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/i28-main-merge"
work="$out/worktree"
rm -rf "$out"
mkdir -p "$out"
cleanup() { git worktree remove --force "$work" >/dev/null 2>&1 || true; }
trap cleanup EXIT

# main's tip with each named commit it does not already hold, cherry-picked in a detached scratch worktree.
git worktree add --quiet --detach "$work" "$tip"
for named in "${NAMED[@]}"; do
  if git merge-base --is-ancestor "$named" "$tip"; then
    echo "main already holds $named"
    continue
  fi
  if ! git -C "$work" -c user.name=i28 -c user.email=i28@localhost cherry-pick --no-edit "$named" >/dev/null; then
    git -C "$work" cherry-pick --abort >/dev/null 2>&1 || true
    echo "::error::the named commit $named does not apply on main's tip $tip: apply it by hand, then build again" >&2
    exit 1
  fi
done
scratch="$(git -C "$work" rev-parse HEAD)"

bash "$here/mainnet-build.sh" "$scratch" "$out/scratch" "$out/src"
bash "$here/mainnet-build.sh" "$merge" "$out/merge" "$out/src"
a="$(sha256sum "$out/scratch/brot_markets.so" | cut -d' ' -f1)"
b="$(sha256sum "$out/merge/brot_markets.so" | cut -d' ' -f1)"
if [ "$a" != "$b" ]; then
  echo "::error::the merge's mainnet build ($b) is not main's tip with the named commits ($a): the merge changed it" >&2
  exit 1
fi
echo "equal: main $tip with the named commits (scratch $scratch) and the merge $merge both build to $a"
echo "record in BASE, in a named commit:"
echo "$merge $a"
