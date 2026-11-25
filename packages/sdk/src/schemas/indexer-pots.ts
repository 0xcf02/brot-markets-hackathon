/**
 * Purpose: the zod schemas of a pot's four indexer routes (QUESTION-FORMATS-SPEC 1.0.5 sections 7.2 to 7.9 and 9; Sprint 50,
 *          lane qs's `28e1ec0b`, services/indexer/src/api/pot-shapes.ts and pot-shapes-detail.ts on `sprint-50-qs`): one pot
 *          (`GET /api/v1/pots/:address?opening=`), the open and closed lists (`GET /api/v1/pots?closed=&limit=&offset=`), a
 *          wallet's rows (`GET /api/v1/wallets/:address/pot-entries`) and one shared win (`GET /api/v1/pot-wins/:key`). Each
 *          field the page or a list does not need to be exact is optional and nullable, and an odd value parses as `null`,
 *          so an older or newer indexer never fails a page: the names, the answers' books, the records, the snapshot and the
 *          settlement. Integers are decimal strings, times Unix seconds as decimal strings, addresses base58. The conventions
 *          are indexer.ts's. It only adds to TP §6.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { z } from "zod";

const Count = z.string().regex(/^\d+$/, "a whole number as a decimal string");
const Signed = z.string().regex(/^-?\d+$/, "an integer as a decimal string");
const Address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "a base58 address");
const lenient = <T extends z.ZodTypeAny>(schema: T) => schema.nullable().optional().catch(null);

/** What the indexer calls a pot's phase: its events', not the program's status. */
export const PotPhaseSchema = z.enum(["open", "in_review", "contested", "final", "settling", "closed"]);

/** One answer's name as the indexer rebuilt it: a subject, "none", a range between two bounds, or unknown. */
export const PotAnswerNameSchema = z.object({
  index: z.number().int().min(0).max(7),
  kind: z.enum(["subject", "none", "range", "unknown"]).catch("unknown"),
  subject: z.number().int().nullable().optional().catch(null),
  low: lenient(Signed),
  high: lenient(Signed),
});

/** What names a pot's question without a second request. */
export const PotNamesSchema = z.object({
  format: z.string(),
  answer_count: z.number().int().min(0).max(8),
  deadline_at: Count,
  subjects: z
    .array(
      z.object({
        source: z.string(),
        field: z.number().int().catch(0),
        key: lenient(z.string()),
        group: lenient(z.number().int()),
      }),
    )
    .catch([]),
  order_desc: lenient(z.boolean()),
  unit: lenient(z.enum(["price", "ms", "lamports", "count"])),
  exponent: lenient(z.number().int()),
  epochs: lenient(z.object({ start: Count, end: Count })),
  answers: z.array(PotAnswerNameSchema),
});
export type PotNames = z.infer<typeof PotNamesSchema>;

/** The pot in a list, and the top of its own route. */
export const PotSummarySchema = z.object({
  pot: Address,
  opening: z.number().int().min(1),
  cake: Address,
  complete: z.boolean().catch(false),
  /** `null` or absent is "maybe a demonstration": no win notice, no share card. */
  house_demo: z.boolean().nullable().optional().catch(null),
  origin: z.string(),
  tier: z.string(),
  currency: z.string(),
  creator: Address,
  opens_at: Count,
  entries_close_at: Count,
  deadline_at: Count,
  phase: PotPhaseSchema,
  cancelled: z.boolean().catch(false),
  void_reason: lenient(z.string()),
  settle_mode: lenient(z.string()),
  winners: lenient(z.array(z.number().int().min(0).max(7))),
  wallets: z.number().int().min(0).catch(0),
  prize_lamports: Count,
  resolved_at: lenient(Count),
  closed_at: lenient(Count),
  closed_slot: lenient(Count),
  /** Absent from an older indexer, or one that could not rebuild the question: the page names the answers from the Cake. */
  names: lenient(PotNamesSchema),
  pools: z.array(Count),
});
export type PotSummary = z.infer<typeof PotSummarySchema>;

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

/** `GET /api/v1/pots?closed=`: one page of summaries. */
export const PotListSchema = z.object({ items: z.array(PotSummarySchema) }).passthrough();

/** One wallet's money on one answer of a pot. */
export const PotWalletAnswerSchema = z.object({
  answer: z.number().int().min(0).max(7),
  amount: Count,
  turbo: Count,
  joins: z.number().int(),
  paid: lenient(Count),
  turbo_paid: lenient(Count),
  net: lenient(Signed),
});

/** `GET /api/v1/wallets/:address/pot-entries`, one row: a wallet's own money and results, public chain data. */
export const PotWalletRowSchema = z.object({
  pot: Address,
  opening: z.number().int().min(1),
  phase: PotPhaseSchema,
  cancelled: z.boolean().catch(false),
  settle_mode: lenient(z.string()),
  void_reason: lenient(z.string()),
  winners: lenient(z.array(z.number().int())),
  house_demo: z.boolean().nullable().optional().catch(null),
  currency: z.string(),
  answers: z.array(PotWalletAnswerSchema),
  put_in: Count,
  received: Count,
  net: lenient(Signed),
  settled: z.boolean().catch(false),
  first_slot: Count,
  last_slot: Count,
  names: lenient(PotNamesSchema),
});
export type PotWalletRow = z.infer<typeof PotWalletRowSchema>;

/** `GET /api/v1/pot-wins/:key`: one shared win. */
export const PotWinSchema = z.object({
  as_of_slot: Count,
  chain_time: lenient(Count),
  key: z.string(),
  answer: z.number().int().min(0).max(7),
  put: z.object({ amount: Count, turbo: Count, voucher: Count }),
  back: z.object({ amount: Count, turbo: Count }),
  settled_at: lenient(Count),
  pot: PotSummarySchema,
});
export type PotWin = z.infer<typeof PotWinSchema>;

/**
 * A list item that parses as a pot summary, or `null`: one odd item never fails its list. The home, My entries, My wins,
 * the Victory Screen and "Answered recently" read pots through this.
 */
export const potSummaryOf = (value: unknown): PotSummary | null => {
  const parsed = PotSummarySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};
