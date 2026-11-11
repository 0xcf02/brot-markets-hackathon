/**
 * Purpose: a PRICE_MISSING join's value frozen at its first use (Sprint 32's review; prices/frozen.ts), no cluster: a
 *          later price nearer the join never changes a value already used; a join younger than the settle window is
 *          pending, and no time of a valuation is kept (the second review); a join the program valued and a held one
 *          are never frozen; a read-only price ledger (a dry run) computes the value without freezing it; and a frozen
 *          row is never updated or deleted.
 * Version: 0.2.0 (the second review: the settle window, no valuation time)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PRICES } from "../src/domains";
import { SETTLE_SECONDS, settledAt, valueJoinFrozen } from "../src/prices/frozen";
import { storePrice } from "../src/prices/recorder";
import { paramsFromConfig } from "../src/prices/valuation";
import { openDomain, type Store } from "../src/store";

const T = 1_800_000_000n;
const SOL = 1_000_000_000n;
const PARAMS = paramsFromConfig({ entryPriceMaxAge: 120, maxPriceConfBps: 50 });
const KEY = { signature: "5".repeat(88), ixIndex: 0, innerIndex: 2 };
const missing = { lamports: SOL, usdMicros: 0n, priceMissing: true, blockTime: T };
const price = (store: Store, at: bigint, usd: bigint) =>
  storePrice(
    store,
    { publishTime: at, price: usd * 100_000_000n, conf: 1n, exponent: -8, postedSlot: 1n, source: "chain" },
    0,
  );
const rows = (store: Store) => (store.db.query("SELECT count(*) AS n FROM join_values").get() as { n: number }).n;

describe("a frozen join value", () => {
  test("a later price nearer the join never changes a value already used", () => {
    const prices = openDomain(":memory:", PRICES);
    price(prices, T - 60n, 150n);
    expect(valueJoinFrozen(prices, KEY, missing, PARAMS)).toEqual({ usdMicros: 150_000_000n, from: "frozen" });
    price(prices, T - 1n, 160n); // nearer: unfrozen, the join would now be worth US$160
    expect(valueJoinFrozen(prices, KEY, missing, PARAMS)).toEqual({ usdMicros: 150_000_000n, from: "frozen" });
    expect(valueJoinFrozen(prices, { ...KEY, innerIndex: 3 }, missing, PARAMS)).toEqual({
      ...{ usdMicros: 160_000_000n, from: "frozen" }, // another join, valued at its own first use
    });
    expect(() => prices.db.run("UPDATE join_values SET usd_micros = '1'")).toThrow("never changes");
    expect(() => prices.db.run("DELETE FROM join_values")).toThrow("never deleted");
  });

  test("a join younger than the settle window is pending, not frozen; past it, frozen", () => {
    const prices = openDomain(":memory:", PRICES);
    price(prices, T - 60n, 150n);
    const young = settledAt(PARAMS, Number(T) + SETTLE_SECONDS - 1); // the chain a second short of the window
    expect(valueJoinFrozen(prices, KEY, missing, young)).toEqual({ held: expect.stringContaining("pending") });
    expect(rows(prices)).toBe(0);
    const settled = settledAt(PARAMS, Number(T) + SETTLE_SECONDS + 1);
    expect(valueJoinFrozen(prices, KEY, missing, settled)).toEqual({ usdMicros: 150_000_000n, from: "frozen" });
    expect(valueJoinFrozen(prices, KEY, missing, young)).toEqual({ usdMicros: 150_000_000n, from: "frozen" }); // kept
    const cols = prices.db.query("SELECT name FROM pragma_table_info('join_values')").all() as { name: string }[];
    expect(cols.map((c) => c.name)).not.toContain("valued_at"); // no time of the valuation is kept
  });

  test("a join the program valued, or a held one, is never frozen", () => {
    const prices = openDomain(":memory:", PRICES);
    const valued = { ...missing, usdMicros: 123n, priceMissing: false };
    expect(valueJoinFrozen(prices, KEY, valued, PARAMS)).toEqual({ usdMicros: 123n, from: "chain" });
    expect(valueJoinFrozen(prices, KEY, missing, PARAMS)).toEqual({ held: expect.stringContaining("no usable") });
    expect(rows(prices)).toBe(0);
  });

  test("a read-only price ledger computes the value without freezing it", () => {
    const dir = mkdtempSync(join(tmpdir(), "brot-s32-frozen-"));
    try {
      const path = join(dir, "prices.sqlite");
      const writable = openDomain(path, PRICES);
      price(writable, T - 60n, 150n);
      writable.close();
      const readonly = openDomain(path, PRICES, { readonly: true });
      expect(valueJoinFrozen(readonly, KEY, missing, PARAMS)).toMatchObject({
        usdMicros: 150_000_000n,
        from: "at-or-before",
      });
      expect(rows(readonly)).toBe(0);
      readonly.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
