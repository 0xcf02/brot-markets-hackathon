/**
 * Purpose: the pot lists carry the review's end (Sprint 51, lane qs, carried from Sprint 50's open items: lane `qw` needs it
 *          to show a lapsed review): `review_ends_at`, `resolved_at` plus the review window the pot copied at its opening
 *          (43,200 s on the fake chain), `null` before the result, on the pot's own route and on both lists, as decimal
 *          strings like every time; a pot opened again has its own; an older file whose pots table lacks the column
 *          answers `null`, never a 500, and a writable open adds the column last, so an upgraded file and a new one
 *          have the same columns. The same number as the chain's own `Pot.review_ends_at` is asserted on LiteSVM in the
 *          keeper's `pot-indexer.test.ts`. No cluster.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";

import { dump } from "../src/db/store";
import { backfillPots } from "../src/pot-backfill";
import { upgradePots } from "../src/pot-schema";
import { get, indexed } from "./cake-born";
import * as P from "./pot-chain";
import { CAKE, life } from "./pot-life";

const WINDOW = 43_200;

describe("a pot's review end", () => {
  test("null while open, resolved_at plus the window from the result, on the route and on both lists", async () => {
    const open = await indexed(life("open"));
    expect((await get(open, `/api/v1/pots/${P.POT}`)).review_ends_at).toBeNull();
    expect((await get(open, "/api/v1/pots?closed=false")).items[0].review_ends_at).toBeNull();

    const store = await indexed(life("resolved"));
    const body = await get(store, `/api/v1/pots/${P.POT}`);
    expect(body.phase).toBe("in_review");
    expect(body.review_ends_at).toBe(String(Number(body.result.resolved_at) + WINDOW));
    expect(body.resolved_at).toBe(body.result.resolved_at);
    const listed = (await get(store, "/api/v1/pots?closed=false")).items[0];
    expect([listed.review_ends_at, listed.resolved_at]).toEqual([body.review_ends_at, body.resolved_at]);

    // It stays the original window's end after the pot closes (a closed pot's list item says when its review ended).
    const closed = await indexed(life());
    const done = (await get(closed, "/api/v1/pots?closed=true")).items[0];
    expect(done.review_ends_at).toBe(String(Number(done.resolved_at) + WINDOW));
  });

  test("an upgraded file's pots are projected again once, so they equal a rebuilt file's (diff audit L1)", async () => {
    const store = await indexed(life());
    const pots = () => ({ pots: dump(store).pots, entries: dump(store).pot_entries });
    const rebuilt = pots();
    // What an upgrade leaves: the new columns NULL on a pot that gets no later event, and no marker yet.
    store.db.run("UPDATE pots SET review_ends_at = NULL, pending_fee = NULL, book_closes_at = NULL");
    store.db.run("DELETE FROM meta WHERE key = 'pots_backfill_2'");
    expect(pots()).not.toEqual(rebuilt);
    expect(backfillPots(store)).toBe(1);
    expect(pots()).toEqual(rebuilt);
    expect(backfillPots(store)).toBe(0); // once per file
    expect((await get(store, "/api/v1/pots?closed=true")).items[0].review_ends_at).not.toBeNull();
  });

  test("a pot opened again has its own review end", async () => {
    const second = [P.opening(P.askF4, CAKE, { sig: "A", slot: 60 })];
    const store = await indexed([...life(), ...second]);
    const one = await get(store, `/api/v1/pots/${P.POT}?opening=1`);
    const two = await get(store, `/api/v1/pots/${P.POT}?opening=2`);
    expect([typeof one.review_ends_at, two.review_ends_at]).toEqual(["string", null]);
  });

  test("an older file without the column answers null; a writable open adds the new columns last, in order", async () => {
    const store = await indexed(life("resolved"));
    const columns = () => (store.db.query("PRAGMA table_info(pots)").all() as { name: string }[]).map((c) => c.name);
    const fresh = columns();
    expect(fresh.slice(-3)).toEqual(["review_ends_at", "pending_fee", "book_closes_at"]);
    store.db.run("ALTER TABLE pots DROP COLUMN book_closes_at");
    store.db.run("ALTER TABLE pots DROP COLUMN pending_fee");
    store.db.run("ALTER TABLE pots DROP COLUMN review_ends_at"); // what a Sprint 50 file looks like
    const body = await get(store, `/api/v1/pots/${P.POT}`);
    expect(body.review_ends_at).toBeNull();
    expect((await get(store, "/api/v1/pots?closed=false")).items[0].review_ends_at).toBeNull();
    expect((await get(store, `/api/v1/wallets/${P.BAKER_A}/pot-entries`)).items.length).toBe(1);
    upgradePots(store.db);
    expect(columns()).toEqual(fresh);
    upgradePots(store.db); // idempotent
    expect(columns()).toEqual(fresh);
  });
});
