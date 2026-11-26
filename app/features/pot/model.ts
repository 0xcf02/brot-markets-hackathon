/**
 * Purpose: what a pot's page says, as data (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 7.2, 7.7 and 14; Sprint 50): from the
 *          pot, its Cake and the chain's clock, through the SDK's mirrors alone: the question's sentence and kind, every
 *          answer in the question's own order with equal prominence (R-2: never sorted or hidden by money), each with its
 *          money, its share and what an entry of one unit would receive if it won, as the pot stands (an empty one with its
 *          own sentence); `potQuote`, the same for the amount typed; the F-07 note when every entry sits on one answer; the
 *          state, its words and the payments' progress; the effective entry close and the question's end; the measured
 *          period, each subject's change, the rent and the backstop; the time weight's sentences; the tied answers; the
 *          wallet's several answers; the demonstration's sentence. Pure, so a test reads it without a page.
 * Version: 0.2.0 (Sprint 50's fix round: the figures by amount, the state by progress and mode, the Clock's lock, the winners
 *          in review, the rent, the measured period and the changes; 0.1.0)
 * Sprint:  50 (lane qw)
 */
import {
  cakeIsDemo,
  curveWeight,
  Currency,
  formatSol,
  formatUtc,
  potAnswerNames,
  potPublicState,
  potStanding,
  type Cake,
  type ChainTime,
  type EpochPace,
  type Pot,
  type PotEntry,
  type PotPublicView,
  type PotStandingRow,
} from "@brot/sdk/read";
import { DEFAULT_POT_OPENING_RENTS } from "@brot/sdk/tx";

import { POT_COPY } from "./copy";
import {
  changesOf,
  clockLocked,
  closeOf,
  measuredOf,
  moneyText,
  stateKeyOf,
  stateLineOf,
  winnersOf,
} from "./model-parts";
import { potNotes } from "./notes";
import { potQuote } from "./quote";
import { questionOf } from "./question-line";

export { closeOf, moneyText, potQuote, questionOf };

const LAMPORTS = 1_000_000_000n;
const USDC_UNIT = 1_000_000n;

/** One answer of the page. */
export type AnswerCard = {
  index: number;
  name: string;
  /** Early money on it. */
  money: bigint;
  moneyText: string;
  /** Its share of the early money in whole percent (0 for an empty answer, never hidden). */
  percent: number;
  empty: boolean;
  /** What an entry of 1 SOL (1 USDC) made now would receive if the answer won, as the pot stands; `null` once nothing can join. */
  payLine: string | null;
  /** "Join <answer>", or `null` once entries are closed. */
  join: string | null;
  /** The wallet's money on it, when it has any, and the same as it is read. */
  mine: bigint | null;
  mineText: string | null;
  /** The answer won and the result is final (the pot's own winners once the snapshot is taken). */
  winner: boolean;
  /** The answer is the result as read, while the review can still change it. */
  leading: boolean;
  /** The subject's change, once the Cake resolved and both its records exist. */
  change: string | null;
};

export type PotPageModel = {
  /** The question, in a sentence. */
  question: string;
  kind: string;
  state: PotPublicView;
  stateWord: string;
  stateLine: string;
  answers: AnswerCard[];
  usdc: boolean;
  standing: string;
  /** The notes under the answers, in order; each is one sentence. */
  notes: string[];
  closeLine: string;
  endsLine: string;
  measuredLine: string | null;
  rentLine: string;
  reviewLine: string | null;
  backstopLine: string | null;
  /** The tip under the answers that says the figures are for 1 SOL, while entries are open. */
  payTip: string | null;
  weightLines: string[];
  mineLine: string | null;
  demo: boolean;
  tied: boolean;
  progress: string | null;
};

const popcount = (n: number) => n.toString(2).replace(/0/g, "").length;
const nameOf = (names: readonly string[], i: number) => names[i] ?? `Answer ${i + 1}`;

/** The pot's page as data (module documentation). `entries` are the wallet's own, if it is connected. */
export function potPageModel(a: {
  pot: Pot;
  cake: Cake;
  chain: ChainTime;
  entries?: readonly PotEntry[];
  pace?: EpochPace | null;
}): PotPageModel {
  const { pot, cake, chain } = a;
  const usdc = pot.currency === Currency.Usdc;
  const unit = usdc ? USDC_UNIT : LAMPORTS;
  const state = potPublicState(pot, chain, {
    // Sprint 51: a race's book closing before the deadline says "decided early" (the book's close and the deadline).
    cake: {
      state: cake.state,
      infoAt: cake.infoAt,
      format: cake.format,
      bookClosesAt: cake.bookClosesAt,
      deadlineAt: cake.content.deadlineAt,
    },
    locked: clockLocked(cake, chain),
  });
  const names = potAnswerNames(cake) ?? Array.from({ length: pot.answerCount }, (_, i) => `Answer ${i + 1}`);
  const open = state.state === "Open";
  const rows: PotStandingRow[] = potStanding(pot, chain.unixTimestamp, unit);
  const total = rows.reduce((sum, r) => sum + r.money, 0n);
  const mine = new Map((a.entries ?? []).map((e) => [e.answer, e.amount]));
  const won = winnersOf(pot, cake, state);
  const changes = changesOf(cake);
  const answers = rows.map((r): AnswerCard => {
    const name = nameOf(names, r.answer);
    const pays = moneyText(r.pays, usdc);
    const wins = (won.mask & (1 << r.answer)) !== 0;
    return {
      index: r.answer,
      name,
      money: r.money,
      moneyText: moneyText(r.money, usdc),
      percent: total === 0n ? 0 : Number((r.money * 100n) / total),
      empty: r.empty,
      payLine: !open ? null : r.empty ? POT_COPY.empty(pays, usdc) : POT_COPY.pays(pays, usdc),
      join: open ? POT_COPY.join(name) : null,
      mine: mine.get(r.answer) ?? null,
      mineText: mine.has(r.answer) ? moneyText(mine.get(r.answer)!, usdc) : null,
      winner: won.final && wins,
      leading: !won.final && wins,
      change: changes[r.answer] ?? null,
    };
  });
  const weight = open
    ? curveWeight(
        pot.opensAt,
        pot.entriesCloseAt,
        chain.unixTimestamp < pot.opensAt ? pot.opensAt : chain.unixTimestamp,
      )
    : 0n;
  const weightLines = open
    ? weight < 10_000n
      ? [
          POT_COPY.weight(usdc),
          POT_COPY.weightNow(`${(Number(weight) / 10_000).toFixed(2)} ${usdc ? "USDC" : "SOL"}`, usdc),
        ]
      : [POT_COPY.weight(usdc)]
    : [];
  const chosen = [...mine.entries()].filter(([, v]) => v > 0n).map(([i]) => nameOf(names, i));
  const key = stateKeyOf(state);
  return {
    question: questionOf(cake, names),
    kind: POT_COPY.kindOf(cake.format),
    state,
    stateWord: POT_COPY.state[key],
    stateLine: stateLineOf(state, pot),
    answers,
    usdc,
    standing: POT_COPY.standing(moneyText(total, usdc), answers.length, answers.filter((x) => !x.empty).length, usdc),
    notes: potNotes(pot, cake, open),
    closeLine: closeOf(cake, pot.entriesCloseAt, chain, a.pace),
    endsLine: `${POT_COPY.endsLabel}: ${formatUtc(pot.deadlineAt)}`,
    measuredLine: measuredOf(cake, pot.opensAt, pot.deadlineAt),
    rentLine: POT_COPY.rentPage(formatSol(DEFAULT_POT_OPENING_RENTS)),
    reviewLine:
      state.state === "InReview" && state.reviewEndsAt !== null
        ? POT_COPY.reviewEnds(formatUtc(state.reviewEndsAt))
        : null,
    backstopLine: key === "Final" && state.backstopAt !== null ? POT_COPY.backstop(formatUtc(state.backstopAt)) : null,
    payTip: open ? POT_COPY.payTip : null,
    weightLines,
    mineLine: chosen.length === 0 ? null : POT_COPY.mine(chosen),
    demo: cakeIsDemo(cake),
    tied: won.final && popcount(won.mask) > 1,
    progress:
      state.progress && (key === "Paying" || key === "Paid" || key === "Settled")
        ? POT_COPY.progress(state.progress.entriesSettled, state.progress.entryCount)
        : null,
  };
}
