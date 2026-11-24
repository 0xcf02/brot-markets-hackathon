/**
 * Purpose: the Crumbs inputs of one opening (V5-PROGRAM-SPEC 1.0 §5.8, §9.3; flows §3.10; Sprint 31): once it is
 *          finalized as a Split with a YES or NO result, one row per baker with joins on the losing side, holding what
 *          the Crumbs rule counts: the on-time losing lamports the baker paid itself and their USD value as the program
 *          recorded it at entry (`usd_micros`, locked [FD 2026-10-25]). Left out, and summed apart: late joins
 *          (refunded whole), seeder joins and voucher-funded joins (they earn none [FD 2026-10-25]); a refund, a
 *          one-sided pot or a void gives no row at all. The rule reads each join's own SEEDER flag, never the wallet: a
 *          seeder wallet's regular directional entry, made as a standard user, earns Crumbs normally (decision B,
 *          Ronaldo 2026-10-25). A join whose price was missing (PRICE_MISSING: `usd_micros` 0) is counted apart, with
 *          its lamports, for the price ledger to value (services/ledger, valuation.ts). A baker is held, with the
 *          reason, when a losing join's lateness is not known (no block time) or when the late lamports the indexer
 *          reads from block times differ from the program's own `LateTallied` totals. Pure. Since Sprint 46 (lane qs), a
 *          question resolved at or after the cutoff (`netFrom`, the indexer's `INDEXER_CRUMBS_NET_FROM`) caps each
 *          baker's count at its net loss over the question: what it put in of its own minus everything it received
 *          (crumbs-net.ts, QUESTION-FORMATS-SPEC 1.0.2 section 7.6 [FD 2026-11-16, Q-17, applied]), a capped row carrying
 *          the net in `losing_lamports` and `usd_micros`; unset, and before it, the rows are byte for byte today's.
 * Version: 0.2.0 (the fix round: the FD's words, every receipt; 0.1.0, Sprint 46: the net loss after a cutoff; 0.0.2,
 *          the fix round: decision B written down)
 * Sprint:  31 (indexer v3); 46 (lane qs)
 *
 * The balance itself (1 Crumb per US$1), the redemptions and the fund are Sprint 32's, in the ledger service, and a
 * balance is shown to its owner only: no read route serves these rows.
 */
import type { CampaignRow } from "./campaign-row";
import { mayReceive, netLoss, netted, putInOf, receiptsOf } from "./crumbs-net";
import type { Placed, Row } from "./project-entries";

type Sums = {
  lamports: bigint;
  usd: bigint;
  missing: number;
  missingLamports: bigint;
  excluded: bigint;
  lateRead: bigint;
  unknown: number;
};

const empty = (): Sums => ({
  lamports: 0n,
  usd: 0n,
  missing: 0,
  missingLamports: 0n,
  excluded: 0n,
  lateRead: 0n,
  unknown: 0,
});

/**
 * The rows of the opening's Crumbs inputs, from its row, its `entries` rows and its events; capped at each baker's net
 * loss when the question was resolved at or after `netFrom` (Unix seconds; null: never).
 */
export function crumbsInputs(
  row: CampaignRow | null,
  entries: readonly Row[],
  events: readonly Placed[],
  netFrom: number | null = null,
): Row[] {
  if (row === null || row.settle_mode !== "Split" || (row.outcome !== "Yes" && row.outcome !== "No")) return [];
  const finalized = events.find((p) => p.event.name === "CampaignFinalized");
  if (!finalized) return [];
  const losing = row.outcome === "Yes" ? "No" : "Yes";
  const receipts = netted(events, netFrom) ? receiptsOf(events) : null;
  const tallied = new Map<string, bigint>();
  for (const { event } of events) {
    if (event.name !== "LateTallied") continue;
    const late = losing === "No" ? event.data.lateNoAdded : event.data.lateYesAdded;
    tallied.set(event.data.baker, (tallied.get(event.data.baker) ?? 0n) + late);
  }
  const bakers = new Map<string, Sums>();
  for (const e of entries) {
    if (e.side !== losing) continue;
    const baker = String(e.baker);
    const s = bakers.get(baker) ?? bakers.set(baker, empty()).get(baker)!;
    const amount = BigInt(String(e.amount));
    if (e.late === 1) s.lateRead += amount;
    if (e.late === null) s.unknown += 1;
    if (e.late !== 0 || e.is_seeder === 1 || e.is_voucher === 1) {
      s.excluded += amount;
      continue;
    }
    s.lamports += amount;
    if (e.price_missing === 1) {
      s.missing += 1;
      s.missingLamports += amount;
    } else s.usd += BigInt(String(e.usd_micros));
  }
  return [...bakers].map(([baker, s]) => {
    let reason =
      s.unknown > 0
        ? `${s.unknown} losing join(s) whose lateness is not known (no block time)`
        : s.lateRead !== (tallied.get(baker) ?? 0n)
          ? `the late lamports read from block times (${s.lateRead}) differ from LateTallied (${tallied.get(baker) ?? 0n})`
          : null;
    const sums = { lamports: s.lamports, usd: s.usd, missing: s.missing, missingLamports: s.missingLamports };
    if (reason === null && receipts !== null) {
      const received = receipts.get(baker);
      if (received === undefined && mayReceive(entries, baker, String(row.outcome)))
        reason = "netted: waiting for its settlement (what it received)";
      else {
        const loss = netLoss(sums, putInOf(entries, baker), received ?? 0n);
        if ("held" in loss) reason = loss.held;
        else if (loss.cut)
          Object.assign(sums, { lamports: loss.lamports, usd: loss.usd, missing: 0, missingLamports: 0n });
      }
    }
    return {
      ...{ campaign: row.address, opening: row.opening, baker, losing_side: losing },
      ...{ losing_lamports: sums.lamports.toString(), usd_micros: sums.usd.toString(), missing_joins: sums.missing },
      ...{ missing_lamports: sums.missingLamports.toString(), excluded_lamports: s.excluded.toString() },
      ...{ state: reason === null ? "counted" : "held", reason, finalized_slot: Number(finalized.event.slot) },
    };
  });
}
