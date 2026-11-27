/**
 * Purpose: the standing skew check a race needs while its book is open (Sprint 51 fix round, lane qs; red team M5, coordinator M2;
 *          wired in Sprint 52): a join at Pyth time `p` is stamped by the cluster at `p - d` when the cluster's clock is `d` behind
 *          Pyth's, and is returned whole only while `d <= CLOCK_MARGIN` (60 s), so a cluster that falls behind makes a race unfair
 *          before anyone sees it. `skewCheck` is the pure comparison: `refuse` once the cluster is more than `SKEW_MARGIN_SECS` behind.
 *          `watchSkew` is the wiring (cake-duty.ts, once a cycle, before the duties): it runs ONLY while some open race pot has its
 *          book open (an idle devnet, or no race, makes no check), costs NO read (the cycle's Clock sysvar, already read, against
 *          this machine's wall clock at that read: `view.chainReadAt`, kept by the host's time service; the sampler's own figure
 *          is -1 to 0 s), and says `clock_skew` only after `SKEW_CYCLES` cycles in a row with the cluster behind (one read from a
 *          lagging RPC node is a node behind, not a cluster behind: a cycle the node itself read behind a signalled slot, `view.behind`, counts
 *          for nothing either way), once an hour while it lasts. The reference is THIS MACHINE'S clock (a host whose own clock runs slow
 *          hides a skew of that size: the host's time service is a precondition, `clock-skew.md`), and a cluster AHEAD of it is not watched
 *          (an honest join stamped after the touch is returned as late: nobody loses money, and the sampler would show it). It alerts and nothing else: a scan
 *          that stopped would not move the cluster's clock, and the stamps are the cluster's, so the runbook's step is a person's
 *          (pause the race openings, `clock-skew.md`).
 * Version: 0.3.0 (the fix round: `view.behind`, the wording, the reference said; 0.2.0, Sprint 52: wired; 0.1.0, Sprint 51: the pure check)
 * Sprint:  51 (lane qs: the fix round); 52
 */
import { CakeState, type Cake } from "@brot/sdk/read";

import type { CakeTask } from "./cake-duty";
import { bookOpen, isRace } from "./race-rules";

/**
 * The cluster may be this far behind the reference clock before a race's skew alert [PROP]: a third of `CLOCK_MARGIN`'s 60 s. The
 * join is returned whole up to 60 s, so 20 s leaves 40 s for a person to pause the openings and for the machine's own error; the
 * sampler's largest lag of Sprint 51 was 5 s.
 */
export const SKEW_MARGIN_SECS = 20n;
/**
 * Consecutive cycles with the cluster behind before the alert [PROP]: three, which is about 45 s at the unit's 15 s cycle (a race pot keeps
 * the cadence: pot-pace.ts), so a node 25 s behind for under a minute is told and one answer from a lagging node is not.
 */
export const SKEW_CYCLES = 3;
/** The alert says itself again this often while the skew lasts. */
export const SKEW_REPEAT_SECS = 3_600n;

export type SkewVerdict = { ok: true; behindSecs: bigint } | { ok: false; behindSecs: bigint; why: string };

/**
 * `chainTime` the cluster's Clock now, `referenceTime` Pyth's (or wall) time at the same moment, `slackSecs` the delay between the two
 * readings that is not skew (the posting delay, measured); how far BEHIND the cluster is, and whether that is acceptable.
 */
export function skewCheck(chainTime: bigint, referenceTime: bigint, slackSecs = 0n): SkewVerdict {
  const behind = referenceTime - slackSecs - chainTime;
  const behindSecs = behind > 0n ? behind : 0n;
  return behindSecs > SKEW_MARGIN_SECS
    ? { ok: false, behindSecs, why: `the cluster's clock is ${behindSecs} s behind this machine's clock` }
    : { ok: true, behindSecs };
}

type Watched = { cake: Cake; pot: boolean };
type SkewMemory = { skewRuns: number };

/**
 * Once a cycle: the check of the cycle's Clock against this machine's wall clock, only while a race pot's book is open. Never throws.
 * Returns the verdict it made (null: nothing to check this cycle: no open race, or the view carries no reading time).
 */
export function watchSkew(
  memory: SkewMemory,
  cakes: Watched[],
  view: { chain: { unixTimestamp: bigint }; chainReadAt?: number; behind?: boolean },
  alert: CakeTask["alert"],
): SkewVerdict | null {
  const now = view.chain.unixTimestamp;
  if (view.behind === true) return null; // the node read below the slot the pusher signalled: a node behind, not a cluster; nothing counted
  const racing = cakes.some((c) => c.pot && isRace(c.cake) && c.cake.state === CakeState.Open && bookOpen(c.cake, now));
  if (!racing || view.chainReadAt === undefined) {
    memory.skewRuns = 0;
    return null;
  }
  const verdict = skewCheck(now, BigInt(Math.floor(view.chainReadAt / 1_000)), 0n);
  memory.skewRuns = verdict.ok ? 0 : memory.skewRuns + 1;
  if (!verdict.ok && memory.skewRuns >= SKEW_CYCLES)
    alert("clock_skew", `${now / SKEW_REPEAT_SECS}`, {
      behindSecs: Number(verdict.behindSecs),
      marginSecs: Number(SKEW_MARGIN_SECS),
      chainTime: Number(now),
      referenceTime: Math.floor(view.chainReadAt / 1_000),
      why: verdict.why,
      runbook: "clock-skew",
    });
  return verdict;
}
