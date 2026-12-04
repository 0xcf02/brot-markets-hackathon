/**
 * Purpose: the signed-bytes summary of `cake_record` (QUESTION-FORMATS-SPEC 1.0.6 sections 3.4, 5.1 and 6.8 to 6.9; Sprint 51):
 *          what each of its five `what` bytes takes after the listed accounts and says from its bytes. A baseline (0) and a
 *          measure (1): one proof or pool per subject named, read-only, in subject order. A stamp (2): the subject's own DBC
 *          curve, one per subject, read-only (a pot's only). A touch (3): exactly ONE subject, its minute `at` (a positive
 *          multiple of 60) and ONE price account, read-only: K8's proof of the first update at or after that minute (a pot's
 *          only). A Clock crossing (4): exactly ONE subject, `at` zero and NO account: the cluster's own clock is read (a pot's
 *          only). Any other `what`, and a minute on anything but a touch, is `BadInstructionData`. Each is said from the bytes,
 *          never from a page: what a record proves is what the program accepts, and nothing else is trusted.
 * Version: 0.2.0 (Sprint 53: a liveness record trusted only where the program takes it, and its sentence; 0.1.0)
 * Sprint:  51 (lane qw); 53
 */
import { AccountRole, type Address } from "@solana/kit";

import type { Cake } from "../idl/generated/accounts";
import { Format, SubjectSource } from "../idl/generated/types";
import { isCounterSource } from "../read/chain/counters";
import { firstTouchMinute } from "../read/first-minute";
import { formatUtc } from "../read/format";
import { plainRecordRefused } from "./builders/pot-record";

type Meta = { address: Address; role: AccountRole };

const bitsOf = (mask: number) => Array.from({ length: 16 }, (_, i) => i).filter((i) => ((mask >>> i) & 1) === 1);
const allReadOnly = (extra: readonly Meta[]) => extra.every((m) => m.role === AccountRole.READONLY);

/** Why the arguments or the accounts after a `cake_record`'s own are not what its `what` takes; `null` when they are. */
export function recordExtras(
  d: { what: number; subjects: number; at: bigint },
  owner: "pot" | "campaign",
  extra: readonly Meta[],
  cake?: Pick<Cake, "format" | "subjects" | "subjectCount"> & { createdAt?: bigint },
): string | null {
  if (d.what > 5) return "the program refuses these arguments (BadInstructionData)";
  if (d.what === 5 && owner === "campaign")
    return "a liveness record, which the program refuses on a kind 19 campaign's Cake (InstructionNotBuilt): only a pot's question of which gets there first takes it";
  // Sprint 53 (red team L6): a liveness record is trusted only on a pot's Cake the screen read as a race, for ONE subject the Cake has
  // (`subjectCount`) whose source is a Pyth price (`record_live::live_source`: a race on curves reads no price, `BadInstructionData`).
  if (d.what === 5 && cake === undefined)
    return "a liveness record is trusted only on a pot's Cake the screen read as one of which gets there first: the program refuses it on any other question (InstructionNotBuilt)";
  if (d.what === 5 && cake !== undefined && cake.format !== Format.Race)
    return "a liveness record belongs to a question of which gets there first: the program refuses it on any other (InstructionNotBuilt)";
  if (d.what >= 2 && owner === "campaign")
    return "a stamp, a touch or a Clock crossing, which the program refuses on a kind 19 campaign's Cake (InstructionNotBuilt): only a pot's Cake reads them";
  // Lane qp's fix round (C1): a plain baseline or measure is refused on a race (a percent race's baseline excepted) and on F9. The
  // bytes do not name the format, so it is refused here only when the screen read the pot's Cake; otherwise the sentence says it.
  if (d.what <= 1 && owner === "pot" && cake && plainRecordRefused(cake, d.what === 0 ? "baseline" : "measure"))
    return "the program refuses a plain baseline or measure on a question that records touches or a Clock crossing (BadInstructionData)";
  const named = bitsOf(d.subjects).length;
  // `record.rs::mask_in_use`: a record names at least one subject, whatever its `what` (a mask of zero is BadInstructionData, 6021).
  if (named === 0)
    return "a record names at least one subject: the program refuses a mask of zero (BadInstructionData)";
  // Sprint 54 (`record_counters::together`): a Cake that reads counters takes every subject in ONE record, and its baseline was read at
  // birth. Told only for a Cake the screen read; the bytes alone cannot say which Cake they are for.
  if (d.what <= 1 && cake !== undefined && isCounterSource(cake.subjects[0]?.source ?? -1)) {
    if (d.subjects !== 2 ** cake.subjectCount - 1)
      return `a counter Cake takes all of its ${cake.subjectCount} subjects in one record: the program refuses a record that leaves one out (RecordIncomplete)`;
    if (d.what === 0)
      return "a counter's baseline was read when the Cake was created: the program refuses another (RecordAlreadyMade)";
  }
  if (d.what === 3) {
    if (named !== 1) return "a touch names exactly one subject: the program refuses more or fewer (BadInstructionData)";
    if (d.at <= 0n || d.at % 60n !== 0n)
      return "a touch's minute is a positive whole minute: the program refuses another (BadInstructionData)";
    // The first valid minute is the first whole minute at or after the Cake's creation (`record_touch::first_minute`).
    if (owner === "pot" && cake?.createdAt !== undefined && d.at < firstTouchMinute({ createdAt: cake.createdAt }))
      return `a touch's minute is not before the first whole minute at or after the Cake's creation (${formatUtc(firstTouchMinute({ createdAt: cake.createdAt }))}): the program refuses an earlier one (RecordOutOfWindow)`;
  } else if (d.at !== 0n) return "the program refuses these arguments (BadInstructionData)";
  // Sprint 55 (`record_ledger::clock`): an R3 question's deadline record is a measure that takes NO account (the cluster's clock is read); its
  // baseline was written at birth. Told only for a Cake the screen read: the bytes alone cannot say which Cake they are for.
  if (d.what <= 1 && cake?.subjects[0]?.source === SubjectSource.Ledger) {
    if (d.what === 0)
      return "an R3 question's baseline was written when the Cake was created: the program refuses another (RecordAlreadyMade)";
    if (d.subjects !== 2 ** cake.subjectCount - 1)
      return `an R3 question takes all of its ${cake.subjectCount} subjects in one record: the program refuses a record that leaves one out (RecordIncomplete)`;
    return extra.length === 0
      ? null
      : "the deadline's record of an R3 question takes no account after the listed ones: the cluster's own clock is read";
  }
  if (d.what === 5) {
    const subject = bitsOf(d.subjects)[0];
    if (named === 1 && subject !== undefined && cake !== undefined) {
      if (subject >= cake.subjectCount)
        return `subject ${subject} is not one of the Cake's ${cake.subjectCount}: the program refuses it (BadInstructionData)`;
      if (cake.subjects[subject]?.source !== SubjectSource.PythPrice)
        return "a liveness record proves a Pyth price's first update: the program refuses a subject on a DBC curve (BadInstructionData)";
    }
    return named === 1 && d.at === 0n && extra.length === 1 && allReadOnly(extra)
      ? null
      : "a liveness record names exactly one subject, no minute, and takes the one price account that proves it, read-only, after the listed accounts (BadInstructionData)";
  }
  if (d.what === 4)
    return named === 1 && extra.length === 0
      ? null
      : "a Clock crossing names exactly one subject and takes no account: the cluster's own clock is read";
  if (d.what === 3)
    return extra.length === 1 && allReadOnly(extra)
      ? null
      : "a touch takes the one price account of its minute, read-only, after the listed accounts";
  return extra.length === named && allReadOnly(extra)
    ? null
    : "a record takes one proof, pool or curve per subject named, read-only, in subject order, after the listed accounts";
}

/** The record in words, from its bytes; `whose` is "pot" or "campaign", `from` the accounts after the listed ones. */
export function recordText(
  d: { what: number; subjects: number; at: bigint },
  cake: string,
  whose: string,
  owner: string,
  extra: readonly Meta[],
  ledger = false,
): string {
  const named = bitsOf(d.subjects).join(", ");
  const from = extra.map((m) => m.address).join(", ");
  const of = `of the Cake ${cake} (${whose} ${owner})`;
  // Sprint 55: a measure with no account is an R3 question's deadline record, said so only for a Cake the screen read as one (`recordExtras`
  // trusts it only on such a Cake; for any other the line is not trusted and says what the bytes ask).
  if (d.what === 1 && extra.length === 0 && ledger)
    return `Record the deadline's own slot and time ${of}, read from the cluster's clock (no account is passed): it fixes the last slot Brot counts for the question, so the program accepts it only from the deadline until a counter grace after it, once, for every subject at once; it writes no total, the poster's post does`;
  if (d.what === 3)
    return `Record that subject ${named} ${of} reached its target at ${formatUtc(d.at)}, proved by the price account ${from}: the program accepts it only as the first price update at or after that minute, fresh within a minute, in the subject's own scale and at or past its target, no earlier than the first whole minute at or after the Cake's creation, while the question's book is open, and refuses a later minute than one already recorded`;
  if (d.what === 5)
    return `Record that the price feed of subject ${named} ${of} was alive at the deadline, proved by the price account ${from}: the program accepts it only as the feed's first update at or after the deadline, once for the subject, from the deadline to the end of the price grace, and on a percent question only after the subject's baseline is recorded; it writes no touch and no price; when no touch decides the question, a first update more than a minute after the deadline, or in another scale, is a technical failure that gives everything back, and the question pays "none" only when every price subject has one`;
  if (d.what === 4)
    return `Record the Clock's crossing for subject ${named} ${of}, read from the cluster's own clock (no account is passed): the program accepts it only once the clock has passed the question's target, inside its window, and each record is written once`;
  if (d.what === 2)
    return `Record the stamp of subject ${named} ${of} from the Meteora DBC curve ${from}: the curve's own graduation time, read from its account, which the program records only at or before the question's deadline`;
  return `Record the ${d.what === 0 ? "baseline" : "measure"} of subject ${named} ${of} from ${from}: each record is written once, inside its window${whose === "pot" ? "; the program refuses it on a question that records touches or a Clock crossing (a percent question's baseline excepted)" : ""}`;
}
