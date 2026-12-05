/**
 * Purpose: the scaffold's error codes, 6189 to 6224 (V5-PROGRAM-SPEC section 7), in error.rs's order, and 6250 since
 *          Sprint 25, 6251 and 6252 since the founders' rules of 2026-10-26, 6253 and 6254 since Sprint 27, 6255 since
 *          Sprint 26, 6256 and 6257 since Sprint 28, 6264 to 6269 since Sprint 29, 6270 to 6273 since Sprint 29b. ./codes.ts appends them to `BROT_ERROR_CODES`;
 *          tests/sdk/contract-source.test.ts and tests/brot/idl.test.ts compare the whole map with error.rs and the IDL.
 *          6225 to 6248 since Sprint 30, the Fornada (V1); 6249 since Sprint 35's fix round, the fee recipient; 6285 to
 *          6287 since the check-in mirror; 6288 to 6299 since Sprint 43, the pool-price kind; 6300 since catalogue V3; 6403 to 6408 since Sprint 57, rule 3.
 * Version: 0.0.12 (Sprint 57: 6403 to 6408; 0.0.11, Sprint 43: 6288 to 6299, the pool-price kind and its window; 0.0.10, Sprint 35's fix round: 6249 `FeeRecipientNotAllowed`; 0.0.9, Sprint 30: 6225 to 6244, the Fornada; 0.0.8, Sprint 29b: 6270 and 6271, the escrow; 6219 retired; 0.0.7, Sprint 29: 6264 to 6269, USDC and co-creators; 0.0.6, Sprint 28: 6256 `TurboPayoutOutsideShare`, 6257 `TurboRefundNotExact`; 0.0.5, Sprint 26: 6255
 *          `JudgeAddsNoPrize`; 0.0.4, Sprint 27: 6253 `VoucherToFeeNotExact`, 6254
 *          `VoucherForItsLoader`; 0.0.3, 2026-10-26: 6251 `AdminOpensNoCampaign`, 6252 `RoleOverlap`; 0.0.2, Sprint 25:
 *          6250)
 * Sprint:  23 (the scaffold after gate G0); 25; the founders' rules after it; 26; 27; 28; 29; 43; 57
 */
export const CODES_V5 = {
  InstructionNotBuilt: 6189,
  FeatureDisabled: 6190,
  DuplicateQuestion: 6191,
  NotCreditsAuthority: 6192,
  NotHouseOpener: 6193,
  HouseKindNotAllowed: 6194,
  NotVoucherAuthority: 6195,
  TeamKeyOpensHouse: 6196,
  NoCredit: 6197,
  CreditsExpired: 6198,
  CreditsRevisionMismatch: 6199,
  CreditsAboveCeiling: 6200,
  CreditsNotClosable: 6201,
  NotCreator: 6202,
  CancelAfterEntry: 6203,
  SponsorAmountOutOfRange: 6204,
  TooManySponsors: 6205,
  SponsorAlreadyAdded: 6206,
  SponsorAboveMaxLamports: 6207,
  PrizeSponsorMismatch: 6208,
  SponsorPrizesOpen: 6209,
  SeederAmountOutOfRange: 6210,
  SeederWindowClosed: 6211,
  SeederAboveMaxLamports: 6212,
  TurboTooSmall: 6213,
  TurboAboveMaxLamports: 6214,
  VoucherExpired: 6215,
  VoucherNotExpired: 6216,
  VoucherBelowMinEntry: 6217,
  VoucherMismatch: 6218,
  // Retired on 2026-10-29 (the mint is changeable): never returned, never reused.
  UsdcAlreadySet: 6219,
  UsdcNotSet: 6220,
  TokenTailMissing: 6221,
  TokenAccountMismatch: 6222,
  CoCreatorSplitOutOfRange: 6223,
  CoCreatorNotSigner: 6224,
  // Sprint 30 (spec 1.0.9 section 5.15, V1): the Fornada, 6225 to 6248.
  FornadaLegCount: 6225,
  FornadaLegDuplicate: 6226,
  FornadaLegNotOpen: 6227,
  FornadaLegsMismatch: 6228,
  FornadaNotOpen: 6229,
  FornadaTicketsClosed: 6230,
  FornadaPicksInvalid: 6231,
  FornadaStakeOutOfRange: 6232,
  FornadaWhilePaused: 6233,
  FornadaLegNotFinal: 6234,
  FornadaNotSettled: 6235,
  FornadaTicketMismatch: 6236,
  FornadaTicketsOpen: 6237,
  FornadaNextRequired: 6238,
  FornadaSeriesMismatch: 6239,
  FornadaNextNotOpen: 6240,
  FornadaNextNotExpected: 6241,
  FornadaLegHeld: 6242,
  FornadaBooksMismatch: 6243,
  FornadaPayoutAbovePool: 6244,
  // Sprint 30's review round [FD 2026-10-29]: the rollover's target and the admin's route.
  FornadaNextTicketsClosed: 6245,
  FornadaNextBeforeSettle: 6246,
  FornadaNextLegRecorded: 6247,
  FornadaRetireTooSoon: 6248,
  // Sprint 35's fix round (the auditor's F-09): the fee recipient is none of the program's own accounts.
  FeeRecipientNotAllowed: 6249,
  // Sprint 25 (spec 1.0.1 section 5.1), after the Fornada's 6225 to 6249: a team act on the signer's own campaign.
  TeamActOnOwnCampaign: 6250,
  // The founders' rules after Sprint 25 (spec 1.0.3 sections 5.1 and 10).
  AdminOpensNoCampaign: 6251,
  RoleOverlap: 6252,
  // Sprint 27 (spec 1.0.4 sections 5.8 and 8, I20): a refund sends the fee vault exactly its voucher principal; no
  // key that loads vouchers spends one.
  VoucherToFeeNotExact: 6253,
  VoucherForItsLoader: 6254,
  // Sprint 26 (spec 1.0.5 sections 5.5 and 10): who judges adds no prize.
  JudgeAddsNoPrize: 6255,
  // Sprint 28 (spec 1.0.5 sections 5.7 and 8, I16): the per-entry Turbo check.
  TurboPayoutOutsideShare: 6256,
  TurboRefundNotExact: 6257,
  // Sprint 29 (spec 1.0.5 sections 5.13 and 5.14, V1): USDC campaigns and co-creators. 6258 to 6263 stay unused.
  TokenTailNotExpected: 6264,
  UsdcMintInvalid: 6265,
  CurrencyMismatch: 6266,
  CoCreatorNotAllowed: 6267,
  RecipientTokenUnusable: 6268,
  CurrencyUnknown: 6269,
  // Sprint 29b (spec 1.0.6 section 5.13, V1): the escrow of a payout to a frozen or given-away token account.
  EscrowRequired: 6270,
  EscrowRentUnavailable: 6271,
  // Sprint 29b's review round: a frozen escrow; a USDC voucher of another mint.
  EscrowFrozen: 6272,
  VoucherMintMismatch: 6273,
  // The check-in mirror kind (2026-11-06), after the reserved 6274 to 6284.
  MirrorAuthorityMismatch: 6285,
  DeadlineNotDayEnd: 6286,
  MirrorStale: 6287,
  // Sprint 43: the pool-price kind (`PoolPriceAverage`) and Brot's copy of a pool's record (`PoolWindow`).
  PoolNotTrading: 6288,
  PoolQuoteNotAllowed: 6289,
  PoolRecordMismatch: 6290,
  PoolMintNotAllowed: 6291,
  PoolMintAuthorityLive: 6292,
  PoolTooShallow: 6293,
  PoolTooYoung: 6294,
  PoolRecordTooShort: 6295,
  WindowTooShort: 6296,
  PoolWindowMismatch: 6297,
  PoolWindowInUse: 6298,
  TrackNotTopLevel: 6299,
  // Catalogue V3 (2026-11-11): the closing-price kind (`PriceAtClose`).
  CloseProofNotFirst: 6300,
  // Sprint 57 (rule 3): a role key never joins or buys; one code per key class. 6409 and 6410 stay unused.
  AdminCannotJoin: 6403,
  PendingAdminCannotJoin: 6404,
  TeamKeyCannotJoin: 6405,
  CreditsAuthorityCannotJoin: 6406,
  HouseOpenerCannotJoin: 6407,
  VoucherAuthorityCannotJoin: 6408,
} as const;
