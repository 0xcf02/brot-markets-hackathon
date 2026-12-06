/**
 * Purpose: the indexer skips an event its cluster does not know (QUESTION-FORMATS-SPEC 1.0.2 sections 9 and 18, item
 *          10; Sprint 46, lane qs): an unknown discriminator is skipped and never stored, the alert fires once in its
 *          window, and the next known event is ingested; the campaign's `seq` gap it leaves is listed once, then only
 *          on a back-off (15 s, doubling), never once per refresh; a mainnet indexer reads the expansion's events ahead (Sprint 57, A4); a known
 *          event whose enum value no variant names writes nothing of its signature and freezes its campaign, while the
 *          refresh goes on (the fix round; tests/undecodable.test.ts). No cluster.
 * Version: 0.2.0 (the fix round: the gap's back-off; the undecodable parked, not thrown)
 * Sprint:  46 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { getBase58Encoder } from "@solana/kit";
import { EVENTS } from "@brot/sdk/read";

import { aheadDetail, aheadKey, unknownDetail, unknownKey } from "../../keeper/src/unknown-events";
import { createAlerter } from "../src/alerts";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { ADDR, entry, noLive, opened, SIG, SOL, txOf, type Script } from "./fake-chain";
import { counted, rawEvent, rawTx } from "./raw-events";

const C = ADDR(2);
const A = ADDR(4);
const UNKNOWN = rawEvent(250, [7, 7, 7]);

function setup(script: Script, o: { cluster?: "devnet" | "mainnet"; now?: () => number } = {}) {
  const { rpc, listings } = counted(script);
  const store = openStore(":memory:");
  const lines: string[] = [];
  const alerter = createAlerter({ now: o.now ?? (() => 0), emit: (line) => lines.push(line) });
  const cluster = o.cluster ?? "devnet";
  const ingest = createIngest(rpc, store, {
    ...{ readLive: noLive, pageSize: 1_000, cluster, now: o.now },
    onUnknown: (u) => void alerter.alert("unknown_event", unknownKey(u), unknownDetail(u, cluster)),
    onAhead: (a) => void alerter.alert("event_ahead_of_build", aheadKey(a), aheadDetail(a, cluster)),
  });
  const names = () =>
    (store.db.query("SELECT signature, name FROM events ORDER BY slot").all() as { name: string }[]).map((r) => r.name);
  return { store, ingest, lines, listings, names };
}

describe("an event the indexer's cluster does not know", () => {
  test("is skipped and never stored; the alert fires once; the next known event is ingested", async () => {
    const script: Script = {
      txs: [
        txOf("a", 10, [opened(C)]),
        rawTx("b", 11, [UNKNOWN], [C]),
        txOf("c", 12, [entry(C, 2n, A, 0, SOL, [SOL, 0n])]),
      ],
    };
    const { store, ingest, lines, names } = setup(script);
    const first = await ingest.refresh();
    expect([first.processed, first.unknown, first.readError]).toEqual([3, 1, null]);
    expect(names()).toEqual(["CampaignOpened", "EntryAdded"]);
    expect(store.db.query("SELECT baker, seq FROM entries").all()).toEqual([{ baker: A, seq: 2 }]);
    expect(store.db.query("SELECT state FROM signatures WHERE signature = ?").get(SIG("b"))).toEqual({ state: "done" });
    script.txs.push(rawTx("d", 13, [UNKNOWN]));
    expect((await ingest.refresh()).unknown).toBe(1);
    expect(lines.length).toBe(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ kind: "unknown_event", discriminator: 250, signature: SIG("b") });
  });

  test("the gap it leaves unexplained is listed once, then on a back-off of 15 s doubling, touched or not", async () => {
    let clock = 0;
    const script: Script = {
      txs: [
        txOf("a", 10, [opened(C)]),
        rawTx("b", 11, [UNKNOWN], [C]),
        txOf("c", 12, [entry(C, 2n, A, 0, SOL, [SOL, 0n])]),
      ],
    };
    const { ingest, listings } = setup(script, { now: () => clock });
    // One listing of the campaign's signatures is its pages, to the first empty one.
    const calls = () => listings.get(C) ?? 0;
    expect((await ingest.refresh()).gaps).toEqual([C]);
    const one = calls();
    expect(one).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) expect((await ingest.refresh()).gaps).toEqual([C]);
    script.txs.push(txOf("e", 14, [entry(C, 3n, A, 0, SOL, [2n * SOL, 0n])]));
    await ingest.refresh();
    expect(calls()).toBe(one);
    for (const [at, lists] of [
      [15_000, 2],
      [44_999, 2],
      [45_000, 3],
      [105_000, 4],
    ] as const) {
      clock = at;
      await ingest.refresh();
      expect(calls()).toBe(lists * one);
    }
  });

  test("a mainnet indexer reads an upgraded program's event (64 `PotCancelled`) ahead, as a devnet one does (Sprint 57, A4)", async () => {
    const pot = rawEvent(64, new Array(EVENTS.find((e) => e.discriminator === 64)!.decoder.fixedSize).fill(0));
    const script: Script = { txs: [txOf("a", 10, [opened(C)]), rawTx("b", 11, [pot])] };
    const devnet = setup(script);
    const mainnet = setup(script, { cluster: "mainnet" });
    expect((await devnet.ingest.refresh()).unknown).toBe(0);
    expect((await mainnet.ingest.refresh()).unknown).toBe(0);
    expect(mainnet.names()).toEqual(devnet.names());
    expect(mainnet.names()).toEqual(["CampaignOpened", "PotCancelled"]);
    // The early sign (red team M1): one notice for the event the mainnet build lacks, the event stored; none on devnet.
    expect(devnet.lines).toEqual([]);
    expect(mainnet.lines.length).toBe(1);
    expect(JSON.parse(mainnet.lines[0]!)).toMatchObject({
      ...{
        kind: "event_ahead_of_build",
        key: "ahead:64",
        cluster: "mainnet",
        discriminator: 64,
        event_name: "PotCancelled",
      },
    });
  });

  test("the ahead-of-build notice is one per discriminator across signatures, and the event of each is stored", async () => {
    const size = EVENTS.find((e) => e.discriminator === 64)!.decoder.fixedSize;
    const pot = () => rawEvent(64, new Array(size).fill(0));
    const script: Script = { txs: [txOf("a", 10, [opened(C)]), rawTx("b", 11, [pot()]), rawTx("d", 13, [pot()])] };
    const { ingest, lines, names } = setup(script, { cluster: "mainnet" });
    expect((await ingest.refresh()).unknown).toBe(0);
    expect(names()).toEqual(["CampaignOpened", "PotCancelled", "PotCancelled"]);
    expect(lines.length).toBe(1);
  });

  test("a known event with an enum value no variant names writes nothing and never stops the refresh", async () => {
    const ix = txOf("a", 10, [opened(C)]).meta!.innerInstructions![0]!.instructions[0] as { data: string };
    const good = new Uint8Array(getBase58Encoder().encode(ix.data));
    good[2 + 32 + 8 + 8 + 32 + 1] = 77; // `kind`, after the campaign, `seq`, `id`, the creator and `origin`
    const bad = rawEvent(good[1]!, [...good.slice(2)]);
    const { ingest, names } = setup({ txs: [rawTx("a", 10, [bad], [C]), txOf("b", 11, [opened(ADDR(3))])] });
    for (let i = 0; i < 2; i++) expect((await ingest.refresh()).frozen).toEqual([C]);
    expect(names()).toEqual(["CampaignOpened"]);
  });
});
