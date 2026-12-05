/**
 * Purpose: the house opener holds a price campaign on gold or an equity to Brot's weekday window (Sprint 56's fix round, red team L1 of the
 *          whole-family review). The mainnet program has no such window (P-1c is not compiled there), so until Sprint 57's lock the keeper's own
 *          schedule would open a question on a closed market and let it void `StaleFeed`; the SDK's `requireFeedWindow` holds the rule on every
 *          cluster, and the house opener calls it before it builds. The opening is checked a little ahead (a landing delay), the deadline as
 *          scheduled. Outside the window the period is skipped with a log line, never alerted: nothing failed. Pure.
 * Version: 0.1.0
 * Sprint:  56 (lane qc)
 */
import { bytesToHex, feedHoursOf, isRefusal, requireFeedWindow, type Cluster } from "@brot/sdk/read";

import type { Due } from "./house-schedule";

/** Seconds ahead of the chain's clock the opening is checked at: the time a send takes to land (the site's own margin is 60 s). */
export const LANDING_MARGIN_SECS = 60n;

/** Why `due` may not open on `cluster` at chain time `now`, by Brot's market hours; null when it may (or reads no feed, or is always open). */
export function outsideWindow(cluster: Cluster, due: Due, now: bigint): string | null {
  // A feed the cluster's hours do not classify is the program's to refuse (`FeedNotOnList`, alerted), not a quiet skip.
  if (feedHoursOf(cluster, bytesToHex(due.feedId)) === null) return null;
  try {
    requireFeedWindow(cluster, due.kind, due.feedId, now + LANDING_MARGIN_SECS, due.deadlineAt);
    return null;
  } catch (error) {
    if (!isRefusal(error, "OutsideMarketWindow")) throw error;
    return "outside Brot's market hours for this feed (gold and stocks open Monday to Friday, inside fixed UTC hours)";
  }
}
