/**
 * Purpose: `cake_record` (60), built by the Codama client from the Shank IDL (split from ./cake.ts in Sprint 51's fix round): the five
 *          things it records (a baseline, a measure, a DBC curve's stamp, a race's touch, the Clock's crossing), the `what` byte of each,
 *          the subjects' mask and the builder, which checks only the shape of what it is given (A-10). It also serves a pot's Cake.
 * Version: 0.1.0
 * Sprint:  47 (lane qw); 51
 */
import { AccountRole, type Address, type Instruction } from "@solana/kit";

import { getCakeRecordInstruction } from "../../idl/generated/instructions";
import { cakeAddress, potCakeAddress } from "../../read/pdas-questions";
import { withAccounts } from "./token-tail";

const readonly = (address: Address) => ({ address, role: AccountRole.READONLY });

/** A Cake's subjects and the bits a record names (section 4.1: at most 10; the mask is a u16). */
export const CAKE_MAX_SUBJECTS = 10;

/**
 * What `cake_record` records: a subject's baseline (0), its measure (1), a DBC curve's stamp (2: the subject's own
 * `VirtualPool`, its `finish_curve_timestamp` recorded as its measure), a race's touch (3: K8's proof of a price at a whole
 * minute, `at`, whose price is at or past the subject's target), the Clock's crossing (4: the cluster's own clock, no account) or a
 * race's LIVENESS at its deadline (5, Sprint 52 part B: K8's proof of one Pyth price subject's first update at or after the deadline,
 * `at` zero; it writes three masks in the Cake's reserve and no record, and "none" is paid only when every price subject has one).
 */
export type CakeRecordWhat = "baseline" | "measure" | "stamp" | "touch" | "crossing" | "liveness";

/** The `what` byte of each word, as the program reads it. */
export const CAKE_RECORD_WHAT: Record<CakeRecordWhat, number> = {
  baseline: 0,
  measure: 1,
  stamp: 2,
  touch: 3,
  crossing: 4,
  liveness: 5,
};

/** The u16 mask of the subjects named, bit `i` for subject `i`. */
export function subjectMask(subjects: readonly number[]): number {
  let mask = 0;
  for (const i of subjects) {
    if (!Number.isInteger(i) || i < 0 || i >= CAKE_MAX_SUBJECTS) throw new RangeError("a subject is 0 to 9");
    mask |= 1 << i;
  }
  return mask;
}

/**
 * `cake_record`: top level only (`CakeNotTopLevel`); the campaign's Cake, the campaign (writable, not written), and one
 * account per subject named, in subject order: K8's proof of a price at its moment, or the stake pool in its epoch.
 */
export async function buildCakeRecord(a: {
  /** The kind 19 campaign that holds the Cake, or the pot (with `pot: true`). */
  owner: Address;
  /** The owner is a pot: its Cake lies at `["pot_cake", pot]`, a campaign's at `["cake", campaign]`. */
  pot?: boolean;
  what: CakeRecordWhat;
  /** The subjects recorded, each once, in ascending order; a touch and a crossing name exactly one. */
  subjects: readonly number[];
  /** One proof or pool per subject, in the same order; a touch's one price account; a crossing's none. */
  accounts: readonly Address[];
  /** A touch's minute T (Unix seconds, a whole minute); zero for everything else. */
  at?: bigint;
}): Promise<Instruction> {
  const sorted = [...a.subjects].sort((x, y) => x - y);
  if (sorted.length === 0 || sorted.some((s, i) => s !== a.subjects[i] || s === sorted[i - 1]))
    throw new RangeError("name each subject once, in ascending order");
  const at = a.at ?? 0n;
  if (a.what === "touch") {
    if (a.subjects.length !== 1) throw new RangeError("a touch names exactly one subject");
    if (at <= 0n || at % 60n !== 0n)
      throw new RangeError("a touch's minute is a positive whole minute (a multiple of 60)");
  } else if (at !== 0n) throw new RangeError("only a touch names a minute");
  if (a.what === "liveness") {
    if (a.subjects.length !== 1) throw new RangeError("a liveness record names exactly one subject");
    if (a.accounts.length !== 1) throw new RangeError("a liveness record takes the one price account that proves it");
  }
  if (a.what === "crossing") {
    if (a.subjects.length !== 1) throw new RangeError("a Clock crossing names exactly one subject");
    if (a.accounts.length !== 0)
      throw new RangeError("a Clock crossing takes no account: the cluster's own clock is read");
  } else if (a.accounts.length !== a.subjects.length) throw new RangeError("one proof or pool per subject named");
  const ix = getCakeRecordInstruction({
    cake: await (a.pot ? potCakeAddress : cakeAddress)(a.owner),
    owner: a.owner,
    what: CAKE_RECORD_WHAT[a.what],
    subjects: subjectMask(a.subjects),
    at,
  });
  return withAccounts(ix, a.accounts.map(readonly));
}

/**
 * A counter Cake's measure record (Sprint 54, `record_counters.rs`): every subject in ONE record, at one slot, so the mask names all of
 * them (`RecordIncomplete` for any other), each subject's own pool or vault after the listed slots in subject order, inside `[deadline_at,
 * deadline_at + counter_grace_secs)` (300 s by default) and once. A fallen or unreadable pool fails the whole record: nothing is written.
 */
export function buildCounterRecord(a: {
  owner: Address;
  pot?: boolean;
  /** Each subject's pool or vault, in subject order: one per subject the Cake reads. */
  pools: readonly Address[];
}): Promise<Instruction> {
  return buildCakeRecord({
    owner: a.owner,
    pot: a.pot,
    what: "measure",
    subjects: a.pools.map((_, i) => i),
    accounts: a.pools,
  });
}
