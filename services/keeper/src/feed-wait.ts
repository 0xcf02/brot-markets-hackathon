/**
 * Purpose: P-1c in the keeper (QUESTION-FORMATS-SPEC 1.0.2 section 7.10: "the keeper resolves a kind 0 due on a closed
 *          day only after the next session's first update"; Sprint 46, lane qs): a kind 0 campaign on a gold or equity
 *          feed is held only while resolving it now would void it `StaleFeed` under the program's own rule
 *          (readers/price_touch/proof.rs, `after_window`): past the 60 s YES-proof window after the deadline, its
 *          sponsored account not updated after the deadline and older than `D − max(max_age, 600 s)`. A touch proven
 *          inside the window, and a NO the program would record now, are never held. The keeper keeps no holiday
 *          calendar (the site's alone): it reads the sponsored account the cycle already reads and waits for the
 *          update; the SDK's weekday windows (`feed-hours.ts`) only name the wait.
 * Version: 0.2.0 (the fix round: kind 0 only, the program's StaleFeed condition, the proof window never held, the
 *          bound's end reported; red team H1, diff audit M-1, coordinator L-4)
 * Sprint:  46 (the question expansion's services, lane qs)
 *
 * Kind 8 is not held: on a closed day it voids `StaleFeed` whatever the keeper waits for (`price_close.rs` needs the
 * first update within 60 s of the deadline), so a wait only delayed its refund. [PROP] The wait is bounded:
 * `FEED_WAIT_MAX_SECS` (96 hours) after the deadline, then the program decides, and the cycle raises
 * `feed_wait_ended` once. A feed priced around the clock, a feed no list names and every other kind keep today's rule.
 */
import {
  bytesToHex,
  feedHoursOf,
  insideWindow,
  PRICE_RULES,
  readPriceUpdate,
  ReaderKind,
  windowOf,
  type Campaign,
  type ChainTime,
  type Cluster,
  type FetchedAccount,
} from "@brot/sdk/read";

/** How long after the deadline the keeper waits for the feed's first update before the program decides [PROP]. */
export const FEED_WAIT_MAX_SECS = 96n * 3_600n;
/** `PROOF_DELAY_SECONDS` (constants.rs): up to D + 60 s only a YES proof decides, never held. */
export const PROOF_DELAY_SECS = PRICE_RULES.proofDelaySeconds;
/** `STALE_FEED_MIN_SECONDS` (constants.rs): `StaleFeed`'s floor under the campaign's `max_age`. */
export const STALE_FEED_MIN_SECS = PRICE_RULES.staleFeedMinSeconds;

/** Held, with why; or released at the bound's end (`ended`), so the caller reports it once; null otherwise. */
export type FeedWait = { hold: true; why: string } | { hold: false; ended: true } | null;

/** The program's `after_window` would void the campaign `StaleFeed` now, its sponsored account published then. */
export function wouldVoidStale(campaign: Pick<Campaign, "maxAge" | "deadlineAt">, publishTime: bigint): boolean {
  const maxAge = BigInt(campaign.maxAge);
  const staleAge = maxAge > STALE_FEED_MIN_SECS ? maxAge : STALE_FEED_MIN_SECS;
  return publishTime <= campaign.deadlineAt && publishTime < campaign.deadlineAt - staleAge;
}

/**
 * Whether the keeper holds the campaign: kind 0 on a gold or equity feed of `cluster`'s lists, past the proof window,
 * whose sponsored account (`metric`) the program would read as stale. An account the SDK cannot read, or one in
 * another exponent, is not held: the program decides (`UnreadableAccount`), as before.
 */
export function feedWait(
  campaign: Campaign,
  metric: FetchedAccount | null,
  chain: ChainTime,
  cluster: Cluster,
): FeedWait {
  if (campaign.kind !== ReaderKind.PriceTouch || metric === null) return null;
  const hours = feedHoursOf(cluster, bytesToHex(campaign.feedId));
  const window = hours === null ? null : windowOf(hours);
  if (window === null) return null;
  const now = chain.unixTimestamp;
  if (now <= campaign.deadlineAt + PROOF_DELAY_SECS) return null;
  let reading: { publishTime: bigint; exponent: number };
  try {
    reading = readPriceUpdate(metric.owner, metric.data, bytesToHex(campaign.feedId));
  } catch {
    return null;
  }
  if (reading.exponent !== campaign.priceExponent || !wouldVoidStale(campaign, reading.publishTime)) return null;
  if (now > campaign.deadlineAt + FEED_WAIT_MAX_SECS) return { hold: false, ended: true };
  return insideWindow(window, now)
    ? { hold: true, why: `no ${hours} update since the deadline (a holiday or an early close): waiting for it` }
    : { hold: true, why: `the ${hours} feed's weekly closed hours: waiting for its first update after the deadline` };
}

/** The standby's watcher leaves a kind 0 campaign on gold or an equity to the cycle once its proof window has closed. */
export function leftToCycle(campaign: Campaign, cluster: Cluster, nowSecs: bigint): boolean {
  if (campaign.kind !== ReaderKind.PriceTouch || nowSecs <= campaign.deadlineAt + PROOF_DELAY_SECS) return false;
  const hours = feedHoursOf(cluster, bytesToHex(campaign.feedId));
  return hours === "Gold" || hours === "Equities";
}
