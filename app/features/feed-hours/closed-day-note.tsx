/**
 * Purpose: the campaign page's flag on a gold or stock price campaign whose deadline falls when its price is not
 *          updated (QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1c: "the site flags any campaign on such a day that it
 *          did not open"), drawn under the creator notice in the page's header. Its sentence is a proposal: nothing is
 *          drawn until the founders confirm it (./copy.ts, `confirmed: false`).
 * Version: 0.1.0
 * Sprint:  45 (lane qw)
 */
import { TriangleAlert } from "lucide-react";
import type { Campaign, Cluster } from "@brot/sdk/read";

import { SITE_CLUSTER } from "@/lib/config";

import { closedDeadlineOf } from "./closed-days";
import { CLOSED_DAY_FLAG } from "./copy";

/** The flag's sentence for `c`, or `null`: no closed deadline, or a sentence the founders have not confirmed. */
export function closedDayNotice(
  c: Pick<Campaign, "kind" | "feedId" | "deadlineAt">,
  cluster: Cluster = SITE_CLUSTER,
  words: { en: string; confirmed: boolean } = CLOSED_DAY_FLAG,
): string | null {
  if (!words.confirmed || closedDeadlineOf(c, cluster) === null) return null;
  return words.en;
}

export function ClosedDayNote({ campaign }: { campaign: Pick<Campaign, "kind" | "feedId" | "deadlineAt"> }) {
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
