/**
 * Purpose: the price ledger's sources and recorder (Sprint 31; spec 1.0 §9.2), no cluster and no key: the sponsored
 *          SOL/USD account read from the captured mainnet and devnet fixtures (tests/fixtures) through a fake RPC, the
 *          pre-upgrade receiver's account and a BTC/USD account refused by name; Hermes through a fake fetch, the key in
 *          the Authorization header, the feed and a parsed price checked, a 401 or a wrong feed refused, the key never in
 *          an error; the recorder keeping one row per publish time with its source, naming a failure and storing nothing,
 *          and stale past 120 s without a new row; a person's price for a gap (the fix round): the feed's exponent, an
 *          operator id, within 15% of the recorded prices nearby, never over a recorded or added one, never in the
 *          future; the settings refusing a missing secret by name, an `http://` URL and an unknown cluster.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the price ledger)
 */
import { describe, expect, test } from "bun:test";
import { readPriceUpdate, SOL_USD_FEED_HEX } from "@brot/sdk/read";

import { loadLedgerConfig } from "../src/config";
import { PRICES } from "../src/domains";
import { addManualPrice } from "../src/prices/manual";
import { createPriceRecorder, storePrice } from "../src/prices/recorder";
import { chainSource, hermesSource } from "../src/prices/sources";
import { openDomain } from "../src/store";
import { fixture, PayerChain } from "./kit";

const KEY = "test-key-never-real-0123456789abcdef";
const chainOn = (name: string) => {
  const chain = new PayerChain();
  chain.priceAccount = fixture(name);
  return chainSource(chain.rpc());
};
const hermes = (status: number, body: unknown, seen: { url?: string; auth?: string | null } = {}) =>
  hermesSource({
    url: "https://hermes.test/",
    apiKey: KEY,
    fetch: (async (url: string, init: RequestInit) => {
      seen.url = url;
      seen.auth = new Headers(init.headers).get("authorization");
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch,
  });
const parsed = (id: string, price: string, publish = 1_800_000_000) => ({
  parsed: [{ id, price: { price, conf: "1000", expo: -8, publish_time: publish }, metadata: { slot: 99 } }],
});

describe("the price ledger's sources", () => {
  test("the sponsored account from the captured fixtures, as the SDK reads it; others refused by name", async () => {
    for (const name of ["pyth-sol-usd-mainnet", "pyth-sol-usd-devnet"]) {
      const row = await chainOn(name).latest();
      const f = fixture(name);
      const sdk = readPriceUpdate(f.owner, f.data, SOL_USD_FEED_HEX);
      expect(row).toMatchObject({
        price: sdk.price,
        exponent: sdk.exponent,
        publishTime: sdk.publishTime,
        source: "chain",
      });
    }
    await expect(chainOn("pyth-sol-usd-devnet-legacy").latest()).rejects.toMatchObject({
      errorName: "ReaderWrongOwner",
    });
    await expect(chainOn("pyth-btc-usd-mainnet").latest()).rejects.toMatchObject({ errorName: "PriceWrongFeed" });
  });

  test("Hermes: the key in the header, the feed checked; a refusal never quotes the key", async () => {
    const seen: { url?: string; auth?: string | null } = {};
    const row = await hermes(200, parsed(`0x${SOL_USD_FEED_HEX}`, "15000000000"), seen).latest();
    expect(row).toMatchObject({
      price: 15_000_000_000n,
      exponent: -8,
      publishTime: 1_800_000_000n,
      source: "hermes",
      postedSlot: 99n,
    });
    expect(seen.url).toBe(`https://hermes.test/v2/updates/price/latest?ids[]=${SOL_USD_FEED_HEX}&parsed=true`);
    expect(seen.auth).toBe(`Bearer ${KEY}`);
    for (const source of [
      hermes(401, {}),
      hermes(200, parsed("ab".repeat(32), "1")),
      hermes(200, parsed(SOL_USD_FEED_HEX, "-5")),
      hermes(200, { x: 1 }),
    ]) {
      const error = (await source.latest().catch((e: Error) => e)) as Error;
      expect(error.name).toBe("PriceRefused");
      expect(error.message).not.toContain(KEY);
    }
    expect(await hermes(404, {}).at!(1_800_000_000n)).toBeNull();
  });

  test("the recorder: one row per publish time with its source; a failure named, nothing stored; stale at 120 s", async () => {
    const prices = openDomain(":memory:", PRICES);
    let now = 5;
    const recorder = createPriceRecorder(prices, chainOn("pyth-sol-usd-mainnet"), () => now);
    expect(await recorder.record()).toEqual({ written: true, error: null, stale: false });
    now += 120;
    expect(await recorder.record()).toEqual({ written: false, error: null, stale: false });
    now += 1;
    expect(await recorder.record()).toEqual({ written: false, error: null, stale: true });
    expect(recorder.state()).toMatchObject({
      source: "chain",
      lastWrittenAt: 5,
      written: 1,
      lastError: null,
      stale: true,
    });
    const failing = createPriceRecorder(prices, chainOn("pyth-btc-usd-mainnet"));
    expect((await failing.record()).error).toBe("PriceWrongFeed");
    expect((prices.db.query("SELECT count(*) AS n FROM sol_usd").get() as { n: number }).n).toBe(1);
  });

  test("a person's price for a gap: bounded, by an operator id, never over a recorded one or in the future", () => {
    const prices = openDomain(":memory:", PRICES);
    const T = 1_800_000_000;
    const row = { price: 15_000_000_000n, conf: 1n, exponent: -8, postedSlot: 1n, source: "chain" as const };
    storePrice(prices, { ...row, publishTime: BigInt(T) }, 0);
    const manual = {
      price: 15_500_000_000n,
      exponent: -8,
      source: "an exchange's close",
      note: "gap",
      addedBy: "role:cto",
    };
    const add = (o: Partial<typeof manual & { publishTime: number; addedAt: number }>) =>
      addManualPrice(prices, { ...manual, publishTime: T + 600, addedAt: T + 7_200, ...o });
    add({});
    const refusals: [Partial<typeof manual & { publishTime: number; addedAt: number }>, string][] = [
      [{}, "already added"],
      [{ publishTime: T }, "the recorder holds a price"],
      [{ publishTime: T + 60, exponent: -6 }, "exponent is -8"],
      [{ publishTime: T + 60, addedBy: "Ronaldo" }, "operator id"],
      [{ publishTime: T + 60, addedBy: "key:0OIl" }, "operator id"],
      [{ publishTime: T + 60, price: 17_500_000_000n }, "more than 15%"],
      [{ publishTime: T + 60, price: 12_000_000_000n }, "more than 15%"],
      [{ publishTime: T + 30_000, addedAt: T + 40_000 }, "no recorded price within 6 h"],
      [{ publishTime: T + 9_000 }, "in the past"],
      [{ publishTime: T + 60, note: " " }, "needs its source"],
    ];
    for (const [o, reason] of refusals) expect(() => add(o)).toThrow(reason);
    add({ publishTime: T + 60, addedBy: "key:7kTaUu" });
  });

  test("the settings: a missing secret refused by its name, never its value; loopback only", () => {
    expect(() => loadLedgerConfig({ LEDGER_DATA_DIR: "/d" })).toThrow("LEDGER_PRICE_RPC_URL is not set");
    expect(() => loadLedgerConfig({ LEDGER_DATA_DIR: "/d", LEDGER_PRICE_SOURCE: "hermes" })).toThrow(
      "LEDGER_HERMES_API_KEY is not set",
    );
    const read = (path: string) => (path === "/run/key" ? `${KEY}\n` : "https://rpc.test/?api-key=secret");
    const c = loadLedgerConfig(
      { LEDGER_DATA_DIR: "/d", LEDGER_PRICE_SOURCE: "hermes", LEDGER_HERMES_API_KEY_FILE: "/run/key" },
      read,
    );
    expect([c.hermesApiKey, c.port, c.pricePollMs, c.host]).toEqual([KEY, 4203, 15_000, "127.0.0.1"]);
    expect(() =>
      loadLedgerConfig({ LEDGER_DATA_DIR: "/d", LEDGER_HOST: "0.0.0.0", LEDGER_PRICE_SOURCE: "off" }),
    ).toThrow("loopback");
    const bad = (() => {
      try {
        loadLedgerConfig({ LEDGER_DATA_DIR: "/d", LEDGER_PRICE_RPC_URL: "not a url?api-key=secret" });
      } catch (e) {
        return (e as Error).message;
      }
    })();
    expect(bad).toBe("LEDGER_PRICE_RPC_URL is not a URL");
    expect(() => loadLedgerConfig({ LEDGER_DATA_DIR: "/d", LEDGER_PRICE_RPC_URL: "http://rpc.test/" })).toThrow(
      "LEDGER_PRICE_RPC_URL must use https",
    );
    expect(() =>
      loadLedgerConfig({ LEDGER_DATA_DIR: "/d", LEDGER_CLUSTER: "testnet", LEDGER_PRICE_SOURCE: "off" }),
    ).toThrow("LEDGER_CLUSTER must be devnet, mainnet or local");
  });
});
