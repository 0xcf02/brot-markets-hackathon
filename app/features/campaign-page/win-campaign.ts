/**
 * Purpose: the campaign page's win, as the Victory Screen takes it: the account's figures, the kind 19 answers' names, and
 *          whether it is a house demonstration (a kind 19 Cake's flag, or a house opening of kinds 9 to 18: no share link).
 *          Pure, so a test reads it. Split out of payout-panel.tsx in Sprint 54's fix round (red team M1).
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import type { Campaign } from "@brot/sdk/read";

import { answersFor, cakeFlags, cakeOf } from "@/features/cake/view";
import { isHouseDemo } from "@/features/victory/house-demo";
import { winCampaignOf } from "@/features/victory/present";

export function pageWinCampaign(campaign: Campaign, metric: Parameters<typeof cakeOf>[1]) {
  const cake = cakeOf(campaign, metric);
  return {
    ...winCampaignOf(campaign),
    demo: cakeFlags(cake).demo || isHouseDemo(campaign),
    answers: answersFor(campaign, cake),
  };
}
