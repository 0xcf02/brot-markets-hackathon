/**
 * Purpose: a house opening of kinds 9 to 18 is a demonstration on every win surface of the site, whatever the indexer's
 *          `house_demo` says (QUESTION-FORMATS-SPEC 7.9 rule 3; Sprint 54 red team M1): the one helper (`isHouseDemo`, from the
 *          `origin` and the `kind`, by number or by name, the range the services' `demo-kinds.ts` holds); the closed win that the
 *          site-wide notice and the share link read (`closedWinCampaignOf`: demo, and no share key in the view); the campaign
 *          page's win (`pageWinCampaign`, which `payout-panel.tsx` uses); and My wins and "Biggest win" (`hiddenDemo`, the row
 *          `withClosed` writes). A wallet's own opening of the same kinds, and any other kind, keeps its win. Needs no binary.
 *          Filter: `bun test tests/site/house-demo-wins.test.ts`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw, fix round)
 */
import { describe, expect, test } from "bun:test";

import { Origin, ReaderKind } from "@brot/sdk/read";

import { pageWinCampaign } from "../../app/features/campaign-page/win-campaign";
import { ISLAND_FIRST } from "../../app/features/campaigns/closed-fixtures";
import { withClosed } from "../../app/features/my-entries/closed-rows";
import type { Row } from "../../app/features/my-entries/model";
import { hiddenDemo } from "../../app/features/my-wins/model";
import { isHouseDemo } from "../../app/features/victory/house-demo";
import { closedWinCampaignOf, winView } from "../../app/features/victory/present";

const KINDS_9_TO_18 = Object.entries(ReaderKind).flatMap(([name, n]) =>
  typeof n === "number" && n >= 9 && n <= 18 ? [name] : [],
);
const item = (kind: string, origin: string, more: Record<string, unknown> = {}) =>
  ({ ...ISLAND_FIRST, kind, origin, state: "paid", outcome: "Yes", ...more }) as typeof ISLAND_FIRST;
const win = {
  put: { yes: 1_000_000_000n, no: 0n, turbo: 0n, voucher: 0n },
  back: { amount: 1_900_000_000n, turbo: 0n },
  settledAt: 1_794_624_000n,
  key: { signature: "5".repeat(88), ix: 0, inner: 0 },
};

describe("a house demonstration of kinds 9 to 18 on the win surfaces", () => {
  test("the helper: a house opening of kinds 9 to 18, by number or by name; no other origin, no other kind", () => {
    expect(KINDS_9_TO_18).toHaveLength(10);
    for (const name of KINDS_9_TO_18) {
      expect(isHouseDemo({ kind: name, origin: "House" })).toBe(true);
      expect(isHouseDemo({ kind: ReaderKind[name as keyof typeof ReaderKind], origin: Origin.House })).toBe(true);
      expect(isHouseDemo({ kind: name, origin: "Paid" })).toBe(false);
      expect(isHouseDemo({ kind: name, origin: Origin.Credit })).toBe(false);
    }
    for (const name of ["PriceTouch", "DbcGraduated", "CakeAnswer", "NoSuchKind"]) {
      expect(isHouseDemo({ kind: name, origin: "House" })).toBe(false);
    }
    expect(isHouseDemo({ kind: "ClockAtLeast", origin: "NoSuchOrigin" })).toBe(false);
  });

  test("the closed win (the site-wide notice, the share link): a demonstration whatever the indexer's flag says", () => {
    for (const name of KINDS_9_TO_18) {
      for (const flag of [false, true, null, undefined]) {
        expect(closedWinCampaignOf(item(name, "House", { house_demo: flag })).demo).toBe(true);
      }
      expect(closedWinCampaignOf(item(name, "Paid", { house_demo: false })).demo).toBe(false);
    }
    const shown = (c: ReturnType<typeof closedWinCampaignOf>) => winView(c, win, "q", null, "x/c/1", true).shareKey;
    expect(shown(closedWinCampaignOf(item("DammV2FeesAtLeast", "House", { house_demo: false })))).toBeNull();
    expect(shown(closedWinCampaignOf(item("DammV2FeesAtLeast", "Paid", { house_demo: false })))).not.toBeNull();
  });

  test("the campaign page's win has no share link for a house opening of kinds 9 to 18, and keeps it for a wallet's", () => {
    const campaign = (kind: number, origin: number) =>
      ({
        id: 7n,
        kind,
        origin,
        currency: 0,
        outcome: 1,
        poolYes: 1n,
        poolNo: 1n,
        prizeLamports: 1n,
        sponsorPrizeLamports: 0n,
        resolvedAt: 5n,
      }) as never;
    expect(pageWinCampaign(campaign(ReaderKind.DammV2FeesAtLeast, Origin.House), null).demo).toBe(true);
    expect(pageWinCampaign(campaign(ReaderKind.HubBurnedAtLeast, Origin.House), null).demo).toBe(true);
    expect(pageWinCampaign(campaign(ReaderKind.DammV2FeesAtLeast, Origin.Paid), null).demo).toBe(false);
    expect(pageWinCampaign(campaign(ReaderKind.PriceTouch, Origin.House), null).demo).toBe(false);
  });

  test("My wins and Biggest win: the closed row of a house opening is hidden, and the item's own flag cannot show it", () => {
    const shell = {
      campaign: ISLAND_FIRST.campaign,
      state: "closedAccount",
      sentence: null,
      title: "x",
    } as unknown as Row;
    for (const name of KINDS_9_TO_18) {
      const row = withClosed(shell, item(name, "House", { house_demo: false }));
      expect(row.houseKind).toBe(true);
      expect(hiddenDemo(row)).toBe(true);
      expect(hiddenDemo(row, new Map([[row.campaign, false]]))).toBe(true);
    }
    const own = withClosed(shell, item("DammV2FeesAtLeast", "Paid", { house_demo: false }));
    expect([own.houseKind, hiddenDemo(own)]).toEqual([false, false]);
  });
});
