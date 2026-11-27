/**
 * Purpose: what the creation box's four formats add to a draft (QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to 6.11; Sprint 52, the
 *          items Sprint 51 carried): a target for each price of a "which gets there first" question (a price or a percent
 *          change, each in its own direction), the dates that split a "when" question into periods and what it waits for (a
 *          slot or the start of an epoch), a count's ranges and the minimum change, and the three prices of an order. Plain
 *          data and its first values; ./question-formats.ts reads them into the question and ./fields-formats.tsx draws them.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */

/** One price of a "which gets there first" question: the price, its way and its target as typed. */
export type RaceRow = { ticker: string; up: boolean; target: string };

export type FormatFields = {
  /** F8: each target is a price in US dollars or a percent change from the opening (one mode for every price). */
  raceMode: "price" | "percent";
  /** F8: two to four prices. */
  race: RaceRow[];
  /** F9: the network's slot, or the start of an epoch. */
  whenKind: "slot" | "epoch";
  /** F9: the slot or the epoch number as typed. */
  whenValue: string;
  /** F9: the dates that split the periods, `YYYY-MM-DD`, comma-separated, strictly increasing (00:00 UTC). */
  periods: string;
  /** F9: the last date, after every one above. */
  until: string;
  /** F10: the ranges' upper edges, comma-separated and strictly increasing, no more than the number of prices. */
  edges: string;
  /** F10: whether a price counts when it ends higher (true) or lower (false) than at the opening. */
  higher: boolean;
  /** F10: the minimum change in percent as typed; empty is zero. */
  minChange: string;
};

export const FIRST_FIELDS: FormatFields = {
  raceMode: "price",
  race: [
    { ticker: "Crypto.SOL/USD", up: true, target: "" },
    { ticker: "Crypto.BTC/USD", up: true, target: "" },
  ],
  whenKind: "slot",
  whenValue: "",
  periods: "",
  until: "",
  edges: "",
  higher: true,
  minChange: "",
};
