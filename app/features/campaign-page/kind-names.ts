/**
 * Purpose: the site's kinds (moved out of ./proof.ts, which re-exports them): `KindName`, the feed kinds, each kind's
 *          owner program and field (`READER`), and the name of every reader kind (`KIND_OF`, `kindOf`): today's kinds
 *          by the names the pages use, kinds 9 and 10 (`clock`, `stake-share`) since Sprint 46 gave them their readers
 *          and pages, kind 19 (`cake`, two answers read from a Cake) since Sprint 47, and kinds 11 to 18, the devnet
 *          build's question expansion (QUESTION-FORMATS-SPEC 1.0.3 section 3.3), by code names only, never shown as
 *          words, so a missing kind fails the typecheck. `kindOf` refuses kinds 11 to 18 until the sprint that builds a
 *          kind's reader gives it a page: they stay hidden while no reader exists, whatever a switch says.
 * Version: 0.4.0 (Sprint 47: kind 19 rendered; 0.3.0, Sprint 46: kinds 9 and 10 rendered; 0.2.0, Sprint 44's fix
 *          round: `KindName`, `isFeedKind`, `READER`, `KIND_OF` and `kindOf` here)
 * Sprint:  44 (lane qw); 46; 47
 *
 * [REC] A page of kind 9 or 10 exists only for a campaign of it, and the program opens one only while the kind's bit
 * of `kinds_enabled` is on (every opening path checks it): with bits 9 and 10 off, as on devnet today, no such page,
 * card or catalogue row can show (`rowsOpenOnDevnet`), and the creation box offers neither kind (../open-campaign).
 */
import { QUESTION_READER } from "./question-kind-facts";
import {
  CPMM_PROGRAM_ID,
  DAMM_V2_PROGRAM_ID,
  DBC_PROGRAM_ID,
  PROGRAM_ID,
  PYTH_RECEIVER_ID,
  ReaderKind,
  SPL_TOKEN_PROGRAM_ID,
  STAKE_POOL_PROGRAM_ID,
  SYSVAR_PROGRAM_ID,
  VOTE_PROGRAM_ID,
} from "@brot/sdk/read";

export type KindName =
  | "price"
  | "burn"
  | "lock"
  | "pool"
  | "stake"
  | "curve"
  | "checkins"
  | "average"
  | "close"
  | "clock"
  | "stake-share"
  | "cake"
  | RenderedQuestionKind;

/**
 * Sprint 55: the question expansion's house demonstrations that have a reader and a page: kinds 11 to 15, 17 and 18 (a pool's fees, locked
 * LP, a CLMM pool's fees, a curve's graduation inside a window, a pepper_curve token, a Kamino vault's performance fees, the hub's burned
 * tokens). Kind 16 (a balance anyone can lower) is closed and has no page.
 */
export type RenderedQuestionKind =
  "damm-fees" | "amm-locked-lp" | "clmm-fees" | "curve-within" | "pepper-curve" | "kamino-vault-fees" | "hub-burns";

/** The kinds that read a Pyth feed: the price touch and, since the catalogue's V3, the closing price. */
export const isFeedKind = (kind: KindName): kind is "price" | "close" => kind === "price" || kind === "close";

/** Per kind: the owner program the reader checks first, and the field it reads (TP §3.4.8). */
export const READER: Record<KindName, { owner: string; ownerId: string; field: string }> = {
  price: { owner: "Price receiver", ownerId: PYTH_RECEIVER_ID, field: "price (i64 at byte 73)" },
  burn: { owner: "SPL Token", ownerId: SPL_TOKEN_PROGRAM_ID, field: "supply (u64 at byte 36)" },
  lock: { owner: "Meteora DAMM v2", ownerId: DAMM_V2_PROGRAM_ID, field: "permanent_lock_liquidity (u128 at byte 552)" },
  pool: { owner: "SPL Stake Pool", ownerId: STAKE_POOL_PROGRAM_ID, field: "last_epoch_total_lamports (u64)" },
  stake: { owner: "Vote program", ownerId: VOTE_PROGRAM_ID, field: "epoch stake (read by sol_get_epoch_stake)" },
  curve: { owner: "Meteora DBC", ownerId: DBC_PROGRAM_ID, field: "quote_reserve (u64 at byte 240), stage at byte 308" },
  checkins: {
    owner: "SPL Record, written by Brot's check-in mirror",
    ownerId: "recr1L3PCGKLbckBqMNcJhuuyU1zgo8nBhfLVsJNwr5",
    field: "the day's count (u16), copied from Tabi's events program on mainnet",
  },
  close: {
    owner: "Price receiver",
    ownerId: PYTH_RECEIVER_ID,
    field:
      "price (i64 at byte 73) of the first update published at or after the deadline, prev_publish_time at byte 101",
  },
  average: {
    owner: "Raydium CPMM",
    ownerId: CPMM_PROGRAM_ID,
    field: "the pool's price record (ObservationState), as Brot's PoolWindow copies its 12 edges",
  },
  // Sprint 46: the Clock's sysvars, never read for a value (the Clock syscall is), and the vote stake by syscall.
  clock: { owner: "Sysvar program", ownerId: SYSVAR_PROGRAM_ID, field: "the cluster's slot or epoch (the Clock)" },
  "stake-share": {
    owner: "Vote program",
    ownerId: VOTE_PROGRAM_ID,
    field: "epoch stake and the cluster's total (read by sol_get_epoch_stake)",
  },
  // Sprint 47: kind 19 reads its Cake, this program's account: its records and its result.
  cake: { owner: "Brot Markets (the Cake)", ownerId: PROGRAM_ID, field: "the Cake's records and its result" },
  ...QUESTION_READER,
};

export type QuestionKindName = RenderedQuestionKind | "kamino-reserve-fees";

type QuestionKind =
  | ReaderKind.DammV2FeesAtLeast
  | ReaderKind.AmmLockedLpAtLeast
  | ReaderKind.ClmmFeesAtLeast
  | ReaderKind.DbcGraduatedWithin
  | ReaderKind.PepperGraduated
  | ReaderKind.KaminoReserveFeesAtLeast
  | ReaderKind.KaminoVaultFeesAtLeast
  | ReaderKind.HubBurnedAtLeast;

/** Kinds 11 to 18 by the site's code name (section 3.3's table). */
export const QUESTION_KIND_OF: Record<QuestionKind, QuestionKindName> = {
  [ReaderKind.DammV2FeesAtLeast]: "damm-fees",
  [ReaderKind.AmmLockedLpAtLeast]: "amm-locked-lp",
  [ReaderKind.ClmmFeesAtLeast]: "clmm-fees",
  [ReaderKind.DbcGraduatedWithin]: "curve-within",
  [ReaderKind.PepperGraduated]: "pepper-curve",
  [ReaderKind.KaminoReserveFeesAtLeast]: "kamino-reserve-fees",
  [ReaderKind.KaminoVaultFeesAtLeast]: "kamino-vault-fees",
  [ReaderKind.HubBurnedAtLeast]: "hub-burns",
};

/** Whether `name` is one of the seven question kinds with a page (kinds 11 to 15, 17 and 18). */
export const isRenderedQuestionKind = (name: string): name is RenderedQuestionKind =>
  isQuestionKindName(name) && name !== "kamino-reserve-fees";
/** Kind 16's name, the one question kind with no page (its field falls when anyone redeems the fees). */
export const isClosedQuestionKindName = (name: string): boolean => name === "kamino-reserve-fees";
export const isQuestionKindName = (name: string): name is QuestionKindName =>
  (Object.values(QUESTION_KIND_OF) as string[]).includes(name);

/** The site's name for each reader kind; `curve` is the sixth, a Meteora DBC launch curve's graduation. */
export const KIND_OF: Record<ReaderKind, KindName | QuestionKindName> = {
  ...QUESTION_KIND_OF,
  [ReaderKind.PriceTouch]: "price",
  [ReaderKind.SupplyAtMost]: "burn",
  [ReaderKind.DammV2LockedAtLeast]: "lock",
  [ReaderKind.StakePoolTvlAtLeast]: "pool",
  [ReaderKind.StakeAtLeast]: "stake",
  [ReaderKind.DbcGraduated]: "curve",
  [ReaderKind.CheckinMirror]: "checkins",
  [ReaderKind.PoolPriceAverage]: "average",
  [ReaderKind.PriceAtClose]: "close",
  [ReaderKind.ClockAtLeast]: "clock",
  [ReaderKind.StakeShareAtLeast]: "stake-share",
  [ReaderKind.CakeAnswer]: "cake",
};

/** The site's name for `kind`; throws for a byte no reader has, or kind 16, which the site never renders (a closed reader). */
export function kindOf(kind: ReaderKind): KindName {
  const name = KIND_OF[kind] as KindName | QuestionKindName | undefined;
  if (name === undefined || isClosedQuestionKindName(name))
    throw new Error(`the site does not render the campaign kind ${kind}`);
  return name as KindName;
}

/** Whether the site draws a campaign of reader kind `kind`: every kind but 16 (and a byte no reader has). */
export const hasPage = (kind: ReaderKind): boolean => {
  const name = KIND_OF[kind] as KindName | QuestionKindName | undefined;
  return name !== undefined && !isClosedQuestionKindName(name);
};
