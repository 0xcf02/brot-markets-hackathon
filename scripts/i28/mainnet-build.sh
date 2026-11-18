#!/usr/bin/env bash
# Purpose: I28 (QUESTION-FORMATS-SPEC section 12): builds the mainnet variant of brot-markets at one commit, from
#          that commit's tracked files only (`git archive` into a scratch folder), so the base and the head are built
#          the same way, by the same toolchain, in the same job; and proves the scratch tree holds every program input
#          as the commit's own blob, so `.gitattributes` (`export-ignore`, `export-subst`) cannot drop or edit one.
# Version: 0.2.0 (Sprint 44's fix round: `$MAINNET_FEATURES`, the input check)
# Sprint:  44 (the question expansion's scaffold and mainnet guard)
#
# Usage, from the repository root:
#   MAINNET_FEATURES=mainnet bash scripts/i28/mainnet-build.sh <commit> <output folder> [<scratch folder>]
# Writes <output folder>/brot_markets.so and prints its SHA-256. `--no-default-features` because the devnet build's
# default features carry `question-formats`, which `mainnet` refuses at compile time; on a commit whose default
# features are empty (the base) it changes nothing. `MAINNET_FEATURES` is CI's one list of the mainnet build's
# features (ci.yml), `mainnet` when unset. A commit's own `--locked` lockfile is used.
# shellcheck disable=SC2312
set -euo pipefail

commit="${1:-}"
out="${2:-}"
scratch="${3:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/i28-src}"
features="${MAINNET_FEATURES:-mainnet}"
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

# Every input the build reads (the program's crate, the test-only proxy beside it, the workspace manifest, the lock,
# the toolchain pin and cargo's config) is in the scratch tree as the commit's blob, byte for byte.
inputs="$scratch/inputs"
git ls-tree -r "$sha" -- programs tests/programs Cargo.toml Cargo.lock rust-toolchain.toml .cargo >"$inputs"
if grep -qvE '^100(644|755) blob ' "$inputs"; then
  echo "::error::a program input of $sha is not a regular file (a link or a submodule): I28 cannot vouch for it" >&2
  exit 1
fi
cut -f1 "$inputs" | cut -d' ' -f3 >"$scratch/expected"
cut -f2 "$inputs" | (cd "$src" && git hash-object --no-filters --stdin-paths) >"$scratch/actual"
if ! cmp -s "$scratch/expected" "$scratch/actual"; then
  echo "::error::the scratch tree of $sha does not hold every program input as committed: check .gitattributes" >&2
  exit 1
fi

# A target folder of its own, inside the scratch tree, whatever CARGO_TARGET_DIR says. Cargo gives this crate the same
# unit hash wherever its checkout lies, so a shared target folder can hand one build another tree's library: measured
# twice in Sprint 44 (an older commit extracted after a newer one came out as the newer one's bytes, and a base built
# after a probe came out as the probe's, though every file had been stamped). Nothing is reused; every build is whole.
(
  cd "$src"
  env -u CARGO_TARGET_DIR cargo build-sbf --manifest-path programs/brot-markets/Cargo.toml --sbf-out-dir "$out" \
    --no-default-features --features "$features" -- --locked
)
rm -rf "$src" "$inputs" "$scratch/expected" "$scratch/actual"
printf '%s  %s (mainnet build of %s)\n' "$(sha256sum "$out/brot_markets.so" | cut -d' ' -f1)" \
  "$out/brot_markets.so" "$sha"
