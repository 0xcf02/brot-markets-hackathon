/**
 * Purpose: a partner's pots in the partner report (Sprint 51, lane qs; QUESTION-FORMATS-SPEC 1.0.5 section 7.9 rule 6): the
 *          pots a partner names are counted with their answers in the question's own order, their entries and distinct wallets,
 *          and the volume per currency; a house demonstration and a pot the indexer cannot tell is not one are not found and
 *          in no figure; a partner with no pot adds nothing; an older file with no pots' tables finds none; and no wallet
 *          leaves it. No cluster.
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { describe, expect, test } from "bun:test";

import { partnerPotFigures } from "../src/partner-pots";
import { indexed } from "./cake-born";
import * as P from "./pot-chain";
import { CAKE, life } from "./pot-life";

describe("a partner's pots", () => {
  test("counted by the question's own order of answers, entries and wallets; the volume is SOL", async () => {
    const store = await indexed(life());
    const { figures, totals } = partnerPotFigures(store, [
      { partner: "acme", pots: [{ pot: P.POT, opening: 1 }] },
      { partner: "none" },
    ]);
    expect(figures).toEqual([
      {
        ...{ partner: "acme", pot: P.POT, opening: 1, found: true, phase: "closed", settleMode: "Split" },
        ...{ voidReason: null, currency: "Sol", pools: ["1000000000", "2000000000", "0", "500000000"] },
        ...{ entries: 4, wallets: 2 },
      },
    ]);
    expect(totals).toEqual([
      { ...{ partner: "acme", pots: 1, found: 1, entries: 4, wallets: 2 }, volume: "3500000000", volume_usdc: "0" },
    ]);
    expect(JSON.stringify(figures)).not.toContain(P.BAKER_A);
  });

  test("a demonstration, a pot that cannot be told and a pot nobody opened are not found and in no figure", async () => {
    const demo = await indexed(life("closed", true));
    const maybe = life();
    maybe[0] = P.opening(P.askF4, CAKE, { house: true, kept: false });
    for (const store of [demo, await indexed(maybe)]) {
      const { figures, totals } = partnerPotFigures(store, [
        {
          partner: "acme",
          pots: [
            { pot: P.POT, opening: 1 },
            { pot: "Nope", opening: 1 },
          ],
        },
      ]);
      expect(figures.map((f) => [f.found, f.entries, f.wallets, f.pools.length])).toEqual([
        [false, 0, 0, 0],
        [false, 0, 0, 0],
      ]);
      expect(totals[0]).toMatchObject({ pots: 2, found: 0, entries: 0, wallets: 0, volume: "0", volume_usdc: "0" });
    }
  });

  test("a partner whose pots is null, absent or empty counts nothing and never throws (the SDK schema allows all three)", async () => {
    const store = await indexed(life());
    const { figures, totals } = partnerPotFigures(store, [
      { partner: "a", pots: null },
      { partner: "b" },
      { partner: "c", pots: [] },
    ]);
    expect([figures.length, totals.length]).toEqual([0, 0]);
  });

  test("an older file with no pots' tables finds none", async () => {
    const store = await indexed(life());
    store.db.run("DROP TABLE pots");
    store.db.run("DROP TABLE pot_entries");
    const { figures } = partnerPotFigures(store, [{ partner: "acme", pots: [{ pot: P.POT, opening: 1 }] }]);
    expect(figures.map((f) => f.found)).toEqual([false]);
  });
});
