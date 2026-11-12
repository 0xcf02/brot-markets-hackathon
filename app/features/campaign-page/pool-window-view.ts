/**
 * Purpose: what a pool-average campaign's page shows of its window (Sprint 43 section 6): the 11 equal parts of the
 *          time between entries closing and the deadline, each waiting, copied (with its average, from Brot's copy of
 *          the pool's record, `PoolWindow`) or quiet (a silence over the campaign's gap touched it, which voids the
 *          campaign); and the median: final once all 11 are copied, else the middle of those copied so far, marked
 *          provisional. Through the SDK's mirror of the program's window (chain/pool-window.ts). Pure.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind's site)
 */
import {
  freshWindow,
  poolEdges,
  poolMedian,
  POOL_SUB_WINDOWS,
  subWindowAverages,
  type WindowState,
} from "@brot/sdk/read";

export type WindowCell = { from: bigint; to: bigint; status: "waiting" | "copied" | "quiet"; average: bigint | null };

export type WindowView = {
  phase: "before" | "running" | "after";
  cells: WindowCell[];
  /** The median of the 11 averages once all are copied (`final`), else the middle of those copied so far. */
  median: bigint | null;
  final: boolean;
  copied: number;
  /** A sub-window touched by a silence over the gap cap, or the record turned past Brot's copy: the campaign voids. */
  voids: boolean;
};

const middle = (values: bigint[]): bigint | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  return sorted[Math.floor((sorted.length - 1) / 2)];
};

export function windowView(
  c: { entriesCloseAt: bigint; deadlineAt: bigint },
  state: WindowState | null,
  now: bigint,
): WindowView | null {
  const edges = poolEdges(c.entriesCloseAt, c.deadlineAt);
  if (!edges) return null;
  const read = state ?? freshWindow(c.entriesCloseAt);
  const averages = subWindowAverages(read);
  const cells = Array.from({ length: POOL_SUB_WINDOWS }, (_, k): WindowCell => {
    const quiet = (read.quietMask & (1 << k)) !== 0;
    const average = averages[k];
    return { from: edges[k], to: edges[k + 1], status: quiet ? "quiet" : average !== null ? "copied" : "waiting", average };
  });
  const copied = averages.filter((a): a is bigint => a !== null);
  const final = poolMedian(read);
  const phase = now < c.entriesCloseAt ? "before" : now <= c.deadlineAt ? "running" : "after";
  return {
    phase,
    cells,
    median: final ?? middle(copied),
    final: final !== null,
    copied: copied.length,
    voids: read.lost || cells.some((cell) => cell.status === "quiet"),
  };
}
