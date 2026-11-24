/**
 * Purpose: Crumbs on a wallet's net loss over a question (QUESTION-FORMATS-SPEC 1.0.2 section 7.6, Q-17 [FD 2026-11-16]:
 *          "per wallet per question, summed over all its entries, on the wallet's net loss over the question (what it
 *          put in minus what it received), at each join's USD rate; a wallet that made money earns none. A wallet on
 *          both sides of a YES/NO campaign ... is netted the same way"). For a question resolved at or after the cutoff
 *          (`INDEXER_CRUMBS_NET_FROM`, pinned to the file: db/cutoff.ts), crumbs-inputs.ts caps each baker's gross count
 *          (today's: its on-time own losing joins, seeder and voucher-funded ones earning none [FD 2026-10-25]) at its
 *          net loss; before it, and while it is unset, today's gross count stands: past results do not move. Pure.
 * Version: 0.2.0 (the fix round: the FD's words applied, every receipt counted, red team M7)
 * Sprint:  46 (the question expansion's services, lane qs)
 *
 * [FD 2026-11-16, Q-17, applied] What it put in: only the wallet's own money, every own stake on either side (seeder
 * joins and late joins included; a voucher-funded stake is not its money) and every Turbo it paid. What it
 * received: every receipt, its `EntrySettled` as the program paid it (`amount`, which carries the winning seeder and
 * voucher-funded joins' payouts and the late refunds, and `turbo_amount`, the Turbo paid or refunded to it). So a wallet
 * that made money earns none, and netting can only lower today's count, never raise it. A baker who may have received
 * something (a stake on the winning side, a late join, Turbo) is held until its `EntrySettled` lands, then counted.
 * [PROP] The cutoff's shape: Unix seconds against the opening's first `CampaignResolved`'s `resolved_at`. [PROP] The USD
 * at each join's rate: the gross count's recorded USD scaled by the share of it the net loss keeps. [PROP] A row cut by
 * netting that holds a join the program did not price (PRICE_MISSING) is held with the reason, since the ledger fills
 * missing prices on the gross losing side only.
 */
import type { Placed, Row } from "./project-entries";

/** The cutoff from its variable: unset or empty is null (today's rule everywhere); else whole Unix seconds. */
export function netCutoffOf(raw: string | undefined): number | null {
  const text = raw?.trim();
  if (!text) return null;
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value <= 0)
    throw new Error("INDEXER_CRUMBS_NET_FROM must be a positive whole number of Unix seconds, or unset");
  return value;
}

/** Whether the opening's question is netted: the cutoff is set and its first resolution is at or after it. */
export function netted(events: readonly Placed[], cutoff: number | null): boolean {
  if (cutoff === null) return false;
  const first = events.find((p) => p.event.name === "CampaignResolved");
  return first?.event.name === "CampaignResolved" && first.event.data.resolvedAt >= BigInt(cutoff);
}

/** Each baker's receipt, as its `EntrySettled` says: the payout and the Turbo paid or refunded to it. */
export function receiptsOf(events: readonly Placed[]): Map<string, bigint> {
  const out = new Map<string, bigint>();
  for (const { event } of events)
    if (event.name === "EntrySettled") {
      const baker = String(event.data.baker);
      out.set(baker, (out.get(baker) ?? 0n) + event.data.amount + event.data.turboAmount);
    }
  return out;
}

/**
 * What the baker put in of its own: every stake not voucher-funded, on either side, and all its Turbo (a voucher join's
 * surcharge comes from the baker's wallet: join_with_voucher.rs).
 */
export function putInOf(entries: readonly Row[], baker: string): bigint {
  let sum = 0n;
  for (const e of entries) {
    if (String(e.baker) !== baker) continue;
    if (e.is_voucher !== 1) sum += BigInt(String(e.amount));
    sum += BigInt(String(e.turbo_amount ?? "0"));
  }
  return sum;
}

/** Whether the baker may have received something: a stake on the winning side, a late join, or Turbo. */
export const mayReceive = (entries: readonly Row[], baker: string, winning: string): boolean =>
  entries.some(
    (e) =>
      String(e.baker) === baker && (e.side === winning || e.late !== 0 || BigInt(String(e.turbo_amount ?? "0")) > 0n),
  );

/** Today's gross count of a baker: its on-time own losing lamports, their recorded USD, the joins left unpriced. */
export type Gross = { lamports: bigint; usd: bigint; missing: number };

export type Netted = { lamports: bigint; usd: bigint; cut: boolean } | { held: string };

/**
 * The gross count capped at the net loss (`putIn − received`, never below zero); `cut` when the cap bit. A cut row
 * with an unpriced join is held, never valued at a guess.
 */
export function netLoss(gross: Gross, putIn: bigint, received: bigint): Netted {
  const net = putIn > received ? putIn - received : 0n;
  if (net >= gross.lamports) return { ...gross, cut: false };
  if (gross.missing > 0)
    return { held: `netting needs the price of ${gross.missing} join(s) the program did not value` };
  const usd = gross.lamports === 0n ? 0n : (gross.usd * net) / gross.lamports;
  return { lamports: net, usd, cut: true };
}
