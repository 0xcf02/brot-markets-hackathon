/**
 * Purpose: the valuation rule of each use of the price ledger (V5-PROGRAM-SPEC 1.0 §5.8, §9.2, §9.4; Sprint 31), in one
 *          place, every amount rounded down and never through a float:
 *          - **a join** is worth the `usd_micros` the program recorded at entry, locked [FD 2026-10-25]; only a join
 *            flagged PRICE_MISSING (recorded 0) takes the price ledger's: the price nearest its block time within the
 *            config's `entry_price_max_age` (the staleness the program itself accepts at a join), the latest at or
 *            before it first, else the earliest after it; else a person's manual price within the same age; else the
 *            join is **held** with the reason, never valued at zero or skipped. A recorded row whose confidence is wider
 *            than the config's `max_price_conf_bps` is never used (since the fix round): a join flagged PRICE_MISSING
 *            for that wide price is not valued at it. The limits come from the config (`paramsFromConfig`), never from a
 *            constant here. A join with no block time is held too. This is W0-B's per-entry rule (offchain-spec §3.4,
 *            option a), which the survey kept and the lock at entry implies;
 *          - **the BD bands** and **the US$1M test of the fixed pay** count the month's joins of the BD's creators,
 *            each valued as a join from its `usd_micros`; a held join holds the month's band, which is paid meanwhile
 *            at the lower bound the valued joins reach (Sprint 32, bd/statement.ts);
 *          - **the fixed US$1,000** itself takes no price: it is paid directly in USDC, never converted to SOL
 *            (decision D, Ronaldo 2026-10-25; payouts/usdc.ts);
 *          - **the Levain goals** count the creator's joins, each valued as a join.
 *          Pure over the price ledger: reads only. Since Sprint 32 a valued join names its price's publish time, and the
 *          statements value a PRICE_MISSING join once and freeze it (prices/frozen.ts), once it is older than the settle
 *          window a caller names (`settledBefore`, the second review: a backfill or a person's price comes first).
 * Version: 0.2.1 (Sprint 32: the settle window's bound; 0.2.0, the price's time, the frozen source)
 * Sprint:  31 (the price ledger); 32
 *
 * The program's own `usd_micros` uses the mid price (§5.8); its rounding is Sprint 27's code, assumed down here [AC].
 * The limits are the config's current ones: the ledger keeps no history of `entry_price_max_age` [AC]; a frozen value
 * keeps the limits of its first use.
 */
import type { Store } from "../store";

/**
 * The config's price limits a valuation uses (V5-PROGRAM-SPEC 1.0 §3.2); and, for a statement, the time before which a
 * PRICE_MISSING join may be valued and frozen (prices/frozen.ts's settle window; none: no such bound).
 */
export type ValuationParams = { maxAgeSeconds: bigint; maxConfBps: bigint; settledBefore?: bigint };

/** The limits from the config's creation params, as the SDK decodes them. */
export const paramsFromConfig = (p: { entryPriceMaxAge: number; maxPriceConfBps: number }): ValuationParams => {
  if (!Number.isInteger(p.entryPriceMaxAge) || p.entryPriceMaxAge < 1 || !Number.isInteger(p.maxPriceConfBps))
    throw new RangeError("the config's entry_price_max_age and max_price_conf_bps");
  return { maxAgeSeconds: BigInt(p.entryPriceMaxAge), maxConfBps: BigInt(p.maxPriceConfBps) };
};

export type Price = {
  price: bigint;
  exponent: number;
  publishTime: bigint;
  rule: "at-or-before" | "after" | "manual";
  source: string;
};

type Row = { publish_time: number; price: string; conf?: string; exponent: number; source: string };
const priceOf = (r: Row, rule: Price["rule"]): Price => ({
  ...{ price: BigInt(r.price), exponent: r.exponent, publishTime: BigInt(r.publish_time), rule, source: r.source },
});
/** A recorded row the program would also have accepted for its confidence. */
const tight = (r: Row, maxConfBps: bigint) => BigInt(r.conf ?? "0") * 10_000n <= BigInt(r.price) * maxConfBps;

/** The price nearest `t` within the config's age, by the rule's order; null when there is none. */
export function priceNear(prices: Store, t: bigint, params: ValuationParams): Price | null {
  const [at, lo, hi] = [Number(t), Number(t - params.maxAgeSeconds), Number(t + params.maxAgeSeconds)];
  const rows = (
    prices.db
      .query("SELECT * FROM sol_usd WHERE publish_time BETWEEN ? AND ? ORDER BY publish_time")
      .all(lo, hi) as Row[]
  ).filter((r) => tight(r, params.maxConfBps));
  const before = rows.filter((r) => r.publish_time <= at).at(-1);
  if (before) return priceOf(before, "at-or-before");
  const after = rows.find((r) => r.publish_time > at);
  if (after) return priceOf(after, "after");
  const manual = prices.db
    .query(
      `SELECT * FROM manual_prices WHERE publish_time BETWEEN ? AND ? ORDER BY abs(publish_time - ?), publish_time LIMIT 1`,
    )
    .get(lo, hi, at) as Row | null;
  return manual ? priceOf(manual, "manual") : null;
}

const pow10 = (n: number) => 10n ** BigInt(n);

/** The USD value of `lamports` at `price × 10^exponent` USD per SOL, in micro-dollars, rounded down. */
export function usdMicrosOf(lamports: bigint, price: bigint, exponent: number): bigint {
  if (price <= 0n || lamports < 0n) throw new RangeError("a positive price and an amount");
  const shift = exponent - 3; // lamports carry 9 decimals, micro-dollars 6
  return shift >= 0 ? lamports * price * pow10(shift) : (lamports * price) / pow10(-shift);
}

/** The lamports worth `usdMicros` at `price × 10^exponent` USD per SOL, rounded down. */
export function lamportsOfUsdMicros(usdMicros: bigint, price: bigint, exponent: number): bigint {
  if (price <= 0n || usdMicros < 0n) throw new RangeError("a positive price and an amount");
  const shift = 3 - exponent;
  return shift >= 0 ? (usdMicros * pow10(shift)) / price : usdMicros / (price * pow10(-shift));
}

export type Join = { lamports: bigint; usdMicros: bigint; priceMissing: boolean; blockTime: bigint | null };
/** A join's value and where it came from (a frozen one since Sprint 32, prices/frozen.ts), with the price's time. */
export type Valued = { usdMicros: bigint; from: "chain" | "frozen" | Price["rule"]; at?: bigint } | { held: string };

/** A join's USD value: the program's, or for PRICE_MISSING the price ledger's; held when neither can say. */
export function valueJoin(join: Join, prices: Store, params: ValuationParams): Valued {
  if (!join.priceMissing) return { usdMicros: join.usdMicros, from: "chain" };
  if (join.blockTime === null) return { held: "a join with PRICE_MISSING and no block time" };
  const p = priceNear(prices, join.blockTime, params);
  if (p === null) return { held: `no usable SOL/USD price within ${params.maxAgeSeconds} s of ${join.blockTime}` };
  return { usdMicros: usdMicrosOf(join.lamports, p.price, p.exponent), from: p.rule, at: p.publishTime };
}

/** The joins' total, with every join the price ledger could not value (a statement line holds while one is held). */
export function valueJoins(joins: readonly Join[], prices: Store, params: ValuationParams) {
  let usdMicros = 0n;
  let filled = 0;
  const held: { index: number; reason: string }[] = [];
  joins.forEach((join, index) => {
    const v = valueJoin(join, prices, params);
    if ("held" in v) return void held.push({ index, reason: v.held });
    usdMicros += v.usdMicros;
    if (v.from !== "chain") filled += 1;
  });
  return { usdMicros, filled, held };
}
