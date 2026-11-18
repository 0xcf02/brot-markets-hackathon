#!/usr/bin/env bash
# Purpose: I28 (QUESTION-FORMATS-SPEC section 12): builds the mainnet variant of brot-markets at one commit, from
#          that commit's tracked files only (`git archive` into a scratch folder), so the base and the head are built
#          the same way, by the same toolchain, in the same job.
# Version: 0.1.0
# Sprint:  44 (the question expansion's scaffold and mainnet guard)
#
# Usage, from the repository root:
#   bash scripts/i28/mainnet-build.sh <commit> <output folder> [<scratch folder>]
# Writes <output folder>/brot_markets.so and prints its SHA-256. `--no-default-features` because the devnet build's
# default features carry `question-formats`, which `mainnet` refuses at compile time; on a commit whose default
# features are empty (the base) it changes nothing. A commit's own `--locked` lockfile is used.
# shellcheck disable=SC2312
set -euo pipefail

commit="${1:-}"
out="${2:-}"
scratch="${3:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/i28-src}"
[ -n "$commit" ] && [ -n "$out" ] || {
  echo "usage: mainnet-build.sh <commit> <output folder> [<scratch folder>]" >&2
  exit 2
}
[ -f Cargo.lock ] && [ -f programs/brot-markets/Cargo.toml ] || {
  echo "run it from the repository root" >&2
  exit 2
}
sha="$(git rev-parse --verify "$commit^{commit}")"
src="$scratch/tree"
rm -rf "$src"
mkdir -p "$src" "$out"
out="$(cd "$out" && pwd)"
git archive "$sha" | tar -x -C "$src"
# A target folder of its own, inside the scratch tree, whatever CARGO_TARGET_DIR says. Cargo gives this crate the same
# unit hash wherever its checkout lies, so a shared target folder can hand one build another tree's library: measured
# twice in Sprint 44 (an older commit extracted after a newer one came out as the newer one's bytes, and a base built
# after a probe came out as the probe's, though every file had been stamped). Nothing is reused; every build is whole.
(
  cd "$src"
  env -u CARGO_TARGET_DIR cargo build-sbf --manifest-path programs/brot-markets/Cargo.toml --sbf-out-dir "$out" \
    --no-default-features --features mainnet -- --locked
)
rm -rf "$src"
printf '%s  %s (mainnet build of %s)\n' "$(sha256sum "$out/brot_markets.so" | cut -d' ' -f1)" \
  "$out/brot_markets.so" "$sha"
