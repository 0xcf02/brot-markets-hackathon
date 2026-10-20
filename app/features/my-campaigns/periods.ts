/**
 * Purpose: the periods of "My campaigns", in UTC as on the team's panel: the day, the week (from Monday) and the month
 *          a moment falls in, and the creator's figures in each: the entries into its campaigns (from the indexer,
 *          use-entries-by-time.ts), its 1% received, what opening cost, and what came back to the wallet (the 1% and
 *          any returned prize and opening fee), whose difference is the net. The last few periods of a grain, oldest
 *          first, for the chart; the current day, week and month, for the table; both by the chain's `now`.
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
import { exactSol } from "../campaign-page/copy-states";
import type { Move } from "./ledger";

export type Grain = "day" | "week" | "month";
export const GRAINS: readonly Grain[] = ["day", "week", "month"];
/** How many periods the chart shows for each grain. */
export const SPAN: Record<Grain, number> = { day: 14, week: 12, month: 12 };

const DAY = 86_400;

/** The start (Unix seconds) of the UTC day, week (from Monday) or month that `at` falls in. */
export function startOf(at: bigint, grain: Grain): number {
  const s = Number(at);
  if (grain === "day") return s - (((s % DAY) + DAY) % DAY);
  const d = new Date(s * 1000);
  const [y, m, date] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
  if (grain === "week") return Date.UTC(y, m, date - ((d.getUTCDay() + 6) % 7)) / 1000;
  return Date.UTC(y, m, 1) / 1000;
}

/** The start of the period just before the one starting at `start`. */
function before(start: number, grain: Grain): number {
  if (grain === "day") return start - DAY;
  if (grain === "week") return start - 7 * DAY;
  const d = new Date(start * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1) / 1000;
}

export type Figures = { entries: bigint; share: bigint; paid: bigint; back: bigint };
export const netOf = (f: Figures): bigint => f.back - f.paid;

/** Lamports as exact SOL, with a minus sign when below zero (a net): "−4.085882779 SOL". */
export const signedSol = (lamports: bigint): string =>
  `${lamports < 0n ? "−" : ""}${exactSol(lamports < 0n ? -lamports : lamports)} SOL`;

/** An entry into one of the wallet's campaigns: its block time (null when unknown) and lamports. */
export type Timed = { at: bigint | null; lamports: bigint };
export type Inputs = { entries: readonly Timed[]; moves: readonly Move[] };

function addTo(figures: Figures, move: Move) {
  if (move.kind === "opening") figures.paid += move.lamports;
  else figures.back += move.lamports;
  if (move.kind === "share") figures.share += move.lamports;
}

/** The figures of the last `count` periods of `grain` up to `now`, oldest first. */
export function seriesOf(inputs: Inputs, grain: Grain, now: bigint, count = SPAN[grain]) {
  const starts: number[] = [];
  for (let s = startOf(now, grain); starts.length < count; s = before(s, grain)) starts.unshift(s);
  const by = new Map(starts.map((s) => [s, { entries: 0n, share: 0n, paid: 0n, back: 0n } as Figures]));
  const at = (time: bigint | null) => (time === null ? undefined : by.get(startOf(time, grain)));
  for (const e of inputs.entries) {
    const figures = at(e.at);
    if (figures) figures.entries += e.lamports;
  }
  for (const move of inputs.moves) {
    const figures = at(move.at);
    if (figures) addTo(figures, move);
  }
  return starts.map((start) => ({ start, figures: by.get(start)! }));
}

/** The current day, week and month by the chain's `now`. */
export const currentOf = (inputs: Inputs, now: bigint): Record<Grain, Figures> => ({
  day: seriesOf(inputs, "day", now, 1)[0].figures,
  week: seriesOf(inputs, "week", now, 1)[0].figures,
  month: seriesOf(inputs, "month", now, 1)[0].figures,
});
