/**
 * Purpose: the seeder joins of a finalized pot, for the seeders' rebate (seeders/rebate.ts; QUESTION-FORMATS-SPEC 1.0.5 sections 7.6
 *          and 7.9 rule 6; Sprint 52, lane qs, carried from Sprint 51's "what waits"): a pot takes no seeder today (section 5: seeders are
 *          out of the formats, so the program's pot paths never set the flag), but `PotJoined` carries it, and a rebate that read
 *          campaigns alone would silently skip one the day a path sets it. Per finalized pot of a paid or credit opening that is a
 *          `Split` or a `OneSided` (a refunded pot earns none, as a refunded campaign's seeder join earns none), the on-time seeder
 *          joins' lamports summed per wallet. A house demonstration, a house pot and a pot the indexer cannot tell is not a
 *          demonstration (`house_demo` not 0) are left out, as the counted volume leaves them (pot-joins.ts). A late join is returned
 *          whole and earns none. The currency is reported: a USDC pot's amounts are units, never paid as lamports (RT-1). Reads only.
 * Version: 0.1.0
 * Sprint:  52 (lane qs)
 */
import { JOIN_FLAGS } from "@brot/sdk/read";

import type { IndexerFile } from "./facts";
import { isLate, potRows } from "./pot-rows";

export type SeededPot = {
  pot: string;
  opening: number;
  currency: string;
  finalizedSlot: number;
  /** Lamports (units, for USDC) seeded by each wallet on time, in address order. */
  seeded: [string, bigint][];
};

export function seededPots(indexer: IndexerFile): SeededPot[] {
  const rows = potRows(indexer);
  const out: SeededPot[] = [];
  for (const p of rows.all) {
    if (p.house_demo !== 0 || p.origin === "House" || (p.settle_mode !== "Split" && p.settle_mode !== "OneSided")) continue;
    const fin = rows.finalizedOf(p);
    if (fin === null) continue;
    const late = rows.lateFrom(p);
    const by = new Map<string, bigint>();
    for (const j of rows.joinsOf(p))
      if ((Number(j.flags) & JOIN_FLAGS.seeder) !== 0 && !isLate(j, late))
        by.set(j.baker, (by.get(j.baker) ?? 0n) + BigInt(j.amount));
    if (by.size > 0)
      out.push({
        ...{ pot: p.pot, opening: p.opening, currency: p.currency, finalizedSlot: fin.slot },
        seeded: [...by].sort(([a], [b]) => (a < b ? -1 : 1)),
      });
  }
  return out;
}
