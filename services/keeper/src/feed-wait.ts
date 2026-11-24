/**
 * Purpose: P-1c in the keeper (QUESTION-FORMATS-SPEC 1.0.2 section 7.10; Sprint 46, lane qs): a kind 0 or 8 campaign on
 *          a gold or equity feed whose deadline falls while the feed is not updated resolves only after the feed's first
 *          update after the deadline. Kind 0 records a NO only from an update after the deadline, 60 s on, and voids
 *          `StaleFeed` on an account not updated after it (readers/price_touch/proof.rs); kind 8 decides only on the
 *          first update at or after it (readers/price_close.rs). Resolved while the market is closed (a weekend, a US
 *          holiday, an early close), such a campaign voids where its NO would have stood. The keeper keeps no holiday
 *          calendar (the site's alone): it reads the sponsored account it already reads each cycle and waits for the
 *          update. The SDK's weekday windows (`feed-hours.ts`) only name the wait: the weekly closed hours, or no update
 *          inside them (a holiday or an early close).
 * Version: 0.1.0
 * Sprint:  46 (the question expansion's services, lane qs)
 *
 * [PROP] The wait is bounded: `FEED_WAIT_MAX_SECS` (96 hours) after the deadline, longer than any US market closure of
 * a holiday beside a weekend (Friday's close to Tuesday's open is under 91 hours), the keeper simulates again and the
 * program decides (a feed that stopped is Pyth's failure, a house failure under P-1's byte). A feed priced around the
 * clock, a feed no list names and every other kind keep today's rule.
 */
import {
  bytesToHex,
  feedHoursOf,
  insideWindow,
  readPriceUpdate,
  readsFeed,
  windowOf,
  type Campaign,
  type ChainTime,
  type Cluster,
  type FetchedAccount,
} from "@brot/sdk/read";

/** How long after the deadline the keeper waits for the feed's first update before the program decides [PROP]. */
export const FEED_WAIT_MAX_SECS = 96n * 3_600n;

/** Why a campaign waits, or null when this rule does not hold it back. */
export type FeedWait = { why: string } | null;

/**
 * Whether the campaign waits for its feed: kinds 0 and 8 on a gold or equity feed of `cluster`'s lists, past the
 * deadline and within the bound, whose sponsored account (`metric`) shows no update after the deadline. An account
 * the SDK cannot read is not held back: the program decides, as before.
 */
export function feedWait(
  campaign: Campaign,
  metric: FetchedAccount | null,
  chain: ChainTime,
  cluster: Cluster,
): FeedWait {
  if (!readsFeed(campaign.kind)) return null;
  const hours = feedHoursOf(cluster, bytesToHex(campaign.feedId));
  const window = hours === null ? null : windowOf(hours);
  if (window === null) return null;
  const now = chain.unixTimestamp;
  if (now <= campaign.deadlineAt || now > campaign.deadlineAt + FEED_WAIT_MAX_SECS || metric === null) return null;
  let publishTime: bigint;
  try {
    publishTime = readPriceUpdate(metric.owner, metric.data, bytesToHex(campaign.feedId)).publishTime;
  } catch {
    return null;
  }
  if (publishTime > campaign.deadlineAt) return null;
  return insideWindow(window, now)
    ? { why: `no ${hours} update since the deadline (a holiday or an early close): waiting for the next session` }
    : { why: `the ${hours} feed's weekly closed hours: waiting for its first update after the deadline` };
}
