/**
 * Purpose: a kind 19 campaign's two answers by name (QUESTION-FORMATS-SPEC 1.0.3 sections 6.2, 6.3 and 14), one helper
 *          for the site's every surface and the signed-bytes summary (the fix round's items 1 and 6): F2's "Above" and
 *          "Below"; a duel's two sides by their subjects' names, in the order its question reads.
 * Version: 0.1.0
 * Sprint:  47 (lane qw, the fix round)
 *
 * The first name is the answer `resolve_campaign` records as YES and the second NO (outcome.rs): a duel's YES is group
 * 0's greater change, or with `order_desc` its lower one, which is group 1's greater; a tie is the second answer. `null`
 * when there is no Cake in hand or its format names no answers: the caller says "the first answer", never YES.
 */
import type { Cake } from "../idl/generated/accounts";
import { Format, SubjectSource } from "../idl/generated/types";
import { bytesToHex } from "./bytes";
import { usedSubjects } from "./cake";
import { feedLabel, feedSymbol } from "./feeds";
import { SITE_WORDS } from "./catalogue/words";

export type CakeAnswerNames = { readonly yes: string; readonly no: string };

type Subject = Cake["subjects"][number];
const POOLS: readonly number[] = [SubjectSource.StakePoolYield, SubjectSource.StakePoolSize];

/** A subject's name: a price by its feed's ticker ("SOL"), a stake pool by its address, shortened; `null` off the list. */
export function cakeSubjectName(s: Subject): string | null {
  if (POOLS.includes(s.source)) return `${s.account.slice(0, 4)}…${s.account.slice(-4)}`;
  // A pot's DBC curve (question 68) has no ticker: it is told by its address, shortened.
  if (s.source === SubjectSource.DbcGraduation) return `Curve ${s.account.slice(0, 4)}…${s.account.slice(-4)}`;
  const symbol = feedSymbol(bytesToHex(Uint8Array.from(s.feedId)));
  return symbol ? feedLabel(symbol).replace(/\/USD$/, "") : null;
}

/** A duel's side: its subjects' names, joined (`unknown` for a feed off the list). */
const sideOf = (cake: Cake, group: number, unknown: string) =>
  usedSubjects(cake)
    .filter((s) => s.group === group)
    .map((s) => cakeSubjectName(s) ?? unknown)
    .join(" + ");

/** The two answers' names, the first being the one recorded as YES; `null` when the Cake names none. */
export function cakeAnswerNames(cake: Cake | null | undefined, unknown = "?"): CakeAnswerNames | null {
  if (cake?.format === Format.OverUnder) return { yes: SITE_WORDS.above.en, no: SITE_WORDS.below.en };
  if (cake?.format !== Format.Duel) return null;
  const [first, second] = cake.content.orderDesc ? [1, 0] : [0, 1];
  return { yes: sideOf(cake, first, unknown), no: sideOf(cake, second, unknown) };
}
