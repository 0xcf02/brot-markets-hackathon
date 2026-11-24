/**
 * Purpose: where a slot's crossing lies against a deadline, from the read that recorded it (QUESTION-FORMATS-SPEC 1.0.2
 *          section 3.4): the keeper's mirror of programs/brot-markets/src/readers/values/clock/crossing.rs (`place`,
 *          `place_read`) and of kind 9's verdict on a slot target (readers/clock_at_least.rs, `try_resolve`), so the
 *          second read can check a kind 9 resolution from its own `CampaignResolved` (second-check-clock.ts): nothing
 *          can read the Clock again. tests/clock-place.test.ts holds each line to the program's source. Pure.
 * Version: 0.1.0
 * Sprint:  46 (the question expansion's services, lane qs, the fix round; coordinator M-1, red team M3)
 */
import { Outcome, QUESTION_CONSTANTS as Q, VoidReason } from "@brot/sdk/read";

export type Crossing = "Before" | "After" | "Tie" | "Late" | "Stale";

/** `place`: the crossing of slot `crossing`, read at `readSlot` (at or past it) and `readAt` s, against `boundary` s. */
export function place(crossing: bigint, readSlot: bigint, readAt: bigint, boundary: bigint): Crossing {
  if (readAt <= boundary) return "Before";
  const behind = readSlot - crossing;
  if (behind < 0n) throw new RangeError("a read before its crossing");
  const edge = boundary * 1_000n;
  const earliest = (widen: bigint) => readAt * 1_000n - behind * BigInt(Q.CLOCK_MAX_SLOT_MS) * widen;
  if (earliest(1n) <= edge) return "Tie";
  if (behind > BigInt(Q.CLOCK_LATE_SLOTS) && earliest(2n) <= edge) return "Late";
  return "After";
}

/** `place_read`: past the boundary, `After` stands only within the Clock's grace (300 s); later it is `Stale`. */
export function placeRead(crossing: bigint, readSlot: bigint, readAt: bigint, boundary: bigint): Crossing {
  const placed = place(crossing, readSlot, readAt, boundary);
  return placed === "After" && readAt - boundary > BigInt(Q.COUNTER_GRACE_SECS_DEFAULT) ? "Stale" : placed;
}

export type ClockVerdict = { outcome: Outcome; voidReason: VoidReason; metLate: boolean };

/**
 * Kind 9's verdict on a slot target N with deadline D, from a read at `slot` and `unix`: not reached, NO once past D
 * (null before it: the program answers `NotYet`); reached, the crossing placed.
 */
export function slotVerdict(n: bigint, deadline: bigint, slot: bigint, unix: bigint): ClockVerdict | null {
  const none = VoidReason.None;
  if (slot < n) return unix > deadline ? { outcome: Outcome.No, voidReason: none, metLate: false } : null;
  const crossing = placeRead(n, slot, unix, deadline);
  if (crossing === "Before") return { outcome: Outcome.Yes, voidReason: none, metLate: false };
  if (crossing === "After") return { outcome: Outcome.No, voidReason: none, metLate: true };
  return { outcome: Outcome.Void, voidReason: VoidReason.MissedWindow, metLate: false };
}
