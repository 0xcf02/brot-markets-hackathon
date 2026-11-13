/**
 * Purpose: a price campaign's slide follows its price account update by update (2026-11-13, Ronaldo: the price that
 *          blinks green when it rises and red when it falls, the chart that moves, the dot and "LIVE" pinging at each
 *          update). Folds every reading, the slide's own every few seconds and the page's every 30 s, into the newest
 *          by its publish time: whether it rose or fell, a count that replays the flash and the pings, and the updates
 *          seen on the page as the chart line's tip. An older or repeated reading changes nothing, so the two reads
 *          never move it back. Only real updates move it: nothing is drawn between them. Pure; the reads are
 *          use-live-price.ts. Display only, never money.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-13
 */
import type { Reading } from "@/features/campaigns/readings";
import type { Point } from "@/features/price-chart/history";

/** At most this many updates kept for the line's tip (100 minutes at one every 25 s). */
export const MAX_TICKS = 240;

export type Move = "up" | "down" | "flat";

export type LivePrice = {
  /** The newest reading; undefined while none came, null when the account gave none. */
  reading: Reading | null | undefined;
  /** How the last update moved the price; null until a second one came. */
  move: Move | null;
  /** The updates after the first: each one replays the flash and the pings. */
  seq: number;
  /** The updates seen on this page, oldest first, as the chart's points. */
  ticks: readonly Point[];
};

export const NOTHING_YET: LivePrice = { reading: undefined, move: null, seq: 0, ticks: [] };

const asNumber = (r: Reading) => Number(r.value) * 10 ** r.exponent;

/** Whether `next` is a later update than `was`: by publish time when both have one, else by a different value. */
function newer(was: Reading, next: Reading): boolean {
  if (was.at !== undefined && next.at !== undefined) return next.at > was.at;
  return was.value !== next.value || was.exponent !== next.exponent;
}

/** `state` with `next` folded in. */
export function see(state: LivePrice, next: Reading | null | undefined): LivePrice {
  if (next === undefined) return state;
  const was = state.reading;
  if (next === null) return was ? state : { ...state, reading: null };
  if (was && !newer(was, next)) return state;
  const v = asNumber(next);
  const last = state.ticks[state.ticks.length - 1];
  const ticks =
    next.at !== undefined && (!last || next.at > last.t)
      ? [...state.ticks, { t: next.at, v }].slice(-MAX_TICKS)
      : state.ticks;
  if (!was) return { reading: next, move: null, seq: state.seq, ticks };
  const before = asNumber(was);
  const move: Move = v > before ? "up" : v < before ? "down" : "flat";
  return { reading: next, move, seq: state.seq + 1, ticks };
}
