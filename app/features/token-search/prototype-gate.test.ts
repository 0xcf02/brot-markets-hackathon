/**
 * Purpose: the prototype pages stay off on the public sites: the gate (on in development, and in production only with
 *          BROT_PROTOTYPES=on), /prototype/token-search answering Next's 404 in a production build without it, and no
 *          site build config in deploy/ turning it on.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */
import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { prototypesShown } from "./prototype-gate";

const ROOT = join(import.meta.dir, "../../..");
/** process.env without Next's read-only NODE_ENV type: the test plays a production server. */
const env = process.env as Record<string, string | undefined>;
const saved = { NODE_ENV: env.NODE_ENV, BROT_PROTOTYPES: env.BROT_PROTOTYPES };

afterEach(() => {
  for (const [name, value] of Object.entries(saved))
    if (value === undefined) delete env[name];
    else env[name] = value;
});

describe("the prototype pages", () => {
  test("shown in development; in production only with BROT_PROTOTYPES=on", () => {
    expect(prototypesShown({ NODE_ENV: "development" })).toBe(true);
    expect(prototypesShown({ NODE_ENV: "production", BROT_PROTOTYPES: "on" })).toBe(true);
    for (const flag of [undefined, "", "off", "ON", "1", "true"])
      expect(prototypesShown({ NODE_ENV: "production", BROT_PROTOTYPES: flag })).toBe(false);
  });

  test("/prototype/token-search answers Next's 404 in a production build with the flag off", async () => {
    const { default: Page } = await import("../../app/prototype/token-search/page");
    env.NODE_ENV = "production";
    for (const flag of [undefined, "off"]) {
      if (flag === undefined) delete env.BROT_PROTOTYPES;
      else env.BROT_PROTOTYPES = flag;
      let digest: unknown = null;
      try {
        Page();
      } catch (error) {
        digest = (error as { digest?: unknown }).digest;
      }
      expect(digest).toBe("NEXT_HTTP_ERROR_FALLBACK;404");
    }
    env.BROT_PROTOTYPES = "on";
    expect(() => Page()).not.toThrow();
  });

  test("no site build config in deploy/ turns them on", () => {
    for (const file of ["deploy/vps/site-build.conf", "deploy/vps/v5-staging/site-build.conf"]) {
      const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
      const set = lines.filter((line) => /^\s*BROT_PROTOTYPES\s*=/.test(line));
      expect(`${file}: ${set.filter((line) => !/^\s*BROT_PROTOTYPES\s*=\s*(off)?\s*$/.test(line)).join()}`).toBe(
        `${file}: `,
      );
    }
  });
});
