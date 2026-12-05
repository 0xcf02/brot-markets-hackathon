/**
 * Purpose: a pot's records (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 5.1 and 6.5; Sprint 50), built over `buildCakeRecord` with
 *          the pot's Cake and each subject's proof account chosen from the Cake itself: a price subject takes the proof the
 *          caller passes (K8's proof of that price at its moment), a Clock subject takes the Clock sysvar (the baseline is the
 *          start of epoch E read in E, the measure epoch E's average slot time read in E + 1) and nothing else, and a level
 *          format on a price (F5) has no baseline: the program refuses one (`BadInstructionData`), so the builder refuses it
 *          first. The keeper and the site build every pot record with this. The devnet build's instructions only.
 * Version: 0.1.0
 * Sprint:  50 (lane qw: F5 in the SDK)
 */
import type { Address, Instruction } from "@solana/kit";

import type { Cake } from "../../idl/generated/accounts";
import { Format, SubjectSource } from "../../idl/generated/types";
import { usedSubjects } from "../../read/cake";
import { CLOCK_SYSVAR_ID } from "../../read/constants";
import { firstTouchMinute } from "../../read/first-minute";
import { buildCakeRecord, type CakeRecordWhat } from "./cake";

/** Whether the Cake is a level format on a price (F5 on a Pyth price): its exponent is written at birth, it has no baseline. */
export const isLevelOnPrice = (cake: Pick<Cake, "format" | "subjects" | "subjectCount">): boolean =>
  cake.format === Format.Ranges && usedSubjects(cake)[0]?.source === SubjectSource.PythPrice;

/**
 * `record_new::plain_allowed`: a plain price record (a baseline or a measure) is refused (`BadInstructionData`) on a race, except a
 * percent race's baseline, and on every F9 Cake: a touch is the only measure a race has and a crossing the only one F9 has (lane qp's
 * fix round, C1). A stamp is its own record and is never plain.
 */
export function plainRecordRefused(
  cake: Pick<Cake, "format" | "subjects" | "subjectCount">,
  what: "baseline" | "measure",
): boolean {
  if (cake.format === Format.When) return true;
  if (cake.format !== Format.Race) return false;
  const first = usedSubjects(cake)[0];
  const percent = first?.source === SubjectSource.PythPrice && first.field === 1;
  return !(what === "baseline" && percent);
}

/**
 * `cake_record` for pot `pot` whose Cake is `cake`: `subjects` (default every subject in use, in order) at `what`; `proofs`
 * are the price subjects' proofs in subject order (a Clock subject takes none: the Clock sysvar is passed).
 */
export async function buildPotRecord(a: {
  pot: Address;
  cake: Pick<Cake, "format" | "subjects" | "subjectCount"> & { createdAt?: bigint };
  what: CakeRecordWhat;
  subjects?: readonly number[];
  proofs?: readonly Address[];
  /** A touch's minute (Unix seconds, a whole minute). */
  at?: bigint;
}): Promise<Instruction> {
  if (a.what === "baseline" && isLevelOnPrice(a.cake))
    throw new RangeError("a ranges question on a price has no baseline: its exponent is written at its opening");
  if ((a.what === "baseline" || a.what === "measure") && plainRecordRefused(a.cake, a.what))
    throw new RangeError(
      "a plain baseline or measure is refused on a question that records touches or a Clock crossing (BadInstructionData)",
    );
  const used = usedSubjects(a.cake);
  const named = [...(a.subjects ?? used.map((_, i) => i))];
  const proofs = [...(a.proofs ?? [])];
  if (a.what === "crossing") {
    // The Clock's crossing reads the cluster's own clock: its one subject is the Clock and no account follows (spec 4).
    if (named.length !== 1 || used[named[0]!]?.source !== SubjectSource.Clock)
      throw new RangeError("a Clock crossing names the one Clock subject");
    if (proofs.length > 0) throw new RangeError("a Clock crossing takes no account");
    return buildCakeRecord({ owner: a.pot, pot: true, what: a.what, subjects: named, accounts: [] });
  }
  if (a.what === "touch") {
    // A touch is one price subject's proof at a whole minute.
    if (named.length !== 1 || used[named[0]!]?.source !== SubjectSource.PythPrice)
      throw new RangeError("a touch names exactly one price subject");
    if (proofs.length !== 1) throw new RangeError("a touch takes the one proof account of its minute");
    // The first valid minute is the first whole minute at or after the Cake's creation (`record_touch::first_minute`).
    if (
      a.cake.createdAt !== undefined &&
      a.at !== undefined &&
      a.at < firstTouchMinute({ createdAt: a.cake.createdAt })
    )
      throw new RangeError(
        "a touch's minute is not before the first whole minute at or after the Cake's creation (RecordOutOfWindow)",
      );
    return buildCakeRecord({
      owner: a.pot,
      pot: true,
      what: a.what,
      subjects: named,
      accounts: proofs,
      ...(a.at === undefined ? {} : { at: a.at }),
    });
  }
  const accounts = named.map((i) => {
    const subject = used[i];
    if (subject === undefined) throw new RangeError(`the Cake has no subject ${i}`);
    if (subject.source === SubjectSource.Clock) return CLOCK_SYSVAR_ID;
    const proof = proofs.shift();
    if (proof === undefined) throw new RangeError(`subject ${i} needs its proof account`);
    return proof;
  });
  if (proofs.length > 0) throw new RangeError("a proof was passed for a subject that takes none");
  return buildCakeRecord({ owner: a.pot, pot: true, what: a.what, subjects: named, accounts });
}
