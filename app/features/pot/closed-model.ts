/**
 * Purpose: what a closed pot's page says, as data (QUESTION-FORMATS-SPEC 1.0.5 sections 7.4, 7.9 and 14; Sprint 51, the closed
 *          page that Sprint 50 carried): a pot whose account is gone (`pot_close`) is told from the read API's own route
 *          (`PotAnswer`), the way a closed kind 19 campaign is. The question's sentence from the route's names, every answer in the
 *          question's own order with its money, never sorted or hidden by it, the winners once the result is final, each
 *          subject's change where both records are final (a void's records are never shown as a result), the state word by the
 *          settlement ("Paid" only for a finished split; "Settled" for one answer only and nobody right; "Void"; "Refunded"),
 *          what was paid out, and the demonstration's sentence. Nothing here names a wallet: the route has no wallet. Pure.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { feedLabel, feedSymbol, FORMAT_TEMPLATES, formatBps, formatUtc, VoidReason } from "@brot/sdk/read";
import type { PotAnswer } from "@brot/sdk/schemas";

import { POT_COPY } from "./copy";
import { answerNames, stateOf, type PotStateWord } from "./list-model";
import { GUESS } from "./guess-copy";
import { closedGuess, guessQuestion, nothingOutside, type ClosedGuess } from "./guess-question";
import { moneyText } from "./model-parts";
import { factsOfRoute, newQuestionLine } from "./question-new";

/** "a, b or c". */
const listed = (names: readonly string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;

export type ClosedAnswer = {
  index: number;
  name: string;
  moneyText: string;
  percent: number;
  winner: boolean;
  change: string | null;
};

export type ClosedPotModel = {
  question: string;
  kind: string;
  state: PotStateWord;
  stateWord: string;
  stateLine: string;
  answers: ClosedAnswer[];
  tied: boolean;
  usdc: boolean;
  standing: string;
  endsLine: string;
  measuredLine: string | null;
  closedLine: string | null;
  /** What was paid out, in one line, once the route knows. */
  paidLine: string | null;
  notes: string[];
  demo: string | null;
  /** A typed guess has no answers: its value, radius and the closest guesses stand in their place (./guess-question.ts), else `null`. */
  guess: ClosedGuess | null;
};

/** The question's sentence from the route's names: the live page's own templates, a route that names too little gives the kind. */
export function closedQuestion(p: Pick<PotAnswer, "names" | "view">, names: readonly string[]): string {
  const n = p.names;
  if (!n) return POT_COPY.kindOf(undefined);
  // Sprint 52: a typed guess is the catalogue's sentence for it, never "A guess".
  if (n.format === "Guess") return guessQuestion(n);
  // Sprint 51: a race, when, how many and a ranking are told by ./question-new.ts.
  const fresh = factsOfRoute(p, names);
  if (fresh) return newQuestionLine(fresh);
  const date = formatUtc(BigInt(n.deadline_at));
  if (n.format === "MultipleChoice")
    return `Which ${n.order_desc ? "falls" : "rises"} most by ${date}: ${listed(names)}?`;
  if (n.format === "Ranges") {
    // As the live page names it: a price by its ticker, anything else "it" (a Clock question has no ticker).
    const key = n.subjects[0]?.key;
    const symbol = key ? feedSymbol(key) : null;
    const subject = symbol ? feedLabel(symbol).replace(/\/USD$/, "") : "it";
    return FORMAT_TEMPLATES.F5.en
      .replace("{subject}", subject)
      .replace("{date}", date)
      .replace("{ranges}", listed(names));
  }
  return POT_COPY.kindOf(n.format);
}

/**
 * Whether the question is measured from its opening's baseline (the live page's `measuredOf`): "rises most" and "falls most", how many and a
 * ranking on prices, and a race on percent targets; a level question (ranges, an absolute race, when) measures no period.
 */
function fromBaseline(p: Pick<PotAnswer, "names">): boolean {
  const n = p.names;
  const first = n?.subjects[0];
  if (!n) return false;
  if (n.format === "MultipleChoice") return true;
  if (n.format === "HowMany" || n.format === "Ranking") return first?.source === "PythPrice";
  return n.format === "Race" && first?.source === "PythPrice" && first.field === 1;
}

const signed = (bps: bigint) => `${bps > 0n ? "+" : ""}${formatBps(bps)}`;

/** A subject's change when both its records are final and the question was not voided; `null` otherwise. */
function changeOf(p: PotAnswer, i: number, voided: boolean): string | null {
  const r = p.records?.find((x) => x.subject === i);
  const [a, b] = [r?.baseline, r?.measure];
  if (voided || p.names?.format !== "MultipleChoice" || !a || !b || !a.final || !b.final) return null;
  const base = BigInt(a.value);
  return base > 0n ? signed(((BigInt(b.value) - base) * 10_000n) / base) : null;
}

/** The void reason the route names, as the SDK's; `null` when it names none the SDK knows. */
const reasonOf = (name: string | null | undefined): VoidReason | null => {
  const value = name ? (VoidReason as unknown as Record<string, unknown>)[name] : undefined;
  return typeof value === "number" ? (value as VoidReason) : null;
};

/** The closed pot as data. `now` is the chain's time, never the device's. */
export function closedPotModel(p: PotAnswer, now: bigint): ClosedPotModel {
  const usdc = p.currency === "Usdc";
  const unitName = usdc ? "USDC" : "SOL";
  const state = stateOf(p, now);
  const voided = state === "Void";
  const names = answerNames(p.names, p.pools.length);
  const books = p.answer_books ?? [];
  const money = p.pools.map((pool, i) => BigInt(books.find((b) => b.answer === i)?.pool ?? pool));
  const total = money.reduce((a, b) => a + b, 0n);
  const winners = voided ? [] : (p.winners ?? []);
  const reason = reasonOf(p.void_reason);
  const mode = p.snapshot?.mode ?? p.settle_mode;
  const paid = p.settled ? BigInt(p.settled.paid) + BigInt(p.settled.turbo_paid) : null;
  const line = voided
    ? reason === null
      ? POT_COPY.stateLine.Void
      : POT_COPY.voided(reason)
    : state === "Settled" && mode === "OneSided"
      ? p.names?.format === "Guess"
        ? // Nothing outside the radius: every guess was among the closest; otherwise nobody was paid as a winner (fix round, D19).
          nothingOutside(p)
          ? GUESS.oneSided
          : GUESS.nobodyPaid
        : POT_COPY.oneSidedClosed
      : state === "Settled" && mode === "NobodyRight"
        ? POT_COPY.nobodyRight
        : POT_COPY.stateLine[state];
  const format = p.names?.format;
  const guess = format === "Guess" ? closedGuess(p, voided) : null;
  return {
    guess,
    question: closedQuestion(p, names),
    kind: POT_COPY.kindOf(format),
    state,
    stateWord: POT_COPY.state[state],
    stateLine: line,
    // A guess pot has no answers: the pool's columns are not answers, and "Answer 1" is never a winner (red team M1).
    answers: guess
      ? []
      : money.map((m, i) => ({
          index: i,
          name: names[i] ?? `Answer ${i + 1}`,
          moneyText: moneyText(m, usdc),
          percent: total === 0n ? 0 : Number((m * 100n) / total),
          winner: winners.includes(i),
          change: changeOf(p, i, voided),
        })),
    tied: !guess && winners.length > 1,
    usdc,
    standing: guess
      ? GUESS.standingClosed(p.wallets, `${moneyText(total, usdc)} ${unitName}`)
      : POT_COPY.standingClosed(moneyText(total, usdc), money.length, money.filter((m) => m > 0n).length, usdc),
    endsLine: `${POT_COPY.endsLabelPast}: ${formatUtc(BigInt(p.deadline_at))}`,
    measuredLine: fromBaseline(p)
      ? POT_COPY.measured(formatUtc(BigInt(p.opens_at)), formatUtc(BigInt(p.deadline_at)).slice(0, 10))
      : null,
    closedLine: p.closed_at ? POT_COPY.closedOn(formatUtc(BigInt(p.closed_at))) : null,
    paidLine: paid === null || voided ? null : POT_COPY.paidOut(`${moneyText(paid, usdc)} ${unitName}`),
    notes: [
      ...(format === "MultipleChoice" && p.names?.order_desc ? [POT_COPY.fallsMost] : []),
      ...(format === "Ranges" ? [POT_COPY.rangeRule] : []),
      // The four formats' rules, as the live page says them (./notes.ts): the ranking's own direction too.
      ...(format === "Race"
        ? [p.names?.subjects[0]?.source === "DbcGraduation" ? POT_COPY.stampRule : POT_COPY.raceRule]
        : []),
      ...(format === "When" ? [POT_COPY.periodRule] : []),
      ...(format === "HowMany" && p.names?.subjects[0]?.source === "PythPrice" ? [POT_COPY.equalRule] : []),
      ...(format === "Ranking" ? [POT_COPY.rankRule(p.names?.order_desc === true)] : []),
      ...(p.names?.subjects.some((s) => s.source === "Clock") ? [POT_COPY.paceNote] : []),
    ],
    demo:
      p.house_demo === true
        ? POT_COPY.demo
        : (p.house_demo === null || p.house_demo === undefined) && p.origin === "House"
          ? POT_COPY.maybeDemo
          : null,
  };
}
