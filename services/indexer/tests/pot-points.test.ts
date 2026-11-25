/**
 * Purpose: the ranking point on a pot (QUESTION-FORMATS-SPEC 1.0.5 section 7.6, Q-17 [FD 2026-11-16]; Sprint 50, lane qs):
 *          one point per question, only when every one of the wallet's entries is on a winning answer, so a hedge never
 *          scores; a one-sided pot and a nobody-right pot score nothing and a void is no decision; a house pot earns
 *          none (its demonstration cannot be told from the events); the opener earns none on its own pot; a reused
 *          address counts each opening apart. Computed by the same function the read API's leaderboard calls, from the
 *          events alone, and summed into the indexer's `points` table. No cluster.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { PotSettleMode } from "@brot/sdk/read";

import { chainEvents, writePoints } from "../src/points";
import { potPointsRows, withPotPoints } from "../src/pot-points";
import { indexed } from "./cake-born";
import { noLive } from "./fake-chain";
import * as P from "./pot-chain";
import { CAKE, life, T } from "./pot-life";

const table = async (txs: ReturnType<typeof life>) => withPotPoints([], potPointsRows(chainEvents(await indexed(txs))));
const line = <T extends { wallet: string }>(rows: T[], wallet: string) => rows.find((r) => r.wallet === wallet);

describe("the ranking point on a pot", () => {
  test("a wallet entirely on the winning answer scores; a hedge on two losing answers does not", async () => {
    const rows = await table(life());
    expect(line(rows, T.A)).toEqual({ wallet: T.A, points: 1, entered: 1, decided: 1 });
    expect(line(rows, T.B)).toEqual({ wallet: T.B, points: 0, entered: 1, decided: 1 });
    // Highest points first, then by address.
    expect(rows.map((r) => r.wallet)).toEqual([T.A, T.B]);
  });

  test("an entry is counted before the result and decided only once the snapshot says so", async () => {
    const rows = await table(life("resolved"));
    expect(rows.map((r) => [r.points, r.entered, r.decided])).toEqual([
      [0, 1, 0],
      [0, 1, 0],
    ]);
  });

  test("a wallet on the winner and on a loser is a hedge: no point, though decided", async () => {
    const txs = life();
    txs.splice(5, 0, P.landed("0", 30, [P.joined(100n, T.A, 0, P.SOL / 4n)], [P.POT, CAKE]));
    expect(line(await table(txs), T.A)).toEqual({ wallet: T.A, points: 0, entered: 1, decided: 1 });
  });

  test("a one-sided pot and a nobody-right pot score nothing, and a void is no decision", async () => {
    for (const [mode, decided] of [
      [PotSettleMode.OneSided, 1],
      [PotSettleMode.NobodyRight, 1],
      [PotSettleMode.Refund, 0],
    ] as const) {
      const a = line(await table(life("closed", false, mode)), T.A);
      expect(a).toEqual({ wallet: T.A, points: 0, entered: 1, decided });
    }
  });

  test("a house pot earns none, and the opener earns none on its own pot", async () => {
    expect(await table(life("closed", true))).toEqual([]);
    const txs = life();
    txs.splice(5, 0, P.landed("0", 30, [P.joined(100n, P.OPENER, 1, P.SOL / 4n)], [P.POT, CAKE]));
    expect(line(await table(txs), P.OPENER)).toEqual({ wallet: P.OPENER, points: 0, entered: 1, decided: 1 });
  });

  test("a reused address counts each opening apart", async () => {
    const second = [
      P.opening(P.askF4, CAKE, { sig: "A", slot: 60 }),
      P.landed("B", 61, [P.joined(1n, T.A, 1, P.SOL)], [P.POT, CAKE]),
      P.landed("C", 62, [P.finalized(2n, PotSettleMode.Split, 0b10)], [P.POT, CAKE]),
    ];
    const rows = await table([...life(), ...second]);
    expect(line(rows, T.A)).toEqual({ wallet: T.A, points: 2, entered: 2, decided: 2 });
  });
});

describe("the points table", () => {
  test("the indexer's `points` table carries a pot's point", async () => {
    const store = await indexed(life());
    await writePoints(store, await noLive());
    const rows = store.db.query("SELECT wallet, points, entered, decided FROM points ORDER BY points DESC, wallet");
    expect(rows.all()).toEqual([
      { wallet: T.A, points: 1, entered: 1, decided: 1 },
      { wallet: T.B, points: 0, entered: 1, decided: 1 },
    ]);
  });

  test("the sums keep the SDK's order: points, then address", () => {
    const sdk = [{ wallet: "b", points: 2, entered: 3, decided: 3 }];
    const pots = [
      { wallet: "a", points: 1, entered: 1, decided: 1 },
      { wallet: "b", points: 1, entered: 1, decided: 1 },
    ];
    expect(withPotPoints(sdk, pots)).toEqual([
      { wallet: "b", points: 3, entered: 4, decided: 4 },
      { wallet: "a", points: 1, entered: 1, decided: 1 },
    ]);
    expect(withPotPoints(sdk, [])).toEqual(sdk);
  });
});
