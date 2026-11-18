/**
 * Purpose: the program's events: each name with its discriminator and the Codama decoder of its
 *          payload, and the decoding of one event's inner-instruction data `[0xFF, discriminator,
 *          payload]` (TP 3.4.14). Mirrors programs/brot-markets/src/events.rs and events/*.rs.
 * Version: 0.2.5 (Sprint 44: 45 to 65, the question expansion's, and the devnet build's wider `ConfigChanged`; 0.2.4,
 *          Sprint 43: 43 `PoolWindowTracked` and 44 `PoolWindowClosed`, the pool-price kind's window; 0.2.3,
 *          Sprint 30: 31 to 36, the Fornada, with a `seq` per Fornada (`eventFornada`); 0.2.2, Sprint 29b: 42
 *          `EscrowReleased`; 0.2.1, Sprint 29: 40 `PayoutReserved` and 41 `TokenFeesSwept`; 0.2.0, Sprint 23's scaffold:
 *          23 to 30; 37 to 39 stay with the Fornada, unused)
 * Sprint:  05 (SDK); the scaffold of Sprints 14–15 (2026-10-13) appends discriminators 18 to 22; 23; 29; 29b; 43
 *
 * The IDL carries each event as a type but not its discriminator, so the table below is written by
 * hand; tests/sdk/contract-events.test.ts reads every `impl Event for X { const DISCRIMINATOR: u8 = n }` in
 * the program's source and compares, and checks each decoder's size against the Rust `zero_copy!`.
 * Discriminators are positional in the program: appended, never reused.
 */
import type { FixedSizeDecoder } from "@solana/kit";

import * as T from "../idl/generated/types";
import { EVENT_IX_TAG } from "./constants";

/** Every event's payload type, by name. */
export type EventPayloads = {
  ConfigInitialized: T.ConfigInitialized;
  /** The devnet build's carries the formats section after the 735 bytes (Sprint 44); the mainnet build's does not. */
  ConfigChanged: T.ConfigChanged & { formats?: T.FormatsSection };
  EntriesPaused: T.EntriesPaused;
  EntriesResumed: T.EntriesResumed;
  CampaignOpened: T.CampaignOpened;
  EntryAdded: T.EntryAdded;
  CampaignResolved: T.CampaignResolved;
  ResultConfirmed: T.ResultConfirmed;
  CampaignVoided: T.CampaignVoided;
  ContestOpened: T.ContestOpened;
  CampaignFinalized: T.CampaignFinalized;
  EntrySettled: T.EntrySettled;
  CreatorShareSettled: T.CreatorShareSettled;
  FeeCollected: T.FeeCollected;
  PrizeSettled: T.PrizeSettled;
  CampaignClosed: T.CampaignClosed;
  FeesSwept: T.FeesSwept;
  LateTallied: T.LateTallied;
  ReferralLinked: T.ReferralLinked;
  CampaignReread: T.CampaignReread;
  ContestClosed: T.ContestClosed;
  SealedFeeHeld: T.SealedFeeHeld;
  SealedFeeSettled: T.SealedFeeSettled;
  CreditsSet: T.CreditsSet;
  CreditsClosed: T.CreditsClosed;
  CampaignCancelled: T.CampaignCancelled;
  SponsorPrizeAdded: T.SponsorPrizeAdded;
  SponsorPrizeSettled: T.SponsorPrizeSettled;
  VoucherLoaded: T.VoucherLoaded;
  VoucherUsed: T.VoucherUsed;
  VoucherReclaimed: T.VoucherReclaimed;
  PayoutReserved: T.PayoutReserved;
  TokenFeesSwept: T.TokenFeesSwept;
  EscrowReleased: T.EscrowReleased;
  FornadaCreated: T.FornadaCreated;
  TicketBought: T.TicketBought;
  FornadaLegsRecorded: T.FornadaLegsRecorded;
  FornadaSettled: T.FornadaSettled;
  TicketSettled: T.TicketSettled;
  FornadaClosed: T.FornadaClosed;
  PoolWindowTracked: T.PoolWindowTracked;
  PoolWindowClosed: T.PoolWindowClosed;
  CakeCreated: T.CakeCreated;
  CakeReleased: T.CakeReleased;
  PotOpened: T.PotOpened;
  PotJoined: T.PotJoined;
  PotPrizeAdded: T.PotPrizeAdded;
  CakeRecorded: T.CakeRecorded;
  CakeResolved: T.CakeResolved;
  PotConfirmed: T.PotConfirmed;
  PotVoided: T.PotVoided;
  PotContestOpened: T.PotContestOpened;
  PotReread: T.PotReread;
  PotContestDecided: T.PotContestDecided;
  PotTallied: T.PotTallied;
  PotFinalized: T.PotFinalized;
  PotEntrySettled: T.PotEntrySettled;
  PotFeeCollected: T.PotFeeCollected;
  PotCreatorShareSettled: T.PotCreatorShareSettled;
  PotPrizeSettled: T.PotPrizeSettled;
  PotClosed: T.PotClosed;
  PotCancelled: T.PotCancelled;
  LedgerRulesSet: T.LedgerRulesSet;
};

export type EventName = keyof EventPayloads;

/** One decoded event: its name and payload, typed together. */
export type BrotEvent = { [N in EventName]: { name: N; discriminator: number; data: EventPayloads[N] } }[EventName];

type Entry<N extends EventName> = { name: N; discriminator: number; decoder: FixedSizeDecoder<EventPayloads[N]> };
const entry = <N extends EventName>(name: N, discriminator: number, decoder: FixedSizeDecoder<EventPayloads[N]>) =>
  ({ name, discriminator, decoder }) as Entry<N>;

/** The events in discriminator order (events.rs and events/*.rs). */
export const EVENTS: readonly Entry<EventName>[] = [
  entry("ConfigInitialized", 0, T.getConfigInitializedDecoder()),
  entry("ConfigChanged", 1, T.getConfigChangedDecoder()),
  entry("EntriesPaused", 2, T.getEntriesPausedDecoder()),
  entry("EntriesResumed", 3, T.getEntriesResumedDecoder()),
  entry("CampaignOpened", 4, T.getCampaignOpenedDecoder()),
  entry("EntryAdded", 5, T.getEntryAddedDecoder()),
  entry("CampaignResolved", 6, T.getCampaignResolvedDecoder()),
  entry("ResultConfirmed", 7, T.getResultConfirmedDecoder()),
  entry("CampaignVoided", 8, T.getCampaignVoidedDecoder()),
  entry("ContestOpened", 9, T.getContestOpenedDecoder()),
  entry("CampaignFinalized", 10, T.getCampaignFinalizedDecoder()),
  entry("EntrySettled", 11, T.getEntrySettledDecoder()),
  entry("CreatorShareSettled", 12, T.getCreatorShareSettledDecoder()),
  entry("FeeCollected", 13, T.getFeeCollectedDecoder()),
  entry("PrizeSettled", 14, T.getPrizeSettledDecoder()),
  entry("CampaignClosed", 15, T.getCampaignClosedDecoder()),
  entry("FeesSwept", 16, T.getFeesSweptDecoder()),
  entry("LateTallied", 17, T.getLateTalliedDecoder()),
  entry("ReferralLinked", 18, T.getReferralLinkedDecoder()),
  entry("CampaignReread", 19, T.getCampaignRereadDecoder()),
  entry("ContestClosed", 20, T.getContestClosedDecoder()),
  entry("SealedFeeHeld", 21, T.getSealedFeeHeldDecoder()),
  entry("SealedFeeSettled", 22, T.getSealedFeeSettledDecoder()),
  entry("CreditsSet", 23, T.getCreditsSetDecoder()),
  entry("CreditsClosed", 24, T.getCreditsClosedDecoder()),
  entry("CampaignCancelled", 25, T.getCampaignCancelledDecoder()),
  entry("SponsorPrizeAdded", 26, T.getSponsorPrizeAddedDecoder()),
  entry("SponsorPrizeSettled", 27, T.getSponsorPrizeSettledDecoder()),
  entry("VoucherLoaded", 28, T.getVoucherLoadedDecoder()),
  entry("VoucherUsed", 29, T.getVoucherUsedDecoder()),
  entry("VoucherReclaimed", 30, T.getVoucherReclaimedDecoder()),
  // V1 (Sprint 30): the Fornada, each with the Fornada and a `seq` of its own; 37 to 39 stay unused.
  entry("FornadaCreated", 31, T.getFornadaCreatedDecoder()),
  entry("TicketBought", 32, T.getTicketBoughtDecoder()),
  entry("FornadaLegsRecorded", 33, T.getFornadaLegsRecordedDecoder()),
  entry("FornadaSettled", 34, T.getFornadaSettledDecoder()),
  entry("TicketSettled", 35, T.getTicketSettledDecoder()),
  entry("FornadaClosed", 36, T.getFornadaClosedDecoder()),
  // V1 (Sprint 29): a USDC payout held back, and the fee vault's USDC swept.
  entry("PayoutReserved", 40, T.getPayoutReservedDecoder()),
  entry("TokenFeesSwept", 41, T.getTokenFeesSweptDecoder()),
  // V1 (Sprint 29b): an escrow paid to its recipient's ATA and closed.
  entry("EscrowReleased", 42, T.getEscrowReleasedDecoder()),
  // Sprint 43: a pool-price campaign's window tracked (with the campaign's `seq`), and closed (no `seq`: it may
  // follow `CampaignClosed`).
  entry("PoolWindowTracked", 43, T.getPoolWindowTrackedDecoder()),
  entry("PoolWindowClosed", 44, T.getPoolWindowClosedDecoder()),
  // Sprint 44: the question expansion's, 45 to 65 (QUESTION-FORMATS-SPEC section 9), the devnet build's only; nothing
  // emits them until their sprints.
  entry("CakeCreated", 45, T.getCakeCreatedDecoder()),
  entry("CakeReleased", 46, T.getCakeReleasedDecoder()),
  entry("PotOpened", 47, T.getPotOpenedDecoder()),
  entry("PotJoined", 48, T.getPotJoinedDecoder()),
  entry("PotPrizeAdded", 49, T.getPotPrizeAddedDecoder()),
  entry("CakeRecorded", 50, T.getCakeRecordedDecoder()),
  entry("CakeResolved", 51, T.getCakeResolvedDecoder()),
  entry("PotConfirmed", 52, T.getPotConfirmedDecoder()),
  entry("PotVoided", 53, T.getPotVoidedDecoder()),
  entry("PotContestOpened", 54, T.getPotContestOpenedDecoder()),
  entry("PotReread", 55, T.getPotRereadDecoder()),
  entry("PotContestDecided", 56, T.getPotContestDecidedDecoder()),
  entry("PotTallied", 57, T.getPotTalliedDecoder()),
  entry("PotFinalized", 58, T.getPotFinalizedDecoder()),
  entry("PotEntrySettled", 59, T.getPotEntrySettledDecoder()),
  entry("PotFeeCollected", 60, T.getPotFeeCollectedDecoder()),
  entry("PotCreatorShareSettled", 61, T.getPotCreatorShareSettledDecoder()),
  entry("PotPrizeSettled", 62, T.getPotPrizeSettledDecoder()),
  entry("PotClosed", 63, T.getPotClosedDecoder()),
  entry("PotCancelled", 64, T.getPotCancelledDecoder()),
  entry("LedgerRulesSet", 65, T.getLedgerRulesSetDecoder()),
];

const BY_DISCRIMINATOR: ReadonlyMap<number, Entry<EventName>> = new Map(EVENTS.map((e) => [e.discriminator, e]));

/**
 * The devnet build's `ConfigChanged` (Sprint 44, QUESTION-FORMATS-SPEC section 9): the 735 bytes of every build, then
 * the config's formats section, under the same discriminator. Its size names the build; both decode.
 */
const CONFIG_CHANGED_WITH_FORMATS = T.getConfigChangedWithFormatsDecoder();

/** The largest event's inner-instruction data, tag and discriminator included. */
export const MAX_EVENT_DATA =
  2 + Math.max(CONFIG_CHANGED_WITH_FORMATS.fixedSize, ...EVENTS.map((e) => e.decoder.fixedSize));

/**
 * The event in an inner instruction's data: `[0xFF, discriminator, payload]`, the payload exactly the
 * event's size. `null` for anything else (another tag, an unknown discriminator, a wrong length): a
 * byte string that is not exactly an event of this program is never read as one.
 */
export function decodeEventData(data: Uint8Array): BrotEvent | null {
  if (data.length < 2 || data[0] !== EVENT_IX_TAG) return null;
  const found = BY_DISCRIMINATOR.get(data[1]);
  if (found?.name === "ConfigChanged" && data.length === 2 + CONFIG_CHANGED_WITH_FORMATS.fixedSize) {
    const { base, formats } = CONFIG_CHANGED_WITH_FORMATS.decode(data, 2);
    return { name: "ConfigChanged", discriminator: found.discriminator, data: { ...base, formats } };
  }
  if (!found || data.length !== 2 + found.decoder.fixedSize) return null;
  return { name: found.name, discriminator: found.discriminator, data: found.decoder.decode(data, 2) } as BrotEvent;
}

/** The campaign an event belongs to, for the campaign-scoped events (all but config, pause, sweep and referral). */
export function eventCampaign(event: BrotEvent): string | null {
  const data = event.data as { campaign?: string };
  return typeof data.campaign === "string" ? data.campaign : null;
}

/** The Fornada a Fornada event (31 to 36, Sprint 30) belongs to; `null` for every other event. */
export function eventFornada(event: BrotEvent): string | null {
  const data = event.data as { fornada?: string };
  return event.discriminator >= 31 && event.discriminator <= 36 && typeof data.fornada === "string"
    ? data.fornada
    : null;
}

/**
 * The event's `seq` (contiguous per campaign from 0, X0.4), for the campaign-scoped events; a Fornada's events carry a
 * `seq` of their own, contiguous per Fornada (`eventFornada`).
 */
export function eventSeq(event: BrotEvent): bigint | null {
  const data = event.data as { seq?: bigint };
  return typeof data.seq === "bigint" ? data.seq : null;
}
