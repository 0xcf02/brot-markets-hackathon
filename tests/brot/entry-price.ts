/**
 * Purpose: what a join records in US$ at entry (Sprint 27, V5-PROGRAM-SPEC 1.0.4 section 5.8), computed by the SDK's
 *          mirror (`classifyEntryPrice`, `valuedJoin`) from the SOL/USD account and the clock a LiteSVM world holds, so
 *          a test compares the program's `Join` and event with an independent value; and the SOL/USD account rewritten
 *          at a chosen age, confidence or price, for the fallback and missing cases.
 * Version: 0.1.0
 * Sprint:  27 (seeders, USD at entry and vouchers)
 */
import { classifyEntryPrice, readPriceUpdate, strictEntryPrice, valuedJoin, type EntryPrice } from "@brot/sdk/read";

import { DEFAULT_PARAMS } from "./config-defaults";
import * as P from "./program";
import type { World } from "./setup";

/** The SOL/USD reading the world holds now. */
export function solUsdReading(w: World) {
  const account = w.client.svm.getAccount(P.SOL_USD_ACCOUNT);
  if (!account.exists) throw new Error("the world holds no SOL/USD account");
  return readPriceUpdate(account.programAddress, account.data, P.SOL_USD_FEED_ID);
}

/** The three fields a join writes from its price: its flags' PRICE bits, `usd_micros`, `price_publish_time`. */
export type Valued = { priceFlags: number; usdMicros: bigint; pricePublishTime: bigint };

const shown = (amount: bigint, price: EntryPrice): Valued => {
  const valued = valuedJoin(amount, price);
  return { priceFlags: valued.price.flags, usdMicros: valued.usdMicros, pricePublishTime: valued.price.publishTime };
};

/** What a user or voucher join of `amount` records now (`join_price::fallback`). */
export function fallbackValue(w: World, amount: bigint): Valued {
  const clock = w.client.svm.getClock();
  const price = classifyEntryPrice(
    solUsdReading(w),
    clock.unixTimestamp,
    clock.slot,
    DEFAULT_PARAMS.entry_price_max_age,
    DEFAULT_PARAMS.max_price_conf_bps,
  );
  return shown(amount, price);
}

/** What a seeder or sealed join of `amount` records: the checked reading's mid, no flag (`EntryPrice::strict`). */
export const strictValue = (w: World, amount: bigint): Valued => shown(amount, strictEntryPrice(solUsdReading(w)));
