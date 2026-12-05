/**
 * Purpose: a pot on the list surfaces (the home's open and closed lists, "Answered recently", My entries, My wins, the
 *          Victory Screen; QUESTION-FORMATS-SPEC 1.0.5 sections 7.6, 7.9 and 14; Sprint 50), as data, from lane qs's routes
 *          (`PotSummary`, `PotWalletRow`): the answers named from the route's `names` (a subject by its feed's ticker, "None",
 *          a range by its bounds, else "Answer n"), every answer with its money in the question's own order and never sorted,
 *          the public state from the phase and the chain's time, and the win rule: a demonstration, and a pot the indexer
 *          cannot tell about (`house_demo` null or absent), is never on a win surface (§7.9). Pure, so a test reads it.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { earlyLineShown, formatScaled, formatSol } from "@brot/sdk/read";
import type { PotSummary, PotWalletRow } from "@brot/sdk/schemas";

import { POT_COPY } from "./copy";
import { GUESS } from "./guess-copy";
import { guessQuestion } from "./guess-question";
import { walletWon } from "./list-wins";

import { answerNames } from "./list-names";

export { answerNames };
export { onWinSurface, walletWon } from "./list-wins";

export type PotStateWord = keyof typeof POT_COPY.state;

/** The public state of a listed pot from its phase and the chain's time (A-7: never the device's clock). */
export function stateOf(
  p: Pick<PotSummary, "phase" | "void_reason" | "cancelled" | "settle_mode"> & {
    entries_close_at?: string | null;
    review_ends_at?: string | null;
  },
  now: bigint,
): PotStateWord {
  switch (p.phase) {
    case "open":
      return p.entries_close_at && now >= BigInt(p.entries_close_at) ? "Closed" : "Open";
    case "in_review":
      // A review nobody acted in is final when it ends (the live page's `finalSince`); the phase stays `in_review` until
      // `pot_finalize`, so the chain's time decides. Without the route's `review_ends_at` the line stays as it was.
      return p.review_ends_at && now >= BigInt(p.review_ends_at) ? "Final" : "InReview";
    case "contested":
      return "InReview";
    case "final":
      return "Final";
    case "settling":
      return p.void_reason || p.cancelled ? "Void" : p.settle_mode === "Refund" ? "Refunded" : "Paying";
    default:
      // A closed pot: a void (a cancel is one) is Void; paid only for a split, and one answer only or none right is Settled.
      if (p.void_reason || p.cancelled) return "Void";
      return p.settle_mode === "Refund" ? "Refunded" : p.settle_mode === "Split" ? "Paid" : "Settled";
  }
}

export type PotListCard = {
  /** The pot's page; a closed pot's names its opening (`?opening=`), since its address may have been asked again since. */
  link: string | null;
  kind: string;
  state: PotStateWord;
  stateWord: string;
  answers: { name: string; money: string; winner: boolean }[];
  /** A typed guess has no answers: its question in words and one line of what the closest guesses do or did (Sprint 52), else `null`. */
  question: string | null;
  guessLine: string | null;
  /** Section 14's sentence, or `null`: a demonstration says so; one the indexer cannot tell about says "maybe". */
  demo: string | null;
  usdc: boolean;
  /** A race whose book closed before the deadline and whose review runs, nothing paid yet (Sprint 51): "decided early". */
  early: boolean;
};

/**
 * A race decided early, by the page's rule (the SDK's `earlyLineShown`): its book closed at or before the deadline (the book's
 * close when the list serves it, else a result read before the deadline, which only an early book allows), its review running
 * uncontested (QUESTION-FORMATS-SPEC 1.0.6 section 6.8).
 */
export function decidedEarlyOf(
  p: Pick<
    PotSummary,
    | "phase"
    | "names"
    | "resolved_at"
    | "book_closes_at"
    | "review_ends_at"
    | "entries_close_at"
    | "deadline_at"
    | "void_reason"
    | "cancelled"
    | "settle_mode"
  >,
  now: bigint,
): boolean {
  if (p.names?.format !== "Race" || p.void_reason || p.cancelled) return false;
  const deadline = BigInt(p.deadline_at);
  const book = p.book_closes_at && p.book_closes_at !== "0" ? BigInt(p.book_closes_at) : null;
  const early = book !== null ? book <= deadline : p.resolved_at != null && BigInt(p.resolved_at) < deadline;
  return earlyLineShown({
    early,
    reviewing: stateOf(p, now) === "InReview",
    contested: p.phase === "contested",
  });
}

/**
 * A link to the pot's page. While the pot exists on chain it is the address alone (the chain's page); a closed pot
 * (`pot_close` closed its account) is shown from the read API's route, and its link names its opening, so a later opening of the
 * same address is never shown in its place (Sprint 51's closed page; Sprint 50 had no link for it).
 */
const linkOf = (p: Pick<PotSummary, "pot" | "phase" | "opening">): string =>
  p.phase === "closed" ? `/p/${p.pot}?opening=${p.opening}` : `/p/${p.pot}`;

const money = (units: string, usdc: boolean) =>
  usdc ? formatScaled(BigInt(units), -6).replace(/\.?0+$/, "") : formatSol(BigInt(units)).replace(/\.?0+$/, "");

/** What a listed guess pot says of its winners: the closest guesses, never "Answer 1" (Sprint 52, red team M1). */
const guessLineOf = (state: PotStateWord, won: boolean, mode: string | null | undefined): string | null =>
  state === "Void" || state === "Refunded"
    ? null
    : // A one-sided settlement paid no winner: its own line once settled, none while the payments run (Sprint 53, red team M1).
      mode === "OneSided"
      ? // The list route names no snapshot, so it cannot know what lay outside: the line that is true either way (fix round, D19).
        state === "Settled"
        ? GUESS.nobodyPaid
        : null
      : won && (state === "Paid" || state === "Settled")
        ? GUESS.card.paid
        : GUESS.card.open;

/** A listed pot as a card: every answer in order with its money, never sorted or hidden by it. */
export function cardOf(p: PotSummary, now: bigint): PotListCard {
  const usdc = p.currency === "Usdc";
  const names = answerNames(p.names, p.pools.length);
  const state = stateOf(p, now);
  const guess = p.names?.format === "Guess";
  return {
    link: linkOf(p),
    kind: POT_COPY.kindOf(p.names?.format),
    state,
    stateWord: POT_COPY.state[state],
    answers: guess
      ? []
      : p.pools.map((pool, i) => ({
          name: names[i]!,
          money: money(pool, usdc),
          winner: (p.winners ?? []).includes(i),
        })),
    question: guess ? guessQuestion(p.names) : null,
    guessLine: guess ? guessLineOf(state, (p.winners ?? []).length > 0, p.settle_mode) : null,
    demo:
      p.house_demo === true
        ? POT_COPY.demo
        : p.house_demo === null || p.house_demo === undefined
          ? p.origin === "House"
            ? POT_COPY.maybeDemo
            : null
          : null,
    usdc,
    early: decidedEarlyOf(p, now),
  };
}

/** A wallet's row as a card: its own answers in the question's order, each with its own money, the pot's state. */
export function rowCardOf(row: PotWalletRow, now: bigint): PotListCard {
  const usdc = row.currency === "Usdc";
  const count = Math.max(row.names?.answer_count ?? 0, ...row.answers.map((a) => a.answer + 1));
  const names = answerNames(row.names, count);
  const state = stateOf(row, now);
  const guess = row.names?.format === "Guess";
  return {
    link: linkOf(row),
    kind: POT_COPY.kindOf(row.names?.format),
    state,
    stateWord: POT_COPY.state[state],
    answers: guess
      ? []
      : [...row.answers]
          .sort((a, b) => a.answer - b.answer)
          .map((a) => ({
            name: names[a.answer]!,
            money: money(a.amount, usdc),
            winner: (row.winners ?? []).includes(a.answer),
          })),
    question: guess ? guessQuestion(row.names) : null,
    guessLine: guess ? guessLineOf(state, walletWon(row), row.settle_mode) : null,
    demo:
      row.house_demo === true
        ? POT_COPY.demo
        : row.house_demo === null || row.house_demo === undefined
          ? POT_COPY.maybeDemo
          : null,
    usdc,
    // A wallet's row carries no review end or result time: it never says "decided early" (the pot's own page does).
    early: false,
  };
}
