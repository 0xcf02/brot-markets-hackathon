/**
 * Purpose: rows 2 and 3 (and the epoch's part of row 5) for the question expansion's first two kinds, in the program's
 *          order with its errors (QUESTION-FORMATS-SPEC 1.0.2 sections 3.3, 3.4 and 6.1): kind 9, `ClockAtLeast`
 *          (programs/brot-markets/src/readers/clock_at_least.rs `validate_at_creation`), and kind 10,
 *          `StakeShareAtLeast` (readers/stake_share.rs `validate_at_creation`). Called by ./kinds.ts `validateKind`.
 * Version: 0.1.0
 * Sprint:  46 (lane qw)
 *
 * Kind 9's metric account names what is counted (the Clock sysvar slots, the EpochSchedule sysvar epochs), its target
 * is N. Two errors for a target out of range, as the program has them: an epoch target of u64::MAX is `MathOverflow`
 * (its first slot does not fit), a target past a u64 `AnswerImpossibleAtBirth` (no Clock gets there). Kind 10's target
 * is in bps of the cluster's stake (1 to 10,000), YES at exactly the target; it needs both stakes from the caller.
 */
import { refuse } from "../errors";
import { MIN_DISTANCE_BPS } from "../constants";
import { readVoteAccount } from "../chain/accounts";
import {
  clusterSchedule,
  notCertainAtBirth,
  notImpossibleAtBirth,
  readClockSysvar,
  slotsToGo,
  type ClockNow,
} from "../chain/clock";
import { firstSlotOfEpoch, latestEpochStart, type EpochSchedule } from "../chain/epoch";
import { minDistance } from "../chain/price-rules";
import { shareBps, shareReaches } from "../chain/vote-share";
import { i128, U64_MAX } from "../math/integers";

/** What kinds 9 and 10 read at opening (`CreationContext`'s fields they use). */
export type QuestionKindContext = {
  metric: { address: string; owner: string; data: Uint8Array };
  target: bigint;
  epoch: bigint;
  deadlineAt: bigint;
  clock: ClockNow;
  /** The EpochSchedule sysvar as the program reads it (`sol_get_sysvar`). */
  epochSchedule: EpochSchedule;
  /** Kind 10: the vote account's stake and the cluster's in the current epoch (both 0 on LiteSVM), when known. */
  voteStake: bigint | null;
  clusterStake: bigint | null;
};

/** `clock_at_least::validate_at_creation`. */
export function validateClockAtLeast(ctx: QuestionKindContext): void {
  const on = readClockSysvar(ctx.metric);
  const current = on === "Clock" ? ctx.clock.slot : ctx.clock.epoch;
  if (ctx.target <= current) refuse("TargetAlreadyTouched");
  if (ctx.target > U64_MAX) refuse("AnswerImpossibleAtBirth");
  if (ctx.target < 0n) refuse("MathOverflow");
  const toGo = slotsToGo({ on, n: ctx.target }, ctx.clock, ctx.epochSchedule);
  if (toGo <= 0n) refuse("TargetAlreadyTouched");
  notCertainAtBirth(ctx.clock.unixTimestamp, toGo, ctx.deadlineAt);
  notImpossibleAtBirth(ctx.clock.unixTimestamp, toGo, ctx.deadlineAt);
}

/** `stake_share::validate_at_creation`. */
export function validateStakeShare(ctx: QuestionKindContext): void {
  readVoteAccount(ctx.metric.owner, ctx.metric.data);
  if (ctx.epoch <= ctx.clock.epoch) refuse("EpochAlreadyStarted");
  const firstSlot = firstSlotOfEpoch(clusterSchedule(ctx.epochSchedule, ctx.clock), ctx.epoch);
  if (latestEpochStart(firstSlot, ctx.clock) > ctx.deadlineAt) refuse("EpochAfterDeadline");
  if (ctx.target > 10_000n) refuse("AnswerImpossibleAtBirth");
  if (ctx.voteStake === null || ctx.clusterStake === null)
    throw new RangeError("StakeShareAtLeast needs the vote account's and the cluster's current epoch stake");
  const share = { stake: ctx.voteStake, total: ctx.clusterStake };
  if (ctx.target <= 0n || shareReaches(share, ctx.target)) refuse("TargetAlreadyTouched");
  const current = shareBps(share, true);
  if (ctx.target < i128(current + minDistance(current, MIN_DISTANCE_BPS.stake))) refuse("TargetTooClose");
}
