/**
 * Purpose: what kind 19's creation box says about the draft before it is opened (QUESTION-FORMATS-SPEC 1.0.4 sections
 *          6.0, 6.2, 6.3 and 14): the question's sentence from the same templates the campaign's page uses
 *          (../cake/copy.ts: F3's on prices, F2's and the pool sentences by epoch), its subjects named as the page will
 *          name them (a price by its ticker, a pool by its address shortened, the SDK's `cakeSubjectName` rule), F2's
 *          line in its unit, the period, and the manipulable sentence on a pool question (section 3.2: a donation or a
 *          deposit moves a pool). Pure.
 * Version: 0.1.0
 * Sprint:  48 (lane qw)
 */
import { formatSol, formatUtc, MANIPULABLE, SITE_WORDS, SubjectSource } from "@brot/sdk/read";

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

/** F2's line in its unit, as the page shows it: the change in % with its sign, or SOL gained. */
export function lineText(d: CakeDraft): string {
  const line = lineOf(d);
  if (line === null) return "…";
  if (specOf(d.shape).source === SubjectSource.StakePoolSize) return `${formatSol(line)} SOL`;
  const abs = line < 0n ? -line : line;
  return `${line < 0n ? "−" : "+"}${(Number(abs) / 100).toFixed(2)}%`;
}

/** The question's sentence, with its question mark; `epochs` once the chain has been read. */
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

/** The two answers' names, as the page will name them: the duel's two sides, or F2's two labels. */
export const draftAnswers = (d: CakeDraft): { first: string; second: string } =>
  isLine(d.shape)
    ? { first: SITE_WORDS.above.en, second: SITE_WORDS.below.en }
    : { first: sideName(d, d.a) || "…", second: sideName(d, d.b) || "…" };

/** Section 14's manipulable sentence, on a pool question (anyone with money can move a pool's value). */
export const draftManipulable = (d: CakeDraft): string | null =>
  isPools(d.shape) ? MANIPULABLE["anyone-with-money"].en : null;

/** The period line: the end on prices, the two epochs on pools. */
export const draftPeriod = (d: CakeDraft, deadline: bigint | null, epochs?: { e0: bigint; e1: bigint }) =>
  isPools(d.shape) && epochs
    ? CAKE_COPY.periodEpochs({ from: epochs.e0, to: epochs.e1 })
    : deadline === null
      ? null
      : CAKE_OPEN.ends(formatUtc(deadline));
