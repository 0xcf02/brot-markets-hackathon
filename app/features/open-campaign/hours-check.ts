/**
 * Purpose: the creation box's stop on a gold or stock price campaign opened or due when its price is not updated
 *          (QUESTION-FORMATS-SPEC 1.0.2 sections 7.10 and 14, P-1c): outside the weekday hours, which the program refuses
 *          (`OutsideMarketWindow`, shown in the site's words, opening or deadline); on a US holiday, after an early
 *          close, or past the site's list, which only the site refuses (feed-hours/calendar.ts). Shown as the box's
 *          other refusals are, before the wallet is asked; the program checks the hours again, never the calendar.
 * Version: 0.1.0
 * Sprint:  45 (lane qw)
 *
 * The opening is checked at the chain's clock and at the clock plus the minute a signed opening may take to land
 * (`SIGN_MARGIN_SECONDS`) [REC]: a transaction signed in the window's last minute would land outside it.
 */
import { rowOf, type Cluster } from "@brot/sdk/read";

import type { ClosedHours } from "../feed-hours/calendar";
import { hoursProblem, windowedHours, type HoursProblem } from "../feed-hours/closed-days";
import { HOURS_REFUSALS } from "../feed-hours/copy";
import type { Issue } from "./check-issues";
import { SIGN_MARGIN_SECONDS } from "./check-v5";
import { templateOf } from "./kinds";
import type { Draft } from "./draft";

/** One problem as an issue in its place: the program's own refusal for the window, the site's for the calendar. */
function issueOf(h: ClosedHours, p: HoursProblem, opening: boolean): Issue {
  const place = opening ? "feed" : "deadline";
  if (p.why === "window") {
    const [text, tag] = opening ? HOURS_REFUSALS.openingOutside(h) : HOURS_REFUSALS.deadlineOutside(h);
    return { place, level: "refuse", text, tag, refusal: "OutsideMarketWindow", row: rowOf("OutsideMarketWindow") };
  }
  const [text, tag] =
    p.why === "holiday"
      ? HOURS_REFUSALS.holiday(h, p.date, opening)
      : p.why === "earlyClose"
        ? HOURS_REFUSALS.earlyClose(h, p.date, p.closesAt, opening)
        : HOURS_REFUSALS.pastCalendar(p.last, opening);
  return { place, level: "refuse", text, tag };
}

/** The box's issues for `draft`'s hours on `cluster`, at the chain's `now`; none for any other feed or kind. */
export function hoursIssues(a: { cluster: Cluster; draft: Draft; now: bigint; deadlineAt: bigint | null }): Issue[] {
  const hours = windowedHours(a.cluster, templateOf(a.draft.kind).readerKind, a.draft.feedHex);
  if (hours === null) return [];
  const opening = hoursProblem(hours, a.now) ?? hoursProblem(hours, a.now + SIGN_MARGIN_SECONDS);
  const deadline = a.deadlineAt === null ? null : hoursProblem(hours, a.deadlineAt);
  return [...(opening ? [issueOf(hours, opening, true)] : []), ...(deadline ? [issueOf(hours, deadline, false)] : [])];
}
