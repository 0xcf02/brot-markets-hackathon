/**
 * Purpose: the Crumbs inputs of one pot opening (QUESTION-FORMATS-SPEC 1.0.5 section 7.6, Q-17 [FD 2026-11-16]: "per
 *          wallet per question, summed over all its entries, on the wallet's net loss over the question (what it put in
 *          minus what it received), at each join's USD rate; a wallet that made money earns none"; Sprint 50, lane qs),
 *          pure, in the rows `crumbs_inputs` holds for the ledger (V5-PROGRAM-SPEC 1.0 section 9.3), under the pot's
 *          address and `losing_side` "Net". A wallet's entries on every answer are one sum: put in is its own money, every
 *          own stake and every Turbo, a voucher-funded stake not (and earning none, as today's indexer counts it);
 *          received is every receipt its `PotEntrySettled` paid it, late refunds included, so a late join and a refund
 *          net out without being told apart. The count is the net loss capped at the gross (`netLoss`), its USD the
 *          recorded USD of its own stakes scaled by the share the loss keeps. Held, with the reason, while an entry of
 *          the wallet is not settled (what it received is unknown), and when a join was not priced (the ledger fills a
 *          missing price from `entries`, which a pot has none of: never valued at a guess). A house demonstration, and any
 *          pot the indexer cannot tell is not one, earns none; a `OneSided` pot and a `Refund` give no row, as a
 *          one-sided pot and a void give none today; a `NobodyRight` pot's loss (Brot's fee and the creator's share) does
 *          [PROP]. Nothing here is served by a route: a balance is its owner's alone.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the pot)
 */
import { PotSettleMode } from "@brot/sdk/read";

import { netLoss } from "./crumbs-net";
import type { EntryFacts, Facts } from "./pot-fold";
import type { Row } from "./project-entries";

/** The rows of the opening `opening` of `pot`; `demo` is `house_demo` as the indexer decided it (null: unknown). */
export function potCrumbs(pot: string, opening: number, f: Facts, demo: boolean | null): Row[] {
  const mode = f.finalized?.settleMode;
  if (demo !== false || (mode !== PotSettleMode.Split && mode !== PotSettleMode.NobodyRight)) return [];
  const bakers = new Map<string, EntryFacts[]>();
  for (const e of f.entries.values()) (bakers.get(e.baker) ?? bakers.set(e.baker, []).get(e.baker)!).push(e);
  const out: Row[] = [];
  for (const [baker, entries] of bakers) {
    const own = entries.filter((e) => e.amount > e.voucher || e.turbo > 0n);
    const sum = (pick: (e: (typeof entries)[number]) => bigint) => entries.reduce((n, e) => n + pick(e), 0n);
    const gross = {
      lamports: sum((e) => e.amount - e.voucher),
      usd: sum((e) => e.usd),
      missing: sum((e) => BigInt(e.missing)),
    };
    const putIn = gross.lamports + sum((e) => e.turbo);
    const excluded = sum((e) => e.voucher);
    let reason: string | null = null;
    let kept = { lamports: gross.lamports, usd: gross.usd };
    if (own.length === 0) continue;
    if (entries.some((e) => e.settled === null)) reason = "netted: waiting for its settlement (what it received)";
    else if (gross.missing > 0n)
      reason = `a pot's netting needs the price of ${gross.missing} join(s) the program did not value, and the ledger fills a missing price only from a campaign's entries (a pot has none): held, never valued at a guess`;
    else {
      const received = sum((e) => e.settled!.paid + e.settled!.turboPaid);
      const loss = netLoss({ ...gross, missing: 0 }, putIn, received);
      if ("held" in loss) reason = loss.held;
      else kept = { lamports: loss.lamports, usd: loss.usd };
    }
    if (reason === null && kept.lamports === 0n) continue; // made money, or broke even: no Crumbs, no row
    out.push({
      ...{ campaign: pot, opening, baker, losing_side: "Net", losing_lamports: kept.lamports.toString() },
      ...{
        usd_micros: kept.usd.toString(),
        missing_joins: 0,
        missing_lamports: "0",
        excluded_lamports: excluded.toString(),
      },
      ...{ state: reason === null ? "counted" : "held", reason, finalized_slot: Number(f.finalizedSlot ?? 0n) },
    });
  }
  return out;
}
