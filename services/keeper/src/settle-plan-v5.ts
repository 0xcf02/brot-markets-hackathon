/**
 * Purpose: keeper v5's new settlement steps (Sprint 31; spec 1.0 §5.5, §5.8), planned from the chain alone, each only
 *          when the program's own condition for it holds, every destination a stored field: `settle_sponsor_prize` for
 *          each `PrizeSponsor` still open once its campaign is finalized (the program refunds the pot part when the
 *          campaign does not close and returns the rent either way, to the stored sponsor), which `close_campaign`
 *          waits for (`sponsors_open` = 0, settle-plan.ts's `closable`); and `voucher_reclaim` for each voucher past its
 *          `expires_at` (by the chain's clock), whose lamports and rent go back to its stored loader. The Turbo needs no
 *          step of its own: `settle_entry` pays or refunds it with the entry. Pure; settle-v5.ts builds and lands them.
 * Version: 0.0.1
 * Sprint:  31 (keeper v5)
 */
import type { Address } from "@solana/kit";
import type { Campaign } from "@brot/sdk/read";

import type { PrizeSponsorAt, VoucherAt } from "./accounts-v5";
import type { OpenCampaign } from "./campaigns";
import { finalized } from "./settle-plan";

export type V5Step =
  | { kind: "sponsorPrize"; campaign: Address; sponsor: Address }
  | { kind: "voucherReclaim"; voucher: Address; loader: Address };

/** The campaign needs its `PrizeSponsor`s listed to be planned. */
export const needsSponsors = (c: Campaign) => finalized(c) && c.sponsorsOpen > 0;

/** One `settle_sponsor_prize` per open prize of a finalized campaign, to its stored sponsor. */
export function sponsorPrizeSteps(at: OpenCampaign, prizes: readonly PrizeSponsorAt[] | null): V5Step[] {
  if (!needsSponsors(at.campaign) || prizes === null) return [];
  return prizes
    .filter(({ prize }) => prize.campaign === at.address && !prize.settled)
    .map(({ prize }) => ({ kind: "sponsorPrize", campaign: at.address, sponsor: prize.sponsor }));
}

/** One `voucher_reclaim` per voucher past its expiry by the chain's clock, to its stored loader. */
export function reclaimSteps(vouchers: readonly VoucherAt[], now: bigint): V5Step[] {
  return vouchers
    .filter(({ voucher }) => now > voucher.expiresAt)
    .map(({ address, voucher }) => ({ kind: "voucherReclaim", voucher: address, loader: voucher.loadedBy }));
}
