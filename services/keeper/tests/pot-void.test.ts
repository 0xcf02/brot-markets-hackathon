/**
 * Purpose: a voided pot the indexer serves (Sprint 50 pass 2, lane qs, lane qp's review facts: `PotFinalized` can precede
 *          every `PotTallied` of a voided pot, and `PotTallied` on a settling `Refund` carries zeros), through the binary in
 *          LiteSVM: question 76's pot whose baseline nobody recorded in epoch E is resolved void (a missed window); its
 *          snapshot is taken first, by anyone, before one join is tallied; the keeper then tallies, refunds every entry and
 *          closes the pot; the indexer's route says `closed`, `Refund`, complete, with every tally zero, no weight, and every
 *          wallet's money back to the unit (its row's net zero), whatever the order of the events.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the second pass)
 */
import { describe, expect, test } from "bun:test";

import { readPot } from "../../../tests/brot/questions-pot-kit";
import { gone, potFinalizeIx, total } from "../../../tests/brot/questions-pot-settle-kit";
import { expectOk, send, setTime } from "../../../tests/brot/setup";
import { handle } from "../../indexer/src/api/routes";
import { openStore } from "../../indexer/src/db/store";
import { gapIn } from "../../indexer/src/gaps";
import { createIngest } from "../../indexer/src/ingest";
import { noLive } from "../../indexer/tests/fake-chain";
import { crossEpoch, EPOCH_SECS, openedClock } from "./kit/pot-ranges";

const get = async (store: ReturnType<typeof openStore>, path: string) =>
  (await handle(store, new Request(`http://127.0.0.1:4201${path}`), { corsOrigin: "*" }).json()) as Record<string, any>;

describe("a voided pot, whatever the order of its events", () => {
  test("the snapshot before every tally, the tallies zero: the route is complete, a Refund, every unit back", async () => {
    const l = await openedClock(false);
    const { w, at, k, s0 } = l;
    crossEpoch(w, 2n, s0 + 2n * EPOCH_SECS); // epoch E + 1 with no baseline: a missed window
    expect((await k.cycle()).report.resolved).toBe(1);
    expect(readPot(w, at.pot)).toMatchObject({ void_reason: 1 });
    setTime(w.client, (readPot(w, at.pot).review_ends_at as bigint) + 1n);
    expectOk(await send(w, [await potFinalizeIx(at)]));
    expect(readPot(w, at.pot).joins_tallied).toBe(0);
    for (let run = 0; run < 8 && !gone(w, at.pot); run++) await k.cycle();
    for (const account of l.accounts) expect(gone(w, account)).toBe(true);
    expect(await total(w, l.wallets, l.accounts, false)).toEqual(l.before);
    expect(k.alerts.filter((a) => a.startsWith("pot_step_spent"))).toEqual([]);

    const store = openStore(":memory:");
    const ingest = createIngest(k.chain.rpc, store, { readLive: noLive, cluster: "devnet" });
    for (let i = 0; i < 6; i++) {
      const report = await ingest.refresh();
      if (report.listed === 0 && !report.waiting) break;
    }
    const order = store.db
      .query("SELECT name, seq FROM events WHERE name IN ('PotFinalized', 'PotTallied') ORDER BY seq")
      .all() as { name: string; seq: number }[];
    expect(order[0]!.name).toBe("PotFinalized"); // the snapshot comes first, as the program allowed it
    expect(order.length).toBeGreaterThan(1); // and the tallies came after it
    expect(gapIn(store, at.pot)).toBe(false);
    const pot = await get(store, `/api/v1/pots/${at.pot}`);
    expect(pot).toMatchObject({ phase: "closed", complete: true, settle_mode: "Refund", winners: [] });
    expect(pot.answer_books.map((b: { late: string; weighted: string }) => [b.late, b.weighted])).toEqual(
      pot.answer_books.map(() => ["0", "0"]),
    );
    for (const person of l.people) {
      const row = (await get(store, `/api/v1/wallets/${person.address}/pot-entries`)).items[0];
      expect([row.settled, row.net]).toEqual([true, "0"]);
      expect(row.received).toBe(row.put_in);
    }
  }, 180_000);
});
