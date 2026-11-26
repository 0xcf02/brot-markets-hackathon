/**
 * Purpose: Brot's fee on a pot, between the snapshot and its collection (Sprint 51, lane qs, carried from Sprint 50's open
 *          items: "the team panel's pending fees do not show a pot's fee"; QUESTION-FORMATS-SPEC 1.0.5 section 7.6, Brot's own
 *          books keep the demonstrations): on the fake chain of question 63's life, a `Split` pot finalized and not collected
 *          has its fee, its opening fee and (a house pot) its whole share pending, exact because the SDK's snapshot run on the
 *          books equals the event's; a snapshot that does not (a fee the books cannot give) is "unknown", never a figure; a
 *          `OneSided` pot is known once every entry is settled; nothing is pending before the snapshot, after the collection or
 *          after the close. `books.pending` of the pots' block sums them, demonstrations included, SOL and USDC apart. No cluster.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { PotSettleMode } from "@brot/sdk/read";

import { potMetrics } from "../src/pot-metrics";
import { get, indexed } from "./cake-born";
import * as P from "./pot-chain";
import { CAKE, life, T } from "./pot-life";

const pendingOf = async (txs: ReturnType<typeof life>) => {
  const store = await indexed(txs);
  const row = store.db.query("SELECT pending_fee FROM pots").get() as { pending_fee: string | null };
  return { pending: row.pending_fee, store };
};
const FINALIZED = 9; // the opening, four joins, two records, the resolution, the confirmation with the snapshot
const OPENING_FEE = P.SOL; // the fake opening's `openingFee`
const FEE = 100_000_000n; // the snapshot's fee, which the books give exactly: 10% of the losing side, capped at 5% of the winners'
const SHARE = 30_000_000n; // the creator's 1% of the entries (3 SOL), from the 4 SOL prize

/** The life of question 63 with a snapshot whose fee and share are what the books give (the fake chain's are rounder). */
const consistent = (mode = PotSettleMode.Split, house = false) => {
  const txs = life("closed", house, mode);
  txs[8] = P.landed("i", 18, [P.confirmed(8n), P.finalized(9n, mode, 0b10, { share: SHARE })], [P.POT, CAKE]);
  return txs;
};

describe("a pot's pending fee", () => {
  test("nothing before the snapshot, the fee and the opening fee once taken, nothing again once collected", async () => {
    expect((await pendingOf(life("resolved"))).pending).toBeNull();
    const taken = await pendingOf(consistent().slice(0, FINALIZED));
    // The creator's share (0.03 SOL) comes out of the 4 SOL prize, so the fee is Brot's whole.
    expect(taken.pending).toBe((FEE + OPENING_FEE).toString());
    expect((await pendingOf(consistent().slice(0, FINALIZED + 1))).pending).toBe((FEE + OPENING_FEE).toString()); // two entries paid
    expect((await pendingOf(consistent())).pending).toBeNull(); // collected and closed
    expect(potMetrics(taken.store)!.books.pending).toEqual({
      ...{ fees: (FEE + OPENING_FEE).toString(), fees_usdc: "0", pots: 1, unknown: 0 },
      demonstrations: { fees: "0", fees_usdc: "0", pots: 0 },
    });
  });

  test("a house pot's share is Brot's too, and Brot's books keep a demonstration", async () => {
    const house = consistent(PotSettleMode.Split, true).slice(0, FINALIZED);
    const { pending, store } = await pendingOf(house);
    expect(pending).toBe((FEE + OPENING_FEE + SHARE).toString());
    expect(potMetrics(store)!.books.pending.pots).toBe(1);
    // The demonstration's part is told apart, so a public figure can take it out (diff audit).
    expect(potMetrics(store)!.books.pending.demonstrations).toEqual({
      fees: (FEE + OPENING_FEE + SHARE).toString(),
      fees_usdc: "0",
      pots: 1,
    });
    expect(potMetrics(store)!.openings.total).toBe(0); // the demonstration is in no metric but the books
  });

  test("a snapshot the books cannot give is unknown, never a guess", async () => {
    const txs = consistent().slice(0, FINALIZED);
    txs[8] = P.landed(
      "i",
      18,
      [P.confirmed(8n), P.finalized(9n, PotSettleMode.Split, 0b10, { fee: 5n })],
      [P.POT, CAKE],
    );
    const { pending, store } = await pendingOf(txs);
    expect(pending).toBe("unknown");
    expect(potMetrics(store)!.books.pending).toMatchObject({ fees: "0", pots: 1, unknown: 1 });
  });

  test("a one-sided pot keeps its entries' one-sided fees and the opening fee, known once every entry is settled", async () => {
    const one = (to: number) => consistent(PotSettleMode.OneSided).slice(0, to);
    expect((await pendingOf(one(FINALIZED))).pending).toBe("unknown"); // nothing settled yet
    expect((await pendingOf(one(FINALIZED + 1))).pending).toBe("unknown"); // two of three entries settled
    const all = one(FINALIZED + 1);
    all.push(P.landed("Q", 30, [P.entrySettled(12n, T.B, 3, 0n, P.SOL / 2n)], [P.POT, CAKE]));
    expect((await pendingOf(all)).pending).toBe(OPENING_FEE.toString()); // the fake's settlements recorded no one-sided fee
  });

  test("an older file with no such column answers nothing pending, never a failure", async () => {
    const { store } = await pendingOf(consistent().slice(0, FINALIZED));
    store.db.run("ALTER TABLE pots DROP COLUMN pending_fee");
    expect(potMetrics(store)!.books.pending).toEqual({
      ...{ fees: "0", fees_usdc: "0", pots: 0, unknown: 0 },
      demonstrations: { fees: "0", fees_usdc: "0", pots: 0 },
    });
    expect(((await get(store, `/api/v1/pots/${P.POT}`)) as { pot: string }).pot).toBe(P.POT);
  });
});
