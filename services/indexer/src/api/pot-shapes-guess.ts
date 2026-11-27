/**
 * Purpose: what a pot's route adds for the typed guess, F7 (QUESTION-FORMATS-SPEC 1.0.5 sections 6.7, 9 and 13; Sprint 52, lane qs [PROP:
 *          names and shapes]), types only, committed before the code that fills them so lane `qw`'s schemas and the site can be written
 *          against them. Additive on `GET /api/v1/pots/:address`: `PotAnswer.view` (see ./pot-shapes-formats.ts) gains a fifth kind,
 *          `"guess"`; every other format and every older site is untouched (a site that does not know `kind: "guess"` never asked for it).
 *          Integers are decimal strings, times Unix seconds as decimal strings, as everywhere in ./pot-shapes.ts. Everything is built from
 *          the pot's stored events alone (`PotOpened`, `PotJoined`, `CakeRecorded`, `CakeResolved`, `PotTallied`, `PotFinalized`).
 *
 *          What is public, and said so: a guess is public on-chain data (`PotJoined.guess`, the entry's own field), so `guesses` lists each
 *          wallet's guess, by pot, as the chain holds it, with the wallet's address. There is NO route keyed by a wallet: the site reads
 *          the pot and finds its visitor in the list; the read API never takes a wallet in a path or a query for it.
 *
 *          Rules: nothing is `final` before a `CakeResolved` is stored; `measured` and `claimed_radius` are `null` before it (and on a
 *          void); the radius is `confirmed_radius` ONLY once `pot_finalize` took a decided snapshot (a `Refund` finalization has none:
 *          the backstop returns everything), so a page never shows a radius the program did not confirm; the winners are the guesses
 *          within it (`distance <= confirmed_radius`), the money is the pot's `result` as for any pot.
 *
 *          Example, question 79 (the SOL/USD price at the deadline, guesses from US$100 to US$200 in steps of US$1), `view`:
 *            { "kind": "guess", "grid": { "min": "10000000000", "max": "20000000000", "step": "100000000", "points": "101" },
 *              "exponent": -8, "final": true, "measured": "14210000000", "claimed_radius": "300000000",
 *              "passes": [{ "pass": 1, "radius": "300000000" }], "pass_count": 1, "state": "confirmed",
 *              "confirmed_radius": "300000000", "winners": 7,
 *              "guesses": [{ "baker": "<address>", "guess": "14100000000", "amount": "1000000000", "joined_at": "1800000100",
 *                            "distance": "110000000", "within": true }, "..."] }
 */

/** The pot's radius state as the page can say it from the events: waiting for the result, counting, confirmed, or refunded. */
export type GuessState = "open" | "counting" | "confirmed" | "refunded";

/** One wallet's guess (one per wallet), with the money it put on it (every join of the entry). */
export type GuessRow = {
  baker: string;
  guess: string;
  amount: string;
  /** The first join's time. */
  joined_at: string;
  /** `|guess - measured|`; `null` until the Cake is resolved with a winner. */
  distance: string | null;
  /** Inside the confirmed radius; `null` until it is confirmed. */
  within: boolean | null;
};

/** F7, the typed guess (section 6.7). */
export type PotGuessView = {
  kind: "guess";
  /** The grid the guesses sit on, in the feed's own exponent: `min + k * step` up to `max`. */
  grid: { min: string; max: string; step: string; points: string };
  /** The feed's own scale (`-8`); `null` until the Cake holds a record. */
  exponent: number | null;
  /** `CakeResolved` is stored: the measured value and the claim below are the Cake's. */
  final: boolean;
  measured: string | null;
  /** The radius claimed in `cake_resolve` (by the keeper or by anyone); `null` before `CakeResolved`. */
  claimed_radius: string | null;
  /** The radius each counting pass tried, in order (the claimed one first when the program took it). */
  passes: { pass: number; radius: string }[];
  pass_count: number;
  state: GuessState;
  /** The radius `pot_finalize` took, once finalized as a decided pot; `null` otherwise. */
  confirmed_radius: string | null;
  /** How many guesses are inside the confirmed radius; `null` until it is confirmed. */
  winners: number | null;
  /** Every wallet's guess, in the order of the first join; never sorted by money. */
  guesses: GuessRow[];
};
