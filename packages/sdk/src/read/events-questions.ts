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

type Row = { [N in keyof QuestionEventPayloads]: readonly [N, number, FixedSizeDecoder<QuestionEventPayloads[N]>] };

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
