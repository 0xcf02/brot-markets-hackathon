/**
 * Purpose: the USD value of a user join on the binary (V5-PROGRAM-SPEC 1.0.4 section 5.8, I21; Sprint 27): a fresh,
 *          tight SOL/USD price values the join at its mid with no flag; a price older than `entry_price_max_age` or
 *          wider than `max_price_conf_bps` values it at the same mid, the last price the account holds, with
 *          PRICE_FALLBACK; a price that is not positive or older than an hour records 0 with PRICE_MISSING; the join
 *          lands every time. A wrong SOL/USD account always refuses (row 7's codes). Each value equals the SDK's mirror
 *          (`classifyEntryPrice`, `valuedJoin`), written in the `Join` and in `EntryAdded`. Runs after the SBF build.
 */
import { describe, expect, test } from "bun:test";
import { lamports } from "@solana/kit";

import { ENTRY_PRICE_FALLBACK_MAX_AGE } from "@brot/sdk/read";

import { fallbackValue, solUsdReading } from "./entry-price";
import { join, openedCampaign, initConfig } from "./flows";
import * as I from "./instructions";
import { decode } from "./layouts";
import * as P from "./program";
import { accountData, createWorld, expectError, expectOk, fundedWallet, now, send, setPriceAccount } from "./setup";
import { JOIN } from "./structs";

const SOL = P.SOL;
const FIXTURE = "pyth-sol-usd-devnet";

/** A paid campaign and a baker, the SOL/USD account rewritten by each case. */
async function world() {
  const w = await createWorld();
  await initConfig(w);
  const { campaign } = await openedCampaign(w, await fundedWallet(w));
  return { w, campaign };
}

describe("USD at entry (spec 1.0.4 section 5.8)", () => {
  test("fresh, then stale and wide (PRICE_FALLBACK at the last price), then past an hour or not positive (MISSING)", async () => {
    const { w, campaign } = await world();
    const t = now(w.client);
    const price = solUsdReading(w).price;
    const cases = [
      ["fresh", { publishTime: t - 5n }, 0],
      ["stale", { publishTime: t - 121n }, P.JOIN_FLAG.PriceFallback],
      ["wide", { publishTime: t - 5n, conf: price / 100n }, P.JOIN_FLAG.PriceFallback],
      ["an hour old", { publishTime: t - BigInt(ENTRY_PRICE_FALLBACK_MAX_AGE) }, P.JOIN_FLAG.PriceFallback],
      ["past an hour", { publishTime: t - BigInt(ENTRY_PRICE_FALLBACK_MAX_AGE) - 1n }, P.JOIN_FLAG.PriceMissing],
      ["not positive", { publishTime: t - 5n, price: 0n }, P.JOIN_FLAG.PriceMissing],
    ] as const;
    for (const [label, change, flag] of cases) {
      setPriceAccount(w.client, P.SOL_USD_ACCOUNT, FIXTURE, change);
      const baker = await fundedWallet(w);
      const valued = fallbackValue(w, SOL);
      expect([label, valued.priceFlags]).toEqual([label, flag]);
      const sent = expectOk(await join(w, baker, campaign, { side: P.Side.Yes, amount: SOL }));
      const record = decode(JOIN, accountData(w, await P.joinPda(campaign, baker.address, 0)));
      const want = { flags: flag, usd_micros: valued.usdMicros, price_publish_time: valued.pricePublishTime };
      expect([label, record]).toMatchObject([label, want]);
      expect([label, sent.events[0].data]).toMatchObject([label, want]);
      if (flag === P.JOIN_FLAG.PriceMissing) expect([valued.usdMicros, valued.pricePublishTime]).toEqual([0n, 0n]);
      else expect(valued.usdMicros).toBeGreaterThan(0n);
    }
  });

  test("a wrong SOL/USD account always refuses: another feed's, another owner's, a partly verified one, a short one", async () => {
    const { w, campaign } = await world();
    const baker = await fundedWallet(w);
    const ix = await I.joinCampaignIx(baker, campaign, P.BTC_USD_ACCOUNT, { side: P.Side.Yes, amount: SOL });
    expectError(await send(w, [I.withSlot(ix, 7, { address: P.BTC_USD_ACCOUNT })]), "SolUsdAccountMismatch");
    const t = now(w.client) - 5n;
    for (const [change, error] of [
      [{ owner: P.PYTH_LEGACY_RECEIVER_ID, publishTime: t }, "SolUsdWrongOwner"],
      [{ verification: 0, publishTime: t }, "SolUsdNotFullyVerified"],
      [{ feedId: P.BTC_USD_FEED_ID, publishTime: t }, "SolUsdWrongFeed"],
    ] as const) {
      setPriceAccount(w.client, P.SOL_USD_ACCOUNT, FIXTURE, change);
      expectError(await send(w, [ix]), error);
    }
    // The receiver's own account at the right address, but not a whole PriceUpdateV2 (6087).
    const short = { executable: false, lamports: lamports(SOL), programAddress: P.PYTH_RECEIVER_ID };
    w.client.svm.setAccount({ address: P.SOL_USD_ACCOUNT, data: new Uint8Array(100), space: 100n, ...short });
    expectError(await send(w, [ix]), "SolUsdBadLayout");
  });
});
