/**
 * Purpose: the program's custom error codes by name (programs/brot-markets/src/error.rs), so a client
 *          names the exact refusal. Codes are appended there and here, never reused.
 * Version: 0.1.8 (Sprint 23 appends 6183 to 6188, the v2 config sections, and the scaffold 6189 to 6224, ./codes-v5.ts)
 * Sprint:  05 (SDK); moved from tests/brot/errors.ts, which now re-exports it; the scaffold of Sprints 14–15
 *          (2026-10-13) appends 6153 and 6160 to 6174; Sprint 16 (lane L16P) appends 6178 to 6180, (lane S8)
 *          6181 and 6182; Sprint 23 6183 to 6188
 *
 * The messages are not here: they come from the IDL (`./index.ts`), which shank-cli writes from the
 * `#[error("...")]` of each variant, so a code and its message cannot drift apart. The test
 * `tests/sdk/contract-source.test.ts` checks this map against error.rs and the IDL.
 */
import { CODES_QUESTIONS } from "./codes-questions";
import { CODES_ROLES } from "./codes-roles";
import { CODES_V5 } from "./codes-v5";

export const BROT_ERROR_CODES = {
  MathOverflow: 6000,
  ReaderWrongOwner: 6001,
  ReaderBadLayout: 6002,
  PriceNotFullyVerified: 6003,
  PriceWrongFeed: 6004,
  // The checks module
  WrongOwner: 6005,
  MissingSignature: 6006,
  NotWritable: 6007,
  WrongTag: 6008,
  WrongLength: 6009,
  PdaMismatch: 6010,
  WrongSystemProgram: 6011,
  UpgradeAuthorityMismatch: 6012,
  WrongProgramData: 6013,
  AlreadyInitialized: 6014,
  DuplicateAccount: 6015,
  WrongEventAuthority: 6016,
  WrongProgramAccount: 6017,
  WrongLayoutVersion: 6018,
  BadAccountData: 6019,
  // Instruction data
  UnknownInstruction: 6020,
  BadInstructionData: 6021,
  // Roles
  NotAdmin: 6022,
  NotTeamMember: 6023,
  NotPendingAdmin: 6024,
  NoPendingAdmin: 6025,
  // Config values
  ZeroAddress: 6026,
  TeamTooLarge: 6027,
  TeamSlotNotEmpty: 6028,
  DuplicateTeamKey: 6029,
  OpeningFeeUsdOutOfRange: 6030,
  OpeningPrizeBpsOutOfRange: 6031,
  FeeBpsAboveCeiling: 6032,
  OneSidedFeeBpsAboveCeiling: 6033,
  CreatorShareBpsAboveCeiling: 6034,
  MaxOpenCampaignsOutOfRange: 6035,
  MinEntryOutOfRange: 6036,
  SolUsdFeedIdZero: 6037,
  MaxPriceAgeOutOfRange: 6038,
  MaxPriceConfOutOfRange: 6039,
  CampaignMaxAgeOutOfRange: 6040,
  // The pause
  AlreadyPaused: 6041,
  NotPaused: 6042,
  // Opening: the rows of TP section 3.4.10
  UnknownReaderKind: 6043,
  ReaderKindNotOpen: 6044,
  MetricAccountMismatch: 6045,
  TargetAlreadyTouched: 6046,
  PriceStale: 6047,
  PriceConfidenceTooWide: 6048,
  PriceNonPositive: 6049,
  InvalidDirection: 6050,
  DurationTooShort: 6051,
  DurationTooLong: 6052,
  OpeningUsdBelowFee: 6053,
  OpeningAboveMaxLamports: 6054,
  SolUsdAccountMismatch: 6055,
  SolUsdStale: 6056,
  SolUsdConfidenceTooWide: 6057,
  SolUsdPriceNonPositive: 6058,
  PriceExponentOutOfRange: 6059,
  OpenWhilePaused: 6060,
  TooManyOpenCampaigns: 6061,
  // Joining
  CampaignNotOpen: 6062,
  EntriesClosed: 6063,
  JoinWhilePaused: 6064,
  EntryBelowMinimum: 6065,
  EntryTotalMismatch: 6066,
  ReturnBelowMinimum: 6067,
  InvalidSide: 6068,
  EntryMismatch: 6069,
  // Readers
  ReaderNotReady: 6070,
  // Sprint 03: resolution, the join lock and the other four kinds
  ResolveNotTopLevel: 6071,
  NotResolvableYet: 6072,
  OutcomeKnowable: 6073,
  MintAuthorityLive: 6074,
  TargetTooClose: 6075,
  TargetUnreachable: 6076,
  UnusedArgumentNotZero: 6077,
  EpochAlreadyStarted: 6078,
  EpochAfterDeadline: 6079,
  StakePoolNotUpdating: 6080,
  PriceExponentChanged: 6081,
  JoinPriceStale: 6082,
  ProofOutsideWindow: 6083,
  ProofStale: 6084,
  ProofDoesNotTouch: 6085,
  SolUsdWrongOwner: 6086,
  SolUsdBadLayout: 6087,
  SolUsdNotFullyVerified: 6088,
  SolUsdWrongFeed: 6089,
  CreationParamsChanged: 6090,
  // New codes are appended here, numbered from 6091, as in error.rs.
  // Sprint 04 contract freeze: lanes A to H, from 6091 (error.rs)
  TeamKeyOutsideReview: 6091,
  OutsideReviewWindow: 6092,
  AutomaticVoidNotInvertible: 6093,
  VoidReasonNotForTeam: 6094,
  ContestOutsideReview: 6095,
  ContestExitDisabled: 6096,
  TeamVoidNotAutomatic: 6097,
  InvariantViolated: 6101,
  SnapshotInconsistent: 6102,
  NotFinalized: 6106,
  AlreadySettled: 6107,
  WrongBaker: 6108,
  CreatorShareNotDue: 6109,
  WrongCreator: 6110,
  ReserveNotClaimable: 6111,
  PayoutExceedsSnapshot: 6112,
  EntryNotOnCampaign: 6113,
  NotTallied: 6114,
  NoProofTime: 6115,
  CampaignNotInReview: 6116,
  ReviewNotEnded: 6117,
  CampaignNotSettled: 6121,
  FeeRecipientIsFeeVault: 6122,
  NothingToSweep: 6123,
  AlreadyClosed: 6124,
  FeeAlreadyCollected: 6125,
  PrizeAlreadySettled: 6126,
  AccountNotEmpty: 6127,
  RentPayerNotStored: 6128,
  FeeRecipientMismatch: 6129,
  OneSidedFeesNotRecorded: 6130,
  JoinBufferRefused: 6131,
  BelowCampaignMinEntry: 6132,
  JoinAccountsMismatch: 6133,
  TallyNotReady: 6134,
  EntryAlreadyTallied: 6135,
  FeedNotOnList: 6141,
  IllegalTransition: 6146,
  CutoffNotMovable: 6147,
  // The sixth kind, `DbcGraduated` (error.rs, from 6148)
  CurveHasTransferHook: 6148,
  CurveConfigMismatch: 6149,
  CurveNotInSol: 6150,
  CurveTooSmall: 6151,
  TargetNotThreshold: 6152,
  // Sprint 14, referral (error.rs, from 6153)
  InvalidReferrer: 6153,
  // Sprint 14, the dispute (error.rs, from 6160)
  NotContested: 6160,
  WrongContestStage: 6161,
  ContestDeadlinePassed: 6162,
  ContestNotLapsed: 6163,
  InvalidContestDecision: 6164,
  RereadNotTopLevel: 6165,
  // Sprint 15, the sealed entry (error.rs, from 6170)
  SealedEntryBelowFloor: 6170,
  SealedEntryAboveMaxLamports: 6171,
  SealedFeesOpen: 6172,
  SealedFeeMismatch: 6173,
  WrongSponsor: 6174,
  ConfirmWithVoidReason: 6175,
  RereadBeforeTimelock: 6176,
  ContestAlreadyOpen: 6177,
  // Sprint 16, the pre-freeze hardening (error.rs, from 6178)
  CutoffNotFinal: 6178,
  PaidOutAboveSnapshot: 6179,
  EntryPayoutAboveShare: 6180,
  // Sprint 16, the third review's S-8
  RefundPayoutAboveEntry: 6181,
  OneSidedPayoutNotExact: 6182,
  // Sprint 23, the v2 config sections (V5-PROGRAM-SPEC section 7, "Configuration"; only what the setters raise)
  TierUnknown: 6183,
  TierPriceOutOfRange: 6184,
  TierPrizeOutOfRange: 6185,
  TierShareAboveCeiling: 6186,
  ScheduleOutOfRange: 6187,
  LimitOutOfRange: 6188,
  // The scaffold after gate G0 (V5-PROGRAM-SPEC section 7)
  ...CODES_V5,
  ...CODES_QUESTIONS,
  // Sprint 57: rule 3's 6403 to 6408, and Sprint 58's 6411 (the team-act lock), last in error.rs.
  ...CODES_ROLES,
} as const;

/** The name of a program error, as error.rs and the IDL spell it. */
export type BrotErrorName = keyof typeof BROT_ERROR_CODES;
