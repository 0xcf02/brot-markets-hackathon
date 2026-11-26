/**
 * Purpose: the shapes of a pot's routes (QUESTION-FORMATS-SPEC 1.0.5 sections 7.2 to 7.9 and 9; Sprint 50, lane qs
 *          [PROP: the routes' names and shapes]), types only: what lane `qw`'s zod schemas copy. A pot has no
 *          `campaigns` row and its Cake no `cake_create` (section 9), so a pot is served by routes of its own, from the
 *          events stored under it (../pots.ts), each additive: no existing route, field or meaning changes, and an
 *          older site that never asks for them parses everything it did. Integers are decimal strings, times Unix
 *          seconds as decimal strings, addresses base58, a price feed's key hex; every answer carries `as_of_slot` and
 *          `chain_time`. This file holds the names and the summary every route shares; the routes' own answers, with an
 *          example each, are in ./pot-shapes-detail.ts.
 *
 *          The routes (all GET, read only; the read API forwards each with its path and query unchanged):
 *            - `/api/v1/pots/:address?opening=`: one pot (`PotAnswer`), the latest opening of its address unless
 *              `?opening=` names one: a closed pot's address is opened again by the same question;
 *            - `/api/v1/pots?closed=&limit=&offset=`: the open list (`closed=false`), the closed list (`closed=true`,
 *              newest close first: "answered recently" is its first page) or both (no `closed`, by address and
 *              opening); `limit` 1 to 100 (100 by default); the items are `PotSummary`;
 *            - `/api/v1/wallets/:address/pot-entries?limit=&before=`: one row per pot opening a wallet entered, newest
 *              first, paged as `/api/v1/wallets/:address/entries` is (`PotWalletRow`);
 *            - `/api/v1/pot-wins/<signature>.<instruction>.<inner>`: one shared win, by the settlement of an entry
 *              (`PotWin`); only a win answers: a house demonstration, a pot not closed and anything else is a 404.
 *
 *          What each says, and never says:
 *            - every list of answers is in the question's own order and holds all `answer_count` of them, empty ones
 *              included, never sorted by money (R-2); `names.answers[i]` names answer `i`.
 *            - `names` is `null` while the creating `pot_open` or `house_pot_open` is not kept or does not rebuild the
 *              event's content hash; a subject's `key` and `group` are `null` when the kept bytes could not verify it.
 *              Nothing is guessed.
 *            - `house_demo`: `true`, `false`, or `null` when the indexer cannot tell: a pot the house opened whose
 *              opening is not kept reads `null`, "maybe a demonstration". A paid or credit pot is `false`.
 *            - a record is `final: false` until a `CakeResolved` is stored, and `result` is `null` until then. No route
 *              serves a measured value as a result, and the campaign's `observed` is not a pot's.
 *            - a void names its reason as the program recorded it; no route names a person or Brot as its cause.
 *            - no route serves a wallet's Crumbs, a join's USD value or a ranking point; `PotWalletRow` is what a wallet
 *              entered and was paid, public chain data as its campaign rows are.
 */

/** The pot's life as its events tell it; the program's own status is not copied (a lapse leaves no event). */
export type PotPhase = "open" | "in_review" | "contested" | "final" | "settling" | "closed";

/** One subject of the question; `key` and `group` are `null` for a subject the kept opening did not verify. */
export type PotSubjectName = { source: string; field: number; key: string | null; group: number | null };

/**
 * One answer's name: a subject, "none", a range between two bounds (low inclusive, high exclusive), since Sprint 51 an
 * `order` of a ranking's subjects, or unknown.
 */
export type PotAnswerName = {
  index: number;
  kind: "subject" | "none" | "range" | "order" | "unknown";
  subject: number | null;
  low: string | null;
  high: string | null;
  /**
   * Sprint 51, additive: a ranking's answer (kind `order`) lists the subjects' indexes in this order, from the highest change
   * to the lowest (`order_desc` false) or from the lowest to the highest (true); `null` on every other kind. A period's
   * `low` and `high` are Unix seconds and a count range's are counts (./pot-shapes-formats.ts).
   */
  order?: number[] | null;
};

/** What names a pot's question without a second request. */
export type PotNames = {
  format: string;
  answer_count: number;
  deadline_at: string;
  subjects: PotSubjectName[];
  order_desc: boolean | null;
  /** F5's measure: "price", "ms" (a Clock average), "lamports" or "count"; `null` on every other format. */
  unit: "price" | "ms" | "lamports" | "count" | null;
  /** A price measure's exponent, once a record carries it; `null` before. */
  exponent: number | null;
  epochs: { start: string; end: string } | null;
  answers: PotAnswerName[];
};

/** The pot in a list, and the top of its own route. */
export type PotSummary = {
  pot: string;
  opening: number;
  cake: string;
  /** Every event of this opening is stored and its `seq` runs from 0 without a hole. */
  complete: boolean;
  house_demo: boolean | null;
  origin: string;
  tier: string;
  currency: string;
  creator: string;
  opens_at: string;
  entries_close_at: string;
  deadline_at: string;
  phase: PotPhase;
  cancelled: boolean;
  void_reason: string | null;
  settle_mode: string | null;
  /** The winning answers' indexes; `null` before the Cake is resolved, empty on a void. */
  winners: number[] | null;
  /** Distinct wallets that entered. */
  wallets: number;
  prize_lamports: string;
  resolved_at: string | null;
  /**
   * Sprint 51, additive: when the review window ends, `resolved_at` plus the window the pot copied at its opening (the
   * program's `review_ends_at`); `null` before the result. A race decided early pays after this moment, before its deadline.
   * `phase` stays `in_review` after it until the pot is finalized (a lapse leaves no event): a reader compares it with the
   * chain's time to say "the review has lapsed".
   */
  review_ends_at: string | null;
  /** Fix round, additive: a race's book close (`view.book_closes_at`), on the lists too; `null` for any other pot or an older event. */
  book_closes_at: string | null;
  closed_at: string | null;
  closed_slot: string | null;
  names: PotNames | null;
  /** Money entered per answer, in the question's order: every answer, empty ones as "0". */
  pools: string[];
};
