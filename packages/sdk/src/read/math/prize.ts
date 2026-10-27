/**
 * Purpose: the rules of an added prize (V5-PROGRAM-SPEC 1.0.5 section 5.5, I17): its split at the campaign's copied
 *          `sponsor_prize_bps`, and what a finalized campaign returns of it to its sponsor under its settle mode,
 *          outcome and void reason; and what `settle_sponsor_prize` will pay a stored `PrizeSponsor`. Mirrors
 *          programs/brot-markets/src/instructions/prizes/rules.rs.
 * Version: 0.0.1
 * Sprint:  26 (sponsorship by added prizes)
 *
 * Brot's part is held in the campaign's vault until close [FD 2026-10-27]: it returns with the pot part on every void
 * but a creator's cancel, and close moves it to the fee vault otherwise. Nothing here moves money: the program does.
 */
import type { Campaign, PrizeSponsor } from "../../idl/generated/accounts";
import { Outcome, SettleMode, VoidReason } from "../../idl/generated/types";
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

/** Brot's part returns on a void, but not on a creator's cancel (`brot_part_returns`). */
export const brotPartReturns = (outcome: Outcome, reason: VoidReason): boolean =>
  outcome === Outcome.Void && reason !== VoidReason.None && reason !== VoidReason.CreatorCancelled;

/** What a finalized campaign returns of `parts`: nothing in a Split, the pot part otherwise, Brot's too on a void
 * that returns it (`prize_return`). `NotFinalized` while the campaign has no settle mode. */
export function prizeReturn(mode: SettleMode, outcome: Outcome, reason: VoidReason, parts: PrizeParts): PrizeParts {
  switch (mode) {
    case SettleMode.Split:
      return { pot: 0n, brot: 0n };
    case SettleMode.OneSided:
      return { pot: parts.pot, brot: 0n };
    case SettleMode.Refund:
      return { pot: parts.pot, brot: brotPartReturns(outcome, reason) ? parts.brot : 0n };
    default:
      return refuse("NotFinalized");
  }
}

/** What `settle_sponsor_prize` sends the sponsor of `p` from the vault of the finalized campaign `c` (the account's own
 * lamports, its rent, come back besides): the pot part, Brot's part, and their sum, the event's `prize_returned`. */
export function sponsorPrizeReturnOf(c: Campaign, p: PrizeSponsor): PrizeParts & { total: bigint } {
  const back = prizeReturn(c.settleMode, c.outcome, c.voidReason, { pot: p.prizeLamports, brot: p.brotLamports });
  return { ...back, total: toU64(back.pot + back.brot) };
}
