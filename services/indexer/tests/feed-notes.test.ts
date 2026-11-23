/**
 * Purpose: RPC round 3's evidence from notifications (services/indexer/src/feed-wake.ts, feeds.ts), no cluster:
 *          - a notification's bytes are kept per account and handed over once; a note the recorder cannot read is
 *            not kept, and its account is read instead;
 *          - after a notification wake, only an account unseen for the safety net (or never seen, or reopened after a
 *            failure or a routine renewal), or a live feed that did not notify with it (the review), is due a read;
 *            after a timer or with a subscription down, every account, as before;
 *          - the recorder stores what it is handed with the same decoder and the same once-per-publish-time rule as a
 *            read, ignores an account it does not watch, names a refusal, and reads only the accounts due.
 *          Captured devnet bytes and fake subscriptions; no network.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the one devnet key on Helius's Free plan, round 3, 2026-11-23)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getBase64Decoder } from "@solana/kit";
import { PYTH_RECEIVER_ID, SOL_USD_ACCOUNT, SOL_USD_FEED_HEX, type SolanaRpc } from "@brot/sdk/read";

import { openStore } from "../src/db/store";
import { accountOfNote, createFeedWake, type GivenAccount } from "../src/feed-wake";
import { createFeedRecorder } from "../src/feeds";
import { addCampaign, AT } from "./rows";

const FIXTURE = readFileSync(join(import.meta.dir, "../../../tests/fixtures/pyth-sol-usd-devnet.bin"));
const solBytes = (publishTime: bigint) => {
  const data = new Uint8Array(FIXTURE);
  new DataView(data.buffer).setBigInt64(93, publishTime, true); // PriceUpdateV2's publish_time offset
  return data;
};
const SOL = SOL_USD_ACCOUNT.toString();
/** A base64 account notification in Kit's shape. */
const noteOf = (owner: string, data: Uint8Array) => ({
  context: { slot: 7n },
  value: { owner, data: [getBase64Decoder().decode(data), "base64"], lamports: 1n, executable: false, space: 134n },
});

function countingRpc() {
  const calls: string[][] = [];
  const rpc = {
    getMultipleAccounts: (addresses: string[]) => ({
      send: async () => {
        calls.push([...addresses]);
        return {
          value: addresses.map(() => ({
            owner: PYTH_RECEIVER_ID,
            data: [getBase64Decoder().decode(solBytes(9n)), "base64"],
          })),
        };
      },
    }),
  };
  return { rpc: rpc as unknown as SolanaRpc, calls };
}

describe("the evidence from notifications", () => {
  test("a note's owner and bytes are read in Kit's shape; anything else is no account", () => {
    const data = solBytes(1_800_000_000n);
    expect(accountOfNote(noteOf(PYTH_RECEIVER_ID, data))).toEqual({ owner: PYTH_RECEIVER_ID, data });
    for (const bad of [
      null,
      {},
      { value: null },
      { value: { owner: 1, data: ["", "base64"] } },
      { value: { owner: "o", data: ["x", "base58"] } },
    ])
      expect(accountOfNote(bad)).toBeNull();
  });

  test("the recorder stores what it is handed with no read, once per publish time, and names a refusal", async () => {
    const store = openStore(":memory:");
    addCampaign(store, { address: AT(2), feed_id: SOL_USD_FEED_HEX });
    const { rpc, calls } = countingRpc();
    const recorder = createFeedRecorder(rpc, store, 1_000);
    const given = new Map<string, GivenAccount[]>([
      [
        SOL,
        [1_800_000_000n, 1_800_000_063n, 1_800_000_063n].map((t) => ({ owner: PYTH_RECEIVER_ID, data: solBytes(t) })),
      ],
      [AT(9), [{ owner: PYTH_RECEIVER_ID, data: solBytes(1n) }]], // not watched: ignored
    ]);
    expect(await recorder.record({ given, mustRead: () => [] })).toEqual({
      ...{ feeds: 1, written: 2, refused: [], accounts: [SOL], read: [] },
    });
    expect(calls).toEqual([]);
    const wrong = new Map([[SOL, [{ owner: AT(8), data: solBytes(1_800_000_100n) }]]]);
    expect((await recorder.record({ given: wrong, mustRead: () => [] })).refused).toEqual(["ReaderWrongOwner"]);
    // What is due is read, and only that.
    expect(await recorder.record({ mustRead: (at) => at })).toMatchObject({ read: [SOL], written: 1 });
    expect(calls).toEqual([[SOL]]);
    const times = store.db.query("SELECT publish_time FROM feed_history ORDER BY publish_time").all();
    expect(times).toEqual([{ publish_time: 9 }, { publish_time: 1_800_000_000 }, { publish_time: 1_800_000_063 }]);
    store.close();
  });

  /** Per account: a subscription that yields `notes` (one every 2 ms), then waits for its abort; null refuses. */
  function fakes(plan: Record<string, unknown[] | null>) {
    return (account: string) => async (signal: AbortSignal) => {
      const notes = plan[account];
      if (!notes) throw new Error("refused");
      return {
        async *[Symbol.asyncIterator]() {
          for (const note of notes) {
            await Bun.sleep(2);
            yield note;
          }
          await new Promise<void>((done) => signal.addEventListener("abort", () => done(), { once: true }));
        },
      };
    };
  }

  test("notes are handed over once; after a note wake only what is unseen is due, after a timer everything", async () => {
    let clock = 1_000_000;
    const good = noteOf(PYTH_RECEIVER_ID, solBytes(5n));
    const wake = createFeedWake({
      subscriberOf: fakes({ A: [good, good], B: [{ value: "not an account" }], C: [] }),
      log: () => undefined,
      now: () => clock,
      safetyMs: 120_000,
    });
    wake.watch(["A", "B", "C"]);
    await Bun.sleep(30);
    expect(wake.live()).toBe(true);
    const taken = wake.take();
    expect([...taken.keys()]).toEqual(["A"]);
    expect(taken.get("A")).toHaveLength(2);
    expect(wake.take().size).toBe(0);
    // A was seen in its notes; B's note was unreadable and C has said nothing since it opened: both due.
    expect(wake.mustRead(["A", "B", "C"], "logs")).toEqual(["B", "C"]);
    wake.read(["B", "C"]);
    expect(wake.mustRead(["A", "B", "C"], "logs")).toEqual([]);
    clock += 120_000;
    expect(wake.mustRead(["A", "B", "C"], "logs")).toEqual(["A", "B", "C"]);
    for (const woke of ["start", "timer"]) expect(wake.mustRead(["A", "C"], woke)).toEqual(["A", "C"]);
    wake.stop();
  });

  test("a note wake also reads a live feed that did not notify with it; a dead feed waits for the safety net", async () => {
    let clock = 1_800_000_000_000;
    const good = noteOf(PYTH_RECEIVER_ID, solBytes(5n));
    const wake = createFeedWake({
      subscriberOf: fakes({ A: [good], L: [], D: [] }),
      log: () => undefined,
      now: () => clock,
    });
    wake.watch(["A", "L", "D"]);
    await Bun.sleep(20);
    wake.take();
    wake.read(["L", "D"]);
    wake.published("A", 1_800_000_000);
    wake.published("L", 1_799_999_900); // written 100 s ago: live
    wake.published("D", 1_799_000_000); // written days ago: dead (the FARTCOIN feed)
    expect(wake.mustRead(["A", "L", "D"], "logs")).toEqual(["L"]);
    clock += 10_000; // A's note is now 10 s old too: both live feeds are read at this wake
    expect(wake.mustRead(["A", "L", "D"], "logs")).toEqual(["A", "L"]);
    wake.stop();
  });

  test("a quiet subscription's routine renewal marks its account for a read", async () => {
    const wake = createFeedWake({ subscriberOf: fakes({ R: [] }), log: () => undefined, quietMs: 15 });
    wake.watch(["R"]);
    await Bun.sleep(5);
    wake.read(["R"]);
    expect(wake.mustRead(["R"], "logs")).toEqual([]);
    await Bun.sleep(40);
    expect(wake.mustRead(["R"], "logs")).toEqual(["R"]);
    wake.stop();
  });

  test("with a subscription down every account is due, whatever woke the loop", async () => {
    const wake = createFeedWake({
      subscriberOf: fakes({ A: [], B: null }),
      log: () => undefined,
      minBackoffMs: 60_000,
    });
    wake.watch(["A", "B"]);
    await Bun.sleep(10);
    expect(wake.live()).toBe(false);
    wake.read(["A", "B"]);
    expect(wake.mustRead(["A", "B"], "logs")).toEqual(["A", "B"]);
    wake.stop();
  });
});
