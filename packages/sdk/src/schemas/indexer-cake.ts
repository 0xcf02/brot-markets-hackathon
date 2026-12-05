/**
 * Purpose: the zod schema of a kind 19 campaign's Cake as the indexer serves it (`/api/v1/campaigns/:address/cake?opening=`;
 *          lane qs's Sprint 47 route, services/indexer/src/api/cake.ts on `sprint-47-qs`): what the Cake reads (its
 *          format, its subjects: source, field and key), its flags, its opening and deadline, each subject's baseline
 *          and measure as recorded (value, slot, time, exponent, the two marks `stale` and `exponent_changed`, and
 *          `final`), whether the Cake's events are complete, its result once a `CakeResolved` is stored, and whether
 *          it was released. Integers are decimal strings; a record's value may be negative (an i128). Since Sprint 48
 *          (lane qs's `47a3fcd1`), what the creating `cake_create` signed, served only when it rebuilds the Cake's content
 *          hash and `null` otherwise: each subject's duel `group`, `order_desc`, F2's `line` with its unit (`bps` of a
 *          rate's change, `lamports` of pool sizes' growth; `null` on a duel) and a pool question's `epochs` (E0, E1;
 *          `null` on prices). Each is optional too, so an indexer older than Sprint 48 still parses; a group past 1 or
 *          a unit the site does not know parses, and the site names nothing from it (the diff audit's L3).
 *          Since Sprint 49 (lane qs, `9ed8963c`) the naming part of this route rides on list items as `cake`
 *          (`CakeNamesSchema`): closed campaigns, a wallet's entries, the openings and the read API's live campaigns.
 * Version: 0.3.0 (Sprint 49: `CakeNamesSchema`; 0.2.1, Sprint 48's fix round: any group, any unit; 0.2.0, Sprint 48: `group`, `order_desc`, `line`,
 *          `epochs`; 0.1.0)
 * Sprint:  47 (lane qw, from the reviews of lane qs's pass [ORCH 2026-11-24]); 48; 49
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
  /** A duel's side, 0 for A and 1 for B (0 on F2); null when the content was not rebuilt, absent before Sprint 48. */
  group: z.number().int().nonnegative().nullable().optional(),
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
  /** F3: group 0's change must be the lower one. Null when the content was not rebuilt; absent before Sprint 48. */
  order_desc: z.boolean().nullable().optional(),
  /** F2's line in its unit: bps of a rate's change, or lamports of summed growth. Null on a duel. */
  line: z.object({ value: Signed, unit: z.string() }).nullable().optional(),
  /** A pool question's E0 and E1. Null on prices. */
  epochs: z.object({ start: Count, end: Count }).nullable().optional(),
  created_slot: Count,
  subjects: z.array(CakeSubjectRouteSchema),
  result: CakeResultSchema.nullable(),
  released: z.boolean(),
});

/**
 * Sprint 49: what names a kind 19 campaign on a list item, the Cake route's naming fields under the same names
 * (services/indexer/src/api/cake-names.ts): `null` on every other kind and when the indexer cannot tell. `group`,
 * `order_desc`, `line` and `epochs` are null when the content was not rebuilt; a group past 1 or a unit the site does
 * not know parses, and the site names nothing from it.
 */
export const CakeNamesSchema = z.object({
  format: z.string(),
  deadline_at: Signed,
  subjects: z
    .array(
      z.object({
        source: z.string(),
        field: z.number().int().optional(),
        key: z.union([Hex32, Address]),
        group: z.number().int().nonnegative().nullable().optional(),
      }),
    )
    .max(10),
  order_desc: z.boolean().nullable().optional(),
  line: z.object({ value: Signed, unit: z.string() }).nullable().optional(),
  epochs: z.object({ start: Count, end: Count }).nullable().optional(),
});

export type CakeNames = z.infer<typeof CakeNamesSchema>;
/** A list item's `cake`: optional and nullable, and `null` for a shape this schema does not know, never a failed page. */
export const CakeItemSchema = CakeNamesSchema.nullable().optional().catch(null);
export type CakeRouteRecord = z.infer<typeof CakeRouteRecordSchema>;
export type CakeRoute = z.infer<typeof CakeRouteSchema>;
