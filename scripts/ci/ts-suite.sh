#!/usr/bin/env bash
# Purpose: the TypeScript suite as CI runs it, whole or without the program's own tests. Unless FULL=false it is
#          `bun run test` (tests/, app/ and services/). With FULL=false it is the same command less tests/brot and
#          tests/fixtures.test.ts, which read only the program binary, the SDK, their fixtures and the scripts that
#          scripts/ci/changed-areas.js sends to `ts_full`: a change that leaves `ts_full` off cannot reach them.
#          On 2026-11-18 that was 510 of the suite's 639 files, in 72 of its 241 seconds.
# Version: 0.1.0
# Sprint:  CI minutes (2026-11-18)
# Usage:   FULL=true|false bash scripts/ci/ts-suite.sh   (from the repository root; BROT_V1_SWITCHES passes through)
set -euo pipefail
if [ "${FULL:-true}" != "false" ]; then
  exec bun run test
fi
echo "ts-suite: tests/brot and tests/fixtures.test.ts left out (no changed path reaches them)"
exec bun test --path-ignore-patterns='tests/brot/**' --path-ignore-patterns='tests/fixtures.test.ts' tests/ app/ services/
