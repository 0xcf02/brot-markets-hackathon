// Purpose: the build-log gatherer's two rules: a commit belongs to the week it was written in (author date, so a
//          rebase does not move it), once per subject; and the fixes nobody outside the code meets are left out with
//          their reason.
// Version: 0.1.0
// Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)

import { describe, expect, test } from "bun:test";

import { commitsOf, mondayUtc, splitFixes } from "../../scripts/build-log/gather";

const line = (hash: string, written: string, subject: string) => [hash, "someone", written, subject].join("\x1f");

describe("the week's commits", () => {
  // git log prints newest first.
  const log = [
    line("c3", "2026-11-09T00:00:00Z", "fix(site): next week"),
    line("c2", "2026-11-05T12:00:00Z", "fix(site): the wallet reconnects"),
    line("c1", "2026-11-03T12:00:00Z", "fix(site): the wallet reconnects"),
    line("c0", "2026-10-28T12:00:00Z", "fix(site): rebased this week, written before"),
    line("f1", "2026-11-04T12:00:00Z", "feat(bot): verify by wallet"),
  ].join("\n");

  test("by author date, once per subject, oldest first", () => {
    expect(commitsOf(log, "fix", "2026-11-02", "2026-11-09").map((c) => c.hash)).toEqual(["c1"]);
    expect(commitsOf(log, "feat", "2026-11-02", "2026-11-09").map((c) => c.hash)).toEqual(["f1"]);
  });

  test("the week starts on Monday, UTC", () => {
    expect(mondayUtc(Date.parse("2026-11-08T23:00:00Z"))).toBe("2026-11-02");
    expect(mondayUtc(Date.parse("2026-11-09T00:00:00Z"))).toBe("2026-11-09");
  });
});

describe("what counts as a bug", () => {
  const c = (subject: string) => ({ hash: "h", author: "a", subject });

  test("the build, records, tests, review rounds and code upkeep are left out, with why", () => {
    const { counted, leftOut } = splitFixes([
      c("fix(ci): the three reds"),
      c("fix(docs): the news text"),
      c("fix(e2e-v5): the port base"),
      c("fix(deploy): lane s36d's review lows"),
      c("fix(pretzel): the settings in the two Pretzel tests"),
      c("fix(admin): o cabeçalho volta a citar o Q1"),
      c("fix(ops): the install allows only its own paths"),
      c("fix(site): reconnect the remembered wallet"),
    ]);
    expect(counted.map((x) => x.subject)).toEqual([
      "fix(ops): the install allows only its own paths",
      "fix(site): reconnect the remembered wallet",
    ]);
    expect(leftOut.map((x) => x.why)).toEqual(["scope", "scope", "scope", "review round", "tests", "code upkeep"]);
  });
});
