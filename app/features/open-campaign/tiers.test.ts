/**
 * Purpose: the creation box's amount follows the config's tier prices, whatever the admin set them to: an amount that
 *          names an offered tier stays, any other moves to the first tier's price, and nothing moves before the
 *          config is read.
 * Version: 0.0.1
 * Sprint:  outside the roadmap (2026-11-23): devnet prices a tester can pay
 */
import { describe, expect, test } from "bun:test";

import { DEFAULT_TIER_PRICES, offeredUsd, onOfferedTier, tierOfUsd } from "./tiers";

const DEVNET = [5n, 25n, 100n];

describe("offeredUsd", () => {
  test("the starting amount moves to the first tier when the config's prices are not the defaults", () => {
    expect(offeredUsd("500", DEVNET)).toBe("5");
    expect(tierOfUsd(offeredUsd("500", DEVNET), DEVNET)).toBe(1);
  });

  test("an amount that names an offered tier stays", () => {
    expect(offeredUsd("25", DEVNET)).toBe("25");
    expect(offeredUsd("500", DEFAULT_TIER_PRICES)).toBe("500");
    expect(offeredUsd("10000", DEFAULT_TIER_PRICES)).toBe("10000");
  });

  test("nothing moves before the config is read", () => {
    expect(offeredUsd("500", [])).toBe("500");
    const draft = { usd: "500", credit: true };
    expect(onOfferedTier(draft, null)).toBe(draft);
  });

  test("a draft moves over the offered tiers only, and a move drops the credit picked for the old amount", () => {
    const tier = (priceUsd: bigint) => ({ priceUsd });
    const table = { count: 3, tiers: [tier(5n), tier(25n), tier(100n), tier(0n)] };
    const picked: { usd: string; credit: boolean } = { usd: "500", credit: true };
    expect(onOfferedTier(picked, table)).toEqual({ usd: "5", credit: false });
    const kept = { usd: "100", credit: true };
    expect(onOfferedTier(kept, table)).toBe(kept);
    expect(onOfferedTier({ usd: "0", credit: false }, table)).toEqual({ usd: "5", credit: false });
  });
});
