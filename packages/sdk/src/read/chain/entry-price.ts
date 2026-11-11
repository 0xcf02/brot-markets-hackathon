/**
 * Purpose: the USD value a join records at entry (V5-PROGRAM-SPEC 1.0.4 section 5.8): how good a SOL/USD reading is
 *          for a user or voucher join (fresh, PRICE_FALLBACK at the last price, PRICE_MISSING past an hour or when not
 *          positive) and the value in micro-dollars. Mirrors programs/brot-markets/src/instructions/entries/join_price.rs.
 * Version: 0.1.0
 * Sprint:  27 (seeders, USD at entry and vouchers)
 *
 * The program writes the value once, in the `Join` and the join's event (I21); a client never sets it. This mirror lets
 * a screen say what a join will record and the tests compare the program's value with it.
 */
import { ENTRY_PRICE_FALLBACK_MAX_AGE, JOIN_FLAGS } from "../constants";
import { MAX_PRICE_EXPONENT, MIN_PRICE_EXPONENT } from "../math/opening";
import { checkFreshAndTight, postedWithin } from "./price-rules";
import type { PriceReading } from "./price-update";

/** The price a join is valued at: the mid, its exponent and publish time, and the PRICE_* bits of `Join.flags`. */
export type EntryPrice = { mid: bigint; exponent: number; publishTime: bigint; flags: number };

/** No usable price: `usd_micros` 0 and no publish time (`EntryPrice::MISSING`). */
export const MISSING_PRICE: EntryPrice = Object.freeze({
  mid: 0n,
  exponent: 0,
  publishTime: 0n,
  flags: JOIN_FLAGS.priceMissing,
});

/** A seeder's or a sealed entry's price: the reading its charge took, fresh and tight, no flag (`strict`). */
export const strictEntryPrice = (reading: PriceReading): EntryPrice => ({
  mid: reading.price,
  exponent: reading.exponent,
  publishTime: reading.publishTime,
  flags: 0,
});

/** How good `reading` is for a user or voucher join at the clock's `now` and `slot` (`classify`). */
export function classifyEntryPrice(
  reading: PriceReading,
  now: bigint,
  slot: bigint,
  maxAge: number,
  maxConfBps: number,
): EntryPrice {
  const tooOld = now - reading.publishTime > BigInt(ENTRY_PRICE_FALLBACK_MAX_AGE);
  const exponentOk = reading.exponent >= MIN_PRICE_EXPONENT && reading.exponent <= MAX_PRICE_EXPONENT;
  if (reading.price <= 0n || tooOld || !exponentOk) return MISSING_PRICE;
  const fresh = checkFreshAndTight(reading, now, maxAge, maxConfBps) === null && postedWithin(reading, slot, maxAge);
  return { ...strictEntryPrice(reading), flags: fresh ? 0 : JOIN_FLAGS.priceFallback };
}

const U64_MAX = (1n << 64n) - 1n;

/** `floor(amount × mid × 10^(exponent − 3))`; 0 for a missing price; `null` when it cannot value it (`usd_micros`). */
export function usdMicros(amount: bigint, price: EntryPrice): bigint | null {
  if ((price.flags & JOIN_FLAGS.priceMissing) !== 0) return 0n;
  const shift = 3 - price.exponent;
  if (shift < 0 || price.mid < 0n) return null;
  const value = (amount * price.mid) / 10n ** BigInt(shift);
  return value > U64_MAX ? null : value;
}

/** What a join writes: its value and the price, missing when the price cannot value the amount (`valued`). */
export function valuedJoin(amount: bigint, price: EntryPrice): { usdMicros: bigint; price: EntryPrice } {
  const usd = usdMicros(amount, price);
  return usd === null ? { usdMicros: 0n, price: MISSING_PRICE } : { usdMicros: usd, price };
}
