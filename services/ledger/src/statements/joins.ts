/**
 * Purpose: the joins of a campaign opening and the entries a statement counts (Sprint 32; V5-PROGRAM-SPEC 1.0 §5.8,
 *          §9.2 to §9.4): each join as the indexer stored it (its event's key, amount, the program's `usd_micros`,
 *          PRICE_MISSING, the SEEDER and VOUCHER flags, whether the creator, a house or team key made it, its lateness
 *          and block time). The early check first: the on-time joins add up to the snapshot's winning and losing
 *          totals, and the late ones to its late refunds, or the opening is held with the reason (the program's own
 *          `LateTallied` and finalize decide lateness; the indexer's reading from block times must agree, as
 *          crumbs_inputs requires). Then the **counted volume** of the BD bands, the US$1M test and the Levain goals:
 *          the on-time joins of a Split [PROP: the v2 plan's rule that a voided campaign, a one-sided pot and a late
 *          entry are refunded entries and count nowhere; W0-B's G1 `split-early`], leaving out voucher-funded joins
 *          (LV-C16's recommendation), seeder joins (seeders earn no Crumbs and stay off the ranking, §5.6), the
 *          creator's own joins, house or team keys' joins, and the BD's wallets from the time each became the BD's (the
 *          v2 plan's rule 6; since the review, a wallet added later never changes what was counted before it); each
 *          valued at its `usd_micros`, or for PRICE_MISSING at the price ledger's price frozen at its first use
 *          (prices/frozen.ts). A join that cannot be valued makes the count a lower bound, named in `held`. Distinct
 *          counted wallets come with it. A join without a block time carries the known times around it (the second
 *          review). Reads the indexer only.
 *          Since Sprint 48, a kind 19 house demonstration counts nothing, whoever asks (QUESTION-FORMATS-SPEC 1.0.3
 *          section 7.9 rule 6, "out of every beta and pitch metric" [ORCH 2026-11-24, 25]): the BD bands, the US$1M test
 *          and the Levain goals already skipped every house opening, and this keeps the rule in the one counting
 *          function. Brot's books and payouts (the seeders' rebate) are money, not a metric, and keep it [PROP].
 * Version: 0.3.0 (Sprint 48: house demonstrations; 0.2.0, the second review: `within`; 0.1.0)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs); 48 (lane qs)
 */
import type { Store } from "../store";
import { valueJoinFrozen } from "../prices/frozen";
import type { ValuationParams } from "../prices/valuation";
import type { Campaign } from "./campaigns";
import { timeBounds, type IndexerFile, type Untimed } from "./facts";

export type Join = {
  signature: string;
  ixIndex: number;
  innerIndex: number;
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
  /** When the join has no block time: the known times around it (facts.ts's `timeBounds`); null otherwise. */
  within: Untimed | null;
};

/** Wallets left out of a count from the time each was known (a BD's wallets, by their effective time). */
export type Excluded = ReadonlyMap<string, number>;

type Row = {
  signature: string;
  ix_index: number;
  inner_index: number;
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
  slot: number;
  block_time: number | null;
};

/** The joins of every opening, keyed `address:opening`, each opening's in `seq` order. */
export function joinsByOpening(indexer: IndexerFile): Map<string, Join[]> {
  const rows = indexer.db
    .query(
      `SELECT campaign, opening, signature, ix_index, inner_index, seq, baker, side, amount, usd_micros, price_missing,
              is_seeder, is_voucher, is_creator, is_house, late, slot, block_time
         FROM entries ORDER BY campaign, opening, seq`,
    )
    .all() as (Row & { campaign: string; opening: number })[];
  const out = new Map<string, Join[]>();
  for (const r of rows) {
    const k = `${r.campaign}:${r.opening}`;
    (out.get(k) ?? out.set(k, []).get(k)!).push({
      ...{ signature: r.signature, ixIndex: r.ix_index, innerIndex: r.inner_index, seq: r.seq, baker: r.baker },
      ...{
        side: r.side,
        amount: BigInt(r.amount),
        usdMicros: BigInt(r.usd_micros),
        priceMissing: r.price_missing === 1,
      },
      ...{
        seeder: r.is_seeder === 1,
        voucher: r.is_voucher === 1,
        creator: r.is_creator === 1,
        house: r.is_house === 1,
      },
      ...{ late: r.late, blockTime: r.block_time },
      within: r.block_time === null ? timeBounds(indexer, r.slot) : null,
    });
  }
  return out;
}

/** Whether `excluded` leaves out a join of `baker` at `blockTime`: from the wallet's time on (an unknown time: yes). */
export const leftOut = (excluded: Excluded, baker: string, blockTime: number | null) => {
  const from = excluded.get(baker);
  return from !== undefined && (blockTime === null || blockTime >= from);
};

/** A join's value, the program's or the price ledger's frozen one; held when neither can say. */
export const valueOf = (j: Join, prices: Store, params: ValuationParams) =>
  valueJoinFrozen(
    prices,
    { signature: j.signature, ixIndex: j.ixIndex, innerIndex: j.innerIndex },
    { lamports: j.amount, usdMicros: j.usdMicros, priceMissing: j.priceMissing, blockTime: time(j.blockTime) },
    params,
  );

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

/** The counted volume of a finalized opening: what could be valued, and why the rest could not (a lower bound). */
export type Counted = { usdMicros: bigint; wallets: Set<string>; held: string | null };

export function countedOf(
  c: Campaign,
  joins: readonly Join[],
  excluded: Excluded,
  prices: Store,
  params: ValuationParams,
): Counted {
  if (c.houseDemo || c.finalized?.snapshot.mode !== "Split") return { usdMicros: 0n, wallets: new Set(), held: null };
  const problem = earlyCheck(c, joins);
  if (problem !== null) return { usdMicros: 0n, wallets: new Set(), held: problem };
  let usdMicros = 0n;
  let held: string | null = null;
  const wallets = new Set<string>();
  for (const j of joins) {
    if (j.late !== 0 || j.voucher || j.seeder || j.creator || j.house || leftOut(excluded, j.baker, j.blockTime))
      continue;
    wallets.add(j.baker);
    const v = valueOf(j, prices, params);
    if ("held" in v) held ??= `join ${j.seq}: ${v.held}`;
    else usdMicros += v.usdMicros;
  }
  return { usdMicros, wallets, held };
}

const time = (t: number | null) => (t === null ? null : BigInt(t));
