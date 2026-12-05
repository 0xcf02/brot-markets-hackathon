/**
 * Purpose: the words of the creation box's four formats (QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to 6.11 and 14; Sprint 52, the
 *          fields Sprint 51 carried): each shape's label, every field's label and hint (one short line and a short tip), the
 *          gaps a draft can still have, the lede and what the preview says about the shape. English only (FD 2026-11-24).
 *          **Every sentence here is [PROP], for Ronaldo's approval, and none of it is on the page while the format's bit is off**
 *          (../pot-open/plan.ts, ./gate.ts). It uses none of the words the brand and section 14 bar (tests/site/pot-open-formats.test.ts).
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */

/** A hint: one short line and its tip. */
export type Hint = readonly [line: string, tip: string];

export const SHAPE_LABELS_NEW = {
  race: "Which gets there first",
  when: "When it happens",
  count: "How many",
  rank: "In what order",
} as const;

/** The gaps the four formats add; `tickers`' own line is shape-specific (`gapLine`). */
export const GAPS_NEW = {
  targets: "Enter a target for every price.",
  periods: "Enter one to six dates, each later than the last, as YYYY-MM-DD.",
  until: "Enter a last date, later than the dates above, as YYYY-MM-DD.",
  waits: "Enter the number to wait for, a whole number above zero.",
  edges: "Enter two to seven whole numbers, each higher than the last and no more than the number of prices.",
  change: "Enter a percent from 0, with at most two decimals.",
  duplicate: "Choose each price once.",
} as const;

export const FORMATS_OPEN = {
  race: {
    legend: "Prices (2 to 4)",
    mode: { price: "A price in US dollars", percent: "A change in percent" },
    way: { price: { up: "At or above", down: "At or below" }, percent: { up: "Rises", down: "Falls" } },
    target: { price: "Target in US dollars", percent: "Target in percent" },
    add: "Add a price",
    remove: "Remove",
    hint: [
      "The first price to reach its target wins.",
      "Each price is checked every minute until the question ends. The same minute is a tie.",
    ],
    percentHint: ["A change is measured from the opening.", "Joining opens once every price has its opening reading."],
  },
  when: {
    kind: { slot: "A slot of the network", epoch: "The start of an epoch" },
    slot: "Slot number",
    epoch: "Epoch number",
    periods: "Dates that split the periods, from first to last (YYYY-MM-DD), separated by commas",
    until: "Last date (YYYY-MM-DD)",
    hint: [
      "Each period runs from one date to the next.",
      "A last answer covers it not happening by the last date. Dates are read at 00:00 UTC.",
    ],
  },
  count: {
    legend: "Prices (2 to 10)",
    way: { higher: "Ends higher than at the opening", lower: "Ends lower than at the opening" },
    edges: "Upper edge of each range of the count, from low to high, separated by commas",
    change: "Smallest change in percent that counts (empty is 0)",
    hint: [
      "The question asks how many of the prices end the way you chose.",
      "A price that ends equal does not count. The last range takes every count above the last edge.",
    ],
  },
  rank: {
    legend: "Prices (3)",
    hint: [
      "The question asks the order of the three prices by their change.",
      "Each answer is one of the six orders, from the opening to the end.",
    ],
  },
  /** What the preview says about a "when" question's entries: they stop at the crossing (section 3.4). */
  whenLock: "Entries also close when the slot or the epoch is reached, if that comes first.",
  /** The line at the review step for a race's targets as typed. */
  targetsAre: (read: string) => `Targets: ${read}`,
} as const;

/** The lede when a shape of the four formats is offered: what the opener can ask, from the shapes offered. */
export function ledeMore(offered: readonly string[]): string {
  const phrase: Record<string, string> = {
    choice: "which of three to eight prices rises or falls most",
    ranges: "where a price closes",
    slot: "where the network's pace lands",
    race: "which of two to four prices gets there first",
    when: "when the network passes a slot or an epoch starts",
    count: "how many of up to ten prices end higher or lower than at the opening",
    rank: "in what order three prices end",
  };
  const asks = [
    offered.some((s) => s === "rises" || s === "falls") ? "choice" : null,
    offered.includes("ranges") ? "ranges" : null,
    offered.includes("slot") ? "slot" : null,
    offered.includes("race") ? "race" : null,
    offered.includes("when") ? "when" : null,
    offered.includes("count") ? "count" : null,
    offered.includes("rank") ? "rank" : null,
  ]
    .filter((k): k is string => k !== null)
    .map((k) => phrase[k]!);
  const text = asks.length < 2 ? (asks[0] ?? "") : `${asks.slice(0, -1).join(", ")}, or ${asks[asks.length - 1]}`;
  return `Ask ${text}. Anyone can join an answer until entries close.`;
}

/** A gap's line for the shape asked: `tickers` says how many prices that shape takes. */
export function gapLine(shape: string, gap: string, general: Record<string, string>): string {
  if (gap === "tickers" && shape === "race") return "Choose two to four prices.";
  if (gap === "tickers" && shape === "count") return "Choose two to ten prices.";
  if (gap === "tickers" && shape === "rank") return "Choose three prices.";
  return general[gap] ?? "";
}
