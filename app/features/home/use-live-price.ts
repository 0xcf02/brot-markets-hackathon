/**
 * Purpose: the slide on screen reads its own price account every 3 s while the tab is in view (2026-11-13), so each
 *          update of the account the program reads shows within seconds of landing, not at the page's next 30 s read.
 *          One getAccountInfo through the site's RPC (since 2026-11-18 the relay holds a Pyth account's answer for 15 s
 *          for every visitor, `RELAY_PRICE_CACHE_MS`, so viewers share one upstream read per window); the other slides, a hidden tab and a panel not drawn (a phone shows the
 *          standard card in its place, cards.css) ask nothing. On devnet the sponsored SOL/USD account changes about
 *          every 25 s, and the price moves only then. A failed read waits 15 s. Folded with the page's reading by
 *          live-price.ts.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-13
 */
"use client";

import { useEffect, useState, type RefObject } from "react";
import { fetchRaw } from "@brot/sdk/read";

import type { Card } from "@/features/campaigns/model";
import { readingOf, type Reading } from "@/features/campaigns/readings";
import { rpc } from "@/lib/rpc";
import { NOTHING_YET, see, type LivePrice } from "./live-price";

const EVERY_MS = 3_000;
const AFTER_FAILURE_MS = 15_000;

/** `page` is the page's own reading of the card (use-readings.ts, every 30 s); `active`, the slide on screen; `panel`,
 * the element that shows the price, read only while it is drawn. */
export function useLivePrice(
  card: Card,
  page: Reading | null | undefined,
  active: boolean,
  panel: RefObject<HTMLElement | null>,
): LivePrice {
  const [state, setState] = useState(() => see(NOTHING_YET, page));
  const [lastPage, setLastPage] = useState(page);
  if (page !== lastPage) {
    setLastPage(page);
    setState((s) => see(s, page));
  }
  useEffect(() => {
    if (!active) return;
    let live = true;
    let busy = false;
    let until = 0;
    const read = async () => {
      if (busy || document.hidden || Date.now() < until || !panel.current?.getClientRects().length) return;
      busy = true;
      try {
        const account = await fetchRaw(rpc, card.metricAccount);
        if (live) setState((s) => see(s, readingOf(card, account)));
      } catch {
        until = Date.now() + AFTER_FAILURE_MS; // a refused or failed read keeps the last price
      } finally {
        busy = false;
      }
    };
    void read();
    const timer = setInterval(() => void read(), EVERY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [card, active, panel]);
  return state;
}
