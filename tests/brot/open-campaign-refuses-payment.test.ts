/**
 * Purpose: `user_open_campaign` refuses rows 7 and 8 of TP section 3.4.10, each with its own error
 *          (X0.7): the tier (V5-PROGRAM-SPEC section 5.1: never `Tier.None`, a tier the table offers), the signed
 *          `max_lamports`, the SOL/USD account derived from the compiled feed, read under row 7's own codes, fresh
 *          by time and by slot, and tight; the pause, which stops the credit and house openings too, and
 *          `max_open_campaigns`, which counts a credit opening and never a house one (Sprint 25).
 * Version: 0.2.1 (2026-10-26: no limit on open campaigns; 0.2.0, Sprint 25: the free openings under the pause; 0.1.0, Sprint 24: the tier's refusals)
 * Sprint:  02 (pot core on Pinocchio), lane D; 03 (row 7's codes and the slot bound), lane F; 24; 25. Runs
 *          after the SBF build.
 */
import { describe, expect, test } from "bun:test";

import { DEFAULT_PARAMS, openingLamports, readConfig, setLoaf, SOL_CHARGED, SOL_PRICE } from "./flows";
import { grant, readCredits, rolesWorld, tryCreditOpen, tryHouseOpen } from "./free-openings";
import * as I from "./instructions";
import { openingWorld, STALE, tryOpen, type OpeningWorld } from "./opening";
import * as P from "./program";
import { fixtureBytes, setClock, setRawAccount } from "./readers";
import { expectError, expectOk, send, setPriceAccount } from "./setup";

/** Rewrites the SOL/USD account with one field changed (fresh unless `publishTime` is given). */
const solUsd = (w: OpeningWorld, change: Parameters<typeof setPriceAccount>[3]) =>
  setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet", change);

describe("open campaign refuses", () => {
  test("the tier: a wallet that names no tier (Tier.None) is refused with TierUnknown, never opens free", async () => {
    const w = await openingWorld();
    const free = await tryOpen(w, w.creator, { tier: P.Tier.None, maxLamports: 0n });
    expectError(free.sent, "TierUnknown");
    expect(w.client.svm.getAccount(free.campaign).exists).toBe(false);
  });

  test("the tier: a byte past the Bakery, or a tier the table does not offer, from a wallet or a team key", async () => {
    const w = await openingWorld();
    for (const tier of [4, 255]) {
      expectError((await tryOpen(w, w.creator, { tier })).sent, "TierUnknown");
      expectError((await tryOpen(w, w.team, { tier })).sent, "TierUnknown");
    }
    await setLoaf(w, w.admin, 500n, 8_500, 100);
    const { params_version: version } = await readConfig(w);
    for (const tier of [P.Tier.Batch, P.Tier.Bakery]) {
      expectError((await tryOpen(w, w.creator, { tier, expectedParamsVersion: version })).sent, "TierUnknown");
    }
    expectOk((await tryOpen(w, w.creator, { tier: P.Tier.Loaf, expectedParamsVersion: version })).sent);
  });

  test("row 7: a price above the signed max_lamports (T25)", async () => {
    const w = await openingWorld();
    const price = openingLamports(500n, SOL_CHARGED);
    expectError((await tryOpen(w, w.creator, { maxLamports: price - 1n })).sent, "OpeningAboveMaxLamports");
    expectError((await tryOpen(w, w.creator, { maxLamports: 0n })).sent, "OpeningAboveMaxLamports");
  });

  test("row 7: a SOL/USD slot that is not the config's sponsored account", async () => {
    const w = await openingWorld();
    const btc = await tryOpen(w, w.creator, {}, { slots: { solUsd: P.BTC_USD_ACCOUNT } });
    expectError(btc.sent, "SolUsdAccountMismatch");
    const system = await tryOpen(w, w.creator, {}, { slots: { solUsd: P.SYSTEM_PROGRAM_ID } });
    expectError(system.sent, "SolUsdAccountMismatch");
  });

  test("row 7: the SOL/USD account under the pre-upgrade receiver, with row 7's own code", async () => {
    const w = await openingWorld();
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-sol-usd-devnet-legacy", { owner: P.PYTH_LEGACY_RECEIVER_ID });
    expectError((await tryOpen(w, w.creator)).sent, "SolUsdWrongOwner");
  });

  test("row 7: a resized, a partially verified and a BTC/USD account at the SOL/USD address", async () => {
    const w = await openingWorld();
    const bytes = fixtureBytes("pyth-sol-usd-devnet");
    for (const resized of [bytes.slice(0, -1), Uint8Array.of(...bytes, 0)]) {
      setRawAccount(w.client, P.SOL_USD_ACCOUNT, resized, P.PYTH_RECEIVER_ID);
      expectError((await tryOpen(w, w.creator)).sent, "SolUsdBadLayout");
    }
    solUsd(w, { verification: 0 });
    expectError((await tryOpen(w, w.creator)).sent, "SolUsdNotFullyVerified");
    setPriceAccount(w.client, P.SOL_USD_ACCOUNT, "pyth-btc-usd-devnet");
    expectError((await tryOpen(w, w.creator)).sent, "SolUsdWrongFeed");
    solUsd(w, {});
    expectOk((await tryOpen(w, w.creator)).sent);
  });

  test("row 7: a SOL/USD price posted more slots ago than max_price_age allows (the slot bound)", async () => {
    const w = await openingWorld();
    // 120 s at the shortest slot assumed (100 ms) is 1,200 slots; the BTC/USD metric stays fresh.
    const slot = 10_000n;
    setClock(w.client, { slot });
    setPriceAccount(w.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", { postedSlot: slot });
    solUsd(w, { postedSlot: slot - 1_201n });
    expectError((await tryOpen(w, w.creator)).sent, "SolUsdStale");
    solUsd(w, { postedSlot: slot - 1_200n });
    expectOk((await tryOpen(w, w.creator)).sent);
  });

  test("row 7: a stale, a non-positive and a wide SOL/USD price", async () => {
    const w = await openingWorld();
    solUsd(w, { publishTime: STALE });
    expectError((await tryOpen(w, w.creator)).sent, "SolUsdStale");
    solUsd(w, { price: 0n });
    expectError((await tryOpen(w, w.creator)).sent, "SolUsdPriceNonPositive");
    // Wider than the devnet `max_price_conf_bps` (0.5%) by one unit.
    solUsd(w, { conf: SOL_PRICE / 200n + 1n });
    expectError((await tryOpen(w, w.creator)).sent, "SolUsdConfidenceTooWide");
    solUsd(w, {});
    expectOk((await tryOpen(w, w.creator)).sent);
  });

  test("row 7: a SOL/USD exponent the conversion does not support", async () => {
    const w = await openingWorld();
    solUsd(w, { exponent: -100 });
    expectError((await tryOpen(w, w.creator)).sent, "PriceExponentOutOfRange");
  });

  test("row 8: the pause stops every opening: a paid, a credit and a house one (I10′)", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address));
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    expectError((await tryOpen(w, w.creator)).sent, "OpenWhilePaused");
    expectError((await tryCreditOpen(w, w.kol)).sent, "OpenWhilePaused");
    for (const opener of [w.opener, w.team]) expectError((await tryHouseOpen(w, opener)).sent, "OpenWhilePaused");
    expectOk(await send(w, [await I.resumeEntriesIx(w.admin)]));
    expectOk((await tryOpen(w, w.creator)).sent);
    expectOk((await tryCreditOpen(w, w.kol)).sent);
    expectOk((await tryHouseOpen(w, w.opener)).sent);
  });

  test("no limit on open campaigns: past max_open_campaigns every opening opens and the count goes on", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address));
    expectOk(await send(w, [await I.setCreationParamsIx(w.admin, { ...DEFAULT_PARAMS, max_open_campaigns: 1 })]));
    // The admin change raised the parameters version: every opening below states the version it read.
    const { params_version: version } = await readConfig(w);
    expectOk((await tryOpen(w, w.creator, { expectedParamsVersion: version })).sent);
    expect((await readConfig(w)).open_campaigns).toBe(1);
    // The founders removed the limit (2026-10-26): `max_open_campaigns` is the keeper's alert threshold only.
    expectOk((await tryOpen(w, w.creator, { expectedParamsVersion: version })).sent);
    expect((await readConfig(w)).open_campaigns).toBe(2);
    // A credit opening counts as open (I7′ [G0]) and spends its credit.
    expectOk((await tryCreditOpen(w, w.kol, { expectedParamsVersion: version })).sent);
    expect((await readCredits(w, w.kol.address))?.loaf).toBe(4);
    expect((await readConfig(w)).open_campaigns).toBe(3);
    // A house opening is never counted (founder answer 4, section 5.3).
    expectOk((await tryHouseOpen(w, w.team, { expectedParamsVersion: version })).sent);
    expect((await readConfig(w)).open_campaigns).toBe(3);
  });
});
