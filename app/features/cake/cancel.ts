/**
 * Purpose: the cancel line of a kind 19 campaign (Sprint 47's brief; QUESTION-FORMATS-SPEC 1.0.3 sections 3.4 and 7.10):
 *          before a creator cancels an empty kind 19 campaign whose resolution would void as a house failure, one line
 *          says that resolving returns the opening fee and cancelling does not. A creator's cancel records
 *          `CreatorCancelled`, an outside cause that keeps the fee (`creator_cancel_campaign`); a house-failure void
 *          returns it (P-1: every kind 19 campaign holds byte 1).
 * Version: 0.1.0
 * Sprint:  47 (lane qw: the Cake and kind 19)
 *
 * "Would void" is what the Cake already shows [PROP]: a Cake voided with its reason, or a Cake still open whose records
 * carry a mark `cake_resolve` voids on (a stale price record, `StaleFeed`; a changed exponent, `ExponentChanged`). A
 * record still to be missed (`MissedWindow` once its window lapses) is not foreseen: the line shows once it is.
 */
import {
  CakeState,
  cakeMarks,
  campaignVoidClass,
  ReaderKind,
  VoidReason,
  type Cake,
  type Campaign,
} from "@brot/sdk/read";

/** The void the Cake gives its campaign if it is resolved now, or `null` when it gives none it can tell yet. */
export function cakeVoidNow(cake: Pick<Cake, "state" | "voidReason" | "reserved">): VoidReason | null {
  if (cake.state === CakeState.Void) return cake.voidReason;
  if (cake.state !== CakeState.Open) return null;
  const marks = cakeMarks(cake);
  if (marks.stale !== 0) return VoidReason.StaleFeed;
  if (marks.exponentChanged !== 0) return VoidReason.ExponentChanged;
  return null;
}

/** Whether a kind 19 campaign's cancel would keep a fee its resolution returns (the line's condition). */
export function cancelKeepsReturnedFee(campaign: Pick<Campaign, "kind" | "reserved">, cake: Cake | null): boolean {
  if (campaign.kind !== ReaderKind.CakeAnswer || cake === null) return false;
  const reason = cakeVoidNow(cake);
  if (reason === null) return false;
  return campaignVoidClass({ kind: campaign.kind, voidReason: reason, reserved: campaign.reserved }) === "HouseFailure";
}
