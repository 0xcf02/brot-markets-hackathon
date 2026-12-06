/**
 * Purpose: the timing part of an opening's checks, in the program's order (`flow::check_question`, V5-PROGRAM-SPEC
 *          section 5.4; QUESTION-FORMATS-SPEC 1.0.2 section 7.10): row 5 from the schedule section, entries closing
 *          after now, then P-1c's weekday window for gold and equities (`OutsideMarketWindow`), then the review window the
 *          campaign copies. Shared by `validateOpenCampaign` (./open-campaign.ts).
 * Version: 0.2.0 (Sprint 56: the window is checked on every cluster, mainnet's included; the fix round: what that check leaves open)
 * Sprint:  45 (lane qw: P-1c in the SDK; the four steps moved out of ./open-campaign.ts, which passed 200 lines); 56
 *
 * The window is held on every cluster since Sprint 56 [FD 2026-12-04], and by the program on both since Sprint 57's A1 (./clusters.ts, `feedWindows`).
 * What the program's check still leaves open (red team L2): the SDK checks the chain's `now` with no landing margin (the site adds its own 60 s,
 * the keeper and the team's script theirs), so a client that signs at 19:59:50 and lands at 20:00:20 is refused by the program, not by the
 * SDK; and a durable-nonce opening signed by a co-creator on a Friday and sent on a Saturday is refused when it lands, not when it was signed.
 * `CO_CREATOR` stays off in the mainnet initialization until A1 is deployed [FD 2026-12-05, "Desligado até A1"].
 */
import type { Cluster } from "../clusters";
import { refuse } from "../errors";
import { requireFeedWindow } from "../feed-hours";
import { checkDuration, entriesCloseAt, reviewWindowSecs, type Schedule } from "../math/schedule";
import type { OpenArgs } from "./open-rules";

/** When the opening's entries close and how long its review window lasts; the first refusal otherwise. */
export function checkOpeningTime(
  cluster: Cluster,
  kind: number,
  args: Pick<OpenArgs, "feedId" | "deadlineAt">,
  schedule: Schedule,
  now: bigint,
): { closeAt: bigint; review: number } {
  checkDuration(now, args.deadlineAt, schedule);
  const closeAt = entriesCloseAt(now, args.deadlineAt, schedule);
  if (closeAt <= now) refuse("ScheduleOutOfRange");
  // Sprint 45 (P-1c): a price campaign on gold or an equity opens and ends only inside its weekday window.
  requireFeedWindow(cluster, kind, args.feedId, now, args.deadlineAt);
  return { closeAt, review: reviewWindowSecs(now, args.deadlineAt, schedule) };
}
