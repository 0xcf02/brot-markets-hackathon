/**
 * Purpose: which row of the opening's checks (TP 3.4.10) each refusal belongs to, so a preview can say
 *          "row 7: the price moved past your maximum" next to the program's own message.
 * Version: 0.1.3 (Sprint 45: P-1c's window with row 5; 0.1.2, Sprint 44: the retired check-in mirror's three refusals
 *          out; 0.1.1, Sprint 24: the tier, the run-time schedule rule and the duplicate question; 6053 retired)
 * Sprint:  05 (SDK); 24; 44; 45
 *
 * Kinds 9 and 10's refusals (`FormatsSectionUnset`, `SourceNotPublic`, `ClockScheduleUnknown`, `AnswerCertainAtBirth`,
 * `AnswerImpossibleAtBirth`) have no row yet [REC, Sprint 46]: a row is what the creation box words a refusal by, and
 * the box offers neither kind; the sprint that opens them there gives them rows and words together.
 *
 * Errors the readers share across kinds (owner, layout, feed) are rows 2 and 4 of the metric account;
 * the SOL/USD slot's are row 7's own codes (Sprint 02 review). An error not listed has no row.
 */
import type { BrotErrorName } from "../errors";

const ROWS: Partial<Record<BrotErrorName, number>> = {
  UnknownReaderKind: 1,
  ReaderKindNotOpen: 1,
  ReaderWrongOwner: 2,
  ReaderBadLayout: 2,
  MetricAccountMismatch: 2,
  MintAuthorityLive: 2,
  StakePoolNotUpdating: 2,
  CurveHasTransferHook: 2,
  CurveConfigMismatch: 2,
  CurveNotInSol: 2,
  CurveTooSmall: 2,
  TargetAlreadyTouched: 3,
  TargetTooClose: 3,
  TargetUnreachable: 3,
  TargetNotThreshold: 3,
  // Sprint 44: kind 6's three (6285 to 6287) stay numbered, but no opening returns them since its reader went.
  FeedNotOnList: 4,
  PriceNotFullyVerified: 4,
  PriceWrongFeed: 4,
  PriceStale: 4,
  PriceConfidenceTooWide: 4,
  PriceNonPositive: 4,
  InvalidDirection: 4,
  DurationTooShort: 5,
  DurationTooLong: 5,
  ScheduleOutOfRange: 5,
  // Sprint 45 (P-1c): the program checks the weekday window with row 5's schedule, before the reader's rows.
  OutsideMarketWindow: 5,
  TierUnknown: 7,
  DuplicateQuestion: 10,
  EpochAlreadyStarted: 5,
  EpochAfterDeadline: 5,
  UnusedArgumentNotZero: 9,
  BadInstructionData: 9,
  OpeningAboveMaxLamports: 7,
  SolUsdAccountMismatch: 7,
  SolUsdStale: 7,
  SolUsdConfidenceTooWide: 7,
  SolUsdPriceNonPositive: 7,
  PriceExponentOutOfRange: 7,
  SolUsdWrongOwner: 7,
  SolUsdBadLayout: 7,
  SolUsdNotFullyVerified: 7,
  SolUsdWrongFeed: 7,
  OpenWhilePaused: 8,
  CreationParamsChanged: 8,
  AlreadyInitialized: 10,
};

/** The row of TP 3.4.10 a refusal of `user_open_campaign` belongs to, or `null`. */
export const rowOf = (errorName: BrotErrorName): number | null => ROWS[errorName] ?? null;
