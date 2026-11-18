/**
 * Purpose: the words of the campaign page's Share (2026-11-17): the button, its menu (Post on X, Copy link, and the
 *          device's share sheet on a touch screen) and what a copy or a sheet that did not open says. The shared text
 *          itself is the campaign's question and its link only (share-text.ts), with no amount, payout or date.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the campaign page's Share, 2026-11-17)
 */
export const CAMPAIGN_SHARE = {
  label: "Share this campaign",
  postX: "Post on X",
  copyLink: "Copy link",
  sheet: "Share to an app",
  copied: "Link copied",
  copyBlocked: "The browser did not allow the copy: copy the address from the address bar.",
  sheetFailed: "The share sheet did not open: use Copy link instead.",
} as const;
