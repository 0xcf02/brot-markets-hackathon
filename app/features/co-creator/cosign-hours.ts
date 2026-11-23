/**
 * Purpose: the co-creator's page on a gold or stock price opening (QUESTION-FORMATS-SPEC 1.0.2 section 7.10, P-1c;
 *          Sprint 45's fix round, red team I-1): the site's hours and calendar (open-campaign/hours-check.ts) applied to
 *          the reviewed opening at the chain's clock the SDK's review read, on the site's cluster, so a proposal opened
 *          or due on a US exchange holiday, after an early close or outside Brot's hours is not signed. The SDK's review
 *          checks the program's window itself (`reviewCoSign`'s `timely`); the calendar is the site's alone.
 * Version: 0.1.0
 * Sprint:  45 (lane qw's fix round; the co-creator opening stays switched off)
 */
import { bytesToHex, type Cluster } from "@brot/sdk/read";
import type { CoSignReview } from "@brot/sdk/tx";

import { SITE_CLUSTER } from "@/lib/config";

import { hoursAt } from "../open-campaign/hours-check";

/** The first hours refusal of the reviewed opening, in the site's words, or `null` (none, or nothing read yet). */
export function coSignHours(review: CoSignReview | null, cluster: Cluster = SITE_CLUSTER): string | null {
  const opening = review?.opening;
  if (!opening?.feedId || review?.chainNow === null || review?.chainNow === undefined) return null;
  const issues = hoursAt({
    cluster,
    kind: opening.kind,
    feedHex: bytesToHex(opening.feedId),
    now: review.chainNow,
    deadlineAt: opening.deadlineAt,
  });
  return issues[0]?.text ?? null;
}
