/**
 * Purpose: the pool-price kind's window as pure functions (mirror of programs/brot-markets/src/readers/pool_price/
 *          window.rs): the 12 edges of the 11 sub-windows, the scan that copies each edge's cumulative price from a
 *          pool's record and marks every sub-window a long silence touches, and the reading, the median of the 11
 *          averages. The keeper uses it to know when a window is complete; the site, to show the median so far.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind)
 */
import type { PoolWindow } from "../accounts";
import type { PoolEntry } from "./pool-price";

export const POOL_SUB_WINDOWS = 11;
export const POOL_EDGES = 12;
/** CPMM starts a new entry only 15 s after the current one's stamp: a gap between stamps over-states a silence by that. */
export const POOL_STAMP_SLACK_SECONDS = 15n;
export const ALL_EDGES = 0x0fff;
const U128 = (1n << 128n) - 1n;

/** What `PoolWindow` keeps between scans. */
export type WindowState = {
  edgesMask: number;
  quietMask: number;
  lost: boolean;
  scannedUntil: bigint;
  cumulative: bigint[];
  stamp: bigint[];
};

export const freshWindow = (start: bigint): WindowState => ({
  edgesMask: 0,
  quietMask: 0,
  lost: false,
  scannedUntil: start,
  cumulative: Array(POOL_EDGES).fill(0n),
  stamp: Array(POOL_EDGES).fill(0n),
});

/** A decoded `PoolWindow`'s fields as the scan and the median take them (`state_of`). */
export const windowStateOf = (w: PoolWindow): WindowState => ({
  edgesMask: w.edgesMask,
  quietMask: w.quietMask,
  lost: w.lost !== 0,
  scannedUntil: w.scannedUntil,
  cumulative: [...w.edgeCumulative],
  stamp: [...w.edgeStamp],
});

/** `b_k = start + ⌊(end − start) × k / 11⌋`, `b_11 = end` (`edges`; `WindowTooShort` for an empty window). */
export function poolEdges(start: bigint, end: bigint): bigint[] | null {
  const span = end - start;
  if (span <= 0n) return null;
  return Array.from({ length: POOL_EDGES }, (_, k) => start + (span * BigInt(k)) / BigInt(POOL_SUB_WINDOWS));
}

function markQuiet(state: WindowState, b: bigint[], from: bigint, to: bigint): void {
  for (let k = 0; k < POOL_SUB_WINDOWS; k++) if (from < b[k + 1] && to > b[k]) state.quietMask |= 1 << k;
}

/** One scan (`scan`), mutating `state`; `entries` oldest first. */
export function scanPool(
  state: WindowState,
  entries: readonly PoolEntry[],
  lastUpdate: bigint,
  now: bigint,
  b: bigint[],
  gapCap: bigint,
): void {
  const quietAfter = gapCap + POOL_STAMP_SLACK_SECONDS;
  const first = entries[0];
  const newest = entries.at(-1);
  if (!first || !newest) return;
  if (first.stamp > state.scannedUntil) state.lost = true;
  for (let i = 1; i < entries.length; i++) {
    const [a, next] = [entries[i - 1], entries[i]];
    if (next.stamp <= state.scannedUntil) continue;
    if (next.stamp - a.stamp > quietAfter) markQuiet(state, b, a.stamp, next.stamp);
    b.forEach((edge, k) => {
      if ((state.edgesMask & (1 << k)) === 0 && a.stamp <= edge && edge < next.stamp) {
        state.edgesMask |= 1 << k;
        state.cumulative[k] = a.cumulative;
        state.stamp[k] = a.stamp;
      }
    });
  }
  if (now - lastUpdate > quietAfter) markQuiet(state, b, lastUpdate, now);
  if (newest.stamp > state.scannedUntil) state.scannedUntil = newest.stamp;
}

/** The 11 sub-window averages (Q32.32 per second), `null` where two edges share an entry or an edge is missing. */
export function subWindowAverages(state: WindowState): (bigint | null)[] {
  return Array.from({ length: POOL_SUB_WINDOWS }, (_, k) => {
    const both = (1 << k) | (1 << (k + 1));
    if ((state.edgesMask & both) !== both) return null;
    const seconds = state.stamp[k + 1] - state.stamp[k];
    if (seconds <= 0n) return null;
    return ((state.cumulative[k + 1] - state.cumulative[k]) & U128) / seconds;
  });
}

/** The reading (`median`): the 6th of the 11 averages in order, `null` unless all 11 exist. */
export function poolMedian(state: WindowState): bigint | null {
  const averages = subWindowAverages(state);
  if (averages.some((a) => a === null)) return null;
  return (averages as bigint[]).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))[Math.floor(POOL_SUB_WINDOWS / 2)];
}
