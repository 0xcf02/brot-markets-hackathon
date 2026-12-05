/**
 * Purpose: the indexer's ingest of a pot's events (QUESTION-FORMATS-SPEC 1.0.5 sections 9, 15 and 18, item 10; Sprint 50,
 *          lane qs): an unknown event is skipped, alerted and never halts the ingest or fails a page, and a hole it
 *          explains is closed; an undecodable pot event freezes its pot and no other; a mainnet indexer reads every pot
 *          event ahead (Sprint 57, A4); an address a closed pot leaves is opened again and each opening is served with its own flags; a
 *          cancelled pot and one the 30-day backstop settled are told; a file of an older schema gains the pot's tables
 *          without a rebuild. No cluster.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { getAddressEncoder, getBase58Decoder, getBase58Encoder } from "@solana/kit";
import { PotSettleMode, VoidReason } from "@brot/sdk/read";

import { handle } from "../src/api/routes";
import { openStore } from "../src/db/store";
import { gapIn } from "../src/gaps";
import { createIngest } from "../src/ingest";
import { get, indexed } from "./cake-born";
import { noLive, opened, scripted, txOf, ADDR } from "./fake-chain";
import * as P from "./pot-chain";
import { CAKE, life } from "./pot-life";
import { rawEvent, rawTx } from "./raw-events";

const seqBytes = (n: number) => [...new Uint8Array(new BigUint64Array([BigInt(n)]).buffer)];
const potBytes = (at: string) => [...getAddressEncoder().encode(at as never)];

async function ingest(txs: Parameters<typeof scripted>[0]["txs"], cluster: "devnet" | "mainnet" = "devnet") {
  const store = openStore(":memory:");
  const run = createIngest(scripted({ txs }).rpc, store, { readLive: noLive, cluster });
  const report = await run.refresh();
  return { store, report };
}

describe("a pot's events in the ingest", () => {
  test("an unknown event is skipped and alerted, the pot still answers, and the hole it explains is closed", async () => {
    const txs = life("open");
    const unknown = rawEvent(250, [...potBytes(P.POT), ...seqBytes(3), 7]);
    txs[3] = rawTx("d", 13, [unknown], [P.POT]); // the join that was seq 3 is an event this build does not know
    const { store, report } = await ingest(txs);
    expect(report.unknown).toBe(1);
    expect(report.gaps).toEqual([]);
    expect(gapIn(store, P.POT)).toBe(false);
    const body = await get(store, `/api/v1/pots/${P.POT}`);
    expect(body.complete).toBe(true);
    expect(body.pools).toEqual(["1000000000", "1000000000", "0", "500000000"]);
  });

  test("an undecodable pot event freezes its pot and no other, and the refresh goes on", async () => {
    const other = txOf("y", 50, [opened(ADDR(7))]); // a campaign of another address
    const bad = P.landed("x", 20, [P.finalized(8n, PotSettleMode.Split, 0b10)], [P.POT]);
    const group = bad.meta!.innerInstructions![0]!.instructions[0] as { data: string };
    const bytes = new Uint8Array(getBase58Encoder().encode(group.data));
    bytes[2 + 32 + 8] = 77; // `settle_mode`: no variant of that value
    group.data = getBase58Decoder().decode(bytes);
    const txs = [...life("resolved").slice(0, 7), bad, other];
    const { store, report } = await ingest(txs);
    expect(report.frozen).toEqual([P.POT]);
    expect(gapIn(store, P.POT)).toBe(true);
    expect(store.db.query("SELECT count(*) AS n FROM campaigns WHERE address = ?").get(ADDR(7))).toEqual({ n: 1 });
    // The rows stop at the last good event: the pot is told as it stood before the bad event.
    expect((await get(store, `/api/v1/pots/${P.POT}`)).snapshot).toBeNull();
  });

  test("a mainnet indexer reads every pot event ahead of the program and stores what a devnet one does (Sprint 57, A4)", async () => {
    const [devnet, mainnet] = [await ingest(life()), await ingest(life(), "mainnet")];
    expect([mainnet.report.unknown, mainnet.report.gaps]).toEqual([devnet.report.unknown, devnet.report.gaps]);
    for (const q of ["SELECT count(*) AS n FROM pots", "SELECT count(*) AS n FROM events WHERE name LIKE 'Pot%'"]) {
      expect(mainnet.store.db.query(q).get()).toEqual(devnet.store.db.query(q).get());
    }
    expect((mainnet.store.db.query("SELECT count(*) AS n FROM pots").get() as { n: number }).n).toBeGreaterThan(0);
  });

  test("a file of an older schema gains the pot's tables at its first writable open, and reads empty before", async () => {
    const dir = (await import("node:fs")).mkdtempSync("/tmp/qs50-");
    const path = `${dir}/old.sqlite`;
    const first = openStore(path);
    for (const t of ["pots", "pot_entries", "pot_contents"]) first.db.run(`DROP TABLE ${t}`);
    first.close();
    // A reader of the older file answers an empty list and a 404, never a 500.
    const old = openStore(path, { readonly: true });
    const ask = (p: string) => handle(old, new Request(`http://x${p}`), { corsOrigin: "*" });
    expect((await ask("/api/v1/pots")).status).toBe(200);
    expect((await ask(`/api/v1/pots/${P.POT}`)).status).toBe(404);
    expect((await ask(`/api/v1/wallets/${P.BAKER_A}/pot-entries`)).status).toBe(200);
    old.close();
    const again = openStore(path);
    const names = again.db
      .query("SELECT name FROM sqlite_master WHERE name LIKE 'pot%' AND type = 'table' ORDER BY name")
      .all();
    expect(names).toEqual([{ name: "pot_contents" }, { name: "pot_entries" }, { name: "pots" }]);
    again.close();
  });
});

describe("a pot address opened again", () => {
  test("each opening is served with its own flags, and the latest by default", async () => {
    const first = life("closed", true); // opening 1: a house demonstration
    const second = [
      P.opening(P.askF4, CAKE, { sig: "A", slot: 60 }),
      P.landed("B", 61, [P.joined(1n, P.BAKER_A, 1, P.SOL)], [P.POT, CAKE]),
    ];
    const store = await indexed([...first, ...second]);
    const one = await get(store, `/api/v1/pots/${P.POT}?opening=1`);
    const two = await get(store, `/api/v1/pots/${P.POT}`);
    expect([one.opening, one.house_demo, one.phase]).toEqual([1, true, "closed"]);
    expect([two.opening, two.house_demo, two.phase, two.wallets]).toEqual([2, false, "open", 1]);
    expect(two.pools).toEqual(["0", "1000000000", "0", "0"]);
    const list = await get(store, "/api/v1/pots");
    expect(list.items.map((i: { opening: number }) => i.opening)).toEqual([1, 2]);
    // The closed one's events never leak into the open one's books.
    expect(one.pools).toEqual(["1000000000", "2000000000", "0", "500000000"]);
  });
});

describe("a pot that ended without a result", () => {
  test("a cancel before any entry says so, and its close shows the rents", async () => {
    const txs = [
      P.opening(P.askF4, CAKE),
      P.landed(
        "b",
        11,
        [
          {
            name: "PotCancelled",
            data: { pot: P.POT, seq: 1n, canceller: P.OPENER, origin: 0, creditBurned: false, valveReleased: true },
          },
        ],
        [P.POT],
      ),
      P.landed("c", 12, [P.closedPot(2n)], [P.POT]),
    ];
    const body = await get(await indexed(txs), `/api/v1/pots/${P.POT}`);
    expect(body).toMatchObject({ phase: "closed", cancelled: true, void_reason: "CreatorCancelled", winners: null });
    expect(body.settled.closed).toMatchObject({ pot_rent: "11581440", cake_rent: "15144960" });
  });

  test("the 30-day backstop settles it as a refund with no tally, and every entry gets its money back", async () => {
    const txs = [
      ...life("open"),
      P.landed(
        "f",
        40,
        [P.finalized(5n, PotSettleMode.Refund, 0, { voidReason: VoidReason.MissedWindow, backstop: true })],
        [P.POT],
      ),
      P.landed("y", 41, [P.entrySettled(6n, P.BAKER_A, 1, 2n * P.SOL, 2n * P.SOL)], [P.POT]),
    ];
    const body = await get(await indexed(txs), `/api/v1/pots/${P.POT}`);
    expect(body).toMatchObject({ phase: "settling", settle_mode: "Refund", void_reason: "MissedWindow", winners: [] });
    expect(body.snapshot).toMatchObject({ mode: "Refund", backstop: true });
    expect(body.settled).toMatchObject({ entries: 1, paid: "2000000000" });
  });
});
