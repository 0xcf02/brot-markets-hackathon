/**
 * Purpose: the dashboard of "My entries" (Ronaldo, 2026-11-14: "quero que tenha filtros também, pagos, refund, maior
 *          pot, maior ganho etc. informações úteis para o usuário mas não muita coisa, e não coloque dados de perdas"):
 *          each row's place (live, waiting for payout, paid to this wallet, refunded, or ended), the filters and their
 *          counts, the three orders (latest, biggest pot, biggest win) and the wallet's biggest win. Nothing here counts
 *          or names a loss: an entry that won nothing is in "All" only, with no filter, count or total of its own, and
 *          "All" has no count, so none can be worked out from the others. A win is the Victory Screen's (strictly
 *          more back than in, victory/model.ts). Pots and wins are compared within one currency (SOL first), never
 *          USDC units against lamports, as the campaign list sorts its pots (campaigns/arrange.ts).
 * Version: 0.1.0
 * Sprint:  12 (site: my entries and campaign states), outside the roadmap, 2026-11-14
 */
import { multipleOf, netOf, receivedOf, winOfRow, type Win } from "@/features/victory/model";
import type { Row } from "./model";
import { waitingIn } from "./totals";

export type Place = "live" | "waiting" | "paid" | "refunded" | "ended";
export const FILTERS = ["all", "live", "waiting", "paid", "refunded"] as const;
export type Filter = (typeof FILTERS)[number];
export const SORTS = ["latest", "pot", "win"] as const;
export type Sort = (typeof SORTS)[number];

const LIVE: readonly Row["state"][] = ["open", "closed", "in_review", "contested"];

/** The row's win, when its entry settled for more than went in. */
export const winOf = (row: Row): Win | null => winOfRow(row.sides, row.received);

/**
 * Where a row belongs: something owed first, then a running campaign, then how it ended for this wallet. An entry
 * "owed" nothing (its side lost, not yet settled) is not waiting for anything: it ends with the others.
 */
export function placeOf(row: Row): Place {
  if (row.pending && waitingIn(row) > 0n) return "waiting";
  if (LIVE.includes(row.state)) return "live";
  if (winOf(row)) return "paid";
  const chip = row.ended?.chip ?? row.state;
  const entered = row.sides.yes + row.sides.no > 0n;
  if (entered && (chip === "refunded" || chip === "void")) return "refunded";
  return "ended";
}

/** Both sides' entries and the prize, as the campaign card counts its pot; `null` when neither read holds it. */
export const potOf = (row: Row): bigint | null =>
  row.pot ? row.pot.yes + row.pot.no + row.pot.prize : (row.ended?.pot ?? null);

/** The rows in each filter; "all" is left without a count on screen. */
export function countsOf(rows: readonly Row[]): Record<Filter, number> {
  const counts: Record<Filter, number> = { all: rows.length, live: 0, waiting: 0, paid: 0, refunded: 0 };
  for (const row of rows) {
    const place = placeOf(row);
    if (place !== "ended") counts[place] += 1;
  }
  return counts;
}

const GROUP: Record<Place, number> = { waiting: 0, live: 1, paid: 2, refunded: 2, ended: 2 };
const moneyFirst = (a: Row, b: Row) =>
  (a.money ?? "SOL") === (b.money ?? "SOL") ? 0 : (a.money ?? "SOL") === "SOL" ? -1 : 1;
const desc = (a: bigint | null | undefined, b: bigint | null | undefined) =>
  a === b ? 0 : a === null || a === undefined ? 1 : b === null || b === undefined ? -1 : a > b ? -1 : 1;
const latest = (a: Row, b: Row) => GROUP[placeOf(a)] - GROUP[placeOf(b)] || desc(a.at, b.at);
const known = (v: unknown) => (v === null ? 1 : 0);

const ORDER: Record<Sort, (a: Row, b: Row) => number> = {
  latest,
  // Rows with no pot read go last; pots are compared within a currency, SOL first.
  pot: (a, b) => known(potOf(a)) - known(potOf(b)) || moneyFirst(a, b) || desc(potOf(a), potOf(b)) || latest(a, b),
  // Wins first, the biggest amount won first within a currency; the other rows after them, latest first.
  win: (a, b) => {
    const wa = winOf(a);
    const wb = winOf(b);
    return known(wa) - known(wb) || (wa && wb ? moneyFirst(a, b) || desc(netOf(wa), netOf(wb)) : 0) || latest(a, b);
  },
};

/** The rows `filter` keeps, in `sort`'s order. */
export const arrangeRows = (rows: readonly Row[], filter: Filter, sort: Sort): Row[] =>
  rows.filter((row) => filter === "all" || placeOf(row) === filter).sort(ORDER[sort]);

export type BestWin = { row: Row; received: bigint; multiple: string };

/** The wallet's biggest win, the first by "Biggest win"; `null` before its first. */
export function bestWinOf(rows: readonly Row[]): BestWin | null {
  const [row] = arrangeRows(rows, "paid", "win");
  const win = row ? winOf(row) : null;
  return row && win ? { row, received: receivedOf(win), multiple: multipleOf(win) } : null;
}
