/**
 * Purpose: the team's metrics (the admin panel) on a hand-built file (admin-file.ts), no cluster: the volume and its
 *          last 24 hours and 7 days, the reserve of the campaigns not yet closed (live and settling), Brot's fees split
 *          into pots and openings with what was swept, the creators' shares, the campaigns by kind, status, outcome and
 *          sides, the active wallets and both rankings, every answer valid for `AdminMetricsSchema`. And a baker who
 *          enters one campaign several times, on both sides, counted as one baker and as each of the entries.
 * Version: 0.1.1
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AdminMetricsSchema } from "@brot/sdk/schemas";

import { computeAdminMetrics } from "../src/admin/routes";
import { openStore } from "../src/db/store";
import { adminFile, NOW, SOL, sol, W } from "./admin-file";
import { addCampaign, addEntry, AT } from "./rows";

const { store, close } = adminFile();
afterAll(close);
const metrics = computeAdminMetrics(store, NOW);

describe("the team's metrics", () => {
  test("every answer is shaped as the SDK's schema", () => {
    expect(AdminMetricsSchema.parse(metrics)).toEqual(metrics);
    expect(metrics.judged_at).toBe(String(NOW));
  });

  test("volume, by side, in the last 24 hours and 7 days, and what the settlements paid back out", () => {
    expect(metrics.volume).toEqual({
      ...{ total: sol(12), yes: sol(9), no: sol(3), entries: "5" },
      ...{ last_24h: sol(3), last_7d: sol(9), paid_out: sol(6.78) },
    });
  });

  test("the reserve: what campaigns not yet closed still hold, live and settling", () => {
    expect(metrics.reserve).toEqual({ total: sol(13.95), live: sol(9), settling: sol(4.95), campaigns: "3" });
  });

  test("Brot's fees split into pots and openings, recent, what was swept, and the creators' shares", () => {
    expect(metrics.fees).toEqual({
      brot: {
        ...{ total: sol(1.27), from_pots: sol(0.77), from_openings: sol(0.5), swept: sol(0.2), campaigns: "2" },
        ...{ last_24h: sol(1.27), last_7d: sol(1.27) },
      },
      creators: { total: sol(0.08), payouts: "2", wallets: "2" },
    });
  });

  test("campaigns by team, kind, status, outcome and sides, and the top three by volume", () => {
    const c = metrics.campaigns;
    expect([c.total, c.by_team, c.by_others]).toEqual(["4", "2", "2"]);
    expect(c.by_kind).toEqual([
      { kind: "PriceTouch", campaigns: "2", volume: sol(3) },
      { kind: "DbcGraduated", campaigns: "1", volume: sol(5) },
      { kind: "SupplyAtMost", campaigns: "1", volume: sol(4) },
    ]);
    expect(c.by_status).toEqual([
      { status: "Open", campaigns: "2" },
      { status: "Settled", campaigns: "1" },
      { status: "Settling", campaigns: "1" },
    ]);
    expect(c.by_outcome).toEqual({ yes: "1", no: "1", void: "0", unresolved: "2" });
    expect(c.by_sides).toEqual({ two_sided: "2", one_sided: "1", empty: "1" });
    expect(c.entries_by_side).toEqual({ yes: "3", no: "2" });
    expect(c.top_by_volume.map((t) => [t.address, t.volume, t.entries, t.bakers, t.creator_is_team])).toEqual([
      [AT(4), sol(5), "1", "1", false],
      [AT(3), sol(4), "2", "2", false],
      [AT(2), sol(3), "2", "2", true],
    ]);
  });

  test("wallets: totals, DAU and WAU by entries and openings, and both rankings", () => {
    const w = metrics.wallets;
    expect([w.total, w.bakers, w.creators, w.creators_outside_team]).toEqual(["7", "4", "3", "2"]);
    expect([w.active_24h, w.active_7d]).toEqual(["2", "6"]);
    expect(w.retention_7d).toEqual({ base: "0", returned: "0" });
    expect(w.top_by_volume.map((r) => [r.wallet, r.volume, r.entries, r.campaigns])).toEqual([
      [W(4), sol(5), "1", "1"],
      [W(1), sol(4), "2", "2"],
      [W(2), sol(2), "1", "1"],
      [W(3), sol(1), "1", "1"],
    ]);
    expect(w.largest_entries.map((e) => [e.wallet, e.amount, e.side])).toEqual([
      [W(4), sol(5), "yes"],
      [W(1), sol(3), "yes"],
      [W(2), sol(2), "no"],
      [W(1), sol(1), "yes"],
      [W(3), sol(1), "no"],
    ]);
  });
});

describe("bakers are wallets, entries are joins", () => {
  test("a baker who enters one campaign three times, on both sides, is one baker with three entries", () => {
    const dir = mkdtempSync(join(tmpdir(), "brot-indexer-admin-"));
    const store = openStore(join(dir, "index.sqlite"));
    try {
      const c = addCampaign(store, { address: AT(6), id: "20" });
      addEntry(store, c, W(1), "Yes", SOL);
      addEntry(store, c, W(1), "Yes", 2n * SOL);
      addEntry(store, c, W(1), "No", SOL);
      addEntry(store, c, W(2), "No", SOL);
      const m = computeAdminMetrics(store, NOW);
      expect(m.campaigns.top_by_volume.map((t) => [t.volume, t.entries, t.bakers])).toEqual([[sol(5), "4", "2"]]);
      expect([m.volume.entries, m.wallets.bakers]).toEqual(["4", "2"]);
      expect(m.campaigns.entries_by_side).toEqual({ yes: "2", no: "2" });
      expect(m.wallets.top_by_volume.map((r) => [r.wallet, r.volume, r.entries, r.campaigns])).toEqual([
        [W(1), sol(4), "3", "1"],
        [W(2), sol(1), "1", "1"],
      ]);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
