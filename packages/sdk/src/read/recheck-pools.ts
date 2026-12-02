/**
 * Purpose: `recheck` for the pool and curve counters (Sprint 53's kinds 11, 13 and 14; Sprint 54's 12, 15, 17 and 18), the account and field the program read
 *          beside what the campaign recorded: a DAMM v2 pool's protocol fees and a CLMM pool's fee total on the wrapped-SOL side
 *          (counters that only grow, so a later read at or above the record keeps the outcome), and a DBC curve's quote reserve
 *          with its stamp against the launch window (kind 14), the older AMM's locked LP (12), a pepper_curve curve's SOL and stamp (15), a Kamino
 *          vault's performance fees (17) and the hub's burned total (18). Called by ./recheck.ts, which owns the `compare` helper.
 * Version: 0.1.1 (Sprint 54's fix round: kind 15 before its deadline is a YES whatever the stamp; 0.1.0)
 * Sprint:  54 (lane qw)
 */
import { Outcome, ReaderKind as K, type ReaderKind } from "./constants";
import { curveGraduated, readCurvePool } from "./chain/dbc";
import { launchOf, stampInWindow, windowEnd } from "./chain/dbc-window";
import { ammLockedLp, clmmSolFees, dammSolProtocolFees } from "./chain/pool-counters";
import {
  hubBurnedTotal,
  kaminoPerformanceFees,
  pepperGraduated,
  pepperStamp,
  readPepperCurve,
} from "./chain/house-readers";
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

/** The recheck of kind 11, 12, 13, 14, 15, 17 or 18 (`null` for any other kind). */
export function recheckPools(
  c: { kind: ReaderKind; target: bigint; outcome: Outcome; deadlineAt: bigint; resolvedAt: bigint },
  read: Read,
  compare: Compare,
) {
  switch (c.kind) {
    case K.DammV2FeesAtLeast: {
      const fees = read ? attempt(() => dammSolProtocolFees(read.owner, read.data)) : null;
      return compare(fees, "protocol fees (wrapped-SOL side)", "a pool's protocol fees only grow", undefined, "up");
    }
    case K.AmmLockedLpAtLeast: {
      const locked = read ? attempt(() => ammLockedLp(read.owner, read.data)) : null;
      return compare(
        locked,
        "total_locked_lp",
        "locked LP only grows (Meteora's design; not proven from the account alone)",
        undefined,
        "up",
      );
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
    // Sprint 54: the house-demonstration readers. A curve's stamp only moves forward; a vault's performance counter and the hub's
    // burned total only grow (the hub's devnet build can reset it: the note says so).
    case K.PepperGraduated: {
      const curve = read ? attempt(() => readPepperCurve(read.owner, read.data)) : null;
      if (!curve) return compare(null, "real_sol_reserves", "the account no longer reads as a pepper_curve Curve");
      const stamp = pepperStamp(curve);
      // `stamped_resolution`: up to the deadline a graduated curve is a YES whatever its stamp (zero or negative included); only
      // after it does the stamp decide (nonzero and at or before the deadline, else NO flagged `met_late`). The program's
      // `after_deadline` is `unix_timestamp > deadline_at`, and the campaign records when it resolved.
      const early = c.resolvedAt <= c.deadlineAt;
      const inTime = stamp !== null && (early || (stamp !== 0n && stamp <= c.deadlineAt));
      const note = pepperGraduated(curve)
        ? `the curve graduated at ${stamp} (the deadline was ${c.deadlineAt}); the program zeroes its SOL at graduation`
        : "the curve has not graduated";
      return {
        ...compare(curve.realSol, "real_sol_reserves", note),
        consistent: inTime === (c.outcome === Outcome.Yes),
      };
    }
    case K.KaminoVaultFeesAtLeast: {
      const fees = read ? attempt(() => kaminoPerformanceFees(read.owner, read.data)) : null;
      return compare(
        fees,
        "cumulative_perf_fees (token units)",
        "a vault's performance fees only grow",
        undefined,
        "up",
      );
    }
    case K.HubBurnedAtLeast: {
      const burned = read ? attempt(() => hubBurnedTotal(read.owner, read.data)) : null;
      return compare(
        burned,
        "total_hub_burned",
        "the hub's burned total only grows, unless the hub closes and recreates the account",
        undefined,
        "up",
      );
    }
    default:
      return null;
  }
}
