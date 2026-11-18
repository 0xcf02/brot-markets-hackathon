/**
 * Purpose: the words of "Report this campaign" (C-10; Sprint 13; D-m vocabulary; English per L-01): where a report
 *          goes, what the team can do about it (unlist the campaign from the home page; it stays on-chain with its
 *          link, and its entries, result and payouts do not change, proposal §2.7), and the line a campaign the team
 *          unlisted shows. No line says it "pays": Brot's service pays by itself, at no set time. Where a report leads:
 *          the same place as a wrong result (L-13), one constant, REPORT. Since 2026-11-17 (Ronaldo, CTO) that is
 *          #report-campaign on Brot's Discord, through one permanent invite; it replaces the founder's answer 5a
 *          ([Q], Sprint 13, 2026-10-10), a direct message to the X account. The channel is public, so its pinned guide
 *          asks for no personal details and offers a private thread with the team.
 * Version: 0.3.0 (2026-11-17: #report-campaign on Discord; 0.2.0, the Sprint 13 copy and legal reviews: no line
 *          promises a payout)
 * Sprint:  13 (site: ranking, notices and copy)
 */
import { REPORT } from "../campaign-page/copy-states";

export const REPORT_CAMPAIGN = {
  /** The same channel as L-13: #report-campaign's invite (2026-11-17). A plain link, never a Discord script. */
  url: REPORT.url,
  link: "Report this campaign",
  where: (id: string) =>
    `in ${REPORT.link} on our Discord: paste this page's link (campaign ${id}) and say what's wrong. New there? Verify first; the pinned guide shows how.`,
  remedy:
    "If a campaign is misleading or abusive, the team can unlist it from the home page. It stays on-chain with its link, and its entries, result and payouts do not change.",
  unlisted: "The team unlisted this campaign from the home page. Its entries, result and payouts do not change.",
  reason: (text: string) => `Reason: ${text}`,
} as const;
