/**
 * Purpose: the Cake's events and Sprint 46's unknown-event rules in the indexer (QUESTION-FORMATS-SPEC 1.0.3 sections
 *          9, 15 and 18; Sprint 47, lane qs), with no cluster: the devnet build stores all four and counts none unknown;
 *          the mainnet build, which has none of them, skips each, alerts, and records it with its campaign, the `owner`
 *          after the Cake (none for `CakeReleased`), and no `seq`; a Cake's `seq` never fills nor opens a hole in its
 *          campaign's, on either build; an undecodable Cake event freezes its owner campaign, not the Cake, and every
 *          other campaign goes on.
 * Version: 0.1.0
 * Sprint:  47 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { getBase58Encoder } from "@solana/kit";
import type { RpcTransaction } from "@brot/sdk/read";

import type { UnknownEvent } from "../../keeper/src/unknown-events";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import * as K from "./cake-chain";
import { ADDR, entry, noLive, opened, scripted, SOL, txOf } from "./fake-chain";
import { rawEvent, rawTx } from "./raw-events";

const [C, CAKE, C2, A] = [ADDR(2), ADDR(5), ADDR(3), ADDR(6)];

/** The Cake's four events on campaign C, one transaction each, after the opening. */
const CAKE_LIFE: RpcTransaction[] = [
  K.txWith("a", 10, [K.cakeCreated(CAKE, C), K.openedCake(C, CAKE)], [CAKE, C]),
  K.txWith("b", 11, [K.cakeRecorded(CAKE, C, 1n, 0, [{ i: 0, value: 1n, time: K.OPENS }])], [CAKE, C]),
  K.txWith("c", 12, [K.cakeResolved(CAKE, C, 2n, 1)], [CAKE, C]),
  K.txWith("d", 13, [K.cakeReleased(CAKE)], [CAKE]),
];

async function ingest(txs: RpcTransaction[], cluster: "devnet" | "mainnet" = "devnet") {
  const store = openStore(":memory:");
  const seen: UnknownEvent[] = [];
  const report = await createIngest(scripted({ txs }).rpc, store, {
    ...{ readLive: noLive, cluster },
    onUnknown: (u) => void seen.push(u),
  }).refresh();
  return { store, report, seen };
}

const skipped = (store: ReturnType<typeof openStore>) =>
  store.db.query("SELECT discriminator, why, campaign, seq FROM skipped_events ORDER BY slot").all();

describe("the Cake's events by build", () => {
  test("the devnet build stores all four and counts none unknown", async () => {
    const { store, report } = await ingest(CAKE_LIFE);
    expect([report.unknown, report.gaps, skipped(store)]).toEqual([0, [], []]);
    const names = store.db.query("SELECT name FROM events WHERE subject = ? ORDER BY slot").all(CAKE);
    const expected = ["CakeCreated", "CakeRecorded", "CakeResolved", "CakeReleased"];
    expect(names.map((r) => (r as { name: string }).name)).toEqual(expected);
  });

  test("the mainnet build skips each, alerts, and records it with its owner and no seq", async () => {
    const { store, report, seen } = await ingest(CAKE_LIFE, "mainnet");
    expect([report.unknown, report.gaps]).toEqual([4, []]);
    expect(seen.map((u) => [u.discriminator, u.why])).toEqual([45, 50, 51, 46].map((d) => [d, "not-on-cluster"]));
    expect(skipped(store)).toEqual([
      { discriminator: 45, why: "not-on-cluster", campaign: C, seq: null },
      { discriminator: 50, why: "not-on-cluster", campaign: C, seq: null },
      { discriminator: 51, why: "not-on-cluster", campaign: C, seq: null },
      { discriminator: 46, why: "not-on-cluster", campaign: "", seq: null },
    ]);
    expect(store.db.query("SELECT count(*) AS n FROM events WHERE name LIKE 'Cake%'").get()).toEqual({ n: 0 });
  });
});

describe("a Cake's seq and its campaign's", () => {
  test("never fills a hole of the campaign's, stored (devnet) or skipped (mainnet)", async () => {
    const txs = [
      txOf("a", 10, [opened(C)]),
      K.txWith("b", 11, [K.cakeRecorded(CAKE, C, 1n, 0, [{ i: 0, value: 1n, time: K.OPENS }])], [CAKE, C]),
      txOf("c", 12, [entry(C, 2n, A, 0, SOL, [SOL, 0n])]),
    ];
    // The Cake's own hole (no CakeCreated stored) is a gap of its own on devnet (the fix round, coordinator L7).
    expect((await ingest(txs, "devnet")).report.gaps).toEqual([C, CAKE].sort());
    expect((await ingest(txs, "mainnet")).report.gaps).toEqual([C]);
  });

  test("never opens one either: Cake seqs past the campaign's leave it complete", async () => {
    const txs = [
      K.txWith("a", 10, [K.cakeCreated(CAKE, C), K.openedCake(C, CAKE)], [CAKE, C]),
      K.txWith("b", 11, [K.cakeRecorded(CAKE, C, 1n, 0, [{ i: 0, value: 1n, time: K.OPENS }])], [CAKE, C]),
      K.txWith("c", 12, [K.cakeRecorded(CAKE, C, 2n, 1, [{ i: 0, value: 2n, time: K.DEADLINE }])], [CAKE, C]),
    ];
    const { store, report } = await ingest(txs);
    expect([report.gaps, store.db.query("SELECT last_seq FROM campaigns").get()]).toEqual([[], { last_seq: 0 }]);
  });
});

describe("an undecodable Cake event", () => {
  test("freezes its owner campaign, never the Cake, and every other campaign goes on", async () => {
    const ix = K.txWith("x", 1, [K.cakeResolved(CAKE, C, 2n, 1)], []).meta!.innerInstructions![0]!.instructions[0];
    const bytes = new Uint8Array(getBase58Encoder().encode((ix as { data: string }).data));
    bytes[2 + 32 + 32 + 8] = 9; // `state`, after the Cake, its owner and its `seq`: no `CakeState` is 9
    const txs = [
      CAKE_LIFE[0]!,
      txOf("b", 11, [opened(C2, { id: 8n })]),
      rawTx("c", 12, [rawEvent(bytes[1]!, [...bytes.slice(2)])], [CAKE, C]),
      txOf("d", 13, [entry(C2, 1n, A, 0, SOL, [SOL, 0n])]),
    ];
    const { store, report, seen } = await ingest(txs);
    expect([report.frozen, report.gaps]).toEqual([[C], [C]]);
    expect(seen.map((u) => [u.discriminator, u.why, u.campaign, u.seq])).toEqual([[51, "undecodable", C, null]]);
    expect(store.db.query("SELECT campaign, seq FROM entries").all()).toEqual([{ campaign: C2, seq: 1 }]);
  });
});
