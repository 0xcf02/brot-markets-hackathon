/**
 * Purpose: the joins of a campaign opening and the entries a statement counts (Sprint 32; V5-PROGRAM-SPEC 1.0 §5.8,
 *          §9.2 to §9.4): each join as the indexer stored it (amount, the program's `usd_micros`, PRICE_MISSING, the
 *          SEEDER and VOUCHER flags, whether the creator, a house or team key made it, its lateness and block time).
 *          The early check first: the on-time joins add up to the snapshot's winning and losing totals, and the late
 *          ones to its late refunds, or the opening is held with the reason (the program's own `LateTallied` and
 *          finalize decide lateness; the indexer's reading from block times must agree, as crumbs_inputs requires).
 *          Then the **counted volume** of the BD bands, the US$1M test and the Levain goals: the on-time joins of a
 *          Split [PROP: the v2 plan's rule that a voided campaign, a one-sided pot and a late entry are refunded entries
 *          and count nowhere; W0-B's G1 `split-early`], leaving out voucher-funded joins (LV-C16's recommendation),
 *          seeder joins (seeders earn no Crumbs and stay off the ranking, §5.6), the creator's own joins and its BD's
 *          wallets (the v2 plan's rule 6) and house or team keys' joins; each valued at its `usd_micros`, or for
 *          PRICE_MISSING at the price ledger's price (valuation.ts), any join that cannot be valued holding the count.
 *          Distinct counted wallets come with it. Reads only.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import type { Store } from "../store";
import { valueJoin, type ValuationParams } from "../prices/valuation";
import type { Campaign } from "./campaigns";
import type { IndexerFile } from "./facts";

export type Join = {
  seq: number;
  baker: string;
  side: string;
  amount: bigint;
  usdMicros: bigint;
  priceMissing: boolean;
  seeder: boolean;
  voucher: boolean;
  creator: boolean;
  house: boolean;
  late: number | null;
  blockTime: number | null;
};

type Row = {
  seq: number;
  baker: string;
  side: string;
  amount: string;
  usd_micros: string;
  price_missing: number;
  is_seeder: number;
  is_voucher: number;
  is_creator: number;
  is_house: number;
  late: number | null;
  block_time: number | null;
};

/** The joins of every opening, keyed `address:opening`, each opening's in `seq` order. */
export function joinsByOpening(indexer: IndexerFile): Map<string, Join[]> {
  const rows = indexer.db
    .query(
      `SELECT campaign, opening, seq, baker, side, amount, usd_micros, price_missing, is_seeder, is_voucher, is_creator,
              is_house, late, block_time FROM entries ORDER BY campaign, opening, seq`,
    )
    .all() as (Row & { campaign: string; opening: number })[];
  const out = new Map<string, Join[]>();
  for (const r of rows) {
    const k = `${r.campaign}:${r.opening}`;
    (out.get(k) ?? out.set(k, []).get(k)!).push({
      ...{ seq: r.seq, baker: r.baker, side: r.side, amount: BigInt(r.amount), usdMicros: BigInt(r.usd_micros) },
      ...{ priceMissing: r.price_missing === 1, seeder: r.is_seeder === 1, voucher: r.is_voucher === 1 },
      ...{ creator: r.is_creator === 1, house: r.is_house === 1, late: r.late, blockTime: r.block_time },
    });
  }
  return out;
}

/** Why the joins' lateness disagrees with the finalized snapshot, or null when it agrees. */
export function earlyCheck(c: Campaign, joins: readonly Join[]): string | null {
  const s = c.finalized?.snapshot;
  if (!s) return "not finalized";
  if (joins.some((j) => j.late === null)) return "a join whose lateness is not known (no block time)";
  const sum = (late: number) => joins.filter((j) => j.late === late).reduce((t, j) => t + j.amount, 0n);
  const early = s.mode === "Refund" ? null : s.winningTotal + s.losingTotal;
  if (early !== null && sum(0) !== early) return `the on-time joins (${sum(0)}) are not the snapshot's ${early}`;
  if (sum(1) !== s.refundedLate) return `the late joins (${sum(1)}) are not the snapshot's late refunds`;
  return null;
}

export type Counted = { usdMicros: bigint; wallets: Set<string>; held: string | null };

/** The counted volume of a finalized opening, leaving out `exclude`'s wallets too (a BD's own). */
export function countedOf(
  c: Campaign,
  joins: readonly Join[],
  exclude: ReadonlySet<string>,
  prices: Store,
  params: ValuationParams,
): Counted {
  const none = (held: string | null): Counted => ({ usdMicros: 0n, wallets: new Set(), held });
  if (c.finalized?.snapshot.mode !== "Split") return none(null);
  const problem = earlyCheck(c, joins);
  if (problem !== null) return none(problem);
  let usdMicros = 0n;
  const wallets = new Set<string>();
  for (const j of joins) {
    if (j.late !== 0 || j.voucher || j.seeder || j.creator || j.house || exclude.has(j.baker)) continue;
    const v = valueJoin(
      { lamports: j.amount, usdMicros: j.usdMicros, priceMissing: j.priceMissing, blockTime: time(j.blockTime) },
      prices,
      params,
    );
    if ("held" in v) return none(`join ${j.seq}: ${v.held}`);
    usdMicros += v.usdMicros;
    wallets.add(j.baker);
  }
  return { usdMicros, wallets, held: null };
}

const time = (t: number | null) => (t === null ? null : BigInt(t));
