/**
 * Purpose: whether a linked creator delivered in a month (V5-PROGRAM-SPEC 1.0 §9.4; D19; Sprint 32): it opened a new
 *          campaign in it, or one of its long campaigns (opened before the month's window) had, in it, at least
 *          US$2,000 of entries and at least 20 new wallets [FD; the founders' "and": the entries need not all be the
 *          new wallets']. Read so that a later fact never reverses a decided month, since a month decides whether a
 *          link lives on and a later campaign's commission rests on that [PROP]: any opening counts, even one cancelled
 *          later (a cancel costs Brot's opening fee or burns a credit); a join counts by its block time whatever its
 *          later lateness; a wallet is new when it never joined the creator's campaigns before the month. The
 *          long-campaign test counts the joins the volume counts (no seeder, voucher, creator, house or team key, nor
 *          the BD's wallets from their time), each at its `usd_micros` or the price ledger's frozen price; a month that
 *          only an unpriced join could make a delivery is held with the reason, never guessed. An opening or a join
 *          without a block time is placed by the known times around it (facts.ts's `timeBounds`): after the month it
 *          does not touch it, before it it counts as before, and only one that may fall in the month holds it (the
 *          second review: a later event without a time used to hold every month of the link, a decided one too); a
 *          wallet is new only when its first join cannot fall before the month, and a month that only such an uncertain
 *          wallet could make a delivery is held (the third review). Only openings by the creator outside the team count
 *          (P-3). Pure but for freezing values.
 * Version: 0.3.0 (the third review: a wallet's newness by its bounds; 0.2.0, events placed by their bounds)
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
  /** The earliest and the latest each wallet's first join can be (a join without a block time counts by its bounds). */
  firstSeen: Map<string, { lo: number; hi: number }>;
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
  const firstSeen = new Map<string, { lo: number; hi: number }>();
  const untimed: Untimed[] = [];
  for (const list of own.values())
    for (const j of list) {
      if (j.blockTime === null) untimed.push(j.within ?? { floor: null, ceil: null });
      const lo = j.blockTime ?? j.within?.floor ?? -Infinity;
      const hi = j.blockTime ?? j.within?.ceil ?? Infinity;
      const seen = firstSeen.get(j.baker) ?? { lo: Infinity, hi: Infinity };
      firstSeen.set(j.baker, { lo: Math.min(seen.lo, lo), hi: Math.min(seen.hi, hi) });
    }
  return { campaigns, joins: own, firstSeen, untimed };
}

/** The long-campaign test of one campaign in the window: delivered, missed, or held. */
function longTest(view: CreatorView, c: Campaign, w: Window, excluded: Excluded, prices: Store, p: ValuationParams) {
  let [priced, unpriced] = [0n, 0];
  const [fresh, maybe] = [new Set<string>(), new Set<string>()];
  const start = monthStart(w.month);
  for (const j of view.joins.get(keyOf(c)) ?? []) {
    if (j.voucher || j.seeder || j.creator || j.house || leftOut(excluded, j.baker, j.blockTime)) continue;
    if (j.blockTime === null) {
      if (placeOf(j.within, w) !== "unknown") continue;
      return { state: "held", reason: `a join of ${c.address} has no block time and may fall in ${w.month}` } as const;
    }
    if (j.blockTime < w.from || j.blockTime >= w.to) continue;
    // New only when its first join cannot be before the month; unknown when a join without a time may be (the third
    // review: the ceiling alone guessed toward a delivery).
    const seen = view.firstSeen.get(j.baker) ?? { lo: j.blockTime, hi: j.blockTime };
    if (seen.lo >= start) fresh.add(j.baker);
    else if (seen.hi >= start) maybe.add(j.baker);
    const v = valueOf(j, prices, p);
    if ("held" in v) unpriced += 1;
    else priced += v.usdMicros;
  }
  const held = (reason: string) => ({ state: "held", reason }) as const;
  if (fresh.size + maybe.size < DELIVERY_MIN_NEW_WALLETS) return { state: "missed" } as const;
  if (priced < DELIVERY_MIN_USD_MICROS && unpriced === 0) return { state: "missed" } as const;
  if (fresh.size < DELIVERY_MIN_NEW_WALLETS)
    return held(`a wallet's first join on the creator's campaigns has no block time: it may be new in ${w.month}`);
  if (priced >= DELIVERY_MIN_USD_MICROS) return { state: "delivered" } as const;
  return held(`${unpriced} unpriced join(s) on ${c.address} could make ${w.month} a delivery`);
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
