/**
 * Purpose: the v5 pass's Playwright configuration (Sprint 36 lane s36b; @playwright/test 1.63.0, its headless shell in
 *          ~/.cache/ms-playwright): the site of the local v5 stack at SITE_ORIGIN (port base + 8, scripts/e2e-v5/ports.ts),
 *          the journey files in their alphabetical order (`*.pass.ts`, a name `bun test tests/` never collects), one
 *          worker, since every journey moves the one shared chain and the later ones read what the earlier made; the
 *          desktop width by default (shoot.ts takes each screen at 1440 and 390 px, light and dark). Any request the
 *          browser makes off this machine is aborted and counted (guard.ts). Run it through scripts/e2e-v5/pass.sh.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { homedir } from "node:os";
import { join } from "node:path";

import { defineConfig } from "@playwright/test";

import { SITE_ORIGIN } from "../../scripts/e2e-v5/ports";

export default defineConfig({
  testDir: ".",
  testMatch: "*.pass.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 900_000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  outputDir: join(homedir(), ".cache", "bt-qa", "playwright-results"),
  use: {
    baseURL: SITE_ORIGIN,
    viewport: { width: 1440, height: 900 },
    trace: "off",
    screenshot: "only-on-failure",
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
    // Below page.route: Chromium resolves no name but localhost, so no prefetch or internal fetch can leave either.
    launchOptions: { args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"] },
  },
});
