/**
 * Purpose: what the campaign page names a campaign by: the sentence's input from what the page read, and the pool of a
 *          graduation or pool-average campaign, whose token names it (curve-names.tsx). Split from campaign-page.tsx on
 *          2026-11-17, unchanged, so that file stays under 200 lines with Share.
 * Version: 0.1.0
 * Sprint:  11 (site: campaign page and entry); 43; the campaign page's Share (2026-11-17)
 */
import { bytesToHex, Direction, ReaderKind } from "@/lib/brot";
import { TOKEN_KINDS } from "@/features/campaigns/curve-names";
import type { PoolUnit } from "@/features/campaigns/pool-unit";
import type { SentenceInput } from "@/features/campaigns/sentence";
import type { PageData } from "./load";
import type { PageState } from "./use-campaign-page";

export const sentenceInput = (
  data: PageData,
  accountName: string | null,
  poolUnit: PoolUnit | null,
): SentenceInput => ({
  kind: ReaderKind[data.campaign.kind],
  direction: Direction[data.campaign.direction],
  feedIdHex: bytesToHex(data.campaign.feedId),
  target: data.campaign.target.toString(),
  priceExponent: data.campaign.priceExponent,
  metricAccount: data.campaign.metricAccount,
  epoch: data.campaign.epoch.toString(),
  accountName,
  deadlineAt: data.campaign.deadlineAt,
  poolUnit,
});

/** A graduation or pool-average campaign's pool, whose token names it (curve-names.tsx); `null` for the other kinds. */
export const curvePoolOf = (state: PageState): string | null =>
  state.status === "ready" && TOKEN_KINDS.includes(ReaderKind[state.data.campaign.kind])
    ? state.data.campaign.metricAccount
    : null;
