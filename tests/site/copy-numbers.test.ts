/**
 * Purpose: the site's numbers are each campaign's or the config's, never written into its words (Sprint 34's copy
 *          sweep): the copy functions that state a rate say the rate they are given (a fee of 7%, a share of 2.5%, a
 *          prize share of 70%, a one-sided fee of 0.5%), and no copy file of the site (the panel's aside) still states
 *          the v4 opening's split ("90%", "90/10", "10% opening fee") or calls a product "Bake-off".
 *          Filter: `bun test tests/ -t "copy numbers come from the campaign"`.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { SPONSOR } from "../../app/features/campaign-page/copy-v5";
import { STATES } from "../../app/features/campaign-page/copy-states";
import { TURBO } from "../../app/features/entry/copy-turbo";
import { FEES } from "../../app/features/fees/copy";
import { MONEY } from "../../app/features/open-campaign/copy-money";
import { TIERS } from "../../app/features/open-campaign/copy-v5";

const COPY = [...new Bun.Glob("app/features/**/copy*.ts").scanSync({ cwd: "." })].filter(
  (f) => !f.includes("/admin/") && !f.includes("node_modules"),
);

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
});
