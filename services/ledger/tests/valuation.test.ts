/**
 * Purpose: the valuation rules (Sprint 31; spec 1.0 §5.8, §9.2, §9.4), no cluster: the USD value of lamports and back,
 *          rounded down (W0-B's worked example: 1.5 SOL at US$109.27 is US$163.905); the price nearest a time within the
 *          config's `entry_price_max_age` (the fix round: not a constant), the latest at or before it first, else the
 *          earliest after, else a person's, else none; a recorded price wider than the config's `max_price_conf_bps`
 *          never used, so a join flagged PRICE_MISSING for that wide price is held, not valued at it; a join valued at
 *          the program's `usd_micros` unless PRICE_MISSING, then at the ledger's price, else held; and the Crumbs inputs
 *          of an indexer file (the v5 fake chain's), their missing price filled. The fixed pay takes no price (it is
 *          paid in USDC, decision D).
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the price ledger)
 */
import { describe, expect, test } from "bun:test";

import { openStore } from "../../indexer/src/db/store";
import { createIngest } from "../../indexer/src/ingest";
import { ADDR, lateTallied, noLive, scripted, SOL, txOf } from "../../indexer/tests/fake-chain";
import * as V from "../../indexer/tests/fake-chain-v5";
import { PRICES } from "../src/domains";
import { fillCrumbsInputs } from "../src/prices/crumbs-fill";
import { storePrice } from "../src/prices/recorder";
import * as Val from "../src/prices/valuation";
import { openDomain } from "../src/store";

const T = 1_800_000_000n;
const PARAMS = Val.paramsFromConfig({ entryPriceMaxAge: 120, maxPriceConfBps: 50 });
const ledgerWith = (times: number[], price = 15_000_000_000n, conf = 1n) => {
  const prices = openDomain(":memory:", PRICES);
  for (const t of times)
    storePrice(prices, { publishTime: BigInt(t), price, conf, exponent: -8, postedSlot: 1n, source: "chain" }, 0);
  return prices;
};
const missing = (blockTime: bigint | null) => ({ lamports: SOL, usdMicros: 0n, priceMissing: true, blockTime });

describe("the valuation rules", () => {
  test("lamports to micro-dollars and back, rounded down", () => {
    expect(Val.usdMicrosOf(1_500_000_000n, 10_927_000_000n, -8)).toBe(163_905_000n);
    expect(Val.usdMicrosOf(1n, 15_000_000_000n, -8)).toBe(0n);
    expect(Val.lamportsOfUsdMicros(1_000_000_000n, 15_000_000_000n, -8)).toBe(6_666_666_666n); // US$1,000 at US$150
    expect(() => Val.usdMicrosOf(1n, 0n, -8)).toThrow("a positive price");
  });

  test("the nearest price within the config's age: at or before, else after, else a person's, else none", () => {
    const prices = ledgerWith([Number(T) - 120, Number(T) + 60]);
    expect(Val.priceNear(prices, T, PARAMS)).toMatchObject({ rule: "at-or-before", publishTime: T - 120n });
    expect(Val.priceNear(prices, T - 121n, PARAMS)).toMatchObject({ rule: "after", publishTime: T - 120n });
    expect(Val.priceNear(prices, T + 150n, PARAMS)).toMatchObject({ rule: "at-or-before", publishTime: T + 60n });
    expect(Val.priceNear(prices, T + 181n, PARAMS)).toBeNull();
    const longer = Val.paramsFromConfig({ entryPriceMaxAge: 600, maxPriceConfBps: 50 });
    expect(Val.priceNear(prices, T + 181n, longer)).toMatchObject({ rule: "at-or-before", publishTime: T + 60n });
    prices.db.run("INSERT INTO manual_prices VALUES (?, '14000000000', -8, 'a close', 'gap', 'role:cto', 1)", [
      Number(T) + 300,
    ]);
    expect(Val.priceNear(prices, T + 250n, PARAMS)).toMatchObject({ rule: "manual", price: 14_000_000_000n });
    expect(() => Val.paramsFromConfig({ entryPriceMaxAge: 0, maxPriceConfBps: 50 })).toThrow("entry_price_max_age");
  });

  test("a wide confidence is never used: the PRICE_MISSING join it caused is held, a tight one nearby is used", () => {
    const wide = ledgerWith([Number(T)], 15_000_000_000n, 76_000_000n); // 0.51% of the price, above 50 bps
    expect(Val.valueJoin(missing(T + 5n), wide, PARAMS)).toEqual({
      held: expect.stringContaining("no usable SOL/USD"),
    });
    storePrice(
      wide,
      {
        publishTime: T - 30n,
        price: 14_000_000_000n,
        conf: 70_000_000n,
        exponent: -8,
        postedSlot: 1n,
        source: "chain",
      },
      0,
    );
    expect(Val.valueJoin(missing(T + 5n), wide, PARAMS)).toEqual({
      ...{ usdMicros: 140_000_000n, from: "at-or-before", at: T - 30n },
    });
  });

  test("a join: the program's value; PRICE_MISSING at the ledger's price; held without one", () => {
    const prices = ledgerWith([Number(T)]);
    expect(
      Val.valueJoin({ lamports: SOL, usdMicros: 123n, priceMissing: false, blockTime: null }, prices, PARAMS),
    ).toEqual({
      usdMicros: 123n,
      from: "chain",
    });
    expect(Val.valueJoin(missing(T + 5n), prices, PARAMS)).toEqual({
      ...{ usdMicros: 150_000_000n, from: "at-or-before", at: T },
    });
    expect(Val.valueJoin(missing(null), prices, PARAMS)).toEqual({ held: expect.stringContaining("no block time") });
    const sum = Val.valueJoins(
      [{ lamports: SOL, usdMicros: 7n, priceMissing: false, blockTime: T }, missing(T), missing(T + 1_000n)],
      prices,
      PARAMS,
    );
    expect([sum.usdMicros, sum.filled, sum.held.map((h) => h.index)]).toEqual([150_000_007n, 1, [2]]);
    expect("fixedPayLamports" in Val).toBe(false); // the fixed pay is USDC, never converted (decision D)
  });

  test("the indexer's Crumbs inputs, their missing price filled from the ledger; held without one", async () => {
    const [C, BAKER, OTHER] = [ADDR(2), ADDR(5), ADDR(6)];
    const txs = [
      txOf("a", 11, [V.openedV5(C)]),
      txOf("b", 12, [V.join(C, 1n, OTHER, 0, SOL, [SOL, 0n], { usd: 150_000_000n })]),
      txOf("c", 13, [V.join(C, 2n, BAKER, 1, SOL, [SOL, SOL], { usd: 150_000_000n })]),
      txOf("d", 14, [V.join(C, 3n, BAKER, 1, SOL / 2n, [SOL, 1_500_000_000n], { flags: V.JOIN_FLAGS.priceMissing })]),
      txOf("e", 15, [V.resolvedYes(C, 4n, T + 900n)]),
      txOf("f", 16, [lateTallied(C, 5n, BAKER, 0n, 0n)]),
      txOf("g", 17, [V.finalizedV5(C, 6n, 1, { winning: 0n, losing: 0n, fee: 0n, distributable: 0n })]),
    ];
    const indexer = openStore(":memory:");
    await createIngest(scripted({ txs }).rpc, indexer, { readLive: noLive }).refresh();
    const [filled] = fillCrumbsInputs(indexer, ledgerWith([Number(T) + 10]), PARAMS);
    expect(filled).toMatchObject({
      baker: BAKER,
      losingLamports: 1_500_000_000n,
      usdMicros: 225_000_000n,
      filled: 1,
      held: null,
    });
    const [held] = fillCrumbsInputs(indexer, ledgerWith([Number(T) + 5_000]), PARAMS);
    expect(held).toMatchObject({ usdMicros: null, held: expect.stringContaining("no usable SOL/USD price") });
  });
});
