/**
 * Purpose: the pots in the metrics (QUESTION-FORMATS-SPEC 1.0.5 sections 7.6 and 7.9, rule 6; Sprint 50, lane qs, the fix
 *          round [ORCH 2026-11-25, C]): a paid pot enters the KPIs and the team's metrics as one additive `pots` block
 *          (openings, volume, how it ended, fees collected, wallets), every existing figure unchanged; a house
 *          demonstration, and a house pot the indexer cannot tell is not one, leaves every figure but Brot's own books,
 *          which keep its fees; a file with no pot answers as it always did. NOT COUNTED YET, and said so here: the
 *          partner report, the team panel's pending fees and the ledger's counted volume and seeders' rebate (see
 *          src/pot-metrics.ts for what each needs). No cluster. Fails at 295de9d2, where no pot was counted.
 * Version: 0.2.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";

import { computeAdminMetrics } from "../src/admin/routes";
import { computeKpis } from "../src/kpis";
import { partnerFigures } from "../src/partner-report";
import { indexed } from "./cake-born";
import * as P from "./pot-chain";
import { CAKE, life } from "./pot-life";

const NOW = 1_900_000_000;
const empty = () => indexed([]);
const withoutPots = <T extends object>(m: T) => ({ ...m, pots: undefined, as_of_slot: 0, chain_time: 0 });

describe("a paid pot is in the metrics", () => {
  test("the KPIs and the team's metrics carry its block, and every existing figure is an empty file's", async () => {
    const [withPot, without] = [await indexed(life("closed", false)), await empty()];
    const kpis = computeKpis(withPot, [], NOW);
    expect(withoutPots(kpis)).toEqual(withoutPots(computeKpis(without, [], NOW)));
    // The question 63 life: A 2 SOL, B 1 + 0.5 SOL, a fee of 0.1 SOL and no opening fee kept.
    expect(kpis.pots).toMatchObject({
      openings: { total: 1, by_house: 0, by_others: 1 },
      volume: "3500000000",
      volume_usdc: "0",
      ended: { split: 1, one_sided: 0, nobody_right: 0, refunded: 0 },
      fees: { collected: "100000000", collected_usdc: "0" },
      wallets: 2,
      books: { fees_collected: "100000000", demonstrations: 0 },
    });
    expect(kpis.pots!.openings.paid_by_month).toHaveLength(1);
    const admin = computeAdminMetrics(withPot, NOW);
    expect(admin.pots).toEqual(kpis.pots);
    expect(computeAdminMetrics(without, NOW).pots).toBeUndefined();
    expect(computeKpis(without, [], NOW).pots).toBeUndefined();
  });
});

describe("a house demonstration, and a maybe, leave every figure but Brot's books", () => {
  const maybe = () => {
    const txs = life("closed");
    txs[0] = P.opening(P.askF4, CAKE, { house: true, kept: false }); // its opening is not kept: cannot tell
    return txs;
  };
  for (const [name, txs] of [
    ["a house demonstration", () => life("closed", true)],
    ["a house pot the indexer cannot tell", maybe],
  ] as const) {
    test(`${name}: the block counts none of it, the books keep its fee`, async () => {
      const store = await indexed(txs());
      const pots = computeKpis(store, [], NOW).pots!;
      expect(pots).toMatchObject({
        openings: { total: 0, by_house: 0, by_others: 0 },
        volume: "0",
        fees: { collected: "0" },
        wallets: 0,
        books: { fees_collected: "100000000", demonstrations: 1 },
      });
      expect(computeAdminMetrics(store, NOW).pots).toEqual(pots);
    });
  }
});

describe("not counted yet", () => {
  test("the partner report and the ledger's counted volume do not see a pot yet", async () => {
    const store = await indexed(life("closed", false));
    expect(partnerFigures(store, [])).toEqual(partnerFigures(await empty(), []));
    // The ledger's counted volume reads `entries`, which a pot never writes: not counted yet.
    expect(store.db.query("SELECT count(*) AS n FROM entries").get()).toEqual({ n: 0 });
    expect(store.db.query("SELECT count(*) AS n FROM settlements").get()).toEqual({ n: 0 });
    expect(store.db.query("SELECT count(*) AS n FROM pots").get()).toEqual({ n: 1 });
  });
});
