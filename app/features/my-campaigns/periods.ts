/**
 * Purpose: the periods of "My campaigns", in UTC as on the team's panel: the day, the week (from Monday) and the month
 *          a moment falls in, and the creator's figures in each: the entries into its campaigns (from the indexer,
 *          use-entries-by-time.ts), its 1% received, what opening cost, and what came back to the wallet (the 1% and
 *          any returned prize and opening fee), whose difference is the net. The current day, week and month, for the
 *          blocks; and the chart's buckets on the team panel's spans (the last 30 days, 12 weeks or 12 months, leading
 *          empty ones dropped down to 14, 8 or 6, as its chart-scale.ts does), each with its volume, entries, bakers
 *          and the 1% received. All by the chain's `now`.
 * Version: 0.2.0 (the chart's buckets on the team panel's spans, with bakers; 0.1.0, the periods)
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
import { exactSol } from "../campaign-page/copy-states";
import type { Move } from "./ledger";

export type Grain = "day" | "week" | "month";
export const GRAINS: readonly Grain[] = ["day", "week", "month"];
/** The team panel's spans (services/indexer/src/admin/series.ts) and the fewest buckets its chart keeps. */
export const SPAN: Record<Grain, number> = { day: 30, week: 12, month: 12 };
const FLOOR: Record<Grain, number> = { day: 14, week: 8, month: 6 };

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

/** An entry into one of the wallet's campaigns: its block time (null when unknown), lamports and baker. */
export type Timed = { at: bigint | null; lamports: bigint; baker?: string };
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

/** One bar of the chart: its start, the SOL entered, how many entries and distinct bakers, and the 1% received. */
export type Bucket = { start: number; volume: bigint; entries: number; bakers: number; share: bigint };

/** The chart's buckets of `grain`, oldest first, the running one last, as the team panel's chart shows its own. */
export function bucketsOf(inputs: Inputs, grain: Grain, now: bigint): Bucket[] {
  const series = seriesOf(inputs, grain, now, SPAN[grain]);
  const counts = new Map(series.map((p) => [p.start, { entries: 0, bakers: new Set<string>() }]));
  for (const e of inputs.entries) {
    const count = e.at === null ? undefined : counts.get(startOf(e.at, grain));
    if (!count) continue;
    count.entries += 1;
    if (e.baker) count.bakers.add(e.baker);
  }
  const buckets = series.map(({ start, figures }) => {
    const count = counts.get(start)!;
    return { start, volume: figures.entries, entries: count.entries, bakers: count.bakers.size, share: figures.share };
  });
  const first = buckets.findIndex((b) => b.entries > 0 || b.share > 0n);
  const keep = FLOOR[grain];
  const from = first < 0 ? buckets.length - keep : Math.min(first, buckets.length - keep);
  return buckets.slice(Math.max(0, from));
}
