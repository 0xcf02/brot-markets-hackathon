/**
 * Purpose: when the program can decide a kind 9 (`ClockAtLeast`) or kind 10 (`StakeShareAtLeast`) campaign, as the
 *          keeper reads it (QUESTION-FORMATS-SPEC 1.0.2 sections 3.3 and 3.4; Sprint 46, lane qs): the slot whose
 *          crossing decides it, whether `try_resolve` would answer anything but `NotYet` on a Clock reading, and how
 *          long until it would, at a measured slot time. Mirrors programs/brot-markets/src/readers/clock_at_least.rs
 *          (`stored_target`, `try_resolve`), readers/stake_share.rs (`try_resolve`), readers/shared.rs
 *          (`after_deadline`) and readers/values/clock/schedule.rs (`COMPILED_SCHEDULE`); tests/clock-rules.test.ts
 *          holds each line to that source. Pure.
 * Version: 0.1.0
 * Sprint:  46 (the question expansion's services, lane qs)
 *
 * The SDK's join lock (`outcomeKnowable`) is not the program's resolution rule for these kinds: kind 9's lock also
 * closes joins once the program's two paces decide the answer (`decided_by_pace`), while `try_resolve` still answers
 * `NotYet` until the Clock reaches the target or passes the deadline. So the keeper reads this rule, not the lock, and
 * never simulates a campaign the program would answer `NotYet` for.
 *
 * The epoch arithmetic is the cluster's schedule as the program counts it for these kinds: 432,000 slots an epoch, no
 * warmup, the first normal slot 0 [FD 2026-11-23, D1: devnet's EpochSchedule sysvar says 8,192, its bank 432,000];
 * mainnet's sysvar holds the same numbers. The keeper never reads the sysvar.
 */
import { ReaderKind, type Campaign, type ChainTime } from "@brot/sdk/read";

/** The Clock sysvar (a kind 9 target in slots) and the EpochSchedule sysvar (a kind 9 target in epochs). */
export const CLOCK_SYSVAR = "SysvarC1ock11111111111111111111111111111111";
export const EPOCH_SCHEDULE_SYSVAR = "SysvarEpochSchedu1e111111111111111111111111";
/** `COMPILED_SCHEDULE.slots_per_epoch`: an epoch's first slot is `epoch × 432,000` (no warmup, first normal slot 0). */
export const SLOTS_PER_EPOCH = 432_000n;

const U64_MAX = 2n ** 64n - 1n;

/** The first slot of `epoch` on the cluster's schedule. */
export const firstSlotOf = (epoch: bigint): bigint => epoch * SLOTS_PER_EPOCH;

/** A kind the Clock decides: 9 (a slot or an epoch) and 10 (the measured epoch). */
export const isClockKind = (kind: number): boolean =>
  kind === ReaderKind.ClockAtLeast || kind === ReaderKind.StakeShareAtLeast;

/** What decides a campaign: the crossing's slot, and whether the Clock's epoch (not its slot) says it is reached. */
export type ClockTarget = { slot: bigint; epoch: bigint | null };

/**
 * Kind 9: the slot N on the Clock sysvar, or epoch N's first slot on the EpochSchedule sysvar (`stored_target`); kind
 * 10: the measured epoch's first slot. Null for another kind, or a stored target the program would refuse.
 */
export function clockTarget(c: Pick<Campaign, "kind" | "metricAccount" | "target" | "epoch">): ClockTarget | null {
  if (c.kind === ReaderKind.StakeShareAtLeast) return { slot: firstSlotOf(c.epoch), epoch: c.epoch };
  if (c.kind !== ReaderKind.ClockAtLeast || c.target < 0n || c.target > U64_MAX) return null;
  if (c.metricAccount === CLOCK_SYSVAR) return { slot: c.target, epoch: null };
  if (c.metricAccount === EPOCH_SCHEDULE_SYSVAR) return { slot: firstSlotOf(c.target), epoch: c.target };
  return null;
}

/** `after_deadline`: the Clock is past the deadline (a fact met in the deadline's own second still counts before it). */
export const afterDeadline = (c: Pick<Campaign, "deadlineAt">, chain: ChainTime): boolean =>
  chain.unixTimestamp > c.deadlineAt;

/** The target reached on `chain`: kind 9 by its slot or its epoch, kind 10 by the measured epoch. */
export function reached(target: ClockTarget, chain: ChainTime): boolean {
  return target.epoch === null ? chain.slot >= target.slot : chain.epoch >= target.epoch;
}

/**
 * Whether `try_resolve` decides on `chain` (anything but `NotYet`): kind 9 once its target is reached or the deadline
 * has passed (NO, or the crossing placed); kind 10 in or after its epoch, or before it once the deadline has passed
 * (`MissedWindow`). A campaign of another kind is never this rule's.
 */
export function decidable(c: Campaign, chain: ChainTime): boolean {
  const target = clockTarget(c);
  return target !== null && (reached(target, chain) || afterDeadline(c, chain));
}

/**
 * Milliseconds from `chain`'s reading until the program decides: zero when it already does; else the sooner of the
 * crossing, `(slot − now) × paceMs` at the measured pace, and the deadline's first second, `(deadline + 1 − now)` s.
 * Null for a campaign this rule does not cover.
 */
export function untilDecidable(c: Campaign, chain: ChainTime, paceMs: number): number | null {
  const target = clockTarget(c);
  if (target === null) return null;
  if (reached(target, chain) || afterDeadline(c, chain)) return 0;
  const toCross = Number(target.slot - chain.slot) * paceMs;
  const toDeadline = Number(c.deadlineAt + 1n - chain.unixTimestamp) * 1_000;
  return Math.max(0, Math.min(toCross, toDeadline));
}
