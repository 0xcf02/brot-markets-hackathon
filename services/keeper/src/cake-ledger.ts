/**
 * Purpose: an R3 Cake as the keeper reads it (QUESTION-FORMATS-SPEC 1.0.8 section 8.3; Sprint 55's `cakes/record_ledger.rs` and
 *          `ledger_outcome.rs`, Sprint 56's duty): the two things an R3 Cake lacks, in order, are the deadline's Clock record and the
 *          poster's post. The keeper makes the first and never the second (the poster is a key apart from every role, and the post is
 *          the count's own word, `ledger_post`). A Cake with a ledger subject is missing, for each subject whose measure bit is not set:
 *          before the deadline, nothing due (`later`); from the deadline to the last second before `deadline + counter_grace_secs`
 *          with the Clock record not made, the record is `due`; with it made, the post is `later` until `deadline + price_grace_secs`
 *          (that instant included); either window passed, `lapsed`, which the program resolves as `MissedWindow` (the SDK's
 *          `ledgerLapsed`, held to `ledger_outcome.rs`'s `lapsed`). Baselines are written at birth and never missing.
 * Version: 0.1.0
 * Sprint:  56 (lane qc: the keeper makes R3's deadline Clock record)
 */
import { SubjectSource, ledgerClockMade, ledgerLapsed, type Cake } from "@brot/sdk/read";

import { MEASURE, bit, type Missing, type Window } from "./cake-rules";

/** A Cake whose first subject reads the ledger (source 13): R3's (every subject of one is a ledger subject). */
export const isLedgerCake = (cake: Pick<Cake, "subjects" | "subjectCount">): boolean =>
  cake.subjectCount > 0 && cake.subjects[0]?.source === SubjectSource.Ledger;

/** The records of an R3 Cake that are not made, with the window each stands in (module documentation). */
export function ledgerMissing(cake: Cake, now: bigint): Missing[] {
  const at = cake.content.deadlineAt;
  const made = ledgerClockMade(cake);
  const lastAt = made ? at + BigInt(cake.priceGraceSecs) : at + BigInt(cake.counterGraceSecs) - 1n;
  const window: Window = ledgerLapsed(cake, now) ? "lapsed" : now >= at && !made ? "due" : "later";
  const out: Missing[] = [];
  for (let i = 0; i < Math.min(cake.subjectCount, cake.subjects.length); i++) {
    if (Math.floor(cake.recorded / bit(i, MEASURE)) % 2 === 1) continue; // posted
    out.push({ subject: i, what: MEASURE, source: SubjectSource.Ledger, window, at, lastAt });
  }
  return out;
}
