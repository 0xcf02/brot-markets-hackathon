/**
 * Purpose: the zod schema of what a pot's own route adds for Sprint 51's four formats, `PotAnswer.view` of
 *          `GET /api/v1/pots/:address` (QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to 6.11 and 9; lane qs's `ed5f21aa`,
 *          services/indexer/src/api/pot-shapes-formats.ts): a race (each subject's target, its earliest touch and the touches it
 *          replaced, the book's hold and close), when (the target, the period boundaries and the recorded crossing's
 *          interval), how many (the direction, M in bps, the count ranges' edges, each subject's change and whether it met the
 *          condition, the count) and a ranking (the direction and each subject's change). Every part is optional and nullable and
 *          an odd one is `null`, so an older or newer indexer never fails a page; `view` is `null` for any other format and for a
 *          pot whose opening the indexer cannot verify. Integers are decimal strings, times Unix seconds as decimal strings.
 * Version: 0.1.1 (Sprint 54: `passes[].confirmed_radius`, which the indexer has served since Sprint 53 and the schema dropped; 0.1.0)
 * Sprint:  51 (lane qw); 54
 */
import { z } from "zod";

const Count = z.string().regex(/^\d+$/, "a whole number as a decimal string");
const Signed = z.string().regex(/^-?\d+$/, "an integer as a decimal string");
const lenient = <T extends z.ZodTypeAny>(schema: T) => schema.nullable().optional().catch(null);

/** A touch's minute is a positive Unix time: a minute of 0 is a forged measure, never a touch (lane qp's fix round, C1). */
const Minute = Count.refine((v) => BigInt(v) > 0n, "a positive minute");

const Touch = z.object({
  minute: Minute,
  price: lenient(Signed),
  exponent: lenient(z.number().int()),
  slot: Count,
  recorded_slot: Count,
});

const Change = z.object({
  subject: z.number().int(),
  baseline: lenient(Signed),
  measure: lenient(Signed),
  change_bps: lenient(Signed),
});

export const PotRaceViewSchema = z.object({
  kind: z.literal("race"),
  hold_secs: z.number().int().nonnegative().catch(0),
  book_closes_at: lenient(Count),
  first_touch_minute: lenient(Minute),
  subjects: z
    .array(
      z.object({
        subject: z.number().int(),
        direction: z.enum(["up", "down"]).catch("up"),
        target: lenient(
          z.object({
            kind: z.enum(["price", "percent"]),
            value: Signed,
            price: lenient(Signed),
            /** The subject's own feed exponent (feeds differ), when the route says it; else the touch's, else the pot's. */
            exponent: lenient(z.number().int()),
          }),
        ),
        touch: lenient(Touch),
        replaced: z.array(Touch).catch([]),
      }),
    )
    .catch([]),
});

export const PotWhenViewSchema = z.object({
  kind: z.literal("when"),
  target: z.object({ kind: z.enum(["slot", "epoch", "stamp"]), value: lenient(Count) }),
  boundaries: z.array(Count).catch([]),
  crossing: lenient(
    z.object({ lower: Signed, lower_widened: Signed, upper: Signed, slot: lenient(Count), exact: z.boolean() }),
  ),
});

export const PotCountViewSchema = z.object({
  kind: z.literal("count"),
  direction: z.enum(["higher", "lower"]),
  threshold_bps: z.number().int().nonnegative().catch(0),
  range_edges: z.array(Count).catch([]),
  subjects: z.array(Change.extend({ met: lenient(z.boolean()) })).catch([]),
  count: lenient(z.number().int().nonnegative()),
});

export const PotRankViewSchema = z.object({
  kind: z.literal("rank"),
  order: z.enum(["highest_first", "lowest_first"]),
  subjects: z.array(Change).catch([]),
  orders: z.array(z.array(z.number().int())).catch([]),
});

/**
 * A typed guess's view (Sprint 52, lane qs's final shape: `services/indexer/src/api/pot-shapes-guess.ts`): the grid and the feed's exponent,
 * whether the result stands (`final`), the measured value, the radius the resolver claimed and the pass radii tried, the state ("open",
 * "counting", "confirmed", "refunded" or "empty"), the confirmed radius, how many guesses lie inside it (`winners`), how many guesses there
 * are (`guess_count`, never capped) and the guesses as VALUES ONLY: decimal strings, ascending, at most 2,000, no wallet, no amount, no time.
 * The reader is tolerant of the earlier shape, whose rows were objects: it takes each row's `guess` and drops the rest (a wallet or an
 * amount never reaches the page). Every part is optional and nullable.
 */
const GuessValue = z.union([Signed, z.object({ guess: Signed }).transform((row) => row.guess)]);
export const PotGuessViewSchema = z.object({
  kind: z.literal("guess"),
  grid: lenient(z.object({ min: Signed, max: Signed, step: Signed, points: lenient(Count) })),
  exponent: lenient(z.number().int()),
  final: lenient(z.boolean()),
  measured: lenient(Signed),
  claimed_radius: lenient(Count),
  /** Each pass that ran, with the radius it tried; the pass that CONFIRMED the radius also names it (`confirmed_radius`, Sprint 54). */
  passes: z
    .array(z.object({ pass: z.number().int().nonnegative(), radius: Count, confirmed_radius: lenient(Count) }))
    .catch([]),
  pass_count: lenient(z.number().int().nonnegative()),
  state: lenient(z.enum(["open", "counting", "confirmed", "refunded", "empty"])),
  confirmed_radius: lenient(Count),
  winners: lenient(z.number().int().nonnegative()),
  guess_count: lenient(z.number().int().nonnegative()),
  guesses: lenient(z.array(GuessValue).max(2_000)),
});

/** The formats' view: a race, when, how many, a ranking or a typed guess. */
export const PotFormatViewSchema = z.discriminatedUnion("kind", [
  PotRaceViewSchema,
  PotWhenViewSchema,
  PotCountViewSchema,
  PotRankViewSchema,
  PotGuessViewSchema,
]);
export type PotFormatView = z.infer<typeof PotFormatViewSchema>;
