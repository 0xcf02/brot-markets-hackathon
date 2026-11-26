/**
 * Purpose: the pots' backfill never stops the indexer's start (Sprint 51 delta round, lane qs; red team D13): a pot whose projection
 *          throws is rolled back alone, skipped and handed to the caller to alert; the other pots are done; the marker is NOT
 *          written, so the next start tries again, and once every pot projects the marker is written and the next start
 *          does nothing. The fix's absence fails the first test with the throw. No cluster.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the delta round)
 */
import { describe, expect, test } from "bun:test";

import { dump } from "../src/db/store";
import { backfillPots } from "../src/pot-backfill";
import { indexed } from "./cake-born";
import { life } from "./pot-life";

const marked = (store: Awaited<ReturnType<typeof indexed>>) =>
  store.db.query("SELECT 1 FROM meta WHERE key = 'pots_backfill_2'").get() !== null;

describe("the pots' backfill at the indexer's start", () => {
  test("a pot that will not project is skipped with its error, its rows untouched, and the marker waits", async () => {
    const store = await indexed(life());
    store.db.run("DELETE FROM meta WHERE key = 'pots_backfill_2'");
    const before = dump(store).pots;
    const skipped: unknown[][] = [];
    const broken = (s: typeof store) => {
      s.db.run("UPDATE pots SET review_ends_at = 12345"); // half a projection, then the throw
      throw new Error("a stored event no longer projects");
    };
    expect(
      backfillPots(store, "devnet", (pot, error) => void skipped.push([pot, (error as Error).message]), broken),
    ).toBe(1);
    expect(skipped.length).toBe(1);
    expect(skipped[0]![1]).toBe("a stored event no longer projects");
    expect(dump(store).pots).toEqual(before); // the savepoint undid the half projection
    expect(marked(store)).toBe(false);
  });

  test("the next start tries it again and, once every pot projects, writes the marker and does nothing after", async () => {
    const store = await indexed(life());
    store.db.run("DELETE FROM meta WHERE key = 'pots_backfill_2'");
    expect(
      backfillPots(
        store,
        "devnet",
        () => {},
        () => {
          throw new Error("x");
        },
      ),
    ).toBe(1);
    expect(backfillPots(store)).toBe(1); // projects for real
    expect(marked(store)).toBe(true);
    expect(backfillPots(store)).toBe(0);
  });
});
