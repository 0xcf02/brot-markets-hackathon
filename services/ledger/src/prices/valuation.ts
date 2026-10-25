/**
 * Purpose: the valuation rule of each use of the price ledger (V5-PROGRAM-SPEC 1.0 §5.8, §9.2, §9.4; Sprint 31), in one
 *          place, every amount rounded down and never through a float:
 *          - **a join** is worth the `usd_micros` the program recorded at entry, locked [FD 2026-10-25]; only a join
 *            flagged PRICE_MISSING (recorded 0) takes the price ledger's: the price nearest its block time within
 *            `PRICE_GAP_SECONDS` (the config's `entry_price_max_age` default, 120 s, the staleness the program itself
 *            accepts at a join), the latest at or before it first, else the earliest after it; else a person's manual
 *            price within the same gap; else the join is **held** with the reason, never valued at zero or skipped. A join
 *            with no block time is held too. This is W0-B's per-entry rule (offchain-spec §3.4, option a), which the
 *            survey kept and the lock at entry implies;
 *          - **the BD bands** and **the US$1M of the fixed pay** count the month's joins of the BD's creators, each
 *            valued as a join, any held join holding the statement line;
 *          - **the fixed US$1,000** is paid in SOL at the price nearest the statement's cut-off, by the same search;
 *          - **the Levain goals** count the creator's joins, each valued as a join.
 *          Pure over the price ledger: reads only.
 * Version: 0.0.1
 * Sprint:  31 (the price ledger)
 *
 * The program's own `usd_micros` uses the mid price (§5.8); its rounding is Sprint 27's code, assumed down here [AC].
 */
import type { Store } from "../store";

/** The widest gap between a join and the price it is valued at: `entry_price_max_age`'s default, 120 s (§3.2). */
export const PRICE_GAP_SECONDS = 120n;

export type Price = {
  price: bigint;
  exponent: number;
  publishTime: bigint;
  rule: "at-or-before" | "after" | "manual";
  source: string;
};

type Row = { publish_time: number; price: string; exponent: number; source: string };
const priceOf = (r: Row, rule: Price["rule"]): Price => ({
  ...{ price: BigInt(r.price), exponent: r.exponent, publishTime: BigInt(r.publish_time), rule, source: r.source },
});

/** The price nearest `t` within `gap`, by the rule's order; null when there is none. */
export function priceNear(prices: Store, t: bigint, gap = PRICE_GAP_SECONDS): Price | null {
  const [at, lo, hi] = [Number(t), Number(t - gap), Number(t + gap)];
  const q = (sql: string, ...args: number[]) => prices.db.query(sql).get(...args) as Row | null;
  const before = q(
    "SELECT * FROM sol_usd WHERE publish_time <= ? AND publish_time >= ? ORDER BY publish_time DESC LIMIT 1",
    at,
    lo,
  );
  if (before) return priceOf(before, "at-or-before");
  const after = q(
    "SELECT * FROM sol_usd WHERE publish_time > ? AND publish_time <= ? ORDER BY publish_time LIMIT 1",
    at,
    hi,
  );
  if (after) return priceOf(after, "after");
  const manual = q(
    `SELECT * FROM manual_prices WHERE publish_time BETWEEN ? AND ? ORDER BY abs(publish_time - ?), publish_time LIMIT 1`,
    lo,
    hi,
    at,
  );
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
export type Valued = { usdMicros: bigint; from: "chain" | Price["rule"] } | { held: string };

/** A join's USD value: the program's, or for PRICE_MISSING the price ledger's; held when neither can say. */
export function valueJoin(join: Join, prices: Store): Valued {
  if (!join.priceMissing) return { usdMicros: join.usdMicros, from: "chain" };
  if (join.blockTime === null) return { held: "a join with PRICE_MISSING and no block time" };
  const p = priceNear(prices, join.blockTime);
  if (p === null) return { held: `no SOL/USD price within ${PRICE_GAP_SECONDS} s of ${join.blockTime}` };
  return { usdMicros: usdMicrosOf(join.lamports, p.price, p.exponent), from: p.rule };
}

/** The joins' total, with every join the price ledger could not value (a statement line holds while one is held). */
export function valueJoins(joins: readonly Join[], prices: Store) {
  let usdMicros = 0n;
  let filled = 0;
  const held: { index: number; reason: string }[] = [];
  joins.forEach((join, index) => {
    const v = valueJoin(join, prices);
    if ("held" in v) return void held.push({ index, reason: v.held });
    usdMicros += v.usdMicros;
    if (v.from !== "chain") filled += 1;
  });
  return { usdMicros, filled, held };
}

/** The fixed pay of `usdMicros` in lamports at the price nearest the statement's cut-off `at`; held without one. */
export function fixedPayLamports(
  usdMicros: bigint,
  prices: Store,
  at: bigint,
): { lamports: bigint; price: Price } | { held: string } {
  const p = priceNear(prices, at);
  if (p === null) return { held: `no SOL/USD price within ${PRICE_GAP_SECONDS} s of the cut-off ${at}` };
  return { lamports: lamportsOfUsdMicros(usdMicros, p.price, p.exponent), price: p };
}
