/**
 * Purpose: `sponsor_add_prize` on the binary (V5-PROGRAM-SPEC 1.0.5 section 5.5; Sprint 26): a third party's prize moves
 *          its whole charge into the campaign's vault, split at the campaign's copied rate into the pot part and Brot's
 *          part, both booked apart and nothing to the fee vault; the creator's own prize takes no place and runs from the
 *          campaign's minimum entry to US$1,000,000, a credit campaign's KOL included; each refusal in its order, with its
 *          own error and nothing moved: the judges (the admin, a team key), the SPONSOR switch, a closed or settled
 *          campaign, the pause, the creation rules' version, a second prize from one wallet, the range, the places, the
 *          signed bound, a stale price. Runs after the SBF build.
 */
import { describe, expect, test } from "bun:test";

import { buildCreatorCancelCampaign } from "@brot/sdk/tx";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES, readCampaign, SOL_PRICE } from "./flows";
import { creditOpened, grantIx, houseOpened } from "./free-openings";
import * as I from "./instructions";
import { refreshBase, refreshSol } from "./invariant-harness";
import * as P from "./program";
import { addPrize, prizeCost, prizeParts, prizeRent, prizeWorld, readPrize } from "./prizes";
import { balance, expectError, expectOk, now, send, setPriceAccount, setTime } from "./setup";
import { solUsdReading } from "./entry-price";
import { opened, switchesIx } from "./vouchers";

describe("sponsor_add_prize", () => {
  test("a third party's prize: the whole charge into the vault, split at the campaign's rate, nothing to the fee vault", async () => {
    const w = await prizeWorld();
    const { campaign } = await opened(w);
    const [vault, feeVault] = [await P.vaultPda(campaign), await P.feeVaultPda()];
    const parts = prizeParts(w, campaign, 500n);
    const paid = parts.pot + parts.brot;
    expect(paid).toBe(prizeCost(w, 500n));
    // The Loaf's 85%: the pot part rounded down, Brot's part the rest.
    expect(parts.pot).toBe((paid * 8_500n) / 10_000n);
    const before = [balance(w, w.sponsor.address), balance(w, vault), balance(w, feeVault)];
    const seq = readCampaign(w, campaign).event_seq as bigint;
    const sent = expectOk(await addPrize(w, w.sponsor, campaign, 500n));
    expect(before[0] - balance(w, w.sponsor.address)).toBe(paid + prizeRent(w));
    expect(balance(w, vault) - before[1]).toBe(paid);
    expect(balance(w, feeVault)).toBe(before[2]);
    expect(readCampaign(w, campaign)).toMatchObject({
      sponsor_prize_lamports: parts.pot,
      sponsor_brot_lamports: parts.brot,
      sponsors_count: 1,
      sponsors_open: 1,
    });
    expect(await readPrize(w, campaign, w.sponsor.address)).toMatchObject({
      ...{ campaign, sponsor: w.sponsor.address, usd: 500n },
      ...{ prize_lamports: parts.pot, brot_lamports: parts.brot, added_at: now(w.client), settled: false },
    });
    const r = solUsdReading(w);
    expect(sent.events).toEqual([
      {
        name: "SponsorPrizeAdded",
        data: {
          ...{ campaign, seq, sponsor: w.sponsor.address, is_creator: false, usd: 500n, paid },
          ...{ prize_lamports: parts.pot, brot_lamports: parts.brot, price: r.price - r.conf, exponent: r.exponent },
          ...{ publish_time: r.publishTime, sponsor_prize_lamports: parts.pot, sponsors_count: 1 },
        },
      },
    ]);
  });

  test("the creator's own prize takes no place, from the campaign's minimum entry to US$1,000,000", async () => {
    const w = await prizeWorld();
    const { campaign } = await opened(w);
    // Three third parties take the three places; the creator still adds its own, outside the range.
    expectOk(await addPrize(w, w.sponsor, campaign, 500n));
    expectOk(await addPrize(w, w.second, campaign, 5_000n));
    expectOk(await addPrize(w, w.baker, campaign, 700n));
    expectError(await addPrize(w, w.voucherAuthority, campaign, 500n), "TooManySponsors");
    expectError(await addPrize(w, w.creator, campaign, 1_000_001n), "SponsorAmountOutOfRange");
    expectOk(await addPrize(w, w.creator, campaign, 1n));
    expect(readCampaign(w, campaign)).toMatchObject({ sponsors_count: 3, sponsors_open: 4 });
    expect(await readPrize(w, campaign, w.creator.address)).toMatchObject({ usd: 1n });
    // A dearer SOL makes US$1 cost less than the minimum entry the campaign stored at its opening.
    const later = await opened(w);
    const dearer = { price: SOL_PRICE * 2n, conf: 0n, publishTime: now(w.client) - 5n };
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", dearer);
    expectError(await addPrize(w, w.creator, later.campaign, 1n), "SponsorAmountOutOfRange");
    expectOk(await addPrize(w, w.creator, later.campaign, 3n));
  });

  test("a credit campaign's KOL adds its optional prize through the same path, at its tier's split", async () => {
    const w = await prizeWorld();
    expectOk(await send(w, [await grantIx(w.authority, w.kol.address)]));
    const { campaign } = await creditOpened(w, w.kol, { tier: P.Tier.Batch });
    expect(readCampaign(w, campaign)).toMatchObject({ prize_lamports: 0n, sponsor_prize_bps: 8_000 });
    const parts = prizeParts(w, campaign, 50n);
    expectOk(await addPrize(w, w.kol, campaign, 50n));
    expect(readCampaign(w, campaign)).toMatchObject({
      sponsor_prize_lamports: parts.pot,
      sponsor_brot_lamports: parts.brot,
      sponsors_count: 0,
      sponsors_open: 1,
    });
  });

  test("who judges adds no prize: the admin and a team key, a house campaign's own team key included", async () => {
    const w = await prizeWorld();
    const { campaign } = await opened(w);
    expectError(await addPrize(w, w.admin, campaign, 500n), "JudgeAddsNoPrize");
    expectError(await addPrize(w, w.team, campaign, 500n), "JudgeAddsNoPrize");
    const house = await houseOpened(w, w.team);
    expectError(await addPrize(w, w.team, house.campaign, 500n), "JudgeAddsNoPrize");
    // The role keys and any other wallet may: the house opener adds its own to a house campaign it opened, at the Loaf's.
    const own = await houseOpened(w, w.opener);
    expectOk(await addPrize(w, w.opener, own.campaign, 1n));
    expect(readCampaign(w, own.campaign)).toMatchObject({ sponsor_prize_bps: 8_500, sponsors_count: 0 });
    expectOk(await addPrize(w, w.voucherAuthority, campaign, 500n));
    expectOk(await addPrize(w, w.authority, campaign, 500n));
  });

  test("each refusal in its order, with its own error, moving nothing", async () => {
    const w = await prizeWorld();
    const { campaign } = await opened(w);
    const vault = await P.vaultPda(campaign);
    const held = () => [balance(w, w.sponsor.address), balance(w, vault)];
    const before = held();
    // The SPONSOR switch, before the signer and the campaign.
    expectOk(await send(w, [await switchesIx(w.admin, DEFAULT_SWITCHES.features_enabled & ~P.FEATURE.Sponsor)]));
    expectError(await addPrize(w, w.admin, campaign, 500n), "FeatureDisabled");
    expectOk(await send(w, [await switchesIx(w.admin, DEFAULT_SWITCHES.features_enabled)]));
    // The creation rules' version the sponsor read, the range, the bound.
    expectError(await addPrize(w, w.sponsor, campaign, 500n, { expectedParamsVersion: 9 }), "CreationParamsChanged");
    expectError(await addPrize(w, w.sponsor, campaign, 499n), "SponsorAmountOutOfRange");
    expectError(await addPrize(w, w.sponsor, campaign, 5_001n), "SponsorAmountOutOfRange");
    const bound = { maxLamports: prizeCost(w, 500n) - 1n };
    expectError(await addPrize(w, w.sponsor, campaign, 500n, bound), "SponsorAboveMaxLamports");
    // The limits move without a redeploy: one place only.
    expectOk(await send(w, [await I.setLimitsIx(w.admin, { ...DEFAULT_LIMITS, max_sponsors: 1 })]));
    expectOk(await addPrize(w, w.sponsor, campaign, 500n));
    expectError(await addPrize(w, w.sponsor, campaign, 500n), "SponsorAlreadyAdded");
    expectError(await addPrize(w, w.second, campaign, 500n), "TooManySponsors");
    expect(held()[0]).toBe(before[0] - prizeCost(w, 500n) - prizeRent(w));
    // The pause halts it (I10′).
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    expectError(await addPrize(w, w.creator, campaign, 1n), "JoinWhilePaused");
    expectOk(await send(w, [await I.resumeEntriesIx(w.admin)]));
    // A stale SOL/USD price refuses it, as a paid opening.
    setTime(w.client, now(w.client) + 3_600n);
    expectError(await addPrize(w, w.creator, campaign, 1n), "SolUsdStale");
    refreshSol(w);
    refreshBase(w);
    // A cancelled campaign is no longer open; and no prize lands once entries close.
    const other = await opened(w);
    expectOk(await send(w, [await buildCreatorCancelCampaign({ canceller: w.creator, campaign: other.campaign })]));
    expectError(await addPrize(w, w.sponsor, other.campaign, 500n), "CampaignNotOpen");
    setTime(w.client, readCampaign(w, campaign).entries_close_at as bigint);
    expectError(await addPrize(w, w.creator, campaign, 1n), "EntriesClosed");
    expect(held()[1]).toBe(before[1] + prizeCost(w, 500n));
  });
});
