/**
 * Purpose: the leaderboard after the founders' decision D20 (2026-10-24/25; Sprint 34), with fake data and no cluster:
 *          every wallet with an entry listed, one with no correct call unranked at 0; seeder joins never counted (spec
 *          §5.6), a seeder wallet's plain entries counted as anyone's; a voucher join scoring as its baker's entry, unless
 *          it is a seeder's; the rule's words; and no amount, Crumbs or loss count in a row.
 *          Filter: `bun test services/api -t "leaderboard, D20"`.
 * Version: 0.1.0
 * Sprint:  34 (the site on v5)
 */
import { describe, expect, test } from "bun:test";
import { JOIN_FLAGS, Side } from "@brot/sdk/read";

import { ADDR, call, entry, EVENTS, history, voucherJoin, WALLET } from "./board-kit";

const rowsOf = async (events: Parameters<typeof history>[0]) =>
  (await call(history(events), "/api/v1/leaderboard")).body;

describe("leaderboard, D20", () => {
  test("a wallet with no correct call is listed at 0, unranked, after the ranked ones", async () => {
    const body = await rowsOf([...EVENTS, entry(ADDR(1), WALLET(4), Side.No, 6)]);
    expect(body.total).toBe(4);
    expect(body.rows.at(-1)).toEqual({ rank: null, wallet: WALLET(4), points: 0, entered: 1 });
  });

  test("seeder joins never count; a seeder wallet's plain entries count as anyone's", async () => {
    const seeder = JOIN_FLAGS.seeder;
    const body = await rowsOf([
      ...EVENTS,
      entry(ADDR(3), WALLET(5), Side.No, 6, seeder), // a seeder join only: not listed
      entry(ADDR(1), WALLET(6), Side.Yes, 7, seeder | JOIN_FLAGS.turbo), // would score, but a seeder's
      entry(ADDR(3), WALLET(6), Side.No, 8), // the same wallet's plain entry scores
    ]);
    const wallets = body.rows.map((r: any) => r.wallet);
    expect(wallets).not.toContain(WALLET(5));
    expect(body.rows.find((r: any) => r.wallet === WALLET(6))).toEqual({
      rank: 2,
      wallet: WALLET(6),
      points: 1,
      entered: 1,
    });
  });

  test("a voucher join scores as its baker's entry; a seeder's voucher join does not", async () => {
    const body = await rowsOf([
      ...EVENTS,
      voucherJoin(ADDR(1), WALLET(7), Side.Yes, 6),
      voucherJoin(ADDR(1), WALLET(5), Side.Yes, 7, JOIN_FLAGS.voucher | JOIN_FLAGS.seeder),
    ]);
    expect(body.rows.find((r: any) => r.wallet === WALLET(7))).toMatchObject({ points: 1, entered: 1, rank: 2 });
    expect(body.rows.map((r: any) => r.wallet)).not.toContain(WALLET(5));
  });

  test("the rule says correct calls and leaves seeders out; a row has no amount, Crumbs or loss count", async () => {
    const body = await rowsOf([...EVENTS, entry(ADDR(1), WALLET(4), Side.No, 6)]);
    expect(body.rule).toContain("correct call");
    expect(body.rule).toContain("seeder entries are left out");
    expect(body.rule).not.toMatch(/crumb|loss|lost|amount/i);
    for (const r of body.rows) expect(Object.keys(r).sort()).toEqual(["entered", "points", "rank", "wallet"]);
  });
});
