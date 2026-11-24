/**
 * Purpose: the campaign page's flag on a gold or stock price campaign whose deadline is known to fall while its price is
 *          paused, or that the site's list cannot tell (QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1c: "the site flags
 *          any campaign on such a day that it did not open"): one short line, and the site's tip (`InfoTip`) that says
 *          why, drawn under the creator notice in the page's header, on every cluster, and only while the outcome is not
 *          recorded. A flag is drawn only once confirmed (./copy-flag.ts, `confirmed`).
 * Version: 0.3.0 (Sprint 46's fix round: one short line and a tip, FD 2026-11-24; 0.2.1, Sprint 46: drawn; 0.2.0, Sprint
 *          45's fix round: known-closed time only)
 * Sprint:  45 (lane qw); 46
 */
import { TriangleAlert } from "lucide-react";
import type { Campaign, Cluster } from "@brot/sdk/read";

import { InfoTip } from "@/components/ui/info-tip";
import { SITE_CLUSTER } from "@/lib/config";

import { closedDeadlineOf } from "./closed-days";
import { CANNOT_TELL_FLAG, CLOSED_DAY_FLAG, FLAG_TIP_LABEL, type FlagWords } from "./copy-flag";

type Flagged = Pick<Campaign, "kind" | "feedId" | "deadlineAt" | "outcome">;

/** The flag's line and tip for `c`, in English, or `null`: nothing to flag, or words the founders have not confirmed. */
export function closedDayNotice(
  c: Flagged,
  cluster: Cluster = SITE_CLUSTER,
  words: { closed: FlagWords; cannotTell: FlagWords } = { closed: CLOSED_DAY_FLAG, cannotTell: CANNOT_TELL_FLAG },
): { line: string; tip: string } | null {
  if (!words.closed.confirmed && !words.cannotTell.confirmed) return null;
  const flag = closedDeadlineOf(c, cluster);
  if (flag === null) return null;
  const chosen = flag.closed.why === "cannotTell" ? words.cannotTell : words.closed;
  return chosen.confirmed ? { line: chosen.en, tip: chosen.tip } : null;
}

export function ClosedDayNote({ campaign }: { campaign: Flagged }) {
  const notice = closedDayNotice(campaign);
  if (!notice) return null;
  return (
    <div role="note" className="cp-creator mt-3" data-testid="closed-day">
      <TriangleAlert className="size-4" aria-hidden="true" />
      <p>
        <b>{notice.line}</b> <InfoTip label={FLAG_TIP_LABEL}>{notice.tip}</InfoTip>
      </p>
    </div>
  );
}
