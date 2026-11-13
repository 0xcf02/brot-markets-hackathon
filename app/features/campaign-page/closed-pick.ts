/**
 * Purpose: which closed campaign a link means (2026-11-12), pure so the server's route and the browser's hook share it:
 *          `openingParam` reads the link's `?opening=` (a whole number from 1, else none), `pickClosed` takes the
 *          opening it names from an address's closed campaigns, or the one closed last when it names none, and
 *          `settleClosed` does that without the opening the team unlisted (2026-11-13).
 * Version: 0.2.0
 * Sprint:  11 (site: campaign page and entry); the closed campaigns' history
 */
import type { ClosedCampaign } from "@brot/sdk/schemas";

/** The `?opening=` of a link: a whole number from 1 to 999,999, or `null`. */
export function openingParam(text: string | string[] | undefined): number | null {
  const one = Array.isArray(text) ? text[0] : text;
  return one !== undefined && /^[1-9]\d{0,5}$/.test(one) ? Number(one) : null;
}

/** The opening the link names, or the one closed last (the list is newest close first); `null` when there is none. */
export function pickClosed(all: readonly ClosedCampaign[], opening: number | null): ClosedCampaign | null {
  return opening === null ? (all[0] ?? null) : (all.find((i) => i.opening === opening) ?? null);
}

export type Settled =
  | { status: "found"; item: ClosedCampaign; all: readonly ClosedCampaign[] }
  | { status: "none" }
  /** A closed campaign is there, and the team unlisted it: the page says nothing about it. */
  | { status: "hidden" };

/**
 * What the page shows of an address's closed campaigns. The team's unlisting binds an id to one opening time
 * (`hiddenOpensAt`); a closed campaign it names is never shown (founder, 2026-11-13): not as the page, not in the list
 * of the address's other openings. Hidden is told from none so the page does not say that a campaign closed.
 */
export function settleClosed(
  items: readonly ClosedCampaign[],
  opening: number | null,
  hiddenOpensAt: string | null,
): Settled {
  const shown = hiddenOpensAt === null ? items : items.filter((i) => i.opens_at !== hiddenOpensAt);
  const item = pickClosed(shown, opening);
  if (item) return { status: "found", item, all: shown };
  return pickClosed(items, opening) ? { status: "hidden" } : { status: "none" };
}
