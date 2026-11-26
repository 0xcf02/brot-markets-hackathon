/**
 * Purpose: the standing skew check a race needs before it may be scanned (Sprint 51 fix round, lane qs; red team M5, coordinator M2; a
 *          proposal, pure and not wired): a join at Pyth time `p` is stamped by the cluster at `p - d` when the cluster's clock is `d`
 *          behind Pyth's, and is returned whole only while `d <= CLOCK_MARGIN` (60 s), so a cluster that falls behind makes a race
 *          unfair before anyone sees it. The keeper compares the chain's time with Pyth's time as read in the same moment (the
 *          publish time of the update it just read, less the posting delay it has measured, or the sampler's own wall clock) and says
 *          `refuse` once the cluster is more than `SKEW_MARGIN_SECS` behind: the scan is not armed, the alert names the skew.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the fix round)
 */

/** The cluster may be this far behind Pyth's clock before a race's scan is refused: a third of `CLOCK_MARGIN`'s 60 s [PROP]. */
export const SKEW_MARGIN_SECS = 20n;

export type SkewVerdict = { ok: true; behindSecs: bigint } | { ok: false; behindSecs: bigint; why: string };

/**
 * `chainTime` the cluster's Clock now, `referenceTime` Pyth's (or wall) time at the same moment, `slackSecs` the delay between the two
 * readings that is not skew (the posting delay, measured); how far BEHIND the cluster is, and whether that is acceptable.
 */
export function skewCheck(chainTime: bigint, referenceTime: bigint, slackSecs = 0n): SkewVerdict {
  const behind = referenceTime - slackSecs - chainTime;
  const behindSecs = behind > 0n ? behind : 0n;
  return behindSecs > SKEW_MARGIN_SECS
    ? { ok: false, behindSecs, why: `the cluster's clock is ${behindSecs} s behind the price service's` }
    : { ok: true, behindSecs };
}
