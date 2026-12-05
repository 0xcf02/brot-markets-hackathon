/**
 * Purpose: the question expansion's events, 45 to 65 (QUESTION-FORMATS-SPEC 1.0.2 section 9): each name with its
 *          discriminator and the Codama decoder of its payload, for ./events.ts's table. The devnet build's only;
 *          nothing emits them until their sprints. Mirrors programs/brot-markets/src/events/{cake,pot,pot_review,
 *          pot_settle,pot_payout,ledger}.rs; tests/sdk/contract-events.test.ts checks both.
 * Version: 0.1.0
 * Sprint:  44 (the question expansion's scaffold; moved out of ./events.ts in its fix round)
 */
import type { FixedSizeDecoder } from "@solana/kit";

import * as T from "../idl/generated/types";

/** The expansion's payload types, by name. */
export type QuestionEventPayloads = {
  CakeCreated: T.CakeCreated;
  CakeReleased: T.CakeReleased;
  PotOpened: T.PotOpened;
  PotJoined: T.PotJoined;
  PotPrizeAdded: T.PotPrizeAdded;
  /** Three lengths: 495 bytes (since Sprint 55) with an R3 post's data hash and crossing slot, 455 (since Sprint 51) without them (zero), 447 before Sprint 51, where `bookClosesAt` is `null`. */
  CakeRecorded: Omit<T.CakeRecorded, "bookClosesAt"> & { bookClosesAt: bigint | null };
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

type Row = { [N in keyof QuestionEventPayloads]: readonly [N, number, FixedSizeDecoder<QuestionEventPayloads[N]>] };

/**
 * `CakeRecorded` before Sprint 51: the 447 bytes without `book_closes_at` (the Codama decoder is the 455-byte one). Written by hand beside the
 * table, never in `idl/generated`, as `ConfigChanged`'s two lengths are; a decoded old event has `bookClosesAt: null`. Its fields are the
 * generated decoder's, read in the same order, so a layout change of the first 447 bytes is caught by the contract test.
 */
const CAKE_RECORDED_NEW = T.getCakeRecordedDecoder();
export const CAKE_RECORDED_OLD_SIZE = CAKE_RECORDED_NEW.fixedSize - 48;
/** The 455-byte `CakeRecorded` of Sprints 51 to 54: no `data_hash` and `crossing_slot`, read as zero. */
export const CAKE_RECORDED_MID_SIZE = CAKE_RECORDED_NEW.fixedSize - 40;
export const CAKE_RECORDED_MID: FixedSizeDecoder<QuestionEventPayloads["CakeRecorded"]> = {
  fixedSize: CAKE_RECORDED_MID_SIZE,
  read(bytes, offset) {
    const padded = new Uint8Array(CAKE_RECORDED_NEW.fixedSize);
    padded.set(bytes.subarray(offset, offset + CAKE_RECORDED_MID_SIZE));
    const [value] = CAKE_RECORDED_NEW.read(padded, 0);
    return [value, offset + CAKE_RECORDED_MID_SIZE];
  },
  decode(bytes, offset = 0) {
    return this.read(bytes, offset)[0];
  },
};
export const CAKE_RECORDED_OLD: FixedSizeDecoder<QuestionEventPayloads["CakeRecorded"]> = {
  fixedSize: CAKE_RECORDED_OLD_SIZE,
  read(bytes, offset) {
    // The 495-byte decoder over the old bytes plus zero bytes: the same fields in the same order, the last three unread.
    const padded = new Uint8Array(CAKE_RECORDED_NEW.fixedSize);
    padded.set(bytes.subarray(offset, offset + CAKE_RECORDED_OLD_SIZE));
    const [value] = CAKE_RECORDED_NEW.read(padded, 0);
    return [{ ...value, bookClosesAt: null }, offset + CAKE_RECORDED_OLD_SIZE];
  },
  decode(bytes, offset = 0) {
    return this.read(bytes, offset)[0];
  },
};

/** 45 to 65, in discriminator order. */
export const QUESTION_EVENTS: readonly Row[keyof QuestionEventPayloads][] = [
  ["CakeCreated", 45, T.getCakeCreatedDecoder()],
  ["CakeReleased", 46, T.getCakeReleasedDecoder()],
  ["PotOpened", 47, T.getPotOpenedDecoder()],
  ["PotJoined", 48, T.getPotJoinedDecoder()],
  ["PotPrizeAdded", 49, T.getPotPrizeAddedDecoder()],
  ["CakeRecorded", 50, T.getCakeRecordedDecoder()],
  ["CakeResolved", 51, T.getCakeResolvedDecoder()],
  ["PotConfirmed", 52, T.getPotConfirmedDecoder()],
  ["PotVoided", 53, T.getPotVoidedDecoder()],
  ["PotContestOpened", 54, T.getPotContestOpenedDecoder()],
  ["PotReread", 55, T.getPotRereadDecoder()],
  ["PotContestDecided", 56, T.getPotContestDecidedDecoder()],
  ["PotTallied", 57, T.getPotTalliedDecoder()],
  ["PotFinalized", 58, T.getPotFinalizedDecoder()],
  ["PotEntrySettled", 59, T.getPotEntrySettledDecoder()],
  ["PotFeeCollected", 60, T.getPotFeeCollectedDecoder()],
  ["PotCreatorShareSettled", 61, T.getPotCreatorShareSettledDecoder()],
  ["PotPrizeSettled", 62, T.getPotPrizeSettledDecoder()],
  ["PotClosed", 63, T.getPotClosedDecoder()],
  ["PotCancelled", 64, T.getPotCancelledDecoder()],
  ["LedgerRulesSet", 65, T.getLedgerRulesSetDecoder()],
];
