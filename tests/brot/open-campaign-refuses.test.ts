/**
 * Purpose: `user_open_campaign` refuses rows 1 to 6 and 9 of TP section 3.4.10 for the price kind,
 *          each with its own error (X0.7): the kind, the direction, the metric account, the price
 *          and its target, the duration, arguments that could carry a fee, a share or text, and
 *          parameters changed since the creator's preview. Payment, pause, slots and the other four
 *          kinds are in the sibling files with the same describe name.
 * Version: 0.0.3 (Sprint 24: row 5 from the schedule section, 15 minutes and no maximum by default)
 * Sprint:  02 (pot core on Pinocchio), lane D; 03 (row 3's minimum distance, the terms the creator
 *          saw), lane F; 24. Runs after the SBF build.
 */
import { describe, expect, test } from "bun:test";
import { address, type Instruction } from "@solana/kit";

import {
  BTC_PRICE,
  DEFAULT_PARAMS,
  DEFAULT_SCHEDULE,
  loafOnly,
  openedCampaign,
  readCampaign,
  readConfig,
  SOL_PRICE,
  tier,
} from "./flows";
import { tryHouseOpen } from "./free-openings";
import * as I from "./instructions";
import { BTC_CONF, FRESH, openingWorld, STALE, tryOpen } from "./opening";
import * as P from "./program";
import { expectError, expectOk, now, send, setPriceAccount } from "./setup";

describe("open campaign refuses", () => {
  test("row 1: a kind byte that names no reader", async () => {
    const w = await openingWorld();
    // Past the devnet build's kinds, 0 to 19 (Sprint 44).
    for (const kind of [20, 255]) {
      expectError((await tryOpen(w, w.creator, { kind })).sent, "UnknownReaderKind");
    }
  });

  test("a direction byte that is neither Above nor Below", async () => {
    const w = await openingWorld();
    expectError((await tryOpen(w, w.creator, { direction: 2 })).sent, "InvalidDirection");
  });

  test("row 2: a metric account that is not the feed's sponsored account", async () => {
    const w = await openingWorld();
    // SOL/USD's real account named for a BTC campaign; BTC's pre-upgrade sponsored address.
    const sol = await tryOpen(w, w.creator, {}, { slots: { metric: P.SOL_USD_ACCOUNT } });
    expectError(sol.sent, "MetricAccountMismatch");
    const legacy = address("4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo");
    expectError((await tryOpen(w, w.creator, {}, { slots: { metric: legacy } })).sent, "MetricAccountMismatch");
  });

  test("row 2: a legacy-receiver account at the sponsored address", async () => {
    const w = await openingWorld();
    // The pre-upgrade receiver's real SOL/USD bytes, at the upgraded sponsored address.
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet-legacy", { owner: P.PYTH_LEGACY_RECEIVER_ID });
    const onSol = { feedId: P.SOL_USD_FEED_ID, target: (SOL_PRICE * 11n) / 10n };
    expectError((await tryOpen(w, w.creator, onSol)).sent, "ReaderWrongOwner");
  });

  test("question 1: a fresh, valid feed outside the compiled list is refused with FeedNotOnList", async () => {
    const w = await openingWorld();
    // The SOL/USD account with its feed id changed by one bit: fresh, fully verified, owned by the receiver,
    // at the sponsored address of that id, so only the list refuses it.
    const unlisted = Uint8Array.from(P.SOL_USD_FEED_ID);
    unlisted[31] ^= 1;
    const account = await P.sponsoredPriceAccount(unlisted);
    setPriceAccount(w.client, account, "pyth-sol-usd-devnet", { feedId: unlisted });
    const change = { feedId: unlisted, target: (SOL_PRICE * 11n) / 10n };
    expectError((await tryOpen(w, w.creator, change, { slots: { metric: account } })).sent, "FeedNotOnList");
    expect((await readConfig(w)).open_campaigns).toBe(0);
  });

  test("row 4: a partial verification", async () => {
    const w = await openingWorld();
    setPriceAccount(w.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", { verification: 0 });
    expectError((await tryOpen(w, w.creator)).sent, "PriceNotFullyVerified");
  });

  test("row 4: a stale, a non-positive and a wide metric price", async () => {
    const w = await openingWorld();
    const btc = (change: Parameters<typeof setPriceAccount>[3]) =>
      setPriceAccount(w.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", change);
    btc({ publishTime: STALE });
    expectError((await tryOpen(w, w.creator)).sent, "PriceStale");
    btc({ price: 0n });
    expectError((await tryOpen(w, w.creator)).sent, "PriceNonPositive");
    // Wider than 0.5% of the price by one unit.
    btc({ conf: BTC_PRICE / 200n + 1n });
    expectError((await tryOpen(w, w.creator)).sent, "PriceConfidenceTooWide");
    btc({ publishTime: FRESH });
    expectOk((await tryOpen(w, w.creator)).sent);
  });

  test("row 3: the target already touched, in both directions", async () => {
    const w = await openingWorld();
    const { Above, Below } = P.Direction;
    const open = async (direction: number, target: bigint) => (await tryOpen(w, w.creator, { direction, target })).sent;
    expectError(await open(Above, BTC_PRICE + BTC_CONF), "TargetAlreadyTouched");
    expectError(await open(Below, BTC_PRICE - BTC_CONF), "TargetAlreadyTouched");
    expectError(await open(Above, BTC_PRICE / 2n), "TargetAlreadyTouched");
    // One unit past the confidence band is too close (1%, Sprint 03); 2% of the price past it opens.
    expectError(await open(Above, BTC_PRICE + BTC_CONF + 1n), "TargetTooClose");
    expectError(await open(Below, BTC_PRICE - BTC_CONF - 1n), "TargetTooClose");
    expectOk(await open(Above, BTC_PRICE + BTC_CONF + BTC_PRICE / 50n));
    expectOk(await open(Below, BTC_PRICE - BTC_CONF - BTC_PRICE / 50n));
  });

  test("row 5 from the schedule: 15 minutes − 1 s and a past deadline; no maximum unless one is set", async () => {
    const w = await openingWorld();
    const at = (seconds: bigint, over = {}) => ({ deadlineAt: now(w.client) + seconds, ...over });
    expectError((await tryOpen(w, w.creator, at(15n * 60n - 1n))).sent, "DurationTooShort");
    expectError((await tryOpen(w, w.creator, at(-P.DAY))).sent, "DurationTooShort");
    // V5-PROGRAM-SPEC section 5.4: 15 minutes opens, and with no maximum so does a year.
    expectOk((await tryOpen(w, w.creator, at(15n * 60n))).sent);
    expectOk((await tryOpen(w, w.creator, at(365n * P.DAY))).sent);
    // A maximum set by `admin_set_schedule` is refused one second past it (6052), and raises the version.
    const schedule = { ...DEFAULT_SCHEDULE, max_duration_secs: 90 * 86_400 };
    expectOk(await send(w, [await I.setScheduleIx(w.admin, schedule)]));
    const version = { expectedParamsVersion: 1 };
    expectError((await tryOpen(w, w.creator, at(90n * P.DAY + 1n, version))).sent, "DurationTooLong");
    expectOk((await tryOpen(w, w.creator, at(90n * P.DAY, version))).sent);
  });

  test("row 6: fees and share are copied from the config, never passed; later changes leave them", async () => {
    const w = await openingWorld();
    const first = await openedCampaign(w, w.creator);
    const changed = { ...DEFAULT_PARAMS, fee_bps: 500, one_sided_fee_bps: 50 };
    expectOk(await send(w, [await I.setCreationParamsIx(w.admin, changed)]));
    // The share is the Loaf tier's since Sprint 23: its own setter, a second version.
    expectOk(await send(w, [await I.setTiersIx(w.admin, loafOnly(tier(500n, 9_000, 40)))]));
    const second = await openedCampaign(w, w.creator, { expectedParamsVersion: 2 });
    const copies = (c: Record<string, unknown>) => [c.fee_bps, c.one_sided_fee_bps, c.creator_share_bps];
    expect(copies(readCampaign(w, first.campaign))).toEqual([1_000, 100, 100]);
    expect(copies(readCampaign(w, second.campaign))).toEqual([500, 50, 40]);
  });

  test("the terms the creator saw: parameters changed since the preview, after row 8 and before row 5", async () => {
    const w = await openingWorld();
    // The share is the Loaf tier's since Sprint 23; its setter raises the version as the parameters' did.
    expectOk(await send(w, [await I.setTiersIx(w.admin, loafOnly(tier(500n, 9_000, 40)))]));
    expect((await readConfig(w)).params_version).toBe(1);
    // An older or a newer version, and a team key's free opening (a house opening), signed against version 0.
    for (const expectedParamsVersion of [0, 2]) {
      expectError((await tryOpen(w, w.creator, { expectedParamsVersion })).sent, "CreationParamsChanged");
    }
    expectError((await tryHouseOpen(w, w.team)).sent, "CreationParamsChanged");
    // Before row 5: a deadline ten minutes away, under the old version, is refused for the version.
    const short = { expectedParamsVersion: 0, deadlineAt: now(w.client) + 600n };
    expectError((await tryOpen(w, w.creator, short)).sent, "CreationParamsChanged");
    // After row 8: the pause is named first.
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    expectError((await tryOpen(w, w.creator)).sent, "OpenWhilePaused");
    expectOk(await send(w, [await I.resumeEntriesIx(w.admin)]));
    const opened = await tryOpen(w, w.creator, { expectedParamsVersion: 1 });
    expectOk(opened.sent);
    expect(readCampaign(w, opened.campaign).creator_share_bps).toBe(40);
  });

  test("rows 6 and 9: an argument with an extra or a missing byte", async () => {
    const w = await openingWorld();
    const data = (ix: Instruction) => Uint8Array.from(ix.data ?? []);
    const longer = (ix: Instruction) => I.withData(ix, Uint8Array.of(...data(ix), 0));
    const shorter = (ix: Instruction) => I.withData(ix, data(ix).slice(0, -1));
    for (const tamper of [longer, shorter]) {
      expectError((await tryOpen(w, w.creator, {}, { tamper })).sent, "BadInstructionData");
    }
    // Row 9: no argument is text; the program names the sentence template itself.
    const opened = await openedCampaign(w, w.creator);
    expect(readCampaign(w, opened.campaign).template_version).toBe(1);
  });
});
