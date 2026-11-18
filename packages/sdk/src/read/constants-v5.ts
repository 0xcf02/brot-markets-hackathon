/**
 * Purpose: the scaffold's numbers a client needs (V5-PROGRAM-SPEC sections 3.5, 4.2, 4.3 and 6.1): the six new
 *          accounts' seeds, sizes, tags and layout versions, the flags of `Join` and `Entry`, the features' bits,
 *          and the instructions the program still refuses with `InstructionNotBuilt`. ./constants.ts merges the
 *          account tables into its own. Mirrors programs/brot-markets/src/constants/v5.rs and state/*.rs; the
 *          contract tests compare them.
 * Version: 0.0.5 (Sprint 30: the Fornada built, out of `NOT_BUILT`; its vault's seed, its numbers, its ticket in the
 *          money-in list; 0.0.4, Sprint 26: the added prizes out of `NOT_BUILT`, `sponsor_add_prize` in the money-in list,
 *          `CREATOR_PRIZE_MAX_USD`; 0.0.3, Sprint 27: PRICE_FALLBACK, the one-hour ceiling, the seeder and the vouchers
 *          out of `NOT_BUILT`; 0.0.2, Sprint 25: the credits and the two free openings built)
 * Sprint:  23 (the scaffold after gate G0); 25; 26; 27; 30
 */
export { Currency, FornadaOutcome, FornadaStatus, Tier } from "../idl/generated/types";

export const SEEDS_V5 = {
  credits: "credits",
  question: "question",
  prize: "prize",
  voucher: "voucher",
  fornada: "fornada",
  ticket: "ticket",
  /** Sprint 30: a Fornada's data-less vault, `["fornada_vault", fornada]`. */
  fornadaVault: "fornada_vault",
} as const;

/** The six new types (state/credits.rs and its kin; pinned by programs/brot-markets/tests/layout_v5.rs). */
export const ACCOUNT_LEN_V5 = {
  openingCredits: 128,
  questionMarker: 80,
  prizeSponsor: 128,
  voucher: 96,
  fornada: 512,
  ticket: 128,
} as const;
export const ACCOUNT_TAG_V5 = {
  openingCredits: 7,
  questionMarker: 8,
  prizeSponsor: 9,
  voucher: 10,
  fornada: 11,
  ticket: 12,
} as const;
/** Each starts at layout version 1. */
export const LAYOUT_VERSION_V5 = {
  openingCredits: 1,
  questionMarker: 1,
  prizeSponsor: 1,
  voucher: 1,
  fornada: 1,
  ticket: 1,
} as const;

/** `Join.flags` and `Entry.flags` (constants/v5.rs); PRICE_FALLBACK since spec 1.0.4 (Sprint 27). */
export const JOIN_FLAGS = { turbo: 1, seeder: 2, voucher: 4, priceMissing: 8, priceFallback: 16 } as const;
export const ENTRY_FLAGS = { seeder: 1, voucher: 2 } as const;
/**
 * Seconds (constants/v5.rs): a user or voucher join's SOL/USD price published longer ago than this records
 * PRICE_MISSING, not PRICE_FALLBACK (spec 1.0.4 section 5.8).
 */
export const ENTRY_PRICE_FALLBACK_MAX_AGE = 3_600;
/** Whole US$ (constants/v5.rs): the most a creator adds as its own prize (spec 1.0.5 section 5.5, Sprint 26). */
export const CREATOR_PRIZE_MAX_USD = 1_000_000n;

/**
 * The first byte of an instruction's data for the ones that put a wallet's money in a campaign: an opening, a join, a
 * sealed entry (Sprint 15), a seeder's entry and a voucher's spend (Sprint 27; moved here from ./constants.ts), an
 * added prize (Sprint 26). The relay's country gate reads the first three (`services/rpc`, left as it is by Ronaldo
 * on 2026-10-26); checked against the generated client by tests/sdk/contract-relay.test.ts.
 */
export const INSTRUCTION_DISCRIMINATOR = {
  userOpenCampaign: 8,
  userJoinCampaign: 9,
  sponsorJoinCampaign: 25,
  sponsorAddPrize: 38,
  seederJoinCampaign: 40,
  userJoinWithVoucher: 42,
  /** Sprint 30 (V1): a Fornada ticket's stake. */
  fornadaBuyTicket: 46,
} as const;

/** `features_enabled`'s bits (constants/sections.rs): the six MVP features, on by default (63), and the three V1. */
export const FEATURES = {
  sponsor: 1,
  seeder: 2,
  turbo: 4,
  voucher: 8,
  credits: 16,
  house: 32,
  usdc: 256,
  coCreator: 512,
  fornada: 1_024,
} as const;

/** The switches' and the credits' code bounds (constants/sections.rs), merged into `SECTION_LIMITS`. */
export const SECTION_LIMITS_V5 = {
  creditsMaxCeiling: 1_000,
  features: FEATURES,
  /** Sprint 30: the Fornada's stake bounds and defaults, whole US$ (`FORNADA`). */
  fornadaStakeUsdFloor: 1,
  fornadaStakeUsdMax: 10_000,
  fornadaStakeMinUsdDefault: 1,
  fornadaStakeMaxUsdDefault: 100,
  /** The union of `FEATURES` (1,855), as constants/sections.rs derives it. */
  knownFeatureBits: Object.values(FEATURES).reduce((all, bit) => all | bit, 0),
  featuresDefault: 63,
} as const;

/**
 * The scaffold's stubs, by IDL name: in the IDL at their numbers, refused by the program with `InstructionNotBuilt`
 * (6189) until their sprints. The signed-bytes summary never trusts one, so no preparation is `ok` for it. Built since:
 * `CreatorCancelCampaign` (Sprint 24); `CreditsSet`, `CreditsClose`, `UserOpenWithCredit` and `HouseOpenCampaign`
 * (Sprint 25); `SponsorAddPrize` and `SettleSponsorPrize` (Sprint 26); `SeederJoinCampaign`, `VoucherLoad`,
 * `UserJoinWithVoucher` and `VoucherReclaim` (Sprint 27); `AdminSetUsdc` (Sprint 29); the Fornada's five (Sprint 30).
 * Sprint 44's scaffold (QUESTION-FORMATS-SPEC section 5.1): instructions 53 to 79 of the devnet build, all but 78,
 * `AdminSetFormats`, which it builds; each sprint removes the names it builds.
 */
export const NOT_BUILT: readonly string[] = [
  "CakeCreate",
  "CakeRelease",
  "PotOpen",
  "HousePotOpen",
  "PotJoin",
  "PotVoucherJoin",
  "PotAddPrize",
  "CakeRecord",
  "CakeResolve",
  "LedgerPost",
  "TeamPotConfirm",
  "TeamPotVoid",
  "TeamPotOpenContest",
  "PotReread",
  "AdminPotDecide",
  "PotTally",
  "PotGuessRecount",
  "PotFinalize",
  "PotSettleEntry",
  "PotCollectFee",
  "PotSettleCreatorShare",
  "PotSettlePrize",
  "PotSettleSponsorPrize",
  "PotClose",
  "PotCreatorCancel",
  "AdminSetLedger",
];

/**
 * The Fornada's numbers (constants/v5.rs and constants/sections.rs; V5-PROGRAM-SPEC 1.0.9 section 5.15, Sprint 30):
 * 3 to 5 legs; a ticket's stake bounds in whole US$, from 1 to 10,000, US$1 to US$100 by default, and no rollover cap
 * by default (0 lamports).
 */
export const FORNADA = {
  legsMin: 3,
  legsMax: 5,
  stakeUsdFloor: 1,
  stakeUsdMax: 10_000,
  stakeMinUsdDefault: 1,
  stakeMaxUsdDefault: 100,
  /** Seconds after a Fornada settles before the admin may route its rollover to another series [FD 2026-10-29]. */
  retireWaitSecs: 604_800,
} as const;
