/**
 * Purpose: the signed-bytes summary's checks of a pot's instructions (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 5.1, 7.8
 *          and 8.2; Sprint 49's 55 to 59, 63 to 67 and 77): exactly the accounts each takes after its listed ones, and
 *          nothing else trusted. An opening: a level format's live price accounts (at most four), then one account per
 *          subject read at opening, in subject order, all read-only, then a USDC opening's token tail (its currency is
 *          in the bytes). A join: what the pot's lock reads, read-only, then the token tail, only on a pot the screen
 *          read as USDC. A prize: the token tail alone. A re-read: its proofs, read-only. The review's and the cancel's
 *          take nothing. The tail's third account is the pot's own token vault and its fourth the payer's own USDC
 *          account, both derived here. The words are ./summary-pot-words.ts's. The devnet build's instructions only
 *          (./summary-cluster.ts refuses them elsewhere).
 * Version: 0.1.0
 * Sprint:  49 (lane qw: the pot's builders)
 */
import { AccountRole, getAddressEncoder, type Address } from "@solana/kit";

import type { Pot } from "../idl/generated/accounts";
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { SubjectSource } from "../idl/generated/types";
import { Currency, SEEDS, SPL_TOKEN_PROGRAM_ID } from "../read/constants";
import { ATA_PROGRAM_ID } from "../read/constants-v1";
import { POT_LIVE_PRICES_MAX } from "./builders/pot-question";
import { findPdaSync, tailShapeProblem } from "./summary-vault";

type Meta = { address: Address; role: AccountRole };
type Slots = Record<string, { address: string }>;
export type PotCtx = { pots?: ReadonlyMap<string, Pot> };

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
];

/** The most accounts a join's lock, or a re-read's page, passes: one per subject of the Cake. */
export const POT_SUBJECT_ACCOUNTS_MAX = 10;
const TAKES = "it carries accounts the instruction does not take";
const utf8 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const key = (at: string) => getAddressEncoder().encode(at as Address) as Uint8Array;
const readOnly = (metas: readonly Meta[]) => metas.every((m) => m.role === AccountRole.READONLY);

/** The token tail's length, by instruction: the program, the mint, the pot's token vault, then the move's own. */
const TAIL: Partial<Record<B, number>> = {
  [B.PotOpen]: 4,
  [B.HousePotOpen]: 3,
  [B.PotJoin]: 4,
  [B.PotVoucherJoin]: 5,
  [B.PotAddPrize]: 4,
};
/** The signer whose own USDC account pays a move, by the slot that names it. */
const PAYER: Partial<Record<B, string>> = {
  [B.PotOpen]: "creator",
  [B.PotJoin]: "baker",
  [B.PotVoucherJoin]: "baker",
  [B.PotAddPrize]: "sponsor",
};

/** The subjects an opening names (`asked.subject_count` of the ten). */
export const askedSubjects = (d: Record<string, any>): { source: number; group: number; feedIndex: number }[] =>
  d.asked.subjects.slice(0, Math.min(d.asked.subjectCount, 10));

/** Why a pot move's token tail is not the pot's own, or `null`: its shape, the pot's token vault, the payer's account. */
function tailProblem(type: B, a: Slots, tail: readonly Meta[]): string | null {
  const shape = tailShapeProblem(tail, TAIL[type]!);
  if (shape) return shape;
  const vault = findPdaSync([utf8(SEEDS.vaultToken), key(a.pot.address)]);
  if (vault === null || tail[2]!.address !== vault)
    return `the token tail's third account is not the pot's token vault (${vault ?? "none derivable"})`;
  const owner = PAYER[type] ? a[PAYER[type]!]?.address : undefined;
  if (!owner) return null;
  const ata = findPdaSync([key(owner), key(SPL_TOKEN_PROGRAM_ID), key(tail[1]!.address)], ATA_PROGRAM_ID);
  return tail[3]!.address === ata
    ? null
    : `the token tail's fourth account is not ${owner}'s own USDC account (${ata})`;
}

/** An opening's accounts after its own: the live prices, the subjects read at opening, the tail of a USDC opening. */
function openingExtras(type: B, d: Record<string, any>, a: Slots, extra: readonly Meta[]): string | null {
  const usdc = d.currency === Currency.Usdc;
  const tailLength = usdc ? TAIL[type]! : 0;
  const read = askedSubjects(d).filter((s) => s.source !== SubjectSource.PythPrice).length;
  const head = extra.slice(0, Math.max(extra.length - tailLength, 0));
  if (head.length < read || head.length > read + POT_LIVE_PRICES_MAX || !readOnly(head))
    return `a pot's opening takes at most ${POT_LIVE_PRICES_MAX} live price accounts and one account per subject read at opening, read-only, after the listed accounts${usdc ? ", then its token tail" : ", and nothing else"}`;
  return usdc ? tailProblem(type, a, extra.slice(head.length)) : null;
}

/** A join's or a prize's accounts after its own: `lead` read-only accounts at most, then the tail of a USDC pot. */
function moveExtras(type: B, a: Slots, extra: readonly Meta[], ctx: PotCtx, lead: number): string | null {
  const at = extra.findIndex((m) => m.address === SPL_TOKEN_PROGRAM_ID);
  const [head, tail] = at < 0 ? [extra, []] : [extra.slice(0, at), extra.slice(at)];
  if (head.length > lead || !readOnly(head))
    return lead === 0
      ? TAKES
      : `a pot's join takes at most ${lead} lock accounts, read-only, after the listed accounts`;
  const read = ctx.pots?.get(a.pot.address);
  if (read === undefined)
    return tail.length > 0 ? `${TAKES}: a token tail is trusted only on a pot the screen read as USDC` : null;
  if (read.currency !== Currency.Usdc) return tail.length > 0 ? `${TAKES}: a SOL pot's move takes no token tail` : null;
  return tailProblem(type, a, tail);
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
  if (POT_OPENINGS.includes(type)) return openingExtras(type, d, a, extra);
  if (POT_JOINS.includes(type)) return moveExtras(type, a, extra, ctx, POT_SUBJECT_ACCOUNTS_MAX);
  if (type === B.PotAddPrize) return moveExtras(type, a, extra, ctx, 0);
  if (type === B.PotReread)
    return extra.length <= POT_SUBJECT_ACCOUNTS_MAX && readOnly(extra)
      ? null
      : `a pot's re-read takes at most ${POT_SUBJECT_ACCOUNTS_MAX} proofs, read-only, after the listed accounts`;
  return extra.length === 0 ? null : TAKES;
}

/** Whether a pot move is in USDC: an opening's currency byte, or the pot the screen read; `false` when it read none. */
export const potInUsdc = (type: B, d: Record<string, any>, a: Slots, ctx: PotCtx): boolean =>
  POT_OPENINGS.includes(type) ? d.currency === Currency.Usdc : ctx.pots?.get(a.pot.address)?.currency === Currency.Usdc;
