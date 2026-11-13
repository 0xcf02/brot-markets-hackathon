/**
 * Purpose: what names one card (2026-11-12). A campaign's id, and so its address, can carry a new campaign after it
 *          closes, so a closed campaign shown beside a live one is told apart by its opening time: `cardKey` (React's
 *          key and the unlisted list's, `id@opensAt`), `saveKey` (what the "Saved" list keeps: the bare address, so a
 *          saved campaign stays saved after it closes, and `address#opening` for an earlier campaign of a reused
 *          address) and `cardHref` (a closed card links its own opening, `?opening=`, never just the id).
 * Version: 0.1.0
 * Sprint:  10 (site: campaign list); the closed campaigns' history
 */
import type { Card } from "./model";

export const cardKey = (card: Pick<Card, "id" | "opensAt">): string => `${card.id}@${card.opensAt ?? ""}`;

/** The key the "Saved" list uses for this card. */
export const saveKeyOf = (card: Pick<Card, "address" | "saveKey">): string => card.saveKey ?? card.address;

/** A card's page: a closed one names its opening, since the id may have been used again. */
export const cardHref = (card: Pick<Card, "id" | "opening">, side?: "yes" | "no"): string => {
  const query = [card.opening === undefined ? null : `opening=${card.opening}`, side ? `side=${side}` : null]
    .filter(Boolean)
    .join("&");
  return `/c/${card.id}${query ? `?${query}` : ""}`;
};
