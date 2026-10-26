/**
 * Purpose: a team key opens free (`Tier.None`, P-3, I12, I14; V5-PROGRAM-SPEC section 5.1 until Sprint 25): no
 *          lamports move but the three rents, the campaign stores a zero creator share and no opening price; the
 *          SOL/USD price is read at every opening for the minimum entry, so a stale feed refuses a free opening as
 *          it refuses a paid one (section 5.11, [G0]); there is no `partner` argument, and the team key must sign
 *          even when someone funded the accounts in advance.
 * Version: 0.1.0 (Sprint 24: the SOL/USD price read by a free opening too; the marker's rent)
 * Sprint:  02 (pot core on Pinocchio), lane D; 03 (a reachable target, row 3's far side), lane F; 24.
 *          Runs after the SBF build.
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, getAddressEncoder, type Instruction } from "@solana/kit";

import { place } from "./checks-support";
import { openingLamports, readCampaign, readConfig, SOL_CHARGED, SOL_PRICE } from "./flows";
import * as I from "./instructions";
import { openingWorld, rents, tryOpen } from "./opening";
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

describe("team opening pays nothing", () => {
  test("moves no lamports besides rent and stores a zero creator share", async () => {
    const w = await openingWorld();
    const before = balance(w, w.team.address);
    const { sent, campaign, vault } = await tryOpen(w, w.team, { tier: P.Tier.None, maxLamports: 0n });
    const ok = expectOk(sent);
    const rent = rents(w);
    expect(before - balance(w, w.team.address)).toBe(rent.campaign + rent.vault + rent.question);
    expect(balance(w, vault)).toBe(rent.vault);
    expect(balance(w, campaign)).toBe(rent.campaign);
    // Section 5.11: the free opening read SOL/USD and stores US$1 in lamports, as a paid one does.
    expect(readCampaign(w, campaign).min_entry_lamports).toBe(openingLamports(1n, SOL_CHARGED));

    const team = { creator: w.team.address, creator_share_bps: 0 };
    // The fees are still copied: a free campaign charges bakers like any other (row 6).
    const fees = { fee_bps: 1_000, one_sided_fee_bps: 100 };
    // The account and the event record a team key's free opening as `House` (V5-PROGRAM-SPEC section 5.1).
    const house = { origin: P.Origin.House, rent_payer: w.team.address };
    expect(readCampaign(w, campaign)).toMatchObject({ ...team, ...fees, ...NOTHING_PAID, ...house });
    const event = ok.events.find((e) => e.name === "CampaignOpened");
    expect(event?.data).toMatchObject({ ...team, origin: P.Origin.House, ...fees, ...NOTHING_PAID, campaign, seq: 0n });
    // A free team opening is outside the valve (founder answer 4): it does not count.
    expect((await readConfig(w)).open_campaigns).toBe(0);
    console.log(`T19: a free team opening (BTC/USD campaign) used ${ok.computeUnits} compute units`);
  });

  test("a stale SOL/USD refuses a free opening, as it refuses a paid one (section 5.11, [G0])", async () => {
    const w = await openingWorld();
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime: START_TIME - 3_600n });
    expectError((await tryOpen(w, w.team, { tier: P.Tier.None })).sent, "SolUsdStale");
    expectError((await tryOpen(w, w.creator)).sent, "SolUsdStale");
  });

  test("the SOL/USD slot is read at every opening: any other account is refused", async () => {
    const w = await openingWorld();
    const slots = { solUsd: P.SYSTEM_PROGRAM_ID };
    expectError((await tryOpen(w, w.team, { tier: P.Tier.None }, { slots })).sent, "SolUsdAccountMismatch");
    expectOk((await tryOpen(w, w.team, { tier: P.Tier.None })).sent);
    // The campaign's own price is still checked when the campaign is on SOL/USD itself.
    const below = (SOL_PRICE * 9n) / 10n;
    const onSol = { tier: P.Tier.None, feedId: P.SOL_USD_FEED_ID, direction: P.Direction.Below, target: below };
    expectOk((await tryOpen(w, w.team, onSol)).sent);
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime: START_TIME - 121n });
    expectError((await tryOpen(w, w.team, onSol)).sent, "PriceStale");
  });

  test("an unsigned team key is refused, even with the campaign and vault funded in advance", async () => {
    // A free opening whose two rents are already there takes no lamport from the creator: the
    // signature is all that stops anyone from opening in a team key's name.
    const w = await openingWorld();
    const tamper = async (ix: Instruction, args: I.OpenArgs) => {
      const campaign = await P.campaignPda(args.id);
      place(w, campaign, { owner: P.SYSTEM_PROGRAM_ID, lamports: rents(w).campaign });
      place(w, await P.vaultPda(campaign), { owner: P.SYSTEM_PROGRAM_ID, lamports: rents(w).vault });
      return I.withSlot(ix, 0, { role: AccountRole.WRITABLE });
    };
    const { sent, campaign } = await tryOpen(w, w.team, { tier: P.Tier.None, maxLamports: 0n }, { tamper });
    expectError(sent, "MissingSignature");
    const account = w.client.svm.getAccount(campaign);
    expect(account.exists && [account.programAddress, account.data.length]).toEqual([P.SYSTEM_PROGRAM_ID, 0]);
    expect((await readConfig(w)).open_campaigns).toBe(0);
  });

  test("takes no partner argument: a key appended to the arguments is refused", async () => {
    const w = await openingWorld();
    const partner = getAddressEncoder().encode(w.creator.address);
    const withPartner = (ix: Instruction) => I.withData(ix, Uint8Array.of(...(ix.data ?? []), ...partner));
    const sent = await tryOpen(w, w.team, { tier: P.Tier.None }, { tamper: withPartner });
    expectError(sent.sent, "BadInstructionData");
  });
});
