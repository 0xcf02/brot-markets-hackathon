/**
 * Purpose: `user_join_with_voucher` on the binary (V5-PROGRAM-SPEC section 5.8; Sprint 27): the baker spends its own
 *          voucher as an entry, the whole voucher moving from the voucher into the vault (the baker's wallet pays only
 *          the rents), flagged VOUCHER on the `Join` and the `Entry`, its principal traced per side in the entry and
 *          the campaign, the voucher closed with its rent back to its loader, `VoucherUsed` its one event with the
 *          join's USD value. Refused, with nothing moved: another baker's voucher or another loader slot
 *          (`VoucherMismatch`), an expired voucher (`VoucherExpired`), one below the campaign's minimum
 *          (`VoucherBelowMinEntry`), a Turbo bound before Sprint 28 (`UnusedArgumentNotZero`), the VOUCHER switch off
 *          (`FeatureDisabled`), the pause (`JoinWhilePaused`), a wrong SOL/USD account (`SolUsdAccountMismatch`), and a
 *          second spend (`WrongOwner`: it was closed, I20). Runs after the SBF build.
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { DEFAULT_SWITCHES, readCampaign, readEntry } from "./flows";
import { fallbackValue } from "./entry-price";
import * as I from "./instructions";
import * as I27 from "./instructions-27";
import { layoutSize } from "./layouts";
import * as P from "./program";
import { accountData, balance, expectError, expectOk, now, rentFor, send, setTime } from "./setup";
import { ENTRY, JOIN } from "./structs";
import { VOUCHER } from "./structs-v5";
import { freshPrice } from "./join-campaign-support";
import { decode } from "./layouts";
import { load, opened, readVoucher, spend, spendIx, switchesIx, validityIx, voucherWorld } from "./vouchers";
import type { VoucherWorld } from "./vouchers";

const SOL = P.SOL;
const DAY = 86_400;

/**
 * A voucher world with a paid campaign open (entries close in six days) and a voucher of `lamports` loaded for the
 * baker at nonce 0, valid one day: the campaign still takes entries when the voucher expires.
 */
async function loaded(lamports = SOL) {
  const w = await voucherWorld();
  const { campaign, vault } = await opened(w);
  expectOk(await send(w, [await validityIx(w.admin, DAY)]));
  expectOk(await load(w, w.voucherAuthority, w.baker.address, lamports));
  return { w, campaign, vault, voucher: await P.voucherPda(w.baker.address, 0n) };
}

/** The balances a refused spend must leave as they were. */
const kept = (w: VoucherWorld, at: readonly Address[]) => at.map((a) => balance(w, a));

describe("user_join_with_voucher", () => {
  test("the whole voucher joins the pot from the voucher, flagged VOUCHER, its rent back to its loader", async () => {
    const { w, campaign, vault, voucher } = await loaded(SOL);
    const voucherRent = rentFor(w, layoutSize(VOUCHER));
    const [bakerBefore, loaderBefore, vaultBefore] = kept(w, [w.baker.address, w.voucherAuthority.address, vault]);
    const valued = fallbackValue(w, SOL);
    const sent = expectOk(await spend(w, w.baker, campaign, { side: P.Side.No }));

    // The baker pays the rents of its Entry and its Join only; the vault grows by the voucher, bookkept (I15).
    const rents = rentFor(w, layoutSize(ENTRY)) + rentFor(w, layoutSize(JOIN));
    expect(bakerBefore - balance(w, w.baker.address)).toBe(rents);
    expect(balance(w, vault) - vaultBefore).toBe(SOL);
    expect(balance(w, w.voucherAuthority.address) - loaderBefore).toBe(voucherRent);
    expect([balance(w, voucher), await readVoucher(w, w.baker.address)]).toEqual([0n, null]);

    const entry = await readEntry(w, campaign, w.baker.address);
    expect(entry).toMatchObject({ amount_no: SOL, voucher_no: SOL, voucher_yes: 0n, flags: P.ENTRY_FLAG.Voucher });
    expect(readCampaign(w, campaign)).toMatchObject({ pool_no: SOL, voucher_no: SOL, voucher_yes: 0n });
    const join = decode(JOIN, accountData(w, await P.joinPda(campaign, w.baker.address, 0)));
    const flags = P.JOIN_FLAG.Voucher | valued.priceFlags;
    expect(join).toMatchObject({ amount: SOL, flags, usd_micros: valued.usdMicros });
    expect(join.price_publish_time).toBe(valued.pricePublishTime);
    expect(sent.events.map((e) => e.name)).toEqual(["VoucherUsed"]);
    expect(sent.events[0].data).toMatchObject({
      ...{ campaign, seq: 1n, baker: w.baker.address, side: P.Side.No, amount: SOL, flags },
      ...{ usd_micros: valued.usdMicros, price_publish_time: valued.pricePublishTime, voucher, nonce: 0n },
    });
  });

  test("another baker's voucher, another loader slot, an expired one and one below the minimum are refused", async () => {
    const { w, campaign, vault, voucher } = await loaded(SOL);
    const metric = readCampaign(w, campaign).metric_account as Address;
    const watched = [w.baker.address, w.voucherAuthority.address, vault, voucher];
    const before = kept(w, watched);
    // The kol spends the baker's voucher: its PDA is the baker's, and its stored baker is not the signer.
    const theirs = await spendIx(w, w.baker, campaign);
    const stolen = await I27.joinWithVoucherIx(w.kol, campaign, metric, {
      side: P.Side.Yes,
      nonce: 0n,
      loader: w.voucherAuthority.address,
    });
    const swapped = I.withSlot(stolen, 8, { address: voucher });
    expectError(await send(w, [swapped]), "VoucherMismatch");
    expectError(await send(w, [I.withSlot(theirs, 9, { address: w.kol.address })]), "VoucherMismatch");
    expect(kept(w, watched)).toEqual(before);

    // At `expires_at` it is no longer spent (the campaign's own price kept fresh for the join lock).
    freshPrice(w, metric, (await readVoucher(w, w.baker.address))!.expires_at as bigint);
    expectError(await spend(w, w.baker, campaign), "VoucherExpired");

    // A voucher below the campaign's own minimum (US$1 at its opening's price).
    const small = await voucherWorld();
    const c = await opened(small);
    const minimum = readCampaign(small, c.campaign).min_entry_lamports as bigint;
    expectOk(await load(small, small.voucherAuthority, small.baker.address, minimum - 1n));
    expectError(await spend(small, small.baker, c.campaign), "VoucherBelowMinEntry");
  });

  test("a Turbo bound, the VOUCHER switch off, the pause and a wrong SOL/USD account refuse; a second spend too", async () => {
    const { w, campaign } = await loaded(SOL);
    expectError(await spend(w, w.baker, campaign, { maxTurboLamports: 1n }), "UnusedArgumentNotZero");
    expectOk(await send(w, [await switchesIx(w.admin, DEFAULT_SWITCHES.features_enabled & ~P.FEATURE.Voucher)]));
    expectError(await spend(w, w.baker, campaign), "FeatureDisabled");
    expectOk(await send(w, [await switchesIx(w.admin, DEFAULT_SWITCHES.features_enabled)]));
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    expectError(await spend(w, w.baker, campaign), "JoinWhilePaused");
    expectOk(await send(w, [await I.resumeEntriesIx(w.admin)]));
    const wrong = I.withSlot(await spendIx(w, w.baker, campaign), 7, { address: P.BTC_USD_ACCOUNT });
    expectError(await send(w, [wrong]), "SolUsdAccountMismatch");
    expectOk(await spend(w, w.baker, campaign));
    // Spent once (I20): the voucher is closed, so the same spend finds no account of the program.
    expectError(await spend(w, w.baker, campaign), "WrongOwner");
  });

  test("a voucher is valid voucher_validity_secs from its load: spent one second before it expires", async () => {
    const { w, campaign } = await loaded(SOL);
    expect((await readVoucher(w, w.baker.address))?.expires_at).toBe(now(w.client) + BigInt(DAY));
    freshPrice(w, P.BTC_USD_ACCOUNT, now(w.client) + BigInt(DAY) - 1n);
    expect(readCampaign(w, campaign).entries_close_at > now(w.client)).toBe(true);
    expectOk(await spend(w, w.baker, campaign));
  });
});
