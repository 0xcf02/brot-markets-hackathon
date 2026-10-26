/**
 * Purpose: `seeder_join_campaign` on the binary (V5-PROGRAM-SPEC sections 5.6 and 5.8; Sprint 27): any wallet, with no
 *          approval, joins with US$`seeder_min_usd` to `seeder_max_usd`, charged `ceil(usd × 10^(9 − e) ÷ (p − conf))`
 *          at the SOL/USD price, until the campaign's `seeder_until`; the whole charge is the entry, flagged SEEDER on
 *          the `Join` and the `Entry`, counted in `seeder_yes` or `seeder_no`, valued at the reading's mid with no
 *          flag. Refused with nothing moved: outside the range (`SeederAmountOutOfRange`), from `seeder_until` on
 *          (`SeederWindowClosed`), above `max_lamports` (`SeederAboveMaxLamports`), another rules version
 *          (`CreationParamsChanged`), the SEEDER switch off (`FeatureDisabled`), the pause (`JoinWhilePaused`), a stale
 *          or wide price (`SolUsdStale`, `SolUsdConfidenceTooWide`), a retry (`EntryTotalMismatch`, A-9) and a return
 *          below `min_return_bps` (`ReturnBelowMinimum`). Runs after the SBF build.
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { strictValue } from "./entry-price";
import { DEFAULT_LIMITS, DEFAULT_SWITCHES, readCampaign, readEntry } from "./flows";
import * as I from "./instructions";
import { freshPrice } from "./join-campaign-support";
import { decode } from "./layouts";
import * as P from "./program";
import { accountData, balance, expectError, expectOk, fundedWallet, now, send, setPriceAccount } from "./setup";
import { JOIN } from "./structs";
import { opened, seed, seederCost, seederIx, switchesIx, voucherWorld } from "./vouchers";

const USD = 500n;

describe("seeder_join_campaign", () => {
  test("US$500 at the SOL/USD price, the whole charge the entry, flagged SEEDER, valued at the mid", async () => {
    const w = await voucherWorld();
    const { campaign, vault } = await opened(w);
    const seeder = await fundedWallet(w, 100n);
    const cost = seederCost(w, USD);
    const valued = strictValue(w, cost);
    const vaultBefore = balance(w, vault);
    const sent = expectOk(await seed(w, seeder, campaign, USD, { side: P.Side.No }));
    expect(balance(w, vault) - vaultBefore).toBe(cost);
    expect(await readEntry(w, campaign, seeder.address)).toMatchObject({ amount_no: cost, flags: P.ENTRY_FLAG.Seeder });
    expect(readCampaign(w, campaign)).toMatchObject({ pool_no: cost, seeder_no: cost, seeder_yes: 0n });
    const join = decode(JOIN, accountData(w, await P.joinPda(campaign, seeder.address, 0)));
    expect(join).toMatchObject({ amount: cost, flags: P.JOIN_FLAG.Seeder, usd_micros: valued.usdMicros });
    expect(valued.usdMicros).toBeGreaterThanOrEqual(USD * 1_000_000n);
    const event = sent.events.find((e) => e.name === "EntryAdded")?.data;
    expect(event).toMatchObject({ amount: cost, flags: P.JOIN_FLAG.Seeder, usd_micros: valued.usdMicros });
  });

  test("the range, max_lamports, the rules version, the switch, the pause, a retry and the return bound refuse", async () => {
    const w = await voucherWorld();
    const { campaign, vault } = await opened(w);
    const seeder = await fundedWallet(w, 100n);
    const before = [balance(w, seeder.address), balance(w, vault)];
    const { seeder_min_usd: min, seeder_max_usd: max } = DEFAULT_LIMITS;
    expectError(await seed(w, seeder, campaign, BigInt(min) - 1n), "SeederAmountOutOfRange");
    expectError(await seed(w, seeder, campaign, BigInt(max) + 1n), "SeederAmountOutOfRange");
    const cost = seederCost(w, USD);
    expectError(await seed(w, seeder, campaign, USD, { maxLamports: cost - 1n }), "SeederAboveMaxLamports");
    expectError(await seed(w, seeder, campaign, USD, { expectedParamsVersion: 1 }), "CreationParamsChanged");
    expectError(await seed(w, seeder, campaign, USD, { minReturnBps: 0xffff_ffff }), "ReturnBelowMinimum");
    expectOk(await send(w, [await switchesIx(w.admin, DEFAULT_SWITCHES.features_enabled & ~P.FEATURE.Seeder)]));
    expectError(await seed(w, seeder, campaign, USD), "FeatureDisabled");
    expectOk(await send(w, [await switchesIx(w.admin, DEFAULT_SWITCHES.features_enabled)]));
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    expectError(await seed(w, seeder, campaign, USD), "JoinWhilePaused");
    expectOk(await send(w, [await I.resumeEntriesIx(w.admin)]));
    expect([balance(w, seeder.address), balance(w, vault)]).toEqual(before);
    // The edges of the range pass; a retry of a landed entry finds another total (A-9).
    const first = await seederIx(w, seeder, campaign, BigInt(min));
    expectOk(await send(w, [first]));
    expectError(await send(w, [first]), "EntryTotalMismatch");
    expectOk(await seed(w, seeder, campaign, BigInt(max)));
  });

  test("the window: open until seeder_until, closed from it on, whatever the entries' own close", async () => {
    const w = await voucherWorld();
    const { campaign } = await opened(w);
    const seeder = await fundedWallet(w, 100n);
    const until = readCampaign(w, campaign).seeder_until as bigint;
    const refreshed = (at: bigint) => {
      freshPrice(w, P.BTC_USD_ACCOUNT, at);
      setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", { publishTime: at - 5n });
    };
    refreshed(until - 1n);
    expectOk(await seed(w, seeder, campaign, USD));
    refreshed(until);
    expectError(await seed(w, seeder, campaign, USD), "SeederWindowClosed");
    // A plain join still lands after the seeder window: only the seeders' half closed.
    expect(readCampaign(w, campaign).entries_close_at > now(w.client)).toBe(true);
  });

  test("a stale or a wide SOL/USD price refuses a seeder: it is charged in US$ (section 5.8)", async () => {
    const w = await voucherWorld();
    const { campaign } = await opened(w);
    const seeder = await fundedWallet(w, 100n);
    const stale = { publishTime: now(w.client) - 121n };
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", stale);
    expectError(await seed(w, seeder, campaign, USD, { maxLamports: 100n * P.SOL }), "SolUsdStale");
    const wide = { conf: 1_000_000_000n, publishTime: now(w.client) - 5n };
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", wide);
    expectError(await seed(w, seeder, campaign, USD, { maxLamports: 100n * P.SOL }), "SolUsdConfidenceTooWide");
    const wrong = I.withSlot(await seederIx(w, seeder, campaign, USD), 7, { address: P.BTC_USD_ACCOUNT as Address });
    expectError(await send(w, [wrong]), "SolUsdAccountMismatch");
  });
});
