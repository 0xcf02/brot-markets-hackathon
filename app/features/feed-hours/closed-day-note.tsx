/**
 * Purpose: the campaign page's flag on a gold or stock price campaign whose deadline is known to fall when its price is
 *          not updated, or that the site's list cannot tell (QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1c: "the site
 *          flags any campaign on such a day that it did not open"), drawn under the creator notice in the page's
 *          header, on every cluster, and only while the outcome is not recorded. A sentence is drawn only once confirmed
 *          (./copy-flag.ts, `confirmed`): both are since the founder's answer of 2026-11-24.
 * Version: 0.2.1 (Sprint 46: drawn, both sentences confirmed; 0.2.0, Sprint 45's fix round: known-closed time only)
 * Sprint:  45 (lane qw); 46
 */
import { TriangleAlert } from "lucide-react";
import type { Campaign, Cluster } from "@brot/sdk/read";

import { SITE_CLUSTER } from "@/lib/config";

import { closedDeadlineOf } from "./closed-days";
import { CANNOT_TELL_FLAG, CLOSED_DAY_FLAG, type FlagWords } from "./copy-flag";

type Flagged = Pick<Campaign, "kind" | "feedId" | "deadlineAt" | "outcome">;

/** The flag's sentence for `c`, or `null`: nothing to flag, or a sentence the founders have not confirmed. */
export function closedDayNotice(
  c: Flagged,
  cluster: Cluster = SITE_CLUSTER,
  words: { closed: FlagWords; cannotTell: FlagWords } = { closed: CLOSED_DAY_FLAG, cannotTell: CANNOT_TELL_FLAG },
): string | null {
  if (!words.closed.confirmed && !words.cannotTell.confirmed) return null;
  const flag = closedDeadlineOf(c, cluster);
  if (flag === null) return null;
  const chosen = flag.closed.why === "cannotTell" ? words.cannotTell : words.closed;
  return chosen.confirmed ? chosen.en : null;
}

export function ClosedDayNote({ campaign }: { campaign: Flagged }) {
  const sentence = closedDayNotice(campaign);
  if (!sentence) return null;
  return (
    <div role="note" className="cp-creator mt-3" data-testid="closed-day">
      <TriangleAlert className="size-4" aria-hidden="true" />
      <p>
        <b>{sentence}</b>
      </p>
    </div>
  );
}
