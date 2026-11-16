/**
 * Purpose: which campaigns the two boxes beside the home page's carousel list (home-side.tsx). "Closing soon": the
 *          four listed campaigns whose entries close first. "Answered recently": the four latest answers whose review
 *          ended at most 72 hours ago (or is still running), live or closed: since 2026-11-14 (Ronaldo: "depois de
 *          resolvida campanha deixar ali por umas 24h pelo menos") the closed campaigns count too, since the keeper
 *          pays and closes a campaign as soon as its review ends, which used to take it off the box at once.
 * Version: 0.1.0
 * Sprint:  10 (campaign list), in the UI overhaul; outside the roadmap, 2026-11-14
 */
import type { Card } from "@/features/campaigns/model";
import type { CardChip } from "@/features/campaigns/state-line";

const DAY = 86_400n;
/** How long an answer stays in the box after its review ends. */
export const ANSWERED_WINDOW = 3n * DAY;
const ANSWERED: readonly CardChip[] = ["in_review", "contested", "final", "paid", "refunded", "void"];
const BOX = 4;

const positive = (t: bigint | null | undefined): bigint | null => (t !== null && t !== undefined && t > 0n ? t : null);

/**
 * When a campaign's answer counts from: its review's end, which live and closed campaigns both carry and which never
 * comes before the answer; else its resolution; else, for a closed campaign the house cancelled (no review), its close.
 */
export const answeredAt = (c: Card): bigint | null =>
  positive(c.reviewEndsAt) ?? positive(c.resolvedAt) ?? positive(c.closedAt);

export function closingSoon(cards: readonly Card[], now: bigint): Card[] {
  return cards
    .filter((c) => c.chip === "open" && c.listed && c.entriesCloseAt !== null && c.entriesCloseAt > now)
    .sort((a, b) => Number((a.entriesCloseAt ?? 0n) - (b.entriesCloseAt ?? 0n)))
    .slice(0, BOX);
}

export function answeredRecently(cards: readonly Card[], now: bigint): Card[] {
  const timed = cards.flatMap((c) => {
    const at = c.listed && ANSWERED.includes(c.chip) ? answeredAt(c) : null;
    return at !== null && now - at <= ANSWERED_WINDOW ? [{ c, at }] : [];
  });
  return timed
    .sort((a, b) => (a.at === b.at ? 0 : a.at < b.at ? 1 : -1))
    .slice(0, BOX)
    .map(({ c }) => c);
}
