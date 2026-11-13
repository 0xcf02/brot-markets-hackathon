/**
 * Purpose: a campaign row's picture (2026-11-13, "Closing soon" with the question's token), pure: a price or closing
 *          price campaign takes its asset's own logo file (BTC, SOL; none for an asset without one), a graduation or a
 *          pool average its token's icon from the icon service, a burn its mint's, and the kinds that name no token
 *          none; the row then draws the kind tile, and the picture over it once loaded.
 *          Filter: `bun test tests/ -t "a campaign row's picture"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-13
 */
import { describe, expect, test } from "bun:test";

/** Imported by a computed path, so the tests' typecheck does not follow it into the site's TSX. */
const site = (path: string) => `${import.meta.dir}/../../app/${path}`;

const MINT = "Dz9mQ9NzkBcCsuGPFJ3r1bS4wgqKMHBPiVuniW8Mbonk";
const POOL = "12uLN2texEDbadM4WzJm6Dry8Quc8qFpDQEwhSdi7Dny";
const token = { mint: MINT, ticker: "BONK", reviewed: null };

describe("a campaign row's picture", () => {
  test("a price by its asset's file, a token by the icon service, the other kinds none", async () => {
    const { cardIconUrl } = await import(site("features/campaigns/card-icon.tsx"));
    const card = (kind: string, asset: string | null, extra = {}) => ({ kind, asset, metricAccount: POOL, ...extra });
    expect(cardIconUrl(card("PriceTouch", "BTC/USD"))).toBe("/img/tokens/btc.png");
    expect(cardIconUrl(card("PriceAtClose", "SOL/USD"))).toBe("/img/tokens/sol.png");
    expect(cardIconUrl(card("PriceTouch", "NAV.ACRED/USD"))).toBeNull();
    expect(cardIconUrl(card("DbcGraduated", null, { token }))).toEndWith(`/api/v1/icons/${MINT}`);
    expect(cardIconUrl(card("PoolPriceAverage", "BONK/SOL", { token }))).toEndWith(`/api/v1/icons/${MINT}`);
    expect(cardIconUrl(card("DbcGraduated", null, { token: null }))).toBeNull();
    expect(cardIconUrl({ kind: "SupplyAtMost", asset: null, metricAccount: MINT })).toEndWith(`/api/v1/icons/${MINT}`);
    for (const kind of ["StakeAtLeast", "StakePoolTvlAtLeast", "DammV2LockedAtLeast", "CheckinMirror"])
      expect(cardIconUrl(card(kind, null))).toBeNull();
  });
});
