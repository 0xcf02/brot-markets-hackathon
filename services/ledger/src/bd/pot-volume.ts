/**
 * Purpose: the volume a BD's linked creators' pots would add to the BD's month, carried APART and INFORMATIONAL (V5-PROGRAM-SPEC 1.0 §9.4;
 *          QUESTION-FORMATS-SPEC 1.0.5 sections 7.6 and 7.9 rule 6; Sprint 52, lane qs, carried from Sprint 51's "what waits"; the fix
 *          round, decision 5, red team M3 and differential D-10/D-11). The first build of this pass added the figure to the month's volume,
 *          so to the BD's band and the US$1M fixed-pay test; a guess pot lets its creator choose which side loses, so a self-dealt pot of two
 *          colluding wallets could lift the band and the fixed pay at the cost of an opening fee. Until the founders rule on pots, the
 *          figure feeds NO band, NO commission, NO fixed pay and NO payout: `bdStatement` lists it in `pots` for the approver, and a month
 *          holding only pots has no month line. A finalized `Split` pot is listed in
 *          the UTC month it was finalized, for the BD whose link on its creator lived when the pot was opened (bd/links.ts
 *          `attributionOf`, the rule a campaign has), before the BD's end, by the rule of the counted volume (statements/pot-joins.ts:
 *          on-time joins, leaving out the creator's own, voucher-funded and seeder joins and the BD's own wallets from their time, each
 *          valued at its `usd_micros` or the price ledger's frozen price; a join that cannot be valued is a lower bound, named in
 *          `held`). A house demonstration and a pot the indexer cannot tell is not one (`house_demo` null) count nothing.
 *          No document sets a fee base or a band rule for a pot (its fee is split with its creator's share): the rule is a founders' call. A pot whose link's life is unknown, or with no block
 *          time, is listed in `held` and counts nothing. A pot in any currency but SOL is listed in `held` and counted nowhere (the figure of the Levain
 *          goals, statements/pot-joins.ts, counts USDC; the BD's does not).
 * Version: 0.2.0 (the fix round: informational only; 0.1.0)
 * Sprint:  52 (lane qs)
 */
import { USDC_HELD } from "../statements/campaigns";
import { countedPots } from "../statements/pot-joins";
import { monthOf } from "../statements/time";
import { attributionOf, type LinkSpan } from "./links";
import { ownWallets, type Bd } from "./registry";
import type { BdInputs, Held } from "./statement";

export type PotMonth = { bd: Bd; month: string; usdMicros: bigint; held: string | null };

/** What each BD's attributed pots add to its months, and the pots that could not be attributed. */
export function potVolumes(i: BdInputs, spans: ReadonlyMap<string, readonly LinkSpan[]>) {
  const months = new Map<string, PotMonth>();
  const held: Held[] = [];
  if (spans.size === 0) return { months, held };
  for (const bd of i.registry.bds.values()) {
    for (const p of countedPots(i.indexer, ownWallets(bd), i.prices, i.params)) {
      const a = attributionOf(spans.get(p.creator) ?? [], p.openedAt);
      if (a === null || ("bd" in a && a.bd !== bd.id)) continue;
      if ("held" in a) {
        held.push({ bd: null, what: `${p.pot}:${p.opening}`, reason: a.held });
        continue;
      }
      const at = p.finalizedAt ?? null;
      if (p.currency !== "Sol") held.push({ bd: bd.id, what: `${p.pot}:${p.opening}`, reason: USDC_HELD });
      else if (at === null) held.push({ bd: bd.id, what: `${p.pot}:${p.opening}`, reason: "finalized with no block time" });
      else if (bd.endedAt === null || at < bd.endedAt) {
        const k = `${bd.id}:${monthOf(at)}`;
        const row = months.get(k) ?? months.set(k, { bd, month: monthOf(at), usdMicros: 0n, held: null }).get(k)!;
        row.usdMicros += p.counted.usdMicros;
        if (p.counted.held !== null) row.held ??= `${p.pot}:${p.opening}: ${p.counted.held}`;
      }
    }
  }
  return { months, held: dedupe(held) };
}

/** A pot whose link life is unknown is found once per BD: listed once. */
const dedupe = (held: Held[]) => held.filter((h, n) => held.findIndex((x) => x.what === h.what && x.reason === h.reason) === n);
