/**
 * Purpose: the site's numbers are each campaign's or the config's, never written into its words (Sprint 34's copy
 *          sweep): the copy functions that state a rate say the rate they are given (a fee of 7%, a share of 2.5%, a
 *          prize share of 70%, a one-sided fee of 0.5%), and no copy file of the site (the panel's aside) still states
 *          the v4 opening's split ("90%", "90/10", "10% opening fee") or calls a product "Bake-off", nor a creator's
 *          "1%" or an opening's "US$500" outside the constants kept on purpose (KEPT, each with its reason); v4's
 *          fixed schedule is gone too: no "6-hour review" (the review rule says the campaign's own window), no "24 hours
 *          to 7 days" close, no "3 to 90 days" in the box's link and search; and since 2026-11-17 no typed 12-hour
 *          window either: the 12 hours come from each campaign's stored window.
 *          Filter: `bun test tests/ -t "copy numbers come from the campaign"`.
 * Version: 0.3.1 (2026-11-17: the 12-hour window, never typed; 0.3.0, Sprint 34's review: v4's schedule; 0.2.0, the
 *          1% and US$500 guard; 0.1.0)
 * Sprint:  34 (the site for v5)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { SPONSOR } from "../../app/features/campaign-page/copy-v5";
import { STATES, reviewSpan } from "../../app/features/campaign-page/copy-states";
import { TURBO } from "../../app/features/entry/copy-turbo";
import { FEES } from "../../app/features/fees/copy";
import { MONEY } from "../../app/features/open-campaign/copy-money";
import { TIERS } from "../../app/features/open-campaign/copy-v5";

const COPY = [...new Bun.Glob("app/features/**/copy*.ts").scanSync({ cwd: "." })].filter(
  (f) => !f.includes("/admin/") && !f.includes("node_modules"),
);

/** A 1% the words may keep: each is a constant of the SDK or the program, not a campaign's or the config's rate. */
const KEPT: readonly (readonly [RegExp, string])[] = [
  [/quote plus 1%/, "the SDK's opening margin (`marginBps`, 100 by default): the signed maximum above the quote"],
  [/moved more than 1%/, "the same margin, in the program's refusal when the price moved past it"],
  [/within 1% of the target/, "the join lock's price buffer (`buffer_refuses`, knowable.ts)"],
  [/at least 1% between/, "the target's minimum distance from the value now (readers/shared.rs, `min_distance`)"],
];

/** The words only: block and line comments dropped, so a header's history never counts as copy. */
const words = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("copy numbers come from the campaign", () => {
  test("each rate the words state is the one they are given", () => {
    expect(FEES.exampleIntro(700, 250)).toContain("a fee of 7% and a creator's share of 2.5%");
    expect(FEES.rows.fee(700)).toBe("Brot's fee: 7% of the NO side");
    expect(FEES.oneSidedIntro(50)).toContain("0.5% in this example");
    expect(STATES.split("YES", 250)).toContain("the creator's 2.5%");
    expect(STATES.split("YES", 0)).not.toContain("creator");
    expect(STATES.oneSided(50)).toContain("less 0.5%");
    expect(TIERS.prize(7_000)).toBe("70% becomes the pot's prize");
    expect(TIERS.share(120)).toBe("your share: 1.2% of the entries");
    expect(SPONSOR.split(7_000)).toContain("70% of what you pay");
    expect(TURBO.what(300, 1_500)).toContain("3% of your entry");
    expect(TURBO.what(300, 1_500)).toContain("keeps 15%");
    expect(MONEY.onEntries("7%", "2.5%")).toContain("7%");
  });

  test("no copy file states the v4 opening's split or the retired name", () => {
    expect(COPY.length).toBeGreaterThan(20);
    const hits = COPY.flatMap((file) => {
      const text = readFileSync(file, "utf8");
      return [/\b90%(?! full)/, /\b90\/10\b/, /10% opening fee/, /\bbake-?off\b/i]
        .filter((rule) => rule.test(text))
        .map((rule) => `${file}: ${rule}`);
    });
    expect(hits).toEqual([]);
  });

  test("no copy file states a fixed 1% or US$500 but the constants kept on purpose", () => {
    const hits = COPY.flatMap((file) =>
      words(readFileSync(file, "utf8"))
        .split("\n")
        .filter((line) => /(?<![\d.])1%|US\$\s?500\b/.test(line))
        .filter((line) => !KEPT.some(([rule]) => rule.test(line)))
        .map((line) => `${file}: ${line.trim()}`),
    );
    expect(hits).toEqual([]);
    for (const [, reason] of KEPT) expect(reason.length).toBeGreaterThan(20);
  });

  test("the review window is the campaign's own, and v4's fixed schedule is gone (Sprint 34's review)", () => {
    // Any stored window in words: spec 1.0.13 §5.4's 12 hours (since 2026-11-17), and what a campaign opened under
    // the bounds of 2026-10-25 keeps (90 minutes, 3 hours, 6 hours), an hour, and minutes rounded up.
    expect([43_200, 5_400, 10_800, 21_600, 3_600, 61].map(reviewSpan)).toEqual([
      "12 hours",
      "90 minutes",
      "3 hours",
      "6 hours",
      "1 hour",
      "2 minutes",
    ]);
    expect(STATES.reviewRule(43_200)).toStartWith("For 12 hours the team can confirm");
    expect(STATES.reviewRule(5_400)).toStartWith("For 90 minutes the team can confirm");
    const fixed = [
      /\b6-hour\b/i,
      /\bsix-hour\b/i,
      /\bfor 6 hours\b/i,
      /\b12-hour\b/i,
      /\btwelve-hour\b/i,
      /\bfor (12|twelve) hours\b/i,
      /24 hours (and|or|to) (never more than )?7 days/i,
    ];
    const copyHits = COPY.flatMap((file) =>
      fixed.filter((rule) => rule.test(words(readFileSync(file, "utf8")))).map((rule) => `${file}: ${rule}`),
    );
    expect(copyHits).toEqual([]);
    for (const file of ["app/features/open-campaign/prefill.ts", "app/features/open-campaign/search.ts"])
      expect(`${file}: ${/3 to 90|Math\.min\(90|>= 3 &&/.test(readFileSync(file, "utf8"))}`).toBe(`${file}: false`);
  });
});
