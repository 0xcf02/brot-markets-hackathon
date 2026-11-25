/**
 * Purpose: a pot page never shows or forwards a preparation's raw error text (Sprint 49's privacy review, L1; Sprint 50):
 *          the SDK's `PotPreparationError` carries the summary's lines, which name the signer, the pot and its token account,
 *          in `detail` only, its `message` naming nothing; the two hooks (the join's and the opening's) put into a step the
 *          SDK's own refusal text (`isRefusal`: a plain sentence of the program's error table) and otherwise the page's own
 *          short line, and never an error's message otherwise; and the page's short line names no wallet, pot or account.
 *          Needs no binary. Filter: `bun test tests/ -t "a pot page's errors"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { PotPreparationError } from "@brot/sdk/tx";

import { POT_COPY } from "../../app/features/pot/copy";

const app = (path: string) => readFileSync(`${import.meta.dir}/../../app/${path}`, "utf8");
const ADDRESS = /[1-9A-HJ-NP-Za-km-z]{32,44}/;

describe("a pot page's errors", () => {
  test("the SDK's preparation error names nothing in its message; the lines stay in `detail`", () => {
    const lines =
      "Open pot 5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o: created by 6G2dTdHbeKVTyaNMcvgjZvx6c2x4Dq7uAAevsVf1uVNm";
    for (const what of ["opening", "join"] as const) {
      const error = new PotPreparationError(what, lines);
      expect(error.message).toBe(`the SDK built a pot ${what} its summary does not trust: nothing was signed`);
      expect(ADDRESS.test(error.message)).toBe(false);
      expect([error.name, error.detail]).toEqual(["PotPreparationError", lines]);
      expect(error).toBeInstanceOf(Error);
    }
  });

  test("the hooks show an error's text only when it is the SDK's own refusal, never any other", () => {
    for (const file of ["features/pot/use-pot-join.ts", "features/pot-open/use-pot-open.ts"]) {
      const source = app(file);
      const lines = source
        .split("\n")
        .filter((line) => /\berror\.message\b|String\(error\)|error\.stack|console\.\w+\(/.test(line));
      for (const line of lines) expect([file, line, line.includes("isRefusal(error)")]).toEqual([file, line, true]);
      // A catch never hands the raw error to the step: it sets `failed`, or a refusal's own sentence.
      expect(source).toContain('{ step: "failed" }');
      expect(source).not.toMatch(/step: "failed",\s*(error|why|message)/);
    }
  });

  test("the page's short line names no wallet, pot or account", () => {
    for (const text of [POT_COPY.failed, POT_COPY.failedTip, POT_COPY.stale, POT_COPY.unread, POT_COPY.notFound])
      expect(ADDRESS.test(text)).toBe(false);
    expect(POT_COPY.failed).toBe("Something went wrong preparing this. Nothing was signed.");
  });
});
