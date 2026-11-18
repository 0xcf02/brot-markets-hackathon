/**
 * Purpose: what the campaign page's Share hands out (2026-11-17), pure so it is tested without a browser: the
 *          campaign's link, the text (its question and that link, nothing else: no amount, no payout, no date), the
 *          share sheet's data and X's composer link, and whether a page shows Share at all. The link is the page's own
 *          address without its query (no prefilled side or amount, no shared win): a live campaign by its id, a closed
 *          one with its opening (`?opening=`), since an id can carry a new campaign once the earlier one closes. X and
 *          Telegram read the picture from the link (the page's own preview, app/app/c/[id]/page.tsx). A campaign the
 *          team unlisted (content/unlisted.json, that id at that opening time) shows no Share: the team stopped
 *          promoting it (C-10).
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the campaign page's Share, 2026-11-17)
 */
import { xIntentUrl, type SheetData } from "@/lib/share";

/** The campaign's link: `origin` is the site's (scheme and host), `basePath` its path prefix ("" or "/dev0x"). */
export function campaignLink(origin: string, basePath: string, id: string, opening: number | null = null): string {
  if (!/^\d{1,20}$/.test(id)) throw new Error("a campaign id is a u64 in decimal");
  return `${origin}${basePath}/c/${id}${opening === null ? "" : `?opening=${opening}`}`;
}

/** The shared text: the question, then the link on its own line. */
export const shareText = (question: string, link: string): string => `${question.trim()}\n${link}`;

/** X's composer with the text and the link. */
export const xPostUrl = (question: string, link: string): string => xIntentUrl(shareText(question, link));

/** The share sheet's data: an app that takes text and a link gets the question and the link, once each. */
export const sheetDataOf = (question: string, link: string): SheetData => ({
  title: question.trim(),
  text: question.trim(),
  url: link,
});

/** Whether a page shows Share: not when the team unlisted this campaign (its id at this opening time). */
export const shareable = (unlisted: { id: string; opensAt: string } | null, id: string, opensAt: string): boolean =>
  !(unlisted && unlisted.id === id && unlisted.opensAt === opensAt);
