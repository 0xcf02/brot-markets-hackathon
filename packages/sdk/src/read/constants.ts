/**
 * Purpose: the program's address and the constants compiled into it that a client needs: seeds, other
 *          programs, code ceilings, price and reader bounds, account sizes, and the enums. Mirrors
 *          programs/brot-markets/src/constants.rs; tests/sdk/contract-source.test.ts compares the two.
 * Version: 0.3.0 (Sprint 23: the v2 sizes, a layout version per type, the v5 event authority, the sections' bounds;
 *          the scaffold's accounts, seeds and features, ./constants-v5.ts)
 * Sprint:  05 (SDK); the sixth kind (`DbcGraduated`); the scaffold of Sprints 14–15 (2026-10-13); 23 (v5)
 *
 * The program address is read from the IDL, which shank-cli writes from `declare_id!` (Sprint 00's carried item:
 * "the SDK takes the program address from the IDL"). The `drill` time constants are in ./math/schedule.ts.
 */
import { address, type Address } from "@solana/kit";

import idl from "../idl/brot_markets.json";
import { ACCOUNT_LEN_V5, ACCOUNT_TAG_V5, LAYOUT_VERSION_V5, SECTION_LIMITS_V5, SEEDS_V5 } from "./constants-v5";
export * from "./constants-v5";

export {
  ConfigChange,
  ContestDecision,
  ContestStage,
  Direction,
  OperatingLevel,
  Origin,
  Outcome,
  ReaderKind,
  SettleMode,
  Side,
  Status,
  VoidReason,
} from "../idl/generated/types";

/** The Brot Markets program, from the IDL's `metadata.address`. */
export const PROGRAM_ID: Address = address(idl.metadata.address);
/** The IDL itself (Shank), for tools that read it. */
export const BROT_MARKETS_IDL = idl;

export const SEEDS = {
  config: "config",
  feeVault: "fee_vault",
  campaign: "campaign",
  vault: "vault",
  entry: "entry",
  join: "join",
  referral: "referral",
  sealedFee: "sealed",
  eventAuthority: "__event_authority",
  ...SEEDS_V5,
} as const;

/** The PDA that signs the program's self-CPI events, and its bump (constants.rs, checked by a test). */
export const EVENT_AUTHORITY = address("DVvE7sdkHdojbdTMPTDyiDcWKM68njuYRnNMkf7gA7B3");
export const EVENT_AUTHORITY_BUMP = 254;
/** The first byte of an event's inner instruction data; no instruction uses it. */
export const EVENT_IX_TAG = 0xff;

export const SYSTEM_PROGRAM_ID = address("11111111111111111111111111111111");
export const COMPUTE_BUDGET_PROGRAM_ID = address("ComputeBudget111111111111111111111111111111");
/** The wallet-assertion program a wallet may add to a transaction, the same on both clusters (Sprint 03;
 * knowledge-base/tecnologia/lighthouse.md). The relay accepts it next to this program and ComputeBudget. */
export const LIGHTHOUSE_PROGRAM_ID = address("L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95");
/** The first byte of an instruction's data for the three that put a wallet's money in: an opening, a join and a
 * sealed entry (Sprint 15). The relay's country gate reads them; checked against the generated client by
 * tests/sdk/contract-relay.test.ts. */
export const INSTRUCTION_DISCRIMINATOR = { userOpenCampaign: 8, userJoinCampaign: 9, sponsorJoinCampaign: 25 } as const;
export const BPF_LOADER_UPGRADEABLE_ID = address("BPFLoaderUpgradeab1e11111111111111111111111");
export const PYTH_RECEIVER_ID = address("rec2HHDDnjLfj4kE7VyEtFA1HPGQLK33259532cRyHp");
export const PYTH_PUSH_ORACLE_ID = address("pyt2F414BA6dPttK6RddPZUdHfapoBN24GL5wbrPCou");
export const PYTH_SHARD = 0;
export const SPL_TOKEN_PROGRAM_ID = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const TOKEN_2022_PROGRAM_ID = address("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
export const DAMM_V2_PROGRAM_ID = address("cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG");
/** Meteora Dynamic Bonding Curve: owner of the graduation kind's pool and config (the same on both clusters). */
export const DBC_PROGRAM_ID = address("dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN");
/** Wrapped SOL: the graduation kind accepts only a curve whose config quotes it. */
export const WSOL_MINT = address("So11111111111111111111111111111111111111112");
export const STAKE_POOL_PROGRAM_ID = address("SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy");
export const VOTE_PROGRAM_ID = address("Vote111111111111111111111111111111111111111");
export const CLOCK_SYSVAR_ID = address("SysvarC1ock11111111111111111111111111111111");
export const EPOCH_SCHEDULE_SYSVAR_ID = address("SysvarEpochSchedu1e111111111111111111111111");

/** The Pyth SOL/USD feed a paid opening is priced with, and its sponsored account (same on both clusters). */
export const SOL_USD_FEED_HEX = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
export const SOL_USD_ACCOUNT = address("7AviUf9nL62mcxNbQGKm4nKDQnPjswo6c5MX4D57HmyE");

export const LAMPORTS_PER_SOL = 1_000_000_000n;

/**
 * Code ceilings and floors of the creation parameters (constants.rs, "Money"). `maxCreatorShareBps` and the
 * opening's two are the original math vectors' ranges (`math-vectors.csv`; the tiers' wider ones are `SECTION_LIMITS`,
 * since Sprint 24 the ones an opening pays by), and the opening's two the sealed entry's own bounds.
 */
export const LIMITS = {
  maxFeeBps: 1_000,
  maxCreatorShareBps: 100,
  maxOneSidedFeeBps: 100,
  minOpeningPrizeBps: 9_000,
  minOpeningFeeUsd: 1n,
  maxOpeningFeeUsd: 5_000n,
  minEntryFloorLamports: 1_000_000n,
  minEntryCeilingLamports: 1_000_000_000n,
  maxOpenCampaignsCeiling: 10_000,
  maxPriceAgeCeiling: 300,
  maxPriceConfBpsCeiling: 100,
  campaignMaxAgeFloor: 30,
  campaignMaxAgeCeiling: 300,
} as const;

/** The code bounds of the v2 config sections (constants/sections.rs; V5-PROGRAM-SPEC section 3.2). */
export const SECTION_LIMITS = {
  tiersKnown: 3,
  tierPriceUsd: { min: 1n, max: 50_000n },
  tierPrizeBps: { min: 7_000, max: 10_000 },
  tierCreatorShareBpsMax: 200,
  entryPriceMaxAge: { min: 1, max: 600 },
  minEntryUsd: { min: 1n, max: 100n },
  ...SECTION_LIMITS_V5,
  schedule: {
    minDuration: { min: 900, max: 31_536_000 },
    closeBps: { min: 1, max: 5_000 },
    closeFloorMin: 1,
    closeCapMax: 31_536_000,
    reviewMultiplier: { min: 1, max: 100 },
    reviewSecs: { min: 3_600, max: 2_592_000 },
    contestSecs: { min: 3_600, max: 2_592_000 },
    gridSecs: { min: 1, max: 86_400 },
  },
  limitUsdMax: 1_000_000n,
  sponsorMinUsdFloor: 1n,
  maxSponsors: { min: 1, max: 10 },
  seederWindowBps: { min: 1, max: 10_000 },
  turboSurchargeBpsMax: 2_000,
  turboFeeBpsMax: 5_000,
  voucherValidity: { min: 86_400, max: 31_536_000 },
  houseShareBpsMax: 200,
  /** The bits `house_kinds` and `kinds_enabled` may set: one per `ReaderKind`, the six kinds. */
  knownKindBits: 0b11_1111,
} as const;

/** The sentence template a campaign is rendered with (D-j); the program sets it. */
export const CAMPAIGN_TEMPLATE_VERSION = 1;

/**
 * A contest's two stages (constants.rs, Sprint 14): stage 1's 24 hours (a matching re-read pays only after them, and
 * until then a team key may send the contest to stage 2: the founder's answer to D2), stage 2's 48 hours for the
 * admin. An unread stage 1 lapses `stage2` after its own deadline, the latest any stage 2 can end (review fix F3).
 */
export const CONTEST_SECONDS = { stage1: 86_400n, stage2: 172_800n } as const;

/** Price rules (constants.rs, "Prices"; join_rules.rs). */
export const PRICE_RULES = {
  /** Row 4: a price campaign's own feed within 0.5% at opening. */
  campaignMaxConfBps: 50,
  /** A publish time at most this far ahead of the cluster clock still counts as fresh. */
  maxClockLeadSeconds: 60n,
  /** Row 3, the far bound of a price target: within a tenfold move. */
  targetMaxRatio: 10n,
  /** The shortest slot the slot bound assumes, in milliseconds. */
  minSlotMs: 100n,
  /** The proximity buffer at the join lock, bps of the sponsored price (question 7). */
  joinBufferBps: 100,
  /** The NO window opens this long after the deadline (Q4). */
  proofDelaySeconds: 60n,
  /** `StaleFeed`'s floor (D7). */
  staleFeedMinSeconds: 600n,
} as const;

/**
 * Row 3's minimum distance, bps of the current value, per kind (the graduation kind's: of the curve's threshold, which
 * must still be at least that far from being met); and the epoch rule's slow slot.
 */
export const MIN_DISTANCE_BPS = { price: 100, supply: 100, damm: 100, stakePool: 100, stake: 100, dbc: 1_000 } as const;
export const EPOCH_START_SLOW_SLOT_MS = 500n;
/** The smallest curve threshold a graduation campaign may name, in lamports: 85 SOL; 1 SOL in a `drill` build. */
export const DBC_MIN_GRADUATION_LAMPORTS = { real: 85_000_000_000n, drill: 1_000_000_000n } as const;

/**
 * Account sizes and type tags (state/*.rs; pinned by programs/brot-markets/tests/layout.rs). Sprint 23: the v2
 * sizes of V5-PROGRAM-SPEC section 3.1. `GlobalConfig` and `Campaign` share 1,024 bytes, so a listing filtered by
 * size alone also returns the config: the decoders' tag check (`decodeCampaign`) is what tells them apart.
 */
export const ACCOUNT_LEN = {
  globalConfig: 1_024,
  campaign: 1_024,
  entry: 192,
  join: 160,
  vault: 0,
  feeVault: 0,
  referralLink: 96,
  sealedFee: 112,
  ...ACCOUNT_LEN_V5,
} as const;
const ACCOUNT_TAG_V2 = { globalConfig: 1, campaign: 2, entry: 3, join: 5, referralLink: 4, sealedFee: 6 } as const;
export const ACCOUNT_TAG = { ...ACCOUNT_TAG_V2, ...ACCOUNT_TAG_V5 } as const;
/** The layout version of each type (`state::layout_version`): the four reworked in Sprint 23 at 2, the others at 1. */
export const LAYOUT_VERSION = {
  ...{ globalConfig: 2, campaign: 2, entry: 2, join: 2, referralLink: 1, sealedFee: 1 },
  ...LAYOUT_VERSION_V5,
} as const satisfies Record<keyof typeof ACCOUNT_TAG, number>;
