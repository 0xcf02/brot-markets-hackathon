/**
 * Purpose: `recheck` for the pool and curve counters (Sprint 53's kinds 11, 13 and 14), the account and field the program read
 *          beside what the campaign recorded: a DAMM v2 pool's protocol fees and a CLMM pool's fee total on the wrapped-SOL side
 *          (counters that only grow, so a later read at or above the record keeps the outcome), and a DBC curve's quote reserve
 *          with its stamp against the launch window (kind 14). Called by ./recheck.ts, which owns the `compare` helper.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import { Outcome, ReaderKind as K, type ReaderKind } from "./constants";
import { curveGraduated, readCurvePool } from "./chain/dbc";
import { launchOf, stampInWindow, windowEnd } from "./chain/dbc-window";
import { clmmSolFees, dammSolProtocolFees } from "./chain/pool-counters";
import { isRefusal } from "./errors";

type Read = { owner: string; data: Uint8Array } | null;
type Compare = (reread: bigint | null, field: string, note: string, account?: string, moves?: string) => any;

/** The value, or `null` when the account no longer reads as the kind's (a refusal of its reader). */
function attempt<T>(read: () => T): T | null {
  try {
    return read();
  } catch (error) {
    if (isRefusal(error)) return null;
    throw error;
  }
}

/** The recheck of kind 11, 13 or 14 (`null` for any other kind). */
export function recheckPools(c: { kind: ReaderKind; target: bigint; outcome: Outcome }, read: Read, compare: Compare) {
  switch (c.kind) {
    case K.DammV2FeesAtLeast: {
      const fees = read ? attempt(() => dammSolProtocolFees(read.owner, read.data)) : null;
      return compare(fees, "protocol fees (wrapped-SOL side)", "a pool's protocol fees only grow", undefined, "up");
    }
    case K.ClmmFeesAtLeast: {
      const fees = read ? attempt(() => clmmSolFees(read.owner, read.data)) : null;
      return compare(fees, "total fees (wrapped-SOL side)", "a pool's fee total only grows", undefined, "up");
    }
    case K.DbcGraduatedWithin: {
      const window = read
        ? attempt(() => {
            const launch = launchOf(read.data);
            return { pool: readCurvePool(read.owner, read.data), launch, end: windowEnd(launch, c.target) };
          })
        : null;
      if (!window) return compare(null, "quote_reserve", "the pool no longer reads as a DBC pool with a launch time");
      const { pool, launch, end } = window;
      const inWindow = curveGraduated(pool) && stampInWindow(pool.finishCurveTimestamp, launch, end);
      const note = curveGraduated(pool)
        ? `the curve completed at ${pool.finishCurveTimestamp} (stage ${pool.stage}), the window ended at ${end}; its quote reserve moves at migration`
        : "the curve has not completed";
      return {
        ...compare(pool.quoteReserve, "quote_reserve", note),
        consistent: inWindow === (c.outcome === Outcome.Yes),
      };
    }
    default:
      return null;
  }
}
