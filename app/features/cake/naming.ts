/**
 * Purpose: a kind 19 campaign named from the naming fields the indexer serves (the Cake route's `format`,
 *          `deadline_at`, `subjects`, `order_desc`, `line` and `epochs`; since Sprint 49 the same fields on a list
 *          item's `cake`, lane qs's `9ed8963c`): its two answers (a duel's sides by their subjects' names, the first
 *          the side YES backs, group 1's when `order_desc`; F2's "Above" and "Below"), its question's sentence from the
 *          same templates the live page uses (./copy.ts), each subject named as the live page names it (a price by its
 *          ticker, a pool by its address shortened), and the kind's name by its format ("Head to head", "Above or
 *          below"). `null` whenever a field it needs is null or absent (an older indexer, content not rebuilt): the
 *          surface then keeps the neutral pair and "A two-answer question". Pure: no React, so the server's card and
 *          the list models import it (moved out of ./route-names.ts, which keeps the closed page's hook).
 * Version: 0.2.0 (the fix round: a `cake` is used only when its deadline is the item's; 0.1.0, Sprint 49: `itemCakeOf`)
 * Sprint:  48 (lane qw); 49
 */
import { bytesToHex, feedLabel, feedSymbol, formatSol, formatUtc, hexToBytes, SITE_WORDS } from "@brot/sdk/read";
import type { CakeNames } from "@brot/sdk/schemas";

import { CAKE_COPY, type Epochs } from "./copy";

/** The two answers' names (./view.ts `AnswerNames`, restated so this file reads no account). */
type AnswerNames = { yes: string; no: string };
/** What names a Cake: the route's naming fields, which a list item's `cake` carries too. */
export type CakeNaming = Pick<CakeNames, "format" | "deadline_at" | "order_desc" | "line" | "epochs"> & {
  subjects: readonly Pick<CakeNames["subjects"][number], "source" | "key" | "group">[];
};
/** A kind 19 campaign as a surface names it: `names` and `sentence` null when the fields cannot give them. */
export type NamedCake = { names: AnswerNames | null; sentence: string | null; kindName: string };

/** A subject's name from its route key, as the live page names it. */
function subjectName(key: string): string {
  if (!/^[0-9a-f]{64}$/.test(key)) return `${key.slice(0, 4)}…${key.slice(-4)}`;
  const symbol = feedSymbol(bytesToHex(hexToBytes(key)));
  return symbol ? feedLabel(symbol).replace(/\/USD$/, "") : CAKE_COPY.unknownFeed;
}

/** One side's subjects, joined; `null` when a subject's group is not known, or not a duel's 0 or 1. */
function sideOf(route: CakeNaming, group: number): string | null {
  if (route.subjects.some((s) => s.group !== 0 && s.group !== 1)) return null;
  return route.subjects
    .filter((s) => s.group === group)
    .map((s) => subjectName(s.key))
    .join(" + ");
}

/** The two answers' names; `null` when the route cannot give them. */
export function routeAnswers(route: CakeNaming): AnswerNames | null {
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
export function routeSentence(route: CakeNaming): string | null {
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
export const closedCakeOf = (route: CakeNaming): NamedCake => ({
  names: routeAnswers(route),
  sentence: routeSentence(route),
  kindName: CAKE_COPY.kindOf(route.format),
});

/**
 * Sprint 49: a list item's names, from its `cake` (closed campaigns, a wallet's rows, the read API's campaigns); `null`
 * on another kind and when the item carries none (an older indexer, or one that cannot tell), and the surface keeps
 * today's neutral pair and "A two-answer question".
 */
export const itemCakeOf = (item: {
  kind: string;
  cake?: CakeNames | null;
  /** The item's own deadline, a `cake` of another deadline, or an item with none, is never used (red team L6; the diff audit's L4). */
  deadline_at?: string | null;
}): NamedCake | null =>
  item.kind === "CakeAnswer" && item.cake && item.deadline_at != null && item.cake.deadline_at === item.deadline_at
    ? closedCakeOf(item.cake)
    : null;
