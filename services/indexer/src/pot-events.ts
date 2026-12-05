/**
 * Purpose: a pot's events as the indexer and the read API read them (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2 and 9;
 *          Sprint 50, lane qs), pure. Events 47 to 49 and 52 to 64 name their pot and carry its `seq`; a pot's Cake
 *          shares that `seq` (the Pot is writable in `cake_record` and `cake_resolve`), so `CakeRecorded` (50) and
 *          `CakeResolved` (51) of a pot's Cake, which lies at `["pot_cake", pot]` and names the pot as its `owner`, belong
 *          to the pot too: the ingest stores them under the pot (`events.subject`), with no campaign, so a pot and its
 *          Cake are one gap check. A kind 19 Cake keeps its own `seq` and its own place (cake-events.ts). A pot's Cake has
 *          no `CakeCreated` and no `cake_create`: `PotOpened` is its birth. The pot's address is reused by the same
 *          question after a close, so `withoutHouseDemoPots` and every reader split an address at each `PotOpened`.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the pot)
 */
import type { BrotEvent, DecodedEvent } from "@brot/sdk/read";

/** The program's own events a pot shares with the campaigns: a held payout (`PayoutReserved`, pot-reserved.ts). */
export const POT_SHARED = ["PayoutReserved"] as const;

export const POT_EVENTS = [
  ...["PotOpened", "PotJoined", "PotPrizeAdded", "PotConfirmed", "PotVoided", "PotContestOpened", "PotReread"],
  ...["PotContestDecided", "PotTallied", "PotFinalized", "PotEntrySettled", "PotFeeCollected"],
  ...["PotCreatorShareSettled", "PotPrizeSettled", "PotClosed", "PotCancelled"],
] as const;
export type PotOpenedEvent = Extract<DecodedEvent, { name: "PotOpened" }>;

/** A pot event: one of the sixteen of `POT_EVENTS`, each of which names its `pot` first. */
export const isPotEvent = (event: BrotEvent): boolean => (POT_EVENTS as readonly string[]).includes(event.name);

/**
 * The pot an event belongs to: its `pot`, the `owner` of a `CakeRecorded` or `CakeResolved` of a pot's Cake (the
 * Cake address is in `potCakes`), or the `campaign` of a `PayoutReserved` that names a pot (in `reserved`); null
 * for any other event.
 */
export function potOf(
  event: BrotEvent,
  potCakes: ReadonlySet<string> = new Set(),
  reserved: ReadonlySet<string> = new Set(),
): string | null {
  if (isPotEvent(event)) return (event.data as { pot: string }).pot;
  if (event.name === "PayoutReserved") return reserved.has(event.data.campaign) ? event.data.campaign : null;
  const cakes = event.name === "CakeRecorded" || event.name === "CakeResolved";
  return cakes && potCakes.has(event.data.cake) ? event.data.owner : null;
}

/** An event's order inside its pot's opening: the contiguous `seq` the program counts. */
export const potSeq = (event: DecodedEvent): bigint => (event.data as { seq?: bigint }).seq ?? -1n;
