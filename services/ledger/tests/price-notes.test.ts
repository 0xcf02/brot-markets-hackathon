/**
 * Purpose: RPC round 3 in the price ledger (src/prices/wake.ts, recorder.ts, sources.ts), no cluster:
 *          - a notification's owner and bytes are kept and handed over once; one the recorder cannot read is dropped;
 *          - the recorder stores bytes in hand through the chain source's own checks with no read, one row per
 *            publish time; a refused note is named and the account read instead, the others still stored (the
 *            review); with nothing in hand, or a source that cannot read bytes, it reads.
 *          Captured fixtures and fake subscriptions; no network.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the one devnet key on Helius's Free plan, round 3, 2026-11-23)
 */
import { describe, expect, test } from "bun:test";
import { getBase64Decoder } from "@solana/kit";

import { PRICES } from "../src/domains";
import { createPriceRecorder } from "../src/prices/recorder";
import { chainSource, type PriceSource } from "../src/prices/sources";
import { startPriceWake } from "../src/prices/wake";
import { openDomain } from "../src/store";
import { fixture, PayerChain } from "./kit";

const noteOf = (f: { owner: string; data: Uint8Array }) => ({
  context: { slot: 3n },
  value: { owner: f.owner, data: [getBase64Decoder().decode(f.data), "base64"], lamports: 1n, executable: false },
});
const withTime = (f: { owner: string; data: Uint8Array }, publishTime: bigint) => {
  const data = new Uint8Array(f.data);
  new DataView(data.buffer).setBigInt64(93, publishTime, true); // PriceUpdateV2's publish_time offset
  return { owner: f.owner, data };
};

/** A chain source whose reads are counted. */
function counted() {
  const chain = new PayerChain();
  chain.priceAccount = fixture("pyth-sol-usd-devnet");
  const source = chainSource(chain.rpc());
  let reads = 0;
  const latest = source.latest.bind(source);
  return { source: { ...source, latest: () => (reads++, latest()) } as PriceSource, reads: () => reads };
}

describe("the price ledger's notifications", () => {
  test("a note's bytes are kept and handed over once; an unreadable one is dropped", async () => {
    const stop = new AbortController();
    const f = fixture("pyth-sol-usd-devnet");
    const wake = startPriceWake({
      subscribe: async (signal) => ({
        async *[Symbol.asyncIterator]() {
          for (const note of [noteOf(f), { value: null }, noteOf(f)]) {
            await Bun.sleep(2);
            yield note;
          }
          await new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true }));
        },
      }),
      signal: stop.signal,
      log: () => undefined,
    });
    await Bun.sleep(30);
    const taken = wake.take();
    expect(taken).toEqual([
      { owner: f.owner, data: f.data },
      { owner: f.owner, data: f.data },
    ]);
    expect(wake.take()).toEqual([]);
    stop.abort();
  });

  test("bytes in hand are stored with no read, once per publish time; a refusal is named; none in hand reads", async () => {
    const prices = openDomain(":memory:", PRICES);
    const c = counted();
    const recorder = createPriceRecorder(prices, c.source, () => 10);
    const f = fixture("pyth-sol-usd-devnet");
    const given = [withTime(f, 1_800_000_000n), withTime(f, 1_800_000_063n), withTime(f, 1_800_000_063n)];
    expect(await recorder.record(given)).toEqual({ written: true, error: null, stale: false });
    expect(await recorder.record([withTime(f, 1_800_000_063n)])).toMatchObject({ written: false, error: null });
    expect(c.reads()).toBe(0);
    expect(recorder.state()).toMatchObject({ written: 2, lastPublishTime: "1800000063" });
    // The review: a refused note is named and the account read instead; the good note beside it is still stored.
    const btc = fixture("pyth-btc-usd-mainnet");
    const mixed = await recorder.record([btc, withTime(f, 1_800_000_100n)]);
    expect(mixed).toMatchObject({ noteRefused: "PriceWrongFeed", error: null, written: true });
    expect(c.reads()).toBe(1);
    expect(await recorder.record()).not.toHaveProperty("noteRefused");
    expect(c.reads()).toBe(2);
    // A source that cannot read bytes (Hermes) reads, whatever is in hand.
    const hermesLike: PriceSource = { name: "hermes", latest: c.source.latest };
    await createPriceRecorder(prices, hermesLike, () => 10).record(given);
    expect(c.reads()).toBe(3);
    const times = prices.db.query("SELECT publish_time FROM sol_usd ORDER BY publish_time").all();
    expect(times).toContainEqual({ publish_time: 1_800_000_100 });
    expect(times).toHaveLength(4);
  });
});
