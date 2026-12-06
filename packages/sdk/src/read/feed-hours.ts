/**
 * Purpose: P-1c in the SDK (QUESTION-FORMATS-SPEC 1.0.2 section 7.10): each listed feed's hours per cluster (around the
 *          clock, the equities window, the gold window) and the opening's refusal of a price campaign (kinds 0 and 8) on
 *          gold or an equity whose opening or deadline falls outside its class's weekday window (`OutsideMarketWindow`,
 *          6322). Mirrors programs/brot-markets/src/feeds_hours.rs: the windows half-open (the start included, the end
 *          excluded), Monday to Friday, in UTC, from ./questions-constants.ts; a listed feed with no class refused the
 *          same way (fail closed).
 * Version: 0.2.1 (Sprint 57: the mainnet program has the window too, comments only; 0.2.0, Sprint 56: the window on every cluster; 0.1.0)
 * Sprint:  45 (lane qw: P-1c [FD 2026-11-17, page 5 and page 6 option 1]); 56; 57
 *
 * Per cluster, as the program builds it: since Sprint 57's A1 every build compiles feeds_hours.rs [FD 2026-12-04, "Trava na 57, site já"], and its
 * three openings call it after the schedule's rows (`flow.rs`); the SDK applies the window to an opening on either cluster too (Sprint 56), so a
 * client that goes through it never signs one outside the window. Both clusters' lists are kept, as the program keeps them,
 * and tests/sdk/contract-feed-hours.test.ts holds each to its source. Holidays and early closes are the site's: the
 * program knows no calendar.
 */
import { bytesToHex } from "./bytes";
import type { Cluster } from "./clusters";
import { readsFeed } from "./constants";
import { refuse } from "./errors";
import { DEVNET_HOURS, MAINNET_HOURS, type FeedHours, type FeedHoursLists } from "./feed-hours-lists";
import { QUESTION_CONSTANTS as C } from "./questions-constants";

export type { FeedHours, FeedHoursLists } from "./feed-hours-lists";

/** A weekday window, in seconds of the UTC day: `start` included, `end` excluded. */
export type FeedWindow = { readonly start: number; readonly end: number };

/** Equities [14:30, 20:00) and gold [00:00, 20:00) UTC, Monday to Friday: `constants/questions.rs`'s numbers. */
export const FEED_WINDOWS: Readonly<Record<Exclude<FeedHours, "AroundTheClock">, FeedWindow>> = {
  Equities: { start: C.EQUITY_WINDOW_START_SECS, end: C.EQUITY_WINDOW_END_SECS },
  Gold: { start: C.GOLD_WINDOW_START_SECS, end: C.GOLD_WINDOW_END_SECS },
};

/** Each cluster's lists (`MAINNET_LISTS`, `DEVNET_LISTS`). */
export const FEED_HOURS_LISTS: Readonly<Record<Cluster, FeedHoursLists>> = {
  devnet: DEVNET_HOURS,
  mainnet: MAINNET_HOURS,
};

/** The class of a feed (its id in hex) on `lists` (`class_in`); `null` for a feed no list names. */
export function feedHoursIn(lists: FeedHoursLists, feedHex: string): FeedHours | null {
  const hex = feedHex.toLowerCase();
  return lists.find(([feeds]) => feeds.includes(hex))?.[1] ?? null;
}

/** The class of a feed on `cluster`'s lists. */
export const feedHoursOf = (cluster: Cluster, feedHex: string): FeedHours | null =>
  feedHoursIn(FEED_HOURS_LISTS[cluster], feedHex);

/** A class's weekday window (`window_of`); `null` for a feed priced around the clock. */
export const windowOf = (hours: FeedHours): FeedWindow | null =>
  hours === "AroundTheClock" ? null : FEED_WINDOWS[hours];

const DAY = 86_400n;

/** The UTC day number of `unix` (seconds) and the second inside it, both Euclidean, as `checked_*_euclid`. */
export function utcDayOf(unix: bigint): { day: bigint; second: bigint } {
  const second = ((unix % DAY) + DAY) % DAY;
  return { day: (unix - second) / DAY, second };
}

/** The weekday of a UTC day number, Monday 0 to Sunday 6 (1970-01-01, day 0, was a Thursday). */
export const weekdayOf = (day: bigint): number => Number((((day + 3n) % 7n) + 7n) % 7n);

/** Whether `unix` (seconds) falls Monday to Friday inside `window` of its UTC day (`inside`). */
export function insideWindow(window: FeedWindow, unix: bigint): boolean {
  const { day, second } = utcDayOf(unix);
  return weekdayOf(day) < 5 && BigInt(window.start) <= second && second < BigInt(window.end);
}

/**
 * `require_window_in`: a kind that reads a Pyth feed (0 and 8) opens only on a feed `lists` classify, and on gold or an
 * equity only when both its opening and its deadline fall inside the class's window (`OutsideMarketWindow`). A feed
 * with no class has no window and is refused the same way; any other kind passes.
 */
export function requireWindowIn(
  lists: FeedHoursLists,
  kind: number,
  feedId: Uint8Array,
  opensAt: bigint,
  deadlineAt: bigint,
): void {
  if (!readsFeed(kind)) return;
  const hours = feedHoursIn(lists, bytesToHex(feedId));
  if (hours === "AroundTheClock") return;
  const window = hours === null ? null : windowOf(hours);
  const open = window !== null && insideWindow(window, opensAt) && insideWindow(window, deadlineAt);
  if (!open) refuse("OutsideMarketWindow");
}

/**
 * P-1c at an opening on `cluster` (`require_market_window`), on EVERY cluster [FD 2026-12-04, "Trava na 57, site já"]: both programs refuse it
 * (`feedWindows`; the mainnet one since Sprint 57's A1), and a client that goes through the SDK never signs a gold or equity opening outside
 * the window either, with the chain's `now` and no landing margin. The mainnet list's classes are `feeds_hours/mainnet.rs`'s.
 */
export function requireFeedWindow(
  cluster: Cluster,
  kind: number,
  feedId: Uint8Array,
  opensAt: bigint,
  deadlineAt: bigint,
): void {
  requireWindowIn(FEED_HOURS_LISTS[cluster], kind, feedId, opensAt, deadlineAt);
}
