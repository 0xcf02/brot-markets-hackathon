/**
 * Purpose: the scaffold's numbers a client needs (V5-PROGRAM-SPEC sections 3.5, 4.2, 4.3 and 6.1): the six new
 *          accounts' seeds, sizes, tags and layout versions, the flags of `Join` and `Entry`, the features' bits,
 *          and the instructions the program still refuses with `InstructionNotBuilt`. ./constants.ts merges the
 *          account tables into its own. Mirrors programs/brot-markets/src/constants/v5.rs and state/*.rs; the
 *          contract tests compare them.
 * Version: 0.0.2 (Sprint 25: the credits and the two free openings built, out of `NOT_BUILT`)
 * Sprint:  23 (the scaffold after gate G0); 25
 */
export { Currency, Tier } from "../idl/generated/types";

export const SEEDS_V5 = {
  credits: "credits",
  question: "question",
  prize: "prize",
  voucher: "voucher",
  fornada: "fornada",
  ticket: "ticket",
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

/** `Join.flags` and `Entry.flags` (constants/v5.rs). */
export const JOIN_FLAGS = { turbo: 1, seeder: 2, voucher: 4, priceMissing: 8 } as const;
export const ENTRY_FLAGS = { seeder: 1, voucher: 2 } as const;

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
  /** The union of `FEATURES` (1,855), as constants/sections.rs derives it. */
  knownFeatureBits: Object.values(FEATURES).reduce((all, bit) => all | bit, 0),
  featuresDefault: 63,
} as const;

/**
 * The scaffold's stubs, by IDL name: in the IDL at their numbers, refused by the program with `InstructionNotBuilt`
 * (6189) until their sprints. The signed-bytes summary never trusts one, so no preparation is `ok` for it. Built since:
 * `CreatorCancelCampaign` (Sprint 24); `CreditsSet`, `CreditsClose`, `UserOpenWithCredit` and `HouseOpenCampaign`
 * (Sprint 25).
 */
export const NOT_BUILT: readonly string[] = [
  "SponsorAddPrize",
  "SettleSponsorPrize",
  "SeederJoinCampaign",
  "VoucherLoad",
  "UserJoinWithVoucher",
  "VoucherReclaim",
  "AdminSetUsdc",
  "FornadaCreate",
  "FornadaBuyTicket",
  "FornadaSettle",
  "FornadaSettleTicket",
  "FornadaClose",
];
