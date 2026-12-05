/**
 * Purpose: the counted volume of a pot (QUESTION-FORMATS-SPEC 1.0.5 sections 7.6 and 7.9 rule 6; Sprint 51, lane qs, carried
 *          from Sprint 50's open items: "the ledger's counted volume does not count pots"): what a finalized `Split` pot adds to
 *          the volume behind the Levain goals and, since Sprint 52, the BD's bands, by the rule of a campaign's (joins.ts
 *          `countedOf`): the on-time joins, leaving out voucher-funded joins, seeder joins, the opener's own joins and the BD's wallets
 *          from the time each became the BD's, each valued at its `usd_micros` or, for a join the program did not price, at the price
 *          ledger's frozen price (prices/frozen.ts, the same function and the same freeze); a join that cannot be valued makes the
 *          count a lower bound, named in `held`. A house demonstration, a house pot and a pot the indexer cannot tell is not a
 *          demonstration (`house_demo` not 0) count nothing here. A refunded pot (`OneSided`, `NobodyRight`, `Refund`) counts nothing,
 *          as a refunded campaign's entries do not. The joins are read from the stored `PotJoined` events (pot-rows.ts), and each is
 *          judged late the way the program does; a late join is returned whole and counts nothing; every other join counts, join
 *          by join, as a campaign's do [ORCH under the founder's delegation, 2026-11-26, for Ronaldo's review]. A USDC pot counts
 *          at the rate a campaign's USDC join counts: its `usd_micros`. Sprint 52: each pot also carries when it was finalized
 *          (`finalizedAt`, the month a BD's statement counts it in).
 * Version: 0.3.0 (Sprint 52: `finalizedAt`, the rows shared with the rebate; 0.2.0, the fix round)
 * Sprint:  51 (lane qs); 52
 */
import { JOIN_FLAGS } from "@brot/sdk/read";

import { valueJoinFrozen } from "../prices/frozen";
import type { ValuationParams } from "../prices/valuation";
import type { Store } from "../store";
import type { IndexerFile } from "./facts";
import { leftOut, type Counted, type Excluded } from "./joins";
import { isLate, potRows } from "./pot-rows";

export type PotCounted = {
  pot: string;
  opening: number;
  creator: string;
  openedAt: number;
  counted: Counted;
  /** The block time of the pot's `PotFinalized` (null when it has none): the UTC month a BD's statement counts the pot in. */
  finalizedAt?: number | null;
  /** `Sol` or `Usdc`: the Levain goals count both, a BD's statement only SOL (bd/pot-volume.ts). */
  currency?: string;
};

/** Every finalized `Split` SOL pot of a paid or credit opening, with what its joins add to the counted volume. */
export function countedPots(
  indexer: IndexerFile,
  excluded: Excluded,
  prices: Store,
  params: ValuationParams,
): PotCounted[] {
  const rows = potRows(indexer);
  const pots = rows.all.filter((p) => p.house_demo === 0 && p.origin !== "House" && p.settle_mode === "Split");
  return pots.map((p) => {
    const base = { pot: p.pot, opening: p.opening, creator: p.creator, openedAt: p.opens_at };
    let [usdMicros, held] = [0n, null as string | null];
    const wallets = new Set<string>();
    const late = rows.lateFrom(p);
    for (const j of rows.joinsOf(p)) {
      const flags = Number(j.flags);
      const out = (flags & (JOIN_FLAGS.voucher | JOIN_FLAGS.seeder)) !== 0 || j.baker === p.creator;
      // A late join is returned whole: it counts nothing, as a campaign's late join does (`countedOf`).
      if (isLate(j, late)) continue;
      if (out || leftOut(excluded, j.baker, j.block_time)) continue;
      wallets.add(j.baker);
      const key = { signature: j.signature, ixIndex: j.ix_index, innerIndex: j.inner_index };
      const joined = {
        ...{
          lamports: BigInt(j.amount),
          usdMicros: BigInt(j.usd),
          priceMissing: (flags & JOIN_FLAGS.priceMissing) !== 0,
        },
        blockTime: j.block_time === null ? null : BigInt(j.block_time),
      };
      const v = valueJoinFrozen(prices, key, joined, params);
      if ("held" in v) held ??= `join ${j.signature.slice(0, 8)}: ${v.held}`;
      else usdMicros += v.usdMicros;
    }
    const done = { finalizedAt: rows.finalizedOf(p)?.at ?? null, currency: p.currency };
    return { ...base, ...done, counted: { usdMicros, wallets, held } };
  });
}
