/**
 * Purpose: the program's addresses for the LiteSVM tests: ids, seeds, discriminators, PDAs and
 *          the known outside accounts (Pyth, the loader). Mirrors programs/brot-markets/src
 *          (constants.rs, instructions/mod.rs).
 * Version: 0.2.1 (Sprint 43: the eighth kind; `VoidReason` moved to ./program-v5.ts with its two new reasons;
 *          0.2.0, Sprint 23: the v5 id and event authority, the six setters, `Origin`, the six new `ConfigChange`
 *          sections, a layout version per type; the scaffold's numbers, ./program-v5.ts)
 * Sprint:  02 (pot core on Pinocchio); Sprint 03 adds `resolve_campaign`, the outcome enums, the
 *          readers' programs and constants, frozen at its opening; the sixth kind its own; the scaffold of
 *          Sprints 14–15 (2026-10-13) its own; 23 (v5 foundations); 43
 */
import { address, getAddressEncoder, getProgramDerivedAddress, type Address } from "@solana/kit";

import { IX_QUESTIONS, LAYOUT_VERSION_QUESTIONS, READER_KIND_QUESTIONS } from "./program-questions";
import { IX_V5, LAYOUT_VERSION_V5 } from "./program-v5";
export * from "./program-questions";
export { ACCOUNT_TAG_V5, Currency, ENTRY_FLAG, FEATURE, JOIN_FLAG, Tier, VoidReason } from "./program-v5";

export const PROGRAM_ID = address("6RQ6BrByCa3YXTYHg4hGZx2tKNAGZUjUd7pPfBHfoEqt");
export const PROGRAM_SO = "target/deploy/brot_markets.so";
export const SYSTEM_PROGRAM_ID = address("11111111111111111111111111111111");
export const LOADER_V3_ID = address("BPFLoaderUpgradeab1e11111111111111111111111");
export const PYTH_RECEIVER_ID = address("rec2HHDDnjLfj4kE7VyEtFA1HPGQLK33259532cRyHp");
export const PYTH_LEGACY_RECEIVER_ID = address("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
export const PYTH_PUSH_ORACLE_ID = address("pyt2F414BA6dPttK6RddPZUdHfapoBN24GL5wbrPCou");
/** The readers' programs (Sprint 03): owners the readers check, and the sysvar the epoch rule reads. */
export const SPL_TOKEN_PROGRAM_ID = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const TOKEN_2022_PROGRAM_ID = address("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
export const DAMM_V2_PROGRAM_ID = address("cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG");
export const DBC_PROGRAM_ID = address("dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN");
export const WSOL_MINT = address("So11111111111111111111111111111111111111112");
export const STAKE_POOL_PROGRAM_ID = address("SPoo1Ku8WFXoNDMHPsrGSTSG1Y47rzgn41SLUNakuHy");
export const VOTE_PROGRAM_ID = address("Vote111111111111111111111111111111111111111");
export const EPOCH_SCHEDULE_SYSVAR_ID = address("SysvarEpochSchedu1e111111111111111111111111");
/** The test-only CPI proxy (tests/programs/cpi-proxy), loaded at any address a test picks. */
export const CPI_PROXY_SO = "target/deploy/cpi_proxy.so";
/** PDA `["__event_authority"]` of the program (bump 254), checked in tests/brot/kit.test.ts. */
export const EVENT_AUTHORITY = address("DVvE7sdkHdojbdTMPTDyiDcWKM68njuYRnNMkf7gA7B3");
/** PDA `["fee_vault"]` of the program, for the builders that cannot await it (Sprint 27), checked in kit.test.ts. */
export const FEE_VAULT = address("BkC58ESPu52gCqAawYhvYmwzFnk3RNt7d2TphWGvnMTU");

export const hex = (h: string) => Uint8Array.from(h.match(/../g)!.map((b) => parseInt(b, 16)));
export const SOL_USD_FEED_ID = hex("ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d");
export const BTC_USD_FEED_ID = hex("e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43");
/** The sponsored push-oracle accounts (shard 0), the same on devnet and mainnet. */
export const SOL_USD_ACCOUNT = address("7AviUf9nL62mcxNbQGKm4nKDQnPjswo6c5MX4D57HmyE");
export const BTC_USD_ACCOUNT = address("APgzQGGdv2qCgBkX6aHVkrGePtBVDDg68GiqaM7rmtf5");

export const SOL = 1_000_000_000n;
/** constants.rs, Sprint 03: the proof window, the review window and the readers' [AC] values. */
export const PROOF_DELAY_SECONDS = 60n;
export const STALE_FEED_MIN_SECONDS = 600n;
/** The window a campaign copies under the default schedule: 12 hours whatever the duration since 2026-11-17. */
export const REVIEW_WINDOW_SECONDS = 12n * 3_600n;
export const MAX_PRICE_CLOCK_LEAD_SECONDS = 60n;
export const MIN_SLOT_MS = 100n;
export const PRICE_TARGET_MAX_RATIO = 10n;
export const EPOCH_START_SLOW_SLOT_MS = 500n;
export const MIN_DISTANCE_BPS = {
  price: 100n,
  supply: 100n,
  damm: 100n,
  stakePool: 100n,
  stake: 100n,
  dbc: 1_000n,
} as const;
/** The graduation kind's floor on a curve's threshold in the default (non-drill) build: 85 SOL. */
export const DBC_MIN_GRADUATION_LAMPORTS = 85n * 1_000_000_000n;
export const DAY = 86_400n;
export const HOUR = 3_600n;

/** Instruction discriminators: the first byte of the instruction data. */
export const IX = {
  ADMIN_INITIALIZE_CONFIG: 0,
  ADMIN_SET_TEAM: 1,
  ADMIN_SET_CREATION_PARAMS: 2,
  ADMIN_SET_FEE_RECIPIENT: 3,
  ADMIN_TRANSFER_ADMIN: 4,
  ADMIN_ACCEPT_ADMIN: 5,
  TEAM_PAUSE_ENTRIES: 6,
  ADMIN_RESUME_ENTRIES: 7,
  USER_OPEN_CAMPAIGN: 8,
  USER_JOIN_CAMPAIGN: 9,
  RESOLVE_CAMPAIGN: 10,
  TEAM_CONFIRM_RESULT: 11,
  TEAM_VOID_CAMPAIGN: 12,
  TEAM_OPEN_CONTEST: 13,
  FINALIZE_CAMPAIGN: 14,
  SETTLE_ENTRY: 15,
  SETTLE_CREATOR_SHARE: 16,
  COLLECT_FEE: 17,
  SETTLE_PRIZE: 18,
  CLOSE_CAMPAIGN: 19,
  SWEEP_FEES: 20,
  TALLY_LATE_JOINS: 21,
  USER_LINK_REFERRER: 22,
  REREAD_CAMPAIGN: 23,
  ADMIN_DECIDE_CONTEST: 24,
  SPONSOR_JOIN_CAMPAIGN: 25,
  SETTLE_SEALED_FEE: 26,
  // Sprint 23: the v2 config's section setters.
  ADMIN_SET_TIERS: 27,
  ADMIN_SET_SCHEDULE: 28,
  ADMIN_SET_LIMITS: 29,
  ADMIN_SET_ROLES: 30,
  ADMIN_SET_SWITCHES: 31,
  ADMIN_SET_KIND_PARAMS: 32,
  ...IX_V5,
  ...IX_QUESTIONS,
  EMIT_EVENT: 0xff,
} as const;

export const ReaderKind = {
  PriceTouch: 0,
  SupplyAtMost: 1,
  DammV2LockedAtLeast: 2,
  StakePoolTvlAtLeast: 3,
  StakeAtLeast: 4,
  DbcGraduated: 5,
  CheckinMirror: 6,
  // Sprint 43: a token's average price in its Raydium CPMM pool.
  PoolPriceAverage: 7,
  // Catalogue V3: Pyth's first price at or after the deadline.
  PriceAtClose: 8,
  // Sprint 44: kinds 9 to 19, the question expansion's (devnet build only).
  ...READER_KIND_QUESTIONS,
} as const;
export const Status = { Open: 0, InReview: 1, Contested: 2, Settling: 3, Settled: 4 } as const;
export const Outcome = { Unresolved: 0, Yes: 1, No: 2, Void: 3 } as const;
export const Side = { Yes: 0, No: 1 } as const;
export const Direction = { Above: 0, Below: 1 } as const;
export const OperatingLevel = { Normal: 0, EntriesHalted: 1 } as const;
export const ConfigChange = {
  Team: 0,
  CreationParams: 1,
  FeeRecipient: 2,
  PendingAdmin: 3,
  Admin: 4,
  Tiers: 5,
  Schedule: 6,
  Limits: 7,
  Roles: 8,
  Switches: 9,
  KindParams: 10,
  Usdc: 11,
  // Sprint 44: `admin_set_formats` (devnet build only).
  Formats: 12,
} as const;
/** How a campaign was opened (Sprint 23): a team key's free opening is `House`, any paid one `Paid`. */
export const Origin = { Paid: 0, Credit: 1, House: 2 } as const;
export const ContestDecision = { Confirm: 0, Void: 1 } as const;
export const AccountTag = { GlobalConfig: 1, Campaign: 2, Entry: 3 } as const;
/** The layout version of each type (Sprint 23): the four v2 types at 2, the others at 1. */
export const LAYOUT_VERSION = {
  GlobalConfig: 2,
  Campaign: 2,
  Entry: 2,
  Join: 2,
  ReferralLink: 1,
  SealedFee: 1,
  ...LAYOUT_VERSION_V5,
  ...LAYOUT_VERSION_QUESTIONS,
} as const;

const text = (s: string) => new TextEncoder().encode(s);
const key = (a: Address) => getAddressEncoder().encode(a);
export const u64le = (v: bigint) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, v, true);
  return b;
};

type Seeds = Parameters<typeof getProgramDerivedAddress>[0]["seeds"];
const pda = async (seeds: Seeds, programAddress: Address = PROGRAM_ID) =>
  (await getProgramDerivedAddress({ programAddress, seeds }))[0];

export const configPda = () => pda([text("config")]);
export const feeVaultPda = () => pda([text("fee_vault")]);
export const campaignPda = (id: bigint) => pda([text("campaign"), u64le(id)]);
export const vaultPda = (campaign: Address) => pda([text("vault"), key(campaign)]);
export const entryPda = (campaign: Address, baker: Address) => pda([text("entry"), key(campaign), key(baker)]);
const u32le = (v: number) => Uint8Array.from([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24]);
/** `["join", campaign, baker, index]`, the index as a little-endian u32 (amendment 2026-10-09). */
export const joinPda = (campaign: Address, baker: Address, index: number) =>
  pda([text("join"), key(campaign), key(baker), u32le(index)]);
/** `["referral", referee]` (Sprint 14) and `["sealed", campaign, sponsor]` (Sprint 15). */
export const referralLinkPda = (referee: Address) => pda([text("referral"), key(referee)]);
export const sealedFeePda = (campaign: Address, sponsor: Address) => pda([text("sealed"), key(campaign), key(sponsor)]);
export const eventAuthorityPda = () => pda([text("__event_authority")]);
// The scaffold's accounts (V5-PROGRAM-SPEC section 3.5); nonces, ids and indexes little-endian.
export const creditsPda = (creator: Address) => pda([text("credits"), key(creator)]);
export const questionPda = (keyHash: Uint8Array) => pda([text("question"), keyHash]);
export const prizeSponsorPda = (campaign: Address, sponsor: Address) =>
  pda([text("prize"), key(campaign), key(sponsor)]);
export const voucherPda = (baker: Address, nonce: bigint) => pda([text("voucher"), key(baker), u64le(nonce)]);
export const fornadaPda = (id: bigint) => pda([text("fornada"), u64le(id)]);
export const ticketPda = (fornada: Address, baker: Address, index: number) =>
  pda([text("ticket"), key(fornada), key(baker), u32le(index)]);
/** Sprint 30: a Fornada's data-less vault. */
export const fornadaVaultPda = (fornada: Address) => pda([text("fornada_vault"), key(fornada)]);
/** The program's ProgramData account under the upgradeable loader. */
export const programDataPda = () => pda([key(PROGRAM_ID)], LOADER_V3_ID);
/** The sponsored Pyth account of a feed: seeds `[shard 0 as u16 LE, feed_id]` under the push oracle. */
export const sponsoredPriceAccount = (feedId: Uint8Array) => pda([new Uint8Array([0, 0]), feedId], PYTH_PUSH_ORACLE_ID);
