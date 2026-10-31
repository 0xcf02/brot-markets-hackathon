/**
 * Purpose: a USDC campaign moves no SOL figure (Sprint 37's fix round [FD 2026-10-31, Ronaldo; to review with the
 *          partners]), no cluster: two files built from the same SOL chain, one with a USDC campaign added (its entries,
 *          a seeder's, a payout, Brot's fee, a USDC voucher); every lamport total of the team's metrics (volume, paid
 *          out, reserve, fees, the creators' shares, pending fees, the series, the wallets' and the campaigns'
 *          rankings), of the team's panel (fees, vouchers, seeders), of the KPIs (volume and its share), of the
 *          partners' totals and the referral's joins is the same in both, and the USDC campaign is listed apart.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { Currency, SettleMode } from "@brot/sdk/read";
import type { Partner } from "@brot/sdk/schemas";

import { computeAdminPanel } from "../src/admin/panel";
import { computeAdminMetrics } from "../src/admin/routes";
import { openStore } from "../src/db/store";
import { createIngest } from "../src/ingest";
import { computeKpis } from "../src/kpis";
import { partnerFigures } from "../src/partner-report";
import { joinsOf } from "../src/referral/facts";
import { ADDR, noLive, scripted, SOL, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";

const AT = (c: string) => `${"1".repeat(31)}${c}`;
const [S, U, BAKER, OTHER, VOUCHER, LOADER] = [ADDR(2), ADDR(4), AT("A"), AT("B"), AT("C"), AT("D")];
const NOW = 1_800_100_000;
const F = V.JOIN_FLAGS;

/** One campaign's life at `at` (id `id`), in `units`, its six transactions named by the letters of `name`: two entries (one a seeder's), resolved, paid, its fee collected. */
const life = (at: string, id: bigint, units: bigint, slot: number, name: string, currency: Currency) => [
  txOf(name["abcdef".indexOf("a")]!, slot, [V.openedV5(at, { id, currency, opensAt: 1_800_000_000n })]),
  txOf(name["abcdef".indexOf("b")]!, slot + 1, [V.join(at, 1n, BAKER, 0, units, [units, 0n], { usd: units })]),
  txOf(name["abcdef".indexOf("c")]!, slot + 2, [
    V.join(at, 2n, OTHER, 1, units, [units, units], { flags: F.seeder, usd: units }),
  ]),
  txOf(name["abcdef".indexOf("d")]!, slot + 3, [
    V.finalizedV5(at, 3n, SettleMode.Split, { winning: 0n, losing: 0n, fee: 0n, distributable: 0n }),
  ]),
  txOf(name["abcdef".indexOf("e")]!, slot + 4, [V.entrySettled(at, 4n, BAKER, 2n * units, SettleMode.Split)]),
  txOf(name["abcdef".indexOf("f")]!, slot + 5, [V.feeCollected(at, 5n, units / 10n, 0n, 0n)]),
];

async function built(withUsdc: boolean) {
  const txs = [
    ...life(S, 7n, SOL, 10, "abcdef", Currency.Sol),
    ...(withUsdc ? life(U, 8n, 3_000_000_000n, 30, "ghijkl", Currency.Usdc) : []),
    txOf("v", 50, [V.voucherLoaded(VOUCHER, BAKER, LOADER, SOL)]),
  ];
  const store = openStore(":memory:");
  await createIngest(scripted({ txs }).rpc, store, { readLive: noLive }).refresh();
  // The USDC campaign's voucher: written as the ingest writes a USDC load (voucher_tokens), in the SOL file only absent.
  if (withUsdc) store.db.run("UPDATE vouchers SET currency = 'Usdc' WHERE voucher = ?", [VOUCHER]);
  return store;
}

const partners: Partner[] = [
  {
    partner: "p",
    name: "P",
    campaigns: [7n, 8n].map((id) => ({
      ...{ id: String(id), opensAt: "1800000000", highlightFrom: "1800000000", highlightUntil: "1800086400" },
    })),
  },
];

describe("a USDC campaign moves no SOL figure", () => {
  test("the team's metrics, its panel, the KPIs and the partners' totals: SOL the same, USDC listed apart", async () => {
    const [sol, both] = [await built(false), await built(true)];
    const [a, b] = [computeAdminMetrics(sol, NOW), computeAdminMetrics(both, NOW)];
    expect(b.volume).toEqual(a.volume);
    expect(b.reserve).toEqual({ ...a.reserve, campaigns: a.reserve.campaigns });
    expect(b.fees).toEqual(a.fees);
    expect(b.pending).toEqual(a.pending);
    const money = (s: typeof a.series) =>
      [s.day, s.week, s.month].map((list) => list.map((x) => [x.volume, x.revenue]));
    expect(money(b.series)).toEqual(money(a.series));
    expect(b.wallets.top_by_volume).toEqual(a.wallets.top_by_volume);
    expect(b.wallets.largest_entries).toEqual(a.wallets.largest_entries);
    expect(b.campaigns.top_by_volume).toEqual(a.campaigns.top_by_volume);
    expect(b.campaigns.by_kind.map((k) => k.volume)).toEqual(a.campaigns.by_kind.map((k) => k.volume));
    expect(a.usdc).toBeUndefined();
    expect(b.usdc).toEqual({
      campaigns: "1",
      volume: "6000000000",
      paid_out: "6000000000",
      fees: "300000000",
      swept: "0",
    });

    const [pa, pb] = [computeAdminPanel(sol, NOW), computeAdminPanel(both, NOW)];
    expect(pb.fees).toEqual(pa.fees);
    expect(pb.seeders).toEqual(pa.seeders);
    expect(pb.vouchers.loaded.lamports).toBe("0"); // the USDC voucher left out
    expect(pa.vouchers.loaded.lamports).toBe(String(SOL));

    const [ka, kb] = [computeKpis(sol, partners, NOW), computeKpis(both, partners, NOW)];
    expect([kb.all.volume, kb.all.volume_share_bps]).toEqual([ka.all.volume, ka.all.volume_share_bps]);
    expect(kb.by_others.volume).toBe(ka.by_others.volume);
    expect(kb.usdc).toEqual({ campaigns: 1, volume: "6000000000" });
    expect(kb.partners[0]!.volume).toBe(ka.partners[0]!.volume);
    expect(kb.partners[0]!.volume_usdc).toBe("6000000000");
    expect(partnerFigures(both, partners).campaigns.map((c) => c.currency)).toEqual(["Sol", "Usdc"]);
    // The referral's joins (paid in SOL): a USDC entry earns none.
    expect(joinsOf(both, BAKER)).toEqual(joinsOf(sol, BAKER));
  });
});
