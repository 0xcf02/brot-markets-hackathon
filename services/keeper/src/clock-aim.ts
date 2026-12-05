/**
 * Purpose: where the Clock duties aim their next read (clock-duty.ts; QUESTION-FORMATS-SPEC 1.0.2 section 3.4; Sprint
 *          46, lane qs, the fix round): the moment's identity (its crossing slot and its deadline, one read budget per
 *          campaign per moment), how early to read before it (the nearer the crossing to the deadline, the earlier:
 *          a late read there turns a YES into a tie), the pace to aim by (the faster of the measured one and the one
 *          the duties' own Clock reads show, inside the program's bounds), and the back-offs after a failed read or a
 *          landing that did not hold (short at the moment, half the time left before it, while the duty still matters)
 *          and after a Clock that did not move (long). Pure.
 * Version: 0.1.0
 * Sprint:  46 (the question expansion's services, lane qs; red team H3, M2, M5; diff audit M-3)
 */
import type { Campaign, ChainTime } from "@brot/sdk/read";

import { afterDeadline, clockTarget, reached } from "./clock-rules";
import { clampPace, PACE_FAST_MS } from "./slot-pace";

/** [PROP] Far from the deadline the first read aims 10% early; within 30 s of it, half way; linear in between. */
export const AIM_EARLY_FAR = 0.1;
export const AIM_EARLY_NEAR = 0.5;
export const NEAR_MS = 30_000;
export const FAR_MS = 300_000;
/** [PROP] The retries after a failed read or landing, while the duty still matters, then 1 s each. */
export const RETRY_MS = [250, 500, 1_000] as const;
/** [PROP] A Clock that did not move: 1 s, doubling to a minute. */
export const STALL_MAX_MS = 60_000;

/** One moment of a campaign: its crossing slot and its deadline. A new moment gets a new read budget. */
export function momentKey(c: Campaign): string | null {
  const target = clockTarget(c);
  return target === null ? null : `${target.slot}:${c.deadlineAt}`;
}

/** The share of `waitMs` to sleep before reading: the earlier, the nearer the crossing to the deadline. */
export function aimShare(marginMs: number): number {
  const m = Math.abs(marginMs);
  if (m <= NEAR_MS) return 1 - AIM_EARLY_NEAR;
  if (m >= FAR_MS) return 1 - AIM_EARLY_FAR;
  const t = (m - NEAR_MS) / (FAR_MS - NEAR_MS);
  return 1 - (AIM_EARLY_NEAR + (AIM_EARLY_FAR - AIM_EARLY_NEAR) * t);
}

/** When to read next, `waitMs` before the moment: early by `aimShare`, never sooner than `minGapMs`. */
export const aimAt = (waitMs: number, marginMs: number, minGapMs: number): number =>
  Math.max(minGapMs, Math.floor(waitMs * aimShare(marginMs)));

/** The pace to aim by: the faster of the measured one and the observed one, in bounds; the fast bound when unknown. */
export function aimPace(measured: number | null, observed: number | null): number {
  const candidates = [measured, observed].filter((p): p is number => p !== null && Number.isFinite(p) && p > 0);
  return candidates.length === 0 ? PACE_FAST_MS : clampPace(Math.min(...candidates));
}

/**
 * How far the crossing falls from the deadline, in ms at `paceMs`: the margin `aimShare` reads. Kind 9's crossing is
 * N (or epoch N's first slot); kind 10's is epoch E's first slot.
 */
export function marginMs(c: Campaign, chain: ChainTime, paceMs: number): number {
  const target = clockTarget(c);
  if (target === null) return FAR_MS;
  const toCross = Number(target.slot - chain.slot) * paceMs;
  const toDeadline = Number(c.deadlineAt - chain.unixTimestamp) * 1_000;
  return toDeadline - toCross;
}

/**
 * Whether a failed read or landing still deserves a short retry: a YES is still possible (the Clock at or before the
 * deadline), or a NO is still clean (the target not reached). Otherwise the cycle takes the campaign back.
 */
export function stillMatters(c: Campaign, chain: ChainTime | null): boolean {
  if (chain === null) return true;
  // F9's stand-in (crossing-rules.ts) names where the program stops taking its record: the short retries last until then,
  // for a record that fails near the deadline is a question that voids (Sprint 51 fix round, red team M4).
  const window = c as Campaign & { windowEndAt?: bigint; windowEndEpoch?: bigint };
  if (window.windowEndAt !== undefined) return chain.unixTimestamp <= window.windowEndAt;
  if (window.windowEndEpoch !== undefined) return chain.epoch <= window.windowEndEpoch;
  const target = clockTarget(c);
  return target !== null && (!afterDeadline(c, chain) || !reached(target, chain));
}

/** The n-th retry's delay (n from 0). */
export const retryDelay = (n: number): number => RETRY_MS[Math.min(n, RETRY_MS.length - 1)]!;

/**
 * The n-th retry's delay with `remainingMs` left to the moment: at the moment, the short retries; before it, half the
 * time left, so a failed read minutes ahead costs at most one read a minute (STALL_MAX_MS) and the retries tighten as
 * the moment nears.
 */
export const retryIn = (n: number, remainingMs: number): number =>
  Math.min(STALL_MAX_MS, Math.max(retryDelay(n), Math.floor(remainingMs / 2)));

/** The n-th stalled read's delay (n from 0): 1 s, 2 s, 4 s ... up to a minute. */
export const stallDelay = (n: number): number => Math.min(STALL_MAX_MS, 1_000 * 2 ** Math.min(n, 16));
