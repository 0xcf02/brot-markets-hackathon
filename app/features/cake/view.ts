/**
 * Purpose: a kind 19 campaign as its pages say it (QUESTION-FORMATS-SPEC 1.0.3 sections 3.3, 3.4, 6.0, 6.2, 6.3, 7.9 and
 *          14): its Cake read through the SDK (`viewCake`), the two answers' names in place of YES and NO (the SDK's
 *          `cakeAnswerNames`: "Above" and "Below" on F2, a duel's two sides by their subjects' names on F3), the
 *          question's sentence from the catalogue's template, what it reads and its epochs, the measured period and the
 *          share of it that has passed, a pool question's earlier entry close, and the Cake's flags (a house
 *          demonstration, the manipulable sentence). Pure: the reads are the page's and the list's.
 * Version: 0.2.0 (the fix round: one naming helper for every surface, sentences and rules by source, pools by epoch)
 * Sprint:  47 (lane qw: the Cake and kind 19)
 *
 * No page calls a kind 19 answer YES or NO: a Cake the site cannot read names them "First answer" and "Second answer"
 * [PROP]. Every word here shows only on a kind 19 campaign, which the program opens only while bit 19 is on.
 */
import {
  CAKE_FLAGS,
  cakeAnswerNames,
  cakeIsDemo,
  cakeIsManipulable,
  cakeSubjectName,
  Format,
  formatSol,
  formatUtc,
  isRefusal,
  ReaderKind,
  SITE_WORDS,
  SubjectSource,
  usedSubjects,
  viewCake,
  type Cake,
  type FetchedAccount,
} from "@brot/sdk/read";

import { CAKE_COPY, type CakeSource, type CakeTerms, type Epochs } from "./copy";

export type AnswerNames = { readonly yes: string; readonly no: string };
/** Every other kind's two answers. */
export const YES_NO: AnswerNames = { yes: "YES", no: "NO" };

type Subject = Cake["subjects"][number];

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
export const subjectName = (s: Subject): string => cakeSubjectName(s) ?? CAKE_COPY.unknownFeed;

/** The two answers' names: F2's "Above" and "Below", a duel's two sides, or the neutral pair when unread. */
export const answerNamesOf = (cake: Cake | null): AnswerNames =>
  cakeAnswerNames(cake, CAKE_COPY.unknownFeed) ?? CAKE_COPY.neutral;

/**
 * The names a list's card or row of `kind` (the reader kind's name or byte) goes by: YES and NO, or on kind 19 its Cake's
 * names when read, else the neutral pair; never YES or NO on kind 19 (red team H1).
 */
export const kindAnswers = (kind: string | number, cake?: { answers: AnswerNames } | null): AnswerNames =>
  kind === "CakeAnswer" || kind === ReaderKind.CakeAnswer ? (cake?.answers ?? CAKE_COPY.neutral) : YES_NO;

/** The names a campaign's two answers go by on its pages: YES and NO but on kind 19. */
export const answersFor = (campaign: { kind: number }, cake: Cake | null): AnswerNames =>
  campaign.kind === ReaderKind.CakeAnswer ? answerNamesOf(cake) : YES_NO;

const reads = (cake: Cake, source: SubjectSource) => usedSubjects(cake).some((s) => s.source === source);

/** What the question reads: prices, a pool's SOL per token (its rate), or a pool's SOL (its size). */
export const cakeSource = (cake: Cake): CakeSource =>
  reads(cake, SubjectSource.StakePoolSize) ? "size" : reads(cake, SubjectSource.StakePoolYield) ? "rate" : "price";

/** A pool question's two epochs (E0, E1); `undefined` on prices. */
export const cakeEpochs = (cake: Cake): Epochs | undefined =>
  cakeSource(cake) === "price" ? undefined : { from: cake.content.epochStart, to: cake.content.epochEnd };

/** F2's line in its unit: the rate's change in % with its sign, or SOL gained. */
export function lineTextOf(cake: Cake): string {
  const line = cake.content.line;
  if (cakeSource(cake) === "size") return `${formatSol(line)} SOL`;
  return `${line < 0n ? "−" : "+"}${(Number(line < 0n ? -line : line) / 100).toFixed(2)}%`;
}

/** A duel's sides in the order its question reads (the SDK's names: YES first). */
const duelSides = (cake: Cake): [string, string] => {
  const names = answerNamesOf(cake);
  return [names.yes, names.no];
};

/** The question's sentence, from the catalogue's template for its format (section 6.0); its "?" is the page's. */
export function cakeSentence(cake: Cake | null): string {
  if (!cake) return CAKE_COPY.unread;
  const all = usedSubjects(cake).map(subjectName).join(" + ");
  const e = cakeEpochs(cake);
  if (cake.format === Format.Duel) {
    const [a, b] = duelSides(cake);
    if (e) return cakeSource(cake) === "size" ? CAKE_COPY.duelSize(a, b, e) : CAKE_COPY.duelYield(a, b, e);
    return CAKE_COPY.duelPrice(a, b, formatUtc(cake.content.deadlineAt));
  }
  if (cake.format === Format.OverUnder && e) {
    const line = lineTextOf(cake);
    return cakeSource(cake) === "size" ? CAKE_COPY.lineSize(all, line, e) : CAKE_COPY.lineYield(all, line, e);
  }
  return CAKE_COPY.unread;
}

/**
 * The share of the measured period that has passed, in whole percent, 0 to 100: from the opening's minute to the
 * deadline on prices; on pools from epoch E0 to epoch E1, counted in whole epochs (`epoch`, the chain's).
 */
export function elapsedPercent(cake: Pick<Cake, "content" | "subjects" | "subjectCount">, now: bigint, epoch?: bigint) {
  const { opensAt, deadlineAt, epochStart: e0, epochEnd: e1 } = cake.content;
  if (epoch !== undefined && e1 > e0 && cakeSource(cake as Cake) !== "price") {
    if (epoch <= e0) return 0;
    return epoch >= e1 ? 100 : Number(((epoch - e0) * 100n) / (e1 - e0));
  }
  if (deadlineAt <= opensAt || now <= opensAt) return 0;
  if (now >= deadlineAt) return 100;
  return Number(((now - opensAt) * 100n) / (deadlineAt - opensAt));
}

/** Section 14's elapsed-time sentence, for a share of the period. */
export const elapsedLine = (percent: number) => SITE_WORDS.elapsed.en.replace("X%", `${percent}%`);

/** The epoch at whose start a pool question's entries close (`cakeLocked`): E1−1 on a rate, E1 on a size; else null. */
export function poolCloseEpoch(cake: Cake | null): bigint | null {
  if (!cake) return null;
  const e1 = cake.content.epochEnd;
  const source = cakeSource(cake);
  if (source === "price" || e1 === 0n) return null;
  return source === "rate" ? e1 - 1n : e1;
}

/** The entry-close line's tail on a pool question: ", or at the start of epoch N, if that comes first"; else "". */
export const earlierClose = (campaign: { kind: number }, metric: FetchedAccount | null | undefined): string => {
  const epoch = poolCloseEpoch(cakeOf(campaign, metric));
  return epoch === null ? "" : `, ${CAKE_COPY.orEpoch(epoch)}`;
};

/** The state card's line once a pool question's lock closed its entries; `null` on any other campaign. */
export const cakeClosedLine = (campaign: { kind: number }, metric: FetchedAccount | null | undefined) => {
  const epoch = poolCloseEpoch(cakeOf(campaign, metric));
  return epoch === null ? null : CAKE_COPY.closedEpoch(epoch);
};

/** What a page's rule tables read of a kind 19 campaign (./copy.ts `CakeTerms`); nothing for any other kind. */
export const cakeTermsOf = (campaign: { kind: number }, cake: Cake | null): CakeTerms =>
  campaign.kind !== ReaderKind.CakeAnswer
    ? {}
    : cake
      ? {
          answers: answerNamesOf(cake),
          line: cake.format === Format.OverUnder,
          source: cakeSource(cake),
          epochs: cakeEpochs(cake),
          lineText: cake.format === Format.OverUnder ? lineTextOf(cake) : undefined,
        }
      : { answers: CAKE_COPY.neutral };

/** The Cake's flags, as the page names them. */
export const cakeFlags = (cake: Cake | null) => ({
  demo: cake !== null && cakeIsDemo(cake),
  manipulable: cake !== null && cakeIsManipulable(cake),
  /** Sprint 55: an R3 question, counted by Brot from the ledger by a published rule (`CAKE_FLAG_LEDGER`). */
  ledger: cake !== null && (cake.flags & CAKE_FLAGS.ledger) !== 0,
});
