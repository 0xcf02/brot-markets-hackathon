/**
 * Purpose: a closed kind 19 campaign named from its Cake route (Sprint 47's open item 9; lane qs's `47a3fcd1`, the
 *          route's `group`, `order_desc`, `line` and `epochs`, served once the Cake is released): its two answers (a
 *          duel's sides by their subjects' names, the first the side YES backs, group 1's when `order_desc`; F2's
 *          "Above" and "Below") and its question's sentence from the same templates the live page uses (./copy.ts), each
 *          subject named as the live page names it (a price by its ticker, a pool by its address shortened). `null`
 *          whenever a field it needs is null or absent (an older indexer, content not rebuilt): the page then keeps the
 *          neutral pair and "A two-answer question". Pure, and the hook that reads the route for a closed page.
 * Version: 0.2.0 (Sprint 48's fix round: the read keyed by campaign and opening, the route checked to be the item's,
 *          an unknown group or unit gives nothing, the kind named by the route's format; 0.1.0)
 * Sprint:  48 (lane qw, second pass; the fix round)
 */
import { useEffect, useState } from "react";
import { bytesToHex, feedLabel, feedSymbol, formatSol, formatUtc, hexToBytes, SITE_WORDS } from "@brot/sdk/read";
import type { CakeRoute } from "@brot/sdk/schemas";

import { CAKE_COPY, type Epochs } from "./copy";
import { fetchCakeRoute } from "./route";
import type { AnswerNames } from "./view";

/** A subject's name from its route key, as the live page names it. */
function subjectName(key: string): string {
  if (!/^[0-9a-f]{64}$/.test(key)) return `${key.slice(0, 4)}…${key.slice(-4)}`;
  const symbol = feedSymbol(bytesToHex(hexToBytes(key)));
  return symbol ? feedLabel(symbol).replace(/\/USD$/, "") : CAKE_COPY.unknownFeed;
}

/** One side's subjects, joined; `null` when a subject's group is not known, or not a duel's 0 or 1. */
function sideOf(route: CakeRoute, group: number): string | null {
  if (route.subjects.some((s) => s.group !== 0 && s.group !== 1)) return null;
  return route.subjects
    .filter((s) => s.group === group)
    .map((s) => subjectName(s.key))
    .join(" + ");
}

/** The two answers' names; `null` when the route cannot give them. */
export function routeAnswers(route: CakeRoute): AnswerNames | null {
  if (route.format === "OverUnder") return { yes: SITE_WORDS.above.en, no: SITE_WORDS.below.en };
  if (route.format !== "Duel" || route.order_desc === null || route.order_desc === undefined) return null;
  const [first, second] = route.order_desc ? [1, 0] : [0, 1];
  const [yes, no] = [sideOf(route, first), sideOf(route, second)];
  return yes && no ? { yes, no } : null;
}

/** F2's line in its unit, as the live page shows it; `null` for a unit the site does not know. */
function lineText(line: { value: string; unit: string }): string | null {
  const v = BigInt(line.value);
  if (line.unit === "lamports") return `${formatSol(v)} SOL`;
  if (line.unit !== "bps") return null;
  return `${v < 0n ? "−" : "+"}${(Number(v < 0n ? -v : v) / 100).toFixed(2)}%`;
}

/** The question's sentence (no question mark); `null` when the route cannot give it. */
export function routeSentence(route: CakeRoute): string | null {
  const source = route.subjects[0]?.source;
  const e: Epochs | null = route.epochs ? { from: BigInt(route.epochs.start), to: BigInt(route.epochs.end) } : null;
  if (route.format === "Duel") {
    const names = routeAnswers(route);
    if (!names) return null;
    if (source === "PythPrice") return CAKE_COPY.duelPrice(names.yes, names.no, formatUtc(BigInt(route.deadline_at)));
    if (!e) return null;
    if (source === "StakePoolYield") return CAKE_COPY.duelYield(names.yes, names.no, e);
    return source === "StakePoolSize" ? CAKE_COPY.duelSize(names.yes, names.no, e) : null;
  }
  const line = route.line ? lineText(route.line) : null;
  if (route.format !== "OverUnder" || line === null || !e) return null;
  const all = route.subjects.map((s) => subjectName(s.key)).join(" + ");
  if (source === "StakePoolYield") return CAKE_COPY.lineYield(all, line, e);
  return source === "StakePoolSize" ? CAKE_COPY.lineSize(all, line, e) : null;
}

/** What a closed page takes from its Cake route: the answers, the sentence and the kind's name by its format. */
export const closedCakeOf = (route: CakeRoute) => ({
  names: routeAnswers(route),
  sentence: routeSentence(route),
  kindName: CAKE_COPY.kindOf(route.format),
});

/**
 * A closed kind 19 campaign's answers, sentence and kind name from its Cake route, once read; `null` before, without
 * one, for another kind, or when the route is another opening's (the diff audit's L1, the red team's L5): the read is
 * keyed by `campaign#opening`, so a new item never shows the previous one's route.
 */
export function useClosedCake(item: { kind: string; campaign: string; opening: number }) {
  const key = `${item.campaign}#${item.opening}`;
  const [read, setRead] = useState<{ key: string; route: CakeRoute } | null>(null);
  useEffect(() => {
    if (item.kind !== "CakeAnswer") return;
    let live = true;
    fetchCakeRoute(item.campaign, fetch, undefined, item.opening).then(
      (route) => live && route && setRead({ key: `${item.campaign}#${item.opening}`, route }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [item.kind, item.campaign, item.opening]);
  if (item.kind !== "CakeAnswer" || read === null || read.key !== key) return null;
  return routeFits(read.route, item) ? closedCakeOf(read.route) : null;
}

/** The route is the item's own: its campaign and its opening. */
export const routeFits = (route: CakeRoute, item: { campaign: string; opening: number }): boolean =>
  route.campaign === item.campaign && route.opening === item.opening;
