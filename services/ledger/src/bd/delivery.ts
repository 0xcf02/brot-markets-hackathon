/**
 * Purpose: whether a linked creator delivered in a month (V5-PROGRAM-SPEC 1.0 §9.4; D19; Sprint 32): it opened a new
 *          campaign in it, or one of its long campaigns (opened before the month's window) had, in it, at least US$2,000
 *          of entries and at least 20 new wallets [FD; the founders' "and": the entries need not all be the new
 *          wallets']. Read so that a later fact never reverses a decided month, since a month decides whether a link
 *          lives on and a later campaign's commission rests on that [PROP]: any opening counts, even one cancelled later
 *          (a cancel costs Brot's opening fee or burns a credit); a join counts by its block time whatever its later
 *          lateness; a wallet is new when it never joined the creator's campaigns before the month. The long-campaign
 *          test counts the joins the volume counts (no seeder, voucher, creator, house or team key, nor the BD's wallets
 *          from their time), each at its `usd_micros` or the price ledger's frozen price; a month that only an unpriced
 *          join could make a delivery, or with a join or opening whose block time is unknown, is held with the reason,
 *          never guessed. Only openings by the creator outside the team count (P-3). Pure but for freezing values.
 * Version: 0.1.0 (the review: the BD's wallets from their time, frozen values)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import type { ValuationParams } from "../prices/valuation";
import type { Store } from "../store";
import type { Campaign } from "../statements/campaigns";
import { leftOut, valueOf, type Excluded, type Join } from "../statements/joins";
import { monthEnd, monthStart } from "../statements/time";
import { DELIVERY_MIN_NEW_WALLETS, DELIVERY_MIN_USD_MICROS } from "./rules";

export type Delivery = { state: "delivered" | "missed" } | { state: "held"; reason: string };

/** A creator's own campaigns (outside the team) and their joins, with each wallet's first join on any of them. */
export type CreatorView = {
  campaigns: Campaign[];
  joins: Map<string, Join[]>;
  /** null when a join on the creator's campaigns has no block time: no wallet's first join can be told. */
  firstSeen: Map<string, number> | null;
};

const keyOf = (c: Campaign) => `${c.address}:${c.opening}`;

export function creatorView(creator: string, all: readonly Campaign[], joins: Map<string, Join[]>): CreatorView {
  const campaigns = all.filter((c) => c.creator === creator && !c.team && c.origin !== "House");
  const own = new Map(campaigns.map((c) => [keyOf(c), joins.get(keyOf(c)) ?? []]));
  let firstSeen: Map<string, number> | null = new Map();
  for (const list of own.values())
    for (const j of list) {
      if (j.blockTime === null) firstSeen = null;
      else if (firstSeen !== null && j.blockTime < (firstSeen.get(j.baker) ?? Infinity))
        firstSeen.set(j.baker, j.blockTime);
    }
  return { campaigns, joins: own, firstSeen };
}

/** The long-campaign test of one campaign in `[from, to)`: delivered, missed, or held. */
function longTest(
  view: CreatorView,
  c: Campaign,
  window: { month: string; from: number; to: number },
  excluded: Excluded,
  prices: Store,
  params: ValuationParams,
): Delivery {
  let [priced, unpriced] = [0n, 0];
  const fresh = new Set<string>();
  for (const j of view.joins.get(keyOf(c)) ?? []) {
    if (j.voucher || j.seeder || j.creator || j.house || leftOut(excluded, j.baker, j.blockTime)) continue;
    if (j.blockTime === null) return { state: "held", reason: `a join of ${c.address} has no block time` };
    if (j.blockTime < window.from || j.blockTime >= window.to) continue;
    if (view.firstSeen!.get(j.baker)! >= monthStart(window.month)) fresh.add(j.baker);
    const v = valueOf(j, prices, params);
    if ("held" in v) unpriced += 1;
    else priced += v.usdMicros;
  }
  if (fresh.size < DELIVERY_MIN_NEW_WALLETS) return { state: "missed" };
  if (priced >= DELIVERY_MIN_USD_MICROS) return { state: "delivered" };
  return unpriced > 0
    ? { state: "held", reason: `${unpriced} unpriced join(s) on ${c.address} could make ${window.month} a delivery` }
    : { state: "missed" };
}

/** Whether the creator delivered in `month`, counting from `since` (a link's start inside its first month). */
export function deliveryOf(
  view: CreatorView,
  month: string,
  since: number,
  excluded: Excluded,
  prices: Store,
  params: ValuationParams,
): Delivery {
  const window = { month, from: Math.max(since, monthStart(month)), to: monthEnd(month) };
  if (view.campaigns.some((c) => c.openedAt === null))
    return { state: "held", reason: "an opening of the creator has no block time" };
  if (view.campaigns.some((c) => c.openedAt! >= window.from && c.openedAt! < window.to)) return { state: "delivered" };
  if (view.firstSeen === null) return { state: "held", reason: "a join on the creator's campaigns has no block time" };
  let held: Delivery | null = null;
  for (const c of view.campaigns.filter((c) => c.openedAt! < window.from)) {
    const d = longTest(view, c, window, excluded, prices, params);
    if (d.state === "delivered") return d;
    if (d.state === "held") held ??= d;
  }
  return held ?? { state: "missed" };
}
