/**
 * Purpose: the cancel line of a kind 19 campaign (Sprint 47's brief; QUESTION-FORMATS-SPEC 1.0.3 sections 3.4 and 7.10):
 *          before a creator cancels an empty kind 19 campaign whose resolution would void as a house failure, one line
 *          says that resolving returns the opening fee and cancelling does not. A creator's cancel records
 *          `CreatorCancelled`, an outside cause that keeps the fee (`creator_cancel_campaign`); a house-failure void
 *          returns it (P-1: every kind 19 campaign holds byte 1).
 * Version: 0.1.2 (the train's fix round: no line on a campaign with no opening fee; 0.1.1, the fix round: a lapsed record window, through the SDK's mirror of `judge`)
 * Sprint:  47 (lane qw: the Cake and kind 19)
 *
 * "Would void" is what `cake_resolve` would record now (the SDK's `cakeVoidNow`, a mirror of outcome.rs `judge`): a
 * Cake voided with its reason; on one still open, the 30-day backstop, a stale price record (`StaleFeed`), a changed
 * exponent (`ExponentChanged`), or a record whose window has lapsed (`MissedWindow`, the fix round's item 8).
 */
import { cakeVoidNow, campaignVoidClass, Origin, ReaderKind, type Cake, type Campaign } from "@brot/sdk/read";

/** Whether a kind 19 campaign's cancel would keep a fee its resolution returns (the line's condition). */
export function cancelKeepsReturnedFee(
  campaign: Pick<Campaign, "kind" | "reserved"> & Partial<Pick<Campaign, "origin" | "openingFeeLamports">>,
  cake: Cake | null,
  /** The chain's time: a record window lapsed by now is a void already certain (item 8); without it, marks only. */
  chain?: { unixTimestamp: bigint; epoch: bigint },
): boolean {
  if (campaign.kind !== ReaderKind.CakeAnswer || cake === null) return false;
  // A campaign that holds no opening fee (the house's) has none to return, whatever the class of its void (D54-13).
  if (campaign.openingFeeLamports !== undefined && BigInt(campaign.openingFeeLamports) === 0n) return false;
  const reason = chain ? cakeVoidNow(cake, chain.unixTimestamp, chain.epoch) : cakeVoidNow(cake, 0n, 0n);
  if (reason === null) return false;
  return (
    campaignVoidClass({
      kind: campaign.kind,
      voidReason: reason,
      reserved: campaign.reserved,
      origin: campaign.origin ?? Origin.Paid,
    }) === "HouseFailure"
  );
}
