/**
 * Purpose: a kind 19 campaign as its pages say it (QUESTION-FORMATS-SPEC 1.0.3 sections 3.3, 6.2, 6.3, 7.9 and 14): its
 *          Cake read through the SDK (`viewCake`), the two answers' names in place of YES and NO ("Above" and "Below"
 *          on F2, a duel's two sides by their subjects' names on F3), the question's sentence, the measured period and
 *          the share of it that has passed, and the Cake's flags (a house demonstration, the manipulable sentence).
 *          Pure: the reads are the page's and the list's (the Cake is the campaign's metric account).
 * Version: 0.1.0
 * Sprint:  47 (lane qw: the Cake and kind 19)
 *
 * No page calls a kind 19 answer YES or NO: a Cake the site cannot read names them "First answer" and "Second answer"
 * [PROP]. Every word here shows only on a kind 19 campaign, which the program opens only while bit 19 is on.
 */
import {
  bytesToHex,
  cakeIsDemo,
  cakeIsManipulable,
  feedLabel,
  feedSymbol,
  Format,
  isRefusal,
  ReaderKind,
  SITE_WORDS,
  SubjectSource,
  usedSubjects,
  viewCake,
  type Cake,
  type FetchedAccount,
} from "@brot/sdk/read";

import { CAKE_COPY } from "./copy";

export type AnswerNames = { readonly yes: string; readonly no: string };
/** Every other kind's two answers. */
export const YES_NO: AnswerNames = { yes: "YES", no: "NO" };

type Subject = Cake["subjects"][number];
const POOLS: readonly number[] = [SubjectSource.StakePoolYield, SubjectSource.StakePoolSize];

/** The campaign's Cake, when it is kind 19 and its metric account reads as one; `null` otherwise. */
export function cakeOf(campaign: { kind: number }, metric: FetchedAccount | null | undefined): Cake | null {
  if (campaign.kind !== ReaderKind.CakeAnswer || !metric) return null;
  try {
    return viewCake(metric);
  } catch (error) {
    if (isRefusal(error)) return null;
    throw error;
  }
}

/** A subject's name: a price by its feed's ticker ("SOL"), a stake pool by its address, shortened. */
export function subjectName(s: Subject): string {
  if (POOLS.includes(s.source)) return `${s.account.slice(0, 4)}…${s.account.slice(-4)}`;
  const symbol = feedSymbol(bytesToHex(Uint8Array.from(s.feedId)));
  return symbol ? feedLabel(symbol).replace(/\/USD$/, "") : CAKE_COPY.unknownFeed;
}

/** A duel's side: its subjects' names, joined. */
const sideOf = (cake: Cake, group: number) =>
  usedSubjects(cake)
    .filter((s) => s.group === group)
    .map(subjectName)
    .join(" + ");

/**
 * A duel's sides in the order its question reads: the side whose greater change is YES first. YES is group 0's greater
 * change, or with `order_desc` group 0's lower one, so then group 1's greater (outcome.rs); a tie is the other side.
 */
const duelSides = (cake: Cake): [string, string] =>
  cake.content.orderDesc ? [sideOf(cake, 1), sideOf(cake, 0)] : [sideOf(cake, 0), sideOf(cake, 1)];

/** The two answers' names: F2's "Above" and "Below", a duel's two sides, or the neutral pair when unread. */
export function answerNamesOf(cake: Cake | null): AnswerNames {
  if (cake?.format === Format.OverUnder) return { yes: SITE_WORDS.above.en, no: SITE_WORDS.below.en };
  if (cake?.format === Format.Duel) {
    const [yes, no] = duelSides(cake);
    return { yes, no };
  }
  return CAKE_COPY.neutral;
}

/** The names a campaign's two answers go by on its pages: YES and NO but on kind 19. */
export const answersFor = (campaign: { kind: number }, cake: Cake | null): AnswerNames =>
  campaign.kind === ReaderKind.CakeAnswer ? answerNamesOf(cake) : YES_NO;

const reads = (cake: Cake, source: SubjectSource) => usedSubjects(cake).some((s) => s.source === source);

/** The question's sentence, without its date (the page shows the period beside it). */
export function cakeSentence(cake: Cake | null): string {
  if (!cake) return CAKE_COPY.unread;
  const all = usedSubjects(cake).map(subjectName).join(" + ");
  if (cake.format === Format.Duel) {
    const [a, b] = duelSides(cake);
    if (reads(cake, SubjectSource.StakePoolSize)) return CAKE_COPY.duelSize(a, b);
    if (reads(cake, SubjectSource.StakePoolYield)) return CAKE_COPY.duelYield(a, b);
    return CAKE_COPY.duelPrice(a, b);
  }
  if (cake.format === Format.OverUnder) {
    const line = cake.content.line;
    return reads(cake, SubjectSource.StakePoolYield) ? CAKE_COPY.lineYield(all, line) : CAKE_COPY.lineSize(all, line);
  }
  return CAKE_COPY.unread;
}

/** The share of the measured period that has passed at `now`, in whole percent, 0 to 100. */
export function elapsedPercent(cake: Pick<Cake, "content">, now: bigint): number {
  const { opensAt, deadlineAt } = cake.content;
  if (deadlineAt <= opensAt || now <= opensAt) return 0;
  if (now >= deadlineAt) return 100;
  return Number(((now - opensAt) * 100n) / (deadlineAt - opensAt));
}

/** Section 14's elapsed-time sentence, for a share of the period. */
export const elapsedLine = (percent: number) => SITE_WORDS.elapsed.en.replace("X%", `${percent}%`);

/** What a page's rule tables read of a kind 19 campaign (./copy.ts `CakeTerms`); nothing for any other kind. */
export const cakeTermsOf = (campaign: { kind: number }, cake: Cake | null) =>
  campaign.kind === ReaderKind.CakeAnswer
    ? { answers: answerNamesOf(cake), line: cake?.format === Format.OverUnder }
    : {};

/** The Cake's flags, as the page names them. */
export const cakeFlags = (cake: Cake | null) => ({
  demo: cake !== null && cakeIsDemo(cake),
  manipulable: cake !== null && cakeIsManipulable(cake),
});
