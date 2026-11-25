/**
 * Purpose: what a pot's page says, as data (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 7.2, 7.7 and 14; Sprint 50): from the
 *          pot, its Cake and the chain's clock, through the SDK's mirrors alone: the question's sentence and kind, every
 *          answer in the question's own order with equal prominence (R-2: never sorted or hidden by money), each with its
 *          money, its share and what a unit entered now would receive if it won, an empty one with section 14's sentence; the
 *          F-07 note when every entry sits on one answer; the state, its words and the payments' progress; the effective
 *          entry close; the time weight's sentences; the "falls most" note (Q-9c); the tied answers; the wallet's several
 *          answers; the demonstration's sentence; and the lines on the rent and the opening prize's return. Pure, so a test
 *          reads it without a page.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import {
  cakeIsDemo,
  cakeSubjectName,
  FORMAT_TEMPLATES,
  usedSubjects,
  curveWeight,
  formatBps,
  formatScaled,
  formatSol,
  formatUtc,
  Format,
  SubjectSource,
  potAnswerNames,
  potPublicState,
  potSitsOnOneAnswer,
  potStanding,
  Currency,
  type Cake,
  type ChainTime,
  type Pot,
  type PotEntry,
  type PotPublicView,
  type PotStandingRow,
} from "@brot/sdk/read";

import { POT_COPY } from "./copy";

const LAMPORTS = 1_000_000_000n;
const USDC_UNIT = 1_000_000n;

/** A pot's money as a person reads it: SOL to nine places trimmed, USDC to six. */
export function moneyText(units: bigint, usdc: boolean): string {
  const text = usdc ? formatScaled(units, -6) : formatSol(units);
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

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
  /** Section 14's empty-answer sentence, or what a unit entered now would receive at least, if it wins; `null` once nothing can join. */
  payLine: string | null;
  /** "Join <answer>", or `null` once entries are closed. */
  join: string | null;
  /** The wallet's money on it, when it has any, and the same as it is read. */
  mine: bigint | null;
  mineText: string | null;
  /** The answer won (once the Cake resolved). */
  winner: boolean;
};

/** "a, b or c". */
const listed = (names: readonly string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;

/** The question's sentence, from the catalogue's template for its format (section 6.0); its "?" stays. */
export function questionOf(cake: Cake, names: readonly string[]): string {
  const date = formatUtc(cake.content.deadlineAt);
  if (cake.format === Format.MultipleChoice) {
    const verb = cake.content.orderDesc ? "falls" : "rises";
    return `Which ${verb} most by ${date}: ${listed(names)}?`;
  }
  if (cake.format === Format.Ranges) {
    const subject = usedSubjects(cake)[0];
    const what = (subject && cakeSubjectName(subject)) ?? "it";
    return FORMAT_TEMPLATES.F5.en.replace("{subject}", what).replace("{date}", date).replace("{ranges}", listed(names));
  }
  return POT_COPY.kindOf(cake.format);
}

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
  weightLines: string[];
  mineLine: string | null;
  demo: boolean;
  tied: boolean;
  progress: string | null;
};

const popcount = (n: number) => n.toString(2).replace(/0/g, "").length;

/**
 * The effective entry close (section 3.4): the pot's own time, and where the question reads the Clock, which locks entries
 * when the measure becomes knowable (an epoch's start), the lock too, "if that comes first".
 */
export function closeOf(cake: Cake, entriesCloseAt: bigint): string {
  const base = `${POT_COPY.closeLabel}: ${formatUtc(entriesCloseAt)}`;
  return usedSubjects(cake).some((s) => s.source === SubjectSource.Clock) ? `${base}, ${POT_COPY.closeLock}` : base;
}

/** The pot's page as data (module documentation). `entries` are the wallet's own, if it is connected. */
export function potPageModel(a: {
  pot: Pot;
  cake: Cake;
  chain: ChainTime;
  entries?: readonly PotEntry[];
}): PotPageModel {
  const { pot, cake, chain } = a;
  const usdc = pot.currency === Currency.Usdc;
  const unit = usdc ? USDC_UNIT : LAMPORTS;
  const state = potPublicState(pot, chain, { cake: { state: cake.state, infoAt: cake.infoAt } });
  const names = potAnswerNames(cake) ?? Array.from({ length: pot.answerCount }, (_, i) => `Answer ${i + 1}`);
  const open = state.state === "Open";
  const rows: PotStandingRow[] = potStanding(pot, chain.unixTimestamp, unit);
  const total = rows.reduce((sum, r) => sum + r.money, 0n);
  const mine = new Map((a.entries ?? []).map((e) => [e.answer, e.amount]));
  const resolved = state.state !== "Open" && state.state !== "Closed" && state.state !== "InReview";
  const answers = rows.map((r): AnswerCard => {
    const name = names[r.answer] ?? `Answer ${r.answer + 1}`;
    const pays = moneyText(r.pays, usdc);
    return {
      index: r.answer,
      name,
      money: r.money,
      moneyText: moneyText(r.money, usdc),
      percent: total === 0n ? 0 : Number((r.money * 100n) / total),
      empty: r.empty,
      payLine: !open
        ? null
        : r.empty
          ? POT_COPY.empty(`${pays} ${usdc ? "USDC" : "SOL"}`, usdc)
          : POT_COPY.pays(pays, usdc),
      join: open ? POT_COPY.join(name) : null,
      mine: mine.get(r.answer) ?? null,
      mineText: mine.has(r.answer) ? moneyText(mine.get(r.answer)!, usdc) : null,
      winner: resolved && (pot.winners & (1 << r.answer)) !== 0,
    };
  });
  const holding = answers.filter((x) => !x.empty).length;
  const notes: string[] = [];
  if (open && potSitsOnOneAnswer(pot)) notes.push(POT_COPY.oneAnswer(formatBps(pot.feeBps).replace(".00%", "%")));
  if (cake.format === Format.MultipleChoice && cake.content.orderDesc) notes.push(POT_COPY.fallsMost);
  notes.push(POT_COPY.prizeBack);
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
  const chosen = [...mine.entries()].filter(([, v]) => v > 0n).map(([i]) => names[i] ?? `Answer ${i + 1}`);
  const word = state.state as keyof typeof POT_COPY.state;
  return {
    question: questionOf(cake, names),
    kind: POT_COPY.kindOf(cake.format),
    state,
    stateWord: POT_COPY.state[word],
    stateLine: POT_COPY.stateLine[word],
    answers,
    usdc,
    standing: POT_COPY.standing(moneyText(total, usdc), answers.length, holding, usdc),
    notes,
    closeLine: closeOf(cake, pot.entriesCloseAt),
    weightLines,
    mineLine: chosen.length === 0 ? null : POT_COPY.mine(chosen),
    demo: cakeIsDemo(cake),
    tied: resolved && popcount(pot.winners) > 1,
    progress:
      state.progress && state.state === "Paid"
        ? POT_COPY.progress(state.progress.entriesSettled, state.progress.entryCount)
        : null,
  };
}
