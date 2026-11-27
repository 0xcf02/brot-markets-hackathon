/**
 * Purpose: the zod schema of what a pot's own route adds for Sprint 51's four formats, `PotAnswer.view` of
 *          `GET /api/v1/pots/:address` (QUESTION-FORMATS-SPEC 1.0.6 sections 6.8 to 6.11 and 9; lane qs's `ed5f21aa`,
 *          services/indexer/src/api/pot-shapes-formats.ts): a race (each subject's target, its earliest touch and the touches it
 *          replaced, the book's hold and close), when (the target, the period boundaries and the recorded crossing's
 *          interval), how many (the direction, M in bps, the count ranges' edges, each subject's change and whether it met the
 *          condition, the count) and a ranking (the direction and each subject's change). Every part is optional and nullable and
 *          an odd one is `null`, so an older or newer indexer never fails a page; `view` is `null` for any other format and for a
 *          pot whose opening the indexer cannot verify. Integers are decimal strings, times Unix seconds as decimal strings.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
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
 * A typed guess's view (Sprint 52 [PROP: lane qs serves it; `~/.cache/bt-orch/orch/s52-qw-needs-from-qs.txt`]): the guesses placed so far,
 * each entry's guess once (a decimal string in the feed's own units, public chain data, no wallet and no amount), the measured value and the
 * confirmed radius once there are, and how many entries won. Every part is optional and nullable.
 */
export const PotGuessViewSchema = z.object({
  kind: z.literal("guess"),
  guesses: lenient(z.array(Signed).max(5_000)),
  measured: lenient(Signed),
  radius: lenient(Count),
  winners: lenient(z.number().int().nonnegative()),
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
