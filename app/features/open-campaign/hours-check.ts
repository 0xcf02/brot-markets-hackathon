/**
 * Purpose: the creation box's stop on a gold or stock price campaign opened or due outside the hours Brot accepts
 *          (QUESTION-FORMATS-SPEC 1.0.2 sections 7.10 and 14, P-1c), on every cluster: outside the weekday window
 *          (where the build has it, the program's own `OutsideMarketWindow`, said once, in the site's words, at the asset
 *          or at the deadline); on a US exchange holiday, after an early close (a deadline also in the margin before
 *          one), too near the end of today's hours for the opening to land, or outside the site's list, which only the
 *          site refuses (feed-hours/calendar.ts). Shown as the box's other refusals are, before the wallet is asked, and
 *          checked again when the transaction is prepared (./submit.ts).
 * Version: 0.2.0 (Sprint 45's fix round: every cluster (red team M-2); the last-minute refusal (coordinator 9); the
 *          early close's margin (L-2); one check for the box, the preparation and the co-creator's page)
 * Sprint:  45 (lane qw)
 *
 * The opening is checked at the chain's clock and at the clock plus the minute a signed opening may take to land
 * (`SIGN_MARGIN_SECONDS`) [REC]: a transaction signed in the hours' last minute would land outside them.
 */
import { bytesToHex, CLUSTERS, FEED_WINDOWS, readChainTime, rowOf, type Cluster, type SolanaRpc } from "@brot/sdk/read";
import type { OpeningChoice } from "@brot/sdk/tx";

import type { Failure } from "../entry/failures";

import type { ClosedHours } from "../feed-hours/calendar";
import { EARLY_CLOSE_MARGIN_SECONDS, hoursProblem, windowedHours, type HoursProblem } from "../feed-hours/closed-days";
import { hhmm, HOURS_REFUSALS, type HoursWords } from "../feed-hours/copy";
import type { Issue } from "./check-issues";
import { SIGN_MARGIN_SECONDS } from "./check-v5";
import type { Draft } from "./draft";
import { templateOf } from "./kinds";
import { FEED_CLUSTER } from "./reads";

/** One problem's words: at the opening or at the deadline. */
function wordsOf(h: ClosedHours, p: HoursProblem, opening: boolean): HoursWords {
  if (p.why === "window") return opening ? HOURS_REFUSALS.openingOutside(h) : HOURS_REFUSALS.deadlineOutside(h);
  if (p.why === "holiday") return HOURS_REFUSALS.holiday(h, p.date, opening);
  if (p.why === "earlyClose") return HOURS_REFUSALS.earlyClose(h, p.date, p.closesAt, opening);
  return HOURS_REFUSALS.offCalendar(p.first, p.last, opening);
}

/** What the opening at `now` meets: a problem now, or the hours ending before it can land (the last minute). */
export function openingProblem(h: ClosedHours, now: bigint): { words: HoursWords; window: boolean } | null {
  const at = hoursProblem(h, now);
  if (at) return { words: wordsOf(h, at, true), window: at.why === "window" };
  const later = hoursProblem(h, now + SIGN_MARGIN_SECONDS);
  if (!later) return null;
  const end = later.why === "earlyClose" ? later.closesAt : hhmm(FEED_WINDOWS[h].end);
  return { words: HOURS_REFUSALS.lastMinute(h, end), window: later.why === "window" };
}

/** The hours' issues of a price opening of `kind` on `feedHex` at `now`, due at `deadlineAt`, on `cluster`. */
export function hoursAt(a: {
  cluster: Cluster;
  kind: number;
  feedHex: string | null;
  now: bigint;
  deadlineAt: bigint | null;
}): Issue[] {
  const hours = windowedHours(a.cluster, a.kind, a.feedHex);
  if (hours === null) return [];
  // The program refuses the window itself only where its build has it: elsewhere the refusal is the site's alone.
  const programs = CLUSTERS[a.cluster].feedWindows;
  const issue = (place: Issue["place"], words: HoursWords, window: boolean): Issue => ({
    place,
    level: "refuse",
    text: words.en,
    tag: words.tag,
    ...(window && programs ? { refusal: "OutsideMarketWindow" as const, row: rowOf("OutsideMarketWindow") } : {}),
  });
  const opening = openingProblem(hours, a.now);
  const deadline = a.deadlineAt === null ? null : hoursProblem(hours, a.deadlineAt, EARLY_CLOSE_MARGIN_SECONDS);
  return [
    ...(opening ? [issue("feed", opening.words, opening.window)] : []),
    ...(deadline ? [issue("deadline", wordsOf(hours, deadline, false), deadline.why === "window")] : []),
  ];
}

/** The box's issues for `draft`'s hours on `cluster`, at the chain's `now`; none for any other feed or kind. */
export const hoursIssues = (a: { cluster: Cluster; draft: Draft; now: bigint; deadlineAt: bigint | null }): Issue[] =>
  hoursAt({ ...a, kind: templateOf(a.draft.kind).readerKind, feedHex: a.draft.feedHex });

/**
 * Sprint 45's fix round (diff audit 3): a prepared gold or stock opening held again to Brot's hours and the site's
 * calendar, at the chain's clock read now, since the box checked them when it rendered, maybe minutes before. The
 * failure the sheet tells (the site's words for `OutsideMarketWindow`, no program code: the program did not refuse),
 * or `null` when nothing stops it.
 */
export async function hoursFailure(rpc: SolanaRpc, choice: OpeningChoice): Promise<Failure | null> {
  const { kind, feedId, deadlineAt } = choice;
  const feedHex = feedId === undefined ? null : typeof feedId === "string" ? feedId : bytesToHex(feedId);
  if (windowedHours(FEED_CLUSTER, kind, feedHex) === null) return null;
  const now = (await readChainTime(rpc)).unixTimestamp;
  if (hoursAt({ cluster: FEED_CLUSTER, kind, feedHex, now, deadlineAt }).length === 0) return null;
  return { key: "transactionFailed", code: null, name: "OutsideMarketWindow", programMessage: null };
}
