/**
 * Purpose: what a pot's route adds for the four formats of Sprint 51 (QUESTION-FORMATS-SPEC 1.0.5 sections 6.8 to 6.11, 9;
 *          lane qs [PROP: names and shapes]), types only, committed before the code that fills them so lane `qw`'s zod
 *          schemas and the site can be written against them. Everything is additive on `GET /api/v1/pots/:address` (the
 *          lists carry none of it): `PotAnswer.view` is `null` for every format built before Sprint 51 and for a pot whose
 *          opening the indexer cannot verify; an older site that never asks for it parses everything it did. Integers are
 *          decimal strings, times Unix seconds as decimal strings, as everywhere in ./pot-shapes.ts.
 *
 *          Rules every view keeps:
 *            - every list is in the question's own order (subject `i` is `names.subjects[i]`, a period or a count range
 *              by its place, a ranking's order by its place in the six), never sorted by money (R-2);
 *            - nothing is `final` before a `CakeResolved` is stored: the view holds what the Cake recorded, and the
 *              verdict (`result.winners`, the winning period, range or order) is the Cake's alone;
 *            - the review: a race decided early is paid after its review window. Its times are the summary's, already
 *              served: `resolved_at` (the book's close, before the deadline), `review_ends_at` (the pay time) and
 *              `deadline_at`; "decided early" is `resolved_at < deadline_at`, "paying after the review" is
 *              `phase` in review until `chain_time >= review_ends_at`. No route names Brot as the cause of anything;
 *            - `names.answers` now names the four formats' answers too (see `PotAnswerName` in ./pot-shapes.ts): a race's
 *              answer `i` is subject `i` and the last "none"; a period's `low` inclusive and `high` exclusive in Unix
 *              seconds, the last "none" (not by the deadline); a count range's low and high as counts; a ranking's
 *              answer carries `order`, the six permutations of the three subjects in lexicographic order, each listing
 *              the subjects from the highest change to the lowest (`order_desc` false) or the reverse (true).
 *
 *          Example, question 85 (SOL reaches US$80 before BTC reaches US$70,000), decided early by SOL's touch, `view`:
 *            { "kind": "race", "hold_secs": 43200, "book_closes_at": "1800043400", "first_touch_minute": "1800000360",
 *              "subjects": [
 *                { "subject": 0, "direction": "up", "target": { "kind": "price", "value": "8000000000", "price": "8000000000" },
 *                  "touch": { "minute": "1800000360", "price": "8012000000", "exponent": -8, "slot": "412", "recorded_slot": "415" },
 *                  "replaced": [{ "minute": "1800000480", "price": "8004000000", "exponent": -8, "slot": "408", "recorded_slot": "410" }] },
 *                { "subject": 1, "direction": "up", "target": { "kind": "price", "value": "7000000000000", "price": "7000000000000" },
 *                  "touch": null, "replaced": [] } ] }
 *          Example, question 90 (in which period devnet passes slot N), `view`:
 *            { "kind": "when", "target": { "kind": "slot", "value": "530000000" },
 *              "boundaries": ["1800100000", "1800300000"],
 *              "crossing": { "lower": "1800099960", "lower_widened": "1800099920", "upper": "1800100000", "slot": "530000040",
 *                            "exact": false } }
 *          Example, question 97 (how many of five end higher), `view`:
 *            { "kind": "count", "direction": "higher", "threshold_bps": 0, "range_edges": ["2", "4"],
 *              "subjects": [{ "subject": 0, "baseline": "100", "measure": "104", "change_bps": "400", "met": true }, "..."],
 *              "count": 3 }
 *          Example, question 98 (the order of SOL, ETH and BTC), `view`:
 *            { "kind": "rank", "order": "highest_first", "subjects": [{ "subject": 0, "baseline": "100",
 *              "measure": "103", "change_bps": "300" }, "..."], "orders": [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]] }
 *          (the winning order or orders are `result.winners`: indexes into `orders`).
 */

import type { PotGuessView } from "./pot-shapes-guess";

/** A subject's target in a race: an absolute price, or a percent in basis points that the baseline turns into a price. */
export type RaceTarget = {
  kind: "price" | "percent";
  /** The price in the feed's own exponent, or the percent in bps. */
  value: string;
  /** The target as a price: the value itself, or, once the baseline is recorded, `baseline * (10000 +- bps) / 10000`. */
  price: string | null;
  /** The feed's own scale (`-8` for a price at eight decimals), from the subject's last record; `null` before any (additive, fix round). */
  exponent: number | null;
};

/** A touch the Cake holds (or held): the minute proven, the price proven, the proof's slot and the recording's slot. */
export type RaceTouch = {
  /** The whole minute T whose price was proven; for a curve's stamp (question 87) the stamp's own time. */
  minute: string;
  /** The proven price in `exponent`; `null` for a stamp. */
  price: string | null;
  exponent: number | null;
  slot: string;
  recorded_slot: string;
};

export type RaceSubjectView = {
  subject: number;
  direction: "up" | "down";
  target: RaceTarget | null;
  /** The earliest minute proven for the subject now; `null` when none. */
  touch: RaceTouch | null;
  /** Touches the Cake held for the subject and replaced with an earlier one while the book was open, oldest first. */
  replaced: RaceTouch[];
};

/** F8, a race (sections 6.8, 3.4). */
export type PotRaceView = {
  kind: "race";
  /** The book's hold: the review window the pot copied at its opening, in seconds. */
  hold_secs: number;
  /** When the book closes: the deadline plus an hour at the opening, lowered once by the first touch to its record plus `hold_secs`. */
  book_closes_at: string | null;
  /** The earliest recorded minute of any subject (the Cake's `info_at`); `null` while none. */
  first_touch_minute: string | null;
  subjects: RaceSubjectView[];
};

/** F9, when (sections 6.9, 3.4). */
export type PotWhenView = {
  kind: "when";
  /** A slot N, an epoch N's start, or a curve's graduation (`value` null: the stamp is the crossing). */
  target: { kind: "slot" | "epoch" | "stamp"; value: string | null };
  /** The period boundaries in Unix seconds, strictly increasing (1 to 6). */
  boundaries: string[];
  /** The recorded crossing interval; `null` until it is recorded. An epoch's start and a stamp are exact. */
  crossing: { lower: string; lower_widened: string; upper: string; slot: string | null; exact: boolean } | null;
};

/** One subject of a count or a ranking, from its two records. */
export type PotChangeView = {
  subject: number;
  baseline: string | null;
  measure: string | null;
  /** `(measure - baseline) * 10000 / baseline` rounded toward zero, in bps; `null` until both records are final. */
  change_bps: string | null;
};

/** F10, how many (section 6.10). */
export type PotCountView = {
  kind: "count";
  direction: "higher" | "lower";
  /** The minimum change M in bps; a subject counts when its change is past M strictly. */
  threshold_bps: number;
  /** The lower edge of each count range after the first: a count `c` is in range `#{edges <= c}`. */
  range_edges: string[];
  /** On a curves' question every subject is a curve and `met` is "has a stamp at or before the deadline". */
  subjects: (PotChangeView & { met: boolean | null })[];
  /** How many met the condition; `null` until the Cake is resolved. */
  count: number | null;
};

/** F11, a ranking (section 6.11). */
export type PotRankView = {
  kind: "rank";
  order: "highest_first" | "lowest_first";
  subjects: PotChangeView[];
  /** The six orders in lexicographic order of the subjects' indexes; answer `i` is `orders[i]`. */
  orders: number[][];
};

/** Sprint 52: the typed guess's view joins the four (./pot-shapes-guess.ts). */
export type PotFormatView = PotRaceView | PotWhenView | PotCountView | PotRankView | PotGuessView;
