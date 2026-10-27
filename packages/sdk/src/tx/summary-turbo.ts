/**
 * Purpose: what the summary says of a join's Turbo, from its own bytes (V5-PROGRAM-SPEC 1.0.5 section 5.7): the signed
 *          bound `max_turbo_lamports` (0: no Turbo) and, when the screen read the campaign, the surcharge at its copied
 *          rate; and the summary of `user_join_campaign`, which names it. Kept apart from ./summary-brot.ts, which it
 *          would push past 200 lines; read against `join_rules::turbo_of` and `join_campaign.rs`.
 * Version: 0.0.1
 * Sprint:  28 (the Turbo pool)
 *
 * The Turbo always comes from the baker's own wallet, a voucher join's too, so the most a join takes from it is the
 * entry (none for a voucher's) plus the signed bound.
 */
import type { Campaign } from "../read/accounts";
import { Side } from "../read/constants";
import { formatBps, formatSol } from "../read/format";
import { turboSurcharge } from "../read/math/turbo";

type Said = { text: string; lamports: bigint };
type Slots = Record<string, { address: string }>;

/** The Turbo a join signs for: none, or the surcharge (when the campaign is known) within the signed bound. */
export function turboPhrase(amount: bigint | null, maxTurboLamports: bigint, campaign?: Campaign): string {
  if (maxTurboLamports === 0n) return "no Turbo";
  const bound = `refused above the signed bound of ${formatSol(maxTurboLamports)} SOL or if the TURBO switch is off`;
  if (!campaign)
    return `the Turbo on top from the baker's wallet, at most ${formatSol(maxTurboLamports)} SOL (${bound})`;
  const rate = campaign.turboSurchargeBps;
  const pool = `into the campaign's Turbo pool, of whose losing side's Turbo Brot keeps ${formatBps(campaign.turboFeeBps)}`;
  if (amount === null) {
    return `the Turbo on top from the baker's wallet, ${formatBps(rate)} of the entry, ${pool} (${bound})`;
  }
  const surcharge = turboSurcharge(amount, rate);
  return `a Turbo of ${formatSol(surcharge)} SOL on top from the baker's wallet (${formatBps(rate)} of the entry), ${pool} (${bound})`;
}

/** `user_join_campaign`: the entry and any Turbo from the baker's wallet; the rents are apart and come back. */
export function describeJoin(d: Record<string, any>, a: Slots, about: string, campaign?: Campaign): Said {
  const rents =
    d.expectedEntryTotal === 0n ? "the rents of the entry and of the join's record" : "the rent of the join's record";
  const turbo = turboPhrase(d.amount, d.maxTurboLamports, campaign);
  return {
    text: `Join campaign ${a.campaign.address}${about} on ${Side[d.side].toUpperCase()} with ${formatSol(d.amount)} SOL from ${a.baker.address}, with ${turbo}, its USD value recorded at Pyth's SOL/USD price; refused if the return estimate is below ${formatBps(d.minReturnBps)} or the entry total is not ${formatSol(d.expectedEntryTotal)} SOL; plus ${rents} (returned to the baker when the campaign settles)`,
    lamports: d.amount + d.maxTurboLamports,
  };
}
