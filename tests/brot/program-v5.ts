/**
 * Purpose: the scaffold's numbers for the LiteSVM tests (V5-PROGRAM-SPEC sections 4.2, 4.3 and 6.1): the stubs'
 *          discriminators, the new enums and account tags, the flags and the features' bits. ./program.ts spreads
 *          `IX_V5` into `IX` and re-exports the rest, with the new accounts' PDAs.
 * Version: 0.0.1
 * Sprint:  23 (the scaffold after gate G0)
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
} as const;

export const Tier = { None: 0, Loaf: 1, Batch: 2, Bakery: 3 } as const;
export const Currency = { Sol: 0, Usdc: 1 } as const;
/** The six new account types' tags, each at layout version 1. */
export const ACCOUNT_TAG_V5 = {
  OpeningCredits: 7,
  QuestionMarker: 8,
  PrizeSponsor: 9,
  Voucher: 10,
  Fornada: 11,
  Ticket: 12,
} as const;
/** Each at layout version 1. */
export const LAYOUT_VERSION_V5 = {
  OpeningCredits: 1,
  QuestionMarker: 1,
  PrizeSponsor: 1,
  Voucher: 1,
  Fornada: 1,
  Ticket: 1,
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
