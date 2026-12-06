/**
 * Purpose: the events the indexer skipped, recorded (Sprint 46's fix round, red team M4, diff audit L-1): a skipped
 *          event that names a campaign and a `seq` at the conventional place explains the hole it leaves, which is
 *          closed and never listed again; a hole nothing explains backs off to the ingest's bound; and at a start, the
 *          signatures whose skipped events the build now reads are read again (`releaseKnown`), storing them with no
 *          rebuild. No cluster.
 * Version: 0.1.0
 * Sprint:  46 (lane qs, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { getAddressEncoder, type Address } from "@solana/kit";
import { EVENTS } from "@brot/sdk/read";

import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { ADDR, entry, noLive, opened, SOL, txOf, type Script } from "./fake-chain";
import { counted, rawEvent, rawTx } from "./raw-events";

const [C, A] = [ADDR(2), ADDR(4)];

/** An event no list names, carrying `campaign` and `seq` where every campaign event of the program opens. */
function namedUnknown(campaign: string, seq: bigint) {
  const seqBytes = new Uint8Array(8);
  new DataView(seqBytes.buffer).setBigUint64(0, seq, true);
  return rawEvent(250, [...getAddressEncoder().encode(campaign as Address), ...seqBytes, 1, 2, 3]);
}

function setup(script: Script, o: { cluster?: "devnet" | "mainnet"; store?: ReturnType<typeof openStore> } = {}) {
  const { rpc, listings } = counted(script);
  const store = o.store ?? openStore(":memory:");
  const clock = { ms: 0 };
  const ingest = createIngest(rpc, store, {
    ...{ readLive: noLive, pageSize: 1_000, cluster: o.cluster ?? "devnet", now: () => clock.ms, gapMaxMs: 60_000 },
  });
  return { store, ingest, listings, clock };
}

describe("a skipped event recorded", () => {
  test("names its campaign and seq: the hole it leaves is explained, closed and never listed again", async () => {
    const script: Script = {
      txs: [
        txOf("a", 10, [opened(C)]),
        rawTx("b", 11, [namedUnknown(C, 1n)], [C]),
        txOf("c", 12, [entry(C, 2n, A, 0, SOL, [SOL, 0n])]),
      ],
    };
    const { store, ingest, listings, clock } = setup(script);
    expect((await ingest.refresh()).gaps).toEqual([]);
    clock.ms = 3_600_000;
    await ingest.refresh();
    expect(listings.get(C) ?? 0).toBe(0);
    expect(store.db.query("SELECT campaign, seq, why FROM skipped_events").all()).toEqual([
      { campaign: C, seq: 1, why: "not-decoded" },
    ]);
  });

  test("a hole nothing explains backs off to the ingest's bound, never below it", async () => {
    const script: Script = {
      txs: [txOf("a", 10, [opened(C)]), txOf("c", 12, [entry(C, 2n, A, 0, SOL, [SOL, 0n])])],
    };
    const { ingest, listings, clock } = setup(script);
    await ingest.refresh();
    const one = listings.get(C)!;
    // 15 s, 30 s, then the bound (60 s here) every time.
    for (const [at, lists] of [
      [15_000, 2],
      [45_000, 3],
      [104_999, 3],
      [105_000, 4],
      [165_000, 5],
    ] as const) {
      clock.ms = at;
      await ingest.refresh();
      expect(listings.get(C)).toBe(lists * one);
    }
  });

  test("a release that reads the event stores it at its next start, with no rebuild (the file an older mainnet release left)", async () => {
    const size = EVENTS.find((e) => e.discriminator === 64)!.decoder.fixedSize;
    const pot = rawEvent(64, new Array(size).fill(0));
    const script: Script = { txs: [txOf("a", 10, [opened(C)]), rawTx("b", 11, [pot])] };
    const store = openStore(":memory:");
    // Before Sprint 57 a mainnet indexer skipped 64 as `not-on-cluster`: its file held that row, the signature done and no event.
    // Read once as this release reads it, then put back as the older one left it.
    await setup(script, { cluster: "mainnet", store }).ingest.refresh();
    const signature = script.txs[1]!.transaction.signatures[0]!;
    store.db.run("DELETE FROM events WHERE name = 'PotCancelled'");
    store.db.run(
      `INSERT INTO skipped_events (signature, ix_index, inner_index, slot, ord, discriminator, length, why, campaign, seq)
       VALUES (?, 0, 0, 11, 0, 64, ?, 'not-on-cluster', '', NULL)`,
      [signature, size + 2],
    );
    const names = () =>
      (store.db.query("SELECT name FROM events ORDER BY slot").all() as { name: string }[]).map((r) => r.name);
    expect(names()).toEqual(["CampaignOpened"]);
    // The same file, started by this release (a mainnet one, which now reads 64): the row is forgotten, the event stored.
    const r = await setup(script, { cluster: "mainnet", store }).ingest.refresh();
    expect([r.unknown, names()]).toEqual([0, ["CampaignOpened", "PotCancelled"]]);
    expect(store.db.query("SELECT count(*) AS n FROM skipped_events").get()).toEqual({ n: 0 });
  });
});
