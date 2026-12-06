#!/usr/bin/env bash
# Purpose: I28 on a pull request: take the head's base instead of the target's when another long-lived branch
#          already accepted it (questions/integration into main, or main into questions/integration), so a base
#          move is red once, on the pull request that makes it, and not again on each later pull request that carries it.
# Version: 0.1.0
# Sprint:  57 (after the close: PR #226 failed I28 only because main's BASE lagged questions/integration's)
#
# Usage, from the repository root of a checkout with every branch fetched (CI: fetch-depth 0):
#   bash <guard folder>/accepted-base.sh <guard folder> <target branch> [<head commit, default HEAD>]
# The guard folder holds the target branch's copies of BASE and of the scripts, so this script and its list of
# trusted branches are the target's: a pull request cannot add its own branch to the list. It rewrites
# <guard>/BASE with the head's copy only when all of these hold:
#   1. the head's base line differs from the target's;
#   2. a trusted branch other than the target (origin/<branch>) has exactly the head's base line in its BASE;
#   3. the target's base commit is an ancestor of the head's base commit (a base only moves forward).
# Otherwise it leaves the target's BASE in place, and compare.sh judges against it as before. A pull request that
# itself moves the base still fails I28: no trusted branch carries its new line yet. That red, and the founder's
# word to merge it, is the review of the mainnet build; this script only stops it from repeating downstream.
# shellcheck disable=SC2312
set -euo pipefail

guard="${1:?guard folder}"
target="${2:?target branch}"
head="${3:-HEAD}"
trusted=(main questions/integration)

data_line() { grep -v '^#' | grep -m1 -E '^[0-9a-f]{40} [0-9a-f]{64}$' || true; }

target_line="$(data_line < "$guard/BASE")"
head_line="$(git show "$head:scripts/i28/BASE" 2>/dev/null | data_line)"
if [ -z "$target_line" ] || [ -z "$head_line" ] || [ "$target_line" = "$head_line" ]; then
  echo "I28 keeps the target's base (${target_line%% *})"
  exit 0
fi
for branch in "${trusted[@]}"; do
  [ "$branch" != "$target" ] || continue
  git cat-file -e "origin/$branch:scripts/i28/BASE" 2>/dev/null || continue
  [ "$(git show "origin/$branch:scripts/i28/BASE" | data_line)" = "$head_line" ] || continue
  if ! git merge-base --is-ancestor "${target_line%% *}" "${head_line%% *}" 2>/dev/null; then
    echo "::warning::origin/$branch carries the head's base ${head_line%% *}, but it does not descend from the target's ${target_line%% *}: I28 keeps the target's"
    exit 0
  fi
  git show "$head:scripts/i28/BASE" > "$guard/BASE"
  echo "I28 takes the head's base ${head_line%% *}: origin/$branch already accepted it (the target's was ${target_line%% *})"
  exit 0
done
echo "I28 keeps the target's base (${target_line%% *}): no trusted branch carries the head's ${head_line%% *}"
echo "::notice::this pull request moves I28's base: it fails until merged on the founder's word, as scripts/i28/BASE says"
