/**
 * Purpose: the day's reserves and the share table as pure arithmetic (Sprint 54, lane qs, the day's stage 1; design v2 R3 and R5). `seen` is what a
 *          view of the chain shows is due before the next midnight, in calls; `resD` adds the decaying reserve for what no view can show yet; `resP`
 *          is what the campaigns about to be paid will cost. The share table says whether a waiting pot may take another transaction. No call is made
 *          for any of it, and in stage 1 nothing acts on any figure: they are words in /healthz and the minute line. Every constant is read from
 *          `DAY_PROPS`.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { DAY_PROPS as P, DAY_SECS, txMax } from "./day-props";

/** What the keeper can read of the day ahead, as plain counts (day-view.ts builds it from a chain view). */
export type DayView = {
  /** Open campaigns whose deadline falls before the next midnight. */
  openDueToday: number;
  /** Tracks left today, summed over the pool-price windows running. */
  poolTracksLeft: number;
  clockArmed: number;
  crossingsArmed: number;
  /** Steps of the records due today. */
  recordSteps: number;
  /** Campaigns with joins to tally: their entries, and the pages their last listing showed (null: not listed yet). */
  untallied: readonly { entries: number; pages: number | null }[];
  potsFinalizable: number;
  potsLastCount: number;
  /** The grant's calls spent today, and the transactions left of the pots whose backstop (less a day) falls before the next midnight. */
  grant: { used: number; txLeft: number };
  /** Campaigns finalized, or in review with the window ending before the next midnight: their open entries. */
  paying: readonly { entriesOpen: number }[];
};

export const emptyView = (): DayView => ({
  openDueToday: 0,
  poolTracksLeft: 0,
  clockArmed: 0,
  crossingsArmed: 0,
  recordSteps: 0,
  untallied: [],
  potsFinalizable: 0,
  potsLastCount: 0,
  grant: { used: 0, txLeft: 0 },
  paying: [],
});

const txs = (items: number, batchMax: number) => Math.ceil(items / Math.max(1, batchMax));

/** `seen`: the calls the view shows are due before the next midnight. */
export function seenOf(v: DayView, batchMax: number): number {
  const tally = v.untallied.reduce((sum, c) => sum + P.CALLS_LISTING + P.EST_TX * txs(c.pages ?? c.entries, batchMax), 0);
  const last = P.CALLS_LISTING + P.EST_TX * txs(P.LAST_PAGES, batchMax);
  const grant = Math.max(0, Math.min(P.GRANT_CALLS - v.grant.used, P.EST_TX * v.grant.txLeft));
  return (
    P.CALLS_OPEN_DUE * v.openDueToday +
    P.CALLS_POOL_TRACK * v.poolTracksLeft +
    P.CALLS_CLOCK_DUTY * v.clockArmed +
    P.CALLS_CROSSING * v.crossingsArmed +
    P.EST_TX * v.recordSteps +
    tally +
    P.EST_TX * v.potsFinalizable +
    last * v.potsLastCount +
    grant
  );
}

/** `resD`: `seen` plus the decaying reserve for what the view cannot show, at the least `DUTY_MIN`. */
export const resD = (v: DayView, batchMax: number, secsLeft: number): number =>
  seenOf(v, batchMax) + Math.max(P.DUTY_MIN, Math.ceil((P.DUTY_CALLS * secsLeft) / DAY_SECS));

/** `resP` (mode `free`): the payouts of the campaigns finalized, or whose review ends before the next midnight. */
export const resP = (v: DayView, batchMax: number): number =>
  v.paying.reduce(
    (sum, c) => sum + 2 * P.PAY_ROUNDS + P.EST_TX * txs(c.entriesOpen + P.PAY_EXTRA_ITEMS, batchMax),
    0,
  );

/** The least share of a waiting pot: `SHARE_MIN_TX` transactions. */
export const shareMin = (batchMax: number): number => P.SHARE_MIN_TX * txMax(batchMax);

/**
 * R5's share: a pot that has spent `q` of the class's calls today, among `n` pots with work, whose spent calls sum to `sumQ`, with `room` left to
 * the class, may take one more transaction iff `q + TX_MAX <= max(SHARE_MIN, (sumQ + room) / n)`.
 */
export const shareAdmits = (o: { q: number; sumQ: number; n: number; room: number; batchMax: number }): boolean =>
  o.q + txMax(o.batchMax) <= Math.max(shareMin(o.batchMax), (o.sumQ + o.room) / Math.max(1, o.n));
