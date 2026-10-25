/**
 * Purpose: the valuation rules (Sprint 31; spec 1.0 §5.8, §9.2, §9.4), no cluster: the USD value of lamports and back,
 *          rounded down (W0-B's worked example: 1.5 SOL at US$109.27 is US$163.905); the price nearest a time, the latest
 *          at or before it within 120 s first, else the earliest after, else a person's, else none; a join valued at the
 *          program's `usd_micros` unless PRICE_MISSING, then at the ledger's price, else held; the fixed pay in SOL at the
 *          cut-off; and the Crumbs inputs of an indexer file (the v5 fake chain's), their missing price filled.
 * Version: 0.0.1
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
import {
  fixedPayLamports,
  lamportsOfUsdMicros,
  priceNear,
  usdMicrosOf,
  valueJoin,
  valueJoins,
} from "../src/prices/valuation";
import { openDomain } from "../src/store";

const T = 1_800_000_000n;
const ledgerWith = (times: number[], price = 15_000_000_000n) => {
  const prices = openDomain(":memory:", PRICES);
  for (const t of times)
    storePrice(prices, { publishTime: BigInt(t), price, conf: 1n, exponent: -8, postedSlot: 1n, source: "chain" }, 0);
  return prices;
};

describe("the valuation rules", () => {
  test("lamports to micro-dollars and back, rounded down", () => {
    expect(usdMicrosOf(1_500_000_000n, 10_927_000_000n, -8)).toBe(163_905_000n);
    expect(usdMicrosOf(1n, 15_000_000_000n, -8)).toBe(0n);
    expect(lamportsOfUsdMicros(1_000_000_000n, 15_000_000_000n, -8)).toBe(6_666_666_666n); // US$1,000 at US$150
    expect(() => usdMicrosOf(1n, 0n, -8)).toThrow("a positive price");
  });

  test("the nearest price: at or before within 120 s, else after, else a person's, else none", () => {
    const prices = ledgerWith([Number(T) - 120, Number(T) + 60]);
    expect(priceNear(prices, T)).toMatchObject({ rule: "at-or-before", publishTime: T - 120n });
    expect(priceNear(prices, T - 121n)).toMatchObject({ rule: "after", publishTime: T - 120n });
    expect(priceNear(prices, T + 150n)).toMatchObject({ rule: "at-or-before", publishTime: T + 60n });
    expect(priceNear(prices, T + 181n)).toBeNull();
    prices.db.run("INSERT INTO manual_prices VALUES (?, '14000000000', -8, 'a close', 'gap', 'cto', 1)", [
      Number(T) + 300,
    ]);
    expect(priceNear(prices, T + 250n)).toMatchObject({ rule: "manual", price: 14_000_000_000n });
  });

  test("a join: the program's value; PRICE_MISSING at the ledger's price; held without one", () => {
    const prices = ledgerWith([Number(T)]);
    expect(valueJoin({ lamports: SOL, usdMicros: 123n, priceMissing: false, blockTime: null }, prices)).toEqual({
      usdMicros: 123n,
      from: "chain",
    });
    expect(valueJoin({ lamports: SOL, usdMicros: 0n, priceMissing: true, blockTime: T + 5n }, prices)).toEqual({
      usdMicros: 150_000_000n,
      from: "at-or-before",
    });
    expect(valueJoin({ lamports: SOL, usdMicros: 0n, priceMissing: true, blockTime: null }, prices)).toEqual({
      held: expect.stringContaining("no block time"),
    });
    const sum = valueJoins(
      [
        { lamports: SOL, usdMicros: 7n, priceMissing: false, blockTime: T },
        { lamports: SOL, usdMicros: 0n, priceMissing: true, blockTime: T },
        { lamports: SOL, usdMicros: 0n, priceMissing: true, blockTime: T + 1_000n },
      ],
      prices,
    );
    expect([sum.usdMicros, sum.filled, sum.held.map((h) => h.index)]).toEqual([150_000_007n, 1, [2]]);
    expect(fixedPayLamports(1_000_000_000n, prices, T)).toMatchObject({ lamports: 6_666_666_666n });
    expect(fixedPayLamports(1_000_000_000n, prices, T + 500n)).toEqual({ held: expect.stringContaining("cut-off") });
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
    const [filled] = fillCrumbsInputs(indexer, ledgerWith([Number(T) + 10]));
    expect(filled).toMatchObject({
      baker: BAKER,
      losingLamports: 1_500_000_000n,
      usdMicros: 225_000_000n,
      filled: 1,
      held: null,
    });
    const [held] = fillCrumbsInputs(indexer, ledgerWith([Number(T) + 5_000]));
    expect(held).toMatchObject({ usdMicros: null, held: expect.stringContaining("no SOL/USD price") });
  });
});
