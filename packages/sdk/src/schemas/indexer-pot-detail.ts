/**
 * Purpose: the zod schema of one pot's own route, `GET /api/v1/pots/:address` (QUESTION-FORMATS-SPEC 1.0.5 section 9; Sprint
 *          50, lane qs's `28e1ec0b`): the summary and what the pot's page adds to it (each answer's books, the records, the
 *          result, the snapshot and the settlement), every part optional and nullable so an odd value is `null` and a route
 *          answering less than the example still parses. The summary and the conventions are ./indexer-pots.ts's.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { z } from "zod";

import { PotFormatViewSchema } from "./indexer-pot-view";
import { PotSummarySchema } from "./indexer-pots";

const Count = z.string().regex(/^\d+$/, "a whole number as a decimal string");
const Signed = z.string().regex(/^-?\d+$/, "an integer as a decimal string");
const Address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "a base58 address");
const lenient = <T extends z.ZodTypeAny>(schema: T) => schema.nullable().optional().catch(null);

const Recorded = z.object({
  value: Signed,
  slot: Count,
  time: Count,
  exponent: z.number().int(),
  stale: z.boolean(),
  exponent_changed: z.boolean(),
  final: z.boolean(),
});

/** `GET /api/v1/pots/:address`: the summary and what the pot's page adds to it. */
export const PotAnswerSchema = PotSummarySchema.extend({
  as_of_slot: Count,
  chain_time: lenient(Count),
  /** Sprint 51: what a race, when, how many or a ranking adds (`null` for any other format, absent from an older indexer). */
  view: lenient(PotFormatViewSchema),
  answer_books: lenient(
    z.array(
      z.object({
        answer: z.number().int(),
        pool: Count,
        late: Count,
        turbo: Count,
        late_turbo: Count,
        weighted: Count,
        wallets: z.number().int(),
        joins: z.number().int(),
      }),
    ),
  ),
  records: lenient(
    z.array(z.object({ subject: z.number().int(), baseline: lenient(Recorded), measure: lenient(Recorded) })),
  ),
  result: lenient(
    z.object({
      state: z.string(),
      winners: z.array(z.number().int()),
      void_reason: lenient(z.string()),
      resolved_at: Count,
      resolved_slot: Count,
    }),
  ),
  snapshot: lenient(
    z.object({
      mode: z.string(),
      early_right: Count,
      early_wrong: Count,
      weighted_right: Count,
      fee: Count,
      share: Count,
      distributable: Count,
      turbo_fee: Count,
      turbo_distributable: Count,
      backstop: z.boolean(),
    }),
  ),
  settled: lenient(
    z.object({
      entries: z.number().int(),
      paid: Count,
      turbo_paid: Count,
      voucher_to_fee: Count,
      one_sided_fees: Count,
      fee_collected: lenient(Count),
      creator_share: lenient(Count),
      closed: lenient(z.object({ payer: Address, pot_rent: Count, cake_rent: Count, dust: Count })),
    }),
  ),
});
export type PotAnswer = z.infer<typeof PotAnswerSchema>;
