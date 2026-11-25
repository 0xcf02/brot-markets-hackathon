/**
 * Purpose: a closed campaign's question, as its page words it, from the read API's closed item (no account is left to
 *          read, and a graduation curve is named by its address: no name is read here). Shared by the site-wide win
 *          notification (win-watch.tsx) and the link preview drawn on the server (card route, win-meta.ts). Pure.
 * Version: 0.1.0 (moved out of win-watch.tsx, 2026-11-16, so the server can use it)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import type { ClosedCampaign } from "@brot/sdk/schemas";

import { itemCakeOf } from "@/features/cake/naming";
import { questionOf } from "@/features/campaigns/sentence";

export const closedQuestionOf = (item: ClosedCampaign): string =>
  questionOf({
    ...{ kind: item.kind, direction: item.direction, feedIdHex: item.feed_id, target: item.target },
    ...{ priceExponent: item.price_exponent, metricAccount: item.metric_account },
    // Sprint 49: a closed kind 19 campaign asks its own question, from the item's `cake`.
    accountName: itemCakeOf(item)?.sentence ?? null,
    deadlineAt: BigInt(item.deadline_at),
    poolUnit: null,
  });
