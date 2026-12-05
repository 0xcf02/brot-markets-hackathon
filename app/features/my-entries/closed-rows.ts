/**
 * Purpose: a closed campaign's row in "My entries" and "My campaigns" named again (2026-11-14). Once every payout went
 *          out the program closes the campaign's account, and a row whose wallet did not open it had nothing left to
 *          name it by but its address ("Campaign GX3M…7zC7"): the founder's BONK/USD win looked missing from the page.
 *          The indexer's closed-campaigns route (through the read API, lib/closed-api.ts) still holds it, so the row
 *          takes from there its sentence, its id (the link to its page), its currency, and how it ended: its state
 *          chip as the cards show it, its answer and its pot. Which opening a row means, when an address carried more
 *          than one campaign: the first that closed at or after the wallet's last event there, else the latest.
 *          Closed campaigns never change, so a tab reads each address once, again only when the wallet has an event
 *          there newer than every opening read.
 * Version: 0.2.0 (Sprint 49: a closed kind 19 row's question and answers from the item's `cake`, and its `house_demo`; 0.1.0)
 * Sprint:  12 (site: my entries and campaign states), outside the roadmap, 2026-11-14
 */
import type { DecodedEvent } from "@brot/sdk/read";
import type { ClosedCampaign } from "@brot/sdk/schemas";

import { itemCakeOf } from "@/features/cake/naming";
import { closedToCampaign } from "@/features/campaigns/closed";
import { sentenceOf, type SentenceInput } from "@/features/campaigns/sentence";
import { chipOf } from "@/features/campaigns/state-line";
import { moneyOfApi } from "@/features/usdc/money";
import { isHouseDemo } from "@/features/victory/house-demo";
import { listClosedCampaigns } from "@/lib/closed-api";
import type { Row } from "./model";

/** How a closed campaign ended, as the indexer holds it. */
export type Ended = {
  chip: "paid" | "refunded" | "void";
  outcome: "Yes" | "No" | "Void";
  /** Both sides' entries and the prize, as the campaign card counts its pot. */
  pot: bigint;
  /** When `close_campaign` landed (seconds), when the node said. */
  closedAt: bigint | null;
};

/** The opening `lastSlot` (the wallet's last event at the address) falls in; the latest when none is known. */
export function pickOpening(items: readonly ClosedCampaign[], lastSlot: bigint | null): ClosedCampaign | null {
  if (lastSlot !== null) {
    const after = items.filter((i) => BigInt(i.closed_slot) >= lastSlot);
    const first = after.sort((a, b) => (BigInt(a.closed_slot) < BigInt(b.closed_slot) ? -1 : 1))[0];
    if (first) return first;
  }
  return items[0] ?? null;
}

/** The sentence's fields of a closed campaign, as a live row writes them from its account. */
export const sentenceOfClosed = (i: ClosedCampaign): SentenceInput => ({
  kind: i.kind,
  direction: i.direction,
  feedIdHex: i.feed_id,
  target: i.target,
  priceExponent: i.price_exponent,
  metricAccount: i.metric_account,
  deadlineAt: BigInt(i.deadline_at),
  // Sprint 49: a closed kind 19 campaign asks its own question, from the item's `cake` (else "A two-answer question").
  ...(itemCakeOf(i)?.sentence ? { accountName: itemCakeOf(i)?.sentence ?? undefined } : {}),
});

/** `row` with what the indexer holds of its closed campaign; a row whose account is still there is left as it is. */
export function withClosed(row: Row, item: ClosedCampaign | null): Row {
  if (row.state !== "closedAccount" || !item) return row;
  const chip = chipOf(closedToCampaign(item));
  const sentence = sentenceOfClosed(item);
  return {
    ...row,
    id: item.id,
    title: sentenceOf(sentence),
    sentence,
    money: moneyOfApi(item.currency),
    ...(itemCakeOf(item)?.names ? { answers: itemCakeOf(item)?.names ?? undefined } : {}),
    ...(item.house_demo === undefined ? {} : { houseDemo: item.house_demo }),
    houseKind: isHouseDemo(item),
    ended: {
      chip: chip === "refunded" || chip === "void" ? chip : "paid",
      outcome: item.outcome,
      pot: BigInt(item.pool_yes) + BigInt(item.pool_no) + BigInt(item.prize_lamports),
      closedAt: item.closed_at === null ? null : BigInt(item.closed_at),
    },
  };
}

/** The wallet's latest event in each campaign: its slot (which opening it falls in) and its block time. */
export function lastByCampaign(events: readonly DecodedEvent[]): Map<string, { slot: bigint; at: bigint | null }> {
  const last = new Map<string, { slot: bigint; at: bigint | null }>();
  for (const e of events) {
    const campaign = (e.data as { campaign?: string }).campaign;
    const was = campaign ? last.get(campaign) : undefined;
    if (campaign && (!was || e.slot >= was.slot))
      last.set(campaign, { slot: e.slot, at: e.blockTime ?? was?.at ?? null });
  }
  return last;
}

/** Each address's closed campaigns read in this tab. */
const READ = new Map<string, ClosedCampaign[]>();
const AT_ONCE = 4;

const fresh = (items: readonly ClosedCampaign[], lastSlot: bigint | null) =>
  lastSlot === null || items.some((i) => BigInt(i.closed_slot) >= lastSlot);

/** The addresses to look up: each campaign read whose account is gone, with the wallet's last event slot there. */
export function closedWanted(
  reads: readonly { address: string; campaign: unknown }[],
  events: readonly DecodedEvent[],
): Map<string, bigint | null> {
  const last = lastByCampaign(events);
  return new Map(reads.filter((r) => r.campaign === null).map((r) => [r.address, last.get(r.address)?.slot ?? null]));
}

/**
 * The closed campaigns at each address in `wanted` (address → the wallet's last event slot there), from this tab's
 * reads or, unless `cachedOnly` (the page's fast first step), the read API. An address whose read fails is left out,
 * and its row keeps its address for a name.
 */
export async function closedAt(
  wanted: ReadonlyMap<string, bigint | null>,
  cachedOnly = false,
): Promise<Map<string, ClosedCampaign[]>> {
  const out = new Map<string, ClosedCampaign[]>();
  const toRead: string[] = [];
  for (const [address, slot] of wanted) {
    const known = READ.get(address);
    if (known && fresh(known, slot)) out.set(address, known);
    else if (!cachedOnly) toRead.push(address);
  }
  for (let i = 0; i < toRead.length; i += AT_ONCE) {
    const slice = toRead.slice(i, i + AT_ONCE);
    const got = await Promise.all(
      slice.map((campaign) =>
        listClosedCampaigns({ campaign, limit: 100 }).then(
          (r) => r.items,
          () => null,
        ),
      ),
    );
    got.forEach((items, j) => {
      if (!items) return;
      READ.set(slice[j], items);
      out.set(slice[j], items);
    });
  }
  return out;
}
