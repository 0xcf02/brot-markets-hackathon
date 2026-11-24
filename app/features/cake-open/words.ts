/**
 * Purpose: what kind 19's creation box says about a question (QUESTION-FORMATS-SPEC 1.0.4 sections 6.0, 6.2, 6.3 and
 *          14): the draft's sentence while it is edited, and the prepared question's own on the review (Sprint 48's fix
 *          round, red team H1: the review says what is signed, its subjects in the Cake's order, the side YES backs
 *          first), each from the templates the campaign's page uses (../cake/copy.ts), each subject named as the page
 *          names it (a price by its ticker, a pool by its address shortened); F2's line in its unit, the period, the
 *          manipulable sentence on a pool question, and a pool question's earliest end (spec section 6.3). Pure.
 * Version: 0.2.0 (Sprint 48's fix round: `questionWords`, the review's; `earliestPoolEnd`; 0.1.0)
 * Sprint:  48 (lane qw)
 */
import {
  CAKE_LIMITS,
  Format,
  formatSol,
  formatUtc,
  isRefusal,
  MANIPULABLE,
  projectedStart,
  SITE_WORDS,
  SubjectSource,
  type CakeQuestion,
  type ChainTime,
  type EpochPace,
} from "@brot/sdk/read";

import { CAKE_COPY } from "../cake/copy";
import { cakePriceFeeds } from "../cake/feeds";
import { CAKE_OPEN } from "./copy";
import { isLine, isPools, lineOf, specOf, type CakeDraft } from "./question";

/** A price by its ticker ("SOL"), as the page names it. */
export const feedName = (index: string): string =>
  cakePriceFeeds()
    .find((f) => String(f.index) === index.trim())
    ?.label.replace(/\/USD$/, "") ?? CAKE_COPY.unknownFeed;

/** A pool by its address, shortened as the page names it. */
export const poolName = (value: string): string => {
  const a = value.trim();
  return a.length > 8 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a;
};

const sideName = (d: CakeDraft, values: readonly string[]) =>
  values
    .filter((v) => v.trim() !== "")
    .map(isPools(d.shape) ? poolName : feedName)
    .join(" + ");

/** A line in its source's unit, as the page shows it: SOL gained, or the change in % with its sign. */
const lineWord = (source: SubjectSource | undefined, line: bigint) =>
  source === SubjectSource.StakePoolSize
    ? `${formatSol(line)} SOL`
    : `${line < 0n ? "−" : "+"}${(Number(line < 0n ? -line : line) / 100).toFixed(2)}%`;

/** F2's line in its unit, as the page shows it. */
export function lineText(d: CakeDraft): string {
  const line = lineOf(d);
  return line === null ? "…" : lineWord(specOf(d.shape).source, line);
}

/** The draft's sentence while it is edited, with its question mark; `epochs` once the chain has been read. */
export function draftSentence(d: CakeDraft, deadline: bigint | null, epochs?: { e0: bigint; e1: bigint }): string {
  const [a, b] = [sideName(d, d.a) || "…", sideName(d, d.b) || "…"];
  const e = { from: epochs?.e0 ?? 0n, to: epochs?.e1 ?? 0n };
  const sentence = {
    "price-duel": () => CAKE_COPY.duelPrice(a, b, deadline === null ? "…" : formatUtc(deadline)),
    "rate-duel": () => CAKE_COPY.duelYield(a, b, e),
    "size-duel": () => CAKE_COPY.duelSize(a, b, e),
    "rate-line": () => CAKE_COPY.lineYield(a, lineText(d), e),
    "size-line": () => CAKE_COPY.lineSize(a, lineText(d), e),
  }[d.shape]();
  return `${sentence}?`;
}

/** The draft's two answers' names: the duel's two sides as typed, or F2's two labels. */
export const draftAnswers = (d: CakeDraft): { first: string; second: string } =>
  isLine(d.shape)
    ? { first: SITE_WORDS.above.en, second: SITE_WORDS.below.en }
    : { first: sideName(d, d.a) || "…", second: sideName(d, d.b) || "…" };

/** Section 14's manipulable sentence, on a pool question (anyone with money can move a pool's value). */
export const draftManipulable = (d: CakeDraft): string | null =>
  isPools(d.shape) ? MANIPULABLE["anyone-with-money"].en : null;

/** The draft's period line: the end on prices, the two epochs on pools. */
export const draftPeriod = (d: CakeDraft, deadline: bigint | null, epochs?: { e0: bigint; e1: bigint }) =>
  isPools(d.shape) && epochs
    ? CAKE_COPY.periodEpochs({ from: epochs.e0, to: epochs.e1 })
    : deadline === null
      ? null
      : CAKE_OPEN.ends(formatUtc(deadline));

type Subject = CakeQuestion["subjects"][number];
const subjectWord = (s: Subject) =>
  s.source === SubjectSource.PythPrice ? feedName(String(s.feedIndex ?? 0)) : poolName(s.pool ?? "");

/** What the review says of the prepared question, the one signed: its sentence, answers, period, manipulable line. */
export function questionWords(q: CakeQuestion) {
  const group = (g: number) =>
    q.subjects
      .filter((s) => (s.group ?? 0) === g)
      .map(subjectWord)
      .join(" + ");
  const source = q.subjects[0]?.source;
  const price = source === SubjectSource.PythPrice;
  const e = { from: q.epochStart ?? 0n, to: q.epochEnd ?? 0n };
  const date = formatUtc(q.deadlineAt);
  let sentence: string;
  let answers: { first: string; second: string };
  if (q.format === Format.OverUnder) {
    const [all, line] = [group(0), lineWord(source, q.line ?? 0n)];
    sentence =
      source === SubjectSource.StakePoolSize ? CAKE_COPY.lineSize(all, line, e) : CAKE_COPY.lineYield(all, line, e);
    answers = { first: SITE_WORDS.above.en, second: SITE_WORDS.below.en };
  } else {
    const [yes, no] = q.orderDesc ? [group(1), group(0)] : [group(0), group(1)];
    sentence = price
      ? CAKE_COPY.duelPrice(yes, no, date)
      : source === SubjectSource.StakePoolYield
        ? CAKE_COPY.duelYield(yes, no, e)
        : CAKE_COPY.duelSize(yes, no, e);
    answers = { first: yes, second: no };
  }
  const period = price ? CAKE_OPEN.ends(date) : CAKE_COPY.periodEpochs(e);
  return { sentence: `${sentence}?`, answers, period, manipulable: price ? null : MANIPULABLE["anyone-with-money"].en };
}

/** A pool question's earliest end: E1 at least E0 + 2 must start before it (`epochs_at_birth`), on the 300 s grid. */
export function earliestPoolEnd(chain: ChainTime, pace: EpochPace): bigint | null {
  try {
    const grid = CAKE_LIMITS.questionGridSecs;
    const after = projectedStart(chain.epoch + 3n, chain, pace) + 1n;
    return ((after + grid - 1n) / grid) * grid;
  } catch (error) {
    if (isRefusal(error)) return null;
    throw error;
  }
}
