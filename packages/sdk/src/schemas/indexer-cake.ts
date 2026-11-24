/**
 * Purpose: the zod schema of a kind 19 campaign's Cake as the indexer serves it (`/api/v1/campaigns/:address/cake?opening=`;
 *          lane qs's Sprint 47 route, services/indexer/src/api/cake.ts on `sprint-47-qs`): what the Cake reads (its
 *          format, its subjects: source, field and key), its flags, its opening and deadline, each subject's baseline
 *          and measure as recorded (value, slot, time, exponent, the two marks `stale` and `exponent_changed`, and
 *          `final`), whether the Cake's events are complete, its result once a `CakeResolved` is stored, and whether
 *          it was released. Integers are decimal strings; a record's value may be negative (an i128).
 * Version: 0.1.0
 * Sprint:  47 (lane qw, from the reviews of lane qs's pass [ORCH 2026-11-24])
 *
 * The site's rules for it (app/features/cake/route.ts): nothing is final until the route says `final`; a voided
 * Cake's values are never its result; `complete: false` shows as incomplete.
 */
import { z } from "zod";

const Count = z.string().regex(/^\d+$/, "a whole number as a decimal string");
const Signed = z.string().regex(/^-?\d+$/, "a signed whole number as a decimal string");
const Address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "a base58 address");
const Hex32 = z.string().regex(/^[0-9a-f]{64}$/, "32 bytes in hex");

/** One record of a subject: its value, slot, time and exponent as `CakeRecorded` wrote them, and the indexer's marks. */
export const CakeRouteRecordSchema = z.object({
  value: Signed,
  slot: Count,
  time: Signed,
  exponent: z.number().int(),
  stale: z.boolean(),
  exponent_changed: z.boolean(),
  final: z.boolean(),
});

/** One subject: its source by name, its field, its key (a price's feed id in hex, any other's account) and records. */
export const CakeSubjectRouteSchema = z.object({
  source: z.string(),
  field: z.number().int(),
  key: z.union([Hex32, Address]),
  baseline: CakeRouteRecordSchema.nullable(),
  measure: CakeRouteRecordSchema.nullable(),
});

/** The Cake's result: its state, its winners (answer indexes; none on a void) and its void reason. */
export const CakeResultSchema = z.object({
  state: z.string(),
  winners: z.array(z.number().int().nonnegative()),
  void_reason: z.string().nullable(),
  resolved_at: Signed,
  resolved_slot: Count,
});

export const CakeRouteSchema = z.object({
  as_of_slot: Count,
  chain_time: Count.nullable(),
  campaign: Address,
  opening: z.number().int().nonnegative(),
  cake: Address,
  complete: z.boolean(),
  format: z.string(),
  answer_count: z.number().int().nonnegative(),
  content_hash: Hex32,
  flags: z.object({ house_demo: z.boolean(), manipulable: z.boolean(), ledger: z.boolean() }),
  opens_at: Signed,
  deadline_at: Signed,
  created_slot: Count,
  subjects: z.array(CakeSubjectRouteSchema),
  result: CakeResultSchema.nullable(),
  released: z.boolean(),
});

export type CakeRouteRecord = z.infer<typeof CakeRouteRecordSchema>;
export type CakeRoute = z.infer<typeof CakeRouteSchema>;
