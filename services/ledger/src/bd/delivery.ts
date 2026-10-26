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
 *          join could make a delivery is held with the reason, never guessed. An opening or a join without a block time
 *          is placed by the known times around it (facts.ts's `timeBounds`): after the month it does not touch it,
 *          before it it counts as before, and only one that may fall in the month holds it (the second review: a later
 *          event without a time used to hold every month of the link, a decided one too). Only openings by the creator
 *          outside the team count (P-3). Pure but for freezing values.
 * Version: 0.2.0 (the second review: events without a block time placed by their bounds)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import type { ValuationParams } from "../prices/valuation";
import type { Store } from "../store";
import type { Campaign } from "../statements/campaigns";
import type { Untimed } from "../statements/facts";
import { leftOut, valueOf, type Excluded, type Join } from "../statements/joins";
import { monthEnd, monthStart } from "../statements/time";
import { DELIVERY_MIN_NEW_WALLETS, DELIVERY_MIN_USD_MICROS } from "./rules";

export type Delivery = { state: "delivered" | "missed" } | { state: "held"; reason: string };

/** A creator's own campaigns (outside the team) and their joins, with each wallet's first join on any of them. */
export type CreatorView = {
  campaigns: Campaign[];
  joins: Map<string, Join[]>;
  /** Each wallet's first join: its block time, or for a join without one the latest it can be (its bounds' ceiling). */
  firstSeen: Map<string, number>;
  /** The joins without a block time, by their bounds. */
  untimed: Untimed[];
};

type Window = { month: string; from: number; to: number };
const keyOf = (c: Campaign) => `${c.address}:${c.opening}`;
/** Where an event without a block time lies against `[from, to)`: after it, before it, or unknown. */
const placeOf = (u: Untimed | null, w: Window) =>
  u !== null && u.floor !== null && u.floor >= w.to
    ? "after"
    : u !== null && u.ceil !== null && u.ceil < w.from
      ? "before"
      : "unknown";

export function creatorView(creator: string, all: readonly Campaign[], joins: Map<string, Join[]>): CreatorView {
  const campaigns = all.filter((c) => c.creator === creator && !c.team && c.origin !== "House");
  const own = new Map(campaigns.map((c) => [keyOf(c), joins.get(keyOf(c)) ?? []]));
  const firstSeen = new Map<string, number>();
  const untimed: Untimed[] = [];
  for (const list of own.values())
    for (const j of list) {
      const at = j.blockTime ?? j.within?.ceil ?? null;
      if (j.blockTime === null) untimed.push(j.within ?? { floor: null, ceil: null });
      if (at !== null && at < (firstSeen.get(j.baker) ?? Infinity)) firstSeen.set(j.baker, at);
    }
  return { campaigns, joins: own, firstSeen, untimed };
}

/** The long-campaign test of one campaign in the window: delivered, missed, or held. */
function longTest(view: CreatorView, c: Campaign, w: Window, excluded: Excluded, prices: Store, p: ValuationParams) {
  let [priced, unpriced] = [0n, 0];
  const fresh = new Set<string>();
  for (const j of view.joins.get(keyOf(c)) ?? []) {
    if (j.voucher || j.seeder || j.creator || j.house || leftOut(excluded, j.baker, j.blockTime)) continue;
    if (j.blockTime === null) {
      if (placeOf(j.within, w) !== "unknown") continue;
      return { state: "held", reason: `a join of ${c.address} has no block time and may fall in ${w.month}` } as const;
    }
    if (j.blockTime < w.from || j.blockTime >= w.to) continue;
    if ((view.firstSeen.get(j.baker) ?? j.blockTime) >= monthStart(w.month)) fresh.add(j.baker);
    const v = valueOf(j, prices, p);
    if ("held" in v) unpriced += 1;
    else priced += v.usdMicros;
  }
  if (fresh.size < DELIVERY_MIN_NEW_WALLETS) return { state: "missed" } as const;
  if (priced >= DELIVERY_MIN_USD_MICROS) return { state: "delivered" } as const;
  return unpriced > 0
    ? ({
        state: "held",
        reason: `${unpriced} unpriced join(s) on ${c.address} could make ${w.month} a delivery`,
      } as const)
    : ({ state: "missed" } as const);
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
  const w: Window = { month, from: Math.max(since, monthStart(month)), to: monthEnd(month) };
  if (view.campaigns.some((c) => c.openedAt !== null && c.openedAt >= w.from && c.openedAt < w.to))
    return { state: "delivered" };
  const longs: Campaign[] = [];
  for (const c of view.campaigns) {
    const place = c.openedAt === null ? placeOf(c.openedWithin, w) : c.openedAt < w.from ? "before" : "after";
    if (place === "unknown") return { state: "held", reason: `an opening of the creator has no block time` };
    if (place === "before") longs.push(c);
  }
  if (view.untimed.some((u) => placeOf(u, w) === "unknown"))
    return { state: "held", reason: "a join on the creator's campaigns has no block time and may fall in the month" };
  let held: Delivery | null = null;
  for (const c of longs) {
    const d = longTest(view, c, w, excluded, prices, params);
    if (d.state === "delivered") return d;
    if (d.state === "held") held ??= d;
  }
  return held ?? { state: "missed" };
}
