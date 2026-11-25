/**
 * Purpose: a pot, a house demonstration included, leaves every metric (QUESTION-FORMATS-SPEC 1.0.5 sections 7.6 and 7.9,
 *          rule 6; Sprint 50, lane qs): the KPIs, the partner report and the team's metrics read the campaigns, entries
 *          and settlements the ingest projects, and a pot is projected into none of them, so a file holding a pot
 *          answers every one as a file that never did; its entries, its Turbo and its fee are in no total and no volume,
 *          and the ledger's counted volume reads the `entries` table, which a pot never writes. Brot's own books keep
 *          the demonstration (the pot's pools and settlements are on its route). No cluster.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";

import { computeAdminMetrics } from "../src/admin/routes";
import { computeKpis } from "../src/kpis";
import { partnerFigures } from "../src/partner-report";
import { indexed } from "./cake-born";
import { life } from "./pot-life";

const NOW = 1_900_000_000;
const empty = () => indexed([]);

describe("a pot is in no metric", () => {
  for (const [name, house] of [
    ["a paid pot", false],
    ["a house demonstration", true],
  ] as const) {
    test(`${name}: the KPIs, the team's metrics and the partner report equal an empty file's`, async () => {
      const [withPot, without] = [await indexed(life("closed", house)), await empty()];
      // Every figure; only the file's freshness (its newest slot and time) moves with any event.
      const figures = (k: object) => ({ ...k, as_of_slot: 0, chain_time: 0 });
      expect(figures(computeKpis(withPot, [], NOW))).toEqual(figures(computeKpis(without, [], NOW)));
      const pick = (m: ReturnType<typeof computeAdminMetrics>) => ({
        volume: m.volume,
        wallets: m.wallets,
        series: m.series,
      });
      expect(pick(computeAdminMetrics(withPot, NOW))).toEqual(pick(computeAdminMetrics(without, NOW)));
      expect(partnerFigures(withPot, [])).toEqual(partnerFigures(without, []));
      // And the ledger's counted volume: the `entries` table, which a pot never writes.
      expect(withPot.db.query("SELECT count(*) AS n FROM entries").get()).toEqual({ n: 0 });
      expect(withPot.db.query("SELECT count(*) AS n FROM settlements").get()).toEqual({ n: 0 });
      expect(withPot.db.query("SELECT count(*) AS n FROM pots").get()).toEqual({ n: 1 });
    });
  }
});
