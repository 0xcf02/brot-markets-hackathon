/**
 * Purpose: one undecodable event never stops the indexer (Sprint 46's fix round, red team H2; QUESTION-FORMATS-SPEC 1.0.2
 *          section 15): its signature is parked and nothing of it is written, only the campaigns it touches freeze (a
 *          later signature of one waits behind it), every other campaign keeps ingesting, the alert fires once, the
 *          signature is read again on a back-off (1 minute, doubling), and once it decodes the frozen campaign thaws and
 *          the signatures behind it are written in order; a restart keeps the campaign frozen from the file. No cluster.
 * Version: 0.1.0
 * Sprint:  46 (lane qs, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { getBase58Encoder } from "@solana/kit";

import type { UnknownEvent } from "../../keeper/src/unknown-events";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { PARK_FIRST_MS } from "../src/parking";
import { ADDR, entry, noLive, opened, SIG, SOL, txOf, type Script } from "./fake-chain";
import { counted, rawEvent, rawTx } from "./raw-events";

const [C, C2, A] = [ADDR(2), ADDR(3), ADDR(4)];

/** `entry`'s event data with its `side` byte set to 9, which no variant names (the payload's byte after the baker). */
function undecodableEntry(campaign: string, seq: bigint) {
  const ix = txOf("x", 1, [entry(campaign, seq, A, 0, SOL, [SOL, 0n])]).meta!.innerInstructions![0]!.instructions[0];
  const bytes = new Uint8Array(getBase58Encoder().encode((ix as { data: string }).data));
  bytes[2 + 32 + 8 + 32] = 9;
  return rawEvent(bytes[1]!, [...bytes.slice(2)]);
}

function setup(script: Script, store = openStore(":memory:"), clock = { ms: 0 }) {
  const { rpc, reads } = counted(script);
  const seen: UnknownEvent[] = [];
  const ingest = createIngest(rpc, store, {
    ...{ readLive: noLive, pageSize: 1_000, now: () => clock.ms },
    onUnknown: (u) => void seen.push(u),
  });
  const entries = (at: string) =>
    (store.db.query("SELECT seq FROM entries WHERE campaign = ? ORDER BY seq").all(at) as { seq: number }[]).map(
      (r) => r.seq,
    );
  const readsOf = (name: string) => reads.filter((s) => s === SIG(name)).length;
  return { store, ingest, seen, entries, readsOf, clock };
}

const chain = (): Script => ({
  txs: [
    txOf("a", 10, [opened(C)]),
    txOf("b", 11, [opened(C2)]),
    rawTx("c", 12, [undecodableEntry(C, 1n)], [C]),
    txOf("d", 13, [entry(C, 2n, A, 0, SOL, [2n * SOL, 0n])]),
    txOf("e", 14, [entry(C2, 1n, A, 0, SOL, [SOL, 0n])]),
  ],
});

describe("an undecodable event", () => {
  test("parks its signature, freezes only its campaign, alerts once; every other campaign goes on", async () => {
    const { ingest, seen, entries, store } = setup(chain());
    const r = await ingest.refresh();
    expect([r.parked, r.frozen, r.gaps]).toEqual([2, [C], [C]]);
    expect([entries(C), entries(C2)]).toEqual([[], [1]]);
    expect(store.db.query("SELECT state FROM signatures WHERE signature = ?").get(SIG("c"))).toEqual({
      state: "pending",
    });
    await ingest.refresh();
    expect(seen.map((u) => [u.why, u.campaign, u.seq])).toEqual([["undecodable", C, 1n]]);
  });

  test("is read again on a back-off, never on every refresh", async () => {
    const { ingest, readsOf, clock } = setup(chain());
    await ingest.refresh();
    for (let i = 0; i < 3; i++) await ingest.refresh();
    expect([readsOf("c"), readsOf("d")]).toEqual([1, 1]);
    clock.ms = PARK_FIRST_MS;
    await ingest.refresh();
    expect(readsOf("c")).toBe(2);
    clock.ms = PARK_FIRST_MS + PARK_FIRST_MS; // the next wait is two minutes
    await ingest.refresh();
    expect(readsOf("c")).toBe(2);
    clock.ms = PARK_FIRST_MS * 3;
    await ingest.refresh();
    expect(readsOf("c")).toBe(3);
  });

  test("once it decodes, the campaign thaws and the signatures behind it are written in order", async () => {
    const script = chain();
    const { ingest, entries, clock } = setup(script);
    await ingest.refresh();
    // A release that decodes the value: the same signature now reads as a valid join.
    script.txs[2] = txOf("c", 12, [entry(C, 1n, A, 0, SOL, [SOL, 0n])]);
    clock.ms = PARK_FIRST_MS;
    const r = await ingest.refresh();
    expect([entries(C), r.frozen, r.gaps, r.parked]).toEqual([[1, 2], [], [], 0]);
  });

  test("a restart keeps the campaign frozen from the file until the signature decodes", async () => {
    const store = openStore(":memory:");
    const script = chain();
    await setup(script, store).ingest.refresh();
    const again = setup(script, store);
    const r = await again.ingest.refresh();
    expect([r.frozen, r.gaps, again.entries(C)]).toEqual([[C], [C], []]);
    expect(again.seen.map((u) => u.why)).toEqual(["undecodable"]);
  });

  test("an undecodable event that names no account of its transaction freezes nothing", async () => {
    const script: Script = { txs: [txOf("a", 10, [opened(C)]), rawTx("c", 12, [undecodableEntry(C2, 1n)], [])] };
    const r = await setup(script).ingest.refresh();
    expect([r.parked, r.frozen]).toEqual([1, []]);
  });
});
