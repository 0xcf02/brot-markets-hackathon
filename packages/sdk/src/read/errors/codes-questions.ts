/**
 * Purpose: the question expansion's error codes (QUESTION-FORMATS-SPEC 1.0.2 section 10), 6301 to 6363, 6376 and
 *          6396 to 6400, in error.rs's order. ./codes.ts appends them to `BROT_ERROR_CODES`; tests/sdk/contract-source.test.ts
 *          and tests/brot/idl.test.ts compare the whole map with error.rs and the IDL. The devnet build returns them;
 *          the mainnet build has none of them (`question-formats`; 6396 to 6400, `ledger-post`). 6320, 6330 and 6331
 *          stay retired; each sprint names the rest of its block.
 * Version: 0.1.1 (Sprint 46's fix round, lane qp's shared commit: 6376 `ClockScheduleUnknown`, the first of kinds 9
 *          to 18's block)
 * Sprint:  44 (the question expansion's scaffold); 46
 */
export const CODES_QUESTIONS = {
  FormatNotOpen: 6301,
  SourceNotPublic: 6302,
  CakeContentInvalid: 6303,
  CakeMismatch: 6304,
  CakeNotFresh: 6305,
  CakeNotAttached: 6306,
  SubjectMismatch: 6307,
  SubjectsNotComparable: 6308,
  AnswerCertainAtBirth: 6309,
  AnswerImpossibleAtBirth: 6310,
  WindowOutOfRange: 6311,
  MarketClosedAtBirth: 6312,
  FormatsSectionUnset: 6313,
  SubjectBelowFloor: 6314,
  CakeReleaseTooSoon: 6315,
  TooFewEpochTurns: 6316,
  DegenerateQuestion: 6317,
  PriceBasketRefused: 6318,
  SubjectClosable: 6319,
  StakePoolNotUpdated: 6321,
  OutsideMarketWindow: 6322,
  AnswerOutOfRange: 6326,
  PotLocked: 6327,
  GuessOffGrid: 6328,
  GuessAlreadySet: 6329,
  OperatorCannotJoin: 6332,
  PotNotOpen: 6333,
  RecordOutOfWindow: 6346,
  RecordAlreadyMade: 6347,
  RecordIncomplete: 6348,
  TouchNotEarlier: 6349,
  CakeNotOpen: 6350,
  CakeNotReady: 6351,
  PotNotFinal: 6352,
  TouchProofStale: 6353,
  BaselineNotRecorded: 6354,
  RadiusUnconfirmed: 6361,
  RadiusRejected: 6362,
  RecountNotAllowed: 6363,
  ClockScheduleUnknown: 6376,
  NotLedgerPoster: 6396,
  LedgerRuleNotAllowed: 6397,
  LedgerRangeMismatch: 6398,
  LedgerAlreadyPosted: 6399,
  LedgerPostOutOfTime: 6400,
} as const;
