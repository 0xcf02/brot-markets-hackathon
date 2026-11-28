/**
 * Purpose: what a pot's route adds for the typed guess, F7 (QUESTION-FORMATS-SPEC 1.0.5 sections 6.7, 9 and 13; Sprint 52, lane qs [PROP:
 *          names and shapes]), types only, committed before the code that fills them so lane `qw`'s schemas and the site can be written
 *          against them. Additive on `GET /api/v1/pots/:address`: `PotAnswer.view` (see ./pot-shapes-formats.ts) gains a fifth kind,
 *          `"guess"`; every other format and every older site is untouched (a site that does not know `kind: "guess"` never asked for it).
 *          Integers are decimal strings, times Unix seconds as decimal strings, as everywhere in ./pot-shapes.ts. Everything is built from
 *          the pot's stored events alone (`PotOpened`, `PotJoined`, `CakeRecorded`, `CakeResolved`, `PotTallied`, `PotFinalized`).
 *
 *          What is public, and how little is served (the fix round, decision 9): a guess is public on-chain data, but the route serves the
 *          guesses as VALUES ONLY: decimal strings in ascending order, with no wallet, no amount, no time, no distance and no flag; at most
 *          `GUESS_VALUES_MAX` of them, with `guess_count` beside. A visitor finds his own guess by its value. There is NO route keyed by a
 *          wallet: the read API never takes a wallet in a path or a query for it.
 *
 *          Rules: nothing is `final` before a `CakeResolved` is stored, and not once the pot is void (a contest that voids it included);
 *          `measured` and `claimed_radius` are `null` then; the radius is `confirmed_radius` ONLY once `pot_finalize` took a decided
 *          snapshot with at least one guess (a `Refund` finalization has none: the backstop returns everything; a pot nobody guessed in
 *          is `"empty"`, nothing counted), so a page never shows a radius the program did not confirm; `winners` are the guesses within it.
 *          A pass is listed only when it ran (pass 1 and up): a refunded pot that was never counted lists none.
 *
 *          Example, question 79 (the SOL/USD price at the deadline, guesses from US$100 to US$200 in steps of US$1), `view`:
 *            { "kind": "guess", "grid": { "min": "10000000000", "max": "20000000000", "step": "100000000", "points": "101" },
 *              "exponent": -8, "final": true, "measured": "14210000000", "claimed_radius": "300000000",
 *              "passes": [{ "pass": 1, "radius": "300000000" }], "pass_count": 1, "state": "confirmed",
 *              "confirmed_radius": "300000000", "winners": 2, "guess_count": 3,
 *              "guesses": ["14000000000", "14100000000", "15000000000"] }
 */

/** The pot's radius state from the events: waiting for the result, counting, confirmed, refunded, or finalized with no guess at all. */
export type GuessState = "open" | "counting" | "confirmed" | "refunded" | "empty";

/** The most guess values one answer carries. */
export const GUESS_VALUES_MAX = 2_000;

/** F7, the typed guess (section 6.7). */
export type PotGuessView = {
  kind: "guess";
  /** The grid the guesses sit on, in the feed's own exponent: `min + k * step` up to `max`. */
  grid: { min: string; max: string; step: string; points: string };
  /** The feed's own scale (`-8`); `null` until the Cake holds a record. */
  exponent: number | null;
  /** `CakeResolved` is stored with a winner side and the pot is not void: the measured value and the claim below are the Cake's. */
  final: boolean;
  measured: string | null;
  /** The radius claimed in `cake_resolve` (by the keeper or by anyone); `null` before `CakeResolved` and on a void. */
  claimed_radius: string | null;
  /**
   * The radius each counting pass tried, in order (pass 1 is the claimed one when the program took it); only passes that ran. The pass that confirmed
   * the radius names it as `confirmed_radius` beside the claim it tried first (when the program's second radius confirms, the claim is the failed one).
   */
  passes: { pass: number; radius: string; confirmed_radius?: string }[];
  pass_count: number;
  state: GuessState;
  /** The radius `pot_finalize` took, once finalized as a decided pot with a guess; `null` otherwise. */
  confirmed_radius: string | null;
  /** How many guesses are inside the confirmed radius; `null` until it is confirmed. */
  winners: number | null;
  /** Every wallet's guess, counted (never capped). */
  guess_count: number;
  /**
   * The guesses' VALUES only: decimal strings in ascending order, at most `GUESS_VALUES_MAX` (the smallest before the result, the
   * nearest the measured value once it is final); a value repeats when two wallets guessed it. No wallet, amount, time or distance.
   */
  guesses: string[];
};
