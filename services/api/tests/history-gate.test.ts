/**
 * Purpose: the history gate (history-gate.ts, the RPC credit cut of 2026-11-18) with the real history reader over a
 *          scripted RPC and a fake clock, one turn of the loop per snapshot (15 s): the first refresh, then no listing
 *          while nothing moves, until five minutes; a moved mark keeps the gate open long enough for the transaction
 *          the snapshot saw at `confirmed` to be listed once `finalized`; a transaction that moves no campaign and no
 *          config is listed within five minutes; a failed listing is tried again at the next turn; the loop's beat
 *          wakes on a snapshot, or after its longest wait.
 * Version: 0.1.0
 * Sprint:  RPC credit cut, 2026-11-18
 */
import { describe, expect, test } from "bun:test";
import { getBase58Decoder } from "@solana/kit";
import type { SolanaRpc } from "@brot/sdk/read";

import { createHistory } from "../src/history";
import { createHistoryGate, createTicks, EVERY_MS, HOLD_MS } from "../src/history-gate";

const TURN_MS = 15_000;
const SIG = (name: string) => getBase58Decoder().decode(new Uint8Array(64).fill(name.charCodeAt(0)));
const NAME = new Map("abcdef".split("").map((n) => [SIG(n), n]));

/** A program's finalized signatures (newest first) and its transactions, which carry no event; reads are recorded. */
function world() {
  const finalized: string[] = [];
  const reads: string[] = [];
  const counts = { listings: 0, failNext: false };
  const send = <T>(work: () => T) => ({ send: async () => work() });
  const rpc = {
    getSignaturesForAddress: (_: string, o: { limit: number; before?: string; until?: string }) =>
      send(() => {
        counts.listings++;
        if (counts.failNext) throw ((counts.failNext = false), new Error("node down"));
        let list = finalized.map(SIG);
        if (o.until) list = list.slice(0, Math.max(0, list.indexOf(o.until)));
        const from = o.before ? list.indexOf(o.before) + 1 : 0;
        return list.slice(from, from + o.limit).map((signature) => ({ signature, err: null, slot: 1n }));
      }),
    getTransaction: (sig: string) =>
      send(() => {
        reads.push(NAME.get(sig) ?? "?");
        return {
          ...{ slot: 1n, blockTime: null, meta: { err: null, innerInstructions: [] } },
          transaction: { signatures: [sig], message: { accountKeys: [], instructions: [] } },
        };
      }),
  };
  const clock = { ms: 0 };
  const snapshot = { mark: "config|c1:1" };
  const history = createHistory(rpc as unknown as SolanaRpc);
  const gate = createHistoryGate({ mark: () => snapshot.mark, now: () => clock.ms });
  /** One turn of the history loop, right after a snapshot: whether it read the chain. */
  const turn = async () => {
    clock.ms += TURN_MS;
    if (!gate.due(history)) return false;
    await history.refresh().catch(() => undefined);
    gate.ran();
    return true;
  };
  return { finalized, reads, counts, clock, snapshot, history, turn };
}

describe("the history reads the chain only when it may find something", () => {
  test("the first refresh, then nothing while nothing moves, until five minutes", async () => {
    const w = world();
    w.finalized.push("a");
    expect(await w.turn()).toBe(true);
    expect(w.reads).toEqual(["a"]);
    const ran: boolean[] = [];
    for (let t = TURN_MS; t <= EVERY_MS; t += TURN_MS) ran.push(await w.turn());
    expect(ran.slice(0, -1).every((r) => !r)).toBe(true);
    expect(ran.at(-1)).toBe(true); // the five-minute net
    expect(w.counts.listings).toBe(3); // the first refresh pages to an empty page (2), the net one
  });

  test("a moved mark holds the gate open until the transaction is finalized, then closes it", async () => {
    const w = world();
    w.finalized.push("a");
    await w.turn();
    w.snapshot.mark = "config|c1:2"; // the snapshot saw an entry at confirmed; not finalized yet
    expect(await w.turn()).toBe(true);
    expect(w.reads).toEqual(["a"]);
    w.finalized.unshift("b"); // finalized before the next snapshot
    expect(await w.turn()).toBe(true);
    expect(w.reads).toEqual(["a", "b"]);
    const after: boolean[] = [];
    for (let t = 2 * TURN_MS; t < HOLD_MS; t += TURN_MS) after.push(await w.turn());
    expect(after.every((r) => r)).toBe(true); // still held: a slow finalization is covered
    expect(await w.turn()).toBe(false);
  });

  test("a transaction that moves no campaign and no config is listed within five minutes", async () => {
    const w = world();
    w.finalized.push("a");
    await w.turn();
    w.finalized.unshift("c"); // a voucher load: the mark does not move
    const landedAt = w.clock.ms;
    while (!w.reads.includes("c")) await w.turn();
    expect(w.clock.ms - landedAt).toBeLessThanOrEqual(EVERY_MS + TURN_MS);
  });

  test("a failed listing leaves the history incomplete and is tried again at the next turn", async () => {
    const w = world();
    w.finalized.push("a");
    await w.turn();
    w.clock.ms += EVERY_MS;
    w.counts.failNext = true;
    expect(await w.turn()).toBe(true);
    expect(w.history.complete()).toBe(false);
    expect(await w.turn()).toBe(true);
    expect(w.history.complete()).toBe(true);
    expect(await w.turn()).toBe(false);
  });
});

describe("the loop's beat", () => {
  test("next() wakes on the next snapshot, or after its longest wait", async () => {
    const ticks = createTicks();
    const woken = ticks.next(60_000);
    ticks.fire();
    await woken;
    const started = Date.now();
    await ticks.next(20);
    expect(Date.now() - started).toBeGreaterThanOrEqual(15);
  });
});
