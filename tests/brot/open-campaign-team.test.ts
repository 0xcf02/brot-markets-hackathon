/**
 * Purpose: a team key opens only house campaigns (V5-PROGRAM-SPEC sections 5.1 and 5.3, P-3, I12′, I14′; Sprint 25):
 *          `house_open_campaign`, by the house opener or a team key, moves no lamports but the three rents, stores
 *          origin House, no tier and no price, and the house share copied at opening; the SOL/USD price is read at
 *          every opening for the minimum entry, so a stale feed refuses a house opening as it refuses a paid one
 *          (section 5.11, [G0]); the opener must sign even when someone funded the accounts in advance; and a team key
 *          is refused `user_open_campaign` itself, paid or free (`TeamKeyOpensHouse`).
 * Version: 0.2.0 (Sprint 25: the team's free opening moved to `house_open_campaign`; 0.1.0, Sprint 24: the SOL/USD price
 *          read by a free opening too; the marker's rent)
 * Sprint:  02 (pot core on Pinocchio), lane D; 03 (a reachable target, row 3's far side), lane F; 24; 25.
 *          Runs after the SBF build.
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, getAddressEncoder, type Instruction } from "@solana/kit";

import { place } from "./checks-support";
import { openingLamports, readCampaign, readConfig, SOL_CHARGED, SOL_PRICE } from "./flows";
import { rolesWorld, tryHouseOpen } from "./free-openings";
import * as I from "./instructions";
import { rents, tryOpen } from "./opening";
import * as P from "./program";
import { balance, expectError, expectOk, setPriceAccount, START_TIME } from "./setup";

/** What a free opening stores in the opening group: nothing paid, no price read. */
const NOTHING_PAID = {
  opening_usd: 0n,
  opening_paid_lamports: 0n,
  opening_price: 0n,
  opening_price_exponent: 0,
  opening_price_publish_time: 0n,
  prize_lamports: 0n,
  opening_fee_lamports: 0n,
};

describe("a house opening pays nothing", () => {
  test("by the house opener or a team key: no lamports besides rent, origin House, the house share copied", async () => {
    const w = await rolesWorld();
    for (const opener of [w.opener, w.team]) {
      const before = balance(w, opener.address);
      const { sent, campaign, vault } = await tryHouseOpen(w, opener);
      const ok = expectOk(sent);
      const rent = rents(w);
      expect(before - balance(w, opener.address)).toBe(rent.campaign + rent.vault + rent.question);
      expect(balance(w, vault)).toBe(rent.vault);
      expect(balance(w, campaign)).toBe(rent.campaign);
      // Section 5.11: the house opening read SOL/USD and stores US$1 in lamports, as a paid one does.
      expect(readCampaign(w, campaign).min_entry_lamports).toBe(openingLamports(1n, SOL_CHARGED));
      // Section 5.3 [G0]: `house_share_bps` (1% by default) copied at opening; Brot's, at `collect_fee`.
      const house = { creator: opener.address, creator_share_bps: 100, origin: P.Origin.House, tier: P.Tier.None };
      // The fees are still copied: a house campaign charges bakers like any other (row 6).
      const fees = { fee_bps: 1_000, one_sided_fee_bps: 100, rent_payer: opener.address, credit_used: false };
      expect(readCampaign(w, campaign)).toMatchObject({ ...house, ...fees, ...NOTHING_PAID, sponsor_prize_bps: 8_500 });
      const event = ok.events.find((e) => e.name === "CampaignOpened");
      expect(event?.data).toMatchObject({ ...house, ...NOTHING_PAID, campaign, seq: 0n });
      console.log(`T19: a house opening (BTC/USD campaign) used ${ok.computeUnits} compute units`);
    }
    // A house opening is outside the valve (founder answer 4, I7′): it does not count.
    expect((await readConfig(w)).open_campaigns).toBe(0);
  });

  test("a team key is refused user_open_campaign, paid or free: it opens only house campaigns", async () => {
    const w = await rolesWorld();
    const before = balance(w, w.team.address);
    for (const over of [{}, { tier: P.Tier.Bakery }, { tier: P.Tier.None, maxLamports: 0n }, { maxLamports: 1n }]) {
      expectError((await tryOpen(w, w.team, over)).sent, "TeamKeyOpensHouse");
    }
    expect(balance(w, w.team.address)).toBe(before);
    expect((await readConfig(w)).open_campaigns).toBe(0);
  });

  test("a stale SOL/USD refuses a house opening, as it refuses a paid one (section 5.11, [G0])", async () => {
    const w = await rolesWorld();
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime: START_TIME - 3_600n });
    expectError((await tryHouseOpen(w, w.opener)).sent, "SolUsdStale");
    expectError((await tryOpen(w, w.creator)).sent, "SolUsdStale");
  });

  test("the SOL/USD slot is read at every opening: any other account is refused", async () => {
    const w = await rolesWorld();
    const slots = { solUsd: P.SYSTEM_PROGRAM_ID };
    expectError((await tryHouseOpen(w, w.opener, {}, { slots })).sent, "SolUsdAccountMismatch");
    expectOk((await tryHouseOpen(w, w.opener)).sent);
    // The campaign's own price is still checked when the campaign is on SOL/USD itself.
    const below = (SOL_PRICE * 9n) / 10n;
    const onSol = { feedId: P.SOL_USD_FEED_ID, direction: P.Direction.Below, target: below };
    expectOk((await tryHouseOpen(w, w.opener, onSol)).sent);
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime: START_TIME - 121n });
    expectError((await tryHouseOpen(w, w.opener, onSol)).sent, "PriceStale");
  });

  test("an unsigned opener is refused, even with the campaign and vault funded in advance", async () => {
    // A house opening whose two rents are already there takes no lamport from the opener: the
    // signature is all that stops anyone from opening in the house opener's name.
    const w = await rolesWorld();
    const tamper = async (ix: Instruction, args: I.OpenArgs) => {
      const campaign = await P.campaignPda(args.id);
      place(w, campaign, { owner: P.SYSTEM_PROGRAM_ID, lamports: rents(w).campaign });
      place(w, await P.vaultPda(campaign), { owner: P.SYSTEM_PROGRAM_ID, lamports: rents(w).vault });
      return I.withSlot(ix, 0, { role: AccountRole.WRITABLE });
    };
    const { sent, campaign } = await tryHouseOpen(w, w.opener, {}, { tamper });
    expectError(sent, "MissingSignature");
    const account = w.client.svm.getAccount(campaign);
    expect(account.exists && [account.programAddress, account.data.length]).toEqual([P.SYSTEM_PROGRAM_ID, 0]);
  });

  test("takes no partner argument: a key appended to the arguments is refused", async () => {
    const w = await rolesWorld();
    const partner = getAddressEncoder().encode(w.creator.address);
    const withPartner = (ix: Instruction) => I.withData(ix, Uint8Array.of(...(ix.data ?? []), ...partner));
    const sent = await tryHouseOpen(w, w.opener, {}, { tamper: withPartner });
    expectError(sent.sent, "BadInstructionData");
  });
});
