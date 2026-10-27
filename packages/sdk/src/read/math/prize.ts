/**
 * Purpose: the rules of an added prize (V5-PROGRAM-SPEC 1.0.5 section 5.5, I17): its split at the campaign's copied
 *          `sponsor_prize_bps`, and what a finalized campaign returns of it to its sponsor under its settle mode,
 *          origin, outcome and void reason; and what `settle_sponsor_prize` will pay a stored `PrizeSponsor`. Mirrors
 *          programs/brot-markets/src/instructions/prizes/rules.rs.
 * Version: 0.0.2 (the review round: the origin decides a cancel; the program's two refusals, in its order)
 * Sprint:  26 (sponsorship by added prizes)
 *
 * Brot's part is held in the campaign's vault until close [FD 2026-10-27]: it returns with the pot part on every void
 * and on a house campaign's cancel, and close moves it to the fee vault otherwise. Nothing here moves money.
 */
import type { Campaign, PrizeSponsor } from "../../idl/generated/accounts";
import { Origin, Outcome, SettleMode, Status, VoidReason } from "../../idl/generated/types";
import { refuse } from "../errors";
import { toU64 } from "./integers";
import { splitOpening } from "./opening";

/** A prize's two parts, in lamports: the pot part (inside R in a Split) and Brot's part (held until close). */
export type PrizeParts = { pot: bigint; brot: bigint };

/** `paid` split at `sponsorPrizeBps`: the pot part rounded down, Brot's part the rest (`split_prize`). */
export function splitPrize(paid: bigint, sponsorPrizeBps: number): PrizeParts {
  const split = splitOpening(paid, sponsorPrizeBps);
  return { pot: split.prize, brot: split.fee };
}

/** Brot's part returns on every void, and on a cancel only of a house campaign (`brot_part_returns`). */
export function brotPartReturns(origin: Origin, outcome: Outcome, reason: VoidReason): boolean {
  if (outcome !== Outcome.Void || reason === VoidReason.None) return false;
  return reason !== VoidReason.CreatorCancelled || origin === Origin.House;
}

/** What a finalized campaign returns of `parts`: nothing in a Split, the pot part otherwise, Brot's too when
 * `brotPartReturns` (`prize_return`). `BadAccountData` for a campaign with no settle mode, as the program reads it. */
export function prizeReturn(
  mode: SettleMode,
  origin: Origin,
  outcome: Outcome,
  reason: VoidReason,
  parts: PrizeParts,
): PrizeParts {
  switch (mode) {
    case SettleMode.Split:
      return { pot: 0n, brot: 0n };
    case SettleMode.OneSided:
      return { pot: parts.pot, brot: 0n };
    case SettleMode.Refund:
      return { pot: parts.pot, brot: brotPartReturns(origin, outcome, reason) ? parts.brot : 0n };
    default:
      return refuse("BadAccountData");
  }
}

/** What `settle_sponsor_prize` sends the sponsor of `p` from the vault of campaign `c` (the account's own lamports, its
 * rent, come back besides): the pot part, Brot's part, and their sum, the event's `prize_returned`. `NotFinalized`
 * before the campaign is Settling or Settled, the program's check before the rule. */
export function sponsorPrizeReturnOf(c: Campaign, p: PrizeSponsor): PrizeParts & { total: bigint } {
  if (c.status !== Status.Settling && c.status !== Status.Settled) return refuse("NotFinalized");
  const parts = { pot: p.prizeLamports, brot: p.brotLamports };
  const back = prizeReturn(c.settleMode, c.origin, c.outcome, c.voidReason, parts);
  return { ...back, total: toU64(back.pot + back.brot) };
}
