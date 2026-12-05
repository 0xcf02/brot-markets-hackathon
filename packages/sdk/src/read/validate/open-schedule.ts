/**
 * Purpose: the timing part of an opening's checks, in the program's order (`flow::check_question`, V5-PROGRAM-SPEC
 *          section 5.4; QUESTION-FORMATS-SPEC 1.0.2 section 7.10): row 5 from the schedule section, entries closing
 *          after now, then P-1c's weekday window for gold and equities (`OutsideMarketWindow`), then the review window the
 *          campaign copies. Shared by `validateOpenCampaign` (./open-campaign.ts).
 * Version: 0.2.0 (Sprint 56: the window is checked on every cluster, mainnet's included; the fix round: what that check leaves open)
 * Sprint:  45 (lane qw: P-1c in the SDK; the four steps moved out of ./open-campaign.ts, which passed 200 lines); 56
 *
 * The window is held on every cluster since Sprint 56 [FD 2026-12-04], though the mainnet program compiles none (./clusters.ts, `feedWindows`).
 * Where the program does not hold it, only the SDK does, and only as of the chain's `now` with no landing margin (the site adds its own 60 s,
 * the keeper and the team's script theirs): a client that signs at 19:59:50 and lands at 20:00:20 is accepted by the mainnet program, and a
 * durable-nonce opening signed by a co-creator on a Friday and sent on a Saturday is checked when it is reviewed, not when it lands. So the
 * red team proposes `CO_CREATOR` off on mainnet until Sprint 57's program lock puts the window in the program itself (Ronaldo's to decide).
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
