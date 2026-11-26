/**
 * Purpose: the KPIs, without personal data (BR-31, BR-34; BP v0.0.4 P2 §2.5 and §6.3; TP §3.5; proposal §2.7 "the
 *          third demand test"; Sprint 08 DoD): openings by team and by other wallets, paid openings per UTC month (the
 *          N of P2 §5.2); for every campaign and for those opened by other wallets, how many are two-sided, one-sided
 *          or empty now, how they ended once finalized, their volume and its share; the one-sided share of the pots
 *          that ended with a result; the 30-day return (retention.ts); campaigns resolved without error; and each
 *          partner's volume and wallets (partner-report.ts). Counts and lamports only: no address in the output.
 *          Since Sprint 37's fix round a volume counts SOL only, USDC listed apart (`usdc`).
 *          Since Sprint 47's fix round, read through the metric views: house demonstrations out (metric-views.ts).
 * Version: 0.4.0 (Sprint 50's fix round: the pots' block; 0.3.0, Sprint 46: the void's class with P-1's byte; 0.2.0, Sprint 37's fix round: SOL only, USDC apart)
 * Sprint:  08 (indexer, API, relay and points); 37; 46; 47 (lane qs)
 *
 * The readings: volume is every entry's lamports (both pools, late joins included); "ended" is a finalized opening,
 * empty when it had no entry, else by the mode finalize stored; the one-sided share is OneSided over Split plus
 * OneSided; "without error" is a resolved campaign never contested and not voided for a house failure. Since Sprint
 * 46 (lane qs) a house failure is the SDK's `campaignVoidClass` with P-1's byte as the opening copied it
 * (void-class.ts; QUESTION-FORMATS-SPEC 1.0.2 section 7.10), in place of this file's own two reasons (MissedWindow,
 * TeamHouseFailure): `PoolTooQuiet` and `ExponentChanged` count too, and a Pyth failure on a campaign opened under
 * P-1's switch. "On time" (TP §3.5) needs a rule per kind and is not computed yet.
 */
import type { Cluster } from "@brot/sdk/read";
import type { Partner } from "@brot/sdk/schemas";

import { freshness } from "./api/queries";
import type { Store } from "./db/store";
import { refreshMetricViews } from "./metric-views";
import { partnerFigures, type PartnerTotals } from "./partner-report";
import { potsApart, type PotMetrics } from "./pot-metrics";
import { return30, type Return30 } from "./retention";
import { storedVoidClass, switchTimeline } from "./void-class";

export type Slice = {
  campaigns: number;
  two_sided: number;
  one_sided: number;
  empty: number;
  ended_split: number;
  ended_one_sided: number;
  ended_refunded: number;
  ended_empty: number;
  volume: string;
  /** This slice's volume over every campaign's, in basis points, rounded down. */
  volume_share_bps: number;
};

export type Kpis = {
  as_of_slot: string;
  chain_time: string | null;
  /** The clock the 30-day return was judged at, Unix seconds. */
  judged_at: string;
  openings: { total: number; by_team: number; by_others: number; paid_by_month: { month: string; paid: number }[] };
  all: Slice;
  by_others: Slice;
  one_sided_share_bps: number;
  return_30d: Return30;
  resolution: {
    resolved: number;
    yes: number;
    no: number;
    void: Record<string, number>;
    house_failures: number;
    contested: number;
    without_error: number;
  };
  partners: PartnerTotals[];
  /** Sprint 37's fix round: USDC listed apart (its campaigns and its entries' units), never in a SOL volume. */
  usdc: { campaigns: number; volume: string };
  /** Sprint 50's fix round: the pots, counted apart (pot-metrics.ts); absent while the file holds none. */
  pots?: PotMetrics;
};

type Row = {
  address: string;
  opening: number;
  kind: string;
  creator_is_team: number;
  opening_paid_lamports: string;
  opens_at: number;
  pool_yes: string;
  pool_no: string;
  settle_mode: string | null;
  outcome: string;
  void_reason: string | null;
  currency: string;
};

const bps = (part: bigint, whole: bigint) => (whole === 0n ? 0 : Number((part * 10_000n) / whole));

function slice(rows: readonly Row[], allVolume: bigint): Slice {
  const s = { campaigns: rows.length, two_sided: 0, one_sided: 0, empty: 0 };
  const ended = { ended_split: 0, ended_one_sided: 0, ended_refunded: 0, ended_empty: 0 };
  let volume = 0n;
  for (const r of rows) {
    const [yes, no] = [BigInt(r.pool_yes), BigInt(r.pool_no)];
    if (r.currency !== "Usdc") volume += yes + no;
    if (yes > 0n && no > 0n) s.two_sided += 1;
    else if (yes + no > 0n) s.one_sided += 1;
    else s.empty += 1;
    if (r.settle_mode === null) continue;
    if (yes + no === 0n) ended.ended_empty += 1;
    else if (r.settle_mode === "Split") ended.ended_split += 1;
    else if (r.settle_mode === "OneSided") ended.ended_one_sided += 1;
    else ended.ended_refunded += 1;
  }
  return { ...s, ...ended, volume: volume.toString(), volume_share_bps: bps(volume, allVolume) };
}

/** Every KPI at chain time `now` (Unix seconds), with `partners` from content/partners.json, for `cluster`'s build. */
export function computeKpis(
  store: Store,
  partners: readonly Partner[],
  now: number,
  cluster: Cluster = "devnet",
): Kpis {
  refreshMetricViews(store); // Sprint 47's fix round: house demonstrations out (section 7.9, rule 6)
  const rows = store.db.query("SELECT * FROM metric_campaigns").all() as Row[];
  const timeline = switchTimeline(store);
  const houseFailure = (r: Row) =>
    r.outcome === "Void" && storedVoidClass(store, timeline, r, cluster) === "HouseFailure";
  const pot = (r: Row) => BigInt(r.pool_yes) + BigInt(r.pool_no);
  const usdc = rows.filter((r) => r.currency === "Usdc");
  const allVolume = rows.filter((r) => r.currency !== "Usdc").reduce((t, r) => t + pot(r), 0n);
  const others = rows.filter((r) => r.creator_is_team === 0);
  const months = new Map<string, number>();
  for (const r of rows)
    if (BigInt(r.opening_paid_lamports) > 0n) {
      const month = new Date(r.opens_at * 1_000).toISOString().slice(0, 7);
      months.set(month, (months.get(month) ?? 0) + 1);
    }
  const all = slice(rows, allVolume);
  const keyed = (name: string) =>
    new Set(
      (
        store.db.query("SELECT DISTINCT campaign, opening FROM metric_events WHERE name = ?").all(name) as {
          campaign: string;
          opening: number;
        }[]
      ).map((e) => `${e.campaign}#${e.opening}`),
    );
  const resolved = keyed("CampaignResolved");
  const contested = keyed("ContestOpened");
  const done = rows.filter((r) => resolved.has(`${r.address}#${r.opening}`));
  const voids: Record<string, number> = {};
  for (const r of done)
    if (r.outcome === "Void") voids[r.void_reason ?? "None"] = (voids[r.void_reason ?? "None"] ?? 0) + 1;
  const failed = done.filter((r) => contested.has(`${r.address}#${r.opening}`) || houseFailure(r)).length;
  return {
    ...freshness(store),
    judged_at: String(now),
    openings: {
      total: rows.length,
      by_team: rows.length - others.length,
      by_others: others.length,
      paid_by_month: [...months].sort().map(([month, paid]) => ({ month, paid })),
    },
    all,
    by_others: slice(others, allVolume),
    one_sided_share_bps: bps(BigInt(all.ended_one_sided), BigInt(all.ended_split + all.ended_one_sided)),
    return_30d: return30(store, now),
    resolution: {
      resolved: done.length,
      yes: done.filter((r) => r.outcome === "Yes").length,
      no: done.filter((r) => r.outcome === "No").length,
      void: voids,
      house_failures: done.filter(houseFailure).length,
      contested: done.filter((r) => contested.has(`${r.address}#${r.opening}`)).length,
      without_error: done.length - failed,
    },
    partners: partnerFigures(store, partners).totals,
    usdc: { campaigns: usdc.length, volume: usdc.reduce((t, r) => t + pot(r), 0n).toString() },
    ...potsApart(store),
  };
}
