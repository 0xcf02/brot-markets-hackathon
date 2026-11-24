/**
 * Purpose: Crumbs on a wallet's net loss over a question (QUESTION-FORMATS-SPEC 1.0.2 section 7.6, Q-17 [FD 2026-11-16]:
 *          "per wallet per question, summed over all its entries, on the wallet's net loss over the question (what it
 *          put in minus what it received), at each join's USD rate; a wallet that made money earns none. A wallet on
 *          both sides of a YES/NO campaign ... is netted the same way"). Since Sprint 46 (lane qs) crumbs-inputs.ts nets a
 *          baker's on-time losing joins against what its on-time winning joins gained, for a question resolved at or
 *          after the indexer's cutoff (`INDEXER_CRUMBS_NET_FROM`); before it, and while it is unset, today's gross count
 *          stands: past results do not move. Choosing the cutoff is Ronaldo's, at the release. Pure.
 * Version: 0.1.0
 * Sprint:  46 (the question expansion's services, lane qs)
 *
 * [PROP] The cutoff's shape: Unix seconds, compared with the opening's first `CampaignResolved`'s `resolved_at` (the
 * chain's own clock at the resolution, never a block time, which may be missing); set it before the first resolution it
 * should cover (a changed cutoff reaches an opening when its rows are next rewritten; a rebuild reaches every one).
 * [PROP] The joins that count are today's: on time, the baker's own, neither seeder nor voucher-funded [FD 2026-10-25;
 * decision B]; excluded joins neither earn nor offset. What a winning join received is its share of the pot as finalize
 * fixed it, `splitPayout(w, distributable, winning_total)` (the program's `split_payout`), so a row is ready at finalize,
 * as before; Turbo stays out, as before. [PROP] At each join's USD rate: the gain is valued at the winning joins' own
 * recorded `usd_micros`, `floor(usd_w × (D − V) ÷ V)`, and taken from the losing joins' recorded value. [PROP] A baker on
 * both sides with a join the program did not price (PRICE_MISSING), or whose lateness is not known, is held with the
 * reason: the ledger values missing prices only on the losing side, so a netted row is never filled at a guess.
 */
import { splitPayout } from "@brot/sdk/read";

import type { Placed } from "./project-entries";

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

/** One baker's countable joins on one side: lamports, their recorded USD, and the joins the program did not price. */
export type SideSums = { lamports: bigint; usd: bigint; missing: number; unknown: number };

/** What finalize fixed for a Split: the on-time winning total (V) and what the winners share (D). */
export type SplitTotals = { winningTotal: bigint; distributable: bigint };

export type Netted = { lamports: bigint; usd: bigint } | { held: string };

/**
 * The baker's net loss, in lamports and in USD micros, never below zero: its losing joins less what its winning joins
 * gained. Held when a winning join or a losing one cannot be valued or placed on time.
 */
export function netLoss(losing: SideSums, winning: SideSums, totals: SplitTotals): Netted {
  if (winning.lamports === 0n && winning.unknown === 0) return { lamports: losing.lamports, usd: losing.usd };
  if (losing.missing + winning.missing > 0)
    return { held: `netting needs the price of ${losing.missing + winning.missing} join(s) the program did not value` };
  if (losing.unknown + winning.unknown > 0)
    return { held: `${losing.unknown + winning.unknown} join(s) whose lateness is not known (no block time)` };
  const { winningTotal: v, distributable: d } = totals;
  if (v <= 0n || d < v || winning.lamports > v) return { held: "the finalized totals do not cover the winning joins" };
  const gain = splitPayout(winning.lamports, d, v) - winning.lamports;
  const gainUsd = (winning.usd * (d - v)) / v;
  const lamports = losing.lamports - gain;
  const usd = losing.usd - gainUsd;
  return lamports <= 0n || usd <= 0n ? { lamports: 0n, usd: 0n } : { lamports, usd };
}
