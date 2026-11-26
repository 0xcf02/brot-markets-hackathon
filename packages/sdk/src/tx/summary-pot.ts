/**
 * Purpose: the signed-bytes summary's checks of a pot's instructions (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 5.1, 7.8
 *          and 8.2; Sprint 49's 55 to 59, 63 to 67 and 77): exactly the accounts each takes after its listed ones, and
 *          nothing else trusted. This build's one pair is F4 on prices, which reads no account at an opening or a join, so
 *          an opening takes only a USDC opening's token tail (its currency is in the bytes; three accounts for a credit
 *          or a house opening, four for a paid one, whose fourth is the payer's own account), a join only the token tail
 *          on a pot the screen read as USDC, a prize the token tail alone. A re-read: its proofs, read-only, one per record
 *          after the cursor (a baseline and a measure a subject, as the program walks them). The review's and the
 *          cancel's take nothing. The tail's third account is the pot's own token vault and its fourth the payer's own
 *          USDC account, both derived here. A sprint that reads accounts at an opening or a join reopens its allowance with
 *          its words. The words are ./summary-pot-words.ts's. The devnet build's instructions only (./summary-cluster.ts
 *          refuses them elsewhere).
 * Version: 0.3.0 (Sprint 50: the settlement's eight, ./summary-pot-settle.ts, and a voucher join's fifth tail account
 *          derived; 0.2.1, the payer's account held again on a voucher join's tail of five; 0.2.0, the fix round: no live price or
 *          lock account trusted, a credit's tail of three, a page of twenty proofs; 0.1.0)
 * Sprint:  49 (lane qw: the pot's builders)
 */
import { AccountRole, getAddressEncoder, type Address } from "@solana/kit";

import type { Cake, Pot } from "../idl/generated/accounts";
import type { Cluster } from "../read/clusters";
import { feedsOf } from "../read/feeds";
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { Format, Origin, SubjectSource } from "../idl/generated/types";
import { Currency, PYTH_PUSH_ORACLE_ID, PYTH_SHARD, SEEDS, SPL_TOKEN_PROGRAM_ID } from "../read/constants";
import { ATA_PROGRAM_ID } from "../read/constants-v1";
import { leadingAccounts, raceJoinLead, raceOpeningAccounts } from "./summary-pot-race";
import { POT_SETTLE, settleExtras } from "./summary-pot-settle";
import { findPdaSync, tailShapeProblem } from "./summary-vault";

type Meta = { address: Address; role: AccountRole };
type Slots = Record<string, { address: string }>;
export type PotCtx = {
  pots?: ReadonlyMap<string, Pot>;
  cluster?: Cluster;
  /**
   * Sprint 51: the pot's Cake the screen read, by the Cake's seat: a join of a race on Pyth prices passes each subject's sponsored
   * price account before its tail, derived here from the Cake's own feeds (`raceJoinLead`), never supplied by the caller.
   */
  cakes?: ReadonlyMap<string, Cake>;
};

export const POT_OPENINGS: readonly B[] = [B.PotOpen, B.HousePotOpen];
export const POT_JOINS: readonly B[] = [B.PotJoin, B.PotVoucherJoin];
export const POT_REVIEW: readonly B[] = [
  B.TeamPotConfirm,
  B.TeamPotVoid,
  B.TeamPotOpenContest,
  B.PotReread,
  B.AdminPotDecide,
];
export const POT_INSTRUCTIONS: readonly B[] = [
  ...POT_OPENINGS,
  ...POT_JOINS,
  B.PotAddPrize,
  B.PotCreatorCancel,
  ...POT_REVIEW,
  ...POT_SETTLE,
];

/**
 * The most proofs a re-read's page passes: one per record after the cursor, a baseline and a measure for each of a
 * Cake's ten subjects (`pot_reread.rs` `read_page`; `CAKE_MAX_SUBJECTS`, tests/sdk/contract-pot-open.test.ts).
 */
export const POT_REREAD_PROOFS_MAX = 20;
const TAKES = "it carries accounts the instruction does not take";
const utf8 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const key = (at: string) => getAddressEncoder().encode(at as Address) as Uint8Array;
const readOnly = (metas: readonly Meta[]) => metas.every((m) => m.role === AccountRole.READONLY);

/**
 * The token tail's length, by instruction: the program, the mint, the pot's token vault, then the move's own. An opening
 * takes the payer's account only when it is paid (`opening.rs`: `tail_len = if origin == Paid { 4 } else { 3 }`).
 */
const TAIL: Partial<Record<B, number>> = {
  [B.PotOpen]: 4,
  [B.HousePotOpen]: 3,
  [B.PotJoin]: 4,
  [B.PotVoucherJoin]: 5,
  [B.PotAddPrize]: 4,
};
const tailLength = (type: B, d: Record<string, any>) =>
  type === B.PotOpen && d.origin !== Origin.Paid ? 3 : TAIL[type]!;
/** The signer whose own USDC account pays a move, by the slot that names it. */
const PAYER: Partial<Record<B, string>> = {
  [B.PotOpen]: "creator",
  [B.PotJoin]: "baker",
  [B.PotVoucherJoin]: "baker",
  [B.PotAddPrize]: "sponsor",
};

/** The subjects an opening names (`asked.subject_count` of the ten). */
export const askedSubjects = (
  d: Record<string, any>,
): { source: number; field: number; group: number; direction: number; feedIndex: number }[] =>
  d.asked.subjects.slice(0, Math.min(d.asked.subjectCount, 10));

/** Why a pot move's token tail is not the pot's own, or `null`: its shape, the pot's token vault, the payer's account. */
function tailProblem(type: B, a: Slots, tail: readonly Meta[], length: number): string | null {
  const shape = tailShapeProblem(tail, length);
  if (shape) return shape;
  const vault = findPdaSync([utf8(SEEDS.vaultToken), key(a.pot.address)]);
  if (vault === null || tail[2]!.address !== vault)
    return `the token tail's third account is not the pot's token vault (${vault ?? "none derivable"})`;
  // The payer's own account is held on every USDC move that has one; only a credit or a house opening (tail of three) has none.
  const owner = PAYER[type] && !(type === B.PotOpen && length === 3) ? a[PAYER[type]!]?.address : undefined;
  if (!owner) return null;
  const ata = findPdaSync([key(owner), key(SPL_TOKEN_PROGRAM_ID), key(tail[1]!.address)], ATA_PROGRAM_ID);
  if (tail[3]!.address !== ata) return `the token tail's fourth account is not ${owner}'s own USDC account (${ata})`;
  // A voucher join's fifth account is the voucher's own held token account, which the program closes (Sprint 50, I-5).
  if (type !== B.PotVoucherJoin) return null;
  const held = findPdaSync([utf8(SEEDS.vaultToken), key(a.voucher.address)]);
  return held !== null && tail[4]!.address === held
    ? null
    : `the token tail's fifth account is not the voucher's own token account (${held ?? "none derivable"})`;
}

/**
 * The live price account an opening of F5 on a price passes first after its listed accounts: the feed's own sponsored
 * account, derived here from the feed index in the cluster's list (`opening.rs` `live_len`); `undefined` for any other opening,
 * `null` for a feed off the list.
 */
export function liveAccountOf(d: Record<string, any>, cluster: Cluster | undefined): string | null | undefined {
  const first = askedSubjects(d)[0];
  if (d.asked.format !== Format.Ranges || first?.source !== SubjectSource.PythPrice) return undefined;
  const entry = feedsOf(cluster ?? "devnet")[first.feedIndex];
  if (!entry) return null;
  const shard = Uint8Array.of(PYTH_SHARD & 0xff, (PYTH_SHARD >> 8) & 0xff);
  const feed = Uint8Array.from(entry[0].match(/../g)!.map((b) => Number.parseInt(b, 16)));
  return findPdaSync([shard, feed], PYTH_PUSH_ORACLE_ID);
}

/**
 * An opening's accounts after its own: a ranges question on a price takes its feed's own price account first, read-only (the
 * one account the summary trusts, for that pair only), then the tail of a USDC opening, and nothing else.
 */
function openingExtras(
  type: B,
  d: Record<string, any>,
  a: Slots,
  extra: readonly Meta[],
  cluster: Cluster | undefined,
): string | null {
  // A question on DBC curves (question 68) passes one curve a subject, read-only, in subject order, first after the listed
  // accounts (`opening_level::live_len`); the bytes name no curve, so the summary says each curve is read and trusts only that.
  const asked = askedSubjects(d);
  if (asked[0]?.source === SubjectSource.DbcGraduation) {
    const curves = extra.slice(0, asked.length);
    if (curves.length !== asked.length || curves.some((m) => m.role !== AccountRole.READONLY))
      return `a question on DBC curves takes one curve a subject (${asked.length}), read-only, first after the listed accounts`;
    if (new Set(curves.map((m) => m.address)).size !== curves.length)
      return "a question on DBC curves names each curve once";
    return openingTail(type, d, a, extra.slice(asked.length), " after the curves");
  }
  // A race on absolute targets passes each subject's own sponsored price account (Sprint 51), read-only, in subject order.
  const race = raceOpeningAccounts(d, asked, cluster);
  if (race !== undefined) {
    const got = leadingAccounts(
      extra,
      race,
      `a race on absolute targets takes each subject's own price account (${race.length}), read-only, in subject order, first after the listed accounts`,
    );
    return "problem" in got ? got.problem : openingTail(type, d, a, got.rest, " after the price accounts");
  }
  const live = liveAccountOf(d, cluster);
  if (live !== undefined) {
    const [first, ...rest] = extra;
    if (first === undefined || live === null || first.address !== live || first.role !== AccountRole.READONLY)
      return `a ranges question on a price takes its feed's own price account (${live ?? "none derivable"}), read-only, first after the listed accounts`;
    return openingTail(type, d, a, rest, " after the price account");
  }
  return openingTail(type, d, a, extra, " after the listed accounts");
}

/** An opening's token tail, and nothing else (no subject is read at opening). */
function openingTail(type: B, d: Record<string, any>, a: Slots, extra: readonly Meta[], where: string): string | null {
  const usdc = d.currency === Currency.Usdc;
  const length = usdc ? tailLength(type, d) : 0;
  if (extra.length !== length)
    return `a pot's opening takes ${usdc ? `a token tail of ${length} accounts` : "no account"}${where}, and nothing else`;
  return usdc ? tailProblem(type, a, extra, length) : null;
}

/** A join's or a prize's accounts after its own: `lead` read-only accounts at most, then the tail of a USDC pot. */
function moveExtras(type: B, a: Slots, all: readonly Meta[], ctx: PotCtx): string | null {
  // A join of a race on Pyth prices passes the race's sponsored price accounts first (`join_race::split`): the screen that read
  // the pot's Cake names them (`ctx.cakes`, derived from its feeds), the bytes cannot; an account of them not derived there is not trusted.
  const lead = POT_JOINS.includes(type) ? raceJoinLead(ctx.cakes?.get(a.cake.address)) : [];
  const got = leadingAccounts(
    all,
    lead,
    `a join of a race takes each subject's own price account (${lead.length}), read-only, in subject order, before its token tail`,
  );
  if ("problem" in got) return got.problem;
  const extra = got.rest;
  const read = ctx.pots?.get(a.pot.address);
  if (read === undefined)
    return extra.length > 0 ? `${TAKES}: a token tail is trusted only on a pot the screen read as USDC` : null;
  if (read.currency !== Currency.Usdc) return extra.length > 0 ? `${TAKES}: a SOL pot's move takes no account` : null;
  return tailProblem(type, a, extra, TAIL[type]!);
}

/** Why the accounts after a pot instruction's own are not what it takes; `undefined` for any other instruction. */
export function potExtras(
  type: B,
  d: Record<string, any>,
  a: Slots,
  extra: readonly Meta[],
  ctx: PotCtx,
): string | null | undefined {
  if (!POT_INSTRUCTIONS.includes(type)) return undefined;
  if (POT_OPENINGS.includes(type)) return openingExtras(type, d, a, extra, ctx.cluster);
  if (POT_JOINS.includes(type) || type === B.PotAddPrize) return moveExtras(type, a, extra, ctx);
  if (POT_SETTLE.includes(type)) return settleExtras(type, a, extra, ctx);
  if (type === B.PotReread)
    return extra.length <= POT_REREAD_PROOFS_MAX && readOnly(extra)
      ? null
      : `a pot's re-read takes at most ${POT_REREAD_PROOFS_MAX} proofs, read-only, after the listed accounts`;
  return extra.length === 0 ? null : TAKES;
}

/** Whether a pot move is in USDC: an opening's currency byte, or the pot the screen read; `false` when it read none. */
export const potInUsdc = (type: B, d: Record<string, any>, a: Slots, ctx: PotCtx): boolean =>
  POT_OPENINGS.includes(type) ? d.currency === Currency.Usdc : ctx.pots?.get(a.pot.address)?.currency === Currency.Usdc;
