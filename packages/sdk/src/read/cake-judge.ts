/**
 * Purpose: the void `cake_resolve` would record on a Cake now (instructions/cakes/outcome.rs `judge` and `lapsed`,
 *          QUESTION-FORMATS-SPEC 1.0.3 section 3.4), for the cancel line (the fix round's item 8): a voided Cake's
 *          reason; on an open one, in `judge`'s order, the 30-day backstop (`MissedWindow`), a stale price record
 *          (`StaleFeed`), a changed exponent (`ExponentChanged`), and a record whose window has lapsed (a price's grace
 *          after its moment, a pool's epoch passed: `MissedWindow`). `null` when it gives no void it can tell yet.
 * Version: 0.1.0
 * Sprint:  47 (lane qw, the fix round; tests/sdk/rust-bodies-pinned-47.ts pins `judge` and `lapsed`)
 *
 * `judge`'s last arm (every record made, a ratio no value: `UnreadableAccount`) is not mirrored: it is an outside cause,
 * which keeps the fee either way, so the cancel line never depends on it.
 */
import type { Cake } from "../idl/generated/accounts";
import { CakeState, SubjectSource, VoidReason } from "../idl/generated/types";
import { cakeMarks, hasBit, recordBit, usedSubjects } from "./cake";

/** `CAKE_RESOLVE_LIMIT_SECS` (constants/questions.rs): 30 days after the deadline, the backstop voids. */
export const CAKE_RESOLVE_LIMIT_SECS = 2_592_000n;

type Judged = Pick<
  Cake,
  "state" | "voidReason" | "reserved" | "content" | "subjects" | "subjectCount" | "recorded" | "priceGraceSecs"
>;

/** `lapsed`: whether a missing record's window has passed at `now`, in `epoch`. */
export function cakeLapsed(cake: Judged, source: number, what: "baseline" | "measure", now: bigint, epoch: bigint) {
  if (source === SubjectSource.PythPrice) {
    const at = what === "baseline" ? cake.content.opensAt : cake.content.deadlineAt;
    return now > at + BigInt(cake.priceGraceSecs);
  }
  return epoch > (what === "baseline" ? cake.content.epochStart : cake.content.epochEnd);
}

/** The void the Cake gives its campaign if resolved at `now` in `epoch`, or `null` (`judge`'s void arms). */
export function cakeVoidNow(cake: Judged, now: bigint, epoch: bigint): VoidReason | null {
  if (cake.state === CakeState.Void) return cake.voidReason;
  if (cake.state !== CakeState.Open) return null;
  if (now > cake.content.deadlineAt + CAKE_RESOLVE_LIMIT_SECS) return VoidReason.MissedWindow;
  const marks = cakeMarks(cake);
  if (marks.stale !== 0) return VoidReason.StaleFeed;
  if (marks.exponentChanged !== 0) return VoidReason.ExponentChanged;
  for (const [i, s] of usedSubjects(cake).entries()) {
    for (const what of ["baseline", "measure"] as const) {
      if (hasBit(cake.recorded, recordBit(i, what))) continue;
      if (cakeLapsed(cake, s.source, what, now, epoch)) return VoidReason.MissedWindow;
    }
  }
  return null;
}
