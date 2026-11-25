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

import { POT_COPY } from "./copy";

type Names = PotSummary["names"];

/** One bound of a range as a person reads it (price in US dollars at the route's exponent, a Clock value in ms). */
function boundOf(value: string | null | undefined, names: NonNullable<Names>): string {
  if (value === null || value === undefined) return "?";
  const big = BigInt(value);
  if (names.unit === "price") {
    const [whole, fraction = ""] = formatScaled(big, names.exponent ?? -8).split(".");
    const trimmed = fraction.replace(/0+$/, "");
    return `US$${whole}${trimmed ? `.${trimmed}` : ""}`;
  }
  return names.unit === "ms" ? `${value} ms` : value;
}

/** A pot's answers by name, in the question's own order; "Answer n" for any the route could not name. */
export function answerNames(names: Names | undefined, count: number): string[] {
  const fallback = (i: number) => `Answer ${i + 1}`;
  if (!names) return Array.from({ length: count }, (_, i) => fallback(i));
  return Array.from({ length: count }, (_, i) => {
    const a = names.answers.find((x) => x.index === i);
    if (!a || a.kind === "unknown") return fallback(i);
    if (a.kind === "none") return "None";
    if (a.kind === "subject") {
      const key = a.subject === null || a.subject === undefined ? null : names.subjects[a.subject]?.key;
      const symbol = key ? feedSymbol(key) : null;
      return symbol ? feedLabel(symbol).replace(/\/USD$/, "") : fallback(i);
    }
    const [low, high] = [a.low, a.high];
    if (low === null || low === undefined)
      return high === null || high === undefined ? fallback(i) : `Below ${boundOf(high, names)}`;
    if (high === null || high === undefined) return `${boundOf(low, names)} or more`;
    return `${boundOf(low, names)} to under ${boundOf(high, names)}`;
  });
}

export type PotStateWord = keyof typeof POT_COPY.state;

/** The public state of a listed pot from its phase and the chain's time (A-7: never the device's clock). */
export function stateOf(
  p: Pick<PotSummary, "phase" | "void_reason" | "cancelled" | "settle_mode"> & { entries_close_at?: string | null },
  now: bigint,
): PotStateWord {
  switch (p.phase) {
    case "open":
      return p.entries_close_at && now >= BigInt(p.entries_close_at) ? "Closed" : "Open";
    case "in_review":
    case "contested":
      return "InReview";
    case "final":
      return "Final";
    default:
      return p.void_reason ? "Void" : p.cancelled || p.settle_mode === "Refund" ? "Refunded" : "Paid";
  }
}

export type PotListCard = {
  link: string;
  kind: string;
  state: PotStateWord;
  stateWord: string;
  answers: { name: string; money: string; winner: boolean }[];
  /** Section 14's sentence, or `null`: a demonstration says so; one the indexer cannot tell about says "maybe". */
  demo: string | null;
  usdc: boolean;
};

const money = (units: string, usdc: boolean) =>
  usdc ? formatScaled(BigInt(units), -6).replace(/\.?0+$/, "") : formatSol(BigInt(units)).replace(/\.?0+$/, "");

/** A listed pot as a card: every answer in order with its money, never sorted or hidden by it. */
export function cardOf(p: PotSummary, now: bigint): PotListCard {
  const usdc = p.currency === "Usdc";
  const names = answerNames(p.names, p.pools.length);
  const state = stateOf(p, now);
  return {
    link: `/p/${p.pot}${p.opening > 1 ? `?opening=${p.opening}` : ""}`,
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
  };
}

/** A wallet's row as a card: its own answers in the question's order, each with its own money, the pot's state. */
export function rowCardOf(row: PotWalletRow, now: bigint): PotListCard {
  const usdc = row.currency === "Usdc";
  const count = Math.max(row.names?.answer_count ?? 0, ...row.answers.map((a) => a.answer + 1));
  const names = answerNames(row.names, count);
  const state = stateOf(row, now);
  return {
    link: `/p/${row.pot}${row.opening > 1 ? `?opening=${row.opening}` : ""}`,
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
  };
}

/** A pot belongs on a win surface only when the indexer says it is no demonstration (§7.9): `false`, never `null`. */
export const onWinSurface = (p: { house_demo?: boolean | null }): boolean => p.house_demo === false;

/** A wallet's row: it won when every answer it is on is a winning one (a hedge never scores, §7.6). */
export function walletWon(row: PotWalletRow): boolean {
  const winners = row.winners ?? [];
  return (
    row.settled && winners.length > 0 && row.answers.length > 0 && row.answers.every((a) => winners.includes(a.answer))
  );
}
