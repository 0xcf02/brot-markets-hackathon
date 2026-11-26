/**
 * Purpose: F9's crossing as the keeper reads it (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.9; Sprint 51, lane qs), pure,
 *          held to lane qp's interface `aa93f908` (section 4, `cake_record` `what` 4): a pot on the Clock has ONE subject
 *          (`source` Clock), `field` 0 the crossing of slot N (N in `content.threshold`) and `field` 1 the start of epoch N
 *          (`content.epochStart`); the crossing is recorded in the first slot at or past N (a late read, more than 150 slots
 *          after N, whose widened interval touches a boundary the narrow one does not voids the question, so the keeper aims its
 *          read), or anywhere in epoch N, and only while the Clock is at or before `deadline_at + counter_grace_secs`. A recorded
 *          crossing is the Cake's `info_at` (not zero). `crossingSubject` gives the five facts kind 9's duties read of a
 *          campaign (clock-rules.ts, clock-aim.ts), so the same timers aim this read: that code reads a target, a deadline and a
 *          kind only, which is all this stands in for. A recorded crossing is the subject's measure record (`pot_when.rs`).
 * Version: 0.1.0
 * Sprint:  51 (lane qs: F9)
 */
import { CakeState, Format, ReaderKind, SubjectSource, type Campaign, type Cake, type ChainTime } from "@brot/sdk/read";

import { bit, MEASURE } from "./cake-rules";
import { CLOCK_SYSVAR, EPOCH_SCHEDULE_SYSVAR } from "./clock-rules";

export type Crossing = { subject: number; kind: "slot" | "epoch"; n: bigint };
/** `none`: not an F9 on the Clock; `done`: recorded; `later`/`due`: before and inside its window; `lapsed`: past it. */
export type CrossingState = "none" | "later" | "due" | "lapsed" | "done";

/** What the Cake asks: the subject, and slot N or epoch N; null for any other Cake. */
export function crossingOf(cake: Cake): Crossing | null {
  if (cake.format !== Format.When || cake.state !== CakeState.Open) return null;
  const i = cake.subjects.findIndex((s, k) => k < cake.subjectCount && s.source === SubjectSource.Clock);
  if (i < 0) return null;
  return cake.subjects[i]!.field === 1
    ? { subject: i, kind: "epoch", n: cake.content.epochStart }
    : { subject: i, kind: "slot", n: cake.content.threshold };
}

/** Where the crossing's window stands on `chain`. */
export function crossingState(cake: Cake, chain: ChainTime): CrossingState {
  const c = crossingOf(cake);
  if (c === null) return "none";
  if (Math.floor(cake.recorded / bit(0, MEASURE)) % 2 === 1) return "done"; // the crossing is the subject's measure record
  // An epoch's record is taken for the whole of epoch N, with no time bound (`record_clock.rs`, `epoch_window`): the keeper
  // gives it up only when the epoch is over. A slot's is taken until `deadline_at` plus the counter grace (`slot_window`).
  if (c.kind === "epoch") return chain.epoch > c.n ? "lapsed" : chain.epoch === c.n ? "due" : "later";
  if (chain.unixTimestamp > cake.content.deadlineAt + BigInt(cake.counterGraceSecs)) return "lapsed";
  return chain.slot >= c.n ? "due" : "later";
}

/** The five fields of a campaign kind 9's timers read, for this question (`clock-aim.ts`, `clock-rules.ts`). */
export function crossingSubject(
  cake: Cake,
): Pick<Campaign, "kind" | "metricAccount" | "target" | "epoch" | "deadlineAt"> | null {
  const c = crossingOf(cake);
  if (c === null) return null;
  return {
    kind: ReaderKind.ClockAtLeast,
    metricAccount: c.kind === "epoch" ? EPOCH_SCHEDULE_SYSVAR : CLOCK_SYSVAR,
    target: c.n,
    epoch: c.kind === "epoch" ? c.n : 0n,
    // One second short: kind 9's timers act once the Clock is PAST the deadline, the program says "not by" AT it.
    deadlineAt: cake.content.deadlineAt - 1n,
    // Where the program stops taking the record (clock-aim.ts's `stillMatters` keeps the short retries until then).
    ...(c.kind === "epoch"
      ? { windowEndEpoch: c.n }
      : { windowEndAt: cake.content.deadlineAt + BigInt(cake.counterGraceSecs) }),
  } as never;
}
