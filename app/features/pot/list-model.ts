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
import { feedLabel, feedSymbol, formatScaled, formatSol } from "@brot/sdk/read";
import type { PotSummary, PotWalletRow } from "@brot/sdk/schemas";

import { newRouteAnswerName } from "./answer-names-new";
import { POT_COPY } from "./copy";

type Names = PotSummary["names"];

/**
 * One bound of a range as a person reads it (price in US dollars at the route's exponent, a Clock value in ms); `null` where
 * it cannot be said: a price bound with no exponent from the route is never scaled by a guess (the Cake has it from birth,
 * but the route sends `null` until a record carries one).
 */
function boundOf(value: string | null | undefined, names: NonNullable<Names>): string | null {
  if (value === null || value === undefined) return "?";
  const big = BigInt(value);
  if (names.unit === "price") {
    if (names.exponent === null || names.exponent === undefined) return null;
    const [whole, fraction = ""] = formatScaled(big, names.exponent).split(".");
    const trimmed = fraction.replace(/0+$/, "");
    return `US$${whole}${trimmed ? `.${trimmed}` : ""}`;
  }
  return names.unit === "ms" ? `${value} ms` : value;
}

/** A pot's answers by name, in the question's own order; "Answer n" for any the route could not name. */
export function answerNames(names: Names | undefined, count: number): string[] {
  const fallback = (i: number) => `Answer ${i + 1}`;
  if (!names) return Array.from({ length: count }, (_, i) => fallback(i));
  // A subject by its ticker, or a house curve by its address, shortened.
  const subjectName = (s: number): string | null => {
    const subject = names.subjects[s];
    if (!subject) return null;
    if (subject.source === "DbcGraduation")
      return subject.key ? `Curve ${subject.key.slice(0, 4)}…${subject.key.slice(-4)}` : null;
    const symbol = subject.key ? feedSymbol(subject.key) : null;
    return symbol ? feedLabel(symbol).replace(/\/USD$/, "") : null;
  };
  return Array.from({ length: count }, (_, i) => {
    const a = names.answers.find((x) => x.index === i);
    if (!a || a.kind === "unknown") return fallback(i);
    // Sprint 51: a period said as dates, a count range as counts, a ranking's order as its subjects in order.
    const fresh = newRouteAnswerName(names, a, subjectName);
    if (fresh !== null) return fresh;
    if (names.format === "Race" && a.kind === "none") return "None";
    if (a.kind === "subject" && a.subject !== null && a.subject !== undefined)
      return subjectName(a.subject) ?? fallback(i);
    if (a.kind === "order") return fallback(i);
    if (a.kind === "range") {
      const [low, high] = [a.low, a.high];
      const [lo, hi] = [boundOf(low, names), boundOf(high, names)];
      if (lo === null || hi === null) return fallback(i);
      if (low === null || low === undefined) return high === null || high === undefined ? fallback(i) : `Below ${hi}`;
      if (high === null || high === undefined) return `${lo} or more`;
      return `${lo} to under ${hi}`;
    }
    if (a.kind === "none") return "None";
    if (a.kind === "subject") {
      const key = a.subject === null || a.subject === undefined ? null : names.subjects[a.subject]?.key;
      const symbol = key ? feedSymbol(key) : null;
      return symbol ? feedLabel(symbol).replace(/\/USD$/, "") : fallback(i);
    }
    return fallback(i);
  });
}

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
  /** Section 14's sentence, or `null`: a demonstration says so; one the indexer cannot tell about says "maybe". */
  demo: string | null;
  usdc: boolean;
  /** A race whose book closed before the deadline and whose review runs, nothing paid yet (Sprint 51): "decided early". */
  early: boolean;
};

/**
 * A race decided early, from what the list serves (`resolved_at`, the book's close, before `deadline_at`) while its review runs or
 * its result is final and nothing is paid (QUESTION-FORMATS-SPEC 1.0.6 section 6.8).
 */
export const decidedEarlyOf = (
  p: Pick<PotSummary, "phase" | "names" | "resolved_at" | "deadline_at" | "void_reason" | "cancelled">,
): boolean =>
  p.names?.format === "Race" &&
  (p.phase === "in_review" || p.phase === "final") &&
  !p.void_reason &&
  !p.cancelled &&
  p.resolved_at !== null &&
  p.resolved_at !== undefined &&
  BigInt(p.resolved_at) < BigInt(p.deadline_at);

/**
 * A link to the pot's page. While the pot exists on chain it is the address alone (the chain's page); a closed pot
 * (`pot_close` closed its account) is shown from the read API's route, and its link names its opening, so a later opening of the
 * same address is never shown in its place (Sprint 51's closed page; Sprint 50 had no link for it).
 */
const linkOf = (p: Pick<PotSummary, "pot" | "phase" | "opening">): string =>
  p.phase === "closed" ? `/p/${p.pot}?opening=${p.opening}` : `/p/${p.pot}`;

const money = (units: string, usdc: boolean) =>
  usdc ? formatScaled(BigInt(units), -6).replace(/\.?0+$/, "") : formatSol(BigInt(units)).replace(/\.?0+$/, "");

/** A listed pot as a card: every answer in order with its money, never sorted or hidden by it. */
export function cardOf(p: PotSummary, now: bigint): PotListCard {
  const usdc = p.currency === "Usdc";
  const names = answerNames(p.names, p.pools.length);
  const state = stateOf(p, now);
  return {
    link: linkOf(p),
    kind: POT_COPY.kindOf(p.names?.format),
    state,
    stateWord: POT_COPY.state[state],
    answers: p.pools.map((pool, i) => ({
      name: names[i]!,
      money: money(pool, usdc),
      winner: (p.winners ?? []).includes(i),
    })),
    demo:
      p.house_demo === true
        ? POT_COPY.demo
        : p.house_demo === null || p.house_demo === undefined
          ? p.origin === "House"
            ? POT_COPY.maybeDemo
            : null
          : null,
    usdc,
    early: decidedEarlyOf(p),
  };
}

/** A wallet's row as a card: its own answers in the question's order, each with its own money, the pot's state. */
export function rowCardOf(row: PotWalletRow, now: bigint): PotListCard {
  const usdc = row.currency === "Usdc";
  const count = Math.max(row.names?.answer_count ?? 0, ...row.answers.map((a) => a.answer + 1));
  const names = answerNames(row.names, count);
  const state = stateOf(row, now);
  return {
    link: linkOf(row),
    kind: POT_COPY.kindOf(row.names?.format),
    state,
    stateWord: POT_COPY.state[state],
    answers: [...row.answers]
      .sort((a, b) => a.answer - b.answer)
      .map((a) => ({
        name: names[a.answer]!,
        money: money(a.amount, usdc),
        winner: (row.winners ?? []).includes(a.answer),
      })),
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

/** A pot belongs on a win surface only when the indexer says it is no demonstration (§7.9): `false`, never `null`. */
export const onWinSurface = (p: { house_demo?: boolean | null }): boolean => p.house_demo === false;

/**
 * A wallet's row: it won when every answer it is on is a winning one (a hedge never scores, §7.6). A pot that settled one-sided
 * (every entry on one answer, so everyone is paid back less the fee) was nobody's win.
 */
export function walletWon(row: PotWalletRow): boolean {
  const winners = row.winners ?? [];
  return (
    row.settled &&
    row.settle_mode !== "OneSided" &&
    winners.length > 0 &&
    row.answers.length > 0 &&
    row.answers.every((a) => winners.includes(a.answer))
  );
}
