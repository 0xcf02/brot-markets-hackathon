/**
 * Purpose: the creator's own prize floor (Sprint 34's review, finding 20): the least whole US$ whose charge, as the
 *          program converts it, reaches the campaign's minimum entry, so the page offers what the program accepts
 *          (`SponsorAmountOutOfRange` below it); without a SOL/USD reading, US$1 with the lamport floor carried, the
 *          SDK's `prepareSponsorPrize` still checking before anything is signed. A third party's range is unchanged.
 *          Filter: `bun test tests/ -t "the creator's prize floor"`.
 * Version: 0.1.0
 * Sprint:  34 (the review's fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";
import { CREATOR_PRIZE_MAX_USD, openingPaidLamports } from "@brot/sdk/read";

import { creatorMinUsd, prizeWindowOf, usdcMinUsd } from "../../app/features/campaign-page/sponsor";
import { openedCampaign } from "../brot/flows";
import { openingWorld } from "../brot/opening";
import { inputsOf } from "./support";

// SOL/USD at US$150.00000000, as Pyth's exponent −8 writes it.
const AT_150 = { price: 15_000_000_000n, exponent: -8 };
const paid = (usd: bigint, p = AT_150) => openingPaidLamports(usd, p.price, p.exponent);

describe("the creator's prize floor", () => {
  test("on a USDC campaign: its minimum entry in whole US$, rounded up, at least US$1 (2026-11-11)", () => {
    expect(usdcMinUsd(1_000_000n)).toBe(1n); // US$1, the minimum entry
    expect(usdcMinUsd(1_000_001n)).toBe(2n); // a unit more needs a whole dollar more: US$1 is 10^6 units
    expect(usdcMinUsd(0n)).toBe(1n);
    expect(usdcMinUsd(25_000_000n)).toBe(25n);
  });

  test("the least US$ whose charge reaches the minimum entry, and not a dollar less", () => {
    for (const min of [1n, 6_666_667n, 6_666_668n, 10_000_000n, 1_000_000_000n, 123_456_789n]) {
      const usd = creatorMinUsd(min, AT_150);
      expect(paid(usd)).toBeGreaterThanOrEqual(min);
      if (usd > 1n) expect(paid(usd - 1n)).toBeLessThan(min);
    }
    // 0.01 SOL at US$150: US$1 is 0.00666… SOL, US$2 reaches it.
    expect(creatorMinUsd(10_000_000n, AT_150)).toBe(2n);
    // A floor no amount within the ceiling reaches: past the ceiling, so the window offers nothing.
    expect(creatorMinUsd(paid(CREATOR_PRIZE_MAX_USD) + 1n, AT_150)).toBe(CREATOR_PRIZE_MAX_USD + 1n);
  });

  test("the creator's window: exact with a reading, US$1 and the lamport floor without; a third party's as before", async () => {
    const w = await openingWorld();
    const { campaign } = await openedCampaign(w, w.creator);
    const i = await inputsOf(w, campaign);
    const base = { campaign: i.campaign, config: i.config, now: i.chain.unixTimestamp, sponsors: new Set<string>() };
    const floor = i.campaign.minEntryLamports;
    expect(prizeWindowOf({ ...base, wallet: w.creator.address, price: AT_150 })).toMatchObject({
      open: true,
      creator: true,
      min: creatorMinUsd(floor, AT_150),
      minLamports: floor,
    });
    expect(prizeWindowOf({ ...base, wallet: w.creator.address })).toMatchObject({ min: 1n, minLamports: floor });
    const other = (await generateKeyPairSigner()).address;
    expect(prizeWindowOf({ ...base, wallet: other, price: AT_150 })).toMatchObject({
      creator: false,
      min: i.config.limits.sponsorMinUsd,
      minLamports: null,
    });
  });
});
