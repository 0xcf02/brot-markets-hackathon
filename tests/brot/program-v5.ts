/**
 * Purpose: the scaffold's numbers for the LiteSVM tests (V5-PROGRAM-SPEC sections 4.2, 4.3 and 6.1): the stubs'
 *          discriminators, the new enums and account tags, the flags and the features' bits. ./program.ts spreads
 *          `IX_V5` into `IX` and re-exports the rest, with the new accounts' PDAs.
 * Version: 0.0.2 (Sprint 43: the pool window's two instructions, its tag and layout version; `VoidReason`, from
 *          ./program.ts, with the two pool silences)
 * Sprint:  23 (the scaffold after gate G0); 43
 */

/** The seventeen stubs, refused with `InstructionNotBuilt` until their sprints. */
export const IX_V5 = {
  CREDITS_SET: 33,
  CREDITS_CLOSE: 34,
  USER_OPEN_WITH_CREDIT: 35,
  HOUSE_OPEN_CAMPAIGN: 36,
  CREATOR_CANCEL_CAMPAIGN: 37,
  SPONSOR_ADD_PRIZE: 38,
  SETTLE_SPONSOR_PRIZE: 39,
  SEEDER_JOIN_CAMPAIGN: 40,
  VOUCHER_LOAD: 41,
  USER_JOIN_WITH_VOUCHER: 42,
  VOUCHER_RECLAIM: 43,
  ADMIN_SET_USDC: 44,
  FORNADA_CREATE: 45,
  FORNADA_BUY_TICKET: 46,
  FORNADA_SETTLE: 47,
  FORNADA_SETTLE_TICKET: 48,
  FORNADA_CLOSE: 49,
  // Sprint 29b: an escrow paid out.
  ESCROW_RELEASE: 50,
  // Sprint 43: Brot's copy of a pool-price campaign's pool record, and its close.
  TRACK_POOL_WINDOW: 51,
  CLOSE_POOL_WINDOW: 52,
} as const;

export const Tier = { None: 0, Loaf: 1, Batch: 2, Bakery: 3 } as const;
/** `VoidReason` (enums.rs; moved here from ./program.ts in Sprint 43), appended, never reordered. */
export const VoidReason = {
  None: 0,
  MissedWindow: 1,
  UnreadableAccount: 2,
  StaleFeed: 3,
  TeamHouseFailure: 4,
  TeamOutsideCause: 5,
  // The scaffold (Sprint 23): the creator's cancel, which no signer passes.
  CreatorCancelled: 6,
  // Sprint 43: the pool-price reader's two silences, a house failure and an outside cause; no signer passes them.
  PoolTooQuiet: 7,
  PoolSwapsDisabled: 8,
  // Sprint 44: a feed's exponent changed between baseline and measure (devnet build only).
  ExponentChanged: 9,
} as const;
export const Currency = { Sol: 0, Usdc: 1 } as const;
/** The six new account types' tags, and Sprint 43's `PoolWindow`, each at layout version 1. */
export const ACCOUNT_TAG_V5 = {
  OpeningCredits: 7,
  QuestionMarker: 8,
  PrizeSponsor: 9,
  Voucher: 10,
  Fornada: 11,
  Ticket: 12,
  PoolWindow: 13,
} as const;
/** Each at layout version 1. */
export const LAYOUT_VERSION_V5 = {
  OpeningCredits: 1,
  QuestionMarker: 1,
  PrizeSponsor: 1,
  Voucher: 1,
  Fornada: 1,
  Ticket: 1,
  PoolWindow: 1,
} as const;
export const JOIN_FLAG = { Turbo: 1, Seeder: 2, Voucher: 4, PriceMissing: 8, PriceFallback: 16 } as const;
export const ENTRY_FLAG = { Seeder: 1, Voucher: 2 } as const;
/** `features_enabled`: the six MVP features (63, the default) and the three V1 ones. */
export const FEATURE = {
  Sponsor: 1,
  Seeder: 2,
  Turbo: 4,
  Voucher: 8,
  Credits: 16,
  House: 32,
  Usdc: 256,
  CoCreator: 512,
  Fornada: 1_024,
} as const;
