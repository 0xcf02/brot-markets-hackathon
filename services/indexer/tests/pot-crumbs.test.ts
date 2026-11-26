/**
 * Purpose: Crumbs on a pot's net loss (QUESTION-FORMATS-SPEC 1.0.5 section 7.6, Q-17 [FD 2026-11-16]; Sprint 50, lane qs):
 *          per wallet per question, summed over all its entries on every answer, what it put in minus what it received,
 *          at each join's USD rate; a wallet that made money earns none; a voucher-funded stake is not its money and
 *          earns none; a wallet whose entry is not settled yet, or whose join the program did not price, is held with the
 *          reason; a house demonstration, and a pot the indexer cannot tell is not one, earns none and leaves no row; a
 *          one-sided pot and a void give none. Nothing here is served by a route. No cluster.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { PotSettleMode } from "@brot/sdk/read";

import { indexed } from "./cake-born";
import * as P from "./pot-chain";
import { CAKE } from "./pot-life";

type Join = { baker: string; answer: number; amount: bigint; flags?: number; usd?: bigint };
type Paid = { baker: string; answer: number; paid: bigint; put: bigint };

/** A pot of question 63's shape: the joins, the snapshot in `mode`, then each settlement in `paid`. */
function pot(joins: Join[], mode: PotSettleMode, paid: Paid[], open: Parameters<typeof P.opening>[2] = {}) {
  const txs = [P.opening(P.askF4, CAKE, open)];
  let seq = 1n;
  // The fake chain names a signature by its name's first character: one letter a transaction.
  let letter = 98;
  const land = (slot: number, ...events: Parameters<typeof P.landed>[2]) =>
    txs.push(P.landed(String.fromCharCode(letter++), slot, events, [P.POT, CAKE]));
  joins.forEach((j, i) =>
    land(
      11 + i,
      P.joined(seq++, j.baker, j.answer, j.amount, {
        ...{ flags: j.flags ?? 0, index: i, ...(j.usd === undefined ? {} : { usdMicros: j.usd }) },
      }),
    ),
  );
  land(40, P.resolvedCake(CAKE, seq++, 0b10));
  land(41, P.finalized(seq++, mode, 0b10));
  for (const [i, p] of paid.entries()) land(42 + i, P.entrySettled(seq++, p.baker, p.answer, p.paid, p.put));
  return txs;
}

const rows = async (txs: ReturnType<typeof pot>) =>
  (await indexed(txs)).db
    .query(
      "SELECT baker, losing_side, losing_lamports, usd_micros, state, reason, excluded_lamports FROM crumbs_inputs",
    )
    .all() as Record<string, string | null>[];

const { A, B } = { A: P.BAKER_A, B: P.BAKER_B };
const SOL = P.SOL;

describe("Crumbs on a pot", () => {
  test("the losing wallet earns on its net loss at its joins' USD rate; the one that made money earns none", async () => {
    const out = await rows(
      pot(
        [
          { baker: A, answer: 1, amount: 2n * SOL },
          { baker: B, answer: 0, amount: SOL },
          { baker: B, answer: 3, amount: SOL / 2n },
        ],
        PotSettleMode.Split,
        [
          { baker: A, answer: 1, paid: 3_200_000_000n, put: 2n * SOL },
          { baker: B, answer: 0, paid: 0n, put: SOL },
          { baker: B, answer: 3, paid: 0n, put: SOL / 2n },
        ],
      ),
    );
    // B put in 1.5 SOL (US$0.15 at the fake rate of 100 micros per 1,000,000 lamports: 150,000 micros), received nothing.
    expect(out).toEqual([
      {
        ...{ baker: B, losing_side: "Net", losing_lamports: "1500000000", usd_micros: "150000", state: "counted" },
        ...{ reason: null, excluded_lamports: "0" },
      },
    ]);
  });

  test("on several answers one wallet is netted as one: what it won on one answer pays what it lost on the other", async () => {
    const out = await rows(
      pot(
        [
          { baker: A, answer: 1, amount: SOL },
          { baker: A, answer: 0, amount: SOL },
        ],
        PotSettleMode.Split,
        [
          { baker: A, answer: 1, paid: 1_400_000_000n, put: SOL },
          { baker: A, answer: 0, paid: 0n, put: SOL },
        ],
      ),
    );
    // Put in 2 SOL (US$200 micros 200,000), received 1.4 SOL: a net loss of 0.6 SOL and 3/10 of the USD.
    expect(out).toMatchObject([{ baker: A, losing_lamports: "600000000", usd_micros: "60000", state: "counted" }]);
  });

  test("a wallet that broke even or made money has no row, and a voucher-funded stake earns none", async () => {
    const even = await rows(
      pot([{ baker: A, answer: 1, amount: SOL }], PotSettleMode.Split, [{ baker: A, answer: 1, paid: SOL, put: SOL }]),
    );
    expect(even).toEqual([]);
    const voucher = await rows(
      pot(
        [
          { baker: A, answer: 0, amount: SOL, flags: 4 },
          { baker: A, answer: 3, amount: SOL / 2n },
        ],
        PotSettleMode.Split,
        [
          { baker: A, answer: 0, paid: 0n, put: SOL },
          { baker: A, answer: 3, paid: 0n, put: SOL / 2n },
        ],
      ),
    );
    expect(voucher).toMatchObject([{ baker: A, losing_lamports: "500000000", excluded_lamports: "1000000000" }]);
  });

  test("a wallet with an entry not settled yet is held, and a join the program did not price holds it too", async () => {
    const waiting = await rows(pot([{ baker: B, answer: 0, amount: SOL }], PotSettleMode.Split, []));
    expect(waiting).toMatchObject([
      { baker: B, state: "held", reason: expect.stringContaining("waiting for its settlement") },
    ]);
    const unpriced = await rows(
      pot([{ baker: B, answer: 0, amount: SOL, flags: 8 }], PotSettleMode.Split, [
        { baker: B, answer: 0, paid: 0n, put: SOL },
      ]),
    );
    expect(unpriced).toMatchObject([{ state: "held", reason: expect.stringContaining("did not value") }]);
  });

  test("a nobody-right pot's loss counts; a one-sided pot and a void give no row", async () => {
    const losing: Paid[] = [{ baker: B, answer: 0, paid: 890_000_000n, put: SOL }];
    const joins = [{ baker: B, answer: 0, amount: SOL }];
    expect(await rows(pot(joins, PotSettleMode.NobodyRight, losing))).toMatchObject([
      { baker: B, losing_lamports: "110000000", state: "counted" },
    ]);
    expect(await rows(pot(joins, PotSettleMode.OneSided, losing))).toEqual([]);
    expect(await rows(pot(joins, PotSettleMode.Refund, losing))).toEqual([]);
  });

  test("a house demonstration, and a house pot the indexer cannot tell about, earn none", async () => {
    const joins = [{ baker: B, answer: 0, amount: SOL }];
    const lost: Paid[] = [{ baker: B, answer: 0, paid: 0n, put: SOL }];
    expect(await rows(pot(joins, PotSettleMode.Split, lost, { house: true, operators: [P.SPONSOR as never] }))).toEqual(
      [],
    );
    expect(await rows(pot(joins, PotSettleMode.Split, lost, { house: true, kept: false }))).toEqual([]);
    expect(await rows(pot(joins, PotSettleMode.Split, lost, { house: true }))).toMatchObject([{ baker: B }]); // no operator key
  });
});
