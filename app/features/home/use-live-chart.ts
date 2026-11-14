/**
 * Purpose: a price campaign's live read on the home page (2026-11-13; shared since 2026-11-14 by the wide slide,
 *          home-live.tsx, and the phone's, home-phone-read.tsx): the chart's range, the recorded line kept fresh
 *          (use-feed-history.ts) with the updates read since as its tip (use-live-price.ts), the target in the
 *          price's units and its side. `panel` is the element that shows the price, read only while it is drawn.
 * Version: 0.1.0 (moved out of home-live.tsx 0.2.0, unchanged)
 * Sprint:  outside the roadmap, 2026-11-13 and 14
 */
"use client";

import { useState, type RefObject } from "react";

import type { Card } from "@/features/campaigns/model";
import { comparator, type Reading } from "@/features/campaigns/readings";
import { withTicks, type Range } from "@/features/price-chart/history";
import { useFeedHistory } from "@/features/price-chart/use-feed-history";
import { useLivePrice } from "./use-live-price";

export function useLiveChart(
  card: Card,
  page: Reading | null | undefined,
  now: bigint,
  active: boolean,
  panel: RefObject<HTMLElement | null>,
) {
  const [range, setRange] = useState<Range>("7d");
  const history = useFeedHistory(card.metricAccount, range, active);
  const price = useLivePrice(card, page, active, panel);
  const reading = price.reading;
  const above = comparator(card) === "≥";
  const asset = card.asset ?? "Price";
  const target = card.target === null ? null : Number(card.target) * 10 ** card.priceExponent;
  // A price always carries its publish time; without one, the price read now sits at the chain's time.
  const tip =
    reading && reading.at === undefined ? [{ t: Number(now), v: Number(reading.value) * 10 ** reading.exponent }] : price.ticks;
  const points = history.status === "ready" ? withTicks(history.history.points, tip) : [...tip];
  return { range, setRange, history, price, reading, above, asset, target, points };
}
