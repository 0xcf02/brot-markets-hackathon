/**
 * Purpose: closed campaigns as cards (2026-11-12). A campaign leaves the read API's list once it is paid and the program
 *          closes its account; the indexer's closed-campaigns route still holds it. `closedToCampaign` writes one as the
 *          live list's own `Campaign` (so the card model, its title, its state line and its chip are the live ones, not a
 *          second copy), `closedCards` makes the cards: dropping a closed campaign the live list still shows (the two
 *          reads are a moment apart), keeping its opening (a closed address can carry a new campaign, so a card is one
 *          opening) and giving each a "Saved" key that never mixes two openings of an address. `withoutUnlisted` drops
 *          the closed campaigns the team unlisted, for good (2026-11-13).
 * Version: 0.2.2 (2026-11-14: its `closedAt`, for "Answered recently"; 0.2.1, its settle mode, so a refund is "Refunded")
 * Sprint:  10 (site: campaign list); the closed campaigns' history
 */
import type { ClosedCampaign } from "@brot/sdk/schemas";

import type { Campaign } from "@/lib/api-client";
import { cardKey } from "./card-key";
import { toCard, type Card } from "./model";

const DIRECTIONS = ["Above", "Below"] as const;

/** The closed campaign as the read API serves a live one; its status is Settled (a campaign closes only after that). */
export function closedToCampaign(i: ClosedCampaign): Campaign {
  return {
    ...{ address: i.campaign, id: i.id, state: i.state, kind: i.kind, status: "Settled", outcome: i.outcome },
    ...{ creator: i.creator, creator_is_team: i.creator_is_team, pool_yes: i.pool_yes, pool_no: i.pool_no },
    ...{ prize_lamports: i.prize_lamports, sponsors: { prize_lamports: i.sponsor_prize_lamports } },
    ...{ entries_close_at: i.entries_close_at, deadline_at: i.deadline_at, review_ends_at: i.review_ends_at },
    ...{ resolved_at: null, target: i.target, metric_account: i.metric_account, feed_id: i.feed_id },
    direction: DIRECTIONS.find((d) => d === i.direction) ?? "unknown",
    ...{ price_exponent: i.price_exponent, opens_at: i.opens_at, entries_count: i.entries_count },
    ...{ fee_bps: i.fee_bps, one_sided_fee_bps: i.one_sided_fee_bps, creator_share_bps: i.creator_share_bps },
    currency: i.currency,
    settle_mode: i.settle_mode ?? null,
    cake: i.cake ?? null, // Sprint 49: a closed kind 19 campaign's names
  };
}

/** One closed campaign's card, with its opening and when its account closed. */
export const closedCard = (i: ClosedCampaign, nowUnix: bigint): Card => ({
  ...toCard(closedToCampaign(i), nowUnix),
  opening: i.opening,
  ...(i.closed_at === null ? {} : { closedAt: BigInt(i.closed_at) }),
});

/**
 * A closed campaign the team unlisted is never listed (founder, 2026-11-13): not by default and not with the "show
 * unlisted" switch, which reaches only the live ones. The team's unlisting binds an id to one opening time, as `cardKey`.
 */
export function withoutUnlisted(cards: readonly Card[], unlisted: readonly { id: string; opensAt: string }[]): Card[] {
  const hidden = new Set(unlisted.map((u) => `${u.id}@${u.opensAt}`));
  return cards.filter((c) => !hidden.has(cardKey(c)));
}

/**
 * The closed cards, newest close first as the route gave them. A closed campaign whose address and opening time a live
 * card has is that card (the read API had not yet dropped it): not listed twice. The bare address is the "Saved" key
 * of the latest campaign at an address (live or closed, by opening time); an earlier one is `address#opening`.
 */
export function closedCards(items: readonly ClosedCampaign[], nowUnix: bigint, live: readonly Card[]): Card[] {
  const shown = new Set(live.map((c) => `${c.address}@${c.opensAt ?? ""}`));
  const fresh = items.filter((i) => !shown.has(`${i.campaign}@${i.opens_at}`));
  const latest = new Map<string, bigint>();
  const note = (address: string, opensAt: bigint) => {
    if ((latest.get(address) ?? -1n) < opensAt) latest.set(address, opensAt);
  };
  for (const c of live) note(c.address, c.opensAt ?? 0n);
  for (const i of fresh) note(i.campaign, BigInt(i.opens_at));
  return fresh.map((i) => {
    const card = closedCard(i, nowUnix);
    return latest.get(i.campaign) === BigInt(i.opens_at) ? card : { ...card, saveKey: `${i.campaign}#${i.opening}` };
  });
}
