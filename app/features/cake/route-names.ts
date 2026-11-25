/**
 * Purpose: a closed kind 19 campaign named from its Cake route (Sprint 47's open item 9; lane qs's `47a3fcd1`, the
 *          route's `group`, `order_desc`, `line` and `epochs`, served once the Cake is released): its two answers (a
 *          duel's sides by their subjects' names, the first the side YES backs, group 1's when `order_desc`; F2's
 *          "Above" and "Below") and its question's sentence from the same templates the live page uses (./copy.ts), each
 *          subject named as the live page names it (a price by its ticker, a pool by its address shortened). `null`
 *          whenever a field it needs is null or absent (an older indexer, content not rebuilt): the page then keeps the
 *          neutral pair and "A two-answer question". Pure, and the hook that reads the route for a closed page.
 *          Since Sprint 49 the pure half is ./naming.ts (re-exported here), and an item with its own `cake` reads no route.
 * Version: 0.3.0 (Sprint 49; 0.2.0, Sprint 48's fix round: the read keyed by campaign and opening, the route checked to be the item's,
 *          an unknown group or unit gives nothing, the kind named by the route's format; 0.1.0)
 * Sprint:  48 (lane qw, second pass; the fix round); 49
 */
import { useEffect, useState } from "react";
import type { CakeNames, CakeRoute } from "@brot/sdk/schemas";

import { closedCakeOf, itemCakeOf } from "./naming";
import { fetchCakeRoute } from "./route";

export { closedCakeOf, itemCakeOf, routeAnswers, routeSentence, type CakeNaming, type NamedCake } from "./naming";

/**
 * A closed kind 19 campaign's answers, sentence and kind name from its Cake route, once read; `null` before, without
 * one, for another kind, or when the route is another opening's (the diff audit's L1, the red team's L5): the read is
 * keyed by `campaign#opening`, so a new item never shows the previous one's route. Since Sprint 49 an item that carries
 * its own `cake` is named from it, and no route is read.
 */
export function useClosedCake(item: {
  kind: string;
  campaign: string;
  opening: number;
  cake?: CakeNames | null;
  deadline_at?: string | null;
}) {
  // Sprint 49: the item's own `cake` names it with no second request; the route is read only without one.
  const own = itemCakeOf(item);
  const named = own !== null;
  const key = `${item.campaign}#${item.opening}`;
  const [read, setRead] = useState<{ key: string; route: CakeRoute } | null>(null);
  useEffect(() => {
    if (item.kind !== "CakeAnswer" || named) return;
    let live = true;
    fetchCakeRoute(item.campaign, fetch, undefined, item.opening).then(
      (route) => live && route && setRead({ key: `${item.campaign}#${item.opening}`, route }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [item.kind, item.campaign, item.opening, named]);
  if (own !== null) return own;
  if (item.kind !== "CakeAnswer" || read === null || read.key !== key) return null;
  return routeFits(read.route, item) ? closedCakeOf(read.route) : null;
}

/** The route is the item's own: its campaign and its opening. */
export const routeFits = (route: CakeRoute, item: { campaign: string; opening: number }): boolean =>
  route.campaign === item.campaign && route.opening === item.opening;
