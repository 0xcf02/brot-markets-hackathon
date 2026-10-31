/**
 * Purpose: what the campaigns owe, from their accounts alone (for /healthz): counts, never addresses (moved out of
 *          settle-plan.ts in Sprint 31). Since keeper v5, the added prizes still open (`sponsors_open` of each finalized
 *          campaign), which `settle_sponsor_prize` settles before the close.
 * Version: 0.1.0 (Sprint 31: the open sponsor prizes)
 * Sprint:  07 carry-over (Sprint 06 DoD); 31 (keeper v5)
 */
import { Status } from "@brot/sdk/read";

import type { OpenCampaign } from "./campaigns";
import { contestLapsed, finalized, shareDue, shareOpen, shareReserved, tallyOpen } from "./settle-plan";

export function pendingOf(campaigns: readonly OpenCampaign[], now: bigint) {
  const pending = {
    tally: 0,
    finalize: 0,
    entries: 0,
    sealedFees: 0,
    sponsorPrizes: 0,
    creatorShare: 0,
    fee: 0,
    prize: 0,
    close: 0,
    reserved: 0,
    contested: 0,
  };
  for (const { campaign: c } of campaigns) {
    if (tallyOpen(c, now)) pending.tally += c.entriesUntallied;
    if ((c.status === Status.InReview && now >= c.reviewEndsAt) || contestLapsed(c, now)) pending.finalize++;
    if (c.status === Status.Contested) pending.contested++;
    if (!finalized(c)) continue;
    if (c.status === Status.Settling) pending.entries += c.entriesOpen;
    pending.sealedFees += c.sealedFeesOpen;
    pending.sponsorPrizes += c.sponsorsOpen;
    if (shareOpen(c) && shareDue(c)) pending.creatorShare++;
    if (shareReserved(c)) pending.reserved++;
    if (!c.prizeSettled) pending.prize++;
    if (!c.feeCollected) pending.fee++;
    if (c.status === Status.Settled) pending.close++;
  }
  return pending;
}

export type Pending = ReturnType<typeof pendingOf>;
