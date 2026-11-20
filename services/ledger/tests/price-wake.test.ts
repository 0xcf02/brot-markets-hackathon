/**
 * Purpose: the price ledger's account wake (src/prices/wake.ts):
 *          - the config derives the WebSocket twin of the chain source's RPC, which LEDGER_PRICE_WS=off turns off, and a
 *            120 s safety net;
 *          - while a subscription is live, a notification wakes the recorder early and the timer is the safety net;
 *          - with no subscription, or one that failed, the recorder polls at its old cadence.
 *          Fake subscriptions only; no network.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the one devnet key on Helius's Free plan, 2026-11-18)
 */
import { describe, expect, test } from "bun:test";

import { loadLedgerConfig } from "../src/config";
import { startPriceWake } from "../src/prices/wake";

const quiet = () => undefined;

/** A subscription that yields one notification after `afterMs`, then stays open until aborted. */
const oneNote = (afterMs: number) => async (signal: AbortSignal) => ({
  async *[Symbol.asyncIterator]() {
    await Bun.sleep(afterMs);
    yield { context: { slot: 1n }, value: null };
    await new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true }));
  },
});

describe("the price ledger's account wake", () => {
  test("the config derives the WebSocket twin of the chain RPC, off on request, with a 120 s safety net", () => {
    const base = { LEDGER_DATA_DIR: "/d", LEDGER_PRICE_RPC_URL: "https://rpc.test/?api-key=k" };
    const c = loadLedgerConfig(base);
    expect([c.priceWsUrl, c.priceSafetyMs, c.pricePollMs]).toEqual(["wss://rpc.test/?api-key=k", 120_000, 15_000]);
    expect(loadLedgerConfig({ ...base, LEDGER_PRICE_WS: "off" }).priceWsUrl).toBeNull();
    expect(loadLedgerConfig({ ...base, LEDGER_PRICE_SAFETY_MS: "300000" }).priceSafetyMs).toBe(300_000);
    expect(loadLedgerConfig({ LEDGER_DATA_DIR: "/d", LEDGER_PRICE_SOURCE: "off" }).priceWsUrl).toBeNull();
  });

  test("with no subscription the recorder keeps its poll", async () => {
    const wake = startPriceWake({ subscribe: null, signal: new AbortController().signal, log: quiet });
    const started = Date.now();
    expect(await wake.wait(40, 60_000)).toBe("timer");
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(wake.live()).toBe(false);
  });

  test("a live subscription wakes the recorder on a change, and the poll gives way to the safety net", async () => {
    const stop = new AbortController();
    const events: string[] = [];
    const wake = startPriceWake({
      subscribe: oneNote(20),
      signal: stop.signal,
      log: (f) => events.push(String(f.event)),
    });
    await Bun.sleep(5);
    expect(wake.live()).toBe(true);
    expect(events).toEqual(["price-ws-subscribed"]);
    // Live: the 40 ms poll is replaced by the 60 s safety net, and the change wakes it (the waker's 1 s floor).
    expect(await wake.wait(40, 60_000)).toBe("logs");
    stop.abort();
  });

  test("a failed subscription falls back to the poll", async () => {
    const stop = new AbortController();
    const events: string[] = [];
    const wake = startPriceWake({
      subscribe: async () => {
        throw new Error("socket refused");
      },
      signal: stop.signal,
      log: (f) => events.push(String(f.event)),
      minBackoffMs: 60_000,
    });
    await Bun.sleep(5);
    expect(wake.live()).toBe(false);
    expect(events).toContain("price-ws-error");
    expect(await wake.wait(40, 60_000)).toBe("timer");
    stop.abort();
  });
});
